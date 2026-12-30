// GUTSWING - the Choirmaw. One skinned draw; every limb is planted on the surface and stepped, never slid.
import * as THREE from 'three';
import { loadCharacter, stitch, creatureMaterial, makeRig, skinnedMesh, boneMat, pairQuat } from './ape.js';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, D2R = Math.PI / 180;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, damp = (r, dt) => 1 - Math.exp(-r * dt), sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
let A = null, loading = null;
export function loadMonster() { return loading ||= loadCharacter('choir').then(a => { A = a; const I = a.I = {}; a.head.bones.forEach((b, i) => I[b] = i); a.J = a.head.joints.map(j => new V3().fromArray(j)); a.R = side('R', 1); a.L = side('L', -1); }); }
function side(s, sg) {
  const I = A.I, J = A.J, h = A.head, j = n => J[I[n + s]], v = a => new V3(a[0] * sg, a[1], a[2]);
  const o = { s, sg, I: n => I[n + s], clav: j('clav'), S: j('upper'), E: j('fore'), W: j('hand'), T: j('thigh'), K: j('shin'), An: j('foot'), door: j('door'), door2: j('door2'), F: v(h.F).normalize(), N: v(h.N).normalize() };
  const chain = (a, b, c) => { const u = b.clone().sub(a), w = c.clone().sub(b), l1 = u.length(), l2 = w.length(); u.normalize(); w.normalize(); const d = c.clone().sub(a).normalize(), p = u.clone().addScaledVector(d, -u.dot(d)).normalize(); return { u, w, l1, l2, n: d.clone().cross(p).normalize() }; };
  o.arm = chain(o.S, o.E, o.W); o.leg = chain(o.T, o.K, o.An);
  o.fing = ['a', 'b', 'c', 't'].map(k => { const p = h.fing[k].map(v); return { p, b: [1, 2, 3].map(q => I[k + q + s]), ax: [0, 1, 2].map(q => p[q + 1].clone().sub(p[q]).normalize().cross(o.N.clone().negate()).normalize()) }; });
  o.b = {}; for (const n of ['clav', 'upper', 'upper2', 'fore', 'fore2', 'hand', 'thigh', 'shin', 'foot', 'door', 'door2']) o.b[n] = I[n + s]; return o;
}
// pitch = spine lean, h = hip height, free = arms off the floor, gape = minimum mouth, jaw
const POSES = { idle: { pitch: .50, h: .96, free: 0, gape: .0, jaw: .10, neck: -.12 }, stalk: { pitch: .92, h: .84, free: 0, gape: .10, jaw: .22, neck: -.08 }, chase: { pitch: 1.14, h: .78, free: 0, gape: .35, jaw: .55, neck: -.05 }, scream: { pitch: .02, h: 1.06, free: 1, gape: 1, jaw: 1.0, neck: .50 }, attack: { pitch: .62, h: .92, free: 1, gape: 1, jaw: .95, neck: .1 } };
const a = new V3(), b = new V3(), c = new V3(), d = new V3(), e = new V3(), f = new V3(), g = new V3(), n = new V3(), q = new Q4(), q2 = new Q4(), q3 = new Q4(), qa = new Q4(), X = new V3(1, 0, 0), Y = new V3(0, 1, 0);

export function createMonster() {
  if (!A) throw new Error('await loadMonster() first');
  const group = new THREE.Group(); group.name = 'choirmaw'; const rig = makeRig(A.head.bones.length), M = rig.M, I = A.I, J = A.J, mat = creatureMaterial(A, { glow: 2.0, rim: 1.6, fog: .74 });
  const geo = [0, 1, 2].map(l => stitch(A, 'full' + l, ['full' + l])), mesh = skinnedMesh(geo[1], mat, rig); mesh.boundingSphere.radius = 2.3; group.add(mesh); let want = 1, lod = 1;
  mesh.onBeforeRender = (r, s, cam) => { const m = cam.matrixWorld.elements, k = mesh.boundingSphere.center, D = Math.hypot(m[12] - k.x, m[13] - k.y, m[14] - k.z); want = D < 4.5 ? 0 : D < 14 ? 1 : 2; };
  const st = { ...POSES.idle, t: 0, init: false, mouth: 0, gape: 0, jaw: .1, up: new V3(0, 1, 0), fwd: new V3(0, 0, -1), vel: new V3(), P: new V3(), Q: new Q4(), tw: new Q4(), twT: new Q4(), twAt: 1, twHold: 0, turn: 0, slideMax: 0 };
  const foot = (K, hand, grp) => ({ K, hand, grp, at: new V3(), from: new V3(), to: new V3(), t: 1, cur: new V3(), up: new V3(0, 1, 0), dur: .3 });
  const limbs = [foot(A.L, true, 0), foot(A.R, false, 0), foot(A.R, true, 1), foot(A.L, false, 1)]; let turnGrp = 0;

  function ik(root, tip, C, pole, b1, b2, j1, j2, ty1, ty2) {
    d.copy(tip).sub(root); let L = d.length(); if (L < 1e-4) { d.set(0, -1, 0); L = 1e-4; } d.normalize(); const k = Math.max(1, L / ((C.l1 + C.l2) * .995)), l1 = C.l1 * k, l2 = C.l2 * k, Lc = Math.max(L, Math.abs(l1 - l2) + .02);
    pole.addScaledVector(d, -pole.dot(d)); if (pole.lengthSq() < 1e-8) pole.set(d.y, -d.x, .02).addScaledVector(d, -pole.dot(d)); pole.normalize();
    const ca = clamp((l1 * l1 + Lc * Lc - l2 * l2) / (2 * l1 * Lc), -1, 1); e.copy(root).addScaledVector(d, l1 * ca).addScaledVector(pole, l1 * Math.sqrt(Math.max(0, 1 - ca * ca))); n.crossVectors(d, pole).normalize();
    a.copy(e).sub(root); pairQuat(q, C.u, C.n, a, n); boneMat(M[b1], root, q, j1, C.u, k); if (ty1 >= 0) M[ty1].copy(M[b1]);
    a.copy(tip).sub(e); const s = a.length() / C.l2; pairQuat(q, C.w, C.n, a, n); boneMat(M[b2], e, q, j2, C.w, s); if (ty2 >= 0) M[ty2].copy(M[b2]); return q;
  }
  function home(L, out) { // where this limb wants to stand, on the plane under the body
    const sg = L.K.sg, sp = clamp(st.pitch, 0, 1.2); if (L.hand) out.set(sg * (.50 + .06 * sp), 0, -(.40 + .62 * sp)); else out.set(sg * .27, 0, .16 + .05 * sp); return out.applyQuaternion(st.Q).add(st.P);
  }
  const api = {
    group, mesh, state: st, limbs, raycast: null,
    setMouth(x) { st.mouth = clamp(x, 0, 1); },
    update(dt, s) {
      dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .1); st.t += dt; if (want !== lod) { lod = want; mesh.geometry = geo[lod]; }
      const T = POSES[s.state] || POSES.idle, k = damp(s.state === 'attack' ? 11 : 5.5, dt); for (const w of ['pitch', 'h', 'free', 'neck', 'jaw']) st[w] = st.init ? st[w] + (T[w] - st[w]) * k : T[w];
      if (Number.isFinite(s.pos.x + s.pos.y + s.pos.z)) c.copy(s.pos); else c.copy(st.P);
      const jump = st.init && c.distanceToSquared(st.P) > 9; st.P.copy(c); if (s.vel && Number.isFinite(s.vel.x + s.vel.y + s.vel.z)) st.vel.lerp(s.vel, st.init ? damp(12, dt) : 1);
      // ---- surface frame
      a.copy(s.climbNormal && s.climbNormal.lengthSq() > .1 ? s.climbNormal : Y).normalize(); if (st.init) { if (st.up.dot(a) < -.98) st.up.x += .05; st.up.lerp(a, damp(8, dt)).normalize(); } else st.up.copy(a);
      const yaw = Number.isFinite(s.yaw) ? s.yaw : 0; b.set(-Math.sin(yaw), 0, -Math.cos(yaw)); const spd = st.vel.length();
      if (st.up.y < .75 && spd > .25) b.copy(st.vel); b.addScaledVector(st.up, -b.dot(st.up)); if (b.lengthSq() < .01) { b.copy(Y).addScaledVector(st.up, -st.up.y); } if (b.lengthSq() < 1e-4) b.copy(st.fwd); b.normalize();
      if (st.init) { if (st.fwd.dot(b) < -.98) st.fwd.add(a.crossVectors(st.up, st.fwd).multiplyScalar(.1)); st.fwd.lerp(b, damp(9, dt)); st.fwd.addScaledVector(st.up, -st.fwd.dot(st.up)); if (st.fwd.lengthSq() < 1e-4) st.fwd.copy(b); st.fwd.normalize(); } else st.fwd.copy(b);
      const Q = pairQuat(st.Q, Y, NZ, st.up, st.fwd);
      // ---- gait: diagonal pairs trade places, targets lead the body by half a step
      const dur = .40 - .23 * clamp(spd / 6, 0, 1); let busy = false, worst = 0; const errs = ER;
      for (let i = 0; i < 4; i++) { const L = limbs[i]; home(L, L.to); a.copy(st.vel).addScaledVector(st.up, -st.vel.dot(st.up)); L.to.addScaledVector(a, dur * .5);
        if (api.raycast) { b.copy(L.to).addScaledVector(st.up, .8); const h = api.raycast(b, c.copy(st.up).negate(), 1.7); if (h) { L.to.copy(h.point); } }
        if (!st.init || jump) { L.at.copy(L.to); L.t = 1; L.cur.copy(L.at); } if (L.t < 1) busy = true; errs[i] = L.at.distanceTo(L.to); }
      const e0 = Math.max(errs[0], errs[1]), e1 = Math.max(errs[2], errs[3]); if (!busy) { const g0 = Math.abs(e0 - e1) < .05 ? turnGrp : e0 > e1 ? 0 : 1; if (Math.max(e0, e1) > .13 + .10 * clamp(spd, 0, 1)) { turnGrp = 1 - g0; for (const L of limbs) if (L.grp === g0) { L.t = 0; L.from.copy(L.at); L.dur = dur * (L.hand ? 1 : .92); } } }
      for (const L of limbs) { if (L.t < 1) { L.t = Math.min(1, L.t + dt / L.dur); const x = L.t, w = x * x * (3 - 2 * x); L.at.copy(L.from).lerp(L.to, w); L.cur.copy(L.at).addScaledVector(st.up, (.10 + .16 * clamp(spd / 5, 0, 1)) * Math.sin(Math.PI * x) * (L.hand ? 1.25 : 1)); } else L.cur.copy(L.at); }
      // ---- trunk hangs between the four contacts
      const swing = limbs[0].t < 1 ? Math.sin(Math.PI * limbs[0].t) : limbs[2].t < 1 ? -Math.sin(Math.PI * limbs[2].t) : 0, br = Math.sin(st.t * 1.7), run = clamp(spd / 5, 0, 1);
      st.roll = (st.roll || 0) + (swing * (.07 + .07 * run) - (st.roll || 0)) * damp(12, dt); const h = st.h + .012 * br - .03 * Math.abs(st.roll) * 6 * run;
      const rx = (out, base, ang) => out.copy(base).multiply(qa.setFromAxisAngle(X, ang));
      const Qr = q3.copy(Q).multiply(qa.setFromAxisAngle(FZ, st.roll)); const p = st.pitch;
      rx(q, Qr, -p * .42); a.set(0, h, .10).applyQuaternion(Q).add(st.P); boneMat(M[I.hips], a, q, J[I.hips]);
      q2.setFromAxisAngle(Y, -st.roll * .8); rx(q, Qr, -p * .80).multiply(q2); a.copy(J[I.spine]).applyMatrix4(M[I.hips]); boneMat(M[I.spine], a, q, J[I.spine]);
      rx(q, Qr, -p * 1.04 - .03 * br).multiply(q2); a.copy(J[I.chest]).applyMatrix4(M[I.spine]); boneMat(M[I.chest], a, q, J[I.chest], Y, 1, 1 + .012 * br); const Qch = QC.copy(q);
      // ---- neck snakes back up to look ahead, head twitches like a bad recording
      st.twAt -= dt; if (st.twAt < 0) { const on = Math.random() < .6; st.twAt = on ? .06 + .10 * Math.random() : .5 + 2.4 * Math.random(); const m = s.state === 'chase' ? .5 : 1; if (on) st.twT.setFromEuler(EU.set((Math.random() - .5) * .5 * m, (Math.random() - .5) * .9 * m, (Math.random() - .5) * 1.3 * m)); else st.twT.identity().slerp(st.tw, .25); }
      st.tw.slerp(st.twT, damp(38, dt)); const sway = .12 * Math.sin(st.t * .83);
      rx(q, Qr, -p * .72 + st.neck * .6).multiply(q2.setFromAxisAngle(Y, sway)); a.copy(J[I.neck]).applyMatrix4(M[I.chest]); boneMat(M[I.neck], a, q, J[I.neck]);
      rx(q, Qr, -p * .28 + st.neck).multiply(q2.setFromAxisAngle(Y, sway * 1.6)); a.copy(J[I.neck2]).applyMatrix4(M[I.neck]); boneMat(M[I.neck2], a, q, J[I.neck2]);
      rx(q, Qr, .04 + st.neck * .5).multiply(st.tw); a.copy(J[I.head]).applyMatrix4(M[I.neck2]); boneMat(M[I.head], a, q, J[I.head]);
      const scr = s.state === 'scream' ? 1 : 0, jw = -(st.jaw * .72 + .03 * br + scr * .05 * Math.sin(st.t * 61)); rx(q2, q, jw); a.copy(J[I.jaw]).applyMatrix4(M[I.head]); boneMat(M[I.jaw], a, q2, J[I.jaw]);
      // ---- the ribs part sideways
      const gt = Math.max(st.mouth, T.gape); st.gape += (gt - st.gape) * damp(gt > st.gape ? 13 : 6, dt); const gp = clamp(st.gape + .035 * (br + 1) + .05 * st.gape * Math.sin(st.t * 47) * (.4 + scr), 0, 1.1);
      for (const K of [A.R, A.L]) {
        const sg = K.sg; q.copy(Qch).multiply(qa.setFromAxisAngle(Y, -sg * gp * 1.30)).multiply(q2.setFromAxisAngle(FZ, -sg * gp * .10)); a.copy(K.door).applyMatrix4(M[I.chest]); boneMat(M[K.b.door], a, q, K.door);
        q.multiply(qa.setFromAxisAngle(Y, -sg * gp * .55)); a.copy(K.door2).applyMatrix4(M[K.b.door]); boneMat(M[K.b.door2], a, q, K.door2);
      }
      // ---- limbs
      for (const L of limbs) {
        const K = L.K, sg = K.sg, B = K.b;
        if (L.hand) {
          const fr = st.free, w = L.t < 1 ? Math.sin(Math.PI * L.t) : 0; a.copy(K.clav).applyMatrix4(M[I.chest]); // shoulder blade reaches with the hand
          c.copy(L.cur).sub(a).normalize(); q2.setFromAxisAngle(Y, clamp(c.dot(st.fwd), -1, 1) * sg * .34 * (1 - fr)); q.copy(Qch).multiply(q2).multiply(qa.setFromAxisAngle(FZ, sg * .22 * fr)); boneMat(M[B.clav], a, q, K.clav);
          const S = f.copy(K.S).applyMatrix4(M[B.clav]);
          // planted: palm pressed down, claws forward. free: arms flung wide or raking forward
          const tip = g.copy(L.cur).addScaledVector(st.up, .235).addScaledVector(st.fwd, -.20); const atk = s.state === 'attack', rk = Math.sin(st.t * 9 + (sg > 0 ? 0 : 2.1));
          if (fr > .001) { c.set(sg * (atk ? .32 + .12 * rk : 1.02), atk ? .10 + .38 * rk : .52 + .05 * Math.sin(st.t * 31), atk ? -1.08 - .12 * rk : -.42).applyQuaternion(Q).add(S); tip.lerp(c, fr); }
          c.set(sg * .75, .62 - (atk ? 1.1 : .5) * fr, .35).applyQuaternion(Q); const tx = tip.x, ty = tip.y, tz = tip.z; ik(S, tip, K.arm, c, B.upper, B.fore, K.S, K.E, B.upper2, B.fore2);
          a.copy(st.fwd).multiplyScalar(.80 + .1 * w).addScaledVector(st.up, -.60 - .5 * w); b.copy(st.up).multiplyScalar(.80).addScaledVector(st.fwd, .60); a.addScaledVector(c.set(sg, 0, 0).applyQuaternion(Q), .16);
          if (fr > .001) { a.lerp(c.set(sg * .45, atk ? .1 : .75, atk ? -.9 : -.5).applyQuaternion(Q), fr); b.lerp(c.set(sg * .3, atk ? 1 : .25, atk ? .1 : .95).applyQuaternion(Q), fr); }
          pairQuat(q, K.F, K.N, a, b); a.set(tx, ty, tz); boneMat(M[B.hand], a, q, K.W);
          for (let i = 0; i < 4; i++) { const F = K.fing[i]; let par = M[B.hand]; for (let j = 0; j < 3; j++) { const curl = (j === 0 ? -.10 : .02) * (1 - fr) + fr * (j === 0 ? -.35 : .22 + .12 * Math.sin(st.t * 13 + i)) + w * .35; boneMat(M[F.b[j]], F.p[j], qa.setFromAxisAngle(F.ax[j], curl), F.p[j]); M[F.b[j]].premultiply(par); par = M[F.b[j]]; } }
        } else {
          const R = f.copy(K.T).applyMatrix4(M[I.hips]); const w = L.t < 1 ? Math.sin(Math.PI * L.t) : 0; const tip = g.copy(L.cur).addScaledVector(st.up, .195 + .02 * w).addScaledVector(st.fwd, -.10); c.set(sg * .75, .25, -.85).applyQuaternion(Q); const tx = tip.x, ty = tip.y, tz = tip.z;
          ik(R, tip, K.leg, c, B.thigh, B.shin, K.T, K.K, -1, -1); q.copy(Q).multiply(qa.setFromAxisAngle(Y, -sg * .25)).multiply(q2.setFromAxisAngle(X, -w * .7)); a.set(tx, ty, tz); boneMat(M[B.foot], a, q, K.An);
        }
      }
      rig.flush(); mesh.boundingSphere.center.copy(st.P).addScaledVector(st.up, 1.1); st.init = true;
    },
    dispose() { group.removeFromParent(); mat.dispose(); rig.skel.dispose(); }
  };
  return api;
}
const NZ = new V3(0, 0, -1), FZ = new V3(0, 0, 1), ER = [0, 0, 0, 0], QC = new Q4(), EU = new THREE.Euler();
