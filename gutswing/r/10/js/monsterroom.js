// THE MONSTER ROOM. A meat-locker doorway in the Stump's wall, glowing and labelled BE THE MONSTER, takes you (blackout +
// teleport, run by main.js) into a lamp-lit cold room that sits far from every map. In there, all of Be the Monster is
// physical: three butcher-block pedestals with the monsters standing on them as statues (poke a pedestal's tag to choose),
// on the left wall the MAP VOTE board (the four Be the Monster maps) and the MODE VOTE board (one monster, two monsters,
// imposter, infection) under a countdown / result sign, one big red button on a console (START when no round is on, then
// it joins the pick or leaves it), a board with your level and the round, and switches for gore, mic and volume.
// A doorway on the back wall goes back to the Stump. The round itself (votes, roles, moving everyone) is modes.js's.
// Everything is pressed like the old menu: index fingertips (travel, fire depth, re-arm; press-and-rest on the risky keys)
// or the right-hand laser and trigger. Boards are canvases redrawn only when what they show changes.
// Walls, floor, pedestals, console and door frames are solid (colliderParts, merged into the world collider by world.addRoom).
// The room's box counts as the Stump for every rule (world.js): no monster, bomb or hit there.
import * as THREE from 'three';
import { progress as PROGRESS } from './progress.js';
import { MONSTERS as MONSTER_LIST } from './monster-list.js';
const V3 = THREE.Vector3, M4 = THREE.Matrix4;

// ---------------------------------------------------------------- where things are
// The room: far west of the Stump, where no map reaches (world bounds are x -39..64, z -101..15). Interior box below.
const O = new V3(-80, 0, 40), RX = 4.8, RZ = 6, RH = 4.4;
// The Stump doorway: 147 degrees round the Stump's wall (between the rope platform and the forest tunnel; checked clear with
// the collider), its curtain plane 7.15 m from the centre; the bark wall is 0.3 to 0.65 m behind it and the frame reaches in 0.7.
const DOOR_A = 147 * Math.PI / 180, DOOR_R = 7.15;
const OPEN_W = 1.3, OPEN_H = 2.2; // the opening of both doorways
const PED = [[-2.75, -3.05, .56], [0, -3.75, .92], [2.75, -3.05, .56]]; // pedestal centres (room local x, z) and block heights: the middle one stands taller, above the console
const LOOK_AT = [0, 2.6];                                 // the pedestals and lecterns face this point (room local x, z)
const CONSOLE_Z = 0.35, STATUS_Z = -1.25, SWITCH_Z = 2.35;
// the vote boards on the left wall (room local z of their centres; seen from the room the map board is on the left), plates
const VOTE = { mapZ: 1.32, modeZ: -1.32, y: 1.24, pw: .98, ph: .735, gap: .05 };
export const ROOM_LAYOUT = { origin: O.toArray(), half: [RX, RH, RZ], doorAngle: DOOR_A, doorDist: DOOR_R, pedestals: PED };

// pressing (the old menu's numbers, metres)
const TRAVEL = .012, FIRE = .0075, REARM = .003, TIP_R = .009, GRIP = .012, HOLD = .22, LASER = 4; // LASER: the beam only shows on a board this close (metres)
const INK = '#241010', PAPER = '#d8c49c', PAPER2 = '#bfa676', RED = '#a8140c', WET = '#d4220f', CREAM = '#fff1d6', GOLD = '#e8a33c', GREEN = '#2f5a1c';
const FAM = '"Roboto Condensed","sans-serif-condensed","Arial Narrow",Roboto,"Helvetica Neue",Impact,sans-serif';
const GORE = { goo: 'GOO', bloody: 'BLOODY', feral: 'FERAL' };
const MAP_INFO = { forest: { name: 'FOREST', place: 'GUTTERWOOD', say: 'IN THE FOREST' }, ward: { name: 'WARD', place: 'WARD NINE', say: 'IN THE WARD' } };
const CRY = { choirmaw: 'bone_rattle', knucklewright: 'knuckle_roar', tallow: 'tallow_hiss' };

// ---------------------------------------------------------------- small helpers
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texture = (c, aniso = 8) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
const font = (g, px, w = 900) => { if ('fontStretch' in g) g.fontStretch = 'condensed'; g.font = `${w} ${px}px ${FAM}`; };
// text that always fits its space, whatever condensed font the headset has
function label(g, t, x, y, px, max, col, align = 'center', w = 900) { g.save(); font(g, px, w); g.textBaseline = 'middle'; g.textAlign = align; g.fillStyle = col; const m = g.measureText(t).width, k = m > max ? max / m : 1; g.translate(x, y); g.scale(k, k < .8 ? k / .8 : 1); g.fillText(t, 0, 0); g.restore(); }
const poly = (g, p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
const rgb = (r, g, b, a) => a === undefined ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const sstep = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const up = x => String(x ?? '').toUpperCase();
const clock = s => { s = Math.max(0, Math.ceil(+s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------------------------------------------------------- the atlas: every surface of the room and the doorways
// One 1024 canvas, regions in pixels. Drawn once with plain 2D calls.
const AT = 1024, REG = {
  tile: [0, 0, 512, 512], wood: [512, 0, 512, 256], steel: [512, 256, 256, 256], grain: [768, 256, 256, 256],
  floor: [0, 512, 512, 512], grate: [512, 512, 256, 256], enamel: [768, 512, 256, 256], bone: [512, 768, 256, 256], meat: [768, 768, 248, 248], white: [1016, 1016, 8, 8],
};
function drawAtlas(c) {
  const g = c.getContext('2d'), R = rng(11); g.fillStyle = '#7a6a5a'; g.fillRect(0, 0, AT, AT);
  // glazed oxblood tiles, 4 x 4 (the old panel's wall), grime low down and the odd crack
  { const [X, Y] = REG.tile, T = 128; g.fillStyle = '#1c0c0a'; g.fillRect(X, Y, 512, 512);
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) { const x = X + q * T, y = Y + r * T, v = R(); g.fillStyle = rgb(84 + v * 20, 40 + v * 10, 33 + v * 8); g.fillRect(x + 4, y + 4, T - 8, T - 8);
      g.fillStyle = rgb(58 + v * 14, 26 + v * 6, 22 + v * 5); g.fillRect(x + 4, y + T * .55, T - 8, T * .45 - 4); g.fillStyle = 'rgba(255,214,180,.16)'; g.fillRect(x + 4, y + 4, T - 8, 4); g.fillRect(x + 4, y + 4, 4, T - 8);
      g.fillStyle = 'rgba(0,0,0,.38)'; g.fillRect(x + 4, y + T - 9, T - 8, 5); g.fillStyle = 'rgba(255,230,210,.09)'; g.fillRect(x + 14, y + 12, T * .35, 6);
      if (R() < .22) { g.strokeStyle = 'rgba(8,3,2,.7)'; g.lineWidth = 2; g.beginPath(); let a = x + 12 + R() * 90, b = y + 5; g.moveTo(a, b); while (b < y + T - 8) { a += (R() - .5) * 26; b += 12 + R() * 16; g.lineTo(a, b); } g.stroke(); } }
    for (let i = 0; i < 7; i++) { const x = X + 20 + R() * 470, l = 30 + R() * 130, w = 3 + R() * 7; g.fillStyle = 'rgba(96,10,6,.55)'; g.fillRect(x, Y + 10 + R() * 200, w, l); g.beginPath(); g.arc(x + w / 2, Y + 210 + l * .6, w * .8, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(30,14,10,.35)'; g.fillRect(X, Y + 430, 512, 82); }
  // wood: four horizontal boards a region, butt joints at random, grain streaks and nail heads
  { const [X, Y] = REG.wood; for (let b = 0; b < 4; b++) { const y = Y + b * 64; let x = X; while (x < X + 512) { const w = Math.min(X + 512 - x, 120 + R() * 260), v = R(); g.fillStyle = rgb(92 + v * 30, 58 + v * 18, 34 + v * 10); g.fillRect(x, y, w, 64);
      for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(${R() < .5 ? '40,22,12' : '150,104,62'},${.18 + R() * .2})`; g.fillRect(x + 2, y + 4 + R() * 56, w - 4, 1 + R() * 2.5); }
      g.fillStyle = 'rgba(20,10,6,.8)'; g.fillRect(x, y, 3, 64); g.fillStyle = '#2a1a12'; g.fillRect(x + 8, y + 10, 5, 5); g.fillRect(x + 8, y + 48, 5, 5); x += w; }
      g.fillStyle = 'rgba(14,7,4,.85)'; g.fillRect(X, y, 512, 4); g.fillStyle = 'rgba(255,220,170,.10)'; g.fillRect(X, y + 4, 512, 3); } }
  // steel: a riveted plate, cold grey with rust coming through
  { const [X, Y] = REG.steel; g.fillStyle = '#6c6760'; g.fillRect(X, Y, 256, 256); for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${R() < .6 ? '120,52,24' : '190,180,165'},${R() * .22})`; g.fillRect(X + R() * 250, Y + R() * 250, 2 + R() * 18, 1 + R() * 4); }
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(112,44,18,.35)'; g.beginPath(); g.ellipse(X + R() * 256, Y + R() * 256, 10 + R() * 30, 6 + R() * 18, R() * 3, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(X, Y, 256, 5); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(X, Y + 250, 256, 6); g.fillRect(X + 250, Y, 6, 256);
    for (let k = 0; k < 8; k++) for (const [x, y] of [[14 + k * 32, 14], [14 + k * 32, 242], [14, 14 + k * 32], [242, 14 + k * 32]]) { g.fillStyle = '#3e3a35'; g.beginPath(); g.arc(X + x, Y + y + 1, 6, 0, 7); g.fill(); g.fillStyle = '#a49e94'; g.beginPath(); g.arc(X + x - 1, Y + y - 1, 4, 0, 7); g.fill(); } }
  // butcher-block end grain: strips of glued rings, knife scars, a stain
  { const [X, Y] = REG.grain; for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++) { const x = X + s * 64, y = Y + t * 64, v = R(); g.fillStyle = rgb(150 + v * 30, 104 + v * 20, 62 + v * 14); g.fillRect(x, y, 64, 64);
      const cx = x + (R() < .5 ? -10 : 74), cy = y + R() * 64; for (let r = 80; r > 6; r -= 7 + R() * 5) { g.strokeStyle = `rgba(92,56,28,${.25 + R() * .2})`; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); } g.fillStyle = 'rgba(40,20,10,.5)'; g.fillRect(x, y, 2, 64); g.fillRect(x, y, 64, 2); }
    for (let i = 0; i < 26; i++) { g.strokeStyle = 'rgba(60,30,16,.45)'; g.lineWidth = 1.5; g.beginPath(); const x = X + R() * 256, y = Y + R() * 256, a = R() * 3; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40); g.stroke(); }
    g.fillStyle = 'rgba(110,14,8,.45)'; g.beginPath(); g.ellipse(X + 150, Y + 110, 56, 34, .5, 0, 7); g.fill(); }
  // floor: worn concrete, drain stains, scuffs
  { const [X, Y] = REG.floor; g.fillStyle = '#5a534c'; g.fillRect(X, Y, 512, 512); for (let i = 0; i < 1400; i++) { const v = R(); g.fillStyle = `rgba(${v < .5 ? '30,26,22' : '140,130,118'},${R() * .16})`; g.fillRect(X + R() * 508, Y + R() * 508, 1 + R() * 5, 1 + R() * 5); }
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${R() < .4 ? '86,16,10' : '34,28,24'},${.08 + R() * .1})`; g.beginPath(); g.ellipse(X + R() * 512, Y + R() * 512, 20 + R() * 60, 14 + R() * 40, R() * 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(20,16,14,.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(X, Y + 256); g.lineTo(X + 512, Y + 256); g.moveTo(X + 256, Y); g.lineTo(X + 256, Y + 512); g.stroke(); }
  // drain grate
  { const [X, Y] = REG.grate; g.fillStyle = '#4f4a44'; g.fillRect(X, Y, 256, 256); g.fillStyle = '#0b0605'; for (let i = 0; i < 9; i++) g.fillRect(X + 28, Y + 24 + i * 24, 200, 11); g.fillStyle = 'rgba(120,20,10,.45)'; g.fillRect(X + 28, Y + 140, 200, 80); g.strokeStyle = '#2b2622'; g.lineWidth = 10; g.strokeRect(X + 8, Y + 8, 240, 240); }
  // red enamel with chips, a cream pinstripe
  { const [X, Y] = REG.enamel; g.fillStyle = '#8f140c'; g.fillRect(X, Y, 256, 256); g.fillStyle = 'rgba(255,170,140,.12)'; g.fillRect(X, Y, 256, 60); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${R() < .5 ? '40,30,26' : '90,80,70'},.7)`; g.beginPath(); g.ellipse(X + R() * 256, Y + R() * 256, 2 + R() * 7, 1 + R() * 4, R() * 3, 0, 7); g.fill(); }
    g.fillStyle = '#e6d3ab'; g.fillRect(X, Y + 20, 256, 6); g.fillRect(X, Y + 230, 256, 6); }
  // bone plaster
  { const [X, Y] = REG.bone; g.fillStyle = '#c8b894'; g.fillRect(X, Y, 256, 256); for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${R() < .5 ? '110,92,60' : '240,230,205'},${R() * .2})`; g.fillRect(X + R() * 254, Y + R() * 254, 2 + R() * 10, 1 + R() * 3); } }
  // meat: wet red with fat marbling
  { const [X, Y] = REG.meat; g.fillStyle = '#7a120c'; g.fillRect(X, Y, 248, 248); for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(232,200,160,${.25 + R() * .35})`; g.lineWidth = 2 + R() * 5; g.beginPath(); let x = X + R() * 248, y = Y + R() * 248; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - .5) * 60; y += (R() - .5) * 60; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(${R() < .5 ? '40,2,2' : '200,40,30'},${R() * .3})`; g.beginPath(); g.arc(X + R() * 248, Y + R() * 248, 4 + R() * 16, 0, 7); g.fill(); } }
  g.fillStyle = '#fff'; g.fillRect(...REG.white);
}

// ---------------------------------------------------------------- geometry
// A mesher: positions, normals, atlas uvs and colours (tint, light is baked later). Shapes are built in a local frame (this.m).
class Mesher {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.m = new M4(); this.nm = new THREE.Matrix3(); this._a = new V3(); this._b = new V3(); this.glow = []; }
  // vertices added inside fn are lamps and lit signs: bake() leaves their colour alone
  shine(fn) { const a = this.p.length / 3; fn(this); this.glow.push([a, this.p.length / 3]); }
  at(m) { this.m.copy(m); this.nm.getNormalMatrix(m); return this; }
  vert(x, y, z, nx, ny, nz, u, v, t) { const a = this._a.set(x, y, z).applyMatrix4(this.m), b = this._b.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); this.p.push(a.x, a.y, a.z); this.n.push(b.x, b.y, b.z); this.u.push(u, v); this.c.push(t[0], t[1], t[2]); return this.p.length / 3 - 1; }
  // o + s*U + t*V, s, t in 0..1, front = U x V. The region repeats su x sv times (cells split where it repeats) and cells are at least nu x nv.
  quad(o, U, V, reg = 'white', su = 1, sv = 1, tint = W1, nu = 1, nv = 1) {
    const n = new V3().crossVectors(new V3(...U), new V3(...V)).normalize(), R = REG[reg], cuts = (rep, sub) => { const s = new Set([0, 1]); for (let k = 1; k < rep - 1e-6; k++) s.add(k / rep); for (let k = 1; k < sub; k++) s.add(k / sub); return [...s].sort((a, b) => a - b); };
    const A = cuts(su, nu), B = cuts(sv, nv), uv = (s, t, fs, ft) => { const lu = s * su - fs, lv = t * sv - ft; return [(R[0] + 1.5 + lu * (R[2] - 3)) / AT, 1 - (R[1] + 1.5 + (1 - lv) * (R[3] - 3)) / AT]; };
    for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < A.length - 1; i++) {
      const s0 = A[i], s1 = A[i + 1], t0 = B[j], t1 = B[j + 1], fs = Math.floor((s0 + s1) / 2 * su), ft = Math.floor((t0 + t1) / 2 * sv), k = [];
      for (const [s, t] of [[s0, t0], [s1, t0], [s1, t1], [s0, t1]]) k.push(this.vert(o[0] + s * U[0] + t * V[0], o[1] + s * U[1] + t * V[1], o[2] + s * U[2] + t * V[2], n.x, n.y, n.z, ...uv(s, t, fs, ft), tint));
      this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
    }
  }
  // box centred at (x,y,z), sizes w,h,d; faces outward (or inward). per: metres one region covers. skip: faces to leave out ('+y-z')
  box(x, y, z, w, h, d, reg = 'steel', per = .5, tint = W1, { inward = false, skip = '', top } = {}) {
    const hw = w / 2, hh = h / 2, hd = d / 2, F = [
      ['+x', [x + hw, y - hh, z + hd], [0, 0, -d], [0, h, 0], d, h], ['-x', [x - hw, y - hh, z - hd], [0, 0, d], [0, h, 0], d, h],
      ['+y', [x - hw, y + hh, z + hd], [w, 0, 0], [0, 0, -d], w, d], ['-y', [x - hw, y - hh, z - hd], [w, 0, 0], [0, 0, d], w, d],
      ['+z', [x - hw, y - hh, z + hd], [w, 0, 0], [0, h, 0], w, h], ['-z', [x + hw, y - hh, z - hd], [-w, 0, 0], [0, h, 0], w, h]];
    for (const [k, o, U, V, a, b] of F) { if (skip.includes(k)) continue; const r = k === '+y' && top ? top : reg;
      if (inward) this.quad([o[0] + U[0], o[1] + U[1], o[2] + U[2]], U.map(q => -q), V, r, a / per, b / per, tint); else this.quad(o, U, V, r, Math.max(1, a / per), Math.max(1, b / per), tint); }
  }
  // upright prism / cylinder round (x,z) from y0 to y1, radius r (or [r0, r1]); cap: region on top (a disc), or false
  prism(x, z, r, y0, y1, sides, reg = 'steel', per = .5, tint = W1, cap = 'steel', rot = 0) {
    const [r0, r1] = Array.isArray(r) ? r : [r, r], R = REG[reg], circ = 2 * Math.PI * Math.max(r0, r1), su = Math.max(1, Math.round(circ / per));
    for (let k = 0; k < sides; k++) { const a0 = rot + k / sides * Math.PI * 2, a1 = rot + (k + 1) / sides * Math.PI * 2, am = (a0 + a1) / 2, dn = (r0 - r1) / (y1 - y0), nx = Math.sin(am), nz = Math.cos(am), nl = Math.hypot(1, dn);
      const uA = ((k / sides * su) % 1), uB = uA + su / sides, fl = Math.floor(uA); const U0 = (R[0] + 1.5 + (uA - fl) * (R[2] - 3)) / AT, U1 = (R[0] + 1.5 + Math.min(1, uB - fl) * (R[2] - 3)) / AT, V0 = 1 - (R[1] + R[3] - 1.5) / AT, V1 = 1 - (R[1] + 1.5 + Math.max(0, 1 - (y1 - y0) / per) * (R[3] - 3)) / AT;
      const q = [this.vert(x + Math.sin(a0) * r0, y0, z + Math.cos(a0) * r0, nx / nl, dn / nl, nz / nl, U0, V0, tint), this.vert(x + Math.sin(a1) * r0, y0, z + Math.cos(a1) * r0, nx / nl, dn / nl, nz / nl, U1, V0, tint),
        this.vert(x + Math.sin(a1) * r1, y1, z + Math.cos(a1) * r1, nx / nl, dn / nl, nz / nl, U1, V1, tint), this.vert(x + Math.sin(a0) * r1, y1, z + Math.cos(a0) * r1, nx / nl, dn / nl, nz / nl, U0, V1, tint)];
      this.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
    if (cap) { const C = REG[cap], cu = (C[0] + C[2] / 2) / AT, cv = 1 - (C[1] + C[3] / 2) / AT, c0 = this.vert(x, y1, z, 0, 1, 0, cu, cv, tint);
      for (let k = 0; k <= sides; k++) { const a = rot + k / sides * Math.PI * 2; this.vert(x + Math.sin(a) * r1, y1, z + Math.cos(a) * r1, 0, 1, 0, cu + Math.sin(a) * (C[2] / 2 - 2) / AT, cv + Math.cos(a) * (C[3] / 2 - 2) / AT, tint); }
      for (let k = 0; k < sides; k++) this.i.push(c0, c0 + 1 + k, c0 + 2 + k); }
  }
  // a lathe: profile [[r, y], ...] bottom to top, turned round (x, z); smooth normals
  lathe(x, y, z, prof, sides, reg = 'steel', tint = W1, sx = 1, sz = 1) {
    const R = REG[reg], base = this.p.length / 3;
    for (let j = 0; j < prof.length; j++) { const [r, py] = prof[j], a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)], dr = b[0] - a[0], dy = b[1] - a[1];
      for (let k = 0; k <= sides; k++) { const t = k / sides * Math.PI * 2, s = Math.sin(t), c = Math.cos(t); this.vert(x + s * r * sx, y + py, z + c * r * sz, s * dy, -dr, c * dy, (R[0] + 1.5 + k / sides * (R[2] - 3)) / AT, 1 - (R[1] + 1.5 + (1 - j / (prof.length - 1)) * (R[3] - 3)) / AT, tint); } }
    for (let j = 0; j < prof.length - 1; j++) for (let k = 0; k < sides; k++) { const a = base + j * (sides + 1) + k, b = a + 1, c = a + sides + 1, d = c + 1; this.i.push(a, b, d, a, d, c); }
  }
  geometry(color = true) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (color) { g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); }
    g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}
const W1 = [1, 1, 1];
// A frame: rotation about y by yaw, then placed at (x, y, z).
const frame = (x, y, z, yaw = 0, pitch = 0) => new M4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), new V3(1, 1, 1));

// Bakes light into vertex colours: colour = tint x light(p, n). lamps: [{p, c:[r,g,b], i, r}]; amb: [r,g,b]; ao(p, n) -> 0..1
function bake(ms, lamps, amb, ao) {
  const p = new V3(), n = new V3(), d = new V3(), skip = new Uint8Array(ms.p.length / 3); for (const [a, b] of ms.glow) skip.fill(1, a, b);
  for (let v = 0; v < ms.p.length / 3; v++) {
    if (skip[v]) continue; p.fromArray(ms.p, v * 3); n.fromArray(ms.n, v * 3); let r = amb[0], g = amb[1], b = amb[2];
    const sky = .5 + .5 * n.y; r += .05 * sky; g += .035 * sky; b += .03 * sky;
    for (const L of lamps) { d.subVectors(L.p, p); const l = d.length(), k = Math.max(0, n.dot(d) / l), f = L.i * Math.pow(k, .85) / (1 + (l / L.r) * (l / L.r)); r += L.c[0] * f; g += L.c[1] * f; b += L.c[2] * f; }
    const o = ao ? ao(p, n) : 1; ms.c[v * 3] *= r * o; ms.c[v * 3 + 1] *= g * o; ms.c[v * 3 + 2] *= b * o;
  }
}

// One doorway, local frame: x across, y up, z out of the wall. The curtain hangs at z = 0; the alcove's back is 0.25 behind it.
// Adds the frame, sign board and threshold to `vis`, the solid parts to `col`, and returns the local boxes that matter.
function doorway(vis, col, m, signReg) {
  vis.at(m); col.at(m);
  const hw = OPEN_W / 2, post = .26, top = OPEN_H, lint = .34, back = -.7, front = .22, D = front - back, zc = (front + back) / 2, steel = [.92, .9, .88], dark = [.35, .3, .28], red = [1, .9, .85];
  for (const s of [-1, 1]) { // posts: steel-clad, with a red enamel strip on the inside edge
    const x = s * (hw + post / 2); vis.box(x, (top + lint) / 2, zc, post, top + lint, D, 'steel', .5, steel, { skip: '-z' + (s > 0 ? '-x' : '+x') }); col.box(x, (top + lint) / 2, zc, post, top + lint, D);
    vis.quad([s * hw + (s > 0 ? 0 : 0), 0, s > 0 ? back : front], [0, 0, s > 0 ? D : -D], [0, top, 0], 'enamel', 1, top / .5, red); // the reveal the curtain hangs in
  }
  vis.box(0, top + lint / 2, zc, OPEN_W + post * 2 + .04, lint, D + .02, 'steel', .5, steel, { skip: '-z-y' }); col.box(0, top + lint / 2, zc, OPEN_W + post * 2 + .04, lint, D + .02);
  vis.quad([-hw, top, back], [OPEN_W, 0, 0], [0, 0, front - back], 'steel', 2, 1, dark); // soffit
  // rivet band and a hazard strip under the sign
  vis.box(0, top + lint + .035, front - .06, OPEN_W + post * 2 + .12, .07, .14, 'enamel', .5, red); col.box(0, top + lint + .035, front - .06, OPEN_W + post * 2 + .12, .07, .14);
  // back of the alcove (dark: the curtain covers it) and the threshold plate you step over
  vis.quad([-hw, 0, -.25], [OPEN_W, 0, 0], [0, top, 0], 'steel', 2, 4, [.12, .08, .07]); col.quad([-hw, 0, -.25], [OPEN_W, 0, 0], [0, top, 0]);
  vis.box(0, .02, (front - .25) / 2 + .02, OPEN_W + post * 2, .05, front + .25 + .18, 'grate', .6, [.8, .78, .76]); col.box(0, .02, (front - .25) / 2 + .02, OPEN_W + post * 2, .05, front + .25 + .18);
  // the sign: a steel board on two chains, lettering on its own canvas (see signs)
  vis.box(0, top + lint + .33, front - .02, 1.74, .42, .05, 'steel', .5, steel);
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) vis.box(s * .72, top + lint + .58 + k * .07, front - .02, .018, .055, .018, 'steel', .5, [.7, .68, .66]);
  return { sign: [0, top + lint + .33, front + .012, 1.62, .316], signReg };
}

// ---------------------------------------------------------------- canvases: UI boards
const slabGeo = (w, h, d, uvRect, canvasW, canvasH, white) => { // a thin panel: the front shows uvRect of a canvas, sides are a white texel
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, [x0, y0, x1, y1] = uvRect;
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; if (f === 4) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / canvasW, 1 - (y0 + (1 - uv.getY(i)) * (y1 - y0)) / canvasH); else uv.setXY(i, white[0], white[1]); }
  const c = []; for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const s = f === 4 ? 1 : f === 2 ? .78 : .52; c.push(s, s, s); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.translate(0, 0, -d / 2); return g; // front face at z = 0
};
function paperTag(g, x, y, w, h, seed) { // butcher's tag paper, as on the old cards
  const R = rng(seed), l = g.createLinearGradient(x, y, x + w * .2, y + h); l.addColorStop(0, '#e4d3ac'); l.addColorStop(.5, PAPER); l.addColorStop(1, PAPER2); g.fillStyle = l; g.fillRect(x, y, w, h);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${R() < .5 ? '90,60,30' : '255,246,220'},${R() * .16})`; g.fillRect(x + R() * w, y + R() * h, 1 + R() * 9, 1 + R()); }
}
function stamp(g, x, y, r, w, h, fill, edge, lines) { g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = fill; poly(g, [[-w / 2 + 4, -h / 2], [w / 2, -h / 2 - 4], [w / 2 + 4, h / 2], [-w / 2, h / 2 + 4]]); g.fill(); g.strokeStyle = edge; g.lineWidth = 4; poly(g, [[-w / 2 + 14, -h / 2 + 10], [w / 2 - 10, -h / 2 + 6], [w / 2 - 6, h / 2 - 10], [-w / 2 + 10, h / 2 - 6]]); g.stroke(); for (const [t, dy, px, col] of lines) label(g, t, 0, dy, px, w - 44, col); g.restore(); }
// pedestal tag: one of three rows of a 1024 x 1024 canvas (rows 336 px apart, 330 tall)
const TAG_PX = [1024, 330], TAG_ROW = 336;
function drawTag(g, row, m, st) {
  const [w, h] = TAG_PX, y = row * TAG_ROW; g.save(); g.translate(0, y); g.clearRect(0, 0, w, h); paperTag(g, 0, 0, w, h, 40 + row);
  if (st.sel) { g.strokeStyle = RED; g.lineWidth = 18; g.strokeRect(9, 9, w - 18, h - 18); }
  g.fillStyle = '#7d4f25'; g.beginPath(); g.arc(58, h / 2, 30, 0, 7); g.fill(); g.fillStyle = '#130706'; g.beginPath(); g.arc(58, h / 2, 16, 0, 7); g.fill(); // eyelet
  label(g, up(m.name || m.id), 112, 92, 118, 578, st.locked ? '#6d5236' : RED, 'left');
  label(g, up(m.power || ''), 114, 178, 46, 578, '#5a1a10', 'left', 800);
  g.fillStyle = INK; g.fillRect(112, 222, 250, 76); label(g, 'LEVEL ' + st.need, 237, 261, 56, 230, '#f0dfb9');
  label(g, st.locked ? 'LOCKED' : 'UNLOCKED', 380, 261, 56, 300, st.locked ? RED : GREEN, 'left', 900);
  if (st.you) stamp(g, 866, 165, -.08, 272, 150, 'rgba(168,20,12,.94)', CREAM, [['THIS IS', -26, 46, CREAM], ['YOU', 30, 70, CREAM]]);
  else if (st.pick) stamp(g, 866, 165, .05, 272, 150, 'rgba(36,16,16,.92)', GOLD, [['IN THE', -26, 46, '#f0dfb9'], ['PICK', 30, 70, '#f0dfb9']]);
  else if (st.locked) stamp(g, 866, 165, -.06, 272, 150, 'rgba(20,9,7,.93)', '#b8a17a', [['REACH', -28, 46, '#efe0bc'], ['LEVEL ' + st.need, 30, 62, GOLD]]);
  else if (st.sel) stamp(g, 866, 165, -.05, 272, 150, 'rgba(168,20,12,.94)', CREAM, [['CHOSEN', 0, 70, CREAM]]);
  else label(g, 'PRESS TO CHOOSE', 866, 165, 40, 260, '#6b5236', 'center', 800);
  g.restore();
}
// ---------------------------------------------------------------- the vote boards (update 10)
// Each board is one 1024 x 880 canvas: a title strip (112 px) over four 512 x 384 plates, two by two. Plates are pressed
// like every other key here. MAP VOTE: the four Be the Monster maps, each with a little picture of the place. MODE VOTE:
// the four modes. A plate shows its name, a line about it, the votes (tally marks and a number) and YOUR VOTE on yours;
// once its vote is closed the winner is stamped and the rest go dark.
const VB = { w: 1024, h: 880, title: 112, pw: 512, ph: 384 };
export const VOTE_MAPS = [{ id: 'killfloor', name: 'THE KILL FLOOR', blurb: 'Hooks, rails and catwalks' }, { id: 'drain', name: 'THE DRAIN', blurb: 'Pipes, channels and grates' }, { id: 'boneyard', name: 'BONEYARD', blurb: 'Dead trees and ribcages in the fog' }, { id: 'furnace', name: 'THE FURNACE', blurb: 'Chains, vats and the glow' }];
export const VOTE_MODES = [{ id: 'one', name: 'ONE MONSTER', blurb: 'One monster hunts everybody' }, { id: 'two', name: 'TWO MONSTERS', blurb: 'Two monsters hunt together. 3+ players' }, { id: 'imposter', name: 'IMPOSTER', blurb: 'One of you is secretly a killer' }, { id: 'infection', name: 'INFECTION', blurb: 'Whoever gets caught rises as a monster' }];
// which picture a map gets: by its id, else by words in its name, else by its place on the board
const PIC_WORDS = [['killfloor', /KILL|SLAUGHT|HOOK|MEAT|ABATT|BUTCH/], ['drain', /DRAIN|SEWER|PIPE|GUTTER|CULVERT|SLUICE/], ['boneyard', /BONE|GRAVE|YARD|RIB|CRYPT|TOMB|FOG/], ['furnace', /FURNACE|FOUNDRY|FORGE|SMELT|KILN|BOIL|VAT/]];
export function picFor(m, i) { const id = String(m && m.id || '').toLowerCase(), nm = up(m && m.name); for (const [k] of PIC_WORDS) if (id === k) return k; for (const [k, re] of PIC_WORDS) if (re.test(nm) || re.test(up(id))) return k; return PIC_WORDS[i % 4][0]; }
function mapPic(g, kind, x, y, w, h, R) { // a small grim picture of the place, w x h at (x, y)
  const sky = (a, b) => { const s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, a); s.addColorStop(1, b); g.fillStyle = s; g.fillRect(x, y, w, h); };
  const X = f => x + f * w, Y = f => y + f * h;
  if (kind === 'killfloor') { // a rail under the roof, hooks, three carcasses, a catwalk rail, blood on the floor
    sky('#2a0c09', '#4a1a12'); g.fillStyle = 'rgba(255,200,140,.10)'; poly(g, [[X(.42), Y(0)], [X(.58), Y(0)], [X(.78), Y(.86)], [X(.22), Y(.86)]]); g.fill(); // lamp cone
    g.fillStyle = '#150706'; g.fillRect(x, Y(.80), w, h * .2); g.fillStyle = '#0c0404'; g.fillRect(x, Y(.08), w, 9);
    g.fillStyle = '#0a0303'; for (let k = 0; k < 6; k++) g.fillRect(X(.05 + k * .18), Y(.08), 5, 18); // rail hangers
    for (let k = 0; k < 3; k++) { const cx = X(.2 + k * .3), top = Y(.13), s = .9 + R() * .25; g.strokeStyle = '#8c8680'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, Y(.08) + 9); g.lineTo(cx, top + 8); g.stroke();
      g.beginPath(); g.arc(cx + 6, top + 14, 7, Math.PI, Math.PI * 2.6); g.stroke(); // the hook
      const mh = h * .56 * s, mw = w * .11 * s; g.fillStyle = '#7a120c'; g.beginPath(); g.ellipse(cx, top + 22 + mh / 2, mw / 2, mh / 2, 0, 0, 7); g.fill();
      g.fillStyle = '#4e0a07'; g.beginPath(); g.ellipse(cx + mw * .12, top + 22 + mh * .55, mw * .3, mh * .38, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(232,200,160,.55)'; g.lineWidth = 2; for (let r = 0; r < 5; r++) { const yy = top + 30 + mh * (.18 + r * .13); g.beginPath(); g.moveTo(cx - mw * .34, yy); g.quadraticCurveTo(cx, yy + 5, cx + mw * .34, yy); g.stroke(); } // ribs
      g.fillStyle = 'rgba(140,10,6,.8)'; g.fillRect(cx - 2, top + 22 + mh, 4, 12 + R() * 20); }
    g.strokeStyle = '#2b1a16'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, Y(.62)); g.lineTo(x + w, Y(.62)); g.stroke(); for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(X(k / 8), Y(.62)); g.lineTo(X(k / 8), Y(.80)); g.stroke(); } // catwalk rail
    g.fillStyle = 'rgba(150,12,8,.75)'; g.beginPath(); g.ellipse(X(.5), Y(.9), w * .3, h * .05, 0, 0, 7); g.fill(); g.fillStyle = '#0b0303'; g.fillRect(X(.44), Y(.87), w * .12, 6); }
  else if (kind === 'drain') { // a round tunnel going away, water down the middle, pipes on the walls, a grate
    sky('#0a110d', '#17221a'); const cx = X(.5), cy = Y(.50);
    for (let k = 0; k < 6; k++) { const t = k / 6, rx = w * (.60 - t * .46), ry = h * (.78 - t * .58); g.strokeStyle = `rgba(${60 - k * 6},${82 - k * 8},${62 - k * 6},1)`; g.lineWidth = 14 - k * 2; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.stroke(); }
    g.fillStyle = '#020403'; g.beginPath(); g.ellipse(cx, cy, w * .10, h * .14, 0, 0, 7); g.fill();
    g.fillStyle = '#26402c'; poly(g, [[cx - w * .06, cy + h * .12], [cx + w * .06, cy + h * .12], [X(.78), y + h], [X(.22), y + h]]); g.fill(); // the channel
    g.strokeStyle = 'rgba(160,230,170,.35)'; g.lineWidth = 2; for (let k = 0; k < 5; k++) { const yy = cy + h * (.18 + k * .07); g.beginPath(); g.moveTo(cx - w * (.05 + k * .04), yy); g.lineTo(cx + w * (.03 + k * .04), yy); g.stroke(); }
    g.strokeStyle = '#4a4238'; g.lineWidth = 9; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * w * .56, Y(.05)); g.lineTo(cx + s * w * .12, cy - h * .06); g.stroke(); } g.lineWidth = 5; g.strokeStyle = '#6a3a1c'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * w * .58, Y(.32)); g.lineTo(cx + s * w * .12, cy + h * .02); g.stroke(); }
    g.fillStyle = '#0b0d0b'; for (let k = 0; k < 6; k++) g.fillRect(X(.06), Y(.62 + k * .055), w * .16, 4); g.strokeStyle = '#2f302c'; g.lineWidth = 3; g.strokeRect(X(.06), Y(.60), w * .16, h * .34);
    g.fillStyle = 'rgba(120,14,8,.6)'; g.beginPath(); g.ellipse(X(.62), Y(.93), w * .09, h * .03, 0, 0, 7); g.fill(); for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(170,230,180,.5)'; g.fillRect(X(.3 + R() * .4), Y(.1 + R() * .2), 2, 7); } }
  else if (kind === 'boneyard') { // fog, a white moon, dead trees, a huge ribcage arching out of the ground
    sky('#1a2026', '#3a3a3c'); g.fillStyle = '#d8d8cf'; g.beginPath(); g.arc(X(.80), Y(.22), h * .11, 0, 7); g.fill(); g.fillStyle = 'rgba(210,215,215,.14)'; g.beginPath(); g.arc(X(.80), Y(.22), h * .22, 0, 7); g.fill();
    g.fillStyle = '#0c0b0b'; g.lineCap = 'round'; g.strokeStyle = '#0c0b0b';
    for (let k = 0; k < 5; k++) { const tx = X(.04 + k * .23 + R() * .04), th = h * (.40 + R() * .35), tw = 6 + R() * 6; poly(g, [[tx, Y(.86)], [tx + tw, Y(.86)], [tx + tw * .6, Y(.86) - th], [tx + tw * .4, Y(.86) - th]]); g.fill();
      for (let b = 0; b < 3; b++) { const y0 = Y(.86) - th * (.5 + b * .16), d = b % 2 ? 1 : -1, l = 14 + R() * 22; g.lineWidth = 4 - b; g.beginPath(); g.moveTo(tx + tw / 2, y0); g.lineTo(tx + tw / 2 + d * l, y0 - l * .8); g.stroke(); } }
    g.strokeStyle = '#d9cfb4'; g.lineCap = 'round'; const bx = X(.50), by = Y(.86); g.lineWidth = 8; g.beginPath(); g.moveTo(X(.24), by - 8); g.lineTo(X(.76), by - 8); g.stroke(); // the spine
    for (let k = 0; k < 6; k++) { const t = (k - 2.5) / 2.5, px = bx + t * w * .24, rh = h * (.56 - Math.abs(t) * .18); for (const s of [-1, 1]) { g.lineWidth = 7 - Math.abs(t) * 2.5; g.beginPath(); g.moveTo(px + s * 3, by - 8); g.quadraticCurveTo(px + s * w * .085, by - rh * .75, px + s * w * .012, by - rh); g.stroke(); } } // a ribcage arching out of the dirt
    g.fillStyle = 'rgba(190,195,195,.28)'; g.fillRect(x, Y(.74), w, h * .12); g.fillStyle = '#151514'; g.fillRect(x, Y(.86), w, h * .14); g.fillStyle = '#9a9384'; g.beginPath(); g.arc(X(.14), Y(.88), 9, 0, 7); g.fill(); g.fillRect(X(.14) - 9, Y(.88), 18, 10); } // a skull in the dirt
  else if (kind === 'furnace') { // black iron, a glow from below, chains, two vats of something molten, sparks
    sky('#0c0605', '#2a1006'); g.fillStyle = 'rgba(255,120,30,.22)'; g.beginPath(); g.ellipse(X(.5), Y(1), w * .55, h * .5, 0, 0, 7); g.fill();
    g.strokeStyle = '#1e1714'; g.lineWidth = 3; for (let k = 0; k < 4; k++) { const cx = X(.12 + k * .26); for (let j = 0; j < 9; j++) { g.beginPath(); g.ellipse(cx, Y(.02 + j * .06), 4, 7, 0, 0, 7); g.stroke(); } }
    for (const [vx, vw] of [[.30, .30], [.70, .26]]) { const cx = X(vx), top = Y(.50), ww = w * vw; g.fillStyle = '#1a1210'; poly(g, [[cx - ww / 2, top], [cx + ww / 2, top], [cx + ww * .42, Y(.92)], [cx - ww * .42, Y(.92)]]); g.fill();
      g.fillStyle = '#ff8a1e'; g.beginPath(); g.ellipse(cx, top, ww / 2, h * .05, 0, 0, 7); g.fill(); g.fillStyle = '#ffd25a'; g.beginPath(); g.ellipse(cx, top, ww * .3, h * .025, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,140,40,.35)'; g.beginPath(); g.ellipse(cx, top - 8, ww * .6, h * .12, 0, 0, 7); g.fill(); g.strokeStyle = '#3a2a22'; g.lineWidth = 3; for (let r = 0; r < 3; r++) { g.beginPath(); g.moveTo(cx - ww * .46, top + h * (.1 + r * .1)); g.lineTo(cx + ww * .46, top + h * (.1 + r * .1)); g.stroke(); } }
    g.fillStyle = '#0a0605'; g.fillRect(x, Y(.92), w, h * .08); for (let k = 0; k < 14; k++) { g.fillStyle = R() < .5 ? '#ffb040' : '#ff6a1a'; g.fillRect(X(.15 + R() * .7), Y(.08 + R() * .4), 3, 3); } }
  else { sky('#1a0a08', '#2e120c'); label(g, '?', X(.5), Y(.5), h * .7, w, '#8a2a18'); }
}
// silhouettes for the mode plates: an ape (round head, knuckles down) and a monster (tall, spiked, jaw)
function apeShape(g, cx, by, s, col, eyes) {
  g.fillStyle = col; g.beginPath(); g.ellipse(cx, by - 38 * s, 30 * s, 34 * s, 0, 0, 7); g.fill(); g.beginPath(); g.arc(cx, by - 86 * s, 20 * s, 0, 7); g.fill();
  for (const d of [-1, 1]) { poly(g, [[cx + d * 22 * s, by - 62 * s], [cx + d * 40 * s, by - 50 * s], [cx + d * 44 * s, by], [cx + d * 30 * s, by], [cx + d * 26 * s, by - 34 * s]]); g.fill(); }
  g.fillStyle = eyes || '#2a1410'; for (const d of [-1, 1]) { g.beginPath(); g.arc(cx + d * 7 * s, by - 88 * s, (eyes ? 4.2 : 3) * s, 0, 7); g.fill(); }
  if (eyes === '#ff2a14') { g.fillStyle = 'rgba(255,40,20,.35)'; for (const d of [-1, 1]) { g.beginPath(); g.arc(cx + d * 7 * s, by - 88 * s, 10 * s, 0, 7); g.fill(); } }
}
function monShape(g, cx, by, s, col, eye) {
  g.fillStyle = col; poly(g, [[cx - 36 * s, by], [cx - 30 * s, by - 70 * s], [cx - 18 * s, by - 112 * s], [cx - 6 * s, by - 138 * s], [cx + 10 * s, by - 132 * s], [cx + 24 * s, by - 106 * s], [cx + 34 * s, by - 66 * s], [cx + 38 * s, by]]); g.fill();
  for (const [a, b, c] of [[-14, -128, -26], [0, -140, -4], [14, -126, 18]]) { poly(g, [[cx + a * s - 6 * s, by + b * s + 8 * s], [cx + c * s, by + b * s - 20 * s], [cx + a * s + 6 * s, by + b * s + 8 * s]]); g.fill(); } // spikes
  for (const d of [-1, 1]) { poly(g, [[cx + d * 28 * s, by - 96 * s], [cx + d * 62 * s, by - 60 * s], [cx + d * 58 * s, by - 8 * s], [cx + d * 48 * s, by - 8 * s], [cx + d * 44 * s, by - 52 * s], [cx + d * 30 * s, by - 70 * s]]); g.fill(); }
  g.fillStyle = eye; for (const d of [-1, 1]) { g.beginPath(); g.arc(cx + d * 9 * s, by - 108 * s, 4 * s, 0, 7); g.fill(); }
  g.fillStyle = '#e8dcc0'; for (let k = 0; k < 5; k++) { poly(g, [[cx - 14 * s + k * 7 * s, by - 90 * s], [cx - 10.5 * s + k * 7 * s, by - 80 * s], [cx - 7 * s + k * 7 * s, by - 90 * s]]); g.fill(); } // teeth
}
function modePic(g, id, x, y, w, h) {
  const s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, '#1e0907'); s.addColorStop(1, '#3a120c'); g.fillStyle = s; g.fillRect(x, y, w, h); g.fillStyle = '#120605'; g.fillRect(x, y + h - 16, w, 16);
  const by = y + h - 14, cx = x + w / 2;
  if (id === 'one') { apeShape(g, cx - 150, by, .62, '#3c2a22'); apeShape(g, cx + 160, by, .58, '#3c2a22'); monShape(g, cx, by, 1.0, '#0c0404', '#ff4a22'); }
  else if (id === 'two') { apeShape(g, cx, by, .6, '#3c2a22'); monShape(g, cx - 120, by, .92, '#0c0404', '#ff4a22'); monShape(g, cx + 120, by, .92, '#0c0404', '#ffb040'); }
  else if (id === 'imposter') { for (const [dx, sc] of [[-150, .9], [150, .9]]) apeShape(g, cx + dx, by, sc, '#4a342a'); apeShape(g, cx, by, 1.0, '#4a342a', '#ff2a14'); g.fillStyle = 'rgba(255,40,20,.10)'; g.beginPath(); g.ellipse(cx, by - 88, 60, 26, 0, 0, 7); g.fill(); }
  else if (id === 'infection') { monShape(g, cx - 130, by, .95, '#0c0404', '#b7e05a'); apeShape(g, cx + 20, by, .78, '#3f5a22', '#b7e05a'); apeShape(g, cx + 150, by, .78, '#3c2a22');
    g.fillStyle = 'rgba(160,220,60,.45)'; for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(cx - 60 + k * 16, by - 60 - Math.sin(k) * 14, 4, 0, 7); g.fill(); } }
  else label(g, '?', cx, y + h / 2, h * .7, w, '#8a2a18');
}
// plate i of a board. st: { kind: 'map'|'mode', id, name, blurb, pic, votes, mine, open, win, dark, closed, n }
function drawPlate(g, i, st) {
  const x = (i % 2) * VB.pw, y = VB.title + Math.floor(i / 2) * VB.ph, w = VB.pw, h = VB.ph, R = rng(300 + i + (st.kind === 'mode' ? 40 : 0));
  g.save(); g.translate(x, y); g.clearRect(0, 0, w, h); g.fillStyle = INK; g.fillRect(0, 0, w, h);
  if (!st.id) { g.fillStyle = '#1a0b09'; g.fillRect(22, 20, w - 44, h - 40); g.lineWidth = 10; g.strokeStyle = '#0d0504'; g.strokeRect(5, 5, w - 10, h - 10); g.restore(); return; } // no map or mode here
  const ph = st.kind === 'map' ? 222 : 196; // picture height
  g.save(); g.beginPath(); g.rect(22, 20, w - 44, ph); g.clip(); if (st.kind === 'map') mapPic(g, st.pic, 22, 20, w - 44, ph, R); else modePic(g, st.id, 22, 20, w - 44, ph); g.restore();
  g.strokeStyle = '#0d0504'; g.lineWidth = 4; g.strokeRect(22, 20, w - 44, ph);
  const sy = 20 + ph + 10, strip = h - sy - 20; g.fillStyle = st.win ? RED : st.mine ? '#5a1a10' : '#3a2019'; g.fillRect(22, sy, w - 44, strip);
  if (st.win || st.mine) { g.strokeStyle = CREAM; g.lineWidth = 5; g.strokeRect(30, sy + 7, w - 60, strip - 14); }
  const hasV = st.open || st.closed; // votes are shown while the vote is open and after it
  label(g, up(st.name || '?'), 40, sy + 34, st.kind === 'map' ? 56 : 54, hasV ? w - 200 : w - 80, st.win || st.mine ? CREAM : '#f0dfb9', 'left');
  label(g, up(st.blurb || ''), 40, sy + 78, 26, hasV ? w - 200 : w - 80, st.win ? '#ffd9b0' : '#cbb58c', 'left', 800);
  if (hasV) { const vx = w - 150; g.fillStyle = 'rgba(13,5,4,.55)'; g.fillRect(vx, sy + 10, 118, strip - 20); label(g, String(st.votes), vx + 59, sy + 44, 66, 100, st.votes ? CREAM : '#8c6a50'); label(g, st.votes === 1 ? 'VOTE' : 'VOTES', vx + 59, sy + 92, 24, 100, '#cbb58c', 'center', 800); }
  if (st.mine && !st.win) stamp(g, w - 120, 64, .09, 190, 86, 'rgba(168,20,12,.94)', CREAM, [['YOUR', -16, 28, CREAM], ['VOTE', 16, 38, CREAM]]);
  if (st.win) stamp(g, w / 2, 20 + ph / 2, -.07, 300, 110, 'rgba(168,20,12,.95)', CREAM, [[st.kind === 'map' ? 'THE MAP' : 'THE MODE', -20, 30, '#ffd9b0'], ['WINNER', 20, 50, CREAM]]);
  if (st.dark) { g.fillStyle = 'rgba(8,3,2,.62)'; g.fillRect(0, 0, w, h); }
  else if (!st.open && !st.closed) { g.fillStyle = 'rgba(8,3,2,.30)'; g.fillRect(22, 20, w - 44, ph); }
  g.lineWidth = 10; g.strokeStyle = st.win ? RED : st.mine ? WET : '#0d0504'; g.strokeRect(5, 5, w - 10, h - 10); g.restore();
}
function drawBoardTitle(g, t, sub, on) {
  g.clearRect(0, 0, VB.w, VB.title); g.fillStyle = '#120605'; g.fillRect(0, 0, VB.w, VB.title); g.fillStyle = on ? '#3a0f0a' : '#241010'; g.fillRect(8, 8, VB.w - 16, VB.title - 16);
  if (on) for (const [a, lw] of [[.12, 26], [.2, 12]]) { g.save(); font(g, 70); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = `rgba(255,60,30,${a})`; g.lineWidth = lw; g.strokeText(t, 36, VB.title / 2); g.restore(); }
  label(g, t, 36, VB.title / 2, 70, 520, on ? '#ffd8b8' : '#f0dfb9', 'left'); label(g, sub, VB.w - 36, VB.title / 2, 34, 430, on ? '#ff8a6a' : '#cbb58c', 'right', 800);
  g.fillStyle = '#fff'; g.fillRect(VB.w - 6, VB.h - 6, 6, 6);
}
// The countdown / result sign over the two boards: 1024 x 160. X: { big, sub, num, hot }
function drawCount(c, X) {
  const g = c.getContext('2d'), w = c.width, h = c.height; g.clearRect(0, 0, w, h); g.fillStyle = '#120605'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a0e0a'; g.fillRect(8, 8, w - 16, h - 16);
  const nw = X.num ? 250 : 0, tx = 40, tw = w - 80 - nw - (nw ? 20 : 0);
  for (const [a, lw] of [[.10, 30], [.18, 14]]) { g.save(); font(g, 76); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = `rgba(255,60,30,${a})`; g.lineWidth = lw; g.strokeText(X.big, tx, 58); g.restore(); }
  label(g, X.big, tx, 58, 76, tw, '#ffd8b8', 'left'); label(g, X.sub, tx, 122, 38, tw, X.hot ? '#ffb08a' : '#ff8a6a', 'left', 800);
  if (nw) { const bx = w - 28 - nw; g.fillStyle = '#0d0504'; g.fillRect(bx, 20, nw, h - 40); g.fillStyle = X.hot ? 'rgba(212,34,15,.35)' : 'rgba(232,163,60,.12)'; g.fillRect(bx, 20, nw, 8); label(g, X.num, bx + nw / 2, h / 2 + 3, 104, nw - 24, X.hot ? WET : GOLD); }
  g.fillStyle = '#fff'; g.fillRect(w - 6, h - 6, 6, 6);
}
const END = { monster: 'MONSTER WON', apes: 'APES WON', forfeit: 'THE MONSTER GAVE UP', gone: 'THE MONSTER LEFT', empty: 'EVERYBODY LEFT', practice: 'PRACTICE OVER' };
// what the countdown sign says. B: the normalised btm state
export function countSign(B) {
  const mapN = id => { const m = B.maps.find(q => q && q.id === id); return m ? m.name : ''; }, modeN = id => { const m = B.modes.find(q => q && q.id === id); return m ? m.name : ''; };
  const place = [mapN(B.map), B.mode === 'two' && B.one ? 'ONE MONSTER (TOO FEW FOR TWO)' : modeN(B.mode)].filter(Boolean).join(': '), L = Math.max(0, Math.ceil(+B.left || 0));
  switch (B.ph) {
    case 'mapvote': return { big: 'MAP VOTE', sub: 'POKE ONE OF THE FOUR MAPS. YOU CAN CHANGE IT', num: String(L), hot: L <= 3 };
    case 'modevote': return { big: 'MODE VOTE', sub: (mapN(B.map) ? 'MAP: ' + mapN(B.map) + '. ' : '') + 'NOW POKE A MODE', num: String(L), hot: L <= 3 };
    case 'roles': return { big: place || 'GET READY', sub: B.imposter ? 'YOU ARE THE IMPOSTER. NOBODY KNOWS' : 'GET READY', num: String(L), hot: true };
    case 'hunt': return { big: place || 'HUNT ON', sub: 'HUNT ON', num: clock(L), hot: L <= 30 };
    case 'over': { const e = B.end === 'monster' ? (B.mode === 'imposter' ? 'IMPOSTER WON' : B.mode === 'infection' ? 'THE ROT WON' : 'MONSTER WON') : END[B.end] || 'ROUND OVER'; return { big: e, sub: place ? place + '. BACK IN THE ROOM SOON' : 'BACK IN THE ROOM SOON', num: String(L), hot: false }; }
    default: return { big: 'BE THE MONSTER', sub: 'PRESS START ON THE BIG RED BUTTON. THEN VOTE', num: '', hot: false };
  }
}
// menuState().btm, checked field by field (modes.js may be older or newer than this file): null when there is none
const PHASES = ['idle', 'mapvote', 'modevote', 'roles', 'hunt', 'over'], str = x => (typeof x === 'string' && x ? x : null);
function voteList(l, def) { const src = Array.isArray(l) && l.length ? l : def, out = [];
  for (let i = 0; i < 4; i++) { const m = src[i]; if (!m || typeof m.id !== 'string' || !m.id) { out.push(null); continue; } const d = def.find(q => q.id === m.id);
    out.push({ id: m.id, name: up(m.name || (d && d.name) || m.id), blurb: String(m.blurb ?? (d ? d.blurb : '')), votes: Math.max(0, Math.floor(+m.votes || 0)) }); }
  return out; }
export function normBtm(b) {
  if (!b || typeof b !== 'object') return null;
  return { ph: PHASES.includes(b.ph) ? b.ph : 'idle', left: Math.max(0, +b.left || 0), maps: voteList(b.maps, VOTE_MAPS), modes: voteList(b.modes, VOTE_MODES), myMap: str(b.myMap), myMode: str(b.myMode), map: str(b.map), mode: str(b.mode),
    imposter: b.imposter === true, monsters: Array.isArray(b.monsters) ? b.monsters.filter(str) : [], one: !!b.one, canStart: b.canStart !== false, end: str(b.end) };
}
const NO_BTM = normBtm({ canStart: false });
// What the big button says and does. S: getState() (normalised); m: the chosen monster; P: progress.
// Idle: START (someone starts the round: map vote, then mode vote). While the votes are open it is the volunteer button
// (join the pick as the monster on the pedestals, switch, or leave). During the hunt: BACK TO GORILLA for a monster, else
// join the next pick. Without update 10's btm state it behaves as in r/9.
export function roomMain(S, m, map, P = PROGRESS) {
  const name = m ? up(m.name) : 'MONSTER', locked = !!m && !P.isUnlocked(m.id), need = m ? P.needs(m.id) : 1, B = S.btm;
  const left = Math.max(0, Math.ceil(+(B ? B.left : S.left ?? S.timeLeft) || 0));
  if (S.isMonster) return { on: true, text: 'BACK TO GORILLA', sub: S.phase === 'hunt' || (B && (B.ph === 'hunt' || B.ph === 'roles')) ? 'GIVES THE ROUND UP. NO XP' : 'PRESS TO BE A GORILLA AGAIN', act: 'gorilla' };
  if (!S.canBecome) return { on: false, text: 'NOT RIGHT NOW', sub: up(S.reason || 'WAIT A MOMENT') };
  if (B) {
    if (B.ph === 'idle') return B.canStart ? { on: true, text: 'START', sub: S.inPick ? 'YOU ARE IN THE PICK AS ' + monName(S.inPick) : 'VOTE A MAP, THEN A MODE', act: 'start' } : { on: false, text: 'START', sub: 'WAIT A MOMENT' };
    const voting = B.ph === 'mapvote' || B.ph === 'modevote', next = voting ? '' : 'NEXT ', when = voting ? (B.ph === 'mapvote' ? 'MAP VOTE ' : 'MODE VOTE ') + left + '. ' : '';
    if (S.inPick && (!m || locked || S.inPick === m.id)) return { on: true, text: 'IN THE ' + next + 'PICK', sub: when + 'PRESS TO LEAVE', act: 'gorilla' };
    if (locked) return { on: false, text: 'LOCKED', sub: 'REACH LEVEL ' + need + ' FOR ' + name };
    if (S.inPick) return { on: true, text: 'SWITCH TO ' + name, sub: 'YOU STAY IN THE ' + next + 'PICK', act: 'become' };
    if (voting) return { on: true, text: 'BE THE MONSTER', sub: when + 'JOIN THE PICK AS ' + name, act: 'become' };
    return { on: true, text: 'JOIN THE NEXT PICK', sub: B.ph === 'hunt' ? 'HUNT ON: ' + clock(left) + ' LEFT' : 'AS ' + name, act: 'become' };
  }
  const where = MAP_INFO[map] ? MAP_INFO[map].say : '', pickMap = S.inPick ? S.map : null;
  if (S.inPick && (!m || locked || (S.inPick === m.id && (!pickMap || !map || pickMap === map)))) return { on: true, text: S.hunter ? 'IN THE NEXT PICK' : 'IN THE PICK', sub: S.phase === 'pick' && left > 0 ? 'PICKING IN ' + left + '. PRESS TO LEAVE' : 'PRESS AGAIN TO LEAVE', act: 'gorilla' };
  if (locked) return { on: false, text: 'LOCKED', sub: 'REACH LEVEL ' + need + ' FOR ' + name };
  if (S.inPick) return { on: true, text: 'SWITCH TO ' + name, sub: (where ? where + '. ' : '') + 'YOU STAY IN THE PICK', act: 'become' };
  if (S.hunter) return { on: true, text: up(S.hunter) + ' IS THE MONSTER', sub: 'PRESS TO JOIN THE NEXT PICK AS ' + name, act: 'become' };
  return { on: true, text: 'BE THE MONSTER', sub: name + (where ? ' ' + where : ''), act: 'become' };
}
const monName = id => { const m = MONSTER_LIST.find(q => q.id === id); return m ? up(m.name) : up(id || 'MONSTER'); };
function drawMain(c, main) {
  const g = c.getContext('2d'), w = c.width, h = c.height; g.clearRect(0, 0, w, h); g.fillStyle = '#150807'; g.fillRect(0, 0, w, h);
  const l = g.createLinearGradient(0, 20, 0, h - 20); l.addColorStop(0, main.on ? '#c71b0f' : '#6f5d49'); l.addColorStop(1, main.on ? '#8d0f08' : '#54432f'); g.fillStyle = l; g.fillRect(20, 20, w - 40, h - 40);
  if (main.on) { g.fillStyle = 'rgba(255,190,150,.20)'; g.fillRect(36, 30, w - 72, 9); }
  label(g, main.text, w / 2, h * .40, 136, w - 90, main.on ? CREAM : '#d9c7a4'); label(g, main.sub || '', w / 2, h * .78, 58, w - 80, main.on ? '#ffd9b0' : '#f3dfb6', 'center', 800);
  g.fillStyle = '#fff'; g.fillRect(w - 6, h - 6, 6, 6);
}
function drawStatus(c, X) {
  const g = c.getContext('2d'), w = c.width, h = c.height; g.clearRect(0, 0, w, h); g.fillStyle = '#150807'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#2b1512'; g.fillRect(16, 16, w - 32, h - 32); g.fillStyle = 'rgba(255,214,180,.07)'; g.fillRect(16, 16, w - 32, 5);
  // you: level, XP bar, next unlock
  label(g, 'LEVEL ' + X.level, 40, 80, 92, 340, '#f0dfb9', 'left');
  const bx = 400, bw = 584, by = 52, bh = 56, f = X.need ? Math.max(0, Math.min(1, X.have / X.need)) : 1; g.fillStyle = '#43271d'; g.fillRect(bx, by, bw, bh); g.fillStyle = GOLD; g.fillRect(bx, by, bw * f, bh); g.fillStyle = 'rgba(255,240,200,.25)'; g.fillRect(bx, by, bw * f, 6);
  for (let i = 1; i < 10; i++) { g.fillStyle = 'rgba(21,8,7,.55)'; g.fillRect(bx + bw * i / 10 - 2, by, 4, bh); }
  g.fillStyle = 'rgba(21,8,7,.78)'; g.fillRect(bx + bw / 2 - 130, by + 8, 260, bh - 16); label(g, X.need ? X.have + ' / ' + X.need + ' XP' : 'TOP LEVEL', bx + bw / 2, by + bh / 2 + 2, 38, 240, CREAM, 'center', 900);
  label(g, X.next ? 'NEXT: ' + X.next.name + ' AT LEVEL ' + X.next.lvl : 'ALL MONSTERS UNLOCKED', 40, 160, 50, w - 80, X.next ? '#ff8a6a' : '#b7e05a', 'left', 800);
  g.fillStyle = '#5a2a20'; g.fillRect(40, 200, w - 80, 5);
  // the round
  label(g, 'THIS ROUND', 40, 250, 46, 400, GOLD, 'left', 900);
  label(g, X.line1, 40, 320, 74, w - 80, CREAM, 'left'); label(g, X.line2, 40, 392, 50, w - 80, '#ffb08a', 'left', 800);
  label(g, 'IN THE PICK', 40, 462, 40, 400, GOLD, 'left', 900);
  const V = X.vols; if (!V.length) label(g, 'NOBODY YET. PRESS THE BIG RED BUTTON.', 40, 512, 40, w - 80, '#cbb58c', 'left', 800);
  for (let i = 0; i < Math.min(3, V.length); i++) { const v = V[i], yy = 512 + i * 46; if (i === 2 && V.length > 3) { label(g, '+' + (V.length - 2) + ' MORE', 40, yy, 38, 400, '#cbb58c', 'left', 800); break; }
    label(g, up(v.name), 40, yy, 40, 360, v.me ? WET : '#f0dfb9', 'left', 900); label(g, up(v.mk) + (v.map ? '  ' + v.map : ''), 420, yy, 38, w - 460, '#e2cfa8', 'left', 800); }
  g.fillStyle = '#fff'; g.fillRect(w - 6, h - 6, 6, 6);
}
// switch panel: 1024 x 448; keys at these pixel boxes (x, y, w, h) and their metre sizes follow from PXM
const PXM = 1024 / 1.3, SW = { gorelabel: [24, 24, 190, 150], goo: [230, 24, 250, 150], bloody: [494, 24, 250, 150], feral: [758, 24, 250, 150], mic: [24, 196, 360, 150], vollabel: [400, 196, 180, 150], minus: [596, 196, 120, 150], gauge: [728, 196, 164, 150], plus: [904, 196, 120, 150] };
function drawSwitches(c, X) {
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#150807'; g.fillRect(0, 0, c.width, c.height);
  const enamel = (id, a, b, seed) => { const [x, y, w, h] = SW[id], R = rng(seed), l = g.createLinearGradient(0, y, 0, y + h); l.addColorStop(0, a); l.addColorStop(1, b); g.fillStyle = l; g.fillRect(x, y, w, h); for (let i = 0; i < w * h / 900; i++) { g.fillStyle = R() < .5 ? 'rgba(0,0,0,.07)' : 'rgba(255,230,200,.05)'; g.fillRect(x + R() * w, y + R() * h, 2 + R() * 14, 1 + R() * 2); } return [x, y, w, h]; };
  const RED_ON = ['#c71b0f', '#8d0f08'], PAP = ['#e2d0a8', '#b89f70'];
  { const [x, y, w, h] = SW.gorelabel; label(g, 'GORE', x + w / 2, y + h / 2, 64, w - 20, '#f0dfb9'); }
  for (const id of ['goo', 'bloody', 'feral']) { const on = X.gore === id, [x, y, w, h] = enamel(id, ...(on ? RED_ON : PAP), id.length * 5); if (on) { g.fillStyle = 'rgba(255,190,150,.20)'; g.fillRect(x + 12, y + 10, w - 24, 7); } label(g, GORE[id], x + w / 2, y + h * .53, 70, w - 36, on ? CREAM : INK); }
  { const blocked = X.voice === 'denied', on = X.mic && !blocked, [x, y, w, h] = enamel('mic', ...(on ? PAP : ['#4a2a22', '#2c1712']), 19), ink = on ? INK : '#f0dfb9';
    label(g, blocked ? 'MIC BLOCKED' : on ? 'MIC ON' : 'MIC OFF', x + w / 2 + 40, y + h * .40, 64, w - 130, blocked ? '#ff8a6a' : ink); label(g, blocked ? 'ALLOW IN BROWSER' : 'VOICE CHAT', x + w / 2 + 40, y + h * .77, 32, w - 130, on ? '#5a4126' : '#cbb58c', 'center', 800);
    const mx = x + 56, my = y + h / 2; g.fillStyle = ink; g.beginPath(); g.ellipse(mx, my - 16, 15, 27, 0, 0, 7); g.fill(); g.strokeStyle = ink; g.lineWidth = 6; g.beginPath(); g.arc(mx, my - 7, 27, .15, Math.PI - .15); g.stroke(); g.fillRect(mx - 4, my + 18, 8, 20); g.fillRect(mx - 18, my + 36, 36, 6);
    if (!on) { g.strokeStyle = blocked ? '#ff8a6a' : GOLD; g.lineWidth = 8; g.beginPath(); g.moveTo(mx - 32, my - 45); g.lineTo(mx + 32, my + 42); g.stroke(); } }
  { const [x, y, w, h] = SW.vollabel; label(g, 'VOLUME', x + w / 2, y + h / 2, 52, w - 16, '#f0dfb9'); }
  for (const [id, s, dim] of [['minus', 0, X.vol <= 0], ['plus', 1, X.vol >= 10]]) { const [x, y, w, h] = enamel(id, '#e2d0a8', '#b89f70', 11 + s), cx = x + w / 2, cy = y + h / 2; g.fillStyle = dim ? '#9b8259' : INK; g.fillRect(cx - 38, cy - 11, 76, 22); if (s) g.fillRect(cx - 11, cy - 38, 22, 76); }
  { const [x, y, w, h] = SW.gauge; g.fillStyle = '#0d0504'; g.fillRect(x, y, w, h); label(g, X.vol <= 0 ? 'OFF' : String(X.vol), x + w / 2, y + 44, 52, w - 16, '#f0dfb9', 'center', 800); for (let i = 0; i < 10; i++) { const bh = 18 + i * 4.6; g.fillStyle = i < X.vol ? (i > 7 ? WET : GOLD) : '#43271d'; g.fillRect(x + 10 + i * 15.2, y + h - 12 - bh, 11, bh); } }
  label(g, 'PRESS AND HOLD A MOMENT TO CHANGE GORE OR MIC', 512, 400, 34, 980, '#8c6a50', 'center', 800);
  g.fillStyle = '#fff'; g.fillRect(c.width - 6, c.height - 6, 6, 6);
}
function drawSigns(c) { // 1024 x 512: BE THE MONSTER, BACK TO THE STUMP, the HUNT MAP and PICK YOUR MONSTER plaques
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  const sign = (y, h, t, sub, px) => { g.fillStyle = '#120605'; g.fillRect(0, y, 1024, h); g.fillStyle = '#2a0e0a'; g.fillRect(10, y + 10, 1004, h - 20);
    for (const [a, lw] of [[.10, 34], [.16, 20], [.3, 10]]) { g.save(); font(g, px); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = `rgba(255,60,30,${a})`; g.lineWidth = lw; g.strokeText(t, 512, y + h * (sub ? .42 : .52)); g.restore(); }
    label(g, t, 512, y + h * (sub ? .42 : .52), px, 960, '#ffd8b8'); if (sub) label(g, sub, 512, y + h * .82, 34, 900, '#ff8a6a', 'center', 800); };
  sign(0, 200, 'BE THE MONSTER', 'PICK YOUR MONSTER. VOTE THE MAP AND THE MODE', 124); sign(200, 200, 'BACK TO THE STUMP', '', 112);
  g.fillStyle = INK; g.fillRect(0, 400, 512, 112); label(g, 'HUNT MAP', 256, 456, 78, 470, '#f0dfb9'); g.fillStyle = INK; g.fillRect(512, 400, 512, 112); label(g, 'CHOOSE YOUR MONSTER', 768, 456, 62, 480, '#f0dfb9');
}
const SIGN_UV = { door: [0, 0, 1024, 200], back: [0, 200, 1024, 400], maps: [0, 400, 512, 512], mons: [512, 400, 1024, 512] };

// ---------------------------------------------------------------- shaders
const FOGV = '#include <common>\n#include <fog_pars_vertex>\n', FOGF = '#include <common>\n#include <fog_pars_fragment>\n';
const membraneMat = time => new THREE.ShaderMaterial({ fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: time }, // the blood-red swirl that fills both doorways
  vertexShader: FOGV + 'varying vec2 vU; void main(){ vU = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
  fragmentShader: FOGF + `uniform vec2 uT; varying vec2 vU;
void main(){ vec2 p = (vU*2.-1.)*vec2(1.,1.7); float r = length(p), a = atan(p.y,p.x), t = uT.x;
 float sw = sin(a*4. + r*7. - t*2.1)*.5+.5, n = sin(p.x*6.1+t*1.3+sin(p.y*3.+t))*sin(p.y*4.3-t*.9);
 vec3 c = mix(vec3(.36,.02,.015), vec3(1.,.30,.10), clamp(sw*.55+n*.25+.15,0.,1.)) * (1.25 - r*.42);
 c = mix(c, vec3(.05,0.,0.), smoothstep(.55,.0,r)*.75); c += vec3(1.,.5,.25)*pow(max(0.,1.-abs(r-.62-.05*sin(a*6.+t*3.))*5.),3.)*.35;
 gl_FragColor = vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 #include <fog_fragment>
}` });
// Soft additive glow cards that face you, one draw for a whole list: [x, y, z, size, r, g, b, flicker]
function glows(list, time) {
  const P = [], C = [], K = [], I = []; list.forEach((q, n) => { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(q[0], q[1], q[2]); K.push(x, y, q[3], q[7] || 0); C.push(q[4], q[5], q[6]); } I.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: time },
    vertexShader: 'attribute vec4 aK; attribute vec3 aC; uniform vec2 uT; varying vec2 vU; varying vec3 vC; void main(){ vU = aK.xy; vec4 c = modelViewMatrix * vec4(position,1.); float d = -c.z, f = 1.; if(aK.w > 0.) f = .86+.14*sin(uT.x*3.1*aK.w+sin(uT.x*7.3)*1.7); vC = aC*f*smoothstep(.2,max(1.,aK.z*.9),d); c.xy += aK.xy*aK.z; gl_Position = projectionMatrix*c; }',
    fragmentShader: 'varying vec2 vU; varying vec3 vC; void main(){ float r = length(vU); float a = pow(max(0.,1.-r),2.6)*.42+pow(max(0.,1.-r*3.),2.)*.25; gl_FragColor = vec4(vC*a,1.); }' }));
  m.frustumCulled = false; m.renderOrder = 5; return m;
}

// ---------------------------------------------------------------- statues
// Poses in the statue's own space: head 0.5 m over the pedestal top, looking along -z (the group turns it to face the room).
const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const POSES = {
  choirmaw: { head: [0, .52, .02], look: [-.22, 0, 0], l: [-.56, .66, -.2], lq: [1.9, .5, .4], r: [.55, .7, -.16], rq: [1.9, -.5, -.4], f: [.35, .55, .5] },   // all reach: arms wide and high
  knucklewright: { head: [0, .47, -.04], look: [-.32, 0, 0], l: [-.25, .2, -.24], lq: [.2, 0, .3], r: [.26, .2, -.23], rq: [.2, 0, -.3], f: [1, 1, 1] },      // boulder fists planted on the block
  tallow: { head: [0, .52, 0], look: [-.12, .15, 0], l: [-.44, .44, -.32], lq: [1.2, .3, .5], r: [.3, .98, -.14], rq: [2.9, 0, 0], f: [.2, .25, .3] },        // one burning hand held up
};
const STATUE_SCALE = 1.5;
const dim = (b, k) => { const m = b.mesh && b.mesh.material; for (const x of Array.isArray(m) ? m : [m]) if (x && x.color) x.color.setScalar(k); }; // a locked monster stands in shadow
function statuePose(kind) {
  const P = POSES[kind] || POSES.choirmaw, F = (a) => ({ index: a[0], grip: a[1], thumb: a[2] });
  return { head: { pos: new V3(...P.head), quat: Q(...P.look) }, left: { pos: new V3(...P.l), quat: Q(...P.lq) }, right: { pos: new V3(...P.r), quat: Q(...P.rq) }, fingers: { left: F(P.f), right: F(P.f) }, ground: P.head[1], mouth: 0, base: P };
}

// ---------------------------------------------------------------- the room
export function createMonsterRoom({ scene, world, settings, audio, getState, onBecome, onGorilla, onStart, onVoteMap, onVoteMode, loadMonsterBody, progress = PROGRESS, monsters = MONSTER_LIST } = {}) {
  const group = new THREE.Group(); group.name = 'monster-room'; const door = new THREE.Group(); door.name = 'monster-door'; const hall = new THREE.Group(); hall.name = 'monster-hall'; group.add(door, hall); hall.visible = false;
  const time = { value: new THREE.Vector2() }, mons = monsters.slice(0, 3);
  const ac = mkCanvas(AT, AT); drawAtlas(ac); const atlasTex = texture(ac, 4), solidMat = new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true });
  const sc = mkCanvas(1024, 512); drawSigns(sc); const signTex = texture(sc), signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });
  const COL = { concrete: new Mesher(), wood: new Mesher(), metal: new Mesher() }, col = COL.metal;
  const quadMesh = (w, h, uv, tex, cw, ch, mat) => { const g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, (uv[0] + a.getX(i) * (uv[2] - uv[0])) / cw, 1 - (uv[1] + (1 - a.getY(i)) * (uv[3] - uv[1])) / ch); return new THREE.Mesh(g, mat); };
  const place = (obj, m, x = 0, y = 0, z = 0, pitch = 0) => { const l = frame(x, y, z, 0, pitch); new M4().multiplyMatrices(m, l).decompose(obj.position, obj.quaternion, obj.scale); return obj; };

  // ---- the doorway in the Stump
  const dDir = new V3(Math.sin(DOOR_A), 0, Math.cos(DOOR_A)), doorYaw = Math.atan2(-dDir.x, -dDir.z), doorM = frame(dDir.x * DOOR_R, 0, dDir.z * DOOR_R, doorYaw);
  const dv = new Mesher(), dInfo = doorway(dv, col, doorM, 'door');
  const doorC = new V3(0, 1.2, .3).applyMatrix4(doorM), stumpLight = world && world.lightAt ? world.lightAt(doorC, 1.8) : new THREE.Color(.62, .5, .42);
  bake(dv, [{ p: new V3(0, 1.1, .45).applyMatrix4(doorM), c: [1, .24, .12], i: .85, r: .9 }], [stumpLight.r, stumpLight.g, stumpLight.b], (p) => .7 + .3 * sstep(0, .5, p.y));
  door.add(new THREE.Mesh(dv.geometry(), solidMat));
  // ---- the room (local frame: origin O, facing -z from the back door)
  const RM = frame(O.x, O.y, O.z), hv = new Mesher(), at = (m) => { hv.at(m); for (const k in COL) COL[k].at(m); }, both = (type, fn) => { fn(hv); fn(COL[type]); };
  const local = (x, y, z) => new M4().multiplyMatrices(RM, frame(x, y, z)), turned = (x, y, z, yaw, pitch = 0) => new M4().multiplyMatrices(RM, frame(x, y, z, yaw, pitch));
  at(RM);
  both('concrete', m => m.quad([-RX, 0, RZ], [2 * RX, 0, 0], [0, 0, -2 * RZ], 'floor', 2 * RX / 1.2, 2 * RZ / 1.2, W1, 16, 20));
  both('wood', m => m.quad([-RX, RH, -RZ], [2 * RX, 0, 0], [0, 0, 2 * RZ], 'wood', 2 * RX / 1.6, 2 * RZ / .8, [.62, .56, .52], 8, 10));
  const TILE = 2.4, WALLS = [[[RX, 0, RZ], [-2 * RX, 0, 0]], [[-RX, 0, -RZ], [2 * RX, 0, 0]], [[-RX, 0, RZ], [0, 0, -2 * RZ]], [[RX, 0, -RZ], [0, 0, 2 * RZ]]];
  for (const [o, U] of WALLS) { const L = Math.hypot(U[0], U[2]), n = Math.round(L / 1.2);
    both('concrete', m => m.quad(o, U, [0, TILE, 0], 'tile', L / .8, TILE / .8, W1, n, 4));
    both('wood', m => m.quad([o[0], TILE, o[2]], U, [0, RH - TILE, 0], 'wood', L / 1.6, (RH - TILE) / .8, [.8, .74, .7], n, 3));
    const nx = -U[2] / L, nz = U[0] / L, cx = o[0] + U[0] / 2, cz = o[2] + U[2] / 2, along = Math.abs(U[0]) > 0; // inward normal, wall centre
    const bx = (y, h, t, reg, tint) => hv.box(cx + nx * t / 2, y, cz + nz * t / 2, along ? L : t, h, along ? t : L, reg, .5, tint);
    bx(.13, .26, .035, 'steel', [.75, .72, .7]); bx(TILE + .04, .09, .06, 'steel', [.9, .88, .86]); bx(RH - .06, .12, .05, 'steel', [.5, .46, .44]);
  }
  for (const z of [-3.6, 0, 3.6]) both('wood', m => m.box(0, RH - .12, z, 2 * RX, .24, .2, 'wood', .8, [.55, .48, .44], { skip: '+y' }));
  hv.quad([-.3, .004, 2.5], [.6, 0, 0], [0, 0, -.6], 'grate', 1, 1, [.9, .9, .9]); // the drain
  // lamps: cord, a steel shade, the bulb (not baked: it is the light)
  const LAMPS = [[0, -3.0], [0, .4], [0, 3.4]], lampY = RH - 1.0, lamps = [];
  for (const [x, z] of LAMPS) { hv.box(x, lampY + .5 + .12, z, .014, 1.0 - .24, .014, 'steel', .5, [.25, .22, .2]); hv.lathe(x, lampY, z, [[.23, 0], [.2, .04], [.05, .22]], 14, 'steel', [.4, .38, .36]); hv.lathe(x, lampY, z, [[.045, .215], [.195, .04], [.225, 0]], 14, 'steel', [.9, .8, .7]); // shade, and its inside
    hv.shine(m => m.lathe(x, lampY - .05, z, [[.001, -.05], [.06, -.04], [.075, .0], [.05, .05], [.02, .08]], 10, 'white', [2.2, 1.9, 1.5])); lamps.push({ p: new V3(x, lampY - .04, z).applyMatrix4(RM), c: [1, .76, .52], i: 1.25, r: 3.0 }); }
  // hanging sides of meat on hooks (not solid)
  for (const [x, z, s] of [[-3.75, 3.55, 1], [-3.7, 4.6, .9], [3.75, .7, .95], [3.7, 4.0, 1.05]]) { const top = RH - .3;
    hv.box(x, RH - .15, z, .04, .3, .04, 'steel', .5, [.5, .48, .46]); hv.box(x, top - .14, z, .012, .28, .012, 'steel', .5, [.8, .78, .76]);
    hv.lathe(x, top - 1.45 * s - .28, z, [[.015, 0], [.11, .08], [.19, .32], [.22, .62], [.2, .92], [.14, 1.18], [.06, 1.36], [.02, 1.45]].map(([r, y]) => [r * s, y * s]), 12, 'meat', [1, .92, .9], 1, .55); }
  // ---- the return doorway on the back wall
  const backM = local(0, 0, RZ - .3).multiply(frame(0, 0, 0, Math.PI)), bInfo = doorway(hv, COL.metal, backM, 'back'); at(RM);
  // ---- pedestals (butcher blocks), their tags on lecterns, chains for the locked ones
  const peds = PED.map(([x, z, ph], i) => {
    const yaw = Math.atan2(LOOK_AT[0] - x, LOOK_AT[1] - z), M = turned(x, 0, z, yaw); at(M);
    both('metal', m => m.prism(0, 0, .64, 0, .08, 8, 'steel', .5, [.7, .68, .66], 'steel', Math.PI / 8));
    both('wood', m => m.prism(0, 0, .53, .08, ph, 8, 'wood', .8, [.95, .8, .7], 'grain', Math.PI / 8)); for (const y of ph > .7 ? [.16, ph - .11] : [ph - .11]) hv.prism(0, 0, .545, y, y + .06, 8, 'steel', .5, [.85, .83, .8], false, Math.PI / 8);
    both('metal', m => m.box(0, .3, .95, .09, .6, .09, 'steel', .5, [.7, .68, .66])); // lectern post
    const TM = new M4().multiplyMatrices(M, frame(0, .66, 1.0, 0, -35 * Math.PI / 180)); at(TM); both('metal', m => m.box(0, 0, -.025, .64, .26, .05, 'steel', .5, [.62, .6, .58]));
    // a locked monster's block is chained shut: links round the top, two chains crossed over the front, a padlock where they meet
    const cage = new Mesher(); cage.at(M); const link = [.55, .53, .5], fz = .53 * Math.cos(Math.PI / 8) + .015;
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; cage.box(Math.sin(a) * .56, ph - .05 + (k % 2) * .012, Math.cos(a) * .56, .07, .03, .07, 'steel', .5, link); }
    for (const sgn of [-1, 1]) for (let k = 0; k < 9; k++) { const t = (k + .5) / 9, x = sgn * (-.19 + .38 * t), y = ph - .08 - (ph - .2) * t; cage.box(x, y, fz, .06, .035, .03, 'steel', .5, link); }
    cage.box(0, ph * .5 - .04, fz + .03, .17, .2, .07, 'steel', .5, [.62, .5, .3]); cage.box(0, ph * .5 + .09, fz + .03, .11, .06, .03, 'steel', .5, [.7, .68, .66]);
    return { i, x, z, yaw, M, TM, cage, top: new V3(0, ph, 0).applyMatrix4(M), body: null, pose: null, t: i * 1.7, dark: -1 };
  }); at(RM);
  // ---- the console with the big red button
  const CM = local(0, 0, CONSOLE_Z); at(CM);
  both('metal', m => m.box(0, .25, 0, 1.2, .5, .62, 'steel', .5, [.78, .76, .74]));
  hv.prism(0, .04, .27, .5, .512, 20, 'enamel', .5, [1, .9, .85], 'enamel'); hv.prism(0, .04, .215, .512, .53, 20, 'steel', .5, [.9, .88, .86], 'steel');
  const BBM = new M4().multiplyMatrices(CM, frame(0, .69, -.2, 0, -38 * Math.PI / 180)); at(BBM); both('metal', m => m.box(0, 0, -.04, 1.2, .5, .08, 'steel', .5, [.7, .68, .66])); // the button's sign board, leaning back so the statue behind stays in view
  at(RM);
  // ---- boards on the walls
  const VM = turned(-RX, 0, VOTE.mapZ, Math.PI / 2), DM = turned(-RX, 0, VOTE.modeZ, Math.PI / 2), CWM = turned(-RX, 0, (VOTE.mapZ + VOTE.modeZ) / 2, Math.PI / 2), SM = turned(RX, 0, STATUS_Z, -Math.PI / 2), WM = turned(RX, 0, SWITCH_Z, -Math.PI / 2), FM = local(0, 0, -RZ);
  const BW = 2 * VOTE.pw + VOTE.gap + .16, BH = 2 * VOTE.ph + VOTE.gap + .16 + .26, BY = VOTE.y + .13; // backing board: plates, margins and the title strip
  for (const M of [VM, DM]) { at(M); both('wood', m => m.box(0, BY, .03, BW, BH, .06, 'wood', .8, [.7, .6, .55])); for (const y of [BY - BH / 2 - .02, BY + BH / 2 + .02]) hv.box(0, y, .04, BW + .06, .04, .08, 'steel', .5, [.7, .68, .66]); }
  at(CWM); both('metal', m => m.box(0, 2.82, .025, 3.5, .62, .05, 'steel', .5, [.6, .58, .56])); for (const s of [-1, 1]) for (let k = 0; k < 4; k++) hv.box(s * 1.5, 3.18 + k * .07, .025, .018, .055, .018, 'steel', .5, [.7, .68, .66]); // the countdown sign, on two chains
  at(SM); both('metal', m => m.box(0, 1.62, .03, 2.34, 1.5, .06, 'steel', .5, [.6, .58, .56]));
  at(WM); both('metal', m => m.box(0, .72, .03, 1.42, .66, .06, 'steel', .5, [.6, .58, .56]));
  at(RM);
  // ---- light it: three lamps, the red glow of the back doorway and the button; darker low down, in corners, round the blocks
  const portalLamp = { p: new V3(0, 1.1, RZ - .9).applyMatrix4(RM), c: [1, .2, .09], i: .75, r: 1.4 }, buttonLamp = { p: new V3(0, .75, CONSOLE_Z + .2).applyMatrix4(RM), c: [1, .2, .1], i: .22, r: .5 };
  const pl = new V3();
  bake(hv, [...lamps, portalLamp, buttonLamp], [.15, .105, .085], (p, n) => { pl.copy(p).sub(O); let o = 1; const dx = RX - Math.abs(pl.x), dz = RZ - Math.abs(pl.z), dw = Math.min(dx, dz);
    if (n.y > .7 && pl.y < .05) o *= .55 + .45 * sstep(0, 1.0, dw); if (Math.abs(n.y) < .3) o *= .62 + .38 * sstep(0, .8, pl.y); if (n.y < -.7) o *= .75 + .25 * sstep(0, 1.2, dw);
    for (const q of PED) { const d = Math.hypot(pl.x - q[0], pl.z - q[1]); if (pl.y < .1) o *= .6 + .4 * sstep(.62, 1.2, d); }
    if (pl.y < .1) o *= .65 + .35 * sstep(0, .35, Math.max(Math.abs(pl.x) - .6, Math.abs(pl.z - CONSOLE_Z) - .31)); return o; });
  for (const p of peds) { bake(p.cage, lamps, [.15, .105, .085]); p.cageMesh = new THREE.Mesh(p.cage.geometry(), solidMat); p.cageMesh.visible = false; hall.add(p.cageMesh); }
  hall.add(new THREE.Mesh(hv.geometry(), solidMat));
  const colliderParts = Object.entries(COL).map(([k, m]) => { const g = m.geometry(false); g.userData.surface = k; return g; }).filter(g => g.attributes.position.count);

  // ---- doorway curtains, membranes, signs and glows
  const membrane = membraneMat(time), strips = new THREE.MeshBasicMaterial({ color: 0xffb0a0, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide });
  const stripGeo = (() => { const gs = []; for (let k = 0; k < 7; k++) { const g = new THREE.PlaneGeometry(.2, OPEN_H - .04); g.rotateY((k % 2 ? 1 : -1) * .06); g.translate(-OPEN_W / 2 + .1 + k * (OPEN_W - .2) / 6, OPEN_H / 2 + .02, .12 + (k % 2) * .012); gs.push(g); }
    const P = [], I = []; let b = 0; for (const g of gs) { P.push(...g.attributes.position.array); I.push(...g.index.array.map(i => i + b)); b += g.attributes.position.count; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); return g; })();
  const portalDressing = (parent, m, info, glowCol) => {
    const mem = place(new THREE.Mesh(new THREE.PlaneGeometry(OPEN_W, OPEN_H), membrane), m, 0, OPEN_H / 2, 0); parent.add(mem);
    parent.add(place(new THREE.Mesh(stripGeo, strips), m)); const sg = info.sign, sign = place(quadMesh(sg[3], sg[4], SIGN_UV[info.signReg], signTex, 1024, 512, signMat), m, sg[0], sg[1], sg[2]); parent.add(sign);
    const a = new V3(0, 1.1, .45).applyMatrix4(m), b = new V3(0, sg[1], .35).applyMatrix4(m); parent.add(glows([[a.x, a.y, a.z, 1.5, ...glowCol, 0], [b.x, b.y, b.z, 1.1, .34, .07, .04, 1.3]], time));
  };
  portalDressing(door, doorM, dInfo, [.55, .09, .05]); portalDressing(hall, backM, bInfo, [.45, .07, .04]);
  hall.add(glows(lamps.map(L => [L.p.x, L.p.y, L.p.z, .55, .55, .42, .3, 0]), time));
  const chosenGlow = glows([[0, 0, 0, .9, .32, .06, .03, .8]], time); hall.add(chosenGlow);
  { const p = place(quadMesh(1.6, .35, SIGN_UV.mons, signTex, 1024, 512, signMat), FM, 0, 3.05, .02); hall.add(p); }

  // ---- pressable things: panels (a face frame, local +z out of the face) holding items
  const panels = [], items = [], hand = () => ({ key: null, armed: false, t: 0, prev: new V3(), has: false, rest: 0 });
  function panel(m, hw, hh) { const o = place(new THREE.Object3D(), m); hall.add(o); o.updateMatrixWorld(true); const p = { obj: o, inv: new M4().copy(o.matrixWorld).invert(), q: o.quaternion.clone(), hw, hh, items: [], hands: [hand(), hand()] }; panels.push(p); return p; }
  function item(p, id, x, y, w, h, mesh, o = {}) { mesh.position.set(x, y, o.z ?? .02); p.obj.add(mesh); const it = { id, p, x, y, w, h, mesh, z: o.z ?? .02, travel: o.travel ?? TRAVEL, fire: o.fire ?? FIRE, slow: !!o.slow, act: o.act || id, arg: o.arg, d: 0, want: 0, auto: 0, cool: 0, down: false, hot: 0, lit: 1, bright: -1 }; p.items.push(it); items.push(it); return it; }
  const uiMat = tex => new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, toneMapped: false });
  // tags
  const tc = mkCanvas(1024, 1024), tagTex = texture(tc), TW = .56, TH = TW * TAG_PX[1] / TAG_PX[0], white = [1021 / 1024, 1 - 1021 / 1024];
  { const g = tc.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(1016, 1016, 8, 8); }
  const tagItems = peds.map((q, i) => { const p = panel(q.TM, TW / 2, TH / 2); return item(p, 'tag' + i, 0, 0, TW, TH, new THREE.Mesh(slabGeo(TW, TH, .018, [0, i * TAG_ROW, 1024, i * TAG_ROW + TAG_PX[1]], 1024, 1024, white), uiMat(tagTex)), { act: 'tag', arg: i, z: .018 }); });
  // the vote boards: one canvas each (title strip + four plates), a plate is a key; the countdown sign over both
  const boardW = [1021 / VB.w, 1 - (VB.h - 3) / VB.h], boards = [['map', VM, 'map'], ['mode', DM, 'mode']].map(([kind, M]) => {
    const c = mkCanvas(VB.w, VB.h), tex = texture(c), P = panel(new M4().multiplyMatrices(M, frame(0, VOTE.y, .06)), VOTE.pw + VOTE.gap / 2, VOTE.ph + VOTE.gap / 2), mat = uiMat(tex);
    { const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(VB.w - 6, VB.h - 6, 6, 6); }
    const its = [0, 1, 2, 3].map(i => { const x = (i % 2 ? 1 : -1) * (VOTE.pw + VOTE.gap) / 2, y = (i < 2 ? 1 : -1) * (VOTE.ph + VOTE.gap) / 2, px = (i % 2) * VB.pw, py = VB.title + Math.floor(i / 2) * VB.ph;
      return item(P, kind + i, x, y, VOTE.pw, VOTE.ph, new THREE.Mesh(slabGeo(VOTE.pw, VOTE.ph, .02, [px, py, px + VB.pw, py + VB.ph], VB.w, VB.h, boardW), mat), { act: 'v' + kind, arg: i, z: .022 }); });
    const tw = 2 * VOTE.pw + VOTE.gap, th = tw * VB.title / VB.w, title = quadMesh(tw, th, [0, 0, VB.w, VB.title], tex, VB.w, VB.h, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); title.position.set(0, VOTE.ph + VOTE.gap / 2 + .02 + th / 2, .004); P.obj.add(title);
    return { kind, c, tex, P, its, sig: ['', '', '', '', ''] };
  });
  const cc = mkCanvas(1024, 160), countTex = texture(cc), countSignMesh = place(quadMesh(3.4, 3.4 * 160 / 1024, [0, 0, 1024, 160], countTex, 1024, 160, new THREE.MeshBasicMaterial({ map: countTex, toneMapped: false })), CWM, 0, 2.82, .052); hall.add(countSignMesh);
  // the big red button: the panel faces up; the cap is a lathe turned to stand on the panel
  const btnP = panel(new M4().multiplyMatrices(CM, frame(0, .53, .04, 0, -Math.PI / 2)), .3, .3), cm = new Mesher();
  cm.lathe(0, 0, 0, [[.001, 0], [.2, 0], [.21, .028], [.195, .058], [.13, .078], [.001, .086]], 24, 'enamel', [1.5, .62, .55]);
  const cg = cm.geometry(); cg.rotateX(Math.PI / 2); const btnMat = new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true });
  const mainIt = item(btnP, 'main', 0, 0, .4, .4, new THREE.Mesh(cg, btnMat), { act: 'main', z: .0, travel: .03, fire: .016, slow: true }); mainIt.face = .086;
  const mainC = mkCanvas(1024, 384), mainTex = texture(mainC), mainSign = place(quadMesh(1.1, .4125, [0, 0, 1024, 384], mainTex, 1024, 384, new THREE.MeshBasicMaterial({ map: mainTex, toneMapped: false })), BBM, 0, 0, .002); hall.add(mainSign);
  // status board
  const stc = mkCanvas(1024, 640), stTex = texture(stc), stBoard = place(quadMesh(2.2, 1.375, [0, 0, 1024, 640], stTex, 1024, 640, new THREE.MeshBasicMaterial({ map: stTex, toneMapped: false })), SM, 0, 1.62, .062); hall.add(stBoard);
  // switches: a flat sheet with the labels and gauge, and a slab for each key
  const swc = mkCanvas(1024, 448), swTex = texture(swc), SWH = 448 / PXM, swP = panel(new M4().multiplyMatrices(WM, frame(0, .72, .061)), .68, .3);
  swP.obj.add(quadMesh(1.3, SWH, [0, 0, 1024, 448], swTex, 1024, 448, new THREE.MeshBasicMaterial({ map: swTex, toneMapped: false })));
  const swItems = ['goo', 'bloody', 'feral', 'mic', 'minus', 'plus'].map(id => { const [x, y, w, h] = SW[id], mw = w / PXM, mh = h / PXM, cx = (x + w / 2) / PXM - .65, cy = SWH / 2 - (y + h / 2) / PXM;
    return item(swP, id, cx, cy, mw, mh, new THREE.Mesh(slabGeo(mw, mh, .018, [x, y, x + w, y + h], 1024, 448, [1021 / 1024, 1 - 445 / 448]), uiMat(swTex)), { z: .02, slow: id === 'mic' || !!GORE[id], act: GORE[id] ? 'gore' : id, arg: id }); });
  // laser beam and dot
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.0016, .0028, 1, 6, 1, true).translate(0, .5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: .55, fog: false, toneMapped: false, depthWrite: false }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(.0075, 20), new THREE.MeshBasicMaterial({ color: 0xfff1d6, fog: false, toneMapped: false })); beam.visible = dot.visible = false; beam.renderOrder = 6; dot.renderOrder = 7; beam.frustumCulled = dot.frustumCulled = false; hall.add(beam, dot);

  // ---- portals: step through the curtain (head past it) to go; you land 1.4 m out of the other doorway, facing away from it
  const land = (m, out) => { const p = new V3(0, .72, out).applyMatrix4(m), f = new V3(0, 0, 1).transformDirection(m); return { pos: p, yaw: Math.atan2(-f.x, -f.z) }; };
  const portals = [{ name: 'in', m: doorM, inv: doorM.clone().invert(), pos: new V3(0, 1.1, 0).applyMatrix4(doorM), radius: .75, to: land(backM, 1.45) }, { name: 'out', m: backM, inv: backM.clone().invert(), pos: new V3(0, 1.1, 0).applyMatrix4(backM), radius: .75, to: land(doorM, 1.45) }];
  const box = new THREE.Box3(new V3(O.x - RX - .3, O.y - 1, O.z - RZ - .3), new V3(O.x + RX + .3, O.y + RH + .5, O.z + RZ + .3)); // a little bigger than the room: a hand through a wall is still inside
  const isInside = p => !!p && box.containsPoint(p);
  let latch = false; const pv = new V3(), T = { gone: 0, poll: 0, age: 0, trig: 1, wait: 0, breath: 0, dt: 0, pend: 0 }; // timers live in an object: doubles in closure variables are boxed on every write
  const zone = (P, h) => { pv.copy(h).applyMatrix4(P.inv); return Math.abs(pv.x) < OPEN_W / 2 + .02 && pv.y > -.3 && pv.y < OPEN_H + .1 && pv.z < .14 && pv.z > -.7; };
  // -> the portal to go through now (once per walk-through), else null. main.js fades and teleports to .to.
  function portalAt(head) {
    if (!head) return null; let hit = null; for (let i = 0; i < portals.length; i++) if (zone(portals[i], head)) { hit = portals[i]; break; }
    if (!hit) { latch = false; return null; } if (latch || T.gone > 0) return null; latch = true; T.gone = .6; say('flame_whoosh', .5, .7, hit.pos); say('menu_open', .45, .8, hit.pos); return hit;
  }

  // ---- state
  let S = null, sel = Math.max(0, mons.findIndex(m => m.id === settings.get('pickMonster'))), selMap = null, inside = false, trigUp = false, hover = null, busy = false, main = { on: false, text: '', sub: '' };
  const sigs = { tags: ['', '', ''], main: '', status: '', sw: '', count: '' }, snd = new V3(), pend = { map: null, mode: null, ph: '' }; // pend: my vote, shown at once while the host takes it
  const say = (name, gain = 1, rate = 1, pos) => { if (!audio) return; try { audio.play(name, { pos: snd.copy(pos || group.position), gain, rate }); } catch { /* no sound is fine */ } };
  const home = m => (m && (m.home === 'forest' || m.home === 'ward') ? m.home : 'forest');
  const volume = () => Math.max(0, Math.min(10, Math.round(settings.get('volume') ?? 6)));
  function state() { let s = null, ok = !!getState; try { s = ok ? getState() : null; } catch (e) { ok = false; } ok = ok && !!s; s = s || {}; // before the game exists (or if it throws) the button just waits
    return { isMonster: !!s.isMonster, kind: s.kind || null, canBecome: ok && s.canBecome !== false, reason: ok ? s.reason || '' : 'LOADING', phase: s.phase || 'idle', left: s.left, timeLeft: s.timeLeft, inPick: s.inPick || null, hunter: s.hunter || null, hunterKind: s.hunterKind || null, map: s.map || null, maps: s.maps, huntMap: s.huntMap || null, volunteers: Array.isArray(s.volunteers) ? s.volunteers : [], monsterId: s.monsterId || null, voice: s.voice || 'off', monsters: s.monsters, btm: ok ? normBtm(s.btm) : null }; }
  const monName = id => { const m = monsters.find(q => q.id === id); return m ? up(m.name) : up(id || 'MONSTER'); };
  function refresh() {
    S = state(); const lvl = progress.level();
    if (!selMap) selMap = ['forest', 'ward'].includes(settings.get('pickMap')) ? settings.get('pickMap') : S.map || home(mons[sel]);
    // tags, cages
    for (let i = 0; i < mons.length; i++) { const m = mons[i], st = { sel: i === sel, you: S.isMonster && S.kind === m.id, pick: S.inPick === m.id, locked: !progress.isUnlocked(m.id), need: progress.needs(m.id) }, k = [+st.sel, +st.you, +st.pick, +st.locked, st.need, m.name].join();
      if (k !== sigs.tags[i]) { sigs.tags[i] = k; drawTag(tc.getContext('2d'), i, m, st); tagTex.needsUpdate = true; } const q = peds[i]; if (q.cageMesh) q.cageMesh.visible = st.locked; if (q.body && q.dark !== +st.locked) { q.dark = +st.locked; dim(q.body, st.locked ? .3 : 1); } }
    // the vote boards and the countdown sign
    const B = S.btm || NO_BTM, L = Math.max(0, Math.ceil(B.left)); if (B.ph !== pend.ph) { pend.ph = B.ph; pend.map = pend.mode = null; T.pend = 0; }
    for (const bd of boards) {
      const isMap = bd.kind === 'map', list = isMap ? B.maps : B.modes, open = B.ph === (isMap ? 'mapvote' : 'modevote'), closed = isMap ? ['modevote', 'roles', 'hunt', 'over'].includes(B.ph) : ['roles', 'hunt', 'over'].includes(B.ph);
      const win = isMap ? B.map : B.mode, mine = (T.pend > 0 && (isMap ? pend.map : pend.mode)) || (isMap ? B.myMap : B.myMode), wn = (list.find(m => m && m.id === win) || {}).name;
      const sub = open ? 'OPEN: ' + L + (L === 1 ? ' SECOND' : ' SECONDS') : closed ? (wn ? 'WINNER: ' + wn : 'CLOSED') : B.ph === 'idle' ? (S.btm ? 'PRESS START FIRST' : 'NOT YET') : 'AFTER THE MAP VOTE', tk = sub + open;
      if (tk !== bd.sig[4]) { bd.sig[4] = tk; drawBoardTitle(bd.c.getContext('2d'), isMap ? 'MAP VOTE' : 'MODE VOTE', sub, open); bd.tex.needsUpdate = true; }
      for (let i = 0; i < 4; i++) { const m = list[i], it = bd.its[i];
        const st = m ? { kind: bd.kind, id: m.id, name: m.name, blurb: m.blurb, pic: isMap ? picFor(m, i) : m.id, votes: m.votes, mine: (open || closed) && mine === m.id, open, closed, win: closed && win === m.id, dark: closed && !!win && win !== m.id } : { kind: bd.kind, id: '', name: '', blurb: '', pic: '', votes: 0, mine: false, open: false, closed: false, win: false, dark: true };
        const k = [st.id, st.name, st.blurb, st.pic, st.votes, +st.mine, +st.open, +st.closed, +st.win, +st.dark].join('|'); if (k !== bd.sig[i]) { bd.sig[i] = k; drawPlate(bd.c.getContext('2d'), i, st); bd.tex.needsUpdate = true; }
        it.bright = !m ? .55 : open ? (st.mine ? 1 : .9) : closed ? (st.win || st.mine ? 1 : .72) : .8; }
    }
    { const X = countSign(B), k = X.big + '|' + X.sub + '|' + X.num + '|' + X.hot; if (k !== sigs.count) { sigs.count = k; drawCount(cc, X); countTex.needsUpdate = true; } }
    // the button
    main = roomMain(S, mons[sel], selMap, progress); { const k = main.text + '|' + main.sub + '|' + main.on; if (k !== sigs.main) { sigs.main = k; drawMain(mainC, main); mainTex.needsUpdate = true; } }
    // status
    { const t = progress.toNext(), next = mons.filter(m => progress.needs(m.id) > lvl).sort((a, b) => progress.needs(a.id) - progress.needs(b.id))[0], left = Math.max(0, Math.ceil(+(S.timeLeft ?? S.left) || 0)), where = MAP_INFO[S.huntMap] ? ' ' + MAP_INFO[S.huntMap].say : '';
      let line1 = 'NO ROUND ON', line2 = 'PRESS THE BIG RED BUTTON TO VOLUNTEER';
      const Bn = S.btm, pn = Bn ? countSign(Bn) : null, mapName = Bn ? (Bn.maps.find(m => m && m.id === Bn.map) || {}).name || '' : '';
      if (!S.canBecome) { line1 = 'NOT RIGHT NOW'; line2 = up(S.reason || 'WAIT A MOMENT'); }
      else if (Bn) { const L2 = Math.max(0, Math.ceil(Bn.left));
        if (Bn.ph === 'idle') { line1 = 'NO ROUND ON'; line2 = 'PRESS START ON THE BIG RED BUTTON'; }
        else if (Bn.ph === 'mapvote') { line1 = 'MAP VOTE: ' + L2; line2 = 'ON THE LEFT WALL. THEN THE MODE'; }
        else if (Bn.ph === 'modevote') { line1 = 'MODE VOTE: ' + L2; line2 = mapName ? 'THE MAP IS ' + mapName : 'ON THE LEFT WALL'; }
        else if (Bn.ph === 'roles') { line1 = Bn.imposter ? 'YOU ARE THE IMPOSTER' : 'PICKING ROLES'; line2 = pn.big; }
        else if (Bn.ph === 'hunt') { line1 = S.isMonster ? 'YOU ARE ' + monName(S.kind) : Bn.imposter ? 'YOU ARE THE IMPOSTER' : Bn.mode === 'imposter' ? 'AN IMPOSTER IS AMONG YOU' : S.hunter ? up(S.hunter) + ' IS ' + monName(S.hunterKind) : Bn.monsters.length > 1 ? Bn.monsters.length + ' MONSTERS ARE OUT' : 'THE MONSTER IS OUT'; line2 = clock(L2) + ' LEFT' + (mapName ? ' IN ' + mapName : ''); }
        else if (Bn.ph === 'over') { line1 = pn.big; line2 = 'BACK TO THE ROOM SOON'; } }
      else if (S.phase === 'pick') { line1 = 'PICKING IN ' + left; line2 = 'ONE OF THE PICK BECOMES THE MONSTER'; }
      else if (S.phase === 'hunt') { line1 = S.isMonster ? 'YOU ARE ' + monName(S.kind) : (S.hunter ? up(S.hunter) : 'SOMEONE') + ' IS ' + monName(S.hunterKind); line2 = clock(left) + ' LEFT' + where; }
      else if (S.phase === 'over') { line1 = 'ROUND OVER'; line2 = 'THE NEXT PICK STARTS SOON'; }
      const vols = S.volunteers.map(v => ({ name: v.name || '?', mk: monName(v.mk), map: !S.btm && MAP_INFO[v.map] ? MAP_INFO[v.map].name : '', me: v.name === 'YOU' }));
      const X = { level: lvl, have: t.have, need: t.need, next: next ? { name: up(next.name), lvl: progress.needs(next.id) } : null, line1, line2, vols }, k = JSON.stringify(X);
      if (k !== sigs.status) { sigs.status = k; drawStatus(stc, X); stTex.needsUpdate = true; } }
    // switches
    { const X = { gore: settings.get('gore'), mic: settings.get('mic') !== false, voice: S.voice, vol: volume() }, k = X.gore + X.mic + X.voice + X.vol; if (k !== sigs.sw) { sigs.sw = k; drawSwitches(swc, X); swTex.needsUpdate = true; } }
    // the chosen statue glows
    const q = peds[sel]; if (q) chosenGlow.position.set(q.top.x, q.top.y + 1.05, q.top.z);
  }
  if (settings.on) for (const k of ['volume', 'gore', 'mic', 'pickMap', 'pickMonster']) settings.on(k, () => { if (k === 'pickMap' && ['forest', 'ward'].includes(settings.get('pickMap'))) selMap = settings.get('pickMap'); if (k === 'pickMonster') { const i = mons.findIndex(m => m.id === settings.get('pickMonster')); if (i >= 0) sel = i; } if (S) refresh(); });
  if (progress.on) progress.on(() => { if (S) refresh(); });
  refresh();

  // ---- statues: built as soon as the monster models are loaded
  function statues() {
    if (!loadMonsterBody) return true; let all = true;
    for (const q of peds) { if (q.body) continue; const kind = mons[q.i] && mons[q.i].id; if (!kind) continue; let b = null; try { b = loadMonsterBody(kind); } catch { b = null; } if (!b) { all = false; continue; }
      q.body = b; q.pose = statuePose(kind); b.group.position.copy(q.top); b.group.rotation.set(0, q.yaw + Math.PI, 0); b.group.scale.setScalar(STATUE_SCALE); hall.add(b.group); // the body looks along -z: turn it to face the room
      if (b.setHandFire && kind === 'tallow') b.setHandFire(1.3, 1.6); for (let k = 0; k < 40; k++) b.update(.05, q.pose); b.group.updateMatrixWorld(true); try { seat(q); } catch (e) { console.warn('statue', kind, e); } q.dark = -1; } // a statue that can't be seated still stands; it never stops the game loading
    if (S) refresh(); return all;
  }
  let statuesDone = statues();
  // Stand it on the block: skin the posed mesh once on the CPU and drop it until its lowest point over the block touches the wood.
  function seat(q) {
    const o = q.body.mesh, g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, D = o.skeleton && o.skeleton.boneMatrices; if (!pos || !si || !sw || !D) return;
    const P = new V3(), V = new V3(), mm = new M4(); let lo = 1e9; o.updateMatrixWorld(true);
    for (let k = 0; k < pos.count; k += 3) { P.set(0, 0, 0); for (let j = 0; j < 4; j++) { const w = sw.getComponent(k, j); if (!w) continue; mm.fromArray(D, si.getComponent(k, j) * 16); V.fromBufferAttribute(pos, k).applyMatrix4(mm); P.addScaledVector(V, w); } P.applyMatrix4(o.matrixWorld); if (Math.hypot(P.x - q.top.x, P.z - q.top.z) < .5) lo = Math.min(lo, P.y); }
    if (lo < 1e8 && Math.abs(lo - q.top.y) < .3) { q.body.group.position.y += q.top.y + .004 - lo; q.body.group.updateMatrixWorld(true); }
  }
  function breathe(q, dt) { // the chosen monster comes alive on its block; the others stay stone still
    const P = q.pose, B = P.base, t = (q.t += dt), s = Math.sin(t * 1.7), c = Math.sin(t * .9 + 1);
    P.head.pos.set(B.head[0], B.head[1] + .012 * s, B.head[2]); P.left.pos.set(B.l[0] - .02 * c, B.l[1] + .03 * s, B.l[2] - .02 * c); P.right.pos.set(B.r[0] + .02 * c, B.r[1] + .03 * Math.sin(t * 1.7 + .8), B.r[2] - .02 * c);
    P.fingers.left.grip = P.fingers.right.grip = Math.min(1, B.f[1] + .15 * (.5 + .5 * s)); if (q.body.setMouth) q.body.setMouth(.25 + .25 * (.5 + .5 * Math.sin(t * 2.3))); q.body.update(dt, P);
  }

  // ---- pressing
  const stats = { fires: 0, by: {} }; // for tests
  function fire(it) {
    if (it.cool > 0) return; stats.fires++; stats.by[it.id] = (stats.by[it.id] || 0) + 1; it.cool = it.act === 'minus' || it.act === 'plus' ? .12 : .35; say('key', .9, it.act === 'main' ? .7 : 1, it.mesh.getWorldPosition(snd));
    if (it.act === 'tag') { if (it.arg < mons.length && it.arg !== sel) { sel = it.arg; settings.set('pickMonster', mons[sel].id); const q = peds[sel]; if (CRY[mons[sel].id]) say(CRY[mons[sel].id], .55, 1, q.top); } }
    else if (it.act === 'vmap' || it.act === 'vmode') { const B = S && S.btm, isMap = it.act === 'vmap', m = B && (isMap ? B.maps : B.modes)[it.arg];
      if (!m || B.ph !== (isMap ? 'mapvote' : 'modevote')) say('key', .6, .55); // not open (yet): a dull click
      else { if (isMap) pend.map = m.id; else pend.mode = m.id; T.pend = 2; say('menu_open', .35, 1.25, it.mesh.getWorldPosition(snd)); try { if (isMap) { if (onVoteMap) onVoteMap(m.id); } else if (onVoteMode) onVoteMode(m.id); } catch (e) { console.warn('vote', e); } } }
    else if (it.act === 'gore') settings.set('gore', it.arg);
    else if (it.act === 'mic') settings.set('mic', settings.get('mic') === false);
    else if (it.act === 'minus' || it.act === 'plus') { const n = volume() + (it.act === 'plus' ? 1 : -1); if (n >= 0 && n <= 10) settings.set('volume', n); }
    else if (it.act === 'main') { refresh(); say('menu_open', .5, .9, it.mesh.getWorldPosition(snd));
      if (main.act === 'gorilla') { if (onGorilla) onGorilla(); } else if (main.act === 'start') { if (onStart) onStart(); } else if (main.act === 'become' && mons[sel]) { if (onBecome) onBecome(mons[sel].id, S.btm ? null : selMap); } else say('key', .6, .55); }
    refresh();
  }
  const atItem = (p, x, y, m = 0) => { let b = null; for (let i = 0; i < p.items.length; i++) { const it = p.items[i]; if (Math.abs(x - it.x) < it.w / 2 + m && Math.abs(y - it.y) < it.h / 2 + m && (!b || surf(it) > surf(b))) b = it; } return b; };
  const surf = it => it.z + (it.face || 0); // the pressable face, panel space
  const tip = new V3(), ro = new V3(), rd = new V3(), hitL = new V3(), hitW = new V3(), v = new V3();
  function fingers(tips) { // dt comes in T.dt: a double passed to a function that is not inlined gets boxed
    const dt = T.dt; let near = false;
    for (let pi = 0; pi < panels.length; pi++) { const P = panels[pi];
      for (let h = 0; h < 2; h++) {
        const K = P.hands[h], p = tips ? tips[h] : null; if (K.t > 0) K.t -= dt;
        if (!p) { K.key = null; K.armed = K.has = false; continue; }
        tip.copy(p).applyMatrix4(P.inv); tip.z -= TIP_R;
        if (Math.abs(tip.x) > P.hw + .12 || Math.abs(tip.y) > P.hh + .12 || tip.z > .3 || tip.z < -.25) { K.key = null; K.armed = K.has = false; continue; } // far from this panel
        if (tip.z < .16 && Math.abs(tip.x) < P.hw + .06 && Math.abs(tip.y) < P.hh + .06) near = true;
        const over = atItem(P, tip.x, tip.y), face = over ? surf(over) : .02, depth = face - tip.z;
        if (K.key) { // finger is in a button: follow it until it backs out or slides off
          const it = K.key, d = surf(it) - tip.z; if (d < -.002 || d > .14 || Math.abs(tip.x - it.x) > it.w / 2 + GRIP || Math.abs(tip.y - it.y) > it.h / 2 + GRIP) { K.key = null; K.armed = d < -.002; }
          else { it.want = Math.max(it.want, Math.min(it.travel, Math.max(0, d))); it.hot = 1; K.rest = d > it.fire ? K.rest + dt : 0; if (!it.down && d > it.fire && K.t <= 0 && T.age > .2 && (!it.slow || K.rest > HOLD)) { it.down = true; K.t = .18; fire(it); } }
        } else if (depth < -.004) { K.armed = true; if (over && depth > -.05) over.hot = Math.max(over.hot, 1 + depth / .05); }
        else if (K.armed && K.has && T.age > .2) { // crossed the surface since the last frame: which button did it go in through?
          const z0 = K.prev.z, z1 = tip.z, lvl = face + .005, f = z0 > z1 ? Math.min(1, Math.max(0, (z0 - lvl) / (z0 - z1))) : 1, x = K.prev.x + (tip.x - K.prev.x) * f, y = K.prev.y + (tip.y - K.prev.y) * f;
          const poke = z0 - z1 > .5 * Math.hypot(tip.x - K.prev.x, tip.y - K.prev.y), it = poke ? atItem(P, x, y) : null; K.armed = false;
          if (it && depth < .14) { K.key = it; K.rest = 0; it.want = Math.min(it.travel, Math.max(0, surf(it) - tip.z)); if (!it.slow && surf(it) - tip.z > it.fire && K.t <= 0 && !it.down) { it.down = true; K.t = .18; fire(it); } }
        }
        K.prev.copy(tip); K.has = true;
      }
    }
    return near;
  }
  function laser(ray, near) {
    const dt = T.dt; let show = false, best = null, bt = 1e9, bx = 0, by = 0;
    if (ray && !near) for (let pi = 0; pi < panels.length; pi++) { const P = panels[pi];
      ro.copy(ray.origin).applyMatrix4(P.inv); rd.copy(ray.dir).transformDirection(P.inv); if (!(rd.z < -.05 && ro.z > .02)) continue;
      const t = (.02 - ro.z) / rd.z, x = ro.x + rd.x * t, y = ro.y + rd.y * t; if (t > 0 && t < bt && t < LASER && Math.abs(x) < P.hw + .04 && Math.abs(y) < P.hh + .04) { best = P; bt = t; bx = x; by = y; } }
    hover = null;
    if (best) { const P = best; ro.copy(ray.origin).applyMatrix4(P.inv); rd.copy(ray.dir).transformDirection(P.inv); const it = atItem(P, bx, by, .004); let t = bt, z = .004;
      if (it) { z = surf(it) - it.d; t = (z - ro.z) / rd.z; } hitL.set(ro.x + rd.x * t, ro.y + rd.y * t, z + .0025); show = true; hover = it; if (it) it.hot = 1;
      if (ray.pressed && trigUp && it && T.age > .2) { it.auto = .10; it.down = true; trigUp = false; T.trig = 1; fire(it); }
      hitW.copy(hitL).applyMatrix4(P.obj.matrixWorld); dot.position.copy(hitW); dot.quaternion.copy(P.q); dot.scale.setScalar(ray.pressed ? .7 : 1);
      v.subVectors(hitW, ray.origin); const L = v.length(), s = Math.min(.06, L * .3); beam.position.copy(ray.origin).addScaledVector(v, s / L); beam.scale.set(1, 1, Math.max(.001, L - s)); beam.lookAt(hitW); }
    if (ray) { if (!ray.pressed) { trigUp = true; T.trig = 0; } else if ((T.trig += dt) > .15) trigUp = false; } else trigUp = false;
    beam.visible = dot.visible = show; return show;
  }

  function update(dt, headPos, tips, ray) {
    dt = Math.max(0, Math.min(.1, +dt || 0)); time.value.x = (time.value.x + dt) % 1000; if (T.gone > 0) T.gone -= dt;
    const was = inside; inside = isInside(headPos); hall.visible = inside; door.visible = !inside && !!headPos && (!world || !world.areaAt || world.areaAt(headPos) === 'lobby');
    if (!inside) { if (was) { for (const P of panels) for (const K of P.hands) { K.key = null; K.armed = K.has = false; } beam.visible = dot.visible = false; } busy = false; return; }
    if (!was) { T.age = 0; T.poll = 0; trigUp = false; for (let i = 0; i < items.length; i++) { const it = items[i]; it.d = it.want = it.auto = it.cool = 0; it.down = false; } }
    T.age += dt; if (T.pend > 0) T.pend -= dt; if ((T.poll -= dt) <= 0) { T.poll = .25; refresh(); } if (!statuesDone && (T.wait -= dt) <= 0) { T.wait = 1; statuesDone = statues(); }
    for (let i = 0; i < items.length; i++) { const it = items[i]; it.want = 0; if (it.cool > 0) it.cool -= dt; if (it.auto > 0) it.auto -= dt; }
    T.dt = dt; const near = fingers(tips), aimed = laser(ray, near); busy = near || aimed;
    for (let i = 0; i < items.length; i++) { const it = items[i], want = Math.max(it.want, it.auto > 0 ? it.travel : 0);
      if (it.down && want < REARM && it.auto <= 0) it.down = false; it.d += (want - it.d) * Math.min(1, dt * (want > it.d ? 80 : 22)); if (Math.abs(it.d - want) < .0002) it.d = want;
      it.mesh.position.z = it.z - it.d; const chosen = it.act === 'tag' && it.arg === sel, b = it.act === 'main' && !main.on ? .6 : it.bright >= 0 ? it.bright : chosen ? 1 : .86; const lit = Math.min(1.08, b + .12 * it.hot); if (lit !== it.lit) { it.lit = lit; it.mesh.material.color.setScalar(lit); } it.hot = Math.max(0, it.hot - dt * 6); }
    const q = peds[sel]; T.breath += dt; if (q && q.body && T.breath > 1 / 24) { breathe(q, T.breath); T.breath = 0; } // a slow breath: 24 times a second is plenty
  }
  // for tests and tools: every pressable thing, where its face is (world) and which way it faces
  const buttons = () => items.map(it => { const p = new V3(it.x, it.y, surf(it)).applyMatrix4(it.p.obj.matrixWorld), n = new V3(0, 0, 1).applyQuaternion(it.p.q); return { id: it.id, pos: p, normal: n, slow: it.slow, size: [it.w, it.h] }; });
  function dispose() { for (const t of [atlasTex, signTex, tagTex, countTex, mainTex, stTex, swTex, ...boards.map(b => b.tex)]) t.dispose(); group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); for (const q of peds) if (q.body && q.body.dispose) q.body.dispose(); group.removeFromParent(); }
  if (scene) scene.add(group);
  return { group, door, hall, colliderParts, portals, box, update, isInside, portalAt, buttons, dispose, refresh, stats,
    get busy() { return busy; }, get inside() { return inside; }, get selected() { return mons[sel] && mons[sel].id; }, get map() { return S && S.btm ? S.btm.myMap : selMap; }, get boards() { return boards; }, get statues() { return peds.map(q => q.body); }, get main() { return main; } };
}
