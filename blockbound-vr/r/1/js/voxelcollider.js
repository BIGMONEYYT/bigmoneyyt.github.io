// BLOCKBOUND collision against the block grid. Answers the same questions GUTSWING's triangle Collider answered for
// Locomotion (sphereCast, rayCast, penetration, gather, surfaceOf), but analytically against unit voxel boxes.
//
// The surface is the set of EXPOSED block faces (a solid block's face whose neighbour across it is not solid), their
// CONVEX edges (both faces beside the edge exposed) and convex corners. Faces that two solid blocks share, and the seams
// between coplanar faces of a flat floor or wall, do not exist here, so nothing snags on the joins between blocks.
// Concave edges never need testing: a sphere always meets one of the two faces first.
//
// Unity rules, as the port of Player.cs expects them:
//  - everything is one-sided: a face is only hit from the side its normal points to; a cast from inside a block leaves it;
//  - a face the cast already overlaps when it starts is ignored (and so are hits lying on that face's plane), as PhysX
//    ignores a collider the cast starts inside;
//  - the normal of a hit comes from the closest point (flat faces: the face normal; edges and corners: rounded).
// Hit.face encodes the block: id + 256 * packed(x, y, z). surfaceOf(face) reads the id; blockOf(face, out) the position.
// Blocks come from world.getBlock through a small cache. It is refreshed every frame (Locomotion.step calls tick()),
// and every world.onChange edit drops its own entry at once.
import { Vector3 } from 'three';
import { BLOCKS, SOLID, LIQUID, UNLOADED } from './blocks.js';

const GRID = 8192;               // cells in one query's local copy of the grid (the swept box plus a one-block border)
const SEG = 4;                   // long casts are cut into pieces this long (m) so the box stays small
const CACHE_BITS_XZ = 5, CACHE_BITS_Y = 4; // 32 x 16 x 32 cached cells round the player
const U = [1, 2, 0], V = [2, 0, 1]; // the two in-plane axes of a face whose normal is along axis k
const POS_X = 32768, POS_Z = 32768, POS_Y = 64; // offsets for packing a position into Hit.face

export const packFace = (id, x, y, z) => id + 256 * ((x + POS_X) + 65536 * ((z + POS_Z) + 65536 * (y + POS_Y)));

export class VoxelCollider {
  constructor(world) {
    this.world = world;
    const n = 1 << (CACHE_BITS_XZ * 2 + CACHE_BITS_Y);
    this._kx = new Int32Array(n); this._ky = new Int32Array(n); this._kz = new Int32Array(n);
    this._ks = new Int32Array(n); this._kid = new Uint8Array(n); this._epoch = 1; this._calls = 0;
    if (world && world.onChange && typeof world.onChange.add === 'function') world.onChange.add((x, y, z) => this.forget(x, y, z));
    // one query's copy of the grid
    this._g = new Uint8Array(GRID); this._gx = 0; this._gy = 0; this._gz = 0; this._nx = 0; this._nxy = 0;
    // cast state (typed arrays so the axis can be an index)
    this._O = new Float64Array(3); this._D = new Float64Array(3); this._P = new Float64Array(3); this._N = new Float64Array(3);
    this._L = new Float64Array(3); this._r = 0; this._best = 0; this._hit = null; this._found = false;
    this._ovK = new Int8Array(8); this._ovS = new Int8Array(8); this._ovC = new Float64Array(8); this._ovN = 0; this._skip = 0;
    // overlap state
    this._A = new Float64Array(3); this._B = new Float64Array(3); this._cp = new Float64Array(3); this._cq = new Float64Array(3);
    this._e0 = new Float64Array(3); this._e1 = new Float64Array(3); this._x1 = new Float64Array(3); this._x2 = new Float64Array(3);
    this._depth = 0; this._pushN = new Float64Array(3); this._penId = 0; this._gather = false;
    // contacts for Locomotion._contacts (same shape as GUTSWING's, plus the block id for friction)
    this._list = Array.from({ length: 64 }, () => ({ n: new Vector3(), p: new Vector3(), depth: 0, jn: 0, jt: new Vector3(), id: 0 })); this._listN = 0;
    // one shared surface record per block id (read only)
    this._surf = [];
    for (let i = 0; i < 256; i++) {
      const b = BLOCKS[i];
      this._surf[i] = Object.freeze({ type: b ? b.sound || 'stone' : 'stone', id: i, slip: b && b.slip != null ? b.slip : null });
    }
  }

  // ------------------------------------------------------------------ blocks
  solid(id) { return SOLID[id] === 1; }
  tick() { if (++this._epoch > 0x3fffffff) { this._epoch = 1; this._ks.fill(0); } }
  forget(x, y, z) { const i = this._slot(x, y, z); if (this._kx[i] === x && this._ky[i] === y && this._kz[i] === z) this._ks[i] = 0; }
  _slot(x, y, z) { return (x & 31) | ((z & 31) << CACHE_BITS_XZ) | ((y & 15) << (CACHE_BITS_XZ * 2)); }
  // Block id at integer coordinates.
  id(x, y, z) {
    const i = this._slot(x, y, z);
    if (this._ks[i] === this._epoch && this._kx[i] === x && this._ky[i] === y && this._kz[i] === z) return this._kid[i];
    let b = this.world.getBlock(x, y, z); b = b === undefined || b === null ? UNLOADED : b & 255;
    this._kx[i] = x; this._ky[i] = y; this._kz[i] = z; this._ks[i] = this._epoch; this._kid[i] = b;
    return b;
  }
  // Block id at a float position.
  blockAt(x, y, z) { return this.id(Math.floor(x), Math.floor(y), Math.floor(z)); }
  solidAt(x, y, z) { return SOLID[this.blockAt(x, y, z)] === 1; }
  liquidAt(x, y, z) { return LIQUID[this.blockAt(x, y, z)] === 1; }
  // Shared read-only { type: blocks[id].sound, id, slip } for a Hit.face.
  surfaceOf(face) { if (!(face >= 0)) return null; return this._surf[face % 256]; }
  // Block position of a Hit.face into out (anything with x, y, z). Returns out, or null for no face.
  blockOf(face, out) {
    if (!(face >= 0)) return null;
    let p = Math.floor(face / 256); const x = p % 65536; p = Math.floor(p / 65536); const z = p % 65536; const y = Math.floor(p / 65536);
    out.x = x - POS_X; out.y = y - POS_Y; out.z = z - POS_Z; return out;
  }
  _count() { if (++this._calls > 4000) { this._calls = 0; this.tick(); } } // refresh even if nobody calls tick()

  // Copies the blocks of [x0..x1] x [y0..y1] x [z0..z1] plus a one-block border into this._g. False if too big.
  _build(x0, y0, z0, x1, y1, z1) {
    const nx = x1 - x0 + 3, ny = y1 - y0 + 3, nz = z1 - z0 + 3;
    if (nx * ny * nz > GRID) return false;
    this._gx = x0 - 1; this._gy = y0 - 1; this._gz = z0 - 1; this._nx = nx; this._nxy = nx * ny;
    const g = this._g; let i = 0;
    for (let z = z0 - 1; z <= z1 + 1; z++) for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) g[i++] = this.id(x, y, z);
    return true;
  }

  // ------------------------------------------------------------------ casts
  sphereCast(origin, r, dir, dist, hit) { return this._run(origin, r, dir, dist, hit); }
  rayCast(origin, dir, dist, hit) { return this._run(origin, 0, dir, dist, hit); }
  _run(origin, r, dir, dist, hit) {
    this._count();
    const l = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
    if (!(l > 1e-9) || !(dist > 0)) return false; // like Unity, a cast with no direction hits nothing
    const O = this._O, D = this._D;
    D[0] = dir.x / l; D[1] = dir.y / l; D[2] = dir.z / l; this._r = r; this._hit = hit; this._ovN = 0;
    // A long cast goes in pieces, nearest first; the first piece that hits has the nearest hit.
    for (let t0 = 0; t0 < dist; t0 += SEG) {
      const len = Math.min(SEG, dist - t0);
      O[0] = origin.x + D[0] * t0; O[1] = origin.y + D[1] * t0; O[2] = origin.z + D[2] * t0;
      if (this._piece(len)) { if (t0 > 0) { hit.distance += t0; } return true; }
    }
    return false;
  }
  _piece(len) {
    const O = this._O, D = this._D, r = this._r;
    const ex = O[0] + D[0] * len, ey = O[1] + D[1] * len, ez = O[2] + D[2] * len;
    const x0 = Math.floor(Math.min(O[0], ex) - r), x1 = Math.floor(Math.max(O[0], ex) + r);
    const y0 = Math.floor(Math.min(O[1], ey) - r), y1 = Math.floor(Math.max(O[1], ey) + r);
    const z0 = Math.floor(Math.min(O[2], ez) - r), z1 = Math.floor(Math.max(O[2], ez) + r);
    if (!this._build(x0, y0, z0, x1, y1, z1)) return false;
    this._best = len; this._found = false; this._skip = 0;
    this._scan(x0, y0, z0, x1, y1, z1);
    if (this._found && this._ovN) { this._skip = this._ovN; this._best = len; this._found = false; this._scan(x0, y0, z0, x1, y1, z1); this._skip = 0; }
    return this._found;
  }
  _scan(x0, y0, z0, x1, y1, z1) {
    const g = this._g, nx = this._nx, nxy = this._nxy, r = this._r;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      let i = (x0 - this._gx) + nx * (y - this._gy) + nxy * (z - this._gz);
      for (let x = x0; x <= x1; x++, i++) {
        const id = g[i]; if (SOLID[id] !== 1) continue;
        if (this._slab(x, y, z) > this._best) continue;
        const px = SOLID[g[i + 1]] !== 1, mx = SOLID[g[i - 1]] !== 1, py = SOLID[g[i + nx]] !== 1, my = SOLID[g[i - nx]] !== 1;
        const pz = SOLID[g[i + nxy]] !== 1, mz = SOLID[g[i - nxy]] !== 1;
        if (!(px || mx || py || my || pz || mz)) continue;
        const L = this._L; L[0] = x; L[1] = y; L[2] = z;
        if (px) this._face(0, 1, x + 1, id, x, y, z); if (mx) this._face(0, -1, x, id, x, y, z);
        if (py) this._face(1, 1, y + 1, id, x, y, z); if (my) this._face(1, -1, y, id, x, y, z);
        if (pz) this._face(2, 1, z + 1, id, x, y, z); if (mz) this._face(2, -1, z, id, x, y, z);
        if (r === 0) continue;
        // convex edges: along x (y/z faces), along y (x/z faces), along z (x/y faces)
        if (py && pz) this._edge(0, 1, y + 1, 1, 2, z + 1, 1, x, id, x, y, z); if (py && mz) this._edge(0, 1, y + 1, 1, 2, z, -1, x, id, x, y, z);
        if (my && pz) this._edge(0, 1, y, -1, 2, z + 1, 1, x, id, x, y, z); if (my && mz) this._edge(0, 1, y, -1, 2, z, -1, x, id, x, y, z);
        if (px && pz) this._edge(1, 0, x + 1, 1, 2, z + 1, 1, y, id, x, y, z); if (px && mz) this._edge(1, 0, x + 1, 1, 2, z, -1, y, id, x, y, z);
        if (mx && pz) this._edge(1, 0, x, -1, 2, z + 1, 1, y, id, x, y, z); if (mx && mz) this._edge(1, 0, x, -1, 2, z, -1, y, id, x, y, z);
        if (px && py) this._edge(2, 0, x + 1, 1, 1, y + 1, 1, z, id, x, y, z); if (px && my) this._edge(2, 0, x + 1, 1, 1, y, -1, z, id, x, y, z);
        if (mx && py) this._edge(2, 0, x, -1, 1, y + 1, 1, z, id, x, y, z); if (mx && my) this._edge(2, 0, x, -1, 1, y, -1, z, id, x, y, z);
        // convex corners
        if (px || mx) {
          for (let c = 0; c < 8; c++) {
            const sx = c & 1 ? 1 : -1, sy = c & 2 ? 1 : -1, sz = c & 4 ? 1 : -1;
            if ((sx > 0 ? px : mx) && (sy > 0 ? py : my) && (sz > 0 ? pz : mz)) this._corner(sx > 0 ? x + 1 : x, sy > 0 ? y + 1 : y, sz > 0 ? z + 1 : z, sx, sy, sz, id, x, y, z);
          }
        }
      }
    }
  }
  // Distance along the cast at which it enters the voxel grown by r (Infinity: never within this piece).
  _slab(x, y, z) {
    const O = this._O, D = this._D, r = this._r; let t0 = 0, t1 = this._best;
    for (let k = 0; k < 3; k++) {
      const lo = (k === 0 ? x : k === 1 ? y : z) - r, hi = lo + 1 + 2 * r, o = O[k], d = D[k];
      if (d > -1e-12 && d < 1e-12) { if (o < lo || o > hi) return Infinity; continue; }
      let a = (lo - o) / d, b = (hi - o) / d; if (a > b) { const s = a; a = b; b = s; }
      if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return Infinity;
    }
    return t0;
  }
  // Exposed face of block (x,y,z): normal s along axis k, plane at coordinate c.
  _face(k, s, c, id, x, y, z) {
    const O = this._O, D = this._D, r = this._r, L = this._L, P = this._P, N = this._N;
    const nd = s * D[k]; if (nd >= 0) return; // moving away from, or along, the visible side
    const h = s * (O[k] - c);
    if (h < -r || h + nd * this._best > r) return; // fully behind, or never reaches the plane
    const u = U[k], v = V[k], lu = L[u], lv = L[v];
    if (r === 0) {
      if (h < 0) return; const t = h / -nd; if (t > this._best) return;
      const pu = O[u] + D[u] * t, pv = O[v] + D[v] * t;
      if (pu < lu || pu > lu + 1 || pv < lv || pv > lv + 1) return;
      P[k] = c; P[u] = pu; P[v] = pv; N[k] = s; N[u] = 0; N[v] = 0; this._accept(t, id, x, y, z); return;
    }
    const cu = O[u] < lu ? lu : O[u] > lu + 1 ? lu + 1 : O[u], cv = O[v] < lv ? lv : O[v] > lv + 1 ? lv + 1 : O[v];
    const du = O[u] - cu, dv = O[v] - cv;
    if (h * h + du * du + dv * dv <= r * r) { // already overlapping: ignored, and remembered so its plane is skipped
      if (!this._skip && this._ovN < 8) { const n = this._ovN++; this._ovK[n] = k; this._ovS[n] = s; this._ovC[n] = c; }
      return;
    }
    if (h >= r) { // flat of the face
      const t = (h - r) / -nd, qu = O[u] + D[u] * t, qv = O[v] + D[v] * t;
      if (qu >= lu && qu <= lu + 1 && qv >= lv && qv <= lv + 1) { P[k] = c; P[u] = qu; P[v] = qv; N[k] = s; N[u] = 0; N[v] = 0; this._accept(t, id, x, y, z); }
    }
  }
  // Convex edge along axis a, at coordinate pb on axis b (outward sb) and pc on axis c (outward sc), from la to la+1.
  _edge(a, b, pb, sb, c, pc, sc, la, id, x, y, z) {
    const O = this._O, D = this._D, r = this._r, P = this._P, N = this._N;
    const mb = O[b] - pb, mc = O[c] - pc, db = D[b], dc = D[c];
    const A = db * db + dc * dc; if (A < 1e-12) return; // parallel to the edge: the corners cover its ends
    const B = mb * db + mc * dc, C = mb * mb + mc * mc - r * r;
    const disc = B * B - A * C; if (disc < 0) return;
    const t = (-B - Math.sqrt(disc)) / A; if (t < 0 || t > this._best) return;
    const sa = O[a] + D[a] * t; if (sa < la || sa > la + 1) return;
    const nb = (mb + db * t) / r, nc = (mc + dc * t) / r;
    if (nb * sb < -1e-7 || nc * sc < -1e-7) return; // touching it from inside the block
    P[a] = sa; P[b] = pb; P[c] = pc; N[a] = 0; N[b] = nb; N[c] = nc; this._accept(t, id, x, y, z);
  }
  _corner(px, py, pz, sx, sy, sz, id, x, y, z) {
    const O = this._O, D = this._D, r = this._r, P = this._P, N = this._N;
    const mx = O[0] - px, my = O[1] - py, mz = O[2] - pz;
    const b = mx * D[0] + my * D[1] + mz * D[2], c = mx * mx + my * my + mz * mz - r * r;
    if (c <= 0 || b >= 0) return;
    const disc = b * b - c; if (disc < 0) return;
    const t = -b - Math.sqrt(disc); if (t > this._best) return;
    const nx = (mx + D[0] * t) / r, ny = (my + D[1] * t) / r, nz = (mz + D[2] * t) / r;
    if (nx * sx < -1e-7 || ny * sy < -1e-7 || nz * sz < -1e-7) return;
    P[0] = px; P[1] = py; P[2] = pz; N[0] = nx; N[1] = ny; N[2] = nz; this._accept(t, id, x, y, z);
  }
  _accept(t, id, x, y, z) {
    if (t < 0 || t > this._best) return;
    const P = this._P, N = this._N;
    if (this._skip) for (let k = 0; k < this._skip; k++) { const a = this._ovK[k], s = this._ovS[k]; if (N[a] * s > 0.6 && Math.abs(P[a] - this._ovC[k]) < 0.02) return; }
    this._best = t; this._found = true;
    const h = this._hit; h.point.set(P[0], P[1], P[2]); h.normal.set(N[0], N[1], N[2]); h.distance = t; h.face = packFace(id, x, y, z);
  }

  // ------------------------------------------------------------------ overlaps
  // Everything within r of a capsule, appended to this._list (clear _listN first).
  gather(start, end, r) { this._count(); this._gather = true; this._overlap(start, end, r); this._gather = false; }
  // Deepest overlap of a capsule (or a sphere when start equals end). Returns depth, writes the push direction.
  // A capsule end buried inside a block (a block put on top of the player, or the body shoved into a ledge deeper than
  // its radius) is pushed out through the nearest open face of that block, preferring up.
  penetration(start, end, r, outNormal) {
    this._count(); this._depth = 1e-5; this._found = false; this._overlap(start, end, r);
    this._buried(start, r); if (end.x !== start.x || end.y !== start.y || end.z !== start.z) this._buried(end, r);
    if (!this._found) return 0;
    outNormal.set(this._pushN[0], this._pushN[1], this._pushN[2]);
    return this._depth;
  }
  _overlap(start, end, r) {
    const A = this._A, B = this._B; A[0] = start.x; A[1] = start.y; A[2] = start.z; B[0] = end.x; B[1] = end.y; B[2] = end.z; this._r = r;
    const x0 = Math.floor(Math.min(A[0], B[0]) - r), x1 = Math.floor(Math.max(A[0], B[0]) + r);
    const y0 = Math.floor(Math.min(A[1], B[1]) - r), y1 = Math.floor(Math.max(A[1], B[1]) + r);
    const z0 = Math.floor(Math.min(A[2], B[2]) - r), z1 = Math.floor(Math.max(A[2], B[2]) + r);
    if (!this._build(x0, y0, z0, x1, y1, z1)) return;
    const g = this._g, nx = this._nx, nxy = this._nxy, L = this._L;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      let i = (x0 - this._gx) + nx * (y - this._gy) + nxy * (z - this._gz);
      for (let x = x0; x <= x1; x++, i++) {
        const id = g[i]; if (SOLID[id] !== 1) continue;
        L[0] = x; L[1] = y; L[2] = z;
        if (SOLID[g[i + 1]] !== 1) this._ovFace(0, 1, x + 1, id); if (SOLID[g[i - 1]] !== 1) this._ovFace(0, -1, x, id);
        if (SOLID[g[i + nx]] !== 1) this._ovFace(1, 1, y + 1, id); if (SOLID[g[i - nx]] !== 1) this._ovFace(1, -1, y, id);
        if (SOLID[g[i + nxy]] !== 1) this._ovFace(2, 1, z + 1, id); if (SOLID[g[i - nxy]] !== 1) this._ovFace(2, -1, z, id);
      }
    }
  }
  _ovFace(k, s, c, id) {
    const A = this._A, B = this._B, r = this._r;
    const h0 = s * (A[k] - c), h1 = s * (B[k] - c);
    if (h0 < 0 && h1 < 0) return;   // whole capsule behind the face: one-sided
    if (h0 >= r && h1 >= r) return; // too far in front
    const dist = this._segRect(k, c), cp = this._cp, cq = this._cq, n = this._N;
    let depth;
    if (dist < 1e-6) { depth = r - Math.min(h0, h1); n[0] = n[1] = n[2] = 0; n[k] = s; }
    else {
      depth = r - dist; if (depth <= 0) return;
      n[0] = (cq[0] - cp[0]) / dist; n[1] = (cq[1] - cp[1]) / dist; n[2] = (cq[2] - cp[2]) / dist;
      if (n[k] * s < 0) return;
    }
    if (this._gather) {
      if (depth > 0 && this._listN < this._list.length) { const e = this._list[this._listN++]; e.n.set(n[0], n[1], n[2]); e.p.set(cp[0], cp[1], cp[2]); e.depth = depth; e.jn = 0; e.jt.set(0, 0, 0); e.id = id; }
      return;
    }
    if (depth > this._depth) { this._depth = depth; this._pushN[0] = n[0]; this._pushN[1] = n[1]; this._pushN[2] = n[2]; this._penId = id; this._found = true; }
  }
  _buried(p, r) {
    const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z), id = this.id(x, y, z);
    if (SOLID[id] !== 1) return;
    let best = Infinity, bk = 1, bs = 1;
    for (let f = 0; f < 6; f++) {
      const k = f === 0 || f === 5 ? 1 : f < 3 ? 0 : 2, s = f === 0 || f === 2 || f === 4 ? 1 : -1;
      const lo = k === 0 ? x : k === 1 ? y : z, q = k === 0 ? p.x : k === 1 ? p.y : p.z;
      const d = (s > 0 ? lo + 1 - q : q - lo) * (k !== 1 ? 1.5 : s < 0 ? 2 : 1); // sideways and down cost more: up wins ties
      if (d < best && SOLID[this.id(x + (k === 0 ? s : 0), y + (k === 1 ? s : 0), z + (k === 2 ? s : 0))] !== 1) { best = d; bk = k; bs = s; }
    }
    let d;
    if (best === Infinity) { bk = 1; bs = 1; d = y + 1 - p.y; } // walled in: climb, one block per step
    else d = bk === 1 ? (bs > 0 ? y + 1 - p.y : p.y - y) : bk === 0 ? (bs > 0 ? x + 1 - p.x : p.x - x) : (bs > 0 ? z + 1 - p.z : p.z - z);
    const depth = d + r;
    if (depth > this._depth) { this._depth = depth; const n = this._pushN; n[0] = n[1] = n[2] = 0; n[bk] = bs; this._penId = id; this._found = true; }
  }
  // Closest points between the segment A-B and the unit face at plane c (axis k) of the block at this._L.
  // Writes this._cp (on the face) and this._cq (on the segment); returns their distance.
  _segRect(k, c) {
    const A = this._A, B = this._B, L = this._L, cp = this._cp, cq = this._cq, u = U[k], v = V[k], lu = L[u], lv = L[v];
    const ha = A[k] - c, hb = B[k] - c;
    if ((ha <= 0 && hb >= 0) || (ha >= 0 && hb <= 0)) { // crosses the plane: inside the face means touching
      const den = ha - hb;
      if (den > 1e-12 || den < -1e-12) {
        const t = ha / den, pu = A[u] + (B[u] - A[u]) * t, pv = A[v] + (B[v] - A[v]) * t;
        if (pu >= lu && pu <= lu + 1 && pv >= lv && pv <= lv + 1) { cp[k] = cq[k] = c; cp[u] = cq[u] = pu; cp[v] = cq[v] = pv; return 0; }
      }
    }
    let best = this._ptRect(A, k, c, lu, lv, u, v); cq[0] = A[0]; cq[1] = A[1]; cq[2] = A[2];
    const same = A[0] === B[0] && A[1] === B[1] && A[2] === B[2];
    if (same) return Math.sqrt(best);
    const x1 = this._x1, x2 = this._x2, e0 = this._e0, e1 = this._e1;
    const bb = this._ptRect(B, k, c, lu, lv, u, v, x2); if (bb < best) { best = bb; cp[0] = x2[0]; cp[1] = x2[1]; cp[2] = x2[2]; cq[0] = B[0]; cq[1] = B[1]; cq[2] = B[2]; }
    for (let side = 0; side < 4; side++) {
      e0[k] = e1[k] = c;
      if (side < 2) { e0[u] = lu; e1[u] = lu + 1; e0[v] = e1[v] = lv + side; } else { e0[v] = lv; e1[v] = lv + 1; e0[u] = e1[u] = lu + side - 2; }
      const d2 = segSeg(A, B, e0, e1, x1, x2);
      if (d2 < best) { best = d2; cp[0] = x2[0]; cp[1] = x2[1]; cp[2] = x2[2]; cq[0] = x1[0]; cq[1] = x1[1]; cq[2] = x1[2]; }
    }
    return Math.sqrt(best);
  }
  // Squared distance from p to the face; the face point goes to out (default this._cp).
  _ptRect(p, k, c, lu, lv, u, v, out = this._cp) {
    const pu = p[u] < lu ? lu : p[u] > lu + 1 ? lu + 1 : p[u], pv = p[v] < lv ? lv : p[v] > lv + 1 ? lv + 1 : p[v];
    out[k] = c; out[u] = pu; out[v] = pv;
    const a = p[k] - c, b = p[u] - pu, d = p[v] - pv; return a * a + b * b + d * d;
  }
}

// Closest points of segments p1-q1 and p2-q2 (Ericson 5.1.9); writes c1, c2, returns squared distance.
function segSeg(p1, q1, p2, q2, c1, c2) {
  const d1x = q1[0] - p1[0], d1y = q1[1] - p1[1], d1z = q1[2] - p1[2], d2x = q2[0] - p2[0], d2y = q2[1] - p2[1], d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0], ry = p1[1] - p2[1], rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp01(f / e); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) { t = 0; s = clamp01(-c / a); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  c1[0] = p1[0] + d1x * s; c1[1] = p1[1] + d1y * s; c1[2] = p1[2] + d1z * s;
  c2[0] = p2[0] + d2x * t; c2[1] = p2[1] + d2y * t; c2[2] = p2[2] + d2z * t;
  const dx = c1[0] - c2[0], dy = c1[1] - c2[1], dz = c1[2] - c2[2]; return dx * dx + dy * dy + dz * dz;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
