// BLOCKBOUND ape body (update 4): a chunky low-poly torso (chest + belly, no legs) in the same faceted style as the
// arms, hung just under and behind the eyes (a neck up into the head), in the player's own colour. Its posture comes from the
// head: the torso's up axis follows the head's tilt (pitch and roll) with a soft, critically damped lag, so leaning
// forward tips the body forward and lying on your back, front or side lays it flat; its heading follows the head's with
// a slight lag. The arms' shoulders come from here (hands.js asks body.shoulders()), so they stay on when you lean or lie.
//
//   const body = createBody({ scene, loco })             your own body: update(dt) reads loco by itself
//   const body = createBody({ scene, remote: true, head }) another player's (remote.js); head = buildApeModel() adds
//                                                          their ape head to the same mesh (one draw call for both)
//   body.update(dt, pose?)   once a frame, before hands.update. pose = { head: { pos, quat }, scale, height? } in world
//                            space; height = the head's height above that player's own play floor (loco.localHead.y,
//                            world metres, optional: it tells lying down from looking down). Without pose: from loco.
//   body.setColour(hex)      tints torso (and a remote head's fur); '#rrggbb'
//   body.shoulders(outL, outR) world points where the arms start (this frame)
//   body.frame               { right, up, fwd, quat } the torso's axes this frame (world, read only)
//   body.visible             get/set
//   body.dispose()
//
// One SkinnedMesh, 3 bones: 0 torso, 1 neck top (rides on the head), 2 the remote ape head. About 450 triangles.
// Your own body hides what is within hideNearEyes x S of the eyes (same trick as the arms), so it never covers the view.
import * as THREE from 'three';

export const DEFAULT_COLOUR = '#7a4a2a';
const D2R = Math.PI / 180;
export const BODY = {
  neckPivot: [0, -0.09, 0.08],  // the top of the neck, from the eyes in the head's frame (x right, y up, z back), x S
  top: [0, -0.17, 0.08],        // the top of the torso, from the eyes in the TORSO's frame (x S): it hangs under your eyes
                                // (so looking down you see it), swings round them when it leans; the neck bridges to the head
  neckLen: 0.08,                // the neck's length in the model (top of the torso -> neck pivot, upright)
  shoulder: [0.19, -0.07, 0.0], // from the top of the torso in its frame (x S); upright that is hands.js ARM.shoulder
  neck: 62 * D2R,               // the neck takes up to this much head tilt before the torso follows (look down, see your belly)
  neckNoHeight: 30 * D2R,       // the same when nobody told us how high the head is (so lying down still shows)
  knee: 8 * D2R,                // how softly the torso starts to follow past the neck's share
  hip: 0.59, dead: 0.94,        // lean from height: hips at 0.59 of standing eye height stay put; head drops under
                                // 0.94 of standing height count (above that is slouching, not leaning)
  gate: [5 * D2R, 45 * D2R],    // ...only when the head tilts that way too (crouching while looking ahead stays upright)
  over: 15 * D2R,               // the torso may tip at most this much further than the head
  wTilt: 7, wYaw: 16,           // spring rates (1/s) of tilt and heading, critically damped
  hideNearEyes: 0.2,            // x S: the neck goes, the top of your chest and shoulders stay (you see them looking down)
};

function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n, 9); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; }

// ---------------------------------------------------------------- the model (size 1, metres)
// Torso frame: origin at the top of the torso, +Y up the spine, -Z out of the chest, +X to the body's right.
// Colours are shades (multipliers of the player's colour); tint 1 = coloured, 0 = keeps its own colour (eyes etc).
const SH = { fur: 1.0, furA: 0.9, furC: 0.8, back: 0.86, chest: 1.32, belly: 1.2, neck: 0.78, cap: 1.08 };
export function buildBodyModel(head = null) {
  const tris = []; let seed = 3;
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const emit = (p, w, inside, shade, tint = 1, col = null) => {
    e1.subVectors(p[1], p[0]); e2.subVectors(p[2], p[0]); n.crossVectors(e1, e2);
    const cen = p[0].clone().add(p[1]).add(p[2]).multiplyScalar(1 / 3);
    if (n.dot(cen.sub(inside)) < 0) { p = [p[0], p[2], p[1]]; w = [w[0], w[2], w[1]]; }
    tris.push({ p, w, c: col || [shade, shade, shade], tint });
  };
  // rings { y, rx, rz, cx?, cz?, w: [[bone, weight]..], rough? } joined by quads; cone caps at apex y
  const tube = (rings, sides, shade, capTop, capBottom, rot = 0, jitter = 0.07, at = null) => {
    const P = (x, y, z) => (at ? new THREE.Vector3(x, y, z).add(at) : new THREE.Vector3(x, y, z));
    const pts = rings.map((r, i) => Array.from({ length: sides }, (_, k) => {
      const t = rot + (k / sides) * Math.PI * 2, j = 1 + (hash(seed * 977 + i * 31 + k * 7) - 0.5) * 2 * jitter * (r.rough ?? 1);
      return P((r.cx || 0) + r.rx * j * Math.cos(t), r.y, (r.cz || 0) + r.rz * j * Math.sin(t));
    }));
    seed++;
    const mid = (r) => P(r.cx || 0, r.y, r.cz || 0);
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
      const k2 = (k + 1) % sides, A = rings[i], B2 = rings[i + 1], inside = mid(A).add(mid(B2)).multiplyScalar(0.5);
      const f = { i, k, ang: rot + ((k + 0.5) / sides) * Math.PI * 2, y0: A.y, y1: B2.y };
      const s = shade(f);
      emit([pts[i][k], pts[i][k2], pts[i + 1][k2]], [A.w, A.w, B2.w], inside, s);
      emit([pts[i][k], pts[i + 1][k2], pts[i + 1][k]], [A.w, B2.w, B2.w], inside, s);
    }
    const cap = (i, apexY) => {
      const r = rings[i], apex = P(r.cx || 0, apexY, r.cz || 0), inside = mid(r).lerp(apex, -0.5);
      for (let k = 0; k < sides; k++) emit([pts[i][k], pts[i][(k + 1) % sides], apex], [r.w, r.w, r.w], inside, shade({ i, k, cap: true, ang: rot + ((k + 0.5) / sides) * Math.PI * 2, y0: r.y, y1: apexY }));
    };
    if (capTop != null) cap(0, capTop);
    if (capBottom != null) cap(rings.length - 1, capBottom);
  };
  const one = (b) => [[b, 1]];
  const vary = (s, f, amt = 0.06) => s * (1 + (hash(seed * 131 + f.k * 17 + f.i * 5 + (f.cap ? 3 : 0)) - 0.5) * 2 * amt);
  const L = BODY.neckLen;
  // torso: shoulders, chest, belly (it ends there: no legs, no hips)
  tube([
    { y: 0.012, rx: 0.1, rz: 0.075, w: one(0) },
    { y: -0.025, rx: 0.19, rz: 0.1, w: one(0) },
    { y: -0.08, rx: 0.212, rz: 0.118, cz: -0.005, w: one(0) },
    { y: -0.15, rx: 0.205, rz: 0.124, cz: -0.012, w: one(0) },
    { y: -0.215, rx: 0.186, rz: 0.13, cz: -0.02, w: one(0) },
    { y: -0.27, rx: 0.178, rz: 0.142, cz: -0.03, w: one(0) },
    { y: -0.315, rx: 0.15, rz: 0.122, cz: -0.024, w: one(0), rough: 0.6 },
  ], 10, (f) => {
    const front = -Math.sin(f.ang), side = Math.abs(Math.cos(f.ang)), mid = (f.y0 + f.y1) / 2; // front > 0 faces -Z
    if (!f.cap && front > 0.55 && side < 0.75 && mid < -0.04 && mid > -0.2) return vary(SH.chest, f, 0.04); // chest plate
    if (front > 0.45 && side < 0.8 && mid <= -0.2) return vary(SH.belly, f, 0.04);                     // lighter belly
    if (front < -0.5) return vary(SH.back, f, 0.08);
    return vary([SH.fur, SH.furA, SH.furC][Math.floor(hash(seed * 7 + f.i * 13 + f.k * 29) * 3)], f, 0.05);
  }, 0.03, -0.35, Math.PI / 10);
  // neck: its top rides on the head (bone 1), its foot on the torso
  tube([
    { y: -0.01, rx: 0.1, rz: 0.088, w: one(0) },
    { y: L * 0.5, rx: 0.092, rz: 0.08, w: [[0, 0.5], [1, 0.5]] },
    { y: L + 0.02, rx: 0.086, rz: 0.076, w: one(1) },
  ], 8, (f) => vary(SH.neck, f), null, L + 0.05);
  // shoulder caps, where the arms go in
  for (const sx of [-1, 1]) {
    const c = new THREE.Vector3(sx * BODY.shoulder[0], BODY.shoulder[1] + 0.02, BODY.shoulder[2]);
    tube([
      { y: 0.035, rx: 0.045, rz: 0.05, w: one(0) }, { y: 0.0, rx: 0.068, rz: 0.07, w: one(0) }, { y: -0.045, rx: 0.06, rz: 0.066, w: one(0) },
    ], 8, (f) => vary(SH.cap, f, 0.05), 0.06, -0.075, 0, 0.08, c);
  }
  const bodyTris = tris.length;
  // a remote player's head (remote.js buildApeModel: eyes frame, its own colours, tint per triangle) on bone 2
  if (head) {
    const P = head.position, C = head.color, T = head.tint;
    for (let t = 0; t < P.length / 9; t++) {
      const p = [0, 1, 2].map((q) => new THREE.Vector3(P[t * 9 + q * 3], P[t * 9 + q * 3 + 1], P[t * 9 + q * 3 + 2]));
      tris.push({ p, w: [one(2), one(2), one(2)], c: [C[t * 9], C[t * 9 + 1], C[t * 9 + 2]], tint: T ? T[t * 3] : 1 });
    }
  }
  const pos = [], col = [], si = [], sw = [], tint = [];
  for (const t of tris) for (let q = 0; q < 3; q++) {
    pos.push(t.p[q].x, t.p[q].y, t.p[q].z); col.push(t.c[0], t.c[1], t.c[2]); tint.push(t.tint);
    const w = t.w[q]; for (let k = 0; k < 4; k++) { si.push(w[k] ? w[k][0] : 0); sw.push(w[k] ? w[k][1] : 0); }
  }
  // bone inverses: torso vertices are in the torso frame, the neck top at the neck pivot (L above the torso top), head in its eyes frame
  const inverses = [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(0, -L, 0), new THREE.Matrix4()];
  return { position: new Float32Array(pos), color: new Float32Array(col), skinIndex: new Uint16Array(si), skinWeight: new Float32Array(sw), tint: new Float32Array(tint), inverses, triangles: pos.length / 9, bodyTriangles: bodyTris };
}

// ---------------------------------------------------------------- posture (pure)
const _UP = new THREE.Vector3(0, 1, 0), _hu = new THREE.Vector3(), _ax = new THREE.Vector3(), _rq = new THREE.Quaternion();
// The neck's share of the head's tilt: a soft knee, so small nods leave the torso still and big tilts carry it.
export function neckShare(theta, neck, knee = BODY.knee) {
  if (neck <= 1e-6) return 0;
  const x = (theta - neck) / knee, ex = x > 30 ? x : Math.log1p(Math.exp(x)) ; // softplus
  return Math.max(0, theta - knee * ex); // = theta - torso tilt
}
// How far the torso leans from how low the head is: the hips stay put and the torso (hips to eyes) swings down. ratio =
// head height / standing height. -> radians 0 (standing tall) .. pi/2 (head at hip height or lower: lying)
export function heightLean(ratio) {
  if (!(ratio >= 0)) return 0;
  const c = Math.max(0, Math.min(1, (ratio - BODY.hip) / (BODY.dead - BODY.hip)));
  return Math.acos(c);
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The torso's target rotation from the head's rotation (and, when known, ratio = head height / standing height):
// the head frame turned back toward upright about the head's own tilt axis, by the part of the tilt the neck takes.
// The torso tilts by the larger of (head tilt beyond the neck's share) and (the lean the head's drop says, when the head
// tilts that way too). Heading follows the head, and looking straight up or down (head forward vertical) is no special
// case: the tilt axis comes from the head's UP vector, which is level then.
export function bodyTarget(headQuat, ratio, out = new THREE.Quaternion()) {
  _hu.set(0, 1, 0).applyQuaternion(headQuat);
  const c = Math.max(-1, Math.min(1, _hu.y)), theta = Math.acos(c);
  const known = ratio != null && ratio >= 0;
  let tilt = theta - neckShare(theta, known ? BODY.neck : BODY.neckNoHeight);
  if (known) tilt = Math.max(tilt, Math.min(heightLean(ratio) * smooth(BODY.gate[0], BODY.gate[1], theta), theta + BODY.over));
  const back = theta - tilt;
  _ax.crossVectors(_UP, _hu); const l = _ax.length();
  if (l < 1e-6) { if (theta < 0.5) return out.copy(headQuat); _ax.set(1, 0, 0).applyQuaternion(headQuat); } else _ax.multiplyScalar(1 / l);
  _rq.setFromAxisAngle(_ax, -back);
  return out.copy(_rq).multiply(headQuat);
}

// ---------------------------------------------------------------- material
// Lambert + vertex shades, times uTint where the tint attribute is 1, and the near-the-eyes cut (radius 0 = off).
function bodyMaterial(tint, hide) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  mat.userData.tint = tint; mat.userData.hide = hide;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTint = tint; sh.uniforms.uHideC = hide.centre; sh.uniforms.uHideR = hide.radius;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float tint;\nvarying float vTintK;\nvarying vec3 vHideP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTintK = tint;\nvHideP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint;\nuniform vec3 uHideC;\nuniform float uHideR;\nvarying float vTintK;\nvarying vec3 vHideP;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (distance(vHideP, uHideC) < uHideR) discard;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), uTint, vTintK);');
  };
  mat.customProgramCacheKey = () => 'blockbound-body-1';
  return mat;
}
// '#rrggbb' (or 'rrggbb', '#rgb') -> that, else null
export function parseColour(hex) {
  const s = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(s)) return '#' + s.toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(s)) return '#' + s.split('').map((c) => c + c).join('').toLowerCase();
  return null;
}

let sharedPlain = null; const headGeos = new Map();
function geometryFor(head) {
  if (!head && sharedPlain) return sharedPlain;
  if (head && headGeos.has(head)) return headGeos.get(head);
  const m = buildBodyModel(head), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(m.color, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
  geo.setAttribute('tint', new THREE.BufferAttribute(m.tint, 1));
  geo.computeVertexNormals(); geo.name = head ? 'body-remote' : 'body';
  const out = { geo, model: m };
  if (head) headGeos.set(head, out); else sharedPlain = out;
  return out;
}

// ---------------------------------------------------------------- the body
export function createBody({ scene, loco = null, remote = false, head = null, colour = DEFAULT_COLOUR } = {}) {
  const { geo, model } = geometryFor(head);
  const tint = { value: new THREE.Color(parseColour(colour) || DEFAULT_COLOUR) };
  const hide = { centre: { value: new THREE.Vector3(0, -1e6, 0) }, radius: { value: 0 } };
  const mat = bodyMaterial(tint, hide);
  const bones = [0, 1, 2].map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
  const skeleton = new THREE.Skeleton(bones, model.inverses.map((m) => m.clone()));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = false; mesh.name = remote ? 'remote-body' : 'body';
  scene.add(mesh);

  const q = new THREE.Quaternion(), w = new THREE.Vector3(), tq = new THREE.Quaternion(), eq = new THREE.Quaternion(), dq = new THREE.Quaternion();
  const err = new THREE.Vector3(), up = new THREE.Vector3(), ey = new THREE.Vector3(), wy = new THREE.Vector3(), acc = new THREE.Vector3(), tmp = new THREE.Vector3();
  const pivot = new THREE.Vector3(), top = new THREE.Vector3(), sc = new THREE.Vector3();
  const shL = new THREE.Vector3(), shR = new THREE.Vector3();
  const frame = { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1), quat: q };
  const own = { head: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, scale: 1, height: undefined };
  let ready = false, stand = 0, visible = true, S = 1;
  const state = { ratio: null, stand: 0 };

  // critically damped spring from q toward tq; tilt and heading (about the torso's up) at their own rates
  function spring(dt) {
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n, a = BODY.wTilt, b = BODY.wYaw;
    for (let i = 0; i < n; i++) {
      eq.copy(tq).multiply(dq.copy(q).invert()); if (eq.w < 0) { eq.x = -eq.x; eq.y = -eq.y; eq.z = -eq.z; eq.w = -eq.w; }
      const s = Math.sqrt(eq.x * eq.x + eq.y * eq.y + eq.z * eq.z), ang = 2 * Math.atan2(s, eq.w);
      if (s > 1e-9) err.set(eq.x, eq.y, eq.z).multiplyScalar(ang / s); else err.set(0, 0, 0);
      up.set(0, 1, 0).applyQuaternion(q);
      ey.copy(up).multiplyScalar(err.dot(up)); wy.copy(up).multiplyScalar(w.dot(up));
      acc.copy(err).sub(ey).multiplyScalar(a * a).addScaledVector(tmp.copy(w).sub(wy), -2 * a)
        .addScaledVector(ey, b * b).addScaledVector(wy, -2 * b);
      w.addScaledVector(acc, h);
      const wl = w.length() * h; if (wl > 1e-12) { dq.setFromAxisAngle(tmp.copy(w).normalize(), wl); q.premultiply(dq).normalize(); }
    }
  }

  function update(dt, pose) {
    let P = pose;
    if (!P) {
      if (!loco) return;
      own.head.pos.copy(loco.head); own.head.quat.copy(loco.headRotation); own.scale = loco.scale || 1;
      own.height = loco.localHead ? loco.localHead.y : undefined; P = own;
    }
    S = P.scale > 0 ? P.scale : 1;
    const Qh = P.head.quat, H = P.head.pos;
    // standing height: the highest the head has been lately (drifts down slowly, kept to a sane range)
    const hgt = P.height;
    if (Number.isFinite(hgt) && hgt > 0) {
      if (!stand) stand = hgt;
      stand = Math.max(hgt, stand - dt * 0.005 * S); stand = Math.min(2.0 * S, Math.max(1.25 * S, stand));
      state.ratio = hgt / stand;
    } else state.ratio = null;
    state.stand = stand;
    bodyTarget(Qh, state.ratio, tq);
    if (!ready || !(dt > 0) || dt > 0.5) { q.copy(tq); w.set(0, 0, 0); ready = true; } else spring(dt);
    // the torso hangs under the eyes (its top a fixed offset from them in its own frame); the neck's top rides on the head
    pivot.set(BODY.neckPivot[0], BODY.neckPivot[1], BODY.neckPivot[2]).multiplyScalar(S).applyQuaternion(Qh).add(H);
    frame.up.set(0, 1, 0).applyQuaternion(q); frame.right.set(1, 0, 0).applyQuaternion(q); frame.fwd.set(0, 0, -1).applyQuaternion(q);
    top.set(BODY.top[0], BODY.top[1], BODY.top[2]).multiplyScalar(S).applyQuaternion(q).add(H);
    sc.set(S, S, S);
    bones[0].matrixWorld.compose(top, q, sc);
    bones[1].matrixWorld.compose(pivot, Qh, sc);
    bones[2].matrixWorld.compose(H, Qh, sc);
    shL.set(-BODY.shoulder[0], BODY.shoulder[1], BODY.shoulder[2]).applyMatrix4(bones[0].matrixWorld);
    shR.set(BODY.shoulder[0], BODY.shoulder[1], BODY.shoulder[2]).applyMatrix4(bones[0].matrixWorld);
    if (!remote) { hide.centre.value.copy(H); hide.radius.value = BODY.hideNearEyes * S; }
    mesh.visible = visible;
  }

  return {
    mesh, frame, state,
    update,
    setColour(hex) { const c = parseColour(hex); if (c) tint.value.set(c); return !!c; },
    get colour() { return tint.value; },
    shoulders(outL, outR) { if (outL) outL.copy(shL); if (outR) outR.copy(shR); },
    get ready() { return ready; },
    get visible() { return visible; },
    set visible(b) { visible = !!b; mesh.visible = visible; },
    setVisible(b) { visible = !!b; mesh.visible = visible; },
    dispose() { scene.remove(mesh); skeleton.dispose(); mat.dispose(); },
    _hide: hide, _bones: bones, _model: model,
  };
}
