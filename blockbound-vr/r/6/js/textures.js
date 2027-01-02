// BLOCKBOUND block tiles: every tile in blocks.js TILE_NAMES is painted here in code, 16x16, in our own warm
// hand-painted pixel style (chunky highlights top-left, soft shadows bottom-right, a small palette per material).
// paintTile(name) -> Uint8Array(16*16*4) RGBA, row 0 = top (pure: works in node).
// createTextures(THREE, opts) -> { array: DataArrayTexture (terrain, one layer per tile, repeat wrap, mipmaps),
//   atlas: { texture: DataTexture 2D with gutters, uv(name) -> [u0, v0, u1, v1] (v0 bottom, v1 top) }, layer(name) }
import { TILE_NAMES } from './blocks.js';

const S = 16;
function seedOf(name) { let h = 2166136261; for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngOf(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const pal = (...a) => a.map(hex);
const w = (v) => ((v % S) + S) % S;

class Tile {
  constructor(name) { this.d = new Uint8Array(S * S * 4); this.r = rngOf(seedOf(name)); }
  set(x, y, c, a = 255) { const i = (w(y) * S + w(x)) * 4; this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = a; }
  get(x, y) { const i = (w(y) * S + w(x)) * 4; return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]]; }
  alpha(x, y) { return this.d[(w(y) * S + w(x)) * 4 + 3]; }
  shade(x, y, k) { const i = (w(y) * S + w(x)) * 4; for (let c = 0; c < 3; c++) this.d[i + c] = Math.max(0, Math.min(255, Math.round(this.d[i + c] * k))); }
  // tileable value noise: a random lattice of period p, smoothly interpolated
  noise(p) {
    const g = Array.from({ length: p * p }, () => this.r()), cell = S / p, out = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), G = (a, b) => g[((b % p) + p) % p * p + ((a % p) + p) % p];
      out[y * S + x] = (G(ix, iy) * (1 - sx) + G(ix + 1, iy) * sx) * (1 - sy) + (G(ix, iy + 1) * (1 - sx) + G(ix + 1, iy + 1) * sx) * sy;
    }
    return out;
  }
  mix(pw = [0.5, 0.35, 0.15]) { const a = this.noise(2), b = this.noise(4), c = this.noise(8), o = new Float32Array(S * S); for (let i = 0; i < S * S; i++) o[i] = a[i] * pw[0] + b[i] * pw[1] + c[i] * pw[2] + (this.r() - 0.5) * 0.18; return o; }
  fillPal(P, n = this.mix(), bias = 0) { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = Math.max(0, Math.min(0.999, n[y * S + x] + bias)); this.set(x, y, P[Math.floor(v * P.length)]); } }
  // nearest-two distances to wrapped points (for stones and cells)
  voronoi(n) { const pts = Array.from({ length: n }, () => [this.r() * S, this.r() * S, this.r()]); return { pts, at: (x, y) => {
    let d1 = 1e9, d2 = 1e9, k = 0; for (let i = 0; i < n; i++) { let dx = Math.abs(x + 0.5 - pts[i][0]), dy = Math.abs(y + 0.5 - pts[i][1]); dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy); const d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d; }
    const p = pts[k]; let ox = x + 0.5 - p[0], oy = y + 0.5 - p[1]; if (ox > S / 2) ox -= S; if (ox < -S / 2) ox += S; if (oy > S / 2) oy -= S; if (oy < -S / 2) oy += S;
    return { d1, d2, k, ox, oy, v: p[2] }; } }; }
  blob(cx, cy, size, P, hi, lo) { // a small lump with a highlight up-left and a shadow down-right
    const px = []; let x = cx, y = cy; for (let i = 0; i < size; i++) { px.push([x, y]); const d = Math.floor(this.r() * 4); if (d === 0) x++; else if (d === 1) x--; else if (d === 2) y++; else y--; }
    const has = new Set(px.map(([a, b]) => w(a) + ',' + w(b)));
    for (const [a, b] of px) { this.set(a, b, P[Math.floor(this.r() * P.length)]); }
    for (const [a, b] of px) { if (!has.has(w(a - 1) + ',' + w(b)) || !has.has(w(a) + ',' + w(b - 1))) { if (hi) this.set(a, b, hi); } else if (lo && (!has.has(w(a + 1) + ',' + w(b)) || !has.has(w(a) + ',' + w(b + 1)))) this.set(a, b, lo); }
    if (lo) for (const [a, b] of px) { const k = w(a + 1) + ',' + w(b + 1); if (!has.has(k)) { const c = this.get(a + 1, b + 1); this.set(a + 1, b + 1, c.slice(0, 3).map((v) => v * 0.78)); } }
  }
  stroke(x, y, len, dx, dy, c, c2) { for (let i = 0; i < len; i++) { this.set(Math.round(x + dx * i), Math.round(y + dy * i), c); if (c2) this.set(Math.round(x + dx * i) + 1, Math.round(y + dy * i) + 1, c2); } }
}

const STONE = pal('#5d5753', '#6f6863', '#7f7871', '#8e877f', '#9c958c', '#aaa298');
const DIRT = pal('#5a3921', '#6a4326', '#794e2e', '#875834', '#95643c');
const GRASS = pal('#4c7a2c', '#5a8b34', '#679b3c', '#76ab45', '#86bb4f', '#97c95c');
const SAND = pal('#cdb27a', '#d7bd85', '#dfc78f', '#e6d09a', '#eed9a6');
const SNOWP = pal('#d6e0ea', '#e2e9f0', '#ebf1f6', '#f3f7fa', '#fbfdfe');

function painted(t, P, pw, bias) { t.fillPal(P, t.mix(pw), bias); }
function stoneBase(t, P = STONE, cracks = 3) {
  painted(t, P, [0.45, 0.35, 0.2], 0.05);
  for (let i = 0; i < cracks; i++) { let x = Math.floor(t.r() * S), y = Math.floor(t.r() * S); const n = 3 + Math.floor(t.r() * 3); for (let k = 0; k < n; k++) { t.set(x, y, P[0]); t.set(x, y + 1, P[P.length - 2]); x += t.r() < 0.6 ? 1 : 0; y += t.r() < 0.35 ? 1 : t.r() < 0.2 ? -1 : 0; } }
}
function cobbleBase(t, P, mortar) {
  const vo = t.voronoi(7);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const c = vo.at(x, y);
    if (c.d2 - c.d1 < 1.15) { t.set(x, y, mortar); continue; }
    const lit = -(c.ox + c.oy) / 5 + (c.v - 0.5) * 0.8 + (t.r() - 0.5) * 0.35, idx = Math.max(0, Math.min(P.length - 1, Math.floor(2 + lit * 2)));
    t.set(x, y, P[idx]);
  }
}
function grassTop(t) { painted(t, GRASS, [0.4, 0.35, 0.25], -0.05); for (let i = 0; i < 46; i++) { const x = Math.floor(t.r() * S), y = Math.floor(t.r() * S), hi = t.r() < 0.5; t.set(x, y, hi ? GRASS[5] : GRASS[4]); t.set(x, y + 1, hi ? GRASS[2] : GRASS[1]); } }
function capOn(t, base, P, edge, depth, drip) {
  base(t);
  const n = t.noise(4);
  for (let x = 0; x < S; x++) {
    let d = depth + Math.floor(n[x] * 2.4) + (t.r() < drip ? 1 + Math.floor(t.r() * 2) : 0);
    for (let y = 0; y < d; y++) { const v = Math.max(0, Math.min(0.999, 0.55 + (t.r() - 0.5) * 0.5 - y * 0.06 + (y === 0 ? 0.25 : 0))); t.set(x, y, P[Math.floor(v * P.length)]); }
    t.set(x, d, edge);
  }
}
function dirt(t) {
  painted(t, DIRT, [0.35, 0.4, 0.25], 0.02);
  for (let i = 0; i < 5; i++) { const x = Math.floor(t.r() * S), y = Math.floor(t.r() * S); t.set(x, y, hex('#a68d6e')); t.set(x + 1, y, hex('#927a5c')); t.set(x, y - 1, hex('#c2aa88')); }
  for (let i = 0; i < 8; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), DIRT[0]);
}
function rings(t, P, bark, centre) {
  const wob = t.noise(4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - 7.5, dy = y - 7.5, m = Math.max(Math.abs(dx), Math.abs(dy)), d = Math.hypot(dx, dy) * 0.55 + m * 0.45 + wob[y * S + x] * 0.9;
    if (m >= 7) { t.set(x, y, bark[Math.floor(t.r() * bark.length)]); continue; }
    t.set(x, y, d < 1.3 ? centre : P[Math.floor(d * 0.95) % 2 === 0 ? 0 : 1]);
  }
  for (let i = 0; i < 4; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), P[1]);
}
function bark(t, P, seamEvery) {
  const n = t.noise(8);
  for (let x = 0; x < S; x++) { const base = 1 + ((x * 7) % 5 === 0 ? 1 : 0) + (x % seamEvery === 0 ? -1 : 0); for (let y = 0; y < S; y++) { const v = base + (n[y * S + x] - 0.5) * 2.2 + (t.r() - 0.5) * 0.6; t.set(x, y, P[Math.max(0, Math.min(P.length - 1, Math.round(v)))]); } }
  for (let i = 0; i < 6; i++) { const x = Math.floor(t.r() * S), y = Math.floor(t.r() * S), n2 = 3 + Math.floor(t.r() * 4); for (let k = 0; k < n2; k++) { t.set(x, y + k, P[0]); t.set(x + 1, y + k, P[P.length - 1]); } }
}
function leaves(t, P, holes, needles) {
  const n = t.mix([0.12, 0.45, 0.43]), sorted = Array.from(n).sort((p, q) => p - q), cut = sorted[Math.floor(holes * n.length)], top = sorted[n.length - 1];
  for (let i = 0; i < n.length; i++) n[i] = (n[i] - cut) / Math.max(1e-6, top - cut) * (1 - holes) + holes; // holes = that share of the pixels
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = n[y * S + x];
    if (v < holes) { t.set(x, y, P[0], 0); continue; }
    t.set(x, y, P[Math.max(0, Math.min(P.length - 1, Math.floor((v - holes) / (1 - holes) * P.length * 1.15)))]);
  }
  if (needles) for (let i = 0; i < 26; i++) { const x = Math.floor(t.r() * S), y = Math.floor(t.r() * S); if (t.alpha(x, y)) { t.set(x, y, P[P.length - 1]); t.set(x + 1, y + 1, P[1]); } }
  else for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (t.alpha(x, y) && !t.alpha(x - 1, y - 1) && t.r() < 0.7) t.set(x, y, P[P.length - 1]);
}
function ore(t, P, hi, lo, n, size, base = STONE) {
  stoneBase(t, base, 2);
  for (let i = 0; i < n; i++) t.blob(2 + Math.floor(t.r() * 12), 2 + Math.floor(t.r() * 12), size + Math.floor(t.r() * 2), P, hi, lo);
}
function plant(t) { for (let i = 0; i < S * S; i++) t.d[i * 4 + 3] = 0; }
function blade(t, x, h, lean, P) { for (let k = 0; k < h; k++) { const y = 15 - k, xx = Math.round(x + lean * k * k / (h * 1.6)); const c = P[Math.min(P.length - 1, Math.floor((k / h) * P.length))]; t.set(xx, y, c); if (k < h * 0.4 && t.r() < 0.5) t.set(xx + 1, y, P[0]); } }

const PAINT = {
  stone: (t) => stoneBase(t),
  cobble: (t) => cobbleBase(t, pal('#5a544f', '#6c655f', '#7d766f', '#8e867e', '#a0988e', '#b0a89d'), hex('#433d39')),
  mossy_cobble: (t) => { cobbleBase(t, pal('#5a544f', '#6c655f', '#7d766f', '#8e867e', '#a0988e', '#b0a89d'), hex('#3d3a33')); const n = t.noise(4), M = pal('#44702a', '#558634', '#679a3f', '#7aad4b'); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = n[y * S + x] + (y < 5 ? 0.18 : 0) + (t.r() - 0.5) * 0.2; if (v > 0.62) t.set(x, y, M[Math.min(3, Math.floor((v - 0.62) * 10))]); } },
  dirt,
  grass_top: grassTop,
  grass_side: (t) => capOn(t, dirt, GRASS.map((c) => c.map((v) => v * 0.86)), hex('#3e5a23'), 4, 0.35),
  sand: (t) => { painted(t, SAND, [0.35, 0.4, 0.25], 0); for (let i = 0; i < 14; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), SAND[0].map((v) => v * 0.9)); for (let i = 0; i < 8; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#f7e8bf')); for (let y = 3; y < S; y += 6) for (let x = 0; x < S; x++) if (t.r() < 0.55) t.shade(x, y + Math.round(Math.sin(x * 0.8) * 0.8), 0.94); },
  sandstone: (t) => { const B2 = pal('#c9a96e', '#d3b579', '#dcc085', '#e4ca91'); const n = t.noise(8); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const band = y < 4 ? 2 : y < 9 ? 1 : y < 13 ? 2 : 1; t.set(x, y, B2[Math.max(0, Math.min(3, band + Math.round((n[y * S + x] - 0.5) * 1.6)))]); } for (let x = 0; x < S; x++) { t.set(x, 4, hex('#b4925c')); t.set(x, 9, t.r() < 0.7 ? hex('#b4925c') : B2[0]); t.set(x, 13, hex('#bd9c65')); t.set(x, 0, B2[3]); } for (let i = 0; i < 6; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#a8874f')); },
  sandstone_top: (t) => { painted(t, pal('#d3b77f', '#dbc189', '#e2ca93', '#e9d39e'), [0.3, 0.4, 0.3], 0); for (let i = 0; i < S; i++) { t.set(i, 0, hex('#efdcab')); t.set(0, i, hex('#efdcab')); t.set(i, 15, hex('#bf9f68')); t.set(15, i, hex('#bf9f68')); } },
  gravel: (t) => { t.fillPal(pal('#4f4843', '#5b544e'), t.noise(8)); const P = pal('#8e857d', '#a09589', '#766d66', '#b3a898', '#8a7a6a', '#9a8f86'); for (let i = 0; i < 26; i++) t.blob(Math.floor(t.r() * S), Math.floor(t.r() * S), 2 + Math.floor(t.r() * 3), [P[Math.floor(t.r() * P.length)]], hex('#c4baab'), hex('#5e5650')); },
  snow: (t) => { painted(t, SNOWP, [0.4, 0.35, 0.25], 0.1); for (let i = 0; i < 6; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), [255, 255, 255]); for (let i = 0; i < 6; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#c7d4e2')); },
  snow_side: (t) => capOn(t, dirt, SNOWP, hex('#b9c7d6'), 4, 0.35),
  ice: (t) => { painted(t, pal('#8dbbe0', '#9ac6e8', '#a7d0ee', '#b5daf3', '#c3e3f6'), [0.5, 0.3, 0.2], 0); for (let k = 0; k < 2; k++) { const x0 = Math.floor(t.r() * S), y0 = Math.floor(t.r() * S), n = 5 + Math.floor(t.r() * 5); t.stroke(x0, y0, n, 1, -1, hex('#e6f4fc')); } for (let i = 0; i < 5; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#7aa9d2')); },
  water: (t) => { painted(t, pal('#275f97', '#2f6ba5', '#3878b2', '#4384bd'), [0.5, 0.35, 0.15], 0); for (let y = 2; y < S; y += 5) for (let x = 0; x < S; x++) if ((x + y) % 7 < 3) t.set(x, y + (x % 7 < 2 ? 0 : 1), hex('#6aa5d6')); },
  oak_log: (t) => bark(t, pal('#463020', '#563b26', '#664830', '#765439', '#866142'), 4),
  oak_log_top: (t) => rings(t, pal('#c09058', '#a87a47'), pal('#563b26', '#664830', '#765439'), hex('#8a6238')),
  planks: (t) => {
    const P = pal('#b5834c', '#a9783f', '#bd8c55', '#ae7d45'), n = t.noise(8);
    for (let b = 0; b < 4; b++) { const base = P[b % 4], jx = Math.floor(t.r() * 12) + 2;
      for (let y = b * 4; y < b * 4 + 4; y++) for (let x = 0; x < S; x++) { const k = 0.9 + n[y * S + x] * 0.18 + (y === b * 4 ? 0.07 : 0) + (t.r() < 0.12 ? -0.08 : 0); t.set(x, y, base.map((v) => v * k)); }
      for (let x = 0; x < S; x++) t.set(x, b * 4 + 3, hex('#6f4a26'));
      for (let y = b * 4; y < b * 4 + 3; y++) t.set(jx, y, hex('#7a522b'));
      t.set(jx + 2, b * 4 + 1, hex('#5a3d22'));
    }
  },
  oak_leaves: (t) => leaves(t, pal('#3c6a22', '#4a7d29', '#5a9032', '#6ca23c', '#80b549', '#93c657'), 0.2, false),
  pine_log: (t) => bark(t, pal('#3a2415', '#482d1b', '#573822', '#654229', '#724c30'), 3),
  pine_log_top: (t) => rings(t, pal('#a57a4c', '#8d653d'), pal('#482d1b', '#573822', '#654229'), hex('#6e4c2c')),
  pine_leaves: (t) => leaves(t, pal('#1c4430', '#235338', '#2b6241', '#36714b', '#438157', '#519063'), 0.16, true),
  core: (t) => {
    painted(t, pal('#1b161e', '#231d27', '#2c2530', '#352d39', '#3f3643'), [0.45, 0.35, 0.2], 0);
    for (let v = 0; v < 3; v++) { let x = Math.floor(t.r() * S), y = Math.floor(t.r() * S); const n = 5 + Math.floor(t.r() * 5); for (let k = 0; k < n; k++) { t.set(x, y, k % 3 === 1 ? hex('#d2572b') : hex('#8a2f18')); if (t.r() < 0.2) t.set(x, y, hex('#f08a3c')); x += t.r() < 0.5 ? 1 : 0; y += t.r() < 0.5 ? 1 : -1; } }
  },
  coal_ore: (t) => ore(t, pal('#221f1e', '#2c2827', '#34302e'), hex('#5d5755'), hex('#151313'), 6, 5),
  iron_ore: (t) => ore(t, pal('#c48a62', '#d69f78'), hex('#f0caa8'), hex('#8b5a3e'), 4, 5),
  gold_ore: (t) => ore(t, pal('#e1ab35', '#f0c550'), hex('#fff0a0'), hex('#a0721c'), 4, 5),
  glint_ore: (t) => {
    stoneBase(t, pal('#4d4852', '#59545e', '#66606b', '#736d78', '#807a85'), 2);
    for (let i = 0; i < 3; i++) { const cx = 3 + Math.floor(t.r() * 10), cy = 3 + Math.floor(t.r() * 10);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const m = Math.abs(dx) + Math.abs(dy); if (m > 2) continue; t.set(cx + dx, cy + dy, m === 2 ? hex('#7a5cc8') : dx < 0 || dy < 0 ? hex('#8ff0e4') : hex('#35b8b0')); }
      t.set(cx - 1, cy - 1, hex('#e8fffb')); }
  },
  clay: (t) => { painted(t, pal('#8e94a1', '#989eaa', '#a2a7b3', '#acb1bc', '#b6bbc5'), [0.6, 0.3, 0.1], 0); for (let y = 2; y < S; y += 4) for (let x = 0; x < S; x++) if (t.r() < 0.6) t.shade(x, y, 0.95); for (let i = 0; i < 5; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#c6cad3')); },
  cactus_side: (t) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const m = x % 4; t.set(x, y, m === 1 ? hex('#6b9d45') : m === 3 ? hex('#3c6526') : hex('#507f33')); if (t.r() < 0.1) t.shade(x, y, 0.92); }
    for (let x = 1; x < S; x += 4) for (let y = (x * 3) % 4; y < S; y += 4) { t.set(x, y, hex('#eae2b6')); t.set(x + 1, y, hex('#c9c08e')); }
    for (let y = 0; y < S; y++) { t.shade(0, y, 0.85); t.shade(15, y, 0.85); }
  },
  cactus_top: (t) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const m = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); t.set(x, y, m > 6.5 ? hex('#3c6526') : m > 5.5 ? hex('#507f33') : m < 1.5 ? hex('#86b85a') : hex('#5f9240')); } for (let i = 2; i < 14; i += 3) { t.set(i, 2, hex('#eae2b6')); t.set(2, i, hex('#eae2b6')); t.set(13, i, hex('#eae2b6')); t.set(i, 13, hex('#eae2b6')); } },
  glass: (t) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t.set(x, y, hex('#cfe6ee'), 0); const F = hex('#d9eef5'), D = hex('#9fbfcb'); for (let i = 0; i < S; i++) { t.set(i, 0, F); t.set(0, i, F); t.set(i, 15, D); t.set(15, i, D); } t.stroke(3, 6, 4, 1, -1, hex('#f1fbfe')); t.stroke(4, 7, 2, 1, -1, hex('#f1fbfe')); t.stroke(9, 12, 3, 1, -1, hex('#eaf7fb')); },
  tall_grass: (t) => { plant(t); const P = pal('#3f6a24', '#4f7f2c', '#5f9135', '#72a53f', '#86b84c', '#9ac95a'); for (let i = 0; i < 8; i++) blade(t, 1 + Math.floor(t.r() * 14), 6 + Math.floor(t.r() * 9), (t.r() - 0.5) * 5, P); },
  bloom_red: (t) => {
    plant(t); const G = pal('#3f6a24', '#4f7f2c', '#5f9135'); for (let y = 8; y < S; y++) t.set(7 + (y > 12 ? 1 : 0), y, G[1]);
    t.stroke(8, 12, 3, 1, -1, G[2]); t.stroke(6, 13, 2, -1, -1, G[0]);
    const P = hex('#d2572b'), L = hex('#ee7a45'), D = hex('#9c3418');
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const r = Math.hypot(dx, dy); if (r > 3.3) continue; const ang = Math.atan2(dy, dx), petal = Math.cos(ang * 5) > -0.2 || r < 2; if (!petal) continue; t.set(7 + dx, 5 + dy, dy > 1 ? D : dx + dy < -1 ? L : P); }
    t.set(7, 5, hex('#e7b43c')); t.set(8, 5, hex('#e7b43c')); t.set(7, 4, hex('#f5d36a'));
  },
  bloom_gold: (t) => {
    plant(t); const G = pal('#3f6a24', '#4f7f2c', '#5f9135'); for (let y = 7; y < S; y++) t.set(8, y, G[1]);
    t.stroke(9, 12, 3, 1, -1, G[2]); t.stroke(7, 11, 3, -1, -1, G[0]);
    const P = hex('#e7b43c'), L = hex('#f7dc78'), D = hex('#b07c1f');
    for (let y = 1; y <= 7; y++) { const half = y < 3 ? 1 : y < 6 ? 2 : 3; for (let dx = -half; dx <= half; dx++) t.set(8 + dx, y, dx === -half ? L : dx === half ? D : y === 7 && dx % 2 === 0 ? D : P); }
    t.set(8, 6, hex('#8a5a1a')); t.set(7, 2, hex('#fff3b0'));
  },
  dead_bush: (t) => {
    plant(t); const P = pal('#5e4328', '#7a5a36', '#946e42');
    const branch = (x, y, dx, n, depth) => { for (let k = 0; k < n; k++) { t.set(Math.round(x), y, P[Math.min(2, depth)]); x += dx; y--; if (y < 1) return; if (k > 1 && t.r() < 0.28 && depth < 2) branch(x, y, -dx * (0.6 + t.r()), n - k, depth + 1); } };
    branch(7.5, 15, -0.5, 10, 0); branch(8.5, 15, 0.6, 11, 0); branch(8, 15, 0.05, 7, 1);
  },
  basalt: (t) => { const P = pal('#34373d', '#3e4248', '#494d54', '#53575e', '#5e626a'); const n = t.noise(4); const seams = [0, 4 + Math.floor(t.r() * 2), 9 + Math.floor(t.r() * 2), 13]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const s = seams.includes(x), r = seams.includes(x - 1); t.set(x, y, s ? hex('#26282d') : P[Math.max(0, Math.min(4, Math.round(1.5 + (n[y * S + x] - 0.5) * 2 + (r ? 1.4 : 0) + (t.r() - 0.5) * 0.7)))]); } for (let i = 0; i < 4; i++) { const x = Math.floor(t.r() * S), y = Math.floor(t.r() * S); t.stroke(x, y, 2, 1, 0, hex('#26282d')); } },
  basalt_top: (t) => { const vo = t.voronoi(5), P = pal('#3e4248', '#494d54', '#53575e', '#5e626a'); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const c = vo.at(x, y); t.set(x, y, c.d2 - c.d1 < 1 ? hex('#25272c') : P[Math.max(0, Math.min(3, Math.floor(c.v * 3 + (-(c.ox + c.oy) / 8) + 0.5)))]); } },
  // ---- update 5: the bed (our own design: a wooden frame, a patchwork quilt and a plump pillow)
  bed_top: (t) => {
    const Q = [hex('#b8503a'), hex('#d9a441'), hex('#5f8f3a'), hex('#4f79a8')], n = t.noise(6);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const q = Q[((x >> 2) + (y >> 2) * 3) & 3], k = 0.9 + n[y * S + x] * 0.16; t.set(x, y, q.map((v) => v * k)); if ((x & 3) === 0 || (y & 3) === 0) t.set(x, y, q.map((v) => v * 0.72)); }
    for (let y = 1; y <= 4; y++) for (let x = 2; x <= 13; x++) { const e = y === 1 || y === 4 || x === 2 || x === 13; t.set(x, y, e ? hex('#d8cdb6') : hex('#f4efe2').map((v) => v * (0.94 + t.r() * 0.06))); }
    for (let i = 0; i < S; i++) { t.set(i, 0, hex('#8a5a32')); t.set(i, 15, hex('#6a4424')); t.set(0, i, hex('#8a5a32')); t.set(15, i, hex('#6a4424')); }
  },
  bed_side: (t) => {
    const W = pal('#a9783f', '#b5834c', '#9e6f3a'), n = t.noise(8);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t.set(x, y, W[(x >> 2) % 3].map((v) => v * (0.92 + n[y * S + x] * 0.14)));
    for (let x = 0; x < S; x++) for (let y = 0; y <= 5; y++) { const q = [hex('#b8503a'), hex('#d9a441'), hex('#5f8f3a'), hex('#4f79a8')][(x >> 2) & 3]; t.set(x, y, q.map((v) => v * (y === 5 ? 0.6 : 0.95 - y * 0.03))); }
    for (let x = 0; x < S; x++) { t.set(x, 6, hex('#5a3a1e')); t.set(x, 11, hex('#5a3a1e')); }
    for (const x of [0, 1, 14, 15]) for (let y = 6; y < S; y++) t.set(x, y, hex('#6a4424'));
    for (let y = 12; y < S; y++) for (let x = 2; x < 14; x++) t.set(x, y, hex('#2b1b10'));
  },
  // ---- update 6: wool, farmland, crops, torches (our own art)
  // Wool: soft cream fleece in tight curls (little rings with a lit top-left and a shaded bottom-right), no grid lines.
  wool: (t) => {
    const P = pal('#c9c1b1', '#dad3c5', '#e7e1d5', '#f2eee5', '#fcfaf5'); painted(t, P, [0.3, 0.4, 0.3], 0.1);
    for (let i = 0; i < 30; i++) {
      const cx = Math.floor(t.r() * S), cy = Math.floor(t.r() * S);
      for (const [dx, dy, c] of [[-1, 0, 4], [0, -1, 4], [1, 0, 1], [0, 1, 1], [-1, -1, 3], [1, 1, 0]]) t.set(cx + dx, cy + dy, P[c]);
      t.set(cx, cy, P[2]);
    }
    for (let i = 0; i < 10; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#c9c2b3'));
  },
  // Farmland: dark tilled soil in ridges and furrows running across the tile.
  farmland: (t) => farmland(t, false),
  farmland_wet: (t) => farmland(t, true),
  wheat_0: (t) => wheat(t, 0), wheat_1: (t) => wheat(t, 1), wheat_2: (t) => wheat(t, 2), wheat_3: (t) => wheat(t, 3),
  wheat_4: (t) => wheat(t, 4), wheat_5: (t) => wheat(t, 5), wheat_6: (t) => wheat(t, 6), wheat_7: (t) => wheat(t, 7),
  carrots_0: (t) => carrots(t, 0), carrots_1: (t) => carrots(t, 1), carrots_2: (t) => carrots(t, 2), carrots_3: (t) => carrots(t, 3),
  // Torch, as an item card: a birch-pale stick with a cloth wrap and a teardrop flame.
  torch: (t) => {
    plant(t);
    for (let y = 6; y < S; y++) { t.set(7, y, hex('#b88a55')); t.set(8, y, hex('#7d5530')); }
    for (const y of [6, 7]) { t.set(7, y, hex('#5a3a22')); t.set(8, y, hex('#3e2716')); }
    flame(t, 7.5, 5.5, 3.2, 5);
  },
  torch_stick: (t) => { // the post's sides, squeezed to 2/16 wide: light left half, shaded right half, a dark cloth wrap on top
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const wrap = y < 4, c = wrap ? (x < 8 ? hex('#5a3a22') : hex('#3e2716')) : (x < 8 ? hex('#b88a55') : hex('#8a5f36'));
      t.set(x, y, c); if (!wrap && t.r() < 0.12) t.shade(x, y, 0.9);
    }
  },
  torch_flame: (t) => { // the glowing ember end of the post
    const F = pal('#c4451f', '#e0672b', '#f08a3c', '#f7b24a', '#ffd873', '#fff1b0');
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t.set(x, y, F[Math.max(0, Math.min(5, Math.floor(5.6 - y / 3 + (t.r() - 0.5))))]);
  },
  torch_top: (t) => { const F = pal('#f7b24a', '#ffd873', '#fff1b0'); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const r = Math.hypot(x - 7.5, y - 7.5); t.set(x, y, F[r < 3 ? 2 : r < 6 ? 1 : 0]); } },
  torch_fire: (t) => { plant(t); flame(t, 7.5, 9, 5.5, 8.5); },
  // ---- update 2 stations (our own designs: a carpenter's bench, a banded strongbox, a brick kiln)
  bench_top: (t) => {
    const W = pal('#c99a5f', '#bd8d54', '#b1824a', '#d4a66c'), n = t.noise(8);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = 0.93 + n[y * S + x] * 0.14 + (t.r() < 0.1 ? -0.06 : 0); t.set(x, y, W[(y >> 2) % 4].map((v) => v * k)); }
    for (let i = 0; i < S; i++) { t.set(i, 0, hex('#e3bb82')); t.set(0, i, hex('#e3bb82')); t.set(i, 15, hex('#6a4424')); t.set(15, i, hex('#6a4424')); }
    // the carved 3x3 grid: a dark groove with a lit lower-right lip
    for (const g of [5, 10]) for (let i = 1; i < 15; i++) { t.set(g, i, hex('#5a3a1e')); t.set(g + 1, i, hex('#e0b57b')); t.set(i, g, hex('#5a3a1e')); t.set(i, g + 1, hex('#e0b57b')); }
    for (const g of [5, 10]) for (const h of [5, 10]) t.set(g, h, hex('#3e2713'));
    // brass corner pins and a pencil mark
    for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) { t.set(x, y, hex('#e7b43c')); t.set(x + 1, y + 1, hex('#a0721c')); }
    t.stroke(7, 8, 3, 1, 0, hex('#4b3a2c'));
    for (let i = 0; i < 3; i++) { const x = 1 + Math.floor(t.r() * 13), y = 1 + Math.floor(t.r() * 13); if (x !== 5 && x !== 10 && y !== 5 && y !== 10) t.set(x, y, hex('#8f6437')); }
  },
  bench_side: (t) => {
    const P = pal('#a9783f', '#b5834c', '#9e6f3a'), n = t.noise(8);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = 0.92 + n[y * S + x] * 0.15; t.set(x, y, P[(x >> 2) % 3].map((v) => v * k)); if (x % 4 === 0 && y > 2) t.set(x, y, hex('#7a522b')); }
    // thick tabletop lip
    for (let x = 0; x < S; x++) { t.set(x, 0, hex('#e3bb82')); t.set(x, 1, hex('#c4935a')); t.set(x, 2, hex('#5a3a1e')); }
    // a mallet hanging from a peg
    t.set(3, 4, hex('#3e2713'));
    for (let x = 1; x <= 5; x++) { t.set(x, 5, hex('#cfc9bd')); t.set(x, 6, hex('#8e8b84')); t.set(x, 7, hex('#5a5853')); }
    for (let y = 8; y <= 11; y++) { t.set(3, y, hex('#d9b07a')); t.set(4, y, hex('#6a4424')); }
    // a bow saw: wooden frame with a toothed blade
    for (let x = 8; x <= 14; x++) t.set(x, 4, hex('#6a4424'));
    for (let y = 4; y <= 9; y++) { t.set(8, y, hex('#6a4424')); t.set(14, y, hex('#6a4424')); }
    for (let x = 9; x <= 13; x++) { t.set(x, 8, hex('#d5d2ca')); t.set(x, 9, (x & 1) ? hex('#8f8b82') : hex('#f6f3ec')); }
    t.stroke(11, 5, 3, 0, 1, hex('#e7b43c')); // the twine twist
    // apron rail and legs with the dark space under the bench
    for (let x = 0; x < S; x++) { t.set(x, 12, hex('#c4935a')); t.set(x, 13, hex('#7a522b')); }
    for (let y = 14; y < S; y++) for (let x = 0; x < S; x++) { const leg = x <= 2 || x >= 13; t.set(x, y, leg ? (x === 0 || x === 13 ? hex('#a9783f') : hex('#7a522b')) : hex('#2b1d11')); }
  },
  chest_top: (t) => chestBoards(t, true, false),
  chest_side: (t) => chestBoards(t, false, false),
  chest_front: (t) => chestBoards(t, false, true),
  furnace_top: (t) => {
    kilnBricks(t);
    // a round chimney grate in the middle
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const r = Math.hypot(x - 7.5, y - 7.5);
      if (r < 4.9 && r >= 3.9) t.set(x, y, x + y < 15 ? hex('#b2a89c') : hex('#4a433d'));
      else if (r < 3.9) t.set(x, y, (x === 6 || x === 9 || y === 6 || y === 9) ? hex('#6f6760') : hex('#1a1613'));
    }
  },
  furnace_side: (t) => kilnBricks(t),
  furnace_front: (t) => kilnFront(t, false),
  furnace_front_lit: (t) => kilnFront(t, true),
};

// Banded strongbox: dark stained boards, two iron straps with rivets, a lid seam, and on the front a round brass lock.
function chestBoards(t, top, lock) {
  const P = pal('#93622f', '#86582a', '#9f6c36', '#7b4f25'), n = t.noise(8);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = 0.9 + n[y * S + x] * 0.18 + (t.r() < 0.1 ? -0.07 : 0); t.set(x, y, P[Math.floor(y / 4) % 4].map((v) => v * k)); }
  if (top) for (const y of [3, 7, 11]) for (let x = 0; x < S; x++) t.set(x, y, hex('#5a3a1c'));
  else {
    for (let x = 0; x < S; x++) { t.set(x, 9, hex('#5a3a1c')); t.set(x, 5, hex('#2e1d0e')); t.set(x, 6, hex('#b0804a')); } // board seam, lid seam + lit edge
  }
  for (let i = 0; i < S; i++) { t.set(i, 0, hex('#5a3a1c')); t.set(0, i, hex('#5a3a1c')); t.set(i, 15, hex('#3d2612')); t.set(15, i, hex('#3d2612')); }
  if (top) { // the lid: an iron rim all round with corner rivets (no direction, so it fits every facing)
    for (let i = 0; i < S; i++) { t.set(i, 0, hex('#a7a196')); t.set(0, i, hex('#a7a196')); t.set(i, 15, hex('#4a4640')); t.set(15, i, hex('#4a4640')); t.set(i, 1, hex('#6f6a62')); t.set(1, i, hex('#6f6a62')); t.set(i, 14, hex('#6f6a62')); t.set(14, i, hex('#6f6a62')); }
    for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14], [7, 1], [7, 14], [1, 7], [14, 7]]) t.set(x, y, hex('#e9e4d9'));
    t.stroke(6, 7, 4, 1, 0, hex('#2e1d0e')); t.stroke(6, 8, 4, 1, 0, hex('#b0804a')); // a carved grip
    return;
  }
  // iron straps
  for (const bx of [3, 12]) for (let y = 0; y < S; y++) { t.set(bx - 1, y, hex('#a7a196')); t.set(bx, y, hex('#6f6a62')); if (y === 5) { t.set(bx - 1, y, hex('#3a3632')); t.set(bx, y, hex('#3a3632')); } }
  for (const bx of [3, 12]) for (const ry of [2, 8, 13]) { t.set(bx - 1, ry, hex('#e9e4d9')); t.set(bx, ry + 1, hex('#4a4640')); }
  if (lock) { // round brass lock plate over the lid seam, with a keyhole
    for (let y = 2; y <= 10; y++) for (let x = 3; x <= 12; x++) {
      const r = Math.hypot(x - 7.5, y - 6); if (r > 3.4) continue;
      t.set(x, y, r > 2.5 ? (x + y > 14 ? hex('#8a5e14') : hex('#f5d36a')) : (x + y < 13 ? hex('#f0c550') : hex('#d29e2e')));
    }
    t.set(5, 4, hex('#fff3b0'));
    for (const [x, y] of [[7, 4], [8, 4], [7, 5], [8, 5], [7, 6], [7, 7]]) t.set(x, y, hex('#1d1a16')); // keyhole: round top, slot below
    t.set(8, 6, hex('#8a5e14')); t.set(8, 7, hex('#8a5e14'));
  }
}
// Kiln bricks: rounded stone blocks in running bond with dark mortar, lit from the top-left.
const KILN = pal('#6a625c', '#77706a', '#847c74', '#918880', '#9f958b');
function kilnBricks(t) {
  const n = t.noise(4);
  for (let row = 0; row < 4; row++) {
    const y0 = row * 4, off = row & 1 ? 4 : 0;
    for (let b = 0; b < 3; b++) {
      const x0 = ((b * 8 + off) % S), shade = Math.floor(t.r() * 3);
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 8; dx++) {
        const x = (x0 + dx) % S, y = y0 + dy;
        if (dy === 3 || dx === 7) { t.set(x, y, hex('#3f3832')); continue; }
        let v = shade + 1 + (dy === 0 || dx === 0 ? 1 : 0) - (dy === 2 || dx === 6 ? 1 : 0) + Math.round((n[y * S + x] - 0.5) * 1.4);
        t.set(x, y, KILN[Math.max(0, Math.min(4, v))]);
      }
    }
  }
  for (let i = 0; i < 6; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), hex('#5b534d'));
}
// Kiln front: bricks around an arched mouth with a light stone surround and sill; lit = a fire inside.
function kilnFront(t, lit) {
  kilnBricks(t);
  const inMouth = (x, y) => y >= 6 && y <= 13 && x >= 4 && x <= 11 && !(y === 6 && (x === 4 || x === 11)) || (y === 5 && x >= 6 && x <= 9);
  const rim = (x, y) => !inMouth(x, y) && (inMouth(x - 1, y) || inMouth(x + 1, y) || inMouth(x, y - 1) || inMouth(x, y + 1) || inMouth(x - 1, y + 1) || inMouth(x + 1, y + 1));
  const FIRE = pal('#8a2f18', '#c4451f', '#e0672b', '#f08a3c', '#f7b24a', '#ffd873');
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (inMouth(x, y)) {
      if (!lit) { t.set(x, y, y === 13 ? hex('#4d4640') : y >= 11 ? hex('#25201c') : hex('#15110e')); if (y === 13 && (x & 1)) t.set(x, y, hex('#6a625c')); continue; }
      const h = (13 - y) / 8, flick = Math.sin(x * 2.1 + y * 0.7) * 0.18 + (t.r() - 0.5) * 0.25, v = 1 - h * 1.1 + flick - Math.abs(x - 7.5) * 0.05;
      t.set(x, y, FIRE[Math.max(0, Math.min(5, Math.floor(v * 6)))]);
    } else if (rim(x, y)) t.set(x, y, lit ? (y < 7 ? hex('#c99a7a') : hex('#d8a57e')) : (x + y < 16 ? hex('#b8aea1') : hex('#a39a8e')));
  }
  if (lit) { for (const x of [5, 7, 8, 10]) t.set(x, 13, hex('#5a2a12')); t.set(6, 13, hex('#fff1b0')); t.set(9, 13, hex('#ffe08a')); }
  for (let x = 3; x <= 12; x++) { t.set(x, 14, hex('#b8aea1')); t.set(x, 15, hex('#6a625c')); } // sill
  for (let x = 6; x <= 9; x++) t.set(x, 2, lit ? hex('#e0672b') : hex('#1d1a16')); // draught slot
  for (let x = 5; x <= 10; x++) t.set(x, 1, hex('#a39a8e'));
}

// ---- update 6 helpers
function farmland(t, wet) {
  const P = wet ? pal('#2c1a0e', '#35200f', '#3f2714', '#4a2f19', '#563820') : pal('#4a2e18', '#573720', '#644127', '#724b2e', '#7f5535');
  const n = t.noise(8);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const row = y % 4, ridge = row === 0 ? 3 : row === 1 ? 2 : row === 2 ? 1 : 0; // lit ridge top, then the furrow
    const v = ridge + (n[y * S + x] - 0.5) * 1.6 + (t.r() - 0.5) * 0.6;
    t.set(x, y, P[Math.max(0, Math.min(4, Math.round(v)))]);
  }
  for (let i = 0; i < 7; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * 4) * 4 + 3, wet ? hex('#1c1008') : hex('#3a2312'));
  for (let i = 0; i < 4; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * S), wet ? hex('#6a5a4c') : hex('#9a8672')); // pebbles
  if (wet) for (let i = 0; i < 5; i++) t.set(Math.floor(t.r() * S), Math.floor(t.r() * 4) * 4, hex('#6d5640')); // a wet glint on ridges
}
// Wheat by stage 0..7: stalks grow taller, turn from green to gold, and get braided heads at the top.
function wheat(t, s) {
  plant(t);
  const G = pal('#3f7a2a', '#4f8d30', '#62a238'), Y = pal('#8f8a2e', '#b5a33a', '#d1b44a'), Au = pal('#a9822e', '#cfa544', '#e8c862', '#f6dd8a');
  const h = 2 + Math.round(s * 1.75), ripe = s >= 7, turning = s >= 5;
  const cols = [1, 3, 5, 7, 9, 11, 13, 14];
  cols.forEach((x, k) => {
    const hh = Math.max(1, Math.min(15, h - (k % 3) + (k === 3 ? 1 : 0))), lean = ((k * 5) % 3) - 1;
    for (let j = 0; j < hh; j++) {
      const y = 15 - j, xx = x + (j > hh * 0.6 ? lean : 0), P = ripe ? Au : turning ? Y : G;
      t.set(xx, y, P[Math.min(P.length - 1, Math.floor((j / hh) * P.length))]);
    }
    if (s >= 4) { // heads: a short braided ear on top of each stalk
      const top = 16 - hh, xx = x + lean, P = ripe ? Au : Y;
      for (let j = 0; j < (ripe ? 4 : 3); j++) { t.set(xx, top + j, P[ripe ? 3 - (j & 1) : 2 - (j & 1)]); if (j & 1) t.set(xx + 1, top + j, P[1]); }
    }
  });
}
// Carrots by stage 0..3: bushier feathery tops; at the last stage the orange shoulders peek out of the soil.
function carrots(t, s) {
  plant(t);
  const G = pal('#2f6a24', '#3d7f2c', '#4f9535', '#66aa40');
  const h = [3, 6, 8, 10][s], n = [3, 4, 4, 4][s];
  for (let k = 0; k < n; k++) {
    const x = 2 + Math.round((k + 0.5) * 12 / n), lean = (k % 2 ? 1 : -1) * (0.3 + 0.2 * k);
    for (let j = 0; j < h; j++) { const y = 15 - j - (s === 3 ? 2 : 0), xx = Math.round(x + lean * j * j / (h * 2)); t.set(xx, y, G[Math.min(3, Math.floor(j / h * 4))]); if (j > h * 0.4 && j % 2 === 0) { t.set(xx - 1, y, G[2]); t.set(xx + 1, y - 1, G[3]); } }
    if (s === 3) { for (const [dx, dy, c] of [[-1, 0, '#e0742a'], [0, 0, '#f08a3c'], [1, 0, '#c45c1f'], [0, 1, '#d8681f'], [-1, 1, '#f29a52']]) t.set(x + dx, 14 + dy, hex(c)); }
  }
}
// A teardrop flame (alpha outside): white-hot core, yellow, orange rim.
function flame(t, cx, cy, rw, rh) {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5 - cx) / rw, dy = (y + 0.5 - cy) / rh, top = dy < 0 ? dy * (0.75 + 0.6 * Math.abs(dx)) : dy, r = Math.hypot(dx * (dy < 0 ? 1 + (-dy) * 1.2 : 1), top);
    if (r > 1) continue;
    t.set(x, y, r < 0.35 ? hex('#fff6d0') : r < 0.62 ? hex('#ffd873') : r < 0.85 ? hex('#f7a13a') : hex('#e0672b'));
  }
}

export function paintTile(name) {
  const t = new Tile(name), f = PAINT[name];
  if (f) f(t); else { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t.set(x, y, (x >> 2 ^ y >> 2) & 1 ? [230, 60, 200] : [40, 20, 40]); }
  return t.d;
}
export const PAINTED = Object.keys(PAINT);

// All layers bottom-row-first (texture v goes up), one after another.
export function paintLayers() {
  const N = TILE_NAMES.length, data = new Uint8Array(S * S * 4 * N);
  TILE_NAMES.forEach((name, l) => { const px = paintTile(name); for (let y = 0; y < S; y++) data.set(px.subarray(y * S * 4, (y + 1) * S * 4), l * S * S * 4 + (S - 1 - y) * S * 4); });
  return data;
}
// A 2D atlas with 2-pixel gutters (edge pixels repeated) so mipmaps don't bleed between tiles.
export function paintAtlas() {
  const N = TILE_NAMES.length, C = 20, G = 2, cols = 8, rows = Math.ceil(N / cols), W = cols * C, H = rows * C, data = new Uint8Array(W * H * 4), uvs = {};
  TILE_NAMES.forEach((name, l) => {
    const px = paintTile(name), cx = l % cols, cy = Math.floor(l / cols), x0 = cx * C, y0 = H - (cy + 1) * C; // y0: bottom data row of the cell
    for (let y = -G; y < S + G; y++) for (let x = -G; x < S + G; x++) {
      const sx = Math.max(0, Math.min(S - 1, x)), sy = Math.max(0, Math.min(S - 1, y)), s = (sy * S + sx) * 4, d = ((y0 + G + (S - 1 - y)) * W + x0 + G + x) * 4;
      data[d] = px[s]; data[d + 1] = px[s + 1]; data[d + 2] = px[s + 2]; data[d + 3] = px[s + 3];
    }
    uvs[name] = [(x0 + G) / W, (y0 + G) / H, (x0 + G + S) / W, (y0 + G + S) / H];
  });
  return { data, W, H, uvs };
}

export function createTextures(THREE, { anisotropy = 1 } = {}) {
  const N = TILE_NAMES.length;
  const array = new THREE.DataArrayTexture(paintLayers(), S, S, N);
  array.format = THREE.RGBAFormat; array.type = THREE.UnsignedByteType; array.colorSpace = THREE.SRGBColorSpace;
  array.wrapS = array.wrapT = THREE.RepeatWrapping; array.magFilter = THREE.NearestFilter; array.minFilter = THREE.NearestMipmapLinearFilter;
  array.generateMipmaps = true; array.anisotropy = anisotropy; array.needsUpdate = true;
  const A = paintAtlas();
  const tex = new THREE.DataTexture(A.data, A.W, A.H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  const fallback = [0, 0, 16 / A.W, 16 / A.H];
  return { array, layers: N, layer: (name) => TILE_NAMES.indexOf(name), atlas: { texture: tex, uv: (name) => A.uvs[name] || fallback, size: [A.W, A.H] } };
}
