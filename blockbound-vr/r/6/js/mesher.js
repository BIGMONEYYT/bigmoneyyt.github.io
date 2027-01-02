// BLOCKBOUND chunk mesher. Pure (no three, no DOM): runs in the worker pool and in node tests.
// meshChunk(chunks, tint, cx, cz, lit?) -> { parts: { opaque, cutout, plants, water }, minY, maxY, tris }
//   chunks: 9 Uint8Arrays (3x3 around the chunk, index (dz+1)*3 + (dx+1)), each 16x16x128, index x + z*16 + y*256.
//   tint:   Uint8Array(256*3) grass/leaf tint per column of the middle chunk (from worldgen).
// Each part: { pos: Int16Array (block units x16), nrm: Int8Array, tile: Uint8Array (u, v, layer, sway), col: Uint8Array (rgb),
//   quads } — water has light: Uint8Array instead of tile/col. Index pattern per quad: 0 1 2, 0 2 3.
// Lighting: a sky light (0..15) flood-filled over the 3x3 area (exact for the middle chunk: light reaches 14 blocks),
// smooth per-vertex light + ambient occlusion, baked into the vertex colour as sqrt(linear) (the shader squares it).
// Faces with four equal corners are merged greedily (same tile and colour) to cut triangles.
// Blocks with a `facing` get tiles.front on that side (FRONT_DIR). Glowing fronts (lit furnace) are lit at least at level
// 12 and carry tile.w = 255 (in opaque/cutout parts tile.w is free; plants use it for sway) so the shader adds emission.
// Update 6, block light: torches (14) and lit furnaces (13) flood a second light (BL, -1 per step through non-opaque cells,
// exact for the middle chunk like the sky light). Every part gets `blk` (rgb per vertex, water: 1 per vertex): the block
// light's warm colour x tint x AO as sqrt(linear); the shader takes max(daylight-lit colour, texture x blk^2).
// Torches are drawn as a thin post with a glowing tip and a crossed flame (cutout part, glow flag); the top of farmland
// uses the wet tile when water is within 4 blocks sideways (level or one up).
import { BLOCKS, B, OPAQUE, ALPHA, LIQUID, CROSS, TILE_NAMES, GLOW as GLOWV, TORCH } from './blocks.js';

const PW = 48, COL = 130, SX = COL, SZ = COL * PW, VOL = PW * PW * COL; // padded volume: level = y + 1 (0 = below the world, 129 = above)
const V = new Uint8Array(VOL), LT = new Uint8Array(VOL), BL = new Uint8Array(VOL), SRC = new Int32Array(1 << 16), HM = new Int16Array(PW * PW), Q = new Int32Array(1 << 20), QM = (1 << 20) - 1;
const BLOCKS_LIGHT = new Uint8Array(256), LEAFY = new Uint8Array(256);
for (const b of BLOCKS) if (b) { BLOCKS_LIGHT[b.id] = OPAQUE[b.id] || b.id === B.OAK_LEAVES || b.id === B.PINE_LEAVES ? 1 : 0; LEAFY[b.id] = b.id === B.OAK_LEAVES || b.id === B.PINE_LEAVES ? 1 : 0; }
BLOCKS_LIGHT[255] = 1;

// face dirs: 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z
// FACING (blocks.js) 0 -Z, 1 +X, 2 +Z, 3 -X -> face dir of the front
export const FRONT_DIR = [5, 0, 4, 1];
const TILE = new Uint8Array(256 * 6), TINT = new Uint8Array(256 * 6); // TINT: 1 = use the column tint on this face
const GLOW = new Uint8Array(256 * 6); // 1 = a glowing face (lit furnace mouth): light boosted, flagged for the shader's emissive
for (const b of BLOCKS) if (b && b.tiles) for (let d = 0; d < 6; d++) {
  const front = b.facing !== undefined && b.tiles.front && FRONT_DIR[b.facing] === d;
  const n = front ? b.tiles.front : d === 2 ? b.tiles.top : d === 3 ? b.tiles.bottom : b.tiles.side;
  GLOW[b.id * 6 + d] = front && b.glow > 0 ? 1 : 0;
  TILE[b.id * 6 + d] = Math.max(0, TILE_NAMES.indexOf(n));
  TINT[b.id * 6 + d] = b.tint === 'leaves' || (b.tint === 'grass' && (d === 2 || b.cross)) ? 1 : 0;
}
export const LIGHT_CURVE = new Float32Array(16);
for (let l = 0; l < 16; l++) LIGHT_CURVE[l] = 0.035 + 0.965 * Math.pow(0.8, 15 - l);
// block light: 0 = none, 14 (a torch's own cell) = full; warm firelight colour
export const BLOCK_CURVE = new Float32Array(17);
for (let l = 1; l < 17; l++) BLOCK_CURVE[l] = Math.min(1, 0.95 * Math.pow(0.82, 14 - l));
export const WARM = [1.0, 0.8, 0.56];
const TL_STICK = TILE_NAMES.indexOf('torch_stick'), TL_EMBER = TILE_NAMES.indexOf('torch_flame'), TL_FIRE = TILE_NAMES.indexOf('torch_fire'), TL_TOP = TILE_NAMES.indexOf('torch_top'), TL_WET = TILE_NAMES.indexOf('farmland_wet');
const AO_CURVE = [1, 0.8, 0.63, 0.47];
const GLOW_MIN_LIGHT = 12; // a glowing face is lit at least like this, whatever the sky light
let minLight = 0;
const FACE_SHADE = [1, 1, 1, 1, 1, 1]; // the real sun/hemisphere lights do the directional shading

class Part {
  constructor(cap, water) { this.water = water; this.n = 0; this.alloc(cap); }
  alloc(cap) {
    const o = this; o.cap = cap; const p = new Int16Array(cap * 12), r = new Int8Array(cap * 12), k = new Uint8Array(cap * (o.water ? 4 : 12));
    if (o.pos) { p.set(o.pos); r.set(o.nrm); k.set(o.blk); } o.pos = p; o.nrm = r; o.blk = k;
    if (o.water) { const l = new Uint8Array(cap * 4); if (o.light) l.set(o.light); o.light = l; }
    else { const t = new Uint8Array(cap * 16), c = new Uint8Array(cap * 12); if (o.tile) { t.set(o.tile); c.set(o.col); } o.tile = t; o.col = c; }
  }
  reset() { this.n = 0; }
  out() {
    const n = this.n; if (!n) return null;
    const o = { quads: n, pos: this.pos.slice(0, n * 12), nrm: this.nrm.slice(0, n * 12), blk: this.blk.slice(0, n * (this.water ? 4 : 12)) };
    if (this.water) o.light = this.light.slice(0, n * 4); else { o.tile = this.tile.slice(0, n * 16); o.col = this.col.slice(0, n * 12); }
    return o;
  }
}
const parts = { opaque: new Part(8192), cutout: new Part(2048), plants: new Part(1024), water: new Part(1024, true) };
let minY = 999, maxY = -1;

// one vertex (k = 0..3 within the quad); bc = block light colour packed 0xRRGGBB (water: its low byte)
function vert(P, k, x, y, z, nx, ny, nz, u, v, layer, sway, r, g, b, bc = 0) {
  const q = P.n, i = (q * 4 + k) * 3;
  P.pos[i] = x; P.pos[i + 1] = y; P.pos[i + 2] = z; P.nrm[i] = nx; P.nrm[i + 1] = ny; P.nrm[i + 2] = nz;
  if (P.water) { P.light[q * 4 + k] = r; P.blk[q * 4 + k] = bc & 255; }
  else { const t = (q * 4 + k) * 4; P.tile[t] = u; P.tile[t + 1] = v; P.tile[t + 2] = layer; P.tile[t + 3] = sway; P.col[i] = r; P.col[i + 1] = g; P.col[i + 2] = b; P.blk[i] = (bc >> 16) & 255; P.blk[i + 1] = (bc >> 8) & 255; P.blk[i + 2] = bc & 255; }
  if (y < minY) minY = y; if (y > maxY) maxY = y;
}

let nSrc = 0, blDirty = true;
function fill(chunks, lit) {
  nSrc = 0;
  for (let c = 0; c < 9; c++) {
    const src = chunks[c], ox = (c % 3) * 16, oz = ((c / 3) | 0) * 16, scan = !lit || !!lit[c];
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const d = (ox + x) * SX + (oz + z) * SZ, s = x + z * 16;
      V[d] = B.CORE; V[d + 129] = 0;
      if (!src) { for (let y = 0; y < 128; y++) V[d + 1 + y] = 1; continue; } // missing neighbour: treat as solid stone
      if (scan) for (let y = 0; y < 128; y++) { const id = src[s + (y << 8)]; V[d + 1 + y] = id; if (GLOWV[id] !== 0 && nSrc < SRC.length) SRC[nSrc++] = d + 1 + y; }
      else for (let y = 0; y < 128; y++) V[d + 1 + y] = src[s + (y << 8)];
    }
  }
}

// block light: flood from every glowing cell, -1 per step into non-opaque cells (the source cell itself may be opaque)
function blockLight() {
  if (blDirty) { BL.fill(0); blDirty = false; }
  if (!nSrc) return;
  blDirty = true;
  let tail = 0, head = 0;
  for (let k = 0; k < nSrc; k++) { const i = SRC[k], g = GLOWV[V[i]]; if (BL[i] < g) { BL[i] = g; Q[tail++ & QM] = i; } }
  while (head !== tail) {
    const i = Q[head++ & QM], lv = BL[i]; if (lv <= 1) continue;
    const y = i % COL, r = (i - y) / COL, x = r % PW, z = (r - x) / PW, nl = lv - 1;
    if (y < 128 && !OPAQUE[V[i + 1]] && BL[i + 1] < nl) { BL[i + 1] = nl; Q[tail++ & QM] = i + 1; }
    if (y > 1 && !OPAQUE[V[i - 1]] && BL[i - 1] < nl) { BL[i - 1] = nl; Q[tail++ & QM] = i - 1; }
    if (x < PW - 1 && !OPAQUE[V[i + SX]] && BL[i + SX] < nl) { BL[i + SX] = nl; Q[tail++ & QM] = i + SX; }
    if (x > 0 && !OPAQUE[V[i - SX]] && BL[i - SX] < nl) { BL[i - SX] = nl; Q[tail++ & QM] = i - SX; }
    if (z < PW - 1 && !OPAQUE[V[i + SZ]] && BL[i + SZ] < nl) { BL[i + SZ] = nl; Q[tail++ & QM] = i + SZ; }
    if (z > 0 && !OPAQUE[V[i - SZ]] && BL[i - SZ] < nl) { BL[i - SZ] = nl; Q[tail++ & QM] = i - SZ; }
  }
}
// packed sqrt-encoded block light colour for a light value l (fractional), a factor k (AO etc.) and a tint
function blockColour(l, k, tr, tg, tb) {
  if (!(l > 0)) return 0;
  const li = l | 0, lf = l - li, c = (BLOCK_CURVE[li] + (BLOCK_CURVE[li + 1] - BLOCK_CURVE[li]) * lf) * k;
  return (sq(c * WARM[0] * tr) << 16) | (sq(c * WARM[1] * tg) << 8) | sq(c * WARM[2] * tb);
}

function light() {
  let tail = 0;
  for (let col = 0; col < PW * PW; col++) {
    const base = col * COL; let y = 128; while (y > 0 && !BLOCKS_LIGHT[V[base + y]]) y--;
    HM[col] = y; LT.fill(0, base, base + y + 1); LT.fill(15, base + y + 1, base + COL);
  }
  // seeds: sunlit cells next to a shaded, non-opaque cell of a neighbouring column (or above leaves)
  for (let z = 0; z < PW; z++) for (let x = 0; x < PW; x++) {
    const col = x + z * PW, h = HM[col], base = x * SX + z * SZ;
    if (h > 0 && LEAFY[V[base + h]]) Q[tail++ & QM] = base + h + 1;
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), nz = z + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || nz < 0 || nx >= PW || nz >= PW) continue;
      const nh = HM[nx + nz * PW], nb = nx * SX + nz * SZ;
      for (let y = h + 1; y <= nh; y++) if (!OPAQUE[V[nb + y]]) Q[tail++ & QM] = base + y;
    }
  }
  let head = 0;
  while (head !== tail) {
    const i = Q[head++ & QM], lv = LT[i]; if (lv <= 1) continue;
    const y = i % COL, r = (i - y) / COL, x = r % PW, z = (r - x) / PW;
    for (let k = 0; k < 6; k++) {
      let j;
      if (k === 0) { if (y >= 128) continue; j = i + 1; } else if (k === 1) { if (y <= 1) continue; j = i - 1; }
      else if (k === 2) { if (x >= PW - 1) continue; j = i + SX; } else if (k === 3) { if (x <= 0) continue; j = i - SX; }
      else if (k === 4) { if (z >= PW - 1) continue; j = i + SZ; } else { if (z <= 0) continue; j = i - SZ; }
      const id = V[j]; if (OPAQUE[id]) continue;
      const nl = lv - (LEAFY[id] ? 2 : 1); if (LT[j] < nl) { LT[j] = nl; Q[tail++ & QM] = j; }
    }
  }
}

// per direction: normal axis stride, plane axes (u, v) with their strides and sizes
const DIRS = [
  { n: [1, 0, 0], s: SX, a: 0, sign: 1 }, { n: [-1, 0, 0], s: -SX, a: 0, sign: -1 },
  { n: [0, 1, 0], s: 1, a: 1, sign: 1 }, { n: [0, -1, 0], s: -1, a: 1, sign: -1 },
  { n: [0, 0, 1], s: SZ, a: 2, sign: 1 }, { n: [0, 0, -1], s: -SZ, a: 2, sign: -1 },
];
const mKey = new Int32Array(16 * 128), mC = new Uint32Array(16 * 128 * 4), mB = new Uint32Array(16 * 128 * 4), mU = new Uint8Array(16 * 128), mAO = new Uint8Array(16 * 128 * 4);
const ORIGIN = 16 * SX + 16 * SZ + 1; // padded index of local (0, 0, 0)
let tintArr = null;

function sq(v) { return Math.round(Math.sqrt(v > 1 ? 1 : v) * 255); }
function cornerColour(f, du, dv, tr, tg, tb, out, o) {
  const s1 = f + du, s2 = f + dv, cr = f + du + dv, o1 = OPAQUE[V[s1]], o2 = OPAQUE[V[s2]], oc = OPAQUE[V[cr]];
  const ao = o1 && o2 ? 3 : o1 + o2 + oc, useC = !(oc || (o1 && o2));
  let sum = LT[f], n = 1; if (!o1) { sum += LT[s1]; n++; } if (!o2) { sum += LT[s2]; n++; } if (useC) { sum += LT[cr]; n++; }
  const l = Math.max(minLight, sum / n), li = l | 0, lf = l - li, lc = li >= 15 ? 1 : LIGHT_CURVE[li] + (LIGHT_CURVE[li + 1] - LIGHT_CURVE[li]) * lf;
  const aoK = minLight ? 1 : AO_CURVE[ao], k = lc * aoK; // glowing faces: no corner shadows
  const c = (sq(k * tr) << 16) | (sq(k * tg) << 8) | sq(k * tb); out[o] = c;
  if (nSrc) { let bs = BL[f]; if (!o1) bs += BL[s1]; if (!o2) bs += BL[s2]; if (useC) bs += BL[cr]; mB[o] = bs ? blockColour(bs / n, aoK, tr, tg, tb) : 0; } else mB[o] = 0;
  return ao;
}

function cubes(d) {
  const D = DIRS[d], a = D.a, ns = D.s;
  // plane axes: X faces -> u = z, v = y; Y faces -> u = x, v = z; Z faces -> u = x, v = y
  const us = a === 0 ? SZ : SX, vs = a === 1 ? SZ : 1, Un = 16, Vn = a === 1 ? 16 : 128, Kn = a === 1 ? 128 : 16, ks = a === 0 ? SX : a === 1 ? 1 : SZ;
  const mirror = d === 0 || d === 5, reverse = (a === 0 && D.sign > 0) || (a === 1 && D.sign > 0) || (a === 2 && D.sign < 0);
  for (let k = 0; k < Kn; k++) {
    let any = false;
    for (let v = 0; v < Vn; v++) for (let u = 0; u < Un; u++) {
      const m = u + v * Un; mKey[m] = 0;
      const idx = ORIGIN + k * ks + u * us + v * vs, id = V[idx];
      if (id === 0 || CROSS[id] || LIQUID[id] || TORCH[id] || id === 255) continue;
      const f = idx + ns, nb = V[f];
      if (OPAQUE[nb] || (ALPHA[id] && nb === id)) continue;
      let tr = 1, tg = 1, tb = 1;
      if (TINT[id * 6 + d]) { const lx = a === 0 ? k : u, lz = a === 0 ? u : a === 1 ? v : k, t = (lx + lz * 16) * 3; tr = (tintArr[t] / 255) ** 2.2; tg = (tintArr[t + 1] / 255) ** 2.2; tb = (tintArr[t + 2] / 255) ** 2.2; if (id === B.OAK_LEAVES) { tr *= 0.92; tg *= 0.95; tb *= 0.9; } }
      const sh = FACE_SHADE[d]; tr *= sh; tg *= sh; tb *= sh;
      const c4 = m * 4, glow = GLOW[id * 6 + d]; minLight = glow ? GLOW_MIN_LIGHT : 0;
      mAO[c4] = cornerColour(f, -us, -vs, tr, tg, tb, mC, c4); mAO[c4 + 1] = cornerColour(f, us, -vs, tr, tg, tb, mC, c4 + 1);
      mAO[c4 + 2] = cornerColour(f, us, vs, tr, tg, tb, mC, c4 + 2); mAO[c4 + 3] = cornerColour(f, -us, vs, tr, tg, tb, mC, c4 + 3);
      mU[m] = mC[c4] === mC[c4 + 1] && mC[c4] === mC[c4 + 2] && mC[c4] === mC[c4 + 3] && mB[c4] === mB[c4 + 1] && mB[c4] === mB[c4 + 2] && mB[c4] === mB[c4 + 3] ? 1 : 0;
      minLight = 0;
      const tile = id === B.FARMLAND && d === 2 && wetFarm(idx) ? TL_WET : TILE[id * 6 + d];
      mKey[m] = tile + 1 + (ALPHA[id] ? 256 : 0) + (glow ? 512 : 0); any = true;
    }
    if (!any) continue;
    const plane = k + (D.sign > 0 ? 1 : 0);
    for (let v = 0; v < Vn; v++) for (let u = 0; u < Un; u++) {
      const m = u + v * Un, key = mKey[m]; if (!key) continue;
      let w = 1, h = 1;
      if (mU[m]) {
        const c = mC[m * 4], cb = mB[m * 4];
        while (u + w < Un && mKey[m + w] === key && mU[m + w] && mC[(m + w) * 4] === c && mB[(m + w) * 4] === cb) w++;
        outer: while (v + h < Vn) { for (let q = 0; q < w; q++) { const j = m + q + h * Un; if (mKey[j] !== key || !mU[j] || mC[j * 4] !== c || mB[j * 4] !== cb) break outer; } h++; }
      }
      for (let hh = 0; hh < h; hh++) for (let ww = 0; ww < w; ww++) mKey[m + ww + hh * Un] = 0;
      const P = key & 256 ? parts.cutout : parts.opaque; if (P.n >= P.cap) P.alloc(P.cap * 2);
      const glowV = key & 512 ? 255 : 0;
      const layer = (key & 255) - 1, c4 = m * 4;
      // corners in plane space: 0 (u, v) 1 (u+w, v) 2 (u+w, v+h) 3 (u, v+h)
      const C = [mC[c4], mC[c4 + 1], mC[c4 + 2], mC[c4 + 3]], CB = [mB[c4], mB[c4 + 1], mB[c4 + 2], mB[c4 + 3]];
      const lum = (c) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
      const flip = Math.abs(lum(C[0]) - lum(C[2])) > Math.abs(lum(C[1]) - lum(C[3]));
      let order = reverse ? [0, 3, 2, 1] : [0, 1, 2, 3];
      if (flip) order = [order[1], order[2], order[3], order[0]];
      for (let t = 0; t < 4; t++) {
        const cI = order[t], cu = cI === 1 || cI === 2 ? w : 0, cv = cI >= 2 ? h : 0, pu = u + cu, pv = v + cv;
        let x, y, z;
        if (a === 0) { x = plane; y = pv; z = pu; } else if (a === 1) { x = pu; y = plane; z = pv; } else { x = pu; y = pv; z = plane; }
        const col = C[cI], tu = mirror ? w - cu : cu, tv = a === 1 ? (D.sign > 0 ? h - cv : cv) : cv;
        vert(P, t, x * 16, y * 16, z * 16, D.n[0] * 127, D.n[1] * 127, D.n[2] * 127, tu, tv, layer, glowV, (col >> 16) & 255, (col >> 8) & 255, col & 255, CB[cI]);
      }
      P.n++;
    }
  }
}

function plantsAndWater(cx, cz) {
  const P = parts.plants, Wt = parts.water;
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = 0; y < 128; y++) {
    const idx = ORIGIN + x * SX + z * SZ + y, id = V[idx];
    if (CROSS[id]) {
      if (P.n + 2 > P.cap) P.alloc(P.cap * 2);
      let tr = 1, tg = 1, tb = 1; if (TINT[id * 6 + 2]) { const t = (x + z * 16) * 3; tr = (tintArr[t] / 255) ** 2.2; tg = (tintArr[t + 1] / 255) ** 2.2; tb = (tintArr[t + 2] / 255) ** 2.2; }
      const k = LIGHT_CURVE[LT[idx]] * 0.9, r = sq(k * tr), g = sq(k * tg), b = sq(k * tb), layer = TILE[id * 6], bc = nSrc ? blockColour(BL[idx], 0.9, tr, tg, tb) : 0;
      const hsh = Math.imul((cx * 16 + x) * 73856093 ^ (cz * 16 + z) * 19349663 ^ y * 83492791, 0x9e3779b1) >>> 0;
      const jx = (hsh & 3) - 1, jz = ((hsh >> 2) & 3) - 1, X = x * 16 + 8 + jx, Z = z * 16 + 8 + jz, e = 6, Y = y * 16, top = Y + (id === B.TALL_GRASS ? 16 : 15);
      for (let s = 0; s < 2; s++) {
        const ax = e, az = s ? -e : e;
        vert(P, 0, X - ax, Y, Z - az, 0, 127, 0, 0, 0, layer, 0, r, g, b, bc); vert(P, 1, X + ax, Y, Z + az, 0, 127, 0, 1, 0, layer, 0, r, g, b, bc);
        vert(P, 2, X + ax, top, Z + az, 0, 127, 0, 1, 1, layer, 255, r, g, b, bc); vert(P, 3, X - ax, top, Z - az, 0, 127, 0, 0, 1, layer, 255, r, g, b, bc); P.n++;
      }
    } else if (TORCH[id]) torch(x, y, z, idx);
    else if (LIQUID[id]) {
      const up = V[idx + 1], surf = !LIQUID[up], Y = y * 16, T = surf ? Y + 14 : Y + 16;
      // top (merged later), sides and bottom here
      for (let d = 0; d < 6; d++) {
        if (d === 2) continue;
        const f = idx + DIRS[d].s, nb = V[f]; if (LIQUID[nb] || OPAQUE[nb]) continue;
        if (Wt.n >= Wt.cap) Wt.alloc(Wt.cap * 2);
        const l = sq(LIGHT_CURVE[LT[f]]), bl = nSrc ? sq(BLOCK_CURVE[BL[f]]) : 0, X = x * 16, Z = z * 16, n = DIRS[d].n;
        let q;
        if (d === 0) q = [[X + 16, Y, Z + 16], [X + 16, Y, Z], [X + 16, T, Z], [X + 16, T, Z + 16]];
        else if (d === 1) q = [[X, Y, Z], [X, Y, Z + 16], [X, T, Z + 16], [X, T, Z]];
        else if (d === 4) q = [[X, Y, Z + 16], [X + 16, Y, Z + 16], [X + 16, T, Z + 16], [X, T, Z + 16]];
        else if (d === 5) q = [[X + 16, Y, Z], [X, Y, Z], [X, T, Z], [X + 16, T, Z]];
        else q = [[X, Y, Z], [X + 16, Y, Z], [X + 16, Y, Z + 16], [X, Y, Z + 16]];
        for (let t = 0; t < 4; t++) vert(Wt, t, q[t][0], q[t][1], q[t][2], n[0] * 127, n[1] * 127, n[2] * 127, 0, 0, 0, 0, l, 0, 0, bl);
        Wt.n++;
      }
    }
  }
  // water tops, merged per level
  const mk = mKey;
  for (let y = 0; y < 128; y++) {
    let any = false;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const idx = ORIGIN + x * SX + z * SZ + y, m = x + z * 16; mk[m] = 0;
      if (!LIQUID[V[idx]]) continue; const up = V[idx + 1]; if (LIQUID[up] || OPAQUE[up]) continue;
      mk[m] = 1 + sq(LIGHT_CURVE[LT[idx + 1]]) + (nSrc ? sq(BLOCK_CURVE[BL[idx + 1]]) << 8 : 0); any = true;
    }
    if (!any) continue;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const m = x + z * 16, key = mk[m]; if (!key) continue;
      let w = 1, h = 1; while (x + w < 16 && mk[m + w] === key) w++;
      outer: while (z + h < 16) { for (let q = 0; q < w; q++) if (mk[m + q + h * 16] !== key) break outer; h++; }
      for (let hh = 0; hh < h; hh++) for (let ww = 0; ww < w; ww++) mk[m + ww + hh * 16] = 0;
      if (Wt.n >= Wt.cap) Wt.alloc(Wt.cap * 2);
      const X = x * 16, Z = z * 16, Y = y * 16 + 14, l = (key - 1) & 255, bl = (key - 1) >> 8;
      vert(Wt, 0, X, Y, Z, 0, 127, 0, 0, 0, 0, 0, l, 0, 0, bl); vert(Wt, 1, X, Y, Z + h * 16, 0, 127, 0, 0, 0, 0, 0, l, 0, 0, bl);
      vert(Wt, 2, X + w * 16, Y, Z + h * 16, 0, 127, 0, 0, 0, 0, 0, l, 0, 0, bl); vert(Wt, 3, X + w * 16, Y, Z, 0, 127, 0, 0, 0, 0, 0, l, 0, 0, bl); Wt.n++;
    }
  }
}

// wet farmland: water within 4 blocks sideways, on the farmland's level or one above
function wetFarm(idx) {
  for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) { const j = idx + dx * SX + dz * SZ; if (LIQUID[V[j]] || LIQUID[V[j + 1]]) return true; }
  return false;
}
// A torch: a 2/16 post standing on the cell floor (wood below, a glowing ember tip), a glowing cap and a crossed flame.
// Coordinates in 1/16 block; whole tiles squeezed onto each quad (the tiles are painted for it).
const _q = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
function quad(P, pts, nx, ny, nz, layer, glow, col, bc) { // pts: 4 corners (x, y, z) in order u0v0, u1v0, u1v1, u0v1
  if (P.n >= P.cap) P.alloc(P.cap * 2);
  // keep the quad facing its normal (front = counter-clockwise)
  const ax = pts[3] - pts[0], ay = pts[4] - pts[1], az = pts[5] - pts[2], bx = pts[6] - pts[0], by = pts[7] - pts[1], bz = pts[8] - pts[2];
  const cxp = ay * bz - az * by, cyp = az * bx - ax * bz, czp = ax * by - ay * bx, fwd = cxp * nx + cyp * ny + czp * nz >= 0;
  const UV = [[0, 0], [1, 0], [1, 1], [0, 1]], order = fwd ? [0, 1, 2, 3] : [0, 3, 2, 1];
  const r = (col >> 16) & 255, g = (col >> 8) & 255, b = col & 255;
  for (let t = 0; t < 4; t++) { const k = order[t]; vert(P, t, pts[k * 3], pts[k * 3 + 1], pts[k * 3 + 2], nx, ny, nz, UV[k][0], UV[k][1], layer, glow, r, g, b, bc); }
  P.n++;
}
function torch(x, y, z, idx) {
  const P = parts.cutout, X = x * 16, Y = y * 16, Z = z * 16, x0 = X + 7, x1 = X + 9, z0 = Z + 7, z1 = Z + 9, yE = Y + 8, yT = Y + 10;
  const lc = LIGHT_CURVE[LT[idx]], sc = sq(lc), col = (sc << 16) | (sc << 8) | sc, bc = blockColour(BL[idx], 1, 1, 1, 1);
  const hi = sq(Math.max(lc, LIGHT_CURVE[GLOW_MIN_LIGHT])), colHi = (hi << 16) | (hi << 8) | hi;
  const side = (ya, yb, layer, glow, c) => {
    quad(P, [x1, ya, z1, x1, ya, z0, x1, yb, z0, x1, yb, z1], 127, 0, 0, layer, glow, c, bc);
    quad(P, [x0, ya, z0, x0, ya, z1, x0, yb, z1, x0, yb, z0], -127, 0, 0, layer, glow, c, bc);
    quad(P, [x0, ya, z1, x1, ya, z1, x1, yb, z1, x0, yb, z1], 0, 0, 127, layer, glow, c, bc);
    quad(P, [x1, ya, z0, x0, ya, z0, x0, yb, z0, x1, yb, z0], 0, 0, -127, layer, glow, c, bc);
  };
  side(Y, yE, TL_STICK, 0, col);
  side(yE, yT, TL_EMBER, 255, colHi);
  quad(P, [x0, yT, z1, x1, yT, z1, x1, yT, z0, x0, yT, z0], 0, 127, 0, TL_TOP, 255, colHi, bc);
  // the flame: two crossed quads, both sides (the cutout part draws front faces only)
  const f0 = Y + 8, f1 = Y + 15, cx = X + 8, cz = Z + 8, e = 3;
  for (let s = 0; s < 2; s++) {
    const az = s ? -e : e, nx = s ? 90 : -90, nz = 90;
    const pts = [cx - e, f0, cz - az, cx + e, f0, cz + az, cx + e, f1, cz + az, cx - e, f1, cz - az];
    quad(P, pts, nx, 0, nz, TL_FIRE, 255, colHi, bc);
    quad(P, [pts[3], f0, pts[5], pts[0], f0, pts[2], pts[0], f1, pts[2], pts[3], f1, pts[5]], -nx, 0, -nz, TL_FIRE, 255, colHi, bc);
  }
}

// lit (optional): 9 flags, "this chunk has light sources" (world.js knows); chunks without a flag are not searched for
// lights. Left out, every chunk is searched.
export function meshChunk(chunks, tint, cx = 0, cz = 0, lit = null) {
  tintArr = tint || new Uint8Array(768).fill(230);
  for (const k in parts) parts[k].reset();
  minY = 99999; maxY = -1;
  fill(chunks, lit); light(); blockLight();
  for (let d = 0; d < 6; d++) cubes(d);
  plantsAndWater(cx, cz);
  const out = { opaque: parts.opaque.out(), cutout: parts.cutout.out(), plants: parts.plants.out(), water: parts.water.out() };
  let tris = 0; for (const k in out) if (out[k]) tris += out[k].quads * 2;
  return { parts: out, minY: maxY < 0 ? 0 : minY / 16, maxY: maxY < 0 ? 0 : maxY / 16, tris };
}
// transferable buffers of a meshChunk result (for postMessage)
export function transfers(r) { const t = []; for (const k in r.parts) { const p = r.parts[k]; if (p) for (const f of ['pos', 'nrm', 'tile', 'col', 'light', 'blk']) if (p[f]) t.push(p[f].buffer); } return t; }
// sky light / block light of a cell (local to the middle chunk, -16..31 reach the neighbours) after the last meshChunk (tests)
export function lightAt(x, y, z) { return LT[ORIGIN + x * SX + z * SZ + y]; }
export function blockLightAt(x, y, z) { return nSrc ? BL[ORIGIN + x * SX + z * SZ + y] : 0; }
