// Arm-swing locomotion. The hand logic is a step-for-step port of Another Axiom's
// GorillaLocomotion Player.cs (MIT licence) from Unity to three.js, the same port GUTSWING uses, with GUTSWING's tuned
// Gilla gains (faster and more powerful than Gorilla Tag). Unity supplied the physics engine; here the collider does the
// casts (voxelcollider.js: sphereCast, rayCast, penetration, gather, surfaceOf) and Locomotion._simulate stands in for
// PhysX: fixed 0.02 s steps, interpolated in between, friction 0.6 and no bounce on head and body.
// BLOCKBOUND additions (not part of the port): swimming (buoyancy, water drag, arm strokes), ice friction on the body,
// and a per-hand surface record with the touched block's position.
import { Vector3, Quaternion } from 'three';
import { BLOCKS, LIQUID } from './blocks.js';

const UP = new Vector3(0, 1, 0);

export class Hit {
  constructor() { this.point = new Vector3(); this.normal = new Vector3(); this.distance = 0; this.face = -1; }
  copy(h) { this.point.copy(h.point); this.normal.copy(h.normal); this.distance = h.distance; this.face = h.face; return this; }
}

// Body friction per block id: slippery blocks (blocks.js slip, e.g. ice) let the body slide.
const FRICTION_SCALE = new Float32Array(256).fill(1);
for (const b of BLOCKS) if (b && b.slip != null) FRICTION_SCALE[b.id] = 0.1;

// Swimming. The head floats with the eyes just above the water; hands moving through water push the body the other way.
export const SWIM = {
  surfaceDrop: 0.125,   // the drawn water surface sits this far below the top of the water block
  floatAbove: 0.06,   // where the head centre floats, above that surface
  bodyBelow: 0.35,    // the point under the head that decides "in water"
  buoyK: 2.2,         // buoyancy (in g) gained per metre the head is below its floating height
  buoyMax: 1.15,      // at most 0.15 g net up: a firm float that settles quickly; deep down you drift up slowly
  drag: 1.3, dragQ: 0.3, dragY: 2.0, // per second (linear, quadratic per m/s, extra vertical)
  stroke: 1.7,        // push per (m/s)^2 of hand speed through the water
  strokeFrom: 0.35,   // slower hands do nothing (drifting, holding still)
  strokeCap: 26,      // most push one hand gives (m/s^2)
  paddleMin: 0.45,    // a hand moving edge-first still pushes this much of a flat palm
};

const PREFAB = { // values read out of the original Gorilla Rig prefab
  velocityHistorySize: 8, maxArmLength: 1.5, unStickDistance: 1, velocityLimit: 0.4,
  maxJumpSpeed: 8.64, jumpMultiplier: 1.1, minimumRaycastDistance: 0.05, // prefab 7.2; raised 1.2x Dec 31 with the gains below
  defaultSlideFactor: 0.03, defaultPrecision: 0.995,
  skin: 0.003,      // contact margin of head and body (m)
  trackJump: 0.6,   // a head that moves further than this in one frame is a tracking jump, not motion (m)
  headRadius: 0.15, bodyRadius: 0.15, bodyHeight: 0.5, bodyDown: 0.24, bodyBack: 0.06, gravity: 9.81,
  // m_Material is empty on both colliders: Unity's default physics material, friction 0.6 and no bounce.
  friction: 0.6,
  // ProjectSettings default, with Rigidbody.interpolation = Interpolate. Do not tie this to the frame rate.
  fixedStep: 0.02,
  // Travel per push. The open-source code moves the body exactly as far as the planted hand; the user plays Gilla, where the
  // same swings (3.4 steps a second, eyes 0.6 m up) carry them 1.8 times as far (floor and wall gains are tuned so the outcome matches, not the gain itself). Measured from 3D reconstructions of
  // their own two recordings: 5.4 m/s there, 3.0 m/s here. Only motion ALONG the touched surface is stretched, so standing
  // height is unchanged, and slow careful hands (below pushFrom) still move one to one. tools/testA/gilla_fit.mjs
  // Dec 31: raised about 20% because the player said running and wall climbing still felt slower than Gilla
  // (was pushGain 2.6, wallGain 1.5, maxJumpSpeed 7.2). The gain now stretches only the hand's own motion this frame,
  // not the planted hand's pull-back, which the old way also stretched: that made the head judder (up to 11 cm
  // backward snaps at higher gains), so lower gains now give more speed. Simulated: runs 4.85 -> 5.75 m/s,
  // flat-wall climb 3.48 -> 4.13 m/s, no backward frames.
  pushGain: 1.92, wallGain: 1.65, pushFrom: 0.3, pushFull: 1.0, pushCap: 8,
  // BLOCKBOUND: push kept along a slippery surface = max(slipKeepMin, 1 - slip * slipPush). Ice (slip 0.2) keeps 45%.
  slipPush: 2.75, slipKeepMin: 0.1,
};
export const GAINS = PREFAB;

// Player size (update 2): the player is S times their real size (settings.playerScale; main.js feeds loco the tracked
// poses times S and scales the rig). setScale(S) scales every length the movement uses by S, every speed by S (hand
// motion is S times faster for the same real swing) and the jump caps by sqrt(S) (jump height grows with S under the
// same gravity). Gravity, the water's drawn surface and the precisions don't change. S = 1 is exactly the old tuning.
const SCALED = {
  len: ['maxArmLength', 'unStickDistance', 'minimumRaycastDistance', 'headRadius', 'bodyRadius', 'bodyHeight', 'bodyDown', 'bodyBack',
    'floatAbove', 'bodyBelow', 'skin', 'trackJump'],
  speed: ['velocityLimit', 'pushFrom', 'pushFull', 'pushCap', 'strokeFrom', 'strokeCap'],
  root: ['maxJumpSpeed'],
  inverse: ['buoyK', 'dragQ', 'stroke'], // per metre, per m/s, per (m/s)^2
};

export class Locomotion {
  constructor(collider, options = {}) {
    Object.assign(this, PREFAB, options);
    this.collider = collider;
    this.position = new Vector3();   // rig origin (Unity: transform.position)
    this.rotation = new Quaternion(); this.yaw = 0;
    this.velocity = new Vector3();   // rigidbody velocity
    this.disableMovement = false;
    this.head = new Vector3(); this.headRotation = new Quaternion(); // world
    this.left = this._hand('left'); this.right = this._hand('right');
    this.lastHead = new Vector3(); this.lastPosition = new Vector3();
    this.history = Array.from({ length: this.velocityHistorySize }, () => new Vector3());
    this.historyIndex = 0;
    this.average = new Vector3();    // Unity: denormalizedVelocityAverage
    this.localHead = new Vector3(0, 1.5, 0); this.localHeadRotation = new Quaternion();
    this.onTouch = null;             // (side, speed, surface, point, normal): a hand touched a block, or went into water
    this.ready = false;
    Object.assign(this, SWIM, options.swim || {});
    this.inWater = false;            // the body (or head) is in water: buoyancy, drag and strokes apply
    this.headInWater = false;        // the head is below the drawn water surface
    this.waterSurface = -Infinity;   // y of the drawn surface above the player while inWater (Infinity: too deep to see)
    this._waterN = new Vector3(0, 1, 0); this._face = -1;
    this._lastLocalHead = new Vector3();
    this._end = new Vector3(); this._info = new Hit(); this._inner = new Hit();
    this._ta = new Vector3(); this._tb = new Vector3(); this._tc = new Vector3(); this._td = new Vector3();
    this._first = new Vector3(); this._proj = new Vector3(); this._target = new Vector3();
    this._move = new Vector3(); this._itL = new Vector3(); this._itR = new Vector3(); this._travel = new Vector3();
    this._n = new Vector3(); this._s0 = new Vector3(); this._s1 = new Vector3(); this._back = new Vector3();
    this._body = new Vector3(); this._bodyPrev = new Vector3(); this._shown = new Vector3(); this._clock = 0; this._lerp = false;
    this._simHead = new Vector3(0, 1.5, 0); this._simHeadRotation = new Quaternion();
    this._q = new Quaternion(); this._surface = null; this._surfaceNormal = new Vector3(0, 1, 0);
    this.scale = 1; this._base = {}; this._set = {};
    for (const g in SCALED) for (const k of SCALED[g]) this._base[k] = this._set[k] = this[k];
  }
  // The player's size (1 = real size). Lengths x S, speeds x S, jump caps x sqrt(S). A tuning field changed by hand
  // since the last call is taken as the new size-1 value.
  setScale(S) {
    S = +S; if (!(S > 0) || !Number.isFinite(S)) S = 1;
    const r = Math.sqrt(S);
    for (const g in SCALED) for (const k of SCALED[g]) {
      if (this[k] !== this._set[k]) this._base[k] = g === 'len' || g === 'speed' ? this[k] / this.scale : g === 'root' ? this[k] / Math.sqrt(this.scale) : this[k] * this.scale;
      const b = this._base[k];
      this[k] = this._set[k] = g === 'len' || g === 'speed' ? b * S : g === 'root' ? b * r : b / S;
    }
    this.scale = S;
    return this;
  }
  // hand.last: collided world position (draw the hand here). hand.rotation: world rotation of the controller.
  // hand.surface: this hand's own record of what it last touched { type, id, slip, x, y, z } (x, y, z = the block).
  _hand(side) {
    return { side, local: new Vector3(side === 'left' ? -0.25 : 0.25, 1.1, -0.25), localRotation: new Quaternion(),
      last: new Vector3(), rotation: new Quaternion(), wasTouching: false, touching: false, tracked: true, inWater: false,
      velocity: new Vector3(), _prev: new Vector3(), _d: new Vector3(), surface: { type: null, id: -1, slip: null, x: 0, y: 0, z: 0 },
      lastTouchTime: -1, normal: new Vector3(0, 1, 0) };
  }

  // --- rig transforms -------------------------------------------------------
  _world(local, out) { return out.copy(local).applyQuaternion(this.rotation).add(this.position); }
  _refresh() {
    this._world(this.localHead, this.head);
    this.headRotation.copy(this.rotation).multiply(this.localHeadRotation);
    this.left.rotation.copy(this.rotation).multiply(this.left.localRotation);
    this.right.rotation.copy(this.rotation).multiply(this.right.localRotation);
  }
  // Where the real hand is now, limited to the arm's length from the head.
  handTarget(hand, out) {
    this._world(hand.local, out).sub(this.head);
    const l = out.length();
    if (l >= this.maxArmLength) out.multiplyScalar(this.maxArmLength / l);
    return out.add(this.head);
  }

  // Put the player's head at a world position facing yaw (radians, three.js sign), with nothing carried over.
  teleport(headPos, yaw) {
    if (yaw !== undefined) {
      // yaw is the way the head should face, so take out the way the real head is turned already.
      const f = this._ta.set(0, 0, -1).applyQuaternion(this.localHeadRotation);
      const own = Math.hypot(f.x, f.z) > 0.05 ? Math.atan2(-f.x, -f.z) : 0;
      this.yaw = yaw - own; this.rotation.setFromAxisAngle(UP, this.yaw);
    }
    this.position.copy(headPos).sub(this._tb.copy(this.localHead).applyQuaternion(this.rotation));
    this.velocity.set(0, 0, 0);
    this.resetHistories();
  }
  // InitializeValues(), plus a check so a hand that starts beyond a wall is left on the near side of it.
  resetHistories() {
    this._refresh(); this._body.copy(this.position); this._shown.copy(this.position); this._lerp = false;
    this._simHead.copy(this.localHead); this._simHeadRotation.copy(this.localHeadRotation);
    this._lastLocalHead.copy(this.localHead);
    this.lastHead.copy(this.head); this.lastPosition.copy(this.position);
    for (const v of this.history) v.set(0, 0, 0);
    this.historyIndex = 0; this.average.set(0, 0, 0);
    this.resetHand(this.left); this.resetHand(this.right);
    this.ready = true;
  }
  resetHand(hand) {
    const t = this.handTarget(hand, this._target), d = this._ta.subVectors(t, this.head), l = d.length();
    const r = this.minimumRaycastDistance;
    if (this.collider.sphereCast(this.head, r, d, l, this._info)) hand.last.copy(this.head).addScaledVector(d, Math.max(0, this._info.distance - 0.002) / l);
    else hand.last.copy(t);
    hand.wasTouching = hand.touching = false;
    hand._prev.copy(hand.local); hand.velocity.set(0, 0, 0);
  }
  // The headset's own origin jumped: keep the head where it is in the game world.
  recentre() {
    const keep = this._tc.copy(this.head), fwd = this._td.set(0, 0, -1).applyQuaternion(this.headRotation);
    const vx = this.velocity.x, vy = this.velocity.y, vz = this.velocity.z;
    this.teleport(keep, Math.hypot(fwd.x, fwd.z) > 0.05 ? Math.atan2(-fwd.x, -fwd.z) : undefined);
    this.velocity.set(vx, vy, vz);
  }

  // Unity's Turn(degrees): positive turns right. Y rotation has the opposite sign in three.js.
  turn(degrees) {
    const a = -degrees * Math.PI / 180, q = this._q.setFromAxisAngle(UP, a);
    this.yaw += a; this.rotation.setFromAxisAngle(UP, this.yaw);
    this.position.sub(this.head).applyQuaternion(q).add(this.head);
    this.average.applyQuaternion(q);
    for (const v of this.history) v.applyQuaternion(q);
    // Unity leaves lastPosition and the hand anchors alone; the anchors are then swept to on the next Update.
    // The rig origin shift is not motion though, and at head height offsets it would read as a shove.
    this.lastPosition.sub(this.head).applyQuaternion(q).add(this.head);
    this._refresh();
  }

  // One rendered frame: physics first, then Update(), as Unity orders them.
  step(realDt) {
    if (!(realDt > 0)) return;
    if (!this.ready) this.resetHistories();
    if (realDt > 0.25 || this.localHead.distanceToSquared(this._lastLocalHead) > this.trackJump * this.trackJump) {
      // A long hitch or a tracking jump. Treating it as arm motion would fling the player.
      this.recentre(); return;
    }
    this._lastLocalHead.copy(this.localHead);
    const dt = Math.max(realDt, 0.001);
    if (this.collider.tick) this.collider.tick(); // blocks may have loaded or changed since the last frame
    this._trackHand(this.left, dt); this._trackHand(this.right, dt);
    this._water(dt);
    this._fixedUpdates(realDt);
    this._simHead.copy(this.localHead); this._simHeadRotation.copy(this.localHeadRotation); // physics sees the last frame's tracking
    this._refresh();
    this._update(dt);
    this._refresh();
    if (!Number.isFinite(this.position.x + this.position.y + this.position.z + this.velocity.x + this.velocity.y + this.velocity.z)) {
      this.velocity.set(0, 0, 0); this.position.copy(this._safe || this.lastPosition); this.resetHistories();
    } else { (this._safe ||= new Vector3()).copy(this.position); }
  }
  _trackHand(hand, dt) { // speed of the real hand, for hits, sounds and haptics
    hand._d.subVectors(hand.local, hand._prev).applyQuaternion(this.rotation); // this frame's hand motion, for _gain
    this._ta.copy(hand._d).multiplyScalar(1 / dt);
    hand.velocity.lerp(this._ta, 0.6); hand._prev.copy(hand.local);
  }

  // --- rigidbody: mass 1, no drag, rotation frozen ----------------------------
  // Unity runs as many 0.02 s steps as the clock allows, then shows a pose between the last two. Writing the
  // transform (which Player.Update does whenever a hand pushes) moves the body there and stops the blending
  // until the next step. All of that is visible in how far a hop carries, so it is copied here.
  _fixedUpdates(dt) {
    const h = this.fixedStep;
    if (!this.position.equals(this._shown)) { this._body.copy(this.position); this._lerp = false; }
    this._clock += dt;
    while (this._clock >= h - 1e-9) { this._clock -= h; this._bodyPrev.copy(this._body); this._lerp = true; this._simulate(h); }
    if (this._lerp) this.position.lerpVectors(this._bodyPrev, this._body, Math.max(0, this._clock / h));
    this._shown.copy(this.position);
  }
  // Where the two colliders sit. The capsule hangs off the camera, so its place follows every turn of the head,
  // nods included; only its rotation is kept upright.
  _shapes() {
    const c = this._ta.copy(this._simHead).applyQuaternion(this.rotation).add(this._body);
    this._q.copy(this.rotation).multiply(this._simHeadRotation);
    const half = this.bodyHeight / 2 - this.bodyRadius;
    this._s0.set(0, -this.bodyDown, this.bodyBack).applyQuaternion(this._q).add(c); this._s0.y -= half;
    this._s1.copy(this._s0); this._s1.y += half * 2;
    return c;
  }
  _simulate(h) {
    const v = this.velocity, col = this.collider; v.y -= this.gravity * h;
    if (this.inWater) this._swimPhysics(h);
    this._contacts();
    const n = Math.max(1, Math.min(40, Math.ceil(v.length() * h / 0.06))), k = h / n;
    for (let i = 0; i < n; i++) {
      this._body.addScaledVector(v, k);
      for (let j = 0; j < 6; j++) { // anything run into on the way: out of it, and a landing's worth of friction
        const head = this._shapes(); let depth = col.penetration(this._s0, this._s1, this.bodyRadius, this._n), id = col._penId | 0;
        const hd = col.penetration(head, head, this.headRadius, this._tb); if (hd > depth) { depth = hd; this._n.copy(this._tb); id = col._penId | 0; }
        if (depth <= 0) break;
        this._body.addScaledVector(this._n, depth);
        const into = -v.dot(this._n); if (into <= 0) continue;
        v.addScaledVector(this._n, into);
        const t = this._tc.copy(v).addScaledVector(this._n, -v.dot(this._n)), tl = t.length();
        if (tl > 0) v.addScaledVector(t, -Math.min(tl, this.friction * FRICTION_SCALE[id & 255] * into) / tl);
      }
    }
  }
  // Coulomb friction at everything already being touched: normal impulse first, then up to 0.6 of it sideways.
  _contacts() {
    const col = this.collider, skin = this.skin, L = col._list, v = this.velocity; col._listN = 0;
    const head = this._shapes(); col.gather(this._s0, this._s1, this.bodyRadius + skin); col.gather(head, head, this.headRadius + skin);
    let n = col._listN; if (!n) return;
    for (let i = 1; i < n; i++) { const c = L[i]; let j = i; while (j && L[j - 1].depth < c.depth) { L[j] = L[j - 1]; j--; } L[j] = c; } // deepest first
    let m = 0;
    for (let i = 0; i < n; i++) { // a point on the plane of a deeper contact is only that surface's next triangle
      const c = L[i]; let same = false;
      for (let j = 0; j < m && !same; j++) { const o = L[j]; same = Math.abs(this._tc.subVectors(c.p, o.p).dot(o.n)) < 0.004 && c.n.dot(o.n) > 0.5; }
      if (!same) { L[i] = L[m]; L[m++] = c; }
    }
    for (let it = 0; it < (m > 1 ? 6 : 1); it++) for (let i = 0; i < m; i++) {
      const c = L[i], was = c.jn; c.jn = Math.max(0, was - v.dot(c.n)); v.addScaledVector(c.n, c.jn - was);
      const t = this._tc.copy(v).addScaledVector(c.n, -v.dot(c.n)), old = this._td.copy(c.jt);
      c.jt.sub(t); const l = c.jt.length(), lim = this.friction * FRICTION_SCALE[(c.id | 0) & 255] * c.jn; if (l > lim) c.jt.multiplyScalar(lim / l);
      v.add(c.jt).sub(old);
    }
  }

  // --- Player.Update() ------------------------------------------------------
  _update(dt) {
    const L = this.left, R = this.right, move = this._move.set(0, 0, 0);
    const itL = this._itL.set(0, 0, 0), itR = this._itR.set(0, 0, 0), r = this.minimumRaycastDistance, p = this.defaultPrecision;
    const drop = 2 * 9.8 * dt * dt;
    let leftHit = false, rightHit = false;

    // first pass: is each hand pushing on something?
    this.handTarget(L, this._travel).sub(L.last); this._travel.y -= drop;
    if (this.iterativeCollisionSphereCast(L.last, r, this._travel, p, true)) {
      const cur = this.handTarget(L, this._target);
      // Once touching, the touch point is that hand's zero until it leaves the surface.
      itL.subVectors(L.wasTouching ? L.last : this._end, cur); if (L.wasTouching) { this._gain(itL, L, dt); this._slip(itL); }
      this.velocity.set(0, 0, 0);
      leftHit = true; this._mark(L);
    }
    this.handTarget(R, this._travel).sub(R.last); this._travel.y -= drop;
    if (this.iterativeCollisionSphereCast(R.last, r, this._travel, p, true)) {
      const cur = this.handTarget(R, this._target);
      itR.subVectors(R.wasTouching ? R.last : this._end, cur); if (R.wasTouching) { this._gain(itR, R, dt); this._slip(itR); }
      this.velocity.set(0, 0, 0);
      rightHit = true; this._mark(R);
    }

    // both hands share the work, one hand does it alone
    move.addVectors(itL, itR);
    if ((leftHit || L.wasTouching) && (rightHit || R.wasTouching)) move.multiplyScalar(0.5);

    // the head must not go through anything
    this._travel.copy(this.head).add(move).sub(this.lastHead);
    if (this.iterativeCollisionSphereCast(this.lastHead, this.headRadius, this._travel, p, false)) {
      move.subVectors(this._end, this.lastHead);
      const d = this._ta.copy(this.head).sub(this.lastHead).add(move);
      if (this.collider.rayCast(this.lastHead, d, d.length() + this.headRadius * p * 0.999, this._info)) move.subVectors(this.lastHead, this.head);
    }
    if (move.lengthSq() >= 9.99999944e-11 /* Vector3 != */) { this.position.add(move); this._world(this.localHead, this.head); }
    this.lastHead.copy(this.head);

    // final hand positions
    this._travel.copy(this.handTarget(L, this._target)).sub(L.last);
    if (this.iterativeCollisionSphereCast(L.last, r, this._travel, p, !((leftHit || L.wasTouching) && (rightHit || R.wasTouching)))) {
      L.last.copy(this._end); leftHit = true; this._mark(L);
    } else this.handTarget(L, L.last);
    this._noteTouch(L, leftHit);
    this._travel.copy(this.handTarget(R, this._target)).sub(R.last);
    if (this.iterativeCollisionSphereCast(R.last, r, this._travel, p, !((leftHit || L.wasTouching) && (rightHit || R.wasTouching)))) {
      R.last.copy(this._end); rightHit = true; this._mark(R);
    } else this.handTarget(R, R.last);
    this._noteTouch(R, rightHit);

    this._storeVelocities(dt);

    if ((rightHit || leftHit) && !this.disableMovement) {
      const m = this.average.length();
      if (m > this.velocityLimit) {
        this.velocity.copy(this.average).multiplyScalar(m * this.jumpMultiplier > this.maxJumpSpeed ? this.maxJumpSpeed / m : this.jumpMultiplier);
      }
    }

    leftHit = this._unstick(L, leftHit); rightHit = this._unstick(R, rightHit);
    L.wasTouching = L.touching = leftHit; R.wasTouching = R.touching = rightHit;
  }
  _gain(push, hand, dt) {
    // Stretch only the hand's own motion along the surface (not the anchor's pull-back, which would feed back as judder).
    if (this.pushGain === 1 && this.wallGain === 1) return; const n = this._surfaceNormal, t = this._td.copy(hand._d).negate(), k = t.dot(n); t.addScaledVector(n, -k); const v = t.length() / dt;
    if (v <= this.pushFrom) return; const w = Math.min(1, (v - this.pushFrom) / (this.pushFull - this.pushFrom)), G = this.wallGain + (this.pushGain - this.wallGain) * Math.min(1, Math.max(0, n.y) * 1.4), g = Math.min(1 + (G - 1) * w, Math.max(1, this.pushCap / v));
    push.addScaledVector(t, g - 1);
  }
  // BLOCKBOUND: on a slippery block (blocks.js slip, e.g. ice) a planted hand slides, so only part of its push along the
  // surface moves the body. (Player.cs's slip only moves the stored touch point, which a one-hand push never feels.)
  _slip(push) {
    const s = this._surface; if (!s || s.slip == null || !(this.slipPush > 0)) return;
    const keep = Math.max(this.slipKeepMin, 1 - s.slip * this.slipPush); if (keep >= 1) return;
    const n = this._surfaceNormal, k = push.dot(n); this._tc.copy(push).addScaledVector(n, -k);
    push.addScaledVector(this._tc, keep - 1);
  }
  _unstick(hand, colliding) {
    if (!colliding) return false;
    const cur = this.handTarget(hand, this._target);
    if (cur.distanceTo(hand.last) <= this.unStickDistance) return true;
    const d = this._ta.subVectors(cur, this.head), r = this.minimumRaycastDistance;
    if (this.collider.sphereCast(this.head, r * this.defaultPrecision, d, d.length() - r, this._info)) return true;
    hand.last.copy(cur);
    return false;
  }
  _mark(hand) {
    const s = this._surface, o = hand.surface;
    if (s) { o.type = s.type; o.id = s.id; o.slip = s.slip; if (this.collider.blockOf) this.collider.blockOf(this._face, o); }
    else { o.type = null; o.id = -1; o.slip = null; }
    hand.normal.copy(this._surfaceNormal);
  }
  _noteTouch(hand, now) {
    if (now && !hand.wasTouching && this.onTouch) this.onTouch(hand.side, this._ta.copy(hand.velocity).add(this.velocity).length(), hand.surface, hand.last, hand.normal);
  }
  _storeVelocities(dt) {
    this.historyIndex = (this.historyIndex + 1) % this.velocityHistorySize;
    const slot = this.history[this.historyIndex];
    const v = this._ta.subVectors(this.position, this.lastPosition).multiplyScalar(1 / dt);
    this.average.addScaledVector(v, 1 / this.velocityHistorySize).addScaledVector(slot, -1 / this.velocityHistorySize);
    slot.copy(v); this.lastPosition.copy(this.position);
  }

  // --- swimming (BLOCKBOUND) ---------------------------------------------------
  // Once a frame, before physics: which parts are in water, where its surface is, hand strokes, splash touches.
  _water(dt) {
    const col = this.collider, hd = this.head;
    if (!col.blockAt) { this.inWater = this.headInWater = false; return; }
    const by = hd.y - this.bodyBelow, headIn = LIQUID[col.blockAt(hd.x, hd.y, hd.z)] === 1, bodyIn = LIQUID[col.blockAt(hd.x, by, hd.z)] === 1;
    this.inWater = headIn || bodyIn;
    if (this.inWater) {
      const X = Math.floor(hd.x), Z = Math.floor(hd.z); let y = Math.floor(bodyIn ? by : hd.y), n = 0;
      while (n < 8 && LIQUID[col.id(X, y + 1, Z)] === 1) { y++; n++; }
      this.waterSurface = n >= 8 ? Infinity : y + 1 - this.surfaceDrop;
      this.headInWater = hd.y < this.waterSurface;
    } else { this.waterSurface = -Infinity; this.headInWater = false; }
    for (let i = 0; i < 2; i++) {
      const h = i ? this.right : this.left, p = h.last;
      const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z), id = col.id(x, y, z);
      // in water: inside a water block and below its drawn surface (the block above is water too, or p is low enough)
      const inW = LIQUID[id] === 1 && (LIQUID[col.id(x, y + 1, z)] === 1 || p.y < y + 1 - this.surfaceDrop);
      if (inW && !h.inWater && this.onTouch) {
        const o = h.surface; o.type = 'water'; o.id = id; o.slip = null; o.x = x; o.y = y; o.z = z;
        this.onTouch(h.side, this._ta.copy(h.velocity).add(this.velocity).length(), o, p, this._waterN.set(0, 1, 0));
      }
      h.inWater = inW;
      if (!inW || !this.inWater || h.wasTouching) continue;
      // A stroke: the hand's motion through the water (relative to the body), squared, pushes the body the other way.
      // A flat palm pushes fully, a hand slicing edge-first much less, so a feathered recovery stroke costs little.
      const u = this._ta.copy(h.velocity), sp = u.length();
      if (sp <= this.strokeFrom) continue;
      const palm = this._tb.set(1, 0, 0).applyQuaternion(h.rotation), face = Math.abs(palm.dot(u)) / sp;
      const a = Math.min(this.strokeCap, this.stroke * (this.paddleMin + (1 - this.paddleMin) * face) * (sp - this.strokeFrom) * sp);
      this.velocity.addScaledVector(u, -a * dt / sp);
    }
  }
  // Each fixed step while in water: buoyancy that floats the head at the surface, and water drag.
  _swimPhysics(h) {
    const v = this.velocity, head = this._shapes();
    const eq = this.waterSurface + this.floatAbove;
    const f = eq === Infinity ? this.buoyMax : Math.min(this.buoyMax, Math.max(0, 1 + (eq - head.y) * this.buoyK));
    v.y += this.gravity * f * h;
    const sub = this.headInWater ? 1 : 0.7, sp = v.length(), k = (this.drag + this.dragQ * sp) * sub * h;
    v.x /= 1 + k; v.z /= 1 + k; v.y /= 1 + k + this.dragY * sub * h;
  }

  // Result goes to this._end.
  iterativeCollisionSphereCast(start, radius, movement, precision, singleHand) {
    const info = this._info, first = this._first, proj = this._proj;
    if (this.collisionsSphereCast(start, radius * precision, movement, precision, info)) {
      // Slide a touch along the surface: two planted hands then do not lock 100%.
      first.copy(this._end);
      const s = this.collider.surfaceOf(info.face);
      this._surface = s; this._face = info.face; this._surfaceNormal.copy(info.normal);
      const slip = s && s.slip != null ? s.slip : singleHand ? 0.001 : this.defaultSlideFactor;
      proj.copy(start).add(movement).sub(first).projectOnPlane(info.normal).multiplyScalar(slip);
      if (this.collisionsSphereCast(first, radius, proj, precision * precision, info)) return true;
      const from = this._tc.copy(proj).add(first), to = this._td.copy(start).add(movement).sub(from);
      if (this.collisionsSphereCast(from, radius, to, precision * precision * precision, info)) return true;
      this._end.copy(first); // slid round a corner somehow: do not slide
      return true;
    }
    // Smaller cast for when the first one began in contact and so missed.
    const m = movement.length();
    if (m > 1e-5) {
      const dir = this._tc.copy(movement).multiplyScalar((m + radius * precision * 0.34) / m);
      if (this.collisionsSphereCast(start, radius * precision * 0.66, dir, precision * 0.66, info)) {
        this._surface = this.collider.surfaceOf(info.face); this._face = info.face; this._surfaceNormal.copy(info.normal);
        this._end.copy(start);
        return true;
      }
    }
    this._end.set(0, 0, 0);
    return false;
  }

  collisionsSphereCast(start, radius, movement, precision, info) {
    const inner = this._inner, c = this.collider, len = movement.length(), end = this._end;
    // `start` or `movement` may alias a scratch vector but never _end/_tb, which are written here.
    if (c.sphereCast(start, radius * precision, movement, len + radius * (1 - precision), info)) {
      const d = this._tb.copy(info.point).addScaledVector(info.normal, radius).sub(start), dl = d.length();
      if (c.sphereCast(start, radius * precision * precision, d, dl + radius * (1 - precision * precision), inner)) {
        const t = Math.max(0, info.distance - radius * (1 - precision * precision));
        end.copy(start).addScaledVector(d, dl > 1e-5 ? t / dl : 0);
        info.copy(inner);
      } else if (c.rayCast(start, d, dl + radius * precision * precision * 0.999, inner)) {
        end.copy(start); info.copy(inner);
      } else end.copy(start).add(d);
      return true;
    }
    if (c.rayCast(start, movement, len + radius * precision * 0.999, info)) { end.copy(start); return true; }
    end.set(0, 0, 0);
    return false;
  }
}
