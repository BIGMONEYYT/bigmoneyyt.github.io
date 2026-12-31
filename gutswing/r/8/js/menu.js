// BE THE MONSTER: a slab of meat-locker wall that hangs in front of you. Three paper butcher tags on hooks, one big red button,
// your level, the gore setting and the mic. Poke it with either index finger or point the laser and pull the trigger.
// It has no collider and never touches movement. Pressing the big button puts you in the pick for the next round
// (monster.js / modes.js decide who is picked); levels and unlocks come from progress.js.
import * as THREE from 'three';
import { progress } from './progress.js';
const V3 = THREE.Vector3;
const W = .75, H = .71, DIST = .65, DROP = .16, FAR = 2.5;
const CW = .212, CH = .300, CARD_Y = .180, CARD_X = [-.236, 0, .236], RAIL_Y = .353;
const TRAVEL = .012, FIRE = .0075, REARM = .003, TIP_R = .009, GRIP = .012; // metres
const INK = '#241010', PAPER = '#d8c49c', PAPER2 = '#bfa676', RED = '#a8140c', WET = '#d4220f', CREAM = '#fff1d6';
const FAM = '"Roboto Condensed","sans-serif-condensed","Arial Narrow",Roboto,"Helvetica Neue",Impact,sans-serif';
const R3 = -.185, R4 = -.2765; // the gore + mic row, the bottom row
const CTL = [ // id, x, y, w, h, position in the control sheet (px)
  { id: 'level', x: 0, y: -.0035, w: .702, h: .044, px: 0, py: 232, still: true },
  { id: 'main', x: 0, y: -.088, w: .470, h: .082, px: 0, py: 0 },
  { id: 'gorelabel', x: -.301, y: R3, w: .100, h: .066, px: 0, py: 552, still: true },
  { id: 'goo', gore: 'goo', x: -.1715, y: R3, w: .135, h: .066, px: 280, py: 552 },
  { id: 'bloody', gore: 'bloody', x: -.0285, y: R3, w: .135, h: .066, px: 655, py: 552 },
  { id: 'feral', gore: 'feral', x: .1145, y: R3, w: .135, h: .066, px: 1030, py: 552 },
  { id: 'mic', x: .2775, y: R3, w: .147, h: .066, px: 1405, py: 552 },
  { id: 'stump', x: -.2295, y: R4, w: .243, h: .066, px: 0, py: 362 },
  { id: 'minus', x: -.049, y: R4, w: .066, h: .066, px: 668, py: 362 },
  { id: 'plus', x: .1525, y: R4, w: .066, h: .066, px: 860, py: 362 },
  { id: 'close', x: .2815, y: R4, w: .139, h: .066, px: 1400, py: 362 },
  { id: 'gauge', x: .0518, y: R4, w: .124, h: .066, px: 1050, py: 362, still: true },
];
const PX = 2700, SHEET = [2048, 1024], CARD_PX = [572, 810];
const GORE = { goo: 'GOO', bloody: 'BLOODY', feral: 'FERAL' };
export const LAYOUT = { W, H, CTL, CW, CH, CARD_X, CARD_Y, PX, SHEET, CARD_PX }; // for tests and tools

const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texture = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
const font = (g, px, w = 900) => { if ('fontStretch' in g) g.fontStretch = 'condensed'; g.font = `${w} ${px}px ${FAM}`; };
// text that always fits its space, whatever condensed font the headset has
function label(g, t, x, y, px, max, col, align = 'center', w = 900) { g.save(); font(g, px, w); g.textBaseline = 'middle'; g.textAlign = align; g.fillStyle = col; const m = g.measureText(t).width, k = m > max ? max / m : 1; g.translate(x, y); g.scale(k, k < .8 ? k / .8 : 1); g.fillText(t, 0, 0); g.restore(); }
function wrap(g, t, max) { const out = []; let l = ''; for (const w of String(t).split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > max) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }
const poly = (g, p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };

// ---- convex slab with a bevelled rim. uv(x,y) maps the front; rim and sides are vertex-coloured on a white texel.
function slab(pts, depth, bevel, uv, white, face = [1, 1, 1], rim = [.8, .8, .8]) {
  const n = pts.length, pos = [], uvs = [], col = [], idx = []; let cx = 0, cy = 0; for (const p of pts) { cx += p[0] / n; cy += p[1] / n; }
  const inset = pts.map((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], e = (u, v) => { const dx = v[0] - u[0], dy = v[1] - u[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }, m = e(a, p), q = e(p, b), k = 1 + m[0] * q[0] + m[1] * q[1]; return [p[0] + (m[0] + q[0]) / k * bevel, p[1] + (m[1] + q[1]) / k * bevel]; });
  const put = (x, y, z, u, c) => { pos.push(x, y, z); uvs.push(...u); col.push(...c); return pos.length / 3 - 1; };
  const c0 = put(cx, cy, depth, uv(cx, cy), face), f = inset.map(p => put(p[0], p[1], depth, uv(p[0], p[1]), face)); for (let i = 0; i < n; i++) idx.push(c0, f[i], f[(i + 1) % n]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, ny = -(pts[j][0] - pts[i][0]), l = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) || 1, s = .62 + .48 * ny / l, c = rim.map(v => v * s), d = c.map(v => v * .55);
    const a = put(...inset[i], depth, white, c), b = put(...inset[j], depth, white, c), e = put(...pts[j], depth - bevel, white, c), h = put(...pts[i], depth - bevel, white, c); idx.push(a, h, e, a, e, b);
    const p = put(...pts[i], depth - bevel, white, d), q = put(...pts[j], depth - bevel, white, d), r = put(...pts[j], 0, white, d), t = put(...pts[i], 0, white, d); idx.push(p, t, r, p, r, q); }
  return { pos, uvs, col, idx };
}
function geo(list) { const pos = [], uv = [], col = [], idx = []; for (const o of list) { const b = pos.length / 3; for (const v of o.pos) pos.push(v); for (const v of o.uvs) uv.push(v); for (const v of o.col) col.push(v); for (const v of o.idx) idx.push(v + b); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g; }
const ccw = p => { let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); return a < 0 ? p.slice().reverse() : p; };
const rect = (w, h, c) => ccw([[-w / 2 + c, -h / 2], [w / 2 - c, -h / 2], [w / 2, -h / 2 + c], [w / 2, h / 2 - c], [w / 2 - c, h / 2], [-w / 2 + c, h / 2], [-w / 2, h / 2 - c], [-w / 2, -h / 2 + c]]);
const TAG = ccw([[-CW / 2, -CH / 2], [CW / 2, -CH / 2], [CW / 2, CH / 2 - .040], [CW / 2 - .044, CH / 2], [-CW / 2 + .044, CH / 2], [-CW / 2, CH / 2 - .040]]);
function rod(path, r, col, white, sides = 8) { // bent steel, lit from above
  const pos = [], uvs = [], c = [], idx = [], P = path.map(p => new V3(...p)), t = new V3(), u = new V3(0, 0, 1), v = new V3(); const n = P.length;
  for (let i = 0; i < n; i++) { t.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(); u.addScaledVector(t, -u.dot(t)); if (u.lengthSq() < 1e-6) u.set(1, 0, 0).addScaledVector(t, -t.x); u.normalize(); v.crossVectors(t, u); for (let k = 0; k <= sides; k++) { const a = k / sides * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), ny = u.y * x + v.y * y, nz = u.z * x + v.z * y; pos.push(P[i].x + (u.x * x + v.x * y) * r, P[i].y + ny * r, P[i].z + nz * r); uvs.push(...white); const s = .34 + .46 * Math.max(0, ny) + .22 * Math.max(0, nz) + .55 * Math.pow(Math.max(0, ny * .75 + nz * .66), 14); c.push(...col.map(q => Math.min(1, q * s))); } }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = i * (sides + 1) + k, b = a + 1, d = a + sides + 1, e = d + 1; idx.push(a, b, e, a, e, d); } return { pos, uvs, col: c, idx };
}

// ---- pictures
function drawBoard(c) {
  const g = c.getContext('2d'), w = c.width, h = c.height, R = rng(5); g.fillStyle = '#2b1512'; g.fillRect(0, 0, w, h);
  const T = 128; for (let y = -20, r = 0; y < h; y += T, r++) for (let x = -(r % 2) * 64; x < w; x += T) { const v = R(), l = g.createLinearGradient(x, y, x + 30, y + T); l.addColorStop(0, `rgb(${74 + v * 16},${36 + v * 8},${30 + v * 7})`); l.addColorStop(1, `rgb(${46 + v * 12},${21 + v * 5},${18 + v * 5})`); g.fillStyle = l; g.fillRect(x + 3, y + 3, T - 6, T - 6); g.fillStyle = 'rgba(255,214,180,.13)'; g.fillRect(x + 3, y + 3, T - 6, 3); g.fillRect(x + 3, y + 3, 3, T - 6); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 3, y + T - 7, T - 6, 4); if (R() < .16) { g.strokeStyle = 'rgba(8,3,2,.7)'; g.lineWidth = 2; g.beginPath(); let a = x + 10 + R() * 60, b = y + 4; g.moveTo(a, b); while (b < y + T - 6) { a += (R() - .5) * 26; b += 14 + R() * 14; g.lineTo(a, b); } g.stroke(); } }
  for (const [x, y, a, l] of [[.09, .30, 26, .30], [.115, .33, 13, .46], [.90, .24, 20, .26], [.875, .27, 10, .42], [.62, .62, 12, .14]]) { const X = x * w, Y = y * h, L = l * h; g.fillStyle = 'rgba(104,10,6,.62)'; g.beginPath(); g.moveTo(X - a, Y); g.quadraticCurveTo(X - a * .3, Y + L * .4, X - a * .22, Y + L); g.arc(X, Y + L, a * .26, Math.PI, 0, true); g.quadraticCurveTo(X + a * .3, Y + L * .35, X + a, Y); g.closePath(); g.fill(); g.beginPath(); g.ellipse(X, Y, a * 1.7, a * 1.1, .3, 0, 7); g.fill(); }
  const v = g.createRadialGradient(w / 2, h * .42, h * .2, w / 2, h * .5, w * .66); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(6,2,1,.78)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
  const s = g.createLinearGradient(0, 0, 0, h * .3); s.addColorStop(0, 'rgba(0,0,0,.55)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(0, 0, w, h * .3); g.fillStyle = '#fff'; g.fillRect(0, 0, 10, 10);
}
function placeholder(g, m, x, y, w, h) { // only seen until the real portrait has loaded
  const c = '#' + new THREE.Color(m.color ?? 0xd8c49c).getHexString(), l = g.createRadialGradient(x + w * .5, y + h * .38, 10, x + w * .5, y + h * .45, h * .75); l.addColorStop(0, '#4a2016'); l.addColorStop(1, '#0d0504'); g.fillStyle = l; g.fillRect(x, y, w, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h);
  g.fillStyle = '#050202'; g.strokeStyle = c; g.lineWidth = 3; const E = (a, b, p, q, r = 0) => { g.beginPath(); g.ellipse(a, b, p, q, r, 0, 7); g.fill(); }, broad = m.id === 'knucklewright' ? 1.35 : m.id === 'choirmaw' ? .8 : 1.08; E(0, -h * .1, w * .40 * broad, h * .42); E(0, -h * (.56 + (broad < 1 ? .1 : 0)), w * (broad > 1.2 ? .11 : .17), h * .15); for (const s of [-1, 1]) { E(s * w * .36 * broad, -h * .18, w * .11 * broad, h * .32, s * -.22); g.fillStyle = c; E(s * w * .055, -h * (.57 + (broad < 1 ? .1 : 0)), 8, 6); g.fillStyle = '#050202'; } g.restore();
}
// st: { you, pick, locked, need } — this is you, you are in the pick with it, still locked and the level it needs
function stamp(g, x, y, r, w, h, fill, edge, lines) { g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = fill; poly(g, [[-w / 2 + 4, -h / 2], [w / 2, -h / 2 - 4], [w / 2 + 4, h / 2], [-w / 2, h / 2 + 4]]); g.fill(); g.strokeStyle = edge; g.lineWidth = 4; poly(g, [[-w / 2 + 16, -h / 2 + 11], [w / 2 - 12, -h / 2 + 7], [w / 2 - 8, h / 2 - 11], [-w / 2 + 12, h / 2 - 7]]); g.stroke(); for (const [t, dy, px, col] of lines) label(g, t, 0, dy, px, w - 50, col); g.restore(); }
function drawCard(g, x0, m, art, st, seed) {
  const [w, h] = CARD_PX, R = rng(seed); g.save(); g.translate(x0, 0); const l = g.createLinearGradient(0, 0, w * .2, h); l.addColorStop(0, '#e4d3ac'); l.addColorStop(.5, PAPER); l.addColorStop(1, PAPER2); g.fillStyle = l; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < .5 ? '90,60,30' : '255,246,220'},${R() * .16})`; g.fillRect(R() * w, R() * h, 1 + R() * 9, 1 + R()); }
  for (let i = 0; i < 4; i++) { const x = R() * w, y = R() * h, r = 30 + R() * 80, q = g.createRadialGradient(x, y, r * .2, x, y, r); q.addColorStop(0, 'rgba(120,78,34,.0)'); q.addColorStop(.86, 'rgba(120,78,34,.10)'); q.addColorStop(1, 'rgba(120,78,34,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }
  // eyelet, with the level it needs on one side and whether you have it on the other
  g.fillStyle = '#7d4f25'; g.beginPath(); g.arc(w / 2, 47, 33, 0, 7); g.fill(); g.fillStyle = '#b97b3e'; g.beginPath(); g.arc(w / 2, 45, 30, 0, 7); g.fill(); g.fillStyle = '#e0a765'; g.beginPath(); g.arc(w / 2 - 4, 40, 25, 3.4, 5.6); g.lineWidth = 5; g.strokeStyle = '#e9bd84'; g.stroke(); g.fillStyle = '#130706'; g.beginPath(); g.arc(w / 2, 47, 19, 0, 7); g.fill();
  label(g, 'LEVEL ' + st.need, w * .245, 50, 44, w * .36, INK, 'center', 800); label(g, st.locked ? 'LOCKED' : 'UNLOCKED', w * .755, 50, 44, w * .36, st.locked ? RED : '#2f5a1c', 'center', 800);
  const px = 32, py = 96, pw = w - 64, ph = 522; g.fillStyle = INK; g.fillRect(px - 6, py - 6, pw + 12, ph + 12);
  if (art) { const s = Math.max(pw / art.width, ph / art.height), sw = pw / s, sh = ph / s; g.drawImage(art, (art.width - sw) / 2, (art.height - sh) * .35, sw, sh, px, py, pw, ph); } else placeholder(g, m, px, py, pw, ph);
  if (st.locked) { g.fillStyle = 'rgba(14,6,4,.66)'; g.fillRect(px, py, pw, ph); }
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 8; g.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
  label(g, String(m.name || m.id).toUpperCase(), w / 2, py + ph + 46, 74, w - 56, st.locked ? '#6d5236' : RED);
  if (m.power) label(g, String(m.power).toUpperCase(), w / 2, py + ph + 92, 34, w - 44, '#6b1a10', 'center', 800);
  font(g, 33, 700); const lines = wrap(g, m.blurb || '', w - 50).slice(0, m.power ? 2 : 3), y0 = py + ph + (m.power ? 130 : 112), step = m.power ? 34 : 36; lines.forEach((t, i) => label(g, t, w / 2, y0 + i * step, 33, w - 40, INK, 'center', 700));
  if (st.locked) stamp(g, w / 2, py + ph * .46, -.09, 420, 170, 'rgba(20,9,7,.93)', '#b8a17a', [['LOCKED', -28, 82, '#efe0bc'], ['REACH LEVEL ' + st.need, 44, 46, '#e8a33c']]);
  else if (st.you) stamp(g, w / 2, py + ph - 62, -.07, 400, 84, 'rgba(168,20,12,.94)', CREAM, [['THIS IS YOU', 1, 56, CREAM]]);
  else if (st.pick) stamp(g, w / 2, py + ph - 62, .05, 400, 84, 'rgba(36,16,16,.92)', '#e8a33c', [['IN THE PICK', 1, 56, '#f0dfb9']]);
  g.restore();
}
function drawControls(c, S, vol, main, X) {
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.fillRect(c.width - 24, c.height - 24, 24, 24);
  const at = id => { const q = CTL.find(k => k.id === id); return [q.px, q.py, q.w * PX, q.h * PX]; };
  const enamel = (id, a, b, seed) => { const [x, y, w, h] = at(id), R = rng(seed), l = g.createLinearGradient(0, y, 0, y + h); l.addColorStop(0, a); l.addColorStop(1, b); g.fillStyle = l; g.fillRect(x, y, w, h); for (let i = 0; i < w * h / 900; i++) { g.fillStyle = R() < .5 ? 'rgba(0,0,0,.07)' : 'rgba(255,230,200,.05)'; g.fillRect(x + R() * w, y + R() * h, 2 + R() * 14, 1 + R() * 2); } return [x, y, w, h]; };
  const RED_ON = ['#c71b0f', '#8d0f08'], OFF = ['#6f5d49', '#54432f'], PAP = ['#e2d0a8', '#b89f70'];
  { const on = main.on, [x, y, w, h] = enamel('main', ...(on ? RED_ON : OFF), 3); if (on) { g.fillStyle = 'rgba(255,190,150,.20)'; g.fillRect(x + 14, y + 12, w - 28, 7); }
    if (main.sub) { label(g, main.text, x + w / 2, y + h * .37, 92, w - 110, on ? CREAM : '#d9c7a4'); label(g, main.sub, x + w / 2, y + h * .77, 46, w - 90, on ? '#ffd9b0' : '#f3dfb6', 'center', 800); } else label(g, main.text, x + w / 2, y + h * .53, 126, w - 90, on ? CREAM : '#d9c7a4'); }
  { // your level: a dark strip with a bar of XP towards the next one, and the next monster to unlock
    const [x, y, w, h] = at('level'); g.fillStyle = '#150807'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,214,180,.08)'; g.fillRect(x, y, w, 4);
    label(g, 'LEVEL ' + X.level, x + 160, y + h / 2 + 2, 70, 280, '#f0dfb9', 'center', 900);
    const bx = x + 320, bw = 880, by = y + 34, bh = h - 68, f = X.need ? Math.max(0, Math.min(1, X.have / X.need)) : 1; g.fillStyle = '#43271d'; g.fillRect(bx, by, bw, bh); g.fillStyle = '#e8a33c'; g.fillRect(bx, by, bw * f, bh); g.fillStyle = 'rgba(255,240,200,.25)'; g.fillRect(bx, by, bw * f, 6);
    for (let i = 1; i < 10; i++) { g.fillStyle = 'rgba(21,8,7,.55)'; g.fillRect(bx + bw * i / 10 - 2, by, 4, bh); }
    label(g, X.need ? X.have + ' / ' + X.need + ' XP' : 'TOP LEVEL', x + 1365, y + h / 2 + 2, 56, 300, '#f0dfb9', 'center', 800);
    label(g, X.next ? X.next.name + ' AT LEVEL ' + X.next.lvl : 'ALL MONSTERS UNLOCKED', x + 1700, y + h / 2 + 2, 46, 360, X.next ? '#ff8a6a' : '#b7e05a', 'center', 800);
  }
  { const [x, y, w, h] = at('gorelabel'); g.fillStyle = '#150807'; g.fillRect(x, y, w, h); label(g, 'GORE', x + w / 2, y + h / 2 + 3, 72, w - 30, '#f0dfb9'); }
  for (const id of ['goo', 'bloody', 'feral']) { const on = X.gore === id, [x, y, w, h] = enamel(id, ...(on ? RED_ON : PAP), id.length * 5); if (on) { g.fillStyle = 'rgba(255,190,150,.20)'; g.fillRect(x + 12, y + 10, w - 24, 6); } label(g, GORE[id], x + w / 2, y + h * .53, 74, w - 40, on ? CREAM : INK); }
  { const blocked = X.voice === 'denied', on = X.mic && !blocked, [x, y, w, h] = enamel('mic', ...(on ? PAP : ['#4a2a22', '#2c1712']), 19), ink = on ? INK : '#f0dfb9';
    label(g, blocked ? 'MIC BLOCKED' : on ? 'MIC ON' : 'MIC OFF', x + w / 2 + 44, y + h * .40, 68, w - 150, blocked ? '#ff8a6a' : ink); label(g, blocked ? 'ALLOW IN BROWSER' : 'VOICE CHAT', x + w / 2 + 44, y + h * .78, 36, w - 150, on ? '#5a4126' : '#cbb58c', 'center', 800);
    // a little microphone, struck through when off
    const mx = x + 62, my = y + h / 2; g.fillStyle = ink; g.beginPath(); g.ellipse(mx, my - 18, 17, 30, 0, 0, 7); g.fill(); g.strokeStyle = ink; g.lineWidth = 7; g.beginPath(); g.arc(mx, my - 8, 30, .15, Math.PI - .15); g.stroke(); g.fillRect(mx - 4, my + 20, 8, 22); g.fillRect(mx - 20, my + 40, 40, 7);
    if (!on) { g.strokeStyle = blocked ? '#ff8a6a' : '#e8a33c'; g.lineWidth = 9; g.beginPath(); g.moveTo(mx - 36, my - 50); g.lineTo(mx + 36, my + 46); g.stroke(); } }
  const small = (id, t, px, a = '#e2d0a8', b = '#b89f70', ink = INK) => { const [x, y, w, h] = enamel(id, a, b, id.length * 7); label(g, t, x + w / 2, y + h * .53, px, w - 44, ink); };
  small('stump', 'GO TO THE STUMP', 74); small('close', 'CLOSE', 78, '#4a2a22', '#2c1712', '#f0dfb9');
  for (const [id, s, dim] of [['minus', 0, vol <= 0], ['plus', 1, vol >= 10]]) { const [x, y, w, h] = enamel(id, '#e2d0a8', '#b89f70', 11 + s), cx = x + w / 2, cy = y + h / 2; g.fillStyle = dim ? '#9b8259' : INK; g.fillRect(cx - 47, cy - 13, 94, 26); if (s) g.fillRect(cx - 13, cy - 47, 26, 94); }
  { const [x, y, w, h] = at('gauge'); g.fillStyle = '#150807'; g.fillRect(x, y, w, h); label(g, vol <= 0 ? 'SOUND OFF' : 'VOLUME ' + vol, x + w / 2, y + 48, 56, w - 24, '#f0dfb9', 'center', 800); for (let i = 0; i < 10; i++) { const bh = 22 + i * 5.2; g.fillStyle = i < vol ? (i > 7 ? WET : '#e8a33c') : '#43271d'; g.fillRect(x + 21 + i * 30, y + h - 18 - bh, 22, bh); } }
}

// What the big button says and does for the card that is up. S: the game's menuState(); m: that card's monster; P: progress.
export function menuMain(S, m, P = progress) {
  const name = m ? String(m.name).toUpperCase() : 'MONSTER', locked = !!m && !P.isUnlocked(m.id), need = m ? P.needs(m.id) : 1;
  if (S.isMonster) return { on: true, text: 'BACK TO GORILLA', sub: S.phase === 'hunt' ? 'GIVES THE ROUND UP. NO XP' : '', act: 'gorilla' };
  if (!S.canBecome) return { on: false, text: 'NOT RIGHT NOW', sub: String(S.reason || 'WAIT A MOMENT').toUpperCase() };
  if (S.inPick && (!m || S.inPick === m.id || locked)) return { on: true, text: S.hunter ? 'IN THE NEXT PICK' : 'IN THE PICK', sub: S.phase === 'pick' && S.left > 0 ? 'PICKING IN ' + S.left + '. TAP TO LEAVE' : 'TAP TO LEAVE', act: 'gorilla' };
  if (locked) return { on: false, text: 'LOCKED', sub: 'REACH LEVEL ' + need };
  if (S.inPick) return { on: true, text: 'SWITCH TO ' + name, sub: 'YOU STAY IN THE PICK', act: 'become' };
  if (S.hunter) return { on: true, text: String(S.hunter).toUpperCase() + ' IS THE MONSTER', sub: 'TAP TO JOIN THE NEXT PICK AS ' + name, act: 'become' };
  return { on: true, text: 'BE THE MONSTER', sub: 'JOIN THE PICK AS ' + name, act: 'become' };
}

export function createMenu({ scene, settings, audio, getState, onBecome, onGorilla, onStump }) {
  const group = new THREE.Group(); group.name = 'monster-menu'; group.visible = false; scene.add(group);
  const M = (map, o = {}) => new THREE.MeshBasicMaterial({ map, vertexColors: true, fog: false, toneMapped: false, ...o });
  // ---- wall slab, rail, hooks
  const bc = canvas(1024, Math.round(1024 * H / W)); drawBoard(bc); const boardTex = texture(bc), bw = [.004, .996];
  const parts = [slab(rect(W, H, .02), .016, .006, (x, y) => [x / W + .5, y / H + .5], bw, [1, 1, 1], [.44, .42, .40])];
  parts.push(rod([[-W / 2 + .018, RAIL_Y - .004, .036], [W / 2 - .018, RAIL_Y - .004, .036]], .0075, [.86, .86, .84], bw, 10)); for (const s of [-1, 1]) parts.push(rod([[s * (W / 2 - .03), RAIL_Y - .004, .036], [s * (W / 2 - .03), RAIL_Y - .004, .014]], .010, [.62, .60, .58], bw, 10));
  const board = new THREE.Mesh(geo(parts), M(boardTex)); board.position.z = -.016; group.add(board);
  // ---- tags
  let mons = (getState && getState().monsters) || []; const cc = canvas(CARD_PX[0] * 3 + 24, CARD_PX[1]), cardTex = texture(cc), arts = {};
  const top = (x, y, z = 0) => new V3(x, y, z), hook = rod(new THREE.CatmullRomCurve3([top(0, CH / 2 - .030, .006), top(.0055, CH / 2 - .026, .013), top(.0065, CH / 2 - .014, .016), top(.001, CH / 2 + .002, .015), top(-.0065, CH / 2 + .016, .013), top(-.008, CH / 2 + .029, .014), top(0, CH / 2 + .0385, .016), top(.0075, CH / 2 + .032, .017)]).getPoints(22).map(p => p.toArray()), .0026, [.95, .94, .92], [.9975, .5], 7);
  const cards = [0, 1, 2].map(i => { const f = (x, y) => [(CARD_PX[0] * (i + .5 + x / CW)) / cc.width, y / CH + .5]; const m = new THREE.Mesh(geo([slab(TAG, .005, .0016, f, [.9975, .5], [1, 1, 1], [.86, .76, .56]), hook]), M(cardTex)); m.position.set(CARD_X[i], CARD_Y, .012); group.add(m); return m; });
  // ---- buttons
  const sc = canvas(...SHEET), ctlTex = texture(sc), wh = [(SHEET[0] - 12) / SHEET[0], 12 / SHEET[1]], RIM = { main: [.86, .20, .13], close: [.42, .26, .20], gauge: [.30, .28, .26], level: [.30, .28, .26], gorelabel: [.30, .28, .26] };
  const items = CTL.map(q => { const g = geo([slab(rect(q.w, q.h, .007), q.still ? .004 : .020, q.still ? .0015 : .0035, (x, y) => [(q.px + (x / q.w + .5) * q.w * PX) / SHEET[0], 1 - (q.py + (.5 - y / q.h) * q.h * PX) / SHEET[1]], wh, [1, 1, 1], RIM[q.id] || [.84, .74, .55])]); const mesh = new THREE.Mesh(g, M(ctlTex)); mesh.position.set(q.x, q.y, 0); group.add(mesh); return { ...q, mesh, z: .020, d: 0, want: 0, auto: 0, cool: 0, down: false, hot: 0 }; }).filter(q => !q.still);
  cards.forEach((mesh, i) => items.push({ id: 'card' + i, card: i, x: CARD_X[i], y: CARD_Y, w: CW, h: CH, mesh, z: .017, d: 0, want: 0, auto: 0, cool: 0, down: false, hot: 0 }));
  // ---- laser and dot
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.0016, .0028, 1, 6, 1, true).translate(0, .5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: .55, fog: false, toneMapped: false, depthWrite: false }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(.0065, 20), new THREE.MeshBasicMaterial({ color: 0xfff1d6, fog: false, toneMapped: false })); beam.visible = dot.visible = false; beam.renderOrder = 6; dot.renderOrder = 7; beam.frustumCulled = false; group.add(beam, dot);

  let isOpen = false, sel = Math.max(0, mons.findIndex(m => m.id === settings.get('pickMonster'))), S = null, sig = '', cardSig = '', age = 0, poll = 0, scale = 1, trigUp = false, trigT = 1, hover = null, away = 0;
  const hands = [0, 1].map(() => ({ key: null, armed: false, t: 0, prev: new V3(), has: false })), tip = new V3(), inv = new THREE.Matrix4(), v = new V3(), hit = new V3(), ro = new V3(), rd = new V3(), fwd = new V3(), hp = new V3(), Y = new V3(0, 1, 0);
  const say = (name, gain, rate) => { if (audio) { try { audio.play(name, { pos: group.position.clone(), gain, rate }); } catch { /* no sound is fine */ } } };
  const volume = () => Math.max(0, Math.min(10, Math.round(settings.get('volume') ?? 6)));
  let main = null;
  const extra = () => { const t = progress.toNext(), lvl = progress.level(), next = mons.filter(m => progress.needs(m.id) > lvl).sort((a, b) => progress.needs(a.id) - progress.needs(b.id))[0];
    return { gore: settings.get('gore'), mic: settings.get('mic') !== false, voice: S.voice || 'off', level: lvl, have: t.have, need: t.need, next: next ? { name: String(next.name).toUpperCase(), lvl: progress.needs(next.id) } : null }; };
  function refresh() {
    S = getState(); if (S.monsters && S.monsters.length) mons = S.monsters;
    const st = mons.slice(0, 3).map(m => ({ you: S.isMonster && S.kind === m.id, pick: S.inPick === m.id, locked: !progress.isUnlocked(m.id), need: progress.needs(m.id) }));
    const c = st.map(q => +q.you + '' + +q.pick + +q.locked + q.need).join() + '|' + mons.map(m => m.id + (arts[m.id] ? 1 : 0)).join();
    if (c !== cardSig) { cardSig = c; const g = cc.getContext('2d'); g.clearRect(0, 0, cc.width, cc.height); mons.slice(0, 3).forEach((m, i) => drawCard(g, i * CARD_PX[0], m, arts[m.id], st[i], 40 + i)); g.fillStyle = '#fff'; g.fillRect(cc.width - 10, 0, 10, cc.height); cardTex.needsUpdate = true; }
    main = menuMain(S, mons[sel]); const X = extra(), n = [main.text, main.sub, main.on, volume(), X.gore, X.mic, X.voice, X.level, X.have, X.need, X.next && X.next.lvl].join('|'); if (n !== sig) { sig = n; drawControls(sc, S, volume(), main, X); ctlTex.needsUpdate = true; }
  }
  for (const m of mons) { const im = new Image(); im.onload = () => { arts[m.id] = im; refresh(); }; im.src = new URL('../assets/portrait_' + m.id + '.webp', import.meta.url).href; }
  if (settings.on) for (const k of ['volume', 'gore', 'mic']) settings.on(k, () => { if (S) refresh(); });
  progress.on(() => { if (S) refresh(); });
  refresh();

  // CLOSE, GO TO THE STUMP, the gore levels and the mic need a short press-and-rest by finger, so a hand on its way up
  // to the panel can't trip them.
  const HOLD = .22, slow = it => it.id === 'close' || it.id === 'stump' || it.id === 'mic' || !!it.gore;
  function fire(it) {
    if (it.cool > 0) return; it.cool = it.id === 'minus' || it.id === 'plus' ? .12 : .35; say('key', .9, it.id === 'main' ? .8 : 1);
    if (it.card !== undefined) { if (it.card < mons.length) { sel = it.card; settings.set('pickMonster', mons[sel].id); refresh(); } }
    else if (it.gore) { settings.set('gore', it.gore); refresh(); }
    else if (it.id === 'mic') { settings.set('mic', settings.get('mic') === false); refresh(); }
    else if (it.id === 'minus' || it.id === 'plus') { const n = volume() + (it.id === 'plus' ? 1 : -1); if (n >= 0 && n <= 10) settings.set('volume', n); refresh(); }
    else if (it.id === 'close') close(); else if (it.id === 'stump') { onStump && onStump(); }
    else if (it.id === 'main') { refresh(); if (main.act === 'gorilla') onGorilla && onGorilla(); else if (main.act === 'become' && mons[sel]) onBecome && onBecome(mons[sel].id); else say('key', .6, .55); }
  }
  // straight ahead, a little below the eyes, facing you; nearer (and smaller) if a wall is in the way, or turned to the clearest side
  function open(headPos, headQuat) {
    fwd.set(0, 0, -1).applyQuaternion(headQuat); if (Math.hypot(fwd.x, fwd.z) < .25) { fwd.set(0, Math.sign(-fwd.y) || 1, 0).applyQuaternion(headQuat); } fwd.y = 0; if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1); fwd.normalize();
    const w = scene.getObjectByName('world'), cast = w && w.userData.raycast; let best = -1, yaw = 0; if (cast) for (const a of [0, .6, -.6, 1.2, -1.2, 2, -2, Math.PI]) { let d = 9; for (const o of [0, .45, -.45]) for (const y of [.06, -.16]) { rd.copy(fwd).applyAxisAngle(Y, a + o).multiplyScalar(DIST); rd.y = y; const l = rd.length(), h = cast(headPos, rd, 1.6); if (h) d = Math.min(d, h.distance / l * DIST); } if (d > best + .08) { best = d; yaw = a; } if (d > DIST + .06) break; } else best = 9;
    const D = Math.max(.36, Math.min(DIST, best - .05)); fwd.applyAxisAngle(Y, yaw); scale = D / DIST; group.scale.setScalar(scale); group.position.copy(headPos).addScaledVector(fwd, D); group.position.y -= DROP * scale;
    if (cast) { rd.set(0, -1, 0); v.set(group.position.x, headPos.y, group.position.z); const h = cast(v, rd, 1.6); if (h) group.position.y = Math.max(group.position.y, headPos.y - h.distance + (H / 2 + .05) * scale); } // crouching: rest on the floor instead of sinking into it
    hp.copy(headPos); hp.y -= .03; group.up.set(0, 1, 0); group.lookAt(hp); group.updateMatrixWorld(true);
    refresh(); const i = mons.findIndex(m => m.id === (S.isMonster ? S.kind : S.inPick)); if (i >= 0 && i !== sel) { sel = i; refresh(); }
    isOpen = group.visible = true; age = 0; away = 0; trigUp = false; hover = null; for (const h of hands) { h.key = null; h.armed = false; h.has = false; h.t = 0; h.rest = 0; } for (const it of items) { it.d = it.want = it.auto = it.cool = 0; it.down = false; } say('menu_open', .8); update(0, null, null);
  }
  function close() { if (!isOpen) return; isOpen = group.visible = false; beam.visible = dot.visible = false; }
  function toggle(p, q) { if (isOpen) { say('key', .7, .75); close(); } else open(p, q); }
  const at = (x, y, m = 0) => { let b = null; for (const it of items) if (Math.abs(x - it.x) < it.w / 2 + m && Math.abs(y - it.y) < it.h / 2 + m && (!b || it.z > b.z)) b = it; return b; };
  const surf = it => it.z + (it.card === sel ? .012 : 0);

  function update(dt, tips, ray) {
    if (!isOpen) return; age += dt; for (const it of items) { it.want = 0; if (it.cool > 0) it.cool -= dt; if (it.auto > 0) it.auto -= dt; }
    if ((poll -= dt) <= 0) { poll = .25; refresh(); }
    inv.copy(group.matrixWorld).invert(); let near = false; hover = null;
    if (tips) {
      let n = 0; v.set(0, 0, 0); for (const p of tips) if (p) { v.add(p); n++; } if (n && v.multiplyScalar(1 / n).distanceTo(group.position) > FAR) { if ((away += dt) > .1) return close(); } else away = 0;
      for (let h = 0; h < 2; h++) {
        const K = hands[h], p = tips[h]; if (K.t > 0) K.t -= dt; if (!p) { K.key = null; K.armed = K.has = false; continue; }
        tip.copy(p).applyMatrix4(inv); tip.z -= TIP_R / scale; if (Math.abs(tip.x) < W / 2 + .06 && Math.abs(tip.y) < H / 2 + .06 && Math.abs(tip.z) < .16) near = true; // surface of the fingertip
        const over = at(tip.x, tip.y), face = over ? surf(over) : .02, depth = face - tip.z;
        if (K.key) { // finger is in a button: follow it until it backs out or slides off
          const it = K.key, d = surf(it) - tip.z; if (d < -.002 || d > .14 || Math.abs(tip.x - it.x) > it.w / 2 + GRIP || Math.abs(tip.y - it.y) > it.h / 2 + GRIP) { K.key = null; K.armed = d < -.002; } else { it.want = Math.max(it.want, Math.min(TRAVEL, Math.max(0, d))); it.hot = 1; K.rest = d > FIRE ? K.rest + dt : 0; if (!it.down && d > FIRE && K.t <= 0 && age > .2 && (!slow(it) || K.rest > HOLD)) { it.down = true; K.t = .18; fire(it); if (!isOpen) return; } }
        } else if (depth < -.004) { K.armed = true; if (over && depth > -.05) over.hot = Math.max(over.hot, 1 + depth / .05); }
        else if (K.armed && K.has && age > .2) { // crossed the surface since the last frame: which button did it go in through?
          const z0 = K.prev.z, z1 = tip.z, f = z0 > z1 ? Math.min(1, Math.max(0, (z0 - .025) / (z0 - z1))) : 1, x = K.prev.x + (tip.x - K.prev.x) * f, y = K.prev.y + (tip.y - K.prev.y) * f; const poke = z0 - z1 > .5 * Math.hypot(tip.x - K.prev.x, tip.y - K.prev.y), it = poke ? at(x, y) : null; K.armed = false; if (it && depth < .14) { K.key = it; K.rest = 0; it.want = Math.min(TRAVEL, Math.max(0, surf(it) - tip.z)); if (!slow(it) && surf(it) - tip.z > FIRE && K.t <= 0 && !it.down) { it.down = true; K.t = .18; fire(it); if (!isOpen) return; } }
        }
        K.prev.copy(tip); K.has = true;
      }
    }
    // laser: only when it actually points at the slab, and never while a finger is already there
    let show = false; if (ray && !near) {
      ro.copy(ray.origin).applyMatrix4(inv); rd.copy(ray.dir).transformDirection(inv); if (rd.z < -.05 && ro.z > .02) {
        let t = (.02 - ro.z) / rd.z, x = ro.x + rd.x * t, y = ro.y + rd.y * t; const it = at(x, y, hover ? .004 : 0); if (it) { t = (surf(it) - it.d - ro.z) / rd.z; x = ro.x + rd.x * t; y = ro.y + rd.y * t; } if (Math.abs(x) < W / 2 + .05 && Math.abs(y) < H / 2 + .05) { show = true; hit.set(x, y, (it ? surf(it) - it.d : .004) + .0025); hover = it; if (it) it.hot = 1; if (ray.pressed && trigUp && it && age > .2) { it.auto = .10; it.down = true; trigUp = false; trigT = 1; fire(it); if (!isOpen) return; } }
      } if (!ray.pressed) { trigUp = true; trigT = 0; } else if ((trigT += dt) > .15) trigUp = false;
    } else if (!ray || !ray.pressed) trigUp = !!ray;
    beam.visible = dot.visible = show; if (show) { dot.position.copy(hit); dot.scale.setScalar(ray.pressed ? .7 : 1); v.subVectors(hit, ro); const L = v.length(), s = Math.min(.06, L * .3); beam.position.copy(ro).addScaledVector(v, s / L); beam.scale.set(1, 1, L - s); group.localToWorld(v.copy(hit)); beam.lookAt(v); }
    for (const it of items) {
      const want = Math.max(it.want, it.auto > 0 ? TRAVEL : 0); if (it.down && want < REARM && it.auto <= 0) it.down = false; it.d += (want - it.d) * Math.min(1, dt * (want > it.d ? 80 : 22)); if (Math.abs(it.d - want) < .0002) it.d = want;
      const on = it.card === undefined ? 1 : it.card === sel ? 1 : 0, base = it.card === undefined ? 0 : .012; it.mesh.position.z = base + (it.card !== undefined && on ? .012 : 0) - it.d; const b = it.card === undefined ? (it.id === 'main' && !main.on ? .8 : .90) + .10 * it.hot : on ? 1 : .60 + .25 * it.hot; it.mesh.material.color.setScalar(b); it.hot = Math.max(0, it.hot - dt * 6); if (dt === 0) it.hot = 0;
    }
  }
  return { group, open, close, toggle, update, get isOpen() { return isOpen; }, get selected() { return mons[sel] && mons[sel].id; }, buttons: () => items.map(it => ({ id: it.id, pos: group.localToWorld(new V3(it.x, it.y, surf(it))) })), dispose() { for (const t of [boardTex, cardTex, ctlTex]) t.dispose(); scene.remove(group); } };
}
