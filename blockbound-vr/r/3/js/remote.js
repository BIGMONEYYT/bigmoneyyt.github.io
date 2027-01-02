// remote.js - BLOCKBOUND other players (update 3). Every other player in the world code is drawn from their received
// pose (net.poseOf: head + both hands as they drew them, finger curls, their size):
//   - their hands and arms: the same model as yours (hands.js, remote mode: shared geometry + material), 1 draw call;
//     that is the player's own hand model (assets/player_hand.glb) once main has awaited hands.loadHandModel()
//   - an original blocky ape head (chunky brown fur, a lighter face plate and muzzle, brow ridge, small ears) and a small
//     shoulders/chest block with a neck, NO legs: one SkinnedMesh with 2 bones (head, and chest that follows head yaw only), 1 draw call
//   - a name tag above the head (sprite), 1 draw call
// All of it scaled by their own size. net.js already interpolates 100 ms behind (smooth at 20 Hz); hidden when their
// pose is older than 3 s (net.poseOf gives null then).
//
//   const remotes = createRemotes({ scene, net })   once, after the net exists
//   remotes.update(dt)                               every frame (after hands.update is fine)
//   remotes.headOf(id) -> Vector3 | null            where that player's head is drawn (voice can use it)
//   remotes.dispose()
//   capturePose(loco, hands, out?) -> pose          your own pose for net.sendPose (world space, as drawn)
import * as THREE from 'three';
import { createHands } from './hands.js';

// ---------------------------------------------------------------- your pose, for net.sendPose
const newPose = () => ({ head: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, left: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, right: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, fingers: { left: { index: 0, grip: 0, thumb: 0 }, right: { index: 0, grip: 0, thumb: 0 } }, scale: 1 });
const _mine = newPose();
export function capturePose(loco, hands, out = _mine) {
  out.head.pos.copy(loco.head); out.head.quat.copy(loco.headRotation);
  out.left.pos.copy(loco.left.last); out.left.quat.copy(loco.left.rotation);
  out.right.pos.copy(loco.right.last); out.right.quat.copy(loco.right.rotation);
  for (const s of ['left', 'right']) { const c = hands && hands.curl ? hands.curl(s) : null, f = out.fingers[s]; f.index = c ? c.index : 0.2; f.grip = c ? c.grip : 0.2; f.thumb = c ? c.thumb : 0.2; }
  out.scale = loco.scale || 1; return out;
}

// ---------------------------------------------------------------- the head + chest model (size 1, metres)
// Frame: origin at the eyes, -Z forward (where they look), +Y up, +X to their right. Bone 0 = head (full head rotation),
// bone 1 = neck + chest (head yaw only). The shoulders line up with hands.js ARM.shoulder (0.19 out, 0.26 down, 0.06 back).
const C = {
  fur: '#6a4226', furDark: '#54331e', furLight: '#7e5130', face: '#c9a590', muzzle: '#b48f78', eye: '#1d1a16', shine: '#efe3c6',
  nose: '#2a2220', ear: '#9d7a69', chest: '#a9836c',
};
const BOXES = [ // [bone, colour, x0, y0, z0, x1, y1, z1]
  [0, 'fur', -0.13, -0.11, -0.09, 0.13, 0.15, 0.17],        // the head block
  [0, 'furLight', -0.06, 0.15, -0.02, 0.06, 0.185, 0.09],     // a tuft on top
  [0, 'furDark', -0.118, 0.035, -0.125, 0.118, 0.07, -0.09],  // brow ridge
  [0, 'face', -0.1, -0.11, -0.105, 0.1, 0.035, -0.09],        // lighter face plate
  [0, 'muzzle', -0.072, -0.115, -0.15, 0.072, -0.03, -0.105], // muzzle
  [0, 'nose', -0.04, -0.068, -0.153, -0.016, -0.052, -0.149], // nostrils
  [0, 'nose', 0.016, -0.068, -0.153, 0.04, -0.052, -0.149],
  [0, 'nose', -0.05, -0.1, -0.152, 0.05, -0.094, -0.149],     // mouth line
  [0, 'eye', -0.075, -0.005, -0.109, -0.028, 0.03, -0.104],   // eyes
  [0, 'eye', 0.028, -0.005, -0.109, 0.075, 0.03, -0.104],
  [0, 'shine', -0.066, 0.016, -0.111, -0.054, 0.027, -0.108], // a glint in each eye
  [0, 'shine', 0.037, 0.016, -0.111, 0.049, 0.027, -0.108],
  [0, 'ear', -0.17, -0.02, 0.0, -0.13, 0.06, 0.06],           // small ears
  [0, 'ear', 0.13, -0.02, 0.0, 0.17, 0.06, 0.06],
  [0, 'face', -0.172, 0.0, 0.012, -0.165, 0.045, 0.048],      // their lighter insides
  [0, 'face', 0.165, 0.0, 0.012, 0.172, 0.045, 0.048],
  [1, 'furDark', -0.075, -0.2, -0.02, 0.075, -0.1, 0.11],     // neck
  [1, 'fur', -0.21, -0.5, -0.06, 0.21, -0.18, 0.18],          // shoulders + chest (it ends there: no legs)
  [1, 'furLight', -0.25, -0.31, -0.03, -0.17, -0.2, 0.13],    // shoulder caps
  [1, 'furLight', 0.17, -0.31, -0.03, 0.25, -0.2, 0.13],
  [1, 'chest', -0.13, -0.46, -0.075, 0.13, -0.24, -0.06],     // lighter chest plate
];
// -> { position, color, skinIndex, skinWeight, triangles } non-indexed, flat boxes. Pure (node tests).
export function buildApeModel() {
  const pos = [], col = [], si = [], sw = [], c = new THREE.Color();
  let n = 0;
  for (const [bone, key, x0, y0, z0, x1, y1, z1] of BOXES) {
    const base = new THREE.Color(C[key]);
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const faces = [[1, 5, 6, 2], [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0], [5, 4, 7, 6], [0, 1, 2, 3]]; // +x -x +y -y +z -z
    const mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    faces.forEach((f, k) => {
      const j = ((Math.sin((n + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1; // a little shade variation per face
      c.copy(base).multiplyScalar(0.94 + j * 0.12 + (k === 2 ? 0.05 : 0));
      for (const t of [[0, 1, 2], [0, 2, 3]]) {
        let [a, b, d] = t.map((q) => v[f[q]]);
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        if (nx * (a[0] + b[0] + d[0] - 3 * mid[0]) + ny * (a[1] + b[1] + d[1] - 3 * mid[1]) + nz * (a[2] + b[2] + d[2] - 3 * mid[2]) < 0) [b, d] = [d, b]; // wind outward
        for (const p of [a, b, d]) { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); }
      }
    });
    n++;
  }
  return { position: new Float32Array(pos), color: new Float32Array(col), skinIndex: new Uint16Array(si), skinWeight: new Float32Array(sw), triangles: pos.length / 9 };
}

// A name tag texture: ink pill, paper letters. -> { texture, aspect } or null (no canvas, e.g. node).
function canvasLabel(text) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext && cv.getContext('2d'); if (!g) return null;
  g.font = '800 38px "Trebuchet MS",Verdana,sans-serif'; const w = Math.min(248, Math.max(90, g.measureText(text).width + 36));
  g.fillStyle = 'rgba(29,26,22,0.82)'; g.beginPath(); if (g.roundRect) g.roundRect((256 - w) / 2, 6, w, 52, 26); else g.rect((256 - w) / 2, 6, w, 52); g.fill();
  g.fillStyle = '#efe3c6'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 34, 236);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { texture: t, aspect: 4 };
}

export function createRemotes({ scene, net, makeLabel = canvasLabel }) {
  const ape = buildApeModel();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(ape.position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(ape.color, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ape.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(ape.skinWeight, 4));
  geo.computeVertexNormals(); geo.name = 'remote-ape';
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  const avatars = new Map();
  const fwd = new THREE.Vector3(), up = new THREE.Vector3(), yawQ = new THREE.Quaternion(), sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

  function label(a, name) {
    if (a.name === name) return; a.name = name;
    const old = a.tag; a.tag = null; if (old) { scene.remove(old); old.material.map?.dispose(); old.material.dispose(); }
    let L = null; try { L = makeLabel && makeLabel(name); } catch (_) { L = null; } if (!L || !L.texture) return;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: L.texture, transparent: true, depthWrite: false, fog: false }));
    sp.userData.aspect = L.aspect || 4; sp.name = 'tag'; sp.visible = false; scene.add(sp); a.tag = sp;
  }
  function make(id) {
    const hand = () => ({ last: new THREE.Vector3(), rotation: new THREE.Quaternion(), touching: false, surface: null });
    const loco = { scale: 1.8, head: new THREE.Vector3(), headRotation: new THREE.Quaternion(), rotation: new THREE.Quaternion(), left: hand(), right: hand(), inWater: false };
    const input = { left: { fingers: { index: 0.2, grip: 0.2, thumb: 0.2 } }, right: { fingers: { index: 0.2, grip: 0.2, thumb: 0.2 } } };
    const hands = createHands({ scene, loco, input, remote: true }); hands.setVisible(false);
    const bones = [new THREE.Bone(), new THREE.Bone()]; for (const b of bones) { b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; }
    const skel = new THREE.Skeleton(bones, [new THREE.Matrix4(), new THREE.Matrix4()]);
    const body = new THREE.SkinnedMesh(geo, mat); body.bind(skel, new THREE.Matrix4()); body.frustumCulled = false; body.castShadow = true; body.receiveShadow = false; body.name = 'remote-ape'; body.visible = false;
    scene.add(body);
    const a = { id, loco, input, hands, body, skel, bones, tag: null, name: null, shown: false };
    avatars.set(id, a); return a;
  }
  function drop(a) {
    avatars.delete(a.id); a.hands.dispose(); scene.remove(a.body); a.skel.dispose();
    if (a.tag) { scene.remove(a.tag); a.tag.material.map?.dispose(); a.tag.material.dispose(); }
  }
  function show(a, on) { if (a.shown === on) return; a.shown = on; a.body.visible = on; a.hands.setVisible(on); if (a.tag) a.tag.visible = on; }

  function pose(a, p, dt) {
    const S = p.scale > 0 ? p.scale : 1.8, L = a.loco;
    L.scale = S; L.head.copy(p.head.pos); L.headRotation.copy(p.head.quat);
    L.left.last.copy(p.left.pos); L.left.rotation.copy(p.left.quat); L.right.last.copy(p.right.pos); L.right.rotation.copy(p.right.quat);
    for (const s of ['left', 'right']) { const f = a.input[s].fingers, g = p.fingers[s]; f.index = g.index; f.grip = g.grip; f.thumb = g.thumb; }
    // body yaw: where the head faces, flattened; looking straight up or down, the head's up vector says which way
    fwd.set(0, 0, -1).applyQuaternion(L.headRotation); up.set(0, 1, 0).applyQuaternion(L.headRotation);
    const k = fwd.y > 0 ? -Math.abs(fwd.y) : Math.abs(fwd.y); fwd.addScaledVector(up, k); fwd.y = 0;
    const yaw = fwd.lengthSq() > 1e-8 ? Math.atan2(-fwd.x, -fwd.z) : 0; yawQ.setFromAxisAngle(UP, yaw); L.rotation.copy(yawQ);
    a.hands.update(dt);
    sc.set(S, S, S);
    a.bones[0].matrixWorld.compose(L.head, L.headRotation, sc);
    a.bones[1].matrixWorld.compose(L.head, yawQ, sc);
    if (a.tag) { a.tag.position.copy(L.head).addScaledVector(UP, 0.33 * S); a.tag.scale.set(0.42 * S, 0.42 * S / a.tag.userData.aspect, 1); }
  }

  const api = {
    avatars,
    update(dt) {
      const ids = net && net.peers ? net.peers : new Map();
      for (const a of [...avatars.values()]) if (!ids.has(a.id)) drop(a);
      for (const [id, info] of ids) {
        const a = avatars.get(id) || make(id); label(a, String(info?.name || 'APE'));
        let p = null; try { p = net.poseOf(id); } catch (_) { p = null; }
        if (!p) { show(a, false); continue; }
        pose(a, p, dt); show(a, true);
      }
    },
    headOf(id) { const a = avatars.get(id); return a && a.shown ? a.loco.head : null; },
    dispose() { for (const a of [...avatars.values()]) drop(a); geo.dispose(); mat.dispose(); },
  };
  return api;
}
