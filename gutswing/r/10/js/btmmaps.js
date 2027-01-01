// BE THE MONSTER MAPS (update 10). Four places made only for Be the Monster hunts (never Casual/Tag/Infection/Rot):
// THE KILL FLOOR (slaughterhouse), THE DRAIN (sewer), BONEYARD (graves under a giant ribcage), THE FURNACE (foundry).
// Built in code like the monster room: one shared 1024 atlas drawn with plain 2D calls, geometry with the light baked into
// vertex colours (lamps, shadows from the big solid boxes, grime), additive glow cards, one animated liquid per map.
// Each map is a closed box far from everything (walls, a ceiling, killY), and climbable Gorilla Tag style: flat walls, smooth
// tubes, ledges and beams at many heights, loops round the big pieces, hiding holes, and no spot a monster can't reach.
// world.addArea(btm) merges `parts` into the world collider (before the Collider is built), makes areaAt() return the map id
// inside one, isSafe() false there, and calls btm.update() from world.update(), hiding everything else while you're inside.
// Draw calls per map: up to 4 solid chunks + glows + liquid (+ the Boneyard's sky). Nothing of one map draws from another.
import * as THREE from 'three';
const V3 = THREE.Vector3, M4 = THREE.Matrix4;

// In the order the map boards show them. amb: which existing ambience loop plays there. colors: sky, ground, accent (for drawings).
export const BTM_MAPS = [
  { id: 'killfloor', name: 'THE KILL FLOOR', blurb: 'HOOK RAILS, CARCASSES, COLD ROOMS', amb: 'ward', colors: ['#2a1d1a', '#5a2a22', '#d8d0bc'] },
  { id: 'drain', name: 'THE DRAIN', blurb: 'PIPES, TUNNELS, BLACK WATER', amb: 'ward', colors: ['#0f1a14', '#2e3a26', '#a8c47a'] },
  { id: 'boneyard', name: 'BONEYARD', blurb: 'DEAD TREES UNDER A GIANT RIBCAGE', amb: 'forest', colors: ['#1c2430', '#2e2822', '#e2d6b4'] },
  { id: 'furnace', name: 'THE FURNACE', blurb: 'CHAINS, VATS, MOLTEN IRON', amb: 'lobby', colors: ['#24100a', '#3a1c10', '#ff8a2a'] },
];
// Far from the Stump (world bounds x -39..64, z -101..15) and the monster room (-80, 0, 40), 100 m from each other.
const ORIGIN = { killfloor: [-200, 0, 200], drain: [-100, 0, 200], boneyard: [100, 0, 200], furnace: [200, 0, 200] };
// The look inside each map (world.js blends to it like its own LOOK): fog, hemisphere and key light for characters.
export const BTM_LOOK = {
  killfloor: { fog: 0x150d0b, d: .024, sky: 0xd6d2c4, gnd: 0x46201a, hi: 1.0, sun: 0xdfe8d8, si: 1.05, dir: [.15, 1, .3] },
  drain: { fog: 0x0a110d, d: .038, sky: 0x93ab92, gnd: 0x202418, hi: .92, sun: 0xbcd9a0, si: .9, dir: [-.2, 1, .2] },
  boneyard: { fog: 0x1b212b, d: .042, sky: 0x8a99b0, gnd: 0x2c2520, hi: .95, sun: 0xaec2de, si: 1.05, dir: [.35, .8, -.45] },
  furnace: { fog: 0x1e0b05, d: .026, sky: 0xffb678, gnd: 0x401608, hi: 1.05, sun: 0xffa050, si: 1.2, dir: [0, .6, .8] },
};
const KILL_Y = -6; // below every floor (the Drain's channels bottom out at -0.7)

// ---------------------------------------------------------------- small helpers
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash3 = (x, y, z) => { const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return h - Math.floor(h); };
const vnoise = (x, y, z) => { const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = sm(x - xi), v = sm(y - yi), w = sm(z - zi); let r = 0;
  for (let k = 0; k < 8; k++) { const a = k & 1, b = k >> 1 & 1, c = k >> 2 & 1; r += hash3(xi + a, yi + b, zi + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w); } return r; }, sm = t => t * t * (3 - 2 * t);
const fbm = (x, y, z) => vnoise(x, y, z) * .62 + vnoise(x * 2.13 + 5.2, y * 2.13 + 1.7, z * 2.13 + 9.1) * .38; // smooth value noise, 0..1
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const sstep = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const rgb = (r, g, b, a) => a === undefined ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const TAU = Math.PI * 2, W1 = [1, 1, 1];

// ---------------------------------------------------------------- the atlas: every surface of all four maps
const AT = 1024, REG = {
  tile: [0, 0, 256, 256], conc: [256, 0, 256, 256], steel: [512, 0, 256, 256], grate: [768, 0, 256, 256],
  brick: [0, 256, 256, 256], slime: [256, 256, 256, 256], pipe: [512, 256, 256, 256], rust: [768, 256, 256, 256],
  dirt: [0, 512, 256, 256], bark: [256, 512, 256, 256], bone: [512, 512, 256, 256], meat: [768, 512, 256, 256],
  rock: [0, 768, 256, 256], stone: [256, 768, 256, 256], fire: [512, 768, 256, 256], hazard: [768, 768, 248, 248], white: [1016, 1016, 8, 8],
};
function drawAtlas(c) {
  // Every region tiles, so nothing here may run top to bottom (gradients, bands) or stand out alone (big blobs): those become
  // stripes and polka dots across a wall. Variation is many small low-contrast marks; stains, blood and slime are baked into
  // the vertex colours instead (smooth noise, never repeats).
  const g = c.getContext('2d'), R = rng(23);
  const fill = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const dot = (x, y, rx, ry, col, rot = 0) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); };
  const clip = (X, Y, W, H, x, y) => [Math.min(X + W - 2, Math.max(X + 1, x)), Math.min(Y + H - 2, Math.max(Y + 1, y))];
  // mottle: lots of small soft marks in two tones
  const mottle = (X, Y, W, H, n, dark, light, a, r0 = 1, r1 = 4) => { for (let i = 0; i < n; i++) { const [x, y] = clip(X, Y, W, H, X + R() * W, Y + R() * H), r = r0 + R() * (r1 - r0); dot(x, y, r, r * (.5 + R() * .8), `rgba(${R() < .5 ? dark : light},${a * (.3 + R() * .7)})`, R() * 3); } };
  // a stain: a cluster of faint marks that thins out from its middle (irregular, never a disc)
  const stain = (X, Y, W, H, cx, cy, rad, col, a) => { for (let i = 0; i < 40; i++) { const t = Math.sqrt(R()), w = R() * TAU, [x, y] = clip(X, Y, W, H, cx + Math.cos(w) * rad * t, cy + Math.sin(w) * rad * t * .7), r = rad * (.08 + R() * .16); dot(x, y, r, r * (.4 + R() * .6), `rgba(${col},${a * (1 - t * .7)})`, R() * 3); } };
  const streak = (X, Y, W, H, n, col, a, len = 40) => { for (let i = 0; i < n; i++) { const x = X + 2 + R() * (W - 6), y = Y + R() * (H - len), l = len * (.4 + R()); fill(x, y, 1 + R() * 2, Math.min(l, Y + H - 2 - y), `rgba(${col},${a * (.4 + R() * .6)})`); } };
  const crack = (X, Y, W, H, x, y, n, col, lw = 1.5) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < n; k++) { x = Math.min(X + W - 3, Math.max(X + 3, x + (R() - .5) * 26)); y = Math.min(Y + H - 3, y + 6 + R() * 14); g.lineTo(x, y); } g.stroke(); };
  const bricks = (X, Y, rows, bw, mortar, base, vary, seed) => { fill(X, Y, 256, 256, mortar); for (let r = 0; r < rows; r++) for (let q = -1; q < 256 / bw + 1; q++) { const x = X + q * bw + (r % 2) * bw / 2, y = Y + r * (256 / rows), v = R(), x0 = Math.max(X, x + 2), x1 = Math.min(X + 256, x + bw - 2); if (x1 <= x0) continue; fill(x0, y + 2, x1 - x0, 256 / rows - 4, rgb(base[0] + v * vary, base[1] + v * vary * .7, base[2] + v * vary * .5)); } void seed; };
  g.fillStyle = '#6a5e52'; g.fillRect(0, 0, AT, AT);
  // tile: yellowed glazed tiles, 4 x 4, dark grout, each tile a little different, the odd crack and chip
  { const [X, Y] = REG.tile, T = 64; fill(X, Y, 256, 256, '#3a302a');
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) { const x = X + q * T, y = Y + r * T, v = R(); fill(x + 3, y + 3, T - 6, T - 6, rgb(176 + v * 18, 168 + v * 16, 142 + v * 14)); fill(x + 3, y + 3, T - 6, 2, 'rgba(255,255,240,.22)'); fill(x + 3, y + T - 5, T - 6, 2, 'rgba(0,0,0,.12)');
      mottle(x + 3, y + 3, T - 6, T - 6, 14, '110,90,70', '240,236,220', .12, 1, 5); if (R() < .2) crack(x, y, T, T, x + 8 + R() * 44, y + 4, 3, 'rgba(60,44,34,.55)', 1.2); if (R() < .12) dot(x + 6 + R() * 50, y + 6 + R() * 50, 3, 2, 'rgba(70,56,44,.7)'); } }
  // conc: worn concrete, grey-brown, fine grit and faint stains
  { const [X, Y] = REG.conc; fill(X, Y, 256, 256, '#5c5048'); mottle(X, Y, 256, 256, 1400, '34,26,22', '130,116,104', .18, .6, 2.4);
    for (let i = 0; i < 6; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 24 + R() * 30, R() < .5 ? '40,26,20' : '90,40,30', .07); mottle(X, Y, 256, 256, 60, '24,18,14', '150,136,120', .25, .5, 1.2); }
  // steel: riveted plate, cold grey, rust weeping down from the rivets in thin runs
  { const [X, Y] = REG.steel; fill(X, Y, 256, 256, '#6a665f'); mottle(X, Y, 256, 256, 700, '60,54,48', '150,146,138', .14, .6, 3);
    for (let i = 0; i < 5; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 18 + R() * 20, '110,56,28', .09);
    fill(X, Y, 256, 3, 'rgba(255,255,255,.10)'); fill(X, Y + 252, 256, 4, 'rgba(0,0,0,.30)'); fill(X + 252, Y, 4, 256, 'rgba(0,0,0,.30)'); fill(X, Y, 3, 256, 'rgba(255,255,255,.06)');
    for (let k = 0; k < 8; k++) for (const y of [12, 242]) { const x = X + 14 + k * 32; dot(x, Y + y + 1, 5, 5, '#3e3a35'); dot(x - 1, Y + y - 1, 3.5, 3.5, '#a29c92'); if (y < 100 && R() < .6) fill(x - 1, Y + y + 5, 2, 12 + R() * 40, 'rgba(110,50,22,.28)'); } }
  // grate: catwalk grating, black holes in a dark steel lattice, worn bright on the bars
  { const [X, Y] = REG.grate; fill(X, Y, 256, 256, '#4c4842'); for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) { fill(X + 4 + q * 32, Y + 4 + r * 32, 24, 24, '#0c0a09'); fill(X + 4 + q * 32, Y + 2 + r * 32, 24, 2, 'rgba(210,200,180,.22)'); }
    mottle(X, Y, 256, 256, 160, '90,44,22', '190,180,160', .2, .6, 2); }
  // brick: the sewer's bricks, dark brown-red, running bond, grit; slime is baked in low on the walls
  { const [X, Y] = REG.brick; bricks(X, Y, 8, 64, '#221a15', [70, 44, 34], 26); mottle(X, Y, 256, 256, 900, '20,14,10', '120,96,76', .16, .6, 2.5); for (let i = 0; i < 5; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 26, '30,40,22', .08); }
  // slime: wet dark concrete with a green-black film
  { const [X, Y] = REG.slime; fill(X, Y, 256, 256, '#34362c'); mottle(X, Y, 256, 256, 1300, '14,18,12', '92,104,76', .18, .6, 3); for (let i = 0; i < 7; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 30, '18,24,14', .08); }
  // pipe: painted iron, a dull green gone to rust in small patches, flange bands at the region's ends (so every per metres)
  { const [X, Y] = REG.pipe; fill(X, Y, 256, 256, '#4a5442'); mottle(X, Y, 256, 256, 600, '50,56,44', '112,126,100', .16, .8, 3); for (let i = 0; i < 7; i++) stain(X, Y, 256, 256, X + R() * 256, Y + 30 + R() * 190, 12 + R() * 14, '118,62,30', .2);
    streak(X, Y + 24, 256, 210, 30, '96,52,26', .12, 50); for (const y of [0, 238]) { fill(X, Y + y, 256, 18, '#2e2c26'); fill(X, Y + y + 3, 256, 2, 'rgba(200,190,170,.18)'); } for (let k = 0; k < 256; k += 32) dot(X + k + 14, Y + 9, 3, 3, '#8a8478'); }
  // rust: the furnace's iron, scorched near-black brown with fine rust grain and scale
  { const [X, Y] = REG.rust; fill(X, Y, 256, 256, '#3a2c24'); mottle(X, Y, 256, 256, 1500, '20,14,12', '120,66,34', .2, .6, 2.6); for (let i = 0; i < 6; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 26, '130,64,28', .07);
    for (let i = 0; i < 6; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 18, '14,10,8', .09); }
  // dirt: grave earth, grey-brown, small stones (one grey each), root threads
  { const [X, Y] = REG.dirt; fill(X, Y, 256, 256, '#3c332b'); mottle(X, Y, 256, 256, 1600, '22,18,14', '100,88,74', .2, .6, 2.6);
    for (let i = 0; i < 45; i++) { const v = 70 + R() * 50, [x, y] = clip(X, Y, 256, 256, X + R() * 256, Y + R() * 256); dot(x, y, 1.5 + R() * 3, 1 + R() * 2.2, rgb(v, v * .94, v * .86, .75), R() * 3); }
    for (let i = 0; i < 8; i++) { g.strokeStyle = 'rgba(24,18,12,.35)'; g.lineWidth = 1.2; g.beginPath(); let [x, y] = [X + 20 + R() * 216, Y + 20 + R() * 216]; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x = Math.min(X + 250, Math.max(X + 5, x + (R() - .5) * 36)); y = Math.min(Y + 250, Math.max(Y + 5, y + (R() - .5) * 36)); g.lineTo(x, y); } g.stroke(); } }
  // bark: dead wood, silver-grey, fibres running along the limb (v), thin dark splits
  { const [X, Y] = REG.bark; fill(X, Y, 256, 256, '#5c564f'); for (let i = 0; i < 110; i++) { const x = X + 1 + R() * 252; fill(x, Y, 1 + R() * 2.5, 256, `rgba(${R() < .5 ? '30,26,22' : '140,134,124'},${.08 + R() * .14})`); }
    for (let i = 0; i < 12; i++) { const x = X + 2 + R() * 250, y = Y + R() * 200; fill(x, y, 1.5 + R() * 1.5, 16 + R() * 40, 'rgba(18,14,10,.6)'); } mottle(X, Y, 256, 256, 200, '30,26,22', '150,144,134', .12, .6, 2); }
  // bone: old ivory, fine pores and hairline cracks, faint brown
  { const [X, Y] = REG.bone; fill(X, Y, 256, 256, '#c8bb9c'); mottle(X, Y, 256, 256, 1000, '130,112,84', '236,228,206', .14, .5, 2.4);
    for (let i = 0; i < 6; i++) crack(X, Y, 256, 256, X + 10 + R() * 236, Y + R() * 140, 4, 'rgba(100,80,56,.35)', 1); for (let i = 0; i < 5; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 30, '130,100,60', .06); }
  // meat: a side of beef, dark red under a thick cream fat cover that splits into marbling
  { const [X, Y] = REG.meat; fill(X, Y, 256, 256, '#5a1410'); mottle(X, Y, 256, 256, 500, '34,6,5', '130,36,28', .22, 1, 6);
    for (let i = 0; i < 16; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 26 + R() * 24, '214,186,140', .32);
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(222,196,152,${.2 + R() * .35})`; g.lineWidth = 1.5 + R() * 4; g.beginPath(); let x = X + 10 + R() * 236, y = Y + 10 + R() * 236; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x = Math.min(X + 250, Math.max(X + 5, x + (R() - .5) * 50)); y = Math.min(Y + 250, Math.max(Y + 5, y + (R() - .5) * 50)); g.lineTo(x, y); } g.stroke(); }
    mottle(X, Y, 256, 256, 200, '80,10,8', '240,220,190', .2, .6, 2); }
  // rock: dark cliff stone, faint strata, grit and cracks
  { const [X, Y] = REG.rock; fill(X, Y, 256, 256, '#44403b'); mottle(X, Y, 256, 256, 1500, '22,20,18', '110,104,94', .2, .6, 3);
    for (let k = 0; k < 7; k++) { const y = Y + 10 + k * 35 + R() * 10; for (let x = X; x < X + 256; x += 8) fill(x, y + Math.sin(x * .05 + k) * 3, 8, 3 + R() * 3, `rgba(${R() < .5 ? '24,22,20' : '96,90,80'},.10)`); }
    for (let i = 0; i < 5; i++) crack(X, Y, 256, 256, X + 10 + R() * 236, Y + R() * 120, 6, 'rgba(14,12,10,.55)', 1.6); }
  // stone: headstone granite, speckled, lichen
  { const [X, Y] = REG.stone; fill(X, Y, 256, 256, '#6c6964'); mottle(X, Y, 256, 256, 1800, '34,34,34', '176,172,166', .3, .5, 1.8); for (let i = 0; i < 6; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 18, '70,86,50', .14); for (let i = 0; i < 3; i++) crack(X, Y, 256, 256, X + R() * 240, Y + 10, 5, 'rgba(24,24,24,.5)', 1.2); }
  // fire: firebrick, dull ochre-brown, blackened with soot in patches
  { const [X, Y] = REG.fire; bricks(X, Y, 8, 64, '#1e1610', [104, 70, 42], 30); mottle(X, Y, 256, 256, 900, '20,14,10', '150,110,70', .16, .6, 2.6); for (let i = 0; i < 7; i++) stain(X, Y, 256, 256, X + R() * 256, Y + R() * 256, 34, '12,8,6', .12); }
  // hazard: yellow and black stripes, worn to the metal
  { const [X, Y] = REG.hazard; fill(X, Y, 248, 248, '#b88f26'); g.fillStyle = '#18130f'; for (let k = -4; k < 8; k++) { g.beginPath(); g.moveTo(X + k * 62, Y); g.lineTo(X + k * 62 + 31, Y); g.lineTo(X + k * 62 + 31 + 248, Y + 248); g.lineTo(X + k * 62 + 248, Y + 248); g.closePath(); g.fill(); }
    mottle(X, Y, 240, 248, 700, '60,52,44', '30,26,22', .4, .6, 3); }
  g.fillStyle = '#fff'; g.fillRect(...REG.white);
}

// ---------------------------------------------------------------- geometry
// A mesher: positions, atlas uvs and tints (light is baked in later), built in a local frame (this.m). With col=true it is a
// collider mesher: positions only, one cell per face (smooth, few triangles).
class Mesher {
  constructor(col = false) { this.col = col; this.p = []; this.u = []; this.c = []; this.n = []; this.i = []; this.m = new M4(); this.nm = new THREE.Matrix3(); this._a = new V3(); this._b = new V3(); this.glow = []; this.cell = 1.25; }
  at(m) { this.m.copy(m); this.nm.getNormalMatrix(m); return this; }
  shine(fn) { const a = this.p.length / 3; fn(this); this.glow.push([a, this.p.length / 3]); } // lamps and glowing things: bake() leaves their colour alone
  vert(x, y, z, nx, ny, nz, u, v, t) {
    const a = this._a.set(x, y, z).applyMatrix4(this.m); this.p.push(a.x, a.y, a.z);
    if (!this.col) { const b = this._b.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); this.n.push(b.x, b.y, b.z); this.u.push(u, v); this.c.push(t[0], t[1], t[2]); }
    return this.p.length / 3 - 1;
  }
  uv(reg, s, t) { const R = REG[reg] || REG.white; return [(R[0] + 1.5 + s * (R[2] - 3)) / AT, 1 - (R[1] + 1.5 + (1 - t) * (R[3] - 3)) / AT]; }
  // o + s*U + t*V (s, t in 0..1), front = U x V. per: metres one repeat of the region covers ([along U, along V]). Cells split
  // where the region repeats and every `cell` metres (so the baked light has vertices to live on).
  quad(o, U, V, reg = 'white', per = 1, tint = W1) {
    const lu = Math.hypot(...U), lv = Math.hypot(...V); if (lu < 1e-6 || lv < 1e-6) return;
    const n = new V3().crossVectors(new V3(...U), new V3(...V)).normalize(), [pu, pv] = Array.isArray(per) ? per : [per, per];
    if (this.col) { const k = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => this.vert(o[0] + s * U[0] + t * V[0], o[1] + s * U[1] + t * V[1], o[2] + s * U[2] + t * V[2])); this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]); return; }
    const su = lu / pu, sv = lv / pv, cuts = (rep, L) => { const s = new Set([0, 1]); for (let k = 1; k < rep - 1e-6; k++) s.add(k / rep); const nc = Math.ceil(L / this.cell - 1e-6); for (let k = 1; k < nc; k++) s.add(k / nc); return [...s].sort((a, b) => a - b); };
    const A = cuts(su, lu), B = cuts(sv, lv);
    for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < A.length - 1; i++) {
      const s0 = A[i], s1 = A[i + 1], t0 = B[j], t1 = B[j + 1], fs = Math.floor((s0 + s1) / 2 * su), ft = Math.floor((t0 + t1) / 2 * sv), k = [];
      for (const [s, t] of [[s0, t0], [s1, t0], [s1, t1], [s0, t1]]) { const [u, v] = this.uv(reg, Math.min(1, s * su - fs), Math.min(1, t * sv - ft)); k.push(this.vert(o[0] + s * U[0] + t * V[0], o[1] + s * U[1] + t * V[1], o[2] + s * U[2] + t * V[2], n.x, n.y, n.z, u, v, tint)); }
      this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
    }
  }
  // the same quad turned so that it faces `want` (a direction in the local frame)
  quadN(o, U, V, want, reg, per, tint) { const n = new V3().crossVectors(new V3(...U), new V3(...V)); if (n.dot(new V3(...want)) < 0) return this.quad([o[0] + U[0], o[1] + U[1], o[2] + U[2]], U.map(q => -q), V, reg, per, tint); return this.quad(o, U, V, reg, per, tint); }
  // box centred at (x, y, z), sizes w, h, d, faces outward. skip: faces to leave out ('+y-z'). top: another region for the top.
  box(x, y, z, w, h, d, reg = 'steel', per = 1, tint = W1, { skip = '', top } = {}) {
    const hw = w / 2, hh = h / 2, hd = d / 2, F = [
      ['+x', [x + hw, y - hh, z + hd], [0, 0, -d], [0, h, 0]], ['-x', [x - hw, y - hh, z - hd], [0, 0, d], [0, h, 0]],
      ['+y', [x - hw, y + hh, z + hd], [w, 0, 0], [0, 0, -d]], ['-y', [x - hw, y - hh, z - hd], [w, 0, 0], [0, 0, d]],
      ['+z', [x - hw, y - hh, z + hd], [w, 0, 0], [0, h, 0]], ['-z', [x + hw, y - hh, z - hd], [-w, 0, 0], [0, h, 0]]];
    for (const [k, o, U, V] of F) { if (skip.includes(k)) continue; this.quad(o, U, V, k === '+y' && top ? top : reg, per, tint); }
  }
  // a tube from a to b (local), radius r0 to r1, smooth normals. caps: true, 'a' or 'b'. The region wraps round a whole number
  // of times (sides divisible by it) and repeats every `per` metres along the tube.
  tube(a, b, r0, r1, sides = 10, reg = 'steel', per = 1, tint = W1, caps = false) {
    const A = new V3(...a), B = new V3(...b), ax = B.clone().sub(A), L = ax.length(); if (L < 1e-6) return; ax.divideScalar(L);
    const e1 = Math.abs(ax.y) < .9 ? new V3(0, 1, 0).cross(ax).normalize() : new V3(1, 0, 0).cross(ax).normalize(), e2 = ax.clone().cross(e1);
    const ring = (t, r, th, out) => out.copy(A).addScaledVector(ax, t * L).addScaledVector(e1, Math.cos(th) * r).addScaledVector(e2, Math.sin(th) * r), P = new V3(), N = new V3();
    const dr = (r0 - r1) / L, nl = Math.hypot(1, dr);
    if (this.col) {
      const base = this.p.length / 3; for (const [t, r] of [[0, r0], [1, r1]]) for (let k = 0; k < sides; k++) { ring(t, r, k / sides * TAU, P); this.vert(P.x, P.y, P.z); }
      for (let k = 0; k < sides; k++) { const q = base + k, w = base + (k + 1) % sides; this.i.push(q, w, w + sides, q, w + sides, q + sides); }
      if (caps) for (const [t, r, s] of [[0, r0, -1], [1, r1, 1]]) { if (caps === 'a' && t || caps === 'b' && !t) continue; const c = this.p.length / 3; ring(t, 0, 0, P); this.vert(P.x, P.y, P.z); const k0 = base + (t ? sides : 0); for (let k = 0; k < sides; k++) { const q = k0 + k, w = k0 + (k + 1) % sides; if (s > 0) this.i.push(c, q, w); else this.i.push(c, w, q); } }
      return;
    }
    let around = Math.max(1, Math.round(TAU * Math.max(r0, r1) / per)); while (sides % around) around--; const per1 = sides / around;
    const cuts = new Set([0, 1]), rep = L / per; for (let k = 1; k < rep - 1e-6; k++) cuts.add(k / rep); const nc = Math.ceil(L / this.cell - 1e-6); for (let k = 1; k < nc; k++) cuts.add(k / nc); const T = [...cuts].sort((x, y) => x - y);
    for (let j = 0; j < T.length - 1; j++) { const t0 = T[j], t1 = T[j + 1], f = Math.floor((t0 + t1) / 2 * rep);
      for (let k = 0; k < sides; k++) { const s0 = (k % per1) / per1, s1 = s0 + 1 / per1, q = [];
        for (const [kk, t, s] of [[k, t0, s0], [k + 1, t0, s1], [k + 1, t1, s1], [k, t1, s0]]) { const th = kk / sides * TAU, r = r0 + (r1 - r0) * t; ring(t, r, th, P); N.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)).addScaledVector(ax, dr).divideScalar(nl);
          const [u, v] = this.uv(reg, s, Math.min(1, t * rep - f)); q.push(this.vert(P.x, P.y, P.z, N.x, N.y, N.z, u, v, tint)); }
        this.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); } }
    if (caps) for (const [t, r, s] of [[0, r0, -1], [1, r1, 1]]) { if (caps === 'a' && t || caps === 'b' && !t) continue; const [cu, cv] = this.uv(reg, .5, .5); ring(t, 0, 0, P); const c = this.vert(P.x, P.y, P.z, ax.x * s, ax.y * s, ax.z * s, cu, cv, tint), first = this.p.length / 3;
      for (let k = 0; k < sides; k++) { const th = k / sides * TAU; ring(t, r, th, P); const [u, v] = this.uv(reg, .5 + .5 * Math.cos(th), .5 + .5 * Math.sin(th)); this.vert(P.x, P.y, P.z, ax.x * s, ax.y * s, ax.z * s, u, v, tint); }
      for (let k = 0; k < sides; k++) { const q = first + k, w = first + (k + 1) % sides; if (s > 0) this.i.push(c, q, w); else this.i.push(c, w, q); } }
  }
  // a lathe: profile [[r, y], ...] bottom to top, turned round (x, z); smooth normals; the region spans it once
  lathe(x, y, z, prof, sides, reg = 'steel', tint = W1, sx = 1, sz = 1, closeTop = false) {
    const base = this.p.length / 3, rows = prof.length;
    for (let j = 0; j < rows; j++) { const [r, py] = prof[j], a = prof[Math.max(0, j - 1)], b = prof[Math.min(rows - 1, j + 1)], dr = b[0] - a[0], dy = b[1] - a[1];
      for (let k = 0; k <= sides; k++) { const t = k / sides * TAU, s = Math.sin(t), c = Math.cos(t); if (this.col && k === sides) continue; const [u, v] = this.col ? [0, 0] : this.uv(reg, k / sides, j / (rows - 1)); this.vert(x + s * r * sx, y + py, z + c * r * sz, s * dy, -dr, c * dy, u, v, tint); } }
    const w = this.col ? sides : sides + 1;
    for (let j = 0; j < rows - 1; j++) for (let k = 0; k < sides; k++) { const a = base + j * w + k, b = this.col ? base + j * w + (k + 1) % sides : a + 1, c = a + w, d = b + w; this.i.push(a, b, d, a, d, c); }
    if (closeTop) { const [r, py] = prof[rows - 1], [cu, cv] = this.col ? [0, 0] : this.uv(reg, .5, .5), c = this.vert(x, y + py, z, 0, 1, 0, cu, cv, tint), top = base + (rows - 1) * w; for (let k = 0; k < sides; k++) this.i.push(c, top + k, this.col ? top + (k + 1) % sides : top + k + 1); }
  }
  // walls round a polygon [[x, z], ...] from y0 to y1 (top polygon pts1 may differ: a leaning cliff), facing out of it or into it
  polyWall(pts, y0, y1, outward = true, reg = 'brick', per = 1, tint = W1, pts1 = pts) {
    let A = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
    const rev = (A > 0) === outward, n = pts.length;
    for (let k = 0; k < n; k++) { let i0 = k, i1 = (k + 1) % n; if (rev) [i0, i1] = [i1, i0]; const p = pts[i0], q = pts[i1], p1 = pts1[i0], q1 = pts1[i1];
      if (p1 === p && q1 === q) this.quad([p[0], y0, p[1]], [q[0] - p[0], 0, q[1] - p[1]], [0, y1 - y0, 0], reg, per, tint);
      else this.skew([p[0], y0, p[1]], [q[0], y0, q[1]], [q1[0], y1, q1[1]], [p1[0], y1, p1[1]], reg, per, tint); }
  }
  // a four-cornered face a b c d (counter-clockwise seen from the front), split into cells like quad()
  skew(a, b, c, d, reg = 'rock', per = 1, tint = W1) {
    const L = (x, y) => [x[0] + (y[0] - x[0]), x[1] + (y[1] - x[1]), x[2] + (y[2] - x[2])], lu = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), lv = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const nu = this.col ? 1 : Math.max(1, Math.ceil(lu / this.cell)), nv = this.col ? 1 : Math.max(1, Math.ceil(lv / this.cell)), pt = (s, t) => { const r = []; for (let i = 0; i < 3; i++) r.push((a[i] * (1 - s) + b[i] * s) * (1 - t) + (d[i] * (1 - s) + c[i] * s) * t); return r; };
    const n = new V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new V3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize(); void L;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = [];
      for (const [s, t] of [[i / nu, j / nv], [(i + 1) / nu, j / nv], [(i + 1) / nu, (j + 1) / nv], [i / nu, (j + 1) / nv]]) { const P = pt(s, t), su = s * lu / per, sv = t * lv / per, fs = Math.floor((i + .5) / nu * lu / per), ft = Math.floor((j + .5) / nv * lv / per), [u, v] = this.col ? [0, 0] : this.uv(reg, Math.min(1, su - fs), Math.min(1, sv - ft)); k.push(this.vert(P[0], P[1], P[2], n.x, n.y, n.z, u, v, tint)); }
      this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]); }
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (!this.col) { g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); }
    g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
  // the visual mesh cut into 2 x 2 pieces round (cx, cz) by triangle centre, so the headset can skip the pieces behind you
  *chunks(cx, cz) { // yields null now and then while it works, and each piece as it is made
    const out = [[], [], [], []], P = this.p; for (let t = 0; t < this.i.length; t += 3) { let x = 0, z = 0; for (let k = 0; k < 3; k++) { x += P[this.i[t + k] * 3]; z += P[this.i[t + k] * 3 + 2]; } out[(x / 3 > cx ? 1 : 0) + (z / 3 > cz ? 2 : 0)].push(t); if (t % 1500 === 1497) yield null; }
    for (const list of out) { if (!list.length) continue; const map = new Map(), p = [], u = [], c = [], idx = []; let n = 0;
      for (const t of list) for (let k = 0; k < 3; k++) { if (++n % 800 === 0) yield null; const v = this.i[t + k]; let w = map.get(v); if (w === undefined) { w = p.length / 3; map.set(v, w); p.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); u.push(this.u[v * 2], this.u[v * 2 + 1]); c.push(this.c[v * 3], this.c[v * 3 + 1], this.c[v * 3 + 2]); } idx.push(w); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); yield null; g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); yield null;
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); yield null; g.setIndex(idx); yield null; g.computeBoundingSphere(); yield g; }
  }
}

// Bakes light into vertex colours: colour = tint x (ambient + sky x up + lamps x shadow) x ao x grime.
// lamps: [{p, c, i, r}] world; blockers: boxes [x0, y0, z0, x1, y1, z1] world that cast shadows and cover what's under them.
function segHitsBox(ax, ay, az, bx, by, bz, B) { // does the segment a -> b pass through box B (slab test)
  let t0 = 0, t1 = 1; const d = [bx - ax, by - ay, bz - az], o = [ax, ay, az];
  for (let k = 0; k < 3; k++) { const lo = B[k], hi = B[k + 3]; if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) return false; continue; } let u = (lo - o[k]) / d[k], w = (hi - o[k]) / d[k]; if (u > w) { const s = u; u = w; w = s; } if (u > t0) t0 = u; if (w < t1) t1 = w; if (t0 > t1) return false; }
  return true;
}
function* bake(ms, { lamps, blockers, amb, sky, ao, tint, corner }) { // a generator: yields now and then, so it can run a little each frame
  const p = new V3(), n = new V3(), d = new V3(), N = ms.p.length / 3, skip = new Uint8Array(N); for (const [a, b] of ms.glow) skip.fill(1, a, b);
  // each lamp only reaches so far (where it would add less than 0.02) and only tests the boxes in that reach
  const reach = lamps.map(L => L.r * Math.sqrt(Math.max(0, L.i / .02 - 1)) + .5), near = lamps.map((L, k) => { const r = reach[k]; return blockers.filter(B => !(B[3] < L.p.x - r || B[0] > L.p.x + r || B[4] < L.p.y - r || B[1] > L.p.y + r || B[5] < L.p.z - r || B[2] > L.p.z + r)); });
  // the boxes over each 2 m column of the map, for "something solid overhead"
  let gx0 = 1e9, gz0 = 1e9; for (const B of blockers) { gx0 = Math.min(gx0, B[0]); gz0 = Math.min(gz0, B[2]); } const GS = 2, cols = new Map(), colKey = (x, z) => Math.floor((x - gx0) / GS) * 4096 + Math.floor((z - gz0) / GS);
  for (const B of blockers) for (let x = Math.floor((B[0] - gx0) / GS); x <= Math.floor((B[3] - gx0) / GS); x++) for (let z = Math.floor((B[2] - gz0) / GS); z <= Math.floor((B[5] - gz0) / GS); z++) { const k = x * 4096 + z; if (!cols.has(k)) cols.set(k, []); cols.get(k).push(B); }
  // quads repeat their corners: light each place and facing once (a table sized up front: a growing Map stalls for ~15 ms)
  const cap = 1 << Math.ceil(Math.log2(N * 2 + 2)), KEYS = new Float64Array(cap).fill(-1), VAL = new Float32Array(cap * 3); let lit = 0;
  const kx = Math.floor(corner.x * 100), ky = Math.floor(corner.y * 100), kz = Math.floor(corner.z * 100); // everything of a map lies within 80 m of this corner (13 bits of centimetres)
  for (let v = 0; v < N; v++) {
    if ((v & 31) === 31) yield v;
    if (skip[v]) continue; p.fromArray(ms.p, v * 3); n.fromArray(ms.n, v * 3);
    // one number per place and facing: centimetres from the map's corner (13 bits each) and the facing in 16 steps a side (4 bits each)
    const key = ((Math.round(p.x * 100 - kx) * 8192 + Math.round(p.y * 100 - ky)) * 8192 + Math.round(p.z * 100 - kz)) * 4096 + (Math.round(n.x * 7.5 + 7.5) * 16 + Math.round(n.y * 7.5 + 7.5)) * 16 + Math.round(n.z * 7.5 + 7.5);
    let slot = key % cap; while (KEYS[slot] !== -1 && KEYS[slot] !== key) slot = (slot + 1) & (cap - 1);
    if (KEYS[slot] === key) { ms.c[v * 3] *= VAL[slot * 3]; ms.c[v * 3 + 1] *= VAL[slot * 3 + 1]; ms.c[v * 3 + 2] *= VAL[slot * 3 + 2]; continue; }
    const up = .5 + .5 * n.y; let r = amb[0] + sky[0] * up, g = amb[1] + sky[1] * up, b = amb[2] + sky[2] * up;
    const ox = p.x + n.x * .05, oy = p.y + n.y * .05, oz = p.z + n.z * .05;
    for (let k = 0; k < lamps.length; k++) { const L = lamps[k]; d.subVectors(L.p, p); const l = d.length(); if (l > reach[k]) continue; const c = n.dot(d) / l; if (c <= 0) continue;
      let f = L.i * Math.pow(c, .85) / (1 + (l / L.r) * (l / L.r)); if (f < .004) continue;
      const bl = near[k], x0 = Math.min(ox, L.p.x), x1 = Math.max(ox, L.p.x), y0 = Math.min(oy, L.p.y), y1 = Math.max(oy, L.p.y), z0 = Math.min(oz, L.p.z), z1 = Math.max(oz, L.p.z);
      for (let q = 0; q < bl.length; q++) { const B = bl[q]; if (B[3] < x0 || B[0] > x1 || B[4] < y0 || B[1] > y1 || B[5] < z0 || B[2] > z1) continue; if (segHitsBox(ox, oy, oz, L.p.x, L.p.y, L.p.z, B)) { f *= .1; break; } }
      r += L.c[0] * f; g += L.c[1] * f; b += L.c[2] * f; }
    let o = ao ? ao(p, n) : 1; const over = n.y > -.5 && cols.get(colKey(ox, oz)); // something solid overhead
    if (over) for (let q = 0; q < over.length; q++) { const B = over[q]; if (ox > B[0] && ox < B[3] && oz > B[2] && oz < B[5] && B[1] > oy && B[1] - oy < 7) { o *= .55 + .45 * sstep(0, 7, B[1] - oy); break; } }
    o *= .86 + .28 * hash3(Math.round(p.x * 1.3), Math.round(p.y * 1.3), Math.round(p.z * 1.3)); // grime: no two cells quite alike
    const t = tint ? tint(p, n) : W1, lr = r * o * t[0], lg = g * o * t[1], lb = b * o * t[2]; KEYS[slot] = key; VAL[slot * 3] = lr; VAL[slot * 3 + 1] = lg; VAL[slot * 3 + 2] = lb; lit++;
    ms.c[v * 3] *= lr; ms.c[v * 3 + 1] *= lg; ms.c[v * 3 + 2] *= lb;
  }
  return lit;
}

// ---------------------------------------------------------------- materials and shaders
const FOGV = '#include <common>\n#include <fog_pars_vertex>\n', FOGF = '#include <common>\n#include <fog_pars_fragment>\n';
function glowMesh(list, time) { // soft additive glow cards facing you, one draw for a whole map: [x, y, z, size, r, g, b, flicker]
  const P = [], C = [], K = [], I = []; list.forEach((q, n) => { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(q[0], q[1], q[2]); K.push(x, y, q[3], q[7] || 0); C.push(q[4], q[5], q[6]); } I.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: time },
    vertexShader: 'attribute vec4 aK; attribute vec3 aC; uniform vec2 uT; varying vec2 vU; varying vec3 vC; void main(){ vU = aK.xy; vec4 c = modelViewMatrix * vec4(position,1.); float d = -c.z, f = 1.; if(aK.w > 0.){ float t = uT.x*aK.w + position.x*1.7; f = .82+.18*sin(t*3.1+sin(t*7.3)*1.7); f *= mix(1.,.3,step(.97,fract(sin(floor(t*8.)*12.9898+position.z)*43758.5))); } vC = aC*f*smoothstep(.2,max(1.,aK.z*.9),d)*exp(-d*.03); c.xy += aK.xy*aK.z; gl_Position = projectionMatrix*c; }',
    fragmentShader: 'varying vec2 vU; varying vec3 vC; void main(){ float r = length(vU); float a = pow(max(0.,1.-r),2.6)*.42+pow(max(0.,1.-r*3.),2.)*.25; gl_FragColor = vec4(vC*a,1.); }' }));
  m.frustumCulled = false; m.renderOrder = 5; return m;
}
// the liquids: sewer water (kind 0) and molten iron (kind 1), moving, fogged; aC tints each vertex
function liquidMat(time, kind) {
  return new THREE.ShaderMaterial({ fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: time },
    vertexShader: FOGV + 'attribute vec3 aC; varying vec3 vW, vC; void main(){ vC = aC; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: FOGF + `uniform vec2 uT; varying vec3 vW, vC;
void main(){ vec2 p = vW.xz; float t = uT.x; vec3 c;
${kind ? ` float n = sin(p.x*2.3+sin(p.y*1.1+t*.7)*2.1)*sin(p.y*2.7-t*1.3+sin(p.x*1.7)*1.4), m = sin(p.x*6.1-t*2.+p.y*1.3)*sin(p.y*5.3+t*1.7);
 float hot = smoothstep(-.15,.75,n*.75+m*.3); c = mix(vec3(.16,.035,.01), vec3(2.6,.95,.22), hot) + vec3(1.6,1.1,.5)*pow(max(0.,n*.6+m*.5),6.);`
    : ` float n = sin(p.x*1.3+t*.55+sin(p.y*.9+t*.35)*1.5)*sin(p.y*1.7-t*.45), m = sin(p.x*5.1+p.y*3.7-t*1.6)*sin(p.y*4.3-p.x*2.2+t*1.1);
 c = mix(vec3(.018,.028,.016), vec3(.07,.09,.045), .5+.5*n) + vec3(.16,.2,.12)*pow(max(0.,m),8.)*.8;`}
 gl_FragColor = vec4(c*vC,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 #include <fog_fragment>
}` });
}
// the Boneyard's sky: dead grey-blue with torn cloud and a low moon, drawn at infinity behind the fog
function skyMesh(time) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uT: time },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position*50.,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec2 uT;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(vec3(.105,.125,.16),vec3(.03,.04,.06),smoothstep(0.,.8,y));
 vec2 q=d.xz/(y+.25); float cl=n(q*1.2+uT.x*.01)*.6+n(q*2.7)*.4; c=mix(c,vec3(.16,.18,.22),smoothstep(.5,.85,cl)*.7*(1.-y*.5));
 vec3 M=normalize(vec3(.35,.5,-.45)); float md=dot(d,M); c+=smoothstep(.9975,.998,md)*vec3(.7,.74,.72)+vec3(.12,.16,.2)*pow(max(md,0.),40.);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}` }));
  m.frustumCulled = false; m.renderOrder = -5; return m;
}

// ---------------------------------------------------------------- the kit each map is built with (local coordinates, y = floor)
function kit(id) {
  const o = new V3(...ORIGIN[id]), vis = new Mesher(), liq = new Mesher(), COL = {}, lamps = [], blockers = [], glows = [], spawns = [], monsterSpawns = [];
  const col = t => (COL[t] ||= new Mesher(true)), home = new M4().makeTranslation(o.x, o.y, o.z);
  const K = { id, o, vis, liq, COL, lamps, blockers, glows, spawns, monsterSpawns, rot: false };
  K.frame = (x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0) => { const m = new M4().compose(new V3(x, y, z).add(o), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')), new V3(1, 1, 1)); vis.at(m); liq.at(m); for (const k in COL) COL[k].at(m); K.m = m; K.rot = !!(yaw || pitch || roll); return K; };
  K.home = () => { vis.at(home); liq.at(home); for (const k in COL) COL[k].at(home); K.m = home; K.rot = false; return K; };
  const both = (surf, fn) => { fn(vis); if (surf) fn(col(surf).at(K.m)); };
  const box3 = (x0, y0, z0, x1, y1, z1) => blockers.push([x0 + o.x, y0 + o.y, z0 + o.z, x1 + o.x, y1 + o.y, z1 + o.z]);
  // a solid box by its min and max corners. opt: per, tint, skip, top, shadow (casts shadows; default: solid and not turned)
  K.blk = (x0, y0, z0, x1, y1, z1, reg, surf, opt = {}) => { const { per = 1, tint = W1, skip = '', top, shadow = !!surf && !K.rot, vis: v = true } = opt;
    if (v) vis.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, reg, per, tint, { skip, top });
    if (surf) col(surf).at(K.m).box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, reg, per, tint, { skip: opt.colSkip || '' });
    if (shadow) box3(x0, y0, z0, x1, y1, z1); return K; };
  K.box = (x, y, z, w, h, d, reg, surf, opt) => K.blk(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2, reg, surf, opt);
  // a tube; collider with fewer sides (cs) and the same radius
  K.tube = (a, b, r, reg, surf, opt = {}) => { const { r1 = r, sides = 10, cs = 8, per = 1, tint = W1, caps = false, vis: v = true } = opt; if (v) vis.tube(a, b, r, r1, sides, reg, per, tint, caps); if (surf) col(surf).at(K.m).tube(a, b, r, r1, cs, reg, per, tint, caps); return K; };
  K.post = (x, z, y0, y1, r, reg, surf, opt = {}) => K.tube([x, y0, z], [x, y1, z], r, reg, surf, { caps: 'b', ...opt });
  K.quadN = (o0, U, V, n, reg, surf, per = 1, tint = W1) => { vis.quadN(o0, U, V, n, reg, per, tint); if (surf) col(surf).at(K.m).quadN(o0, U, V, n); return K; };
  K.lathe = (x, y, z, prof, sides, reg, surf, opt = {}) => { const { tint = W1, cs = Math.max(8, sides >> 1), sx = 1, sz = 1, top = false } = opt; vis.lathe(x, y, z, prof, sides, reg, tint, sx, sz, top); if (surf) col(surf).at(K.m).lathe(x, y, z, prof, cs, reg, tint, sx, sz, top); return K; };
  K.polyWall = (pts, y0, y1, outward, reg, surf, per = 1, tint = W1, pts1) => { vis.polyWall(pts, y0, y1, outward, reg, per, tint, pts1); if (surf) col(surf).at(K.m).polyWall(pts, y0, y1, outward, reg, per, tint, pts1); return K; };
  K.both = both;
  K.knot = (x, y, z, r, reg, tint = W1) => { const P = []; for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI; P.push([Math.max(.001, Math.sin(a) * r), r - Math.cos(a) * r]); } vis.lathe(x, y - r, z, P, 10, reg, tint); return K; }; // a ball where two tubes meet
  // a lamp: baked light, a glow card, and (bulb) a small bright bulb that is its own light. Local position.
  K.lamp = (x, y, z, c, i, r, { glow = .5, bulb = .06, flick = 0, glowC } = {}) => {
    const w = new V3(x, y, z).applyMatrix4(K.m); lamps.push({ p: w, c, i, r });
    if (glow) glows.push([w.x, w.y, w.z, glow, ...(glowC || c.map(q => q * Math.min(1, i))), flick]);
    if (bulb) vis.shine(m => m.lathe(x, y - bulb * .6, z, [[.001, -bulb * .2], [bulb * .8, 0], [bulb, bulb * .7], [bulb * .6, bulb * 1.3], [.001, bulb * 1.5]], 8, 'white', c.map(q => Math.min(2.4, q * 2.2)))); return K; };
  K.glow = (x, y, z, size, c, flick = 0) => { const w = new V3(x, y, z).applyMatrix4(K.m); glows.push([w.x, w.y, w.z, size, ...c, flick]); return K; };
  K.emit = (fn) => { vis.shine(fn); return K; }; // something that glows by itself (furnace mouth, eyes): fn(mesher)
  // the floor point of a spawn (y = floor + 0.1, like world.spawn): apes face the middle of the map, monsters too
  const face = (x, z, yaw) => yaw ?? Math.atan2(x, z); // looking towards the map's middle
  K.spawn = (x, z, y = 0, yaw) => { spawns.push({ pos: new V3(x, y + .1, z).add(o), yaw: face(x, z, yaw) }); return K; };
  K.mspawn = (x, z, y = 0, yaw) => { monsterSpawns.push({ pos: new V3(x, y + .1, z).add(o), yaw: face(x, z, yaw) }); return K; };
  // the room itself: floor, four walls facing in (lower band + upper band), ceiling facing down
  K.shell = (x0, x1, z0, z1, H, { floor = 'conc', fsurf = 'concrete', fper = 2, ftint = W1, low = 'tile', lowH = 2.4, lper = 1, ltint = W1, wall = 'conc', wper = 2, wtint = W1, wsurf = 'concrete', ceil = 'steel', cper = 2, ctint = W1, csurf = 'metal', noCeilVis = false, noWalls = false, noFloor = false } = {}) => {
    K.home(); if (!noFloor) K.quadN([x0, 0, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, 1, 0], floor, fsurf, fper, ftint);
    if (!noWalls) for (const [a, U, n] of [[[x0, 0, z0], [x1 - x0, 0, 0], [0, 0, 1]], [[x0, 0, z1], [x1 - x0, 0, 0], [0, 0, -1]], [[x0, 0, z0], [0, 0, z1 - z0], [1, 0, 0]], [[x1, 0, z0], [0, 0, z1 - z0], [-1, 0, 0]]]) {
      if (lowH > 0) K.quadN(a, U, [0, lowH, 0], n, low, wsurf, lper, ltint); K.quadN([a[0], lowH, a[2]], U, [0, H - lowH, 0], n, wall, wsurf, wper, wtint); }
    if (noCeilVis) col(csurf).at(K.m).quadN([x0, H, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, -1, 0]); else K.quadN([x0, H, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, -1, 0], ceil, csurf, cper, ctint);
    K.bounds = [x0, x1, z0, z1, H]; return K; };
  // a flat walkable deck (catwalk, platform): grate top, steel edges, casts a shadow, with an optional rail on given sides
  K.deck = (x0, z0, x1, z1, y, { t = .1, rails = '', railH = 1.05, reg = 'grate' } = {}) => {
    K.blk(x0, y - t, z0, x1, y, z1, 'steel', 'metal', { top: reg, per: 1 });
    const post = (x, z) => K.box(x, y + railH / 2, z, .07, railH, .07, 'steel', 'metal', { shadow: false, tint: [.8, .78, .75] });
    const run = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 2)); for (let k = 0; k <= n; k++) post(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
      K.tube([ax, y + railH, az], [bx, y + railH, bz], .04, 'pipe', 'metal', { sides: 8, cs: 6, tint: [.7, .62, .5] }); K.tube([ax, y + railH * .5, az], [bx, y + railH * .5, bz], .03, 'steel', 'metal', { sides: 6, cs: 6 }); };
    const e = .04; if (rails.includes('n')) run(x0 + e, z0 + e, x1 - e, z0 + e); if (rails.includes('s')) run(x0 + e, z1 - e, x1 - e, z1 - e); if (rails.includes('w')) run(x0 + e, z0 + e, x0 + e, z1 - e); if (rails.includes('e')) run(x1 - e, z0 + e, x1 - e, z1 - e);
    return K; };
  return K.home();
}

// ---------------------------------------------------------------- the meat on the hooks (visual, and a slippery meat collider)
// a side hung by its hind leg: neck at the bottom, shoulder, a waist at the ribs, the big rump near the top, the shank, the hock
const CARCASS = [[.03, 0], [.13, .05], [.2, .16], [.27, .38], [.25, .68], [.24, .92], [.28, 1.15], [.35, 1.4], [.36, 1.56], [.29, 1.72], [.15, 1.84], [.08, 1.93], [.06, 2.0]];
function carcass(K, x, top, z, s = 1, yaw = 0) {
  const bot = top - 2 * s, v = hash3(x * 7, top * 3, z * 5); K.lathe(x, bot, z, CARCASS.map(([r, y]) => [r * s, y * s]), 12, 'meat', null, { tint: [.78 + v * .2, .66 + v * .12, .62], sx: 1, sz: .6 });
  K.tube([x, top - .2 * s, z], [x, top + .03, z], .045 * s, 'bone', null, { sides: 6, caps: 'b', tint: [1, .95, .85] }); // the shank bone through the hook
  K.tube([x, bot + .25 * s, z], [x, top - .12 * s, z], .27 * s, 'meat', 'meat', { vis: false, caps: true, cs: 8 }); // the collider: a slick rounded log
  K.tube([x, top - .15 * s, z], [x, top + .02, z], .018, 'steel', null, { sides: 5 }); K.box(x, top + .04, z, .1, .06, .03, 'steel', null, { tint: [.8, .8, .8] }); // the hook
  void yaw;
}
function hookChain(K, x, y0, y1, z) { K.tube([x, y0, z], [x, y1, z], .025, 'steel', 'metal', { sides: 5, cs: 6, tint: [.7, .68, .66] }); }

// ================================================================= THE KILL FLOOR
// A slaughterhouse hall 44 x 36 m, 10 m to the roof. North: three tiled cold rooms with doors on three sides (loops, hiding), open
// bays of hanging sides between them, narrow alleys behind the end ones. The hall: three hook rails at 5 m carrying two dozen
// carcasses to swing through, eight columns, trusses and purlins at 8-8.7 m. Catwalks at 4.2 m down both long walls and across
// the south, into a foreman's office on stilts (doors both ends). South floor: stun pens (a zig-zag chute) and the scald tank.
function killFloor(K) {
  const H = 10, X = 22, Z = 18;
  K.shell(-X, X, -Z, Z, H, { floor: 'conc', fper: 2.2, low: 'tile', lowH: 2.6, lper: .9, ltint: [1, .97, .92], wall: 'conc', wper: 3, wtint: [1.15, 1.08, 1.02], ceil: 'steel', cper: 2.5, ctint: [.5, .48, .46] });
  // skirting rail and a hazard band on the walls
  for (const [x0, z0, x1, z1] of [[-X, -Z, X, -Z + .06], [-X, Z - .06, X, Z], [-X, -Z, -X + .06, Z], [X - .06, -Z, X, Z]]) K.blk(x0, 2.55, z0, x1, 2.7, z1, 'steel', null, { tint: [.8, .78, .75] });
  // ---- cold rooms
  const CR = [[-19.5, -12.5], [-3.5, 3.5], [12.5, 19.5]], cz0 = -Z, cz1 = -11, ch = 3.4, t = .25, dw = .8, dh = 2.3;
  const iceT = [.86, .93, 1.05];
  for (const [x0, x1] of CR) {
    const xc = (x0 + x1) / 2, zc = (cz0 + cz1) / 2;
    // front wall with a door in the middle
    K.blk(x0, 0, cz1 - t, xc - dw, ch, cz1, 'tile', 'concrete', { per: .9, tint: iceT }); K.blk(xc + dw, 0, cz1 - t, x1, ch, cz1, 'tile', 'concrete', { per: .9, tint: iceT }); K.blk(xc - dw, dh, cz1 - t, xc + dw, ch, cz1, 'tile', 'concrete', { per: .9, tint: iceT });
    // side walls, each with a door (zc), so every cold room has three ways out
    for (const x of [x0, x1]) { K.blk(x - (x === x0 ? 0 : t), 0, cz0, x + (x === x0 ? t : 0), ch, zc - .7, 'tile', 'concrete', { per: .9, tint: iceT }); K.blk(x - (x === x0 ? 0 : t), 0, zc + .7, x + (x === x0 ? t : 0), ch, cz1 - t, 'tile', 'concrete', { per: .9, tint: iceT }); K.blk(x - (x === x0 ? 0 : t), dh, zc - .7, x + (x === x0 ? t : 0), ch, zc + .7, 'tile', 'concrete', { per: .9, tint: iceT }); }
    K.blk(x0 - .12, ch, cz0, x1 + .12, ch + .25, cz1 + .12, 'steel', 'metal', { top: 'conc', per: 1.5, tint: [.75, .74, .72] }); // the roof, walkable
    K.blk(x0 - .12, ch + .25, cz1 - .05, x1 + .12, ch + .42, cz1 + .12, 'hazard', 'metal', { per: .6 }); // a lip at its front edge
    K.tube([x0 + .6, ch - .3, zc], [x1 - .6, ch - .3, zc], .05, 'steel', 'metal', { sides: 8, cs: 6 }); // a short rail inside
    for (const x of [x0 + 1.6, x1 - 1.6]) carcass(K, x, ch - .35, zc, .8);
    K.box(xc, .45, zc - 1.6, 2.2, .9, .9, 'steel', 'metal', { tint: [.85, .85, .88] }); // a steel table
    K.lamp(xc, ch - .12, zc + 1.1, [.62, .8, 1], .85, 3.2, { glow: .35, bulb: .05 });
    K.box(xc, dh + .5, cz1 + .06, .24, .14, .1, 'steel', null); K.lamp(xc, dh + .5, cz1 + .2, [1, .16, .08], .55, 2.2, { glow: .45, bulb: .045, flick: 1.3 }); // red bulb over the door
  }
  // bays between the cold rooms: rails at 3.3 m with sides of meat, the back wall running with blood
  for (const [x0, x1] of [[-12.5, -3.5], [3.5, 12.5]]) { K.tube([x0, 3.3, -14.5], [x1, 3.3, -14.5], .06, 'steel', 'metal', { sides: 8, cs: 6 }); for (let k = 0; k < 3; k++) carcass(K, x0 + 1.8 + k * 2.7, 3.25, -14.5, .95); }
  // ---- columns (with hazard feet)
  const COLS = []; for (const x of [-15, -7.5, 7.5, 15]) for (const z of [-9.5, 6.5]) COLS.push([x, z]);
  for (const [x, z] of COLS) { K.box(x, H / 2, z, .6, H, .6, 'conc', 'concrete', { per: 2, tint: [1.1, 1.05, 1] }); K.box(x, .5, z, .66, 1, .66, 'hazard', null, { per: .5 }); }
  // ---- roof trusses (north-south) and purlins (east-west) on them
  for (let x = -18; x <= 18; x += 6) K.blk(x - .18, 7.95, -Z, x + .18, 8.42, Z, 'steel', 'metal', { per: 1.2, tint: [.62, .6, .58], shadow: false });
  for (const z of [-12, 0, 12]) K.blk(-X, 8.42, z - .15, X, 8.75, z + .15, 'steel', 'metal', { per: 1.2, tint: [.55, .53, .5], shadow: false });
  // ---- hook rails across the hall at 5 m, hung from the trusses, carrying carcasses
  const RAILS = [-7, -2, 3], RX = 18;
  for (const z of RAILS) { K.tube([-RX, 5, z], [RX, 5, z], .065, 'steel', 'metal', { sides: 8, cs: 8, tint: [.8, .78, .76] }); for (let x = -RX; x <= RX; x += 6) K.tube([x, 5.05, z], [x, 7.96, z], .03, 'steel', 'metal', { sides: 6, cs: 6 }); }
  const R = rng(5); let nc = 0;
  for (const z of RAILS) for (let x = -15.5; x <= 15.6; x += 3.1) { if (R() < .22) continue; if (COLS.some(([cx, cz]) => Math.abs(cx - x) < .8 && Math.abs(cz - z) < .8)) continue; const s = .9 + R() * .2, top = 3.6 + R() * .5; hookChain(K, x, top, 5, z); carcass(K, x, top, z, s); nc++; }
  // ---- catwalks at 4.2 m: both long walls, across the south, and bridges into the office
  const CW = 4.2; K.deck(-X, -Z, -20.3, Z, CW, { rails: 'e' }); K.deck(20.3, -Z, X, Z, CW, { rails: 'w' });
  K.deck(-20.3, 8.8, 20.3, 10.2, CW, { rails: 'n' }); 
  for (let z = -16; z <= 16; z += 4) for (const x of [-21.1, 21.1]) K.tube([x, CW - .1, z], [x + Math.sign(x) * .85, CW - 1.1, z], .05, 'steel', 'metal', { sides: 6, cs: 6 }); // brackets
  for (let x = -16; x <= 16; x += 8) K.post(x, 9.5, 0, CW - .1, .09, 'steel', 'metal'); // cross catwalk legs
  // ---- the foreman's office on stilts, floor at catwalk height, doors west (from the cross catwalk) and east (to the east catwalk)
  const ox0 = 10, ox1 = 17.2, oz0 = 12, oz1 = Z, oh = 2.5, ot = .15, of = CW;
  K.deck(13, 10.2, 14.4, oz0, CW, { rails: 'we' }); K.deck(ox1, 14.2, 20.3, 15.6, CW, { rails: 'ns' });
  K.blk(ox0, of - .2, oz0, ox1, of, oz1, 'steel', 'metal', { top: 'conc', per: 1.5, tint: [.7, .62, .55] });
  const wood = [.9, .8, .7];
  K.blk(ox0, of, oz0, 13, of + oh, oz0 + ot, 'steel', 'metal', { tint: wood }); K.blk(14.4, of, oz0, ox1, of + oh, oz0 + ot, 'steel', 'metal', { tint: wood }); K.blk(13, of + 2.1, oz0, 14.4, of + oh, oz0 + ot, 'steel', 'metal', { tint: wood });
  K.blk(ox0, of, oz0, ox0 + ot, of + 1, oz1, 'steel', 'metal', { tint: wood }); K.blk(ox0, of + 2.1, oz0, ox0 + ot, of + oh, oz1, 'steel', 'metal', { tint: wood }); K.blk(ox0, of + 1, 15.6, ox0 + ot, of + 2.1, oz1, 'steel', 'metal', { tint: wood }); // a window west
  K.blk(ox1 - ot, of, oz0, ox1, of + oh, 14.2, 'steel', 'metal', { tint: wood }); K.blk(ox1 - ot, of, 15.6, ox1, of + oh, oz1, 'steel', 'metal', { tint: wood }); K.blk(ox1 - ot, of + 2.1, 14.2, ox1, of + oh, 15.6, 'steel', 'metal', { tint: wood });
  K.blk(ox0 - .1, of + oh, oz0 - .1, ox1 + .1, of + oh + .18, oz1, 'steel', 'metal', { tint: [.6, .58, .55] });
  K.box(15.6, of + .4, 16.6, 1.6, .8, .7, 'steel', 'metal', { tint: [.6, .45, .3] }); K.lamp(13.6, of + oh - .15, 15.2, [1, .72, .42], .8, 3, { glow: .3 });
  for (const x of [ox0 + .2, 13.6, ox1 - .2]) K.post(x, oz0 + .2, 0, of - .2, .13, 'steel', 'metal');
  for (const [x, z, w, h, d] of [[11.5, 14, 1.2, 1.1, 1.1], [12.9, 16.5, 1.4, .9, 1.1], [15.4, 13.6, 1.1, 1.4, 1.1], [16.3, 16.8, 1.0, 1.0, 1.0]]) K.box(x, h / 2, z, w, h, d, 'steel', 'wood', { tint: [.62, .45, .3] }); // crates under the office
  // ---- south floor: stun pens (walls across z) and the scald tank
  for (const x of [-20.2, -16.6, -13.0, -9.4]) K.blk(x - .08, 0, 11.6, x + .08, 1.35, Z - (x < -20 ? 0 : 1.6), 'steel', 'metal', { tint: [1.1, 1.06, 1] });
  for (const x0 of [-20.2, -16.6, -13.0]) K.blk(x0 + .08, 0, 11.6, x0 + 1.8, 1.35, 11.76, 'steel', 'metal', { tint: [1.1, 1.06, 1] }); // half-gates: a zig-zag
  for (const x of [-12, 0]) { K.tube([x, 7.96, 14.5], [x, 7.25, 14.5], .012, 'steel', null, { sides: 4 }); K.lathe(x, 6.95, 14.5, [[.32, 0], [.28, .05], [.08, .3]], 12, 'steel', null, { tint: [.35, .4, .35] }); K.lamp(x, 6.93, 14.5, [.86, .96, .8], 1.2, 7, { glow: .8, bulb: .08 }); }
  K.blk(-5, 0, 12.5, 5, 1.2, 14.6, 'steel', 'metal', { top: 'slime', tint: [.75, .72, .7] }); K.blk(-4.8, 1.2, 12.7, 4.8, 1.24, 14.4, 'meat', null, { tint: [.35, .12, .1] });
  K.tube([-5.2, 1.6, 12.4], [5.2, 1.6, 12.4], .05, 'pipe', 'metal', { sides: 8, cs: 6 });
  // ---- gutting tables in the hall, drums by the cold rooms (low cover)
  for (const [x, z] of [[-4.5, -4.5], [4.5, .5]]) { K.blk(x - 1.5, .9, z - .55, x + 1.5, 1.0, z + .55, 'steel', 'metal', { tint: [1, .98, .95] }); K.blk(x - 1.35, 0, z - .42, x + 1.35, .9, z + .42, 'steel', 'metal', { tint: [.55, .52, .5] }); K.blk(x - 1.5, 1.0, z + .45, x + 1.5, 1.12, z + .55, 'steel', 'metal', { tint: [.9, .88, .85] }); }
  for (const [x, z] of [[-11.2, -10.3], [-10.5, -10.1], [11, -10.2], [-19.3, 8.6], [19.2, -8.8]]) K.post(x, z, 0, .95, .3, 'steel', 'metal', { tint: [.5, .42, .36], sides: 12 });
  // ---- lamps: cold pendants in the hall, one that flickers
  for (const x of [-12, 0, 12]) for (const z of [-4.5, 8]) { K.tube([x, 7.96, z], [x, 7.25, z], .012, 'steel', null, { sides: 4 }); K.lathe(x, 6.95, z, [[.32, 0], [.28, .05], [.08, .3]], 12, 'steel', null, { tint: [.35, .4, .35] }); K.lamp(x, 6.93, z, [.86, .96, .8], 1.35, 7.5, { glow: .9, bulb: .08, flick: x === 12 && z === 8 ? 2.2 : 0 }); }
  K.lamp(-21, 6.5, -4, [.7, .85, .75], .5, 5, { glow: .5, bulb: .05 }); K.lamp(21, 6.5, 4, [.7, .85, .75], .5, 5, { glow: .5, bulb: .05 });
  // ---- drains in the floor (the blood is baked in: see tint)
  for (const [x, z] of [[-10, -2], [0, 3], [10, -7], [0, 10.6]]) K.vis.quad([x - .35, .012, z + .35], [.7, 0, 0], [0, 0, -.7], 'grate', .7, [.8, .8, .8]);
  // ---- spawns: apes spread over the north and the hall; the monsters start in the south-east, under the office
  for (const [x, z] of [[-16, -13.5], [0, -13.5], [16, -13.5], [-8, -12.3], [8, -12.3], [-21, -3], [21, -5], [-10.5, .5], [10.5, -4.5], [-3.5, 6.8], [-14.8, 15.2], [-3, 16.4]]) K.spawn(x, z);
  for (const [x, z] of [[14.3, 14.6], [18.8, 12], [8.5, 16.6]]) K.mspawn(x, z);
  const o = K.o, BLOOD = [.48, .13, .1];
  return { H, half: [X, Z], carcasses: nc + 12, amb: [.085, .07, .064], sky: [.06, .055, .052],
    tint: (p, n) => { const lx = p.x - o.x, ly = p.y - o.y, lz = p.z - o.z; // blood: splashed low on the walls and running down, pooled on the floor round the rails
      if (Math.abs(n.y) < .3 && ly < 2.8) { const q = fbm(lx * .5 + lz * .5, ly * .16, lz * .3 - lx * .3); return q > .56 ? mix3(W1, BLOOD, Math.min(1, (q - .56) / .12) * (1 - ly / 3.4)) : W1; }
      if (n.y > .7 && ly < .1) { const q = fbm(lx * .32, 0, lz * .32) + (Math.abs(((lz + 7) % 5 + 5) % 5 - 2.5) < 1.4 && Math.abs(lx) < 17 ? .1 : 0); return q > .6 ? mix3(W1, BLOOD, Math.min(.92, (q - .6) / .12)) : mix3(W1, [.8, .74, .7], fbm(lx * .9, 3, lz * .9) * .6); }
      return W1; },
    ao: (p, n) => { let o = 1; const lx = p.x - K.o.x, lz = p.z - K.o.z, ly = p.y; const dw = Math.min(X - Math.abs(lx), Z - Math.abs(lz)); if (n.y > .7 && ly < .05) o *= .55 + .45 * sstep(0, 1.6, dw); if (Math.abs(n.y) < .3) o *= .6 + .4 * sstep(0, 1.2, ly); if (n.y < -.7 && ly > 9) o *= .7; return o; } };
}

// ================================================================= THE DRAIN
// A sewer junction 44 x 40 m. A square ring of brick tunnels (5 m wide, 5.5 m tall) runs round the outside; at its corners four
// tall overflow shafts with grate platforms at 3.6 and 7.2 m and cold light falling from ceiling grates. Four spoke tunnels lead
// from the ring to the great chamber in the middle: an octagon 16 m across and 11 m tall, with a walkway ledge at 6.2 m on its
// diagonal walls, vertical pipes to climb, two big pipes across it at 7.2 and 8.8 m, and a column in the middle over the sump.
// Black water runs in channels (0.7 m deep) down the spokes and across the chamber; the west spoke is barred by an old grate
// with one broken gap (a chokepoint). Pipes run along every tunnel at 1.2 m and 3.9-4.3 m to swing along.
function drain(K) {
  const H = 11, X = 22, Z = 20, TH = 5.5, CD = .7, CW = .9, oc = 8, od = oc * Math.tan(Math.PI / 8); // octagon: inradius oc, half side od
  const brickT = [.74, .7, .66];
  // floor with the channel cross cut out, channel bottoms and walls
  K.home(); const fl = (x0, z0, x1, z1) => K.quadN([x0, 0, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, 1, 0], 'slime', 'concrete', 2, [.9, .92, .85]);
  fl(-X, -Z, X, -15); fl(-X, 15, X, Z); fl(-X, -15, -17, 15); fl(17, -15, X, 15); for (const [a, b] of [[-17, -CW], [CW, 17]]) for (const [c, d] of [[-15, -CW], [CW, 15]]) fl(a, c, b, d);
  const chBot = (x0, z0, x1, z1) => K.quadN([x0, -CD, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, 1, 0], 'slime', 'concrete', 1.5, [.55, .6, .5]);
  chBot(-CW, -15, CW, 15); chBot(-17, -CW, -CW, CW); chBot(CW, -CW, 17, CW);
  const chWall = (a, U, n) => K.quadN(a, U, [0, CD, 0], n, 'slime', 'concrete', 1, [.6, .65, .55]);
  for (const [z0, z1] of [[-15, -CW], [CW, 15]]) { chWall([-CW, -CD, z0], [0, 0, z1 - z0], [1, 0, 0]); chWall([CW, -CD, z0], [0, 0, z1 - z0], [-1, 0, 0]); }
  for (const [x0, x1] of [[-17, -CW], [CW, 17]]) { chWall([x0, -CD, -CW], [x1 - x0, 0, 0], [0, 0, 1]); chWall([x0, -CD, CW], [x1 - x0, 0, 0], [0, 0, -1]); }
  chWall([-CW, -CD, -15], [2 * CW, 0, 0], [0, 0, 1]); chWall([-CW, -CD, 15], [2 * CW, 0, 0], [0, 0, -1]); chWall([-17, -CD, -CW], [0, 0, 2 * CW], [1, 0, 0]); chWall([17, -CD, -CW], [0, 0, 2 * CW], [-1, 0, 0]);
  const liq = (x0, z0, x1, z1) => K.liq.quad([x0, -.32, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], 'white', 2, [1, 1, 1]);
  liq(-CW, -15, CW, -CW); liq(-CW, CW, CW, 15); liq(-17, -CW, CW, CW); liq(CW, -CW, 17, CW);
  // outer walls, ceiling (the tall parts show it; tunnels have their own)
  K.shell(-X, X, -Z, Z, H, { noFloor: true, low: 'slime', lowH: 1.1, lper: 1.5, ltint: [.8, .85, .75], wall: 'brick', wper: 1.6, wtint: brickT, ceil: 'slime', cper: 3, ctint: [.5, .55, .5], csurf: 'concrete' });
  // the four brick blocks between ring, spokes and chamber (hollow: walls only, from floor to roof)
  const NE = [[2.5, -15], [14, -15], [14, -12], [17, -12], [17, -2.5], [oc, -2.5], [oc, -od], [od, -oc], [2.5, -oc]];
  const blocks = [NE, NE.map(([x, z]) => [-x, z]), NE.map(([x, z]) => [x, -z]), NE.map(([x, z]) => [-x, -z])];
  for (const B of blocks) K.polyWall(B, 0, H, true, 'brick', 'concrete', 1.6, brickT);
  // tunnel roofs at TH (thick), and walls that close the space above them from the tall rooms
  const roof = (x0, z0, x1, z1) => K.blk(x0, TH, z0, x1, TH + .4, z1, 'slime', 'concrete', { per: 2.5, tint: [.55, .6, .55], shadow: false });
  roof(-14, -Z, 14, -15); roof(-14, 15, 14, Z); roof(-X, -12, -17, 12); roof(17, -12, X, 12);
  roof(-2.5, -15, 2.5, -oc); roof(-2.5, oc, 2.5, 15); roof(-17, -2.5, -oc, 2.5); roof(oc, -2.5, 17, 2.5);
  const seal = (x0, z0, x1, z1) => K.blk(x0, TH, z0, x1, H, z1, 'brick', 'concrete', { per: 1.6, tint: brickT, shadow: false });
  seal(-2.5, -oc - .3, 2.5, -oc); seal(-2.5, oc, 2.5, oc + .3); seal(-oc - .3, -2.5, -oc, 2.5); seal(oc, -2.5, oc + .3, 2.5); // over the spoke mouths
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = sx * 14, z = sz * 12; seal(Math.min(x, x - sx * .3), Math.min(sz * Z, sz * 15), Math.max(x, x - sx * .3), Math.max(sz * Z, sz * 15)); seal(Math.min(sx * 17, sx * X), Math.min(z, z - sz * .3), Math.max(sx * 17, sx * X), Math.max(z, z - sz * .3)); }
  // pipes along the ring's outer walls and high in the spokes
  const pipeT = [.9, .95, .85];
  for (const [y, r, off] of [[.42, .36, .42], [4.75, .2, .3]]) { const e = X - off, f = Z - off; // a big main low down (a kerb to step on), a thin one up by the roof to swing along
    K.tube([-e, y, -f], [e, y, -f], r, 'pipe', 'metal', { per: 1.6, tint: pipeT }); K.tube([-e, y, f], [e, y, f], r, 'pipe', 'metal', { per: 1.6, tint: pipeT }); K.tube([-e, y, -f], [-e, y, f], r, 'pipe', 'metal', { per: 1.6, tint: pipeT }); K.tube([e, y, -f], [e, y, f], r, 'pipe', 'metal', { per: 1.6, tint: pipeT });
    for (let k = -20; k <= 20; k += 5) { K.box(k, y, -Z + off / 2, .12, r * 2.4, off, 'steel', null, { tint: [.5, .45, .4] }); K.box(k, y, Z - off / 2, .12, r * 2.4, off, 'steel', null, { tint: [.5, .45, .4] }); } }
  for (const s of [-1, 1]) { K.tube([s * 2.15, 4.75, -15], [s * 2.15, 4.75, -oc - .3], .2, 'pipe', 'metal', { tint: pipeT }); K.tube([s * 2.15, 4.75, 15], [s * 2.15, 4.75, oc + .3], .2, 'pipe', 'metal', { tint: pipeT }); K.tube([-15, 4.75, s * 2.15], [-oc - .3, 4.75, s * 2.15], .2, 'pipe', 'metal', { tint: pipeT }); K.tube([15, 4.75, s * 2.15], [oc + .3, 4.75, s * 2.15], .2, 'pipe', 'metal', { tint: pipeT }); }
  // grate bridges over the channels
  for (const [x, z, alongX] of [[0, -11.5, 1], [0, 11.5, 1], [-12.5, 0, 0], [12.5, 0, 0]]) { if (alongX) K.blk(-CW - .15, -.12, z - .6, CW + .15, .04, z + .6, 'steel', 'metal', { top: 'grate', shadow: false }); else K.blk(x - .6, -.12, -CW - .15, x + .6, .04, CW + .15, 'steel', 'metal', { top: 'grate', shadow: false }); }
  // ---- the great chamber: ledges on the diagonal walls, vertical pipes in front of them, pipes across, the middle column
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    K.frame(sx * (oc + od) / 2 - sx * .55 * Math.SQRT1_2, 6.2, sz * (oc + od) / 2 - sz * .55 * Math.SQRT1_2, Math.atan2(sx, sz)); // ledge along the diagonal wall
    K.blk(-3.1, -.25, -.55, 3.1, 0, .55, 'slime', 'concrete', { per: 1.5, tint: [.75, .8, .7] }); K.blk(-3.1, 0, -.6, 3.1, .12, -.45, 'steel', 'metal', { tint: [.6, .55, .5] });
    K.home(); const d = oc - .9, a = Math.atan2(sz, sx); K.post(Math.cos(a) * d, Math.sin(a) * d, 0, H, .42, 'pipe', 'metal', { per: 1.6, tint: pipeT });
  }
  K.tube([-oc, 7.2, -4.2], [oc, 7.2, -4.2], .5, 'pipe', 'metal', { per: 1.8, sides: 14, cs: 10, tint: pipeT }); K.tube([3.6, 8.8, -oc], [3.6, 8.8, oc], .42, 'pipe', 'metal', { per: 1.8, sides: 14, cs: 10, tint: [.8, .85, .78] });
  K.lathe(0, -CD, 0, [[2.6, 0], [2.6, CD + .04], [1.2, CD + .04]], 20, 'grate', 'metal', { tint: [.75, .72, .68] }); K.lathe(0, 0, 0, [[1.2, .04], [.95, .2], [.85, .6], [.85, H]], 16, 'brick', 'concrete', { tint: brickT });
  // ---- the old grate in the west spoke: bars floor to roof with one broken gap at the south side
  for (let z = -2.4; z <= 2.45; z += .26) { if (z > .95 && z < 2.3) continue; const y0 = Math.abs(z) < CW ? -CD : 0; K.tube([-12, y0, z], [-12, TH, z], .045, 'rust', 'metal', { sides: 6, cs: 6, tint: [.8, .6, .45] }); }
  for (const y of [.4, 2.2, 4.4]) { K.tube([-12, y, -2.5], [-12, y, .95], .06, 'rust', 'metal', { sides: 6, cs: 6 }); K.tube([-12, y, 2.3], [-12, y, 2.5], .06, 'rust', 'metal', { sides: 6, cs: 6 }); }
  K.tube([-12, 1.3, .95], [-11.3, .05, 1.55], .045, 'rust', 'metal', { sides: 6, cs: 6 }); // a bent bar lying where the gap was torn
  // ---- corner shafts: platforms at 3.6 and 7.2 m, pipes to climb, light falling from a grate in the roof
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const lo = [sx > 0 ? 18 : -X, sz > 0 ? 16 : -Z, sx > 0 ? X : -18, sz > 0 ? Z : -16], hi = [sx > 0 ? 14 : -18, sz > 0 ? 12 : -16, sx > 0 ? 18 : -14, sz > 0 ? 16 : -12];
    K.deck(lo[0], lo[1], lo[2], lo[3], 3.6, { rails: (sx > 0 ? 'w' : 'e') + (sz > 0 ? 'n' : 's') }); K.deck(hi[0], hi[1], hi[2], hi[3], 7.2, { rails: (sx > 0 ? 'e' : 'w') + (sz > 0 ? 's' : 'n') });
    for (const [x, z] of [[sx * 21.4, sz * 12.6], [sx * 14.6, sz * 19.4]]) K.post(x, z, 0, H, .3, 'pipe', 'metal', { per: 1.6, tint: [.85, .8, .7] });
    K.post(sx * 16, sz * 14, 0, 3.5, .1, 'steel', 'metal'); K.post(sx * 16, sz * 14, 3.6, 7.1, .1, 'steel', 'metal');
    K.vis.quad([sx * 18 - 1, H - .02, sz * 16 - 1], [2, 0, 0], [0, 0, 2], 'grate', 2, [1.4, 1.5, 1.7]);
    K.lamp(sx * 18, H - .3, sz * 16, [.5, .66, .9], 1.5, 5.5, { glow: 1.8, bulb: 0, glowC: [.16, .22, .32] });
    for (let k = 0; k < 4; k++) K.glow(sx * 18 + (k - 1.5) * .3, H - 1.2 - k * 2.2, sz * 16 + (k % 2 - .5) * .4, .9 + k * .3, [.05, .07, .1], 0);
  }
  // crates and drums: cover on the ring and in the shafts
  const drum = (x, z, y = 0) => K.post(x, z, y, y + 1.1, .36, 'rust', 'metal', { tint: [.6, .7, .55] });
  for (const [x, z] of [[-9, -18.6], [-8.2, -18.9], [11, 18.7], [19.6, -8], [-19.5, 7.5], [20.5, 18.5], [-20.6, -18.6], [-19.8, -17.6]]) drum(x, z);
  for (const [x, z, w, h, d] of [[6, -18.5, 1.6, 1.2, 1.6], [-6, 18.4, 1.8, 1.4, 1.8], [-19.4, -3, 1.4, 1.6, 1.6], [19.4, 3.6, 1.6, 1.2, 1.4]]) K.box(x, h / 2, z, w, h, d, 'steel', 'wood', { tint: [.5, .45, .35] });
  // ---- lamps: caged bulbs along the tunnels, a big lamp in the chamber
  const bulbC = [.9, .88, .6];
  for (const x of [-10, -5, 5, 10]) { K.lamp(x, 4.6, -15.25, bulbC, .75, 4.2, { glow: .45, flick: x === 5 ? 1.7 : 0 }); K.lamp(x, 4.6, 15.25, bulbC, .75, 4.2, { glow: .45 }); }
  for (const z of [-9, -5, 5, 9]) { K.lamp(-17.25, 4.6, z, bulbC, .75, 4.2, { glow: .45 }); K.lamp(17.25, 4.6, -z, bulbC, .75, 4.2, { glow: .45, flick: z === 9 ? 2.3 : 0 }); }
  for (const [x, z] of [[2.25, -12], [-2.25, 12], [-12, -2.25], [12, 2.25]]) K.lamp(x, 3.2, z, bulbC, .6, 3.5, { glow: .4 });
  K.tube([0, H, 5.5], [0, 9.5, 5.5], .012, 'steel', null, { sides: 4 }); K.lathe(0, 9.2, 5.5, [[.45, 0], [.4, .06], [.1, .32]], 14, 'steel', null, { tint: [.3, .34, .28] }); K.lamp(0, 9.18, 5.5, [.85, .95, .72], 1.9, 9, { glow: 1.2, bulb: .1 });
  K.lamp(0, .6, 0, [.4, .7, .3], .5, 3.2, { glow: 1.1, bulb: 0, flick: .7 }); // something glows down in the sump
  // ---- spawns: apes round the ring and in the shafts, monsters in the chamber
  for (const [x, z] of [[16, -18], [-16, -18], [16, 18], [-16, 18], [-8, -17.5], [8, -17.5], [-8, 17.5], [8, 17.5], [-19.5, -7], [-19.5, 6], [19.5, -6], [19.5, 7]]) K.spawn(x, z);
  for (const [x, z] of [[3.5, -3.5], [-3.5, 3.5], [-3.5, -3.5]]) K.mspawn(x, z);
  const o = K.o, SLIME = [.42, .5, .3];
  return { H, half: [X, Z], amb: [.05, .056, .044], sky: [.04, .046, .036],
    tint: (p, n) => { const lx = p.x - o.x, ly = p.y - o.y, lz = p.z - o.z, q = fbm(lx * .4, ly * .25, lz * .4); // slime creeping up the walls from the water, damp patches, black wet floor
      if (Math.abs(n.y) < .5) { const line = .9 + q * 1.3; return ly < line ? mix3(W1, SLIME, Math.min(1, (line - ly) / .5) * .85) : q > .62 ? mix3(W1, [.6, .66, .5], (q - .62) * 3) : W1; }
      if (n.y > .5) return mix3(W1, [.55, .6, .48], Math.min(1, q * 1.2)); return mix3(W1, [.6, .64, .5], q); },
    ao: (p, n) => { let o = 1; const ly = p.y - K.o.y; if (Math.abs(n.y) < .3) o *= .55 + .45 * sstep(-.7, 1.4, ly); if (n.y > .7 && ly < .06) o *= .8; return o; } };
}

// ================================================================= BONEYARD
// A fogged hollow 41-46 m across ringed by cliffs that lean back: a shelf runs all the way round at 4.8 m behind the first tier. In the middle lies a giant
// beast's skeleton: a spine at 6-7 m with ribs arching down to the ground (a long hall to run through and ribs to climb), its
// skull at the east end with glowing green sockets, the tail running down to the west. Seven dead trees to swing between (one
// reaches the shelf), rows of headstones, a crypt with a dark inside, a broken chapel wall with window holes and a high ragged top.
function boneyard(K) {
  const H = 15, RAD = 20.6, X = 23.4, n = 28, J = rng(41);
  K.shell(-X, X, -X, X, H, { floor: 'dirt', fsurf: 'dirt', fper: 2.4, ftint: [1, .95, .9], noWalls: true, noCeilVis: true, csurf: 'concrete' });
  // the cliffs: two leaning tiers and the shelf between them, jittered so no two faces match (each face stays flat: smooth to climb)
  const jit = Array.from({ length: n }, () => (J() - .5) * .7), ring = (r, k, dj = 1) => { const a = k / n * TAU + .06; return [Math.cos(a) * (r + jit[k] * dj), Math.sin(a) * (r + jit[k] * dj)]; };
  const P0 = [], P1 = [], P2 = [], P3 = []; for (let k = 0; k < n; k++) { P0.push(ring(RAD, k)); P1.push(ring(RAD + .4, k)); P2.push(ring(RAD + 1.8, k, .6)); P3.push(ring(RAD + 2.3, k, .6)); } // both tiers lean back a little: no overhangs
  const SH = 4.8, rockT = [.95, .92, .88];
  K.polyWall(P0, 0, SH, false, 'rock', 'concrete', 2.2, rockT, P1); K.polyWall(P2, SH, H, false, 'rock', 'concrete', 2.5, [.85, .84, .82], P3);
  for (let k = 0; k < n; k++) { const a = P1[k], b = P1[(k + 1) % n], c = P2[(k + 1) % n], d = P2[k]; K.both('concrete', m => m.skew([a[0], SH, a[1]], [b[0], SH, b[1]], [c[0], SH, c[1]], [d[0], SH, d[1]], 'dirt', 2, [.8, .8, .78])); }
  // ---- the beast: spine, vertebrae, ribs, skull, tail
  const sp = (x) => [x, 6.2 + (x + 11) / 20 * .8, 0], boneT = [.84, .78, .66];
  K.tube(sp(-11), sp(9), .5, 'bone', 'bone', { r1: .6, sides: 12, cs: 10, per: 2, tint: boneT });
  for (let x = -10.2; x <= 8.6; x += 1.25) K.tube(sp(x - .16), sp(x + .16), .78, 'bone', 'bone', { sides: 12, cs: 10, caps: true, tint: [.92, .88, .8] });
  for (const x of [-8, -5, -2, 1, 4, 7]) for (const s of [-1, 1]) { const y0 = sp(x)[1], pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6, a = t * .56 * Math.PI, zz = 7.2 * Math.sin(a) / Math.sin(.56 * Math.PI), yy = y0 * (Math.cos(a) - Math.cos(.56 * Math.PI)) / (1 - Math.cos(.56 * Math.PI)); pts.push([x + .9 * t * t, yy, s * zz]); }
    pts[pts.length - 1][1] = -.1; for (let k = 0; k < 6; k++) { const r0 = .34 - .14 * k / 6, r1 = .34 - .14 * (k + 1) / 6; K.tube(pts[k], pts[k + 1], r0, 'bone', 'bone', { r1, sides: 9, cs: 8, per: 1.6, tint: boneT }); if (k) K.knot(...pts[k], r0 * 1.02, 'bone', boneT); } }
  // the skull, east end: a low wide cranium, a brow ridge over two dark sockets, the long snout on the dirt, teeth, the jaw, horns
  const SK = 11.4; K.lathe(SK, 0, 0, [[2.8, 0], [2.95, .8], [2.85, 2.1], [2.45, 3.3], [1.7, 4.2], [.3, 4.7]], 18, 'bone', 'bone', { tint: [.8, .74, .62], sx: 1.25, sz: .95, cs: 12 });
  K.tube(sp(9), [SK - .4, 4.6, 0], .6, 'bone', 'bone', { r1: .7, sides: 12, cs: 10, tint: boneT }); // the neck
  K.tube([SK + 2.6, 3.3, -2.0], [SK + 2.6, 3.3, 2.0], .42, 'bone', 'bone', { r1: .42, sides: 10, cs: 8, caps: true, tint: [.9, .86, .78] }); K.tube([SK + 2.6, 3.35, 0], [SK + 2.2, 4.0, 0], .3, 'bone', 'bone', { tint: [.9, .86, .78] }); // brow
  K.tube([SK + 2.4, 2.1, 0], [SK + 6.6, .95, 0], 1.2, 'bone', 'bone', { r1: .55, sides: 14, cs: 10, caps: 'b', tint: [.9, .85, .76] }); // the snout
  for (const s of [-1, 1]) { K.tube([SK, .35, s * 1.9], [SK + 6.2, .3, s * .75], .34, 'bone', 'bone', { r1: .22, sides: 9, cs: 8, caps: true, tint: [.85, .8, .7] }); // the lower jaw
    for (let k = 0; k < 6; k++) { const t = k / 6, x = SK + 3.2 + t * 2.9, yb = 2.1 - 1.15 * (x - SK - 2.4) / 4.2 - (1.2 - .65 * (x - SK - 2.4) / 4.2) * .82; K.tube([x, yb + .1, s * (.62 - t * .2)], [x + .05, yb - .34, s * (.6 - t * .2)], .09, 'bone', null, { r1: .012, sides: 6, tint: [.95, .9, .78] }); } // teeth
    K.tube([SK + .6, 4.0, s * 1.8], [SK - .2, 6.0, s * 3.5], .45, 'bone', 'bone', { r1: .3, tint: [.8, .75, .66] }); K.tube([SK - .2, 6.0, s * 3.5], [SK - 1.4, 7.8, s * 3.9], .3, 'bone', 'bone', { r1: .08, caps: 'b', tint: [.75, .7, .6] }); // horns
    K.emit(m => m.lathe(SK + 3.0, 2.25, s * 1.15, [[.001, 0], [.4, .12], [.5, .45], [.42, .78], [.001, .9]], 10, 'white', [.015, .03, .012], .55, 1)); K.lamp(SK + 3.55, 2.75, s * 1.15, [.45, 1, .35], 1.0, 3.2, { glow: .8, bulb: 0, flick: .4 }); // sockets, and something green inside
    K.emit(m => m.lathe(SK + 6.75, 1.05, s * .28, [[.001, 0], [.12, .05], [.13, .18], [.001, .24]], 8, 'white', [.02, .015, .01], .6, 1)); } // nostrils
  { const tail = []; for (let k = 0; k <= 6; k++) { const t = k / 6; tail.push([-11 - t * 6.5, 6.2 * Math.pow(1 - t, 1.3) + .25 * t, Math.sin(t * 2.4) * 1.2]); } // the tail, curling down to the dirt
    for (let k = 0; k < 6; k++) { const t = k / 6, r0 = .46 - .3 * t, r1 = .46 - .3 * (t + 1 / 6), a = tail[k], b = tail[k + 1]; K.tube(a, b, r0, 'bone', 'bone', { r1, sides: 10, cs: 8, tint: boneT }); K.knot(...b, r1 * 1.35, 'bone', [.9, .86, .78]); } }
  // ---- dead trees: trunk in two or three bent pieces, branches, a few twigs (twigs have no collider)
  const tree = (x, z, h, seed, reach) => { const T = rng(seed), lean = [(T() - .5) * .9, (T() - .5) * .9], pts = [[x, -.2, z]];
    for (let k = 1; k <= 3; k++) pts.push([x + lean[0] * k / 3 + (T() - .5) * .35, h * k / 3, z + lean[1] * k / 3 + (T() - .5) * .35]);
    for (let k = 0; k < 3; k++) { const r0 = .48 - k * .11, r1 = .48 - (k + 1) * .11; K.tube(pts[k], pts[k + 1], r0, 'bark', 'bark', { r1, sides: 10, cs: 8, per: 1.6, caps: k === 2 ? 'b' : false }); if (k < 2) K.knot(...pts[k + 1], r1 * 1.04, 'bark'); }
    const bs = reach || []; for (let k = 0; k < 4; k++) { const y = h * (.32 + k * .16), a = T() * TAU, L = 2.2 + T() * 1.8, s = [x + lean[0] * y / h, y, z + lean[1] * y / h]; bs.push([s, [s[0] + Math.cos(a) * L, y + .6 + T() * 1.4, s[2] + Math.sin(a) * L]]); }
    for (const [a, b] of bs) { K.tube(a, b, .17, 'bark', 'bark', { r1: .07, sides: 8, cs: 6, caps: 'b' }); for (let k = 0; k < 2; k++) { const t = .55 + k * .3, s = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], q = [s[0] + (T() - .5) * 1.6, s[1] + .5 + T() * .7, s[2] + (T() - .5) * 1.6]; K.tube(s, q, .05, 'bark', null, { r1: .015, sides: 5 }); } } };
  tree(-15, -8.5, 8.5, 1); tree(-5, -17.4, 9.5, 2); tree(6, -15.2, 8.8, 3, [[[6.2, 5.2, -15.6], [8.3, 5.5, -20.2]]]); tree(15.5, -10, 9, 4); tree(16.5, 9.2, 8.2, 5); tree(-3, 14.5, 9.6, 6); tree(-17.2, 4.5, 7.8, 7);
  // ---- graves: rows of leaning headstones and crosses (turned boxes: no shadows)
  const G = rng(9); for (const [cx, cz, rows, cols] of [[5, 13, 2, 5], [9.5, -11, 2, 3], [-13, -14, 2, 3]]) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = cx + c * 1.7 + (G() - .5) * .3, z = cz + r * 2.2 + (G() - .5) * .3, h = .8 + G() * .5; K.frame(x, 0, z, (G() - .5) * .4, (G() - .5) * .22, (G() - .5) * .25);
    if (G() < .3) { K.blk(-.07, -.2, -.07, .07, h + .3, .07, 'stone', 'concrete', { tint: [.8, .8, .78] }); K.blk(-.32, h - .12, -.06, .32, h + .02, .06, 'stone', 'concrete', { tint: [.8, .8, .78] }); }
    else { K.blk(-.34, -.2, -.09, .34, h, .09, 'stone', 'concrete', { per: .8, tint: [.9, .88, .85] }); K.tube([-.34, h, 0], [.34, h, 0], .09, 'stone', null, { sides: 6, tint: [.85, .84, .8] }); }
    K.home(); K.vis.quad([x - .45, .015, z + 1.1], [.9, 0, 0], [0, 0, -1.9], 'dirt', [.9, 1.9], [.7, .62, .55]); }
  // ---- the crypt: solid walls, one door, a flat roof with a step on it (well inside the cliffs)
  { const x0 = -14, x1 = -9, z0 = 8.5, z1 = 12.7, h = 3.4, t = .35, st = [.82, .8, .78], d0 = 9.9, d1 = 11.3;
    K.blk(x0, 0, z0, x1, h, z0 + t, 'stone', 'concrete', { per: 1.2, tint: st }); K.blk(x0, 0, z1 - t, x1, h, z1, 'stone', 'concrete', { per: 1.2, tint: st }); K.blk(x0, 0, z0, x0 + t, h, z1, 'stone', 'concrete', { per: 1.2, tint: st });
    K.blk(x1 - t, 0, z0, x1, h, d0, 'stone', 'concrete', { per: 1.2, tint: st }); K.blk(x1 - t, 0, d1, x1, h, z1, 'stone', 'concrete', { per: 1.2, tint: st }); K.blk(x1 - t, 2.3, d0, x1, h, d1, 'stone', 'concrete', { per: 1.2, tint: st });
    K.blk(x0 - .3, h, z0 - .3, x1 + .3, h + .35, z1 + .3, 'stone', 'concrete', { per: 1.5, tint: [.7, .7, .68] }); K.blk(x0 + .6, h + .35, z0 + .5, x1 - .6, h + .8, z1 - .5, 'stone', 'concrete', { per: 1.5, tint: [.66, .66, .64] });
    for (const z of [d0 - .35, d1 + .35]) K.post(x1 + .3, z, 0, h, .2, 'stone', 'concrete', { tint: [.78, .76, .72] });
    K.box(-12.1, .5, 10.6, 2.1, 1, 1, 'stone', 'concrete', { tint: [.6, .6, .58] }); K.lamp(-10.7, .3, 10.6, [.9, .55, .25], .35, 1.6, { glow: .25, bulb: .03, flick: 1.1 }); }
  // ---- the broken chapel wall (north-west), turned: strips of different heights, two window holes
  K.frame(-8.2, 0, -14.6, -.45); { const t = .35, segs = [[-3, -2.2, 7.4], [-2.2, -.8, 7.4], [-.8, .8, 6.4], [.8, 2.2, 5.6], [2.2, 3.2, 4.4], [3.2, 4.5, 3.1]];
    for (const [a, b, h] of segs) { const win = (a >= -2.2 && b <= -.8) || (a >= .8 && b <= 2.2); if (win) { K.blk(a, 0, -t, b, 2.4, t, 'stone', 'concrete', { per: 1.2, tint: [.7, .7, .68] }); K.blk(a, 4.6, -t, b, h, t, 'stone', 'concrete', { per: 1.2, tint: [.7, .7, .68] }); } else K.blk(a, 0, -t, b, h, t, 'stone', 'concrete', { per: 1.2, tint: [.7, .7, .68] }); }
    K.blk(-3, 2.35, -t - .3, 4.5, 2.5, -t, 'stone', 'concrete', { tint: [.6, .6, .58] }); } K.home(); // a string course: a ledge to stand on
  // ---- bone piles and a fence of femurs round the middle graves
  const Bn = rng(12); for (const [x, z, r] of [[-6, 9, 1.2], [9, 7.5, 1], [-19, -2.5, 1.3], [2, -9.4, .9]]) { K.lathe(x, 0, z, [[r, 0], [r * .8, r * .22], [r * .45, r * .4], [.01, r * .48]], 12, 'dirt', 'dirt', { tint: [.7, .62, .55] }); // a heap of old bones on a mound
    for (let k = 0; k < 9; k++) { const a = Bn() * TAU, d = Bn() * r * .7, L = .6 + Bn() * .8, w = Bn() * TAU, y = r * .48 * (1 - d / r) + .05, cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d; K.tube([cx - Math.cos(w) * L / 2, y, cz - Math.sin(w) * L / 2], [cx + Math.cos(w) * L / 2, y + (Bn() - .5) * .3, cz + Math.sin(w) * L / 2], .05 + Bn() * .04, 'bone', null, { sides: 6, caps: true, tint: [.9, .85, .74] }); }
    K.knot(x + .2, r * .5 + .12, z, .17, 'bone', [.92, .88, .78]); }
  // ---- light: moonlight from the north-east (with shadows), grave candles, the skull's eyes, a red lantern at the crypt
  K.lamps.push({ p: new V3(60, 70, -80).add(K.o), c: [.5, .58, .72], i: 1.7, r: 400 });
  for (const [x, z] of [[5.6, 13.4], [8.9, 15.4], [11.2, 13.2], [10.6, -10.6], [-12.2, -13.5], [-10.8, -11.5], [-8.6, 17.5], [2.5, 16.8]]) K.lamp(x, .28, z, [1, .6, .26], .45, 2.2, { glow: .22, bulb: .025, flick: .9 + (x % 1) });
  K.lamp(-8.4, 2.6, 10.6, [1, .2, .1], .6, 2.8, { glow: .4, bulb: .04, flick: .6 });
  // ---- spawns: apes round the yard, monsters in the belly of the beast
  for (const [x, z] of [[17, 3], [12.5, 11.5], [5.5, 17.5], [-1.5, 17.5], [-9.5, 14.5], [-16.5, 8.2], [-17, -2.5], [-14, -12], [-4, -17], [3.5, -17.5], [13.5, -13.5], [17.8, -4.5]]) K.spawn(x, z);
  for (const [x, z] of [[-6.5, 1.6], [0, -1.6], [5, 1.6]]) K.mspawn(x, z);
  const o = K.o;
  return { H, half: [X, X], amb: [.06, .066, .085], sky: [.05, .058, .078], skyDome: true,
    tint: (p, n) => { const lx = p.x - o.x, ly = p.y - o.y, lz = p.z - o.z, q = fbm(lx * .35, ly * .35, lz * .35); // moss on what faces the sky, darker and lighter earth
      if (n.y > .6 && ly < .05) return mix3([.8, .78, .76], [1.2, 1.12, 1.02], q); if (n.y > .4) return q > .55 ? mix3(W1, [.62, .78, .5], (q - .55) * 2.5) : W1; return q > .7 ? mix3(W1, [.7, .8, .6], (q - .7) * 2) : W1; }, ao: (p, n) => { const ly = p.y - K.o.y; let o = 1; if (Math.abs(n.y) < .5) o *= .6 + .4 * sstep(0, 1.6, ly); return o; } };
}

// ================================================================= THE FURNACE
// A foundry hall 44 x 38 m, 13 m to the roof. The blast furnace stands in the middle, a climbable iron tower with a ring catwalk
// at 5 m bridged to catwalks round three walls (a big high loop) and a duct at 11 m running to the east wall. Molten iron pours
// from its mouth down a trough to a casting pit. A crane girder at 9.2 m spans the hall on runways, a ladle of glowing iron
// hangs from it on chains (run under it, climb it). Two standing vats, chains hanging from the roof, ingot stacks and a coal
// heap for cover, and a control booth high in the north-east corner where the catwalks meet (the monsters start there).
function furnace(K) {
  const H = 13, X = 22, Z = 19, CW = 5, FZ = -3;
  K.shell(-X, X, -Z, Z, H, { floor: 'conc', fper: 2.4, ftint: [.62, .56, .52], low: 'fire', lowH: 4, lper: 1.4, wall: 'rust', wper: 3, wtint: [.9, .88, .86], ceil: 'rust', cper: 3, ctint: [.5, .45, .42] });
  // ---- the blast furnace, its ring catwalk and the duct
  K.lathe(0, 0, FZ, [[3.5, 0], [3.5, 1.3], [3.15, 1.5], [3.15, 6.2], [3.55, 7.3], [3.55, 8.1], [2.5, 9.7], [1.55, 10.5], [1.35, 11.2], [1.35, H + .1]], 22, 'rust', 'metal', { tint: [1, .95, .9], cs: 16 });
  for (const y of [1.4, 4, 6.3, 8.1]) K.vis.lathe(0, y - .12, FZ, [[3.2 + (y > 7 ? .4 : 0) + (y < 2 ? .35 : 0), 0], [3.32 + (y > 7 ? .4 : 0) + (y < 2 ? .35 : 0), .06], [3.32 + (y > 7 ? .4 : 0) + (y < 2 ? .35 : 0), .18], [3.2 + (y > 7 ? .4 : 0) + (y < 2 ? .35 : 0), .24]], 22, 'steel', [.5, .45, .4]);
  K.emit(m => m.quad([-.75, .35, FZ + 3.55], [1.5, 0, 0], [0, 1.2, 0], 'white', 1, [2.6, 1.0, .28])); K.blk(-1, .3, FZ + 3.4, 1, .35, FZ + 3.7, 'rust', 'metal'); K.blk(-1, 1.55, FZ + 3.4, 1, 1.75, FZ + 3.8, 'rust', 'metal');
  { const n = 16, r0 = 3.1, r1 = 4.7; for (let k = 0; k < n; k++) { const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, p = (a, r) => [Math.sin(a) * r, Math.cos(a) * r + FZ];
      const A = p(a0, r0), B = p(a1, r0), C = p(a1, r1), D = p(a0, r1); K.both('metal', m => m.skew([A[0], CW, A[1]], [D[0], CW, D[1]], [C[0], CW, C[1]], [B[0], CW, B[1]], 'grate', 1)); K.both('metal', m => m.skew([A[0], CW - .12, A[1]], [B[0], CW - .12, B[1]], [C[0], CW - .12, C[1]], [D[0], CW - .12, D[1]], 'steel', 1, [.5, .45, .4]));
      K.both('metal', m => m.skew([D[0], CW - .12, D[1]], [C[0], CW - .12, C[1]], [C[0], CW, C[1]], [D[0], CW, D[1]], 'steel', 1, [.6, .55, .5]));
      const gap = [k === 4 || k === 3, k === 11 || k === 12, k === 7 || k === 8, k === 15 || k === 0]; if (!gap.some(Boolean)) K.tube([D[0] * .985, CW + 1.05, (D[1] - FZ) * .985 + FZ], [C[0] * .985, CW + 1.05, (C[1] - FZ) * .985 + FZ], .04, 'pipe', 'metal', { sides: 6, cs: 6, tint: [.7, .55, .4] });
      if (k % 2 === 0) K.box(D[0] * .985, CW + .52, (D[1] - FZ) * .985 + FZ, .07, 1.05, .07, 'steel', 'metal', { shadow: false }); }
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Math.PI / 4; K.post(Math.sin(a) * 4.4, Math.cos(a) * 4.4 + FZ, 0, CW - .12, .14, 'rust', 'metal'); }
  }
  K.tube([1.2, 10.6, FZ], [X + .1, 10.6, FZ], .85, 'rust', 'metal', { sides: 16, cs: 12, per: 2.2, tint: [.85, .8, .75] }); for (const x of [6, 11, 16]) K.tube([x, 11.45, FZ], [x, H, FZ], .05, 'steel', 'metal', { sides: 6, cs: 6 });
  // ---- the tapping trough and the casting pit
  K.blk(-.85, 0, FZ + 3.5, -.55, .32, 10, 'fire', 'concrete', { tint: [.8, .7, .6] }); K.blk(.55, 0, FZ + 3.5, .85, .32, 10, 'fire', 'concrete', { tint: [.8, .7, .6] });
  K.liq.quad([-.56, .1, 10], [1.12, 0, 0], [0, 0, FZ + 3.5 - 10], 'white', 2, [1, 1, 1]);
  K.blk(-2.6, 0, 10, -2.2, .5, 14, 'fire', 'concrete', { tint: [.7, .62, .55] }); K.blk(2.2, 0, 10, 2.6, .5, 14, 'fire', 'concrete', { tint: [.7, .62, .55] }); K.blk(-2.6, 0, 13.6, 2.6, .5, 14, 'fire', 'concrete', { tint: [.7, .62, .55] }); K.blk(-2.2, 0, 10, -.85, .5, 10.3, 'fire', 'concrete', { tint: [.7, .62, .55] }); K.blk(.85, 0, 10, 2.2, .5, 10.3, 'fire', 'concrete', { tint: [.7, .62, .55] });
  K.liq.quad([-2.2, .22, 13.6], [4.4, 0, 0], [0, 0, -3.3], 'white', 2, [.9, .85, .8]);
  for (let z = FZ + 4.5; z <= 9.6; z += 2.4) K.lamp(0, .45, z, [1, .5, .14], .85, 2.6, { glow: .55, bulb: 0, flick: 1.1 }); K.lamp(0, .8, 11.9, [1, .52, .16], 1.3, 4, { glow: 1.1, bulb: 0, flick: .8 });
  K.lamp(0, 1.1, FZ + 4.3, [1, .46, .12], 2.4, 6, { glow: 1.4, bulb: 0, flick: 1.5 });
  // ---- catwalks at 5 m round the west, north and east walls, bridges to the ring
  K.deck(-X, -Z, -20.2, Z, CW, { rails: 'e' }); K.deck(20.2, -13, X, Z, CW, { rails: 'w' }); K.deck(-20.2, -Z, 15, -17.2, CW, { rails: 's' });
  K.deck(-20.2, FZ - .8, -4.6, FZ + .8, CW, { rails: 'ns' }); K.deck(4.6, FZ - .8, 20.2, FZ + .8, CW, { rails: 'ns' }); K.deck(-.8, -17.2, .8, FZ - 4.6, CW, { rails: 'we' });
  for (let z = -16; z <= 16; z += 4) for (const x of [-21.1, 21.1]) K.tube([x, CW - .1, z], [x + Math.sign(x) * .85, CW - 1.1, z], .05, 'steel', 'metal', { sides: 6, cs: 6 });
  for (const x of [-12, 12]) K.post(x, FZ, 0, CW - .12, .1, 'rust', 'metal');
  // ---- crane: runways on columns, the girder, trolley, chains and the hanging ladle
  const CXS = z => z < 0 ? [-18, -6, 6, 13.5] : [-18, -6, 6, 18]; // the north-east column stands clear of the booth
  for (const z of [-16.5, 16.5]) { K.blk(-X, 9.2, z - .22, X, 9.7, z + .22, 'steel', 'metal', { per: 1.5, tint: [.6, .5, .3], shadow: false }); for (const x of CXS(z)) { K.box(x, 4.6, z, .6, 9.2, .6, 'rust', 'metal', { per: 2, tint: [.9, .85, .8] }); K.box(x, .5, z, .66, 1, .66, 'hazard', null, { per: .5 }); } }
  const GX = -9; K.blk(GX - .4, 9.7, -16.7, GX + .4, 10.4, 16.7, 'hazard', 'metal', { per: 1.2, tint: [.8, .75, .65], shadow: false });
  K.blk(GX - .7, 8.9, 5.3, GX + .7, 9.7, 6.7, 'steel', 'metal', { tint: [.6, .55, .5] });
  const LZ = 6, LB = 2.2, LT = 4.6; K.lathe(GX, LB, LZ, [[.9, 0], [1.5, .3], [1.75, 1.1], [1.8, LT - LB], [1.62, LT - LB], [1.62, LT - LB - .18]], 18, 'rust', 'metal', { tint: [.85, .75, .65], cs: 12 });
  K.both('metal', m => m.lathe(GX, LB, LZ, [[.001, 0], [.9, 0]], 12, 'rust', [.6, .5, .4])); K.both('metal', m => m.lathe(GX, LT - .2, LZ, [[1.62, 0], [.001, 0]], 12, 'rust', [.4, .3, .25]));
  K.liq.lathe(GX, LT - .12, LZ, [[1.6, 0], [.001, 0]], 16, 'white', [1, .95, .9]); K.lamp(GX, LT + .4, LZ, [1, .55, .2], 1.1, 4, { glow: .9, bulb: 0, flick: .6 });
  for (const s of [-1, 1]) { K.tube([GX + s * .5, 8.9, LZ], [GX + s * 1.75, LT + .1, LZ], .06, 'steel', 'metal', { sides: 6, cs: 6, tint: [.6, .58, .55] }); for (let k = 0; k < 10; k++) { const t = (k + .5) / 10; K.box(GX + s * (.5 + 1.25 * t), 8.9 - (8.9 - LT - .1) * t, LZ, .06, .16, .12, 'steel', null, { tint: [.55, .52, .5] }); } }
  // ---- standing vats with a crust of cooling iron
  for (const [x, z, r, h] of [[13, 8.5, 1.9, 2.6], [12, -10, 1.6, 3.2]]) { K.lathe(x, 0, z, [[r * .8, 0], [r, .25], [r, h], [r - .18, h], [r - .18, h - .15]], 18, 'rust', 'metal', { tint: [.8, .75, .7], cs: 12 }); K.both('metal', m => m.lathe(x, h - .15, z, [[r - .18, 0], [.001, 0]], 12, 'rust', [.3, .2, .16]));
    K.liq.lathe(x, h - .1, z, [[r - .2, 0], [.001, 0]], 16, 'white', [.55, .45, .4]); K.lamp(x, h + .5, z, [1, .45, .15], .7, 3, { glow: .6, bulb: 0, flick: .5 }); }
  // ---- chains from the roof to swing on
  for (const [x, z, y] of [[-14, 8, 2.6], [-4, 12.5, 3], [5.5, 12, 2.4], [16.5, 2.5, 3.2], [-15, -10, 2.8], [5, -12.5, 3.5]]) { K.tube([x, H, z], [x, y, z], .055, 'steel', 'metal', { sides: 6, cs: 6, tint: [.55, .52, .5] }); for (let k = 0; k < (H - y) / .22; k++) K.box(x, H - .11 - k * .22, z, k % 2 ? .12 : .03, .2, k % 2 ? .03 : .12, 'steel', null, { tint: [.5, .48, .45] }); K.tube([x, y, z], [x + .2, y - .35, z], .05, 'steel', 'metal', { sides: 6, cs: 6 }); }
  // ---- the control booth in the north-east corner, floor at catwalk height, doors onto the north and east catwalks
  { const x0 = 15, x1 = X, z0 = -Z, z1 = -13, h = 2.6, t = .15, f = CW, bt = [.6, .52, .45];
    K.blk(x0, f - .2, z0, x1, f, z1, 'steel', 'metal', { top: 'grate', tint: [.7, .6, .5] });
    K.blk(x0, f, -17.2, x0 + t, f + h, z1, 'steel', 'metal', { tint: bt }); K.blk(x0, f + 2.1, z0, x0 + t, f + h, -17.2, 'steel', 'metal', { tint: bt });
    K.blk(x0, f, z1 - t, 20.2, f + 1, z1, 'steel', 'metal', { tint: bt }); K.blk(x0, f + 2.1, z1 - t, 20.2, f + h, z1, 'steel', 'metal', { tint: bt }); K.blk(20.2, f + 2.1, z1 - t, x1, f + h, z1, 'steel', 'metal', { tint: bt }); // window south, door east of it
    K.blk(x0 - .1, f + h, z0, x1, f + h + .2, z1 + .1, 'rust', 'metal', { tint: [.5, .45, .4] });
    K.box(18, f + .45, -18.3, 2.4, .9, .8, 'steel', 'metal', { tint: [.5, .5, .45] }); for (let k = 0; k < 5; k++) K.emit(m => m.box(17 + k * .5, f + .92, -18.2, .12, .04, .12, 'white', 1, k % 2 ? [.2, 1.6, .3] : [1.8, .3, .1]));
    K.lamp(18.5, f + h - .15, -16, [1, .78, .5], .7, 3.2, { glow: .35 }); for (const x of [x0 + .3, 18.5]) K.post(x, z1 - .3, 0, f - .2, .14, 'rust', 'metal'); }
  // ---- cover on the floor: ingot stacks, moulds, a coal heap, pig iron under the booth
  // pig iron stacked the way foundries stack it: layers of bars, each layer across the one below (one solid block to climb)
  const I = rng(77); for (const [cx, cz] of [[-15, -12], [-9, -14], [-16, 1], [-9.5, 5], [7, 14.5], [15.5, 14.5], [10, 1.5]]) { const n = 3 + (I() * 5 | 0), L = 1.3, bh = .17, t = [.7 + I() * .2, .56, .5];
    K.box(cx, n * bh / 2, cz, L - .04, n * bh, L - .04, 'rust', 'metal', { vis: false });
    for (let k = 0; k < n; k++) for (let b = 0; b < 5; b++) { const off = (b - 2) * .26 + (k % 2 ? .04 : 0), y = k * bh + bh / 2, tt = [t[0] * (.85 + .3 * I()), t[1], t[2]]; if (k % 2) K.box(cx + off, y, cz, .2, bh - .015, L, 'rust', null, { tint: tt }); else K.box(cx, y, cz + off, L, bh - .015, .2, 'rust', null, { tint: tt }); } }
  // casting moulds in rows: iron trays, some still glowing with fresh iron
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const x = 6 + c * 2, z = 5 + r * 1.6, hot = (r * 4 + c) % 3 === 1;
    K.box(x, .12, z, 1.3, .24, .8, 'rust', 'metal', { tint: [.5, .46, .42] }); for (const [dx, dz, w, d] of [[0, -.36, 1.3, .08], [0, .36, 1.3, .08], [-.61, 0, .08, .8], [.61, 0, .08, .8]]) K.box(x + dx, .3, z + dz, w, .12, d, 'rust', 'metal', { tint: [.6, .55, .5] });
    if (hot) { K.liq.quad([x - .57, .27, z + .32], [1.14, 0, 0], [0, 0, -.64], 'white', 2, [.8, .7, .65]); K.glow(x, .45, z, .5, [.5, .2, .05], 2.5); } else K.box(x, .26, z, 1.14, .04, .64, 'rust', null, { tint: [.3, .26, .24] }); }
  K.lathe(-18.3, 0, 15.3, [[3.4, 0], [2.8, .6], [1.8, 1.3], [.5, 1.75], [.01, 1.8]], 16, 'rust', 'dirt', { tint: [.35, .33, .32] }); // a coal heap in the corner
  for (const [x, z] of [[17, -17.5], [19.5, -15], [16.5, -14.5]]) K.box(x, .5, z, 1.3, 1, .9, 'rust', 'metal', { tint: [.6, .5, .45] });
  // ---- more cover: a rack of big pipes, a tool shed against the south wall, scrap heaps
  for (const [y, z] of [[.5, -8.9], [.5, -7.9], [1.36, -8.4]]) K.tube([2.6, y, z], [8.6, y, z], .5, 'rust', 'metal', { sides: 14, cs: 10, caps: true, tint: [.7, .62, .55] });
  for (const x of [3.2, 8]) K.blk(x - .12, 0, -9.6, x + .12, 1.9, -7.2, 'steel', 'metal', { tint: [.5, .45, .4] });
  { const x0 = -14, x1 = -8, z0 = 13.4, z1 = Z, h = 3, t = .15, st = [.62, .55, .48]; // the shed: door north, window east
    K.blk(x0, 0, z0, x0 + t, h, z1, 'steel', 'metal', { tint: st }); K.blk(x0, 0, z0, -11.9, h, z0 + t, 'steel', 'metal', { tint: st }); K.blk(-10.7, 0, z0, x1, h, z0 + t, 'steel', 'metal', { tint: st }); K.blk(-11.9, 2.2, z0, -10.7, h, z0 + t, 'steel', 'metal', { tint: st });
    K.blk(x1 - t, 0, z0, x1, 1, z1, 'steel', 'metal', { tint: st }); K.blk(x1 - t, 2.1, z0, x1, h, z1, 'steel', 'metal', { tint: st }); K.blk(x1 - t, 1, z0, x1, 2.1, 14.6, 'steel', 'metal', { tint: st }); K.blk(x1 - t, 1, 17.2, x1, 2.1, z1, 'steel', 'metal', { tint: st });
    K.blk(x0 - .15, h, z0 - .15, x1 + .15, h + .15, z1, 'rust', 'metal', { tint: [.5, .45, .42] }); K.box(-12.8, .45, 17.9, 2, .9, .7, 'steel', 'wood', { tint: [.55, .4, .28] }); K.lamp(-11, h - .15, 16, [1, .75, .45], .6, 3, { glow: .3, bulb: .05, flick: 1.9 }); }
  for (const [x, z, r] of [[-13.5, -5.5, 1.7], [14.5, -1.5, 1.4]]) K.lathe(x, 0, z, [[r, 0], [r * .75, r * .35], [r * .35, r * .62], [.01, r * .7]], 12, 'rust', 'metal', { tint: [.6, .5, .45] });
  // ---- cold light through grimy high windows on the long walls (a little blue against all the orange)
  for (const [x, s] of [[-14, -1], [-2, -1], [10, -1], [-8, 1], [4, 1], [16, 1]]) { const zw = s * (Z - .02); K.emit(m => m.quadN([x - 1.2, 9.2, zw], [2.4, 0, 0], [0, 2.6, 0], [0, 0, -s], 'grate', 2.4, [.34, .42, .56])); K.lamp(x, 10.4, zw - s * .6, [.45, .55, .75], .55, 5.5, { glow: 1.2, bulb: 0, glowC: [.1, .13, .18] }); }
  // ---- lamps: high-bay lamps from the roof, sodium lamps on the crane columns, sparks glowing by the furnace
  for (const [x, z] of [[-13, 7], [11, 6], [-13, -9], [7, -12]]) { K.tube([x, H, z], [x, 10.9, z], .015, 'steel', null, { sides: 4 }); K.lathe(x, 10.6, z, [[.42, 0], [.38, .06], [.1, .34]], 12, 'rust', null, { tint: [.4, .35, .3] }); K.lamp(x, 10.57, z, [1, .74, .45], 1.35, 8.5, { glow: .9, bulb: .09 }); }
  for (const z of [-16.5, 16.5]) for (const x of CXS(z)) { const s = z < 0 ? 1 : -1; K.lamp(x, 7.2, z + s * .45, [1, .68, .32], 1.05, 6.5, { glow: .6, bulb: .07 }); }
  K.lamp(-21.3, 8.5, 4, [1, .6, .3], .5, 5, { glow: .4 }); K.lamp(21.3, 8.5, -8, [1, .6, .3], .5, 5, { glow: .4 }); K.lamp(0, 9.6, FZ + 2.6, [1, .45, .15], .9, 5, { glow: .6, bulb: 0, flick: .9 });
  for (let k = 0; k < 14; k++) { const a = k * 2.4, r = 3.4 + (k % 3) * .6; K.glow(Math.sin(a) * r, .8 + (k % 5) * 1.6, FZ + Math.cos(a) * r, .12 + (k % 2) * .08, [1, .5, .15], 3 + k % 4); }
  // ---- spawns: apes round the floor; monsters in the booth and on the north catwalk
  for (const [x, z] of [[-18, -14], [-10, -10.5], [-19, -1], [-12.5, 5.5], [-6, 10], [-17.5, 8.5], [-4, 16.5], [4.5, 16.5], [16, 13], [18.5, 4], [8.5, -1.2], [-6, -14.5]]) K.spawn(x, z);
  for (const [x, z, y] of [[17.5, -16.2, CW], [20.2, -15.6, CW], [9, -18.1, CW]]) K.mspawn(x, z, y, Math.PI * .85);
  const o = K.o;
  return { H, half: [X, Z], amb: [.09, .052, .034], sky: [.05, .03, .02],
    tint: (p, n) => { const lx = p.x - o.x, ly = p.y - o.y, lz = p.z - o.z, q = fbm(lx * .3, ly * .3, lz * .3); // soot gathering up high, ash and scale on the floor
      if (n.y > .7 && ly < .05) return mix3([.75, .72, .7], [1.15, 1.08, 1], q); if (Math.abs(n.y) < .3) return mix3(W1, [.45, .4, .38], Math.min(1, sstep(5, 12, ly) * .8 + (q > .65 ? (q - .65) * 2 : 0))); return W1; },
    ao: (p, n) => { let o = 1; const ly = p.y - K.o.y, lx = p.x - K.o.x, lz = p.z - K.o.z, dw = Math.min(X - Math.abs(lx), Z - Math.abs(lz)); if (n.y > .7 && ly < .05) o *= .6 + .4 * sstep(0, 1.6, dw); if (Math.abs(n.y) < .3) o *= .62 + .38 * sstep(0, 1.4, ly); return o; } };
}

const BUILD = { killfloor: killFloor, drain, boneyard, furnace };

// ---------------------------------------------------------------- all four, ready for world.addArea()
// At load only the shapes are made (and the collider parts: world.addArea needs them before the Collider is built). Baking the
// light and making the meshes runs in the background afterwards, about `budget` ms a frame (1) inside update(), so loading is no
// slower; a map you arrive in before it is ready is finished at once (under the teleport blackout). prepare(id) puts one map
// first and gives it 2.5x the slice (call it when a map wins the vote: one map is about 0.25 s of desktop CPU, ~1 s on a Quest); ready(id) says whether it is done.
export function createBtmMaps({ scene, budget = 1 } = {}) {
  const group = new THREE.Group(); group.name = 'btm-maps';
  const time = { value: new THREE.Vector2() }, ac = document.createElement('canvas'); ac.width = ac.height = AT; drawAtlas(ac);
  const atlas = new THREE.CanvasTexture(ac); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const solid = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true }), liqMat = [liquidMat(time, 0), liquidMat(time, 1)];
  const parts = [], maps = {}, list = [], stats = {}, jobs = [];
  for (const M of BTM_MAPS) {
    const t0 = performance.now(), K = kit(M.id), info = BUILD[M.id](K), [hx, hz] = info.half, o = K.o;
    const g = new THREE.Group(); g.name = 'btm-' + M.id; g.visible = false; group.add(g);
    for (const k in K.COL) { const cg = K.COL[k].geometry(); if (!cg.attributes.position.count) continue; cg.userData.surface = k; cg.userData.area = M.id; parts.push(cg); }
    const box = new THREE.Box3(new V3(o.x - hx - .6, o.y + KILL_Y - 2, o.z - hz - .6), new V3(o.x + hx + .6, o.y + info.H + 1.5, o.z + hz + .6));
    maps[M.id] = { id: M.id, name: M.name, box, origin: o.clone(), spawns: K.spawns, monsterSpawns: K.monsterSpawns, killY: o.y + KILL_Y, height: info.H, group: g, ready: false };
    list.push(maps[M.id]); stats[M.id] = { tris: 0, draws: 0, colTris: Object.values(K.COL).reduce((a, m) => a + m.i.length / 3, 0), lamps: K.lamps.length, glows: K.glows.length, blockers: K.blockers.length, verts: K.vis.p.length / 3, ms: [performance.now() - t0, 0, 0] };
    jobs.push({ id: M.id, gen: finish(M, K, info, g, stats[M.id]) });
  }
  // the rest of one map: light, meshes. A generator: yields often, so it can be run in slices.
  function* finish(M, K, info, g, st) {
    let t = performance.now(); st.lit = 0; const B = bake(K.vis, { lamps: K.lamps, blockers: K.blockers, amb: info.amb, sky: info.sky, ao: info.ao, tint: info.tint, corner: K.o.clone().sub(new V3(40, 12, 40)) }); for (;;) { const r = B.next(); if (r.done) { st.lit = r.value; break; } yield; }
    st.ms[1] = performance.now() - t; t = performance.now(); K.vis.n.length = 0; // normals were only for the bake
    for (const geo of K.vis.chunks(K.o.x, K.o.z)) { if (!geo) { yield; continue; } const m = new THREE.Mesh(geo, solid); m.matrixAutoUpdate = false; g.add(m); st.tris += geo.index.count / 3; st.draws++; yield; }
    if (K.liq.p.length) { const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(K.liq.p, 3)); lg.setAttribute('aC', new THREE.Float32BufferAttribute(K.liq.c, 3)); lg.setIndex(K.liq.i); lg.computeBoundingSphere();
      const lm = new THREE.Mesh(lg, liqMat[M.id === 'furnace' ? 1 : 0]); lm.matrixAutoUpdate = false; g.add(lm); st.tris += lg.index.count / 3; st.draws++; }
    if (K.glows.length) { g.add(glowMesh(K.glows, time)); st.tris += K.glows.length * 2; st.draws++; }
    if (info.skyDome) { g.add(skyMesh(time)); st.draws++; }
    st.ms[2] = performance.now() - t; K.vis = K.liq = null; maps[M.id].ready = true;
  }
  if (scene) scene.add(group);
  const T = { want: null, t0: 0 }; // (numbers kept in an object: a double in a closure variable is boxed on every write)
  function run(id) { const j = jobs.find(q => q.id === id); if (j) { while (!j.gen.next().done); jobs.splice(jobs.indexOf(j), 1); } }
  function work(ms) { T.t0 = performance.now(); while (jobs.length) { const j = (T.want && jobs.find(q => q.id === T.want)) || jobs[0]; if (j.gen.next().done) { jobs.splice(jobs.indexOf(j), 1); if (j.id === T.want) T.want = null; } if (performance.now() - T.t0 > ms) break; } }
  // -> the id of the map p is in, else null
  function areaAt(p) { if (!p) return null; for (let i = 0; i < list.length; i++) if (list[i].box.containsPoint(p)) return list[i].id; return null; }
  let shown = null;
  function update(dt, headPos) {
    time.value.x = (time.value.x + dt) % 1000; const a = areaAt(headPos);
    if (jobs.length) { if (a && !maps[a].ready) run(a); else work(T.want ? budget * 2.5 : budget); }
    if (a !== shown) { shown = a; for (let i = 0; i < list.length; i++) list[i].group.visible = list[i].id === a; }
  }
  const amb = {}; for (const M of BTM_MAPS) amb[M.id] = M.amb;
  return { group, parts, maps, list, areaAt, update, looks: BTM_LOOK, amb, stats, atlas,
    prepare(id) { if (maps[id] && !maps[id].ready) T.want = id; }, ready: id => !!(maps[id] && maps[id].ready), finishAll() { while (jobs.length) run(jobs[0].id); },
    dispose() { atlas.dispose(); group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); group.removeFromParent(); } };
}
