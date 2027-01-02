// BLOCKBOUND world generation. Pure functions (no three, no DOM): they run in the worker pool and in node tests.
// createGenerator(seed) -> { generate(cx, cz) -> { vox, tint }, column(x, z), biomeAt(x, z), heightAt(x, z), findSpawn() }
// Chunks are 16 x 16 x 128, index x + z*16 + y*256. Everything is a deterministic function of (seed, world x, y, z),
// so neighbouring chunks always agree at their borders (trees that cross a border are built from both sides).
import { B } from './blocks.js';

export const CS = 16, CH = 128, CV = CS * CS * CH, SEA = 40;
// wild carrot patches: one square in CARROT_CHANCE of the CARROT_CELL-block squares has one (if it lands on grass)
export const CARROT_CELL = 40, CARROT_CHANCE = 0.2;
export const BIOMES = ['ocean', 'beach', 'plains', 'forest', 'desert', 'snow', 'mountains'];
const OCEAN = 0, BEACH = 1, PLAINS = 2, FOREST = 3, DESERT = 4, SNOW = 5, MOUNTAINS = 6;

// ---------------------------------------------------------------- random + noise
export function h32(seed, x, y, z = 0) {
  let h = (seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 12)) >>> 0;
}
export function mulberry(a) {
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const GRAD = new Float64Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6, F3 = 1 / 3, G3 = 1 / 6;
// Simplex noise (Gustavson's layout) with a seeded permutation. n2, n3 return roughly -1..1.
export function makeNoise(seed) {
  const rnd = mulberry(seed), p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), pm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm[i] = (perm[i] % 12) * 3; }
  function n2(xin, yin) {
    const s = (xin + yin) * F2, i = Math.floor(xin + s), j = Math.floor(yin + s), t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = pm[ii + perm[jj]]; t0 *= t0; n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = pm[ii + i1 + perm[jj + j1]]; t1 *= t1; n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = pm[ii + 1 + perm[jj + 1]]; t2 *= t2; n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2); }
    return 70 * n;
  }
  function n3(xin, yin, zin) {
    const s = (xin + yin + zin) * F3, i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s), t = (i + j + k) * G3;
    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
      if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3, x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3, ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0, t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (t0 > 0) { const g = pm[ii + perm[jj + perm[kk]]]; t0 *= t0; n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0 + GRAD[g + 2] * z0); }
    let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (t1 > 0) { const g = pm[ii + i1 + perm[jj + j1 + perm[kk + k1]]]; t1 *= t1; n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1 + GRAD[g + 2] * z1); }
    let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (t2 > 0) { const g = pm[ii + i2 + perm[jj + j2 + perm[kk + k2]]]; t2 *= t2; n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2 + GRAD[g + 2] * z2); }
    let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (t3 > 0) { const g = pm[ii + 1 + perm[jj + 1 + perm[kk + 1]]]; t3 *= t3; n += t3 * t3 * (GRAD[g] * x3 + GRAD[g + 1] * y3 + GRAD[g + 2] * z3); }
    return 32 * n;
  }
  return { n2, n3 };
}
const sm = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- generator
export function createGenerator(seed) {
  seed = seed >>> 0;
  const N = (k) => makeNoise(h32(seed, k, 0x51ed, 7));
  const nCont = N(1), nTemp = N(2), nHum = N(3), nMount = N(4), nRidge = N(5), nHill = N(6), nDet = N(7), nJit = N(8), nEnt = N(9);
  const nCheese = N(10), nWormA = N(11), nWormB = N(12), nMat = N(13), nFlower = N(14), nDeep = N(15);
  const fbm = (n, x, z, oct) => { let s = 0, a = 1, f = 1, tot = 0; for (let i = 0; i < oct; i++) { s += a * n.n2(x * f + i * 17.3, z * f - i * 9.1); tot += a; a *= 0.5; f *= 2.03; } return s / tot; };

  // Everything about one column: height, climate, biome, grass tint. Writes into o (reused to avoid garbage).
  function column(x, z, o = {}) {
    const r2 = x * x + z * z;
    const c = fbm(nCont, x / 1150, z / 1150, 3) * 1.5 + 0.12 + 0.55 * Math.max(0, 1 - r2 / (240 * 240)); // land near the middle
    const L = sm(-0.2, 0.05, c);
    const t = fbm(nTemp, x / 820 + 11.3, z / 820 - 4.7, 2) * 1.7;
    const hu = fbm(nHum, x / 700 - 31.7, z / 700 + 12.1, 2) * 1.7;
    const M = sm(0.16, 0.5, fbm(nMount, x / 640, z / 640, 2) * 1.6) * sm(0.05, 0.35, c);
    const ridge = 1 - Math.abs(fbm(nRidge, x / 170, z / 170, 4) * 1.4);
    const hills = fbm(nHill, x / 120, z / 120, 3) * 1.5, det = nDet.n2(x / 24, z / 24);
    const wF = sm(0, 0.25, hu), wS = sm(-0.2, -0.45, t), wD = sm(0.2, 0.4, t) * sm(0.1, -0.05, hu);
    const amp = 2.5 + 5 * wF + 3 * wS - 1 * wD;
    const land = 43.5 + hills * amp + det * 1.1 + wD * 2.2 * Math.abs(nDet.n2(x / 34 + 50, z / 34));
    const ocean = 27 + 5 * nHill.n2(x / 90 + 70, z / 90);
    let h = ocean + (land - ocean) * L + M * (6 + 62 * Math.max(0, ridge) ** 2) * (0.75 + 0.25 * hills);
    h = Math.floor(h); h = h < 3 ? 3 : h > 121 ? 121 : h;
    const j = nJit.n2(x / 7, z / 7) * 0.04;
    let b;
    if (h < SEA - 1 && L < 0.7) b = OCEAN;
    else if (h <= SEA + 2 && L < 0.82 && M < 0.15) b = t + j < -0.32 ? SNOW : BEACH;
    else if (M + j > 0.4) b = MOUNTAINS;
    else if (t + j < -0.32) b = SNOW;
    else if (t + j > 0.26 && hu + j < 0.05) b = DESERT;
    else if (hu + j > 0.1) b = FOREST;
    else b = PLAINS;
    o.h = h; o.b = b; o.t = t; o.hu = hu; o.M = M; o.L = L;
    o.ent = L > 0.9 && nEnt.n2(x / 85, z / 85) > 0.5; // cave mouths may open to the surface here
    return o;
  }
  // Grass tint (linear-ish multipliers <= 1): warm and yellow where hot and dry, deep green where wet, cool in the snow.
  function tintOf(t, hu, out, o) {
    const w = Math.max(-1, Math.min(1, t)), m = Math.max(-1, Math.min(1, hu));
    out[o] = Math.round(255 * Math.max(0.55, Math.min(1, 0.86 + 0.13 * w - 0.08 * m)));
    out[o + 1] = Math.round(255 * Math.max(0.55, Math.min(1, 0.95 - 0.04 * Math.abs(w) + 0.03 * m)));
    out[o + 2] = Math.round(255 * Math.max(0.5, Math.min(1, 0.74 - 0.14 * w + 0.06 * m)));
  }

  // One possible tree (or cactus) per 5x5 cell, at a hashed spot. get(x, z) -> column object (for h, b, ent, and steep).
  const TC = 5;
  function treeInCell(gx, gz, get) {
    const r = h32(seed, gx, gz, 77), x = gx * TC + (r % TC), z = gz * TC + ((r >>> 4) % TC), p = ((r >>> 12) & 1023) / 1024;
    const c = get(x, z); if (!c) return null;
    const h = c.h, b = c.b;
    let kind = 0, dens = 0;
    if (b === FOREST) { kind = 1; dens = 0.8; } else if (b === PLAINS) { kind = 1; dens = 0.07; }
    else if (b === SNOW) { kind = 2; dens = 0.5; } else if (b === MOUNTAINS && h < 84) { kind = 2; dens = 0.22; } else if (b === DESERT) { kind = 3; dens = 0.2; }
    if (!kind || p >= dens || h <= SEA || c.ent || h > 112) return null;
    let steep = 0; for (const [dx, dz] of NB4) { const n = get(x + dx, z + dz); if (n) steep = Math.max(steep, Math.abs(n.h - h)); }
    if (steep > 2) return null;
    const k = (r >>> 22) & 7;
    return { x, z, h, kind, th: kind === 1 ? 4 + (k % 3) : kind === 2 ? 6 + (k % 4) : 1 + (k % 3), r };
  }
  const NB4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // Cave lattice: noise sampled every 4 blocks and interpolated (same lattice in every chunk, so borders match).
  const LAT = 4, LY = CH / LAT + 1;
  function caveLattice(x0, z0, out) { // out: Float32Array(5*5*LY*3)
    let o = 0;
    for (let k = 0; k < 5; k++) for (let i = 0; i < 5; i++) {
      const X = x0 + i * LAT, Z = z0 + k * LAT;
      for (let l = 0; l < LY; l++) {
        const Y = l * LAT;
        out[o++] = nCheese.n3(X / 62, Y / 30, Z / 62) * 0.75 + nCheese.n3(X / 23 + 91, Y / 15, Z / 23) * 0.25;
        out[o++] = nWormA.n3(X / 54, Y / 36, Z / 54);
        out[o++] = nWormB.n3(X / 54 + 40, Y / 36, Z / 54);
      }
    }
  }

  function lerp3(s00, s10, s01, s11, o0, tx, ty, tz) {
    const o1 = o0 + 3;
    const a = lat[s00 + o0] + (lat[s10 + o0] - lat[s00 + o0]) * tx, b = lat[s01 + o0] + (lat[s11 + o0] - lat[s01 + o0]) * tx;
    const c = lat[s00 + o1] + (lat[s10 + o1] - lat[s00 + o1]) * tx, d = lat[s01 + o1] + (lat[s11 + o1] - lat[s01 + o1]) * tx;
    const lo = a + (b - a) * tz, hi = c + (d - c) * tz; return lo + (hi - lo) * ty;
  }
  const W = 22, MG = 3; // column grid with a 3-block margin (trees reach 2 blocks, steepness needs one more)
  const colObjs = Array.from({ length: W * W }, () => ({}));
  const lat = new Float32Array(25 * LY * 3);
  const ORES = [ // id, veins per chunk, y from, y to, blob size, replaces deep basalt too
    [B.COAL_ORE, 20, 6, 100, 8], [B.IRON_ORE, 10, 5, 62, 6], [B.GOLD_ORE, 3.2, 5, 32, 5], [B.GLINT_ORE, 1.3, 4, 16, 3],
    [B.GRAVEL, 5, 8, 80, 18], [B.DIRT, 5, 20, 80, 16], [B.CLAY, 1.2, 20, 45, 10],
  ];

  function generate(cx, cz) {
    const vox = new Uint8Array(CV), tint = new Uint8Array(CS * CS * 3), x0 = cx * CS, z0 = cz * CS;
    const I = (x, y, z) => x + (z << 4) + (y << 8);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) column(x0 - MG + i, z0 - MG + j, colObjs[i + j * W]);
    const col = (x, z) => { const i = x - x0 + MG, j = z - z0 + MG; return i >= 0 && j >= 0 && i < W && j < W ? colObjs[i + j * W] : null; };
    caveLattice(x0, z0, lat);
    const rnd = mulberry(h32(seed, cx, cz, 5));
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const x = x0 + lx, z = z0 + lz, c = colObjs[lx + MG + (lz + MG) * W], h = c.h, b = c.b;
      tintOf(c.t, c.hu, tint, (lx + lz * 16) * 3);
      // wet: water within 2 columns. Caves there must stay well below the lowest floor so no sea ever drains.
      let minH = h, steep = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const n = colObjs[lx + MG + dx + (lz + MG + dz) * W]; if (n.h < minH) minH = n.h; if ((dx === 0) !== (dz === 0) && Math.abs(dx + dz) === 1) steep = Math.max(steep, Math.abs(n.h - h)); }
      const wet = minH < SEA;
      // rock
      const basaltTop = 8 + Math.floor(3 * nDeep.n2(x / 40, z / 40));
      vox[I(lx, 0, lz)] = B.CORE;
      for (let y = 1; y <= h; y++) vox[I(lx, y, lz)] = y < 4 && (h32(seed, x, y, z) & 255) < (4 - y) * 64 ? B.CORE : y < basaltTop ? B.BASALT : B.STONE;
      // surface layers
      const under = h < SEA, mat = nMat.n2(x / 18, z / 18), dn = h32(seed, x, z, 3) & 3;
      let top, fill, depth, fill2 = 0, depth2 = 0;
      if (under) { top = fill = mat > 0.35 ? B.GRAVEL : mat < -0.45 && h > SEA - 8 ? B.CLAY : B.SAND; depth = 3 + (dn & 1); if (b === OCEAN && h < SEA - 12 && mat > 0.1) top = fill = B.GRAVEL; }
      else if (b === BEACH) { top = fill = B.SAND; depth = 4; fill2 = B.SANDSTONE; depth2 = 2; }
      else if (b === DESERT) { top = fill = B.SAND; depth = 4 + (dn & 1); fill2 = B.SANDSTONE; depth2 = 5; }
      else if (b === SNOW) { top = B.SNOW_GRASS; fill = B.DIRT; depth = 3 + (dn & 1); }
      else if (b === MOUNTAINS) {
        const snowLine = 92 + Math.floor(4 * nJit.n2(x / 13, z / 13));
        if (h >= snowLine) { top = B.SNOW; fill = h >= snowLine + 6 ? B.SNOW : B.STONE; depth = h >= snowLine + 6 ? 2 : 1; }
        else if (steep > 3 || h > 80) { top = fill = mat > 0.5 ? B.GRAVEL : B.STONE; depth = 1; }
        else { top = B.GRASS; fill = B.DIRT; depth = 2 + (dn & 1); }
      } else { top = B.GRASS; fill = B.DIRT; depth = 3 + (dn & 1); }
      for (let k = 0; k < depth + depth2 && h - k > 0; k++) { const y = h - k; if (vox[I(lx, y, lz)] === B.CORE) break; vox[I(lx, y, lz)] = k === 0 ? top : k < depth ? fill : fill2; }
      // water and ice
      if (under) { for (let y = h + 1; y <= SEA; y++) vox[I(lx, y, lz)] = B.WATER; if (c.t < -0.32) vox[I(lx, SEA, lz)] = B.ICE; }
      // caves: cheese caverns (deep) and worm tunnels; near water only far under the lowest floor
      const limC = wet ? minH - 4 : h - 8, limW = wet ? minH - 4 : c.ent ? h : h - 4, lim = Math.max(limC, limW);
      if (lim < 5) continue;
      const fx = lx / LAT, fz = lz / LAT, ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
      const s00 = (ix + iz * 5) * LY * 3, s10 = s00 + LY * 3, s01 = s00 + 5 * LY * 3, s11 = s01 + LY * 3;
      for (let y = 5; y <= lim; y++) {
        const l = (y / LAT) | 0, ty = y / LAT - l;
        let carve = false;
        if (y <= limC && lerp3(s00, s10, s01, s11, l * 3, tx, ty, tz) > 0.5 + y * 0.0045) carve = true;
        else if (y <= limW) { const wa = lerp3(s00 + 1, s10 + 1, s01 + 1, s11 + 1, l * 3, tx, ty, tz), wb = lerp3(s00 + 2, s10 + 2, s01 + 2, s11 + 2, l * 3, tx, ty, tz); if (wa * wa + wb * wb < 0.0042 + 0.0022 * (y < 30 ? 1 : 0)) carve = true; }
        if (carve) { const i = I(lx, y, lz); if (vox[i] !== B.CORE) vox[i] = B.AIR; }
      }
    }
    // ores and pockets: short random walks inside this chunk only
    for (const [id, per, y0, y1, size] of ORES) {
      let n = Math.floor(per) + (rnd() < per % 1 ? 1 : 0);
      while (n-- > 0) {
        let x = Math.floor(rnd() * 16), y = y0 + Math.floor(rnd() * (y1 - y0)), z = Math.floor(rnd() * 16);
        const len = Math.max(2, Math.floor(size * (0.6 + rnd() * 0.6)));
        for (let s = 0; s < len; s++) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < CH) { const i = I(x, y, z), o = vox[i]; if (o === B.STONE || (o === B.BASALT && id >= B.COAL_ORE && id <= B.GLINT_ORE)) vox[i] = id; }
          const d = Math.floor(rnd() * 6); if (d === 0) x++; else if (d === 1) x--; else if (d === 2) y++; else if (d === 3) y--; else if (d === 4) z++; else z--;
        }
      }
    }
    // trees and cacti (from every cell whose tree can reach this chunk)
    const put = (x, y, z, id, soft) => {
      const lx = x - x0, lz = z - z0; if (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 1 || y >= CH) return;
      const i = I(lx, y, lz), o = vox[i]; if (soft ? o === B.AIR : (o === B.AIR || o === B.OAK_LEAVES || o === B.PINE_LEAVES || o === B.TALL_GRASS)) vox[i] = id;
    };
    for (let gz = Math.floor((z0 - 2) / TC); gz <= Math.floor((z0 + 17) / TC); gz++) for (let gx = Math.floor((x0 - 2) / TC); gx <= Math.floor((x0 + 17) / TC); gx++) {
      const t = treeInCell(gx, gz, col); if (!t) continue;
      if (t.x < x0 - 2 || t.x > x0 + 17 || t.z < z0 - 2 || t.z > z0 + 17) continue;
      buildTree(t, put);
    }
    // plants on the surface
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const x = x0 + lx, z = z0 + lz, c = colObjs[lx + MG + (lz + MG) * W], h = c.h; if (h >= CH - 2) continue;
      const topId = vox[I(lx, h, lz)], above = I(lx, h + 1, lz); if (vox[above] !== B.AIR) continue;
      const r = (h32(seed, x, z, 91) & 0xffff) / 65536;
      if (topId === B.GRASS) {
        const patch = nFlower.n2(x / 15, z / 15);
        if ((c.b === PLAINS || c.b === FOREST) && wildCarrot(x, z)) vox[above] = B.CARROTS_3;
        else if (patch > 0.45 && r < 0.28) vox[above] = nFlower.n2(x / 40 + 7, z / 40) > 0 ? B.BLOOM_RED : B.BLOOM_GOLD;
        else if (r < (c.b === PLAINS ? 0.3 : c.b === FOREST ? 0.2 : 0.09)) vox[above] = B.TALL_GRASS;
        else if (r > 0.995) vox[above] = r > 0.9975 ? B.BLOOM_RED : B.BLOOM_GOLD;
      } else if (topId === B.SAND && c.b === DESERT && r < 0.012) vox[above] = B.DEAD_BUSH;
      else if (topId === B.SNOW_GRASS && r < 0.02) vox[above] = B.TALL_GRASS;
    }
    return { vox, tint };
  }

  // Wild carrots (update 6): a few small patches of ripe carrots on plains and forest grass, so a carrot farm can start.
  // The world is cut into CARROT_CELL x CARROT_CELL squares; a few of them hold one patch (radius ~2.5) well inside them.
  function wildCarrot(x, z) {
    const gx = Math.floor(x / CARROT_CELL), gz = Math.floor(z / CARROT_CELL), h = h32(seed, gx, gz, 0xca77);
    if ((h & 1023) >= CARROT_CHANCE * 1024) return false;
    const m = CARROT_CELL - 8, px = gx * CARROT_CELL + 4 + ((h >>> 10) % m), pz = gz * CARROT_CELL + 4 + ((h >>> 20) % m), dx = x - px, dz = z - pz;
    if (dx * dx + dz * dz > 6.5) return false;
    return (h32(seed, x, z, 0xca78) & 255) < 150;
  }
  function buildTree(t, put) {
    const { x, z, h, th, r } = t, base = h + 1;
    if (t.kind === 3) { for (let y = 0; y < th; y++) put(x, base + y, z, B.CACTUS, false); return; }
    if (t.kind === 1) {
      const top = base + th - 1;
      for (let y = base; y <= top; y++) put(x, y, z, B.OAK_LOG, false);
      for (let dy = -2; dy <= 1; dy++) {
        const rad = dy < 0 ? 2 : 1, y = top + dy;
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          const corner = Math.abs(dx) === rad && Math.abs(dz) === rad;
          if (corner && (dy === 1 || (h32(r, dx, dy, dz) & 3) === 0)) continue;
          put(x + dx, y, z + dz, B.OAK_LEAVES, true);
        }
      }
      put(x, top + 1, z, B.OAK_LEAVES, true);
      return;
    }
    const top = base + th - 1; // pine: tall trunk, stacked rings of needles narrowing to a point
    for (let y = base; y <= top; y++) put(x, y, z, B.PINE_LOG, false);
    put(x, top + 1, z, B.PINE_LEAVES, true); put(x, top + 2, z, B.PINE_LEAVES, true);
    for (let k = 0, y = top; y >= base + 2; y--, k++) {
      const rad = k < 2 ? 1 : k % 2 === 0 ? 2 : 1;
      for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) === rad && Math.abs(dz) === rad && (rad === 2 || k === 0)) continue;
        put(x + dx, y, z + dz, B.PINE_LEAVES, true);
      }
    }
  }

  const cache = new Map(); // column() results for single-point queries (biomeAt, spawn)
  function colAt(x, z) { const k = x * 65536 + z; let c = cache.get(k); if (!c) { if (cache.size > 4096) cache.clear(); c = column(x, z); cache.set(k, c); } return c; }
  function biomeAt(x, z) { return BIOMES[colAt(Math.floor(x), Math.floor(z)).b]; }
  function heightAt(x, z) { return colAt(Math.floor(x), Math.floor(z)).h; }
  function treeNear(x, z, r = 3) {
    for (let gz = Math.floor((z - r - 4) / TC); gz <= Math.floor((z + r) / TC); gz++) for (let gx = Math.floor((x - r - 4) / TC); gx <= Math.floor((x + r) / TC); gx++) {
      const t = treeInCell(gx, gz, colAt); if (t && Math.abs(t.x - x) <= r && Math.abs(t.z - z) <= r) return true;
    }
    return false;
  }
  // Dry land near (0,0): not in water, not on a tree, not a cave mouth, not a cliff. Returns [x, surfaceY, z].
  function findSpawn() {
    for (let rad = 0; rad < 400; rad += 3) {
      const steps = Math.max(1, Math.floor(rad * 2));
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2, x = Math.round(Math.cos(a) * rad), z = Math.round(Math.sin(a) * rad), c = colAt(x, z);
        if (c.h <= SEA + 1 || c.h > 90 || c.ent || c.b === OCEAN || c.b === MOUNTAINS) continue;
        let ok = true; for (const [dx, dz] of NB4) if (Math.abs(colAt(x + dx, z + dz).h - c.h) > 1) ok = false;
        if (!ok || treeNear(x, z)) continue;
        return [x, c.h, z];
      }
    }
    return [0, heightAt(0, 0), 0];
  }
  return { seed, generate, column, biomeAt, heightAt, findSpawn, treeNear, BIOMES };
}
