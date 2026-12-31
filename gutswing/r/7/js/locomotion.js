// Arm-swing locomotion. The hand logic is a step-for-step port of Another Axiom's
// GorillaLocomotion Player.cs (MIT licence, see vendor/LICENSES.txt) from Unity to three.js.
// Unity supplied the physics engine; here Collider does the casts and Locomotion._simulate stands in for PhysX:
// fixed 0.02 s steps, interpolated in between, default physics material (friction 0.6, no bounce) on head and body.
import { Vector3, Quaternion, Line3 } from 'three';
import { MeshBVH, SAH } from 'three-mesh-bvh';

const EPS = 1e-9;
const UP = new Vector3(0, 1, 0);

export class Hit {
  constructor() { this.point = new Vector3(); this.normal = new Vector3(); this.distance = 0; this.face = -1; }
  copy(h) { this.point.copy(h.point); this.normal.copy(h.normal); this.distance = h.distance; this.face = h.face; return this; }
}

// Static triangle soup with the three queries the game needs.
// Matches Unity's rules: back faces are ignored, and so are triangles a cast already overlaps at its start.
export class Collider {
  constructor(geometry, surfaceOf) {
    this.geometry = geometry;
    this.surfaceOf = surfaceOf || (() => null);
    // "indirect" leaves the index order alone, so surfaceOf(faceIndex) stays valid.
    this.bvh = geometry.boundsTree || new MeshBVH(geometry, { indirect: true, strategy: SAH, maxLeafTris: 6 });
    this._o = new Vector3(); this._d = new Vector3(); this._r = 0; this._best = 0; this._hit = null; this._found = false;
    this._seg = new Line3(); this._c1 = new Vector3(); this._c2 = new Vector3(); this._n = new Vector3();
    this._ab = new Vector3(); this._ac = new Vector3(); this._depth = 0; this._pushN = new Vector3();
    this._pen = new Vector3(); this._ov = Array.from({ length: 8 }, () => ({ n: new Vector3(), d: 0 })); this._ovN = 0; this._skip = 0;
    this._list = Array.from({ length: 48 }, () => ({ n: new Vector3(), p: new Vector3(), depth: 0, jn: 0, jt: new Vector3() })); this._listN = 0;
    this._cast = {
      boundsTraverseOrder: (box) => this._enter(box),
      intersectsBounds: (box, leaf, score) => (score === undefined ? this._enter(box) : score) <= this._best,
      intersectsTriangle: (tri, i) => {
        if (this._r > 0) this._sweepTri(tri.a, tri.b, tri.c, i); else this._rayTri(tri.a, tri.b, tri.c, i);
        return false;
      },
    };
    this._overlap = {
      intersectsBounds: (box) => {
        const s = this._seg, r = this._r;
        return Math.min(s.start.x, s.end.x) - r <= box.max.x && Math.max(s.start.x, s.end.x) + r >= box.min.x
          && Math.min(s.start.y, s.end.y) - r <= box.max.y && Math.max(s.start.y, s.end.y) + r >= box.min.y
          && Math.min(s.start.z, s.end.z) - r <= box.max.z && Math.max(s.start.z, s.end.z) + r >= box.min.z;
      },
      intersectsTriangle: (tri) => { this._overlapTri(tri); return false; },
    };
  }
  // Unity skips a collider the cast starts inside. One mesh holds the whole world here, so "a collider" is the smooth
  // surface around the overlapped triangle: its neighbours must not answer in its place with an edge-on normal.
  _skipped(x, y, z, nx, ny, nz) {
    for (let k = 0; k < this._skip; k++) { const o = this._ov[k]; if (nx * o.n.x + ny * o.n.y + nz * o.n.z > 0.6 && Math.abs(x * o.n.x + y * o.n.y + z * o.n.z - o.d) < 0.02) return true; }
    return false;
  }

  // Distance along the ray at which it enters the box grown by the sphere radius.
  _enter(box) {
    const o = this._o, d = this._d, r = this._r;
    let t0 = 0, t1 = Infinity;
    for (let k = 0; k < 3; k++) {
      const oo = k === 0 ? o.x : k === 1 ? o.y : o.z, dd = k === 0 ? d.x : k === 1 ? d.y : d.z;
      const lo = (k === 0 ? box.min.x : k === 1 ? box.min.y : box.min.z) - r;
      const hi = (k === 0 ? box.max.x : k === 1 ? box.max.y : box.max.z) + r;
      if (Math.abs(dd) < 1e-12) { if (oo < lo || oo > hi) return Infinity; continue; }
      let a = (lo - oo) / dd, b = (hi - oo) / dd;
      if (a > b) { const s = a; a = b; b = s; }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return Infinity;
    }
    return t0;
  }

  _rayTri(a, b, c, i) {
    const o = this._o, d = this._d;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
    const px = d.y * acz - d.z * acy, py = d.z * acx - d.x * acz, pz = d.x * acy - d.y * acx;
    const det = abx * px + aby * py + abz * pz;
    if (det <= 1e-14) return; // back face or edge-on
    const sx = o.x - a.x, sy = o.y - a.y, sz = o.z - a.z;
    const u = sx * px + sy * py + sz * pz;
    if (u < 0 || u > det) return;
    const qx = sy * abz - sz * aby, qy = sz * abx - sx * abz, qz = sx * aby - sy * abx;
    const v = d.x * qx + d.y * qy + d.z * qz;
    if (v < 0 || u + v > det) return;
    const t = (acx * qx + acy * qy + acz * qz) / det;
    if (t < 0 || t > this._best) return;
    this._best = t; this._found = true;
    const h = this._hit;
    h.normal.set(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx).normalize();
    h.point.copy(o).addScaledVector(d, t); h.distance = t; h.face = i;
  }

  _accept(t, qx, qy, qz, i) {
    if (t < 0 || t > this._best) return;
    const h = this._hit, o = this._o, d = this._d, r = this._r;
    if (this._skip && this._skipped(qx, qy, qz, (o.x + d.x * t - qx) / r, (o.y + d.y * t - qy) / r, (o.z + d.z * t - qz) / r)) return;
    this._best = t; this._found = true;
    h.point.set(qx, qy, qz); h.distance = t; h.face = i;
    h.normal.set(o.x + d.x * t - qx, o.y + d.y * t - qy, o.z + d.z * t - qz).normalize();
  }

  _sweepTri(a, b, c, i) {
    const o = this._o, d = this._d, r = this._r;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
    let nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (nl < 1e-12) return;
    nx /= nl; ny /= nl; nz /= nl;
    const nd = nx * d.x + ny * d.y + nz * d.z;
    if (nd >= 0) return; // moving away from, or along, the visible side
    const h = nx * (o.x - a.x) + ny * (o.y - a.y) + nz * (o.z - a.z);
    if (h < -r || h + nd * this._best > r) return; // fully behind, or never reaches the plane
    closest(o, a, b, c, this._c1);
    if (this._c1.distanceToSquared(o) <= r * r) { // already overlapping
      if (!this._skip && this._ovN < 8) { const v = this._ov[this._ovN++]; v.n.set(nx, ny, nz); v.d = nx * a.x + ny * a.y + nz * a.z; }
      return;
    }
    if (h >= r) { // flat of the triangle
      const t = (r - h) / nd;
      const qx = o.x + d.x * t - nx * r, qy = o.y + d.y * t - ny * r, qz = o.z + d.z * t - nz * r;
      if (inside(qx, qy, qz, a, b, c, nx, ny, nz)) { this._accept(t, qx, qy, qz, i); return; }
    }
    this._edge(a, b, i); this._edge(b, c, i); this._edge(c, a, i);
    this._corner(a, i); this._corner(b, i); this._corner(c, i);
  }

  _corner(p, i) {
    const o = this._o, d = this._d, r = this._r;
    const mx = o.x - p.x, my = o.y - p.y, mz = o.z - p.z;
    const b = mx * d.x + my * d.y + mz * d.z, c = mx * mx + my * my + mz * mz - r * r;
    if (c <= 0 || b >= 0) return;
    const disc = b * b - c;
    if (disc < 0) return;
    this._accept(-b - Math.sqrt(disc), p.x, p.y, p.z, i);
  }

  _edge(p, q, i) {
    const o = this._o, d = this._d, r = this._r;
    const ex = q.x - p.x, ey = q.y - p.y, ez = q.z - p.z, mx = o.x - p.x, my = o.y - p.y, mz = o.z - p.z;
    const ee = ex * ex + ey * ey + ez * ez, ed = ex * d.x + ey * d.y + ez * d.z, em = ex * mx + ey * my + ez * mz;
    const a = ee - ed * ed;
    if (a < 1e-12 * ee) return; // parallel: the corners cover it
    const md = mx * d.x + my * d.y + mz * d.z, mm = mx * mx + my * my + mz * mz;
    const b = ee * md - ed * em, c = ee * (mm - r * r) - em * em;
    const disc = b * b - a * c;
    if (disc < 0) return;
    const t = (-b - Math.sqrt(disc)) / a;
    const s = (em + t * ed) / ee;
    if (t < 0 || s < 0 || s > 1) return;
    this._accept(t, p.x + ex * s, p.y + ey * s, p.z + ez * s, i);
  }

  _run(origin, r, dir, dist, hit) {
    const l = dir.length();
    if (!(l > EPS) || !(dist > 0)) return false; // like Unity, a cast with no direction hits nothing
    this._o.copy(origin); this._d.copy(dir).multiplyScalar(1 / l);
    this._r = r; this._best = dist; this._hit = hit; this._found = false; this._ovN = this._skip = 0;
    this.bvh.shapecast(this._cast);
    if (this._found && this._ovN) { this._skip = this._ovN; this._best = dist; this._found = false; this.bvh.shapecast(this._cast); this._skip = 0; }
    return this._found;
  }
  sphereCast(origin, r, dir, dist, hit) { return this._run(origin, r, dir, dist, hit); }
  rayCast(origin, dir, dist, hit) { return this._run(origin, 0, dir, dist, hit); }

  _overlapTri(tri) {
    const { a, b, c } = tri, n = this._n, s = this._seg, p = this._c1, q = this._c2;
    n.crossVectors(this._ab.subVectors(b, a), this._ac.subVectors(c, a));
    const l = n.length();
    if (l < 1e-12) return;
    n.multiplyScalar(1 / l);
    // Whole capsule behind the face: one-sided meshes ignore it.
    const h0 = n.dot(p.subVectors(s.start, a)), h1 = n.dot(p.subVectors(s.end, a));
    if (h0 < 0 && h1 < 0) return;
    if (s.start.distanceToSquared(s.end) < 1e-10) { closest(s.start, a, b, c, p); q.copy(s.start); }
    else tri.closestPointToSegment(s, p, q);
    const dist = p.distanceTo(q);
    let depth;
    if (dist < 1e-6) { depth = this._r - Math.min(h0, h1); this._pen.copy(n); }
    else { depth = this._r - dist; this._pen.subVectors(q, p).multiplyScalar(1 / dist); if (this._pen.dot(n) < 0) return; }
    if (this._gather) { if (depth > 0 && this._listN < this._list.length) { const k = this._list[this._listN++]; k.n.copy(this._pen); k.p.copy(p); k.depth = depth; k.jn = 0; k.jt.set(0, 0, 0); } return; }
    if (depth > this._depth) { this._depth = depth; this._pushN.copy(this._pen); this._found = true; }
  }
  // Everything within r of a capsule, appended to this._list (clear _listN first).
  gather(start, end, r) { this._seg.start.copy(start); this._seg.end.copy(end); this._r = r; this._gather = true; this.bvh.shapecast(this._overlap); this._gather = false; }
  // Deepest overlap of a capsule (or a sphere when start === end). Returns depth, writes the push direction.
  penetration(start, end, r, outNormal) {
    this._seg.start.copy(start); this._seg.end.copy(end); this._r = r; this._depth = 1e-5; this._found = false;
    this.bvh.shapecast(this._overlap);
    if (!this._found) return 0;
    outNormal.copy(this._pushN);
    return this._depth;
  }
}

function inside(x, y, z, a, b, c, nx, ny, nz) {
  return side(x, y, z, a, b, nx, ny, nz) && side(x, y, z, b, c, nx, ny, nz) && side(x, y, z, c, a, nx, ny, nz);
}
function side(x, y, z, p, q, nx, ny, nz) {
  const ex = q.x - p.x, ey = q.y - p.y, ez = q.z - p.z, mx = x - p.x, my = y - p.y, mz = z - p.z;
  return (ey * mz - ez * my) * nx + (ez * mx - ex * mz) * ny + (ex * my - ey * mx) * nz >= -1e-10;
}
// Closest point on a triangle (Ericson, Real-Time Collision Detection 5.1.5), no allocation.
function closest(p, a, b, c, out) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return out.copy(a);
  const bpx = p.x - b.x, bpy = p.y - b.y, bpz = p.z - b.z;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out.copy(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return out.set(a.x + abx * v, a.y + aby * v, a.z + abz * v); }
  const cpx = p.x - c.x, cpy = p.y - c.y, cpz = p.z - c.z;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out.copy(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return out.set(a.x + acx * w, a.y + acy * w, a.z + acz * w); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return out.set(b.x + (c.x - b.x) * w, b.y + (c.y - b.y) * w, b.z + (c.z - b.z) * w);
  }
  const k = 1 / (va + vb + vc), v = vb * k, w = vc * k;
  return out.set(a.x + abx * v + acx * w, a.y + aby * v + acy * w, a.z + abz * v + acz * w);
}

const PREFAB = { // values read out of the original Gorilla Rig prefab
  velocityHistorySize: 8, maxArmLength: 1.5, unStickDistance: 1, velocityLimit: 0.4,
  maxJumpSpeed: 8.64, jumpMultiplier: 1.1, minimumRaycastDistance: 0.05, // prefab 7.2; raised 1.2x Dec 31 with the gains below
  defaultSlideFactor: 0.03, defaultPrecision: 0.995,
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
    this.onTouch = null;             // (side, speed, surface, point, normal)
    this.held = null;                // Vector3 while a monster has this player in its fist: where the head belongs (set every frame by modes.js)
    this.ready = false;
    this._lastLocalHead = new Vector3();
    this._end = new Vector3(); this._info = new Hit(); this._inner = new Hit();
    this._ta = new Vector3(); this._tb = new Vector3(); this._tc = new Vector3(); this._td = new Vector3();
    this._first = new Vector3(); this._proj = new Vector3(); this._target = new Vector3();
    this._move = new Vector3(); this._itL = new Vector3(); this._itR = new Vector3(); this._travel = new Vector3();
    this._n = new Vector3(); this._s0 = new Vector3(); this._s1 = new Vector3(); this._back = new Vector3();
    this._body = new Vector3(); this._bodyPrev = new Vector3(); this._shown = new Vector3(); this._clock = 0; this._lerp = false;
    this._simHead = new Vector3(0, 1.5, 0); this._simHeadRotation = new Quaternion();
    this._q = new Quaternion(); this._surface = null; this._surfaceNormal = new Vector3(0, 1, 0);
  }
  _hand(side) {
    return { side, local: new Vector3(side === 'left' ? -0.25 : 0.25, 1.1, -0.25), localRotation: new Quaternion(),
      last: new Vector3(), rotation: new Quaternion(), wasTouching: false, touching: false, tracked: true,
      velocity: new Vector3(), _prev: new Vector3(), _d: new Vector3(), surface: null, lastTouchTime: -1, normal: new Vector3(0, 1, 0) };
  }
  setInfected(on) { this.jumpMultiplier = on ? 1.3 : PREFAB.jumpMultiplier; this.maxJumpSpeed = on ? 10.8 : PREFAB.maxJumpSpeed; } // infected cap was 9, raised 1.2x with the normal one (Dec 31)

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
    if (realDt > 0.25 || this.localHead.distanceToSquared(this._lastLocalHead) > 0.36) {
      // A long hitch or a tracking jump. Treating it as arm motion would fling the player.
      this.recentre(); return;
    }
    this._lastLocalHead.copy(this.localHead);
    const dt = Math.max(realDt, 0.001);
    this._trackHand(this.left, dt); this._trackHand(this.right, dt);
    if (this.held && Number.isFinite(this.held.x + this.held.y + this.held.z)) { this._carried(dt); return; }
    this._fixedUpdates(realDt);
    this._simHead.copy(this.localHead); this._simHeadRotation.copy(this.localHeadRotation); // physics sees the last frame's tracking
    this._refresh();
    this._update(dt);
    this._refresh();
    if (!Number.isFinite(this.position.x + this.position.y + this.position.z + this.velocity.x + this.velocity.y + this.velocity.z)) {
      this.velocity.set(0, 0, 0); this.position.copy(this._safe || this.lastPosition); this.resetHistories();
    } else { (this._safe ||= new Vector3()).copy(this.position); }
  }
  // Carried in a monster's fist: no physics and no pushing off anything, the body just follows the fist (eased, as the
  // fist arrives at 20 Hz) and the arms stay free to struggle. Not part of the Player.cs port; nothing here runs otherwise.
  _carried(dt) {
    const d = this._ta.subVectors(this.held, this.head).multiplyScalar(Math.min(1, dt * 14)); this.position.add(d);
    this.velocity.copy(d).multiplyScalar(1 / dt); if (this.velocity.lengthSq() > 144) this.velocity.setLength(12); this._refresh();
    for (const h of [this.left, this.right]) { this.handTarget(h, h.last); h.wasTouching = h.touching = false; }
    this.lastHead.copy(this.head); this._storeVelocities(dt);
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
    this._contacts();
    const n = Math.max(1, Math.min(40, Math.ceil(v.length() * h / 0.06))), k = h / n;
    for (let i = 0; i < n; i++) {
      this._body.addScaledVector(v, k);
      for (let j = 0; j < 6; j++) { // anything run into on the way: out of it, and a landing's worth of friction
        const head = this._shapes(); let depth = col.penetration(this._s0, this._s1, this.bodyRadius, this._n);
        const hd = col.penetration(head, head, this.headRadius, this._tb); if (hd > depth) { depth = hd; this._n.copy(this._tb); }
        if (depth <= 0) break;
        this._body.addScaledVector(this._n, depth);
        const into = -v.dot(this._n); if (into <= 0) continue;
        v.addScaledVector(this._n, into);
        const t = this._tc.copy(v).addScaledVector(this._n, -v.dot(this._n)), tl = t.length();
        if (tl > 0) v.addScaledVector(t, -Math.min(tl, this.friction * into) / tl);
      }
    }
  }
  // Coulomb friction at everything already being touched: normal impulse first, then up to 0.6 of it sideways.
  _contacts() {
    const col = this.collider, skin = 0.003, L = col._list, v = this.velocity; col._listN = 0;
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
      c.jt.sub(t); const l = c.jt.length(), lim = this.friction * c.jn; if (l > lim) c.jt.multiplyScalar(lim / l);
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
      itL.subVectors(L.wasTouching ? L.last : this._end, cur); if (L.wasTouching) this._gain(itL, L, dt);
      this.velocity.set(0, 0, 0);
      leftHit = true; this._mark(L);
    }
    this.handTarget(R, this._travel).sub(R.last); this._travel.y -= drop;
    if (this.iterativeCollisionSphereCast(R.last, r, this._travel, p, true)) {
      const cur = this.handTarget(R, this._target);
      itR.subVectors(R.wasTouching ? R.last : this._end, cur); if (R.wasTouching) this._gain(itR, R, dt);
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
  _unstick(hand, colliding) {
    if (!colliding) return false;
    const cur = this.handTarget(hand, this._target);
    if (cur.distanceTo(hand.last) <= this.unStickDistance) return true;
    const d = this._ta.subVectors(cur, this.head), r = this.minimumRaycastDistance;
    if (this.collider.sphereCast(this.head, r * this.defaultPrecision, d, d.length() - r, this._info)) return true;
    hand.last.copy(cur);
    return false;
  }
  _mark(hand) { hand.surface = this._surface; hand.normal.copy(this._surfaceNormal); }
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

  // Result goes to this._end.
  iterativeCollisionSphereCast(start, radius, movement, precision, singleHand) {
    const info = this._info, first = this._first, proj = this._proj;
    if (this.collisionsSphereCast(start, radius * precision, movement, precision, info)) {
      // Slide a touch along the surface: two planted hands then do not lock 100%.
      first.copy(this._end);
      const s = this.collider.surfaceOf(info.face);
      this._surface = s; this._surfaceNormal.copy(info.normal);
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
        this._surface = this.collider.surfaceOf(info.face); this._surfaceNormal.copy(info.normal);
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
