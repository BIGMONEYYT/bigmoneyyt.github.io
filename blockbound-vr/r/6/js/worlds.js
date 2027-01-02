// BLOCKBOUND worlds board: the left MENU button (laptop M) opens it. It shows the world you are in (MY WORLD, or CODE
// XXXX with who is online), a keypad to type a friend's code, JOIN, NEW CODE (a random code in the field), MY WORLD /
// LEAVE (back to your own world) and the last five codes you joined (tap one to go back). There are no public lobbies:
// a code is a world, saved on every player's headset, so coming back to the same code finds everything as you left it.
// Poke a key with a knuckle, or point and pull the trigger (laptop: click). Same paper look as the pack and stations.
// Update 4: two tabs on the board, CODES (all of the above) and COLOUR: 32 swatches (browns, black to white, bright
// colours), DARKER / LIGHTER and a big preview of your colour. A pick tints your body, arms and hands at once (gameplay
// saves settings.colour and calls main's onColour), and friends in your code see it.
//
// Three parts so the rules are testable in node: worldsLayout (pure rectangles), WorldsModel (typed code, validity,
// recent codes, colour, what a press does) and createWorldsPanel (canvas drawing, placing the board, pointing).
import * as THREE from 'three';
import { board, rr, paper, INK, PAPER, MOSS, EMBER, SKY, GOLD, FONT } from './hud.js';

export const DEFAULT_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_MIN = 4, CODE_MAX = 8, RECENT_MAX = 5;
export const RECENT_KEY = 'blockbound.recent.v1';
export const WORLDS = { w: 1024, metres: 0.66, dist: 0.5, drop: 0.2, cols: 8, key: 92, gap: 12 };

// B's net.js exports CODE_CHARS / cleanCode / randomCode; until it is there (or in node) we use our own copies.
let NETMOD = null;
export const netModule = import('./net.js').then((m) => { NETMOD = m; return m; }).catch(() => null);
export function codeChars(net = null) {
  const c = (net && typeof net.CODE_CHARS === 'string' && net.CODE_CHARS) || (NETMOD && typeof NETMOD.CODE_CHARS === 'string' && NETMOD.CODE_CHARS) || DEFAULT_CODE_CHARS;
  return c.length >= 10 && c.length <= 36 ? c : DEFAULT_CODE_CHARS;
}
const netFn = (net, name) => (net && typeof net[name] === 'function' ? net[name].bind(net) : NETMOD && typeof NETMOD[name] === 'function' ? NETMOD[name] : null);

// A code you can join: 4..8 characters, all from the keypad, and one net's cleanCode() keeps as it is.
export function validCode(code, { chars = DEFAULT_CODE_CHARS, clean = null } = {}) {
  if (typeof code !== 'string' || code.length < CODE_MIN || code.length > CODE_MAX) return false;
  for (const ch of code) if (!chars.includes(ch)) return false;
  if (clean) { let c = null; try { c = clean(code); } catch { c = null; } if (c !== code) return false; }
  return true;
}
export function makeCode({ chars = DEFAULT_CODE_CHARS, clean = null, random = null, len = 6 } = {}) {
  for (let k = 0; k < 40; k++) {
    let c = null;
    if (random) { try { c = String(random() || '').toUpperCase().slice(0, CODE_MAX); } catch { c = null; } }
    if (!c || k > 20) { c = ''; const r = new Uint32Array(len); try { globalThis.crypto.getRandomValues(r); } catch { for (let i = 0; i < len; i++) r[i] = Math.random() * 4294967296; } for (const v of r) c += chars[v % chars.length]; }
    if (validCode(c, { chars, clean })) return c;
  }
  return 'BLOCK' + chars[(Math.random() * chars.length) | 0] + chars[(Math.random() * chars.length) | 0];
}

// Recently joined codes, newest first (at most five), kept in localStorage.
export function loadRecent(storage) {
  if (!storage) return [];
  try { const a = JSON.parse(storage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a.filter((c) => typeof c === 'string' && c.length >= CODE_MIN && c.length <= CODE_MAX && /^[A-Z0-9]+$/.test(c)).slice(0, RECENT_MAX) : []; } catch { return []; }
}
export function pushRecent(storage, code) {
  const list = [code, ...loadRecent(storage).filter((c) => c !== code)].slice(0, RECENT_MAX);
  if (storage) { try { storage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* full or blocked */ } }
  return list;
}

// ------------------------------------------------------------------ colour (pure)
export const DEFAULT_COLOUR = '#7a4a2a';
export const SHADE = { step: 0.07, min: 0.06, max: 0.94 };
// Four rows of eight: browns, black to white, warm brights, cool brights. The default (bark brown) is PALETTE[2].
export const PALETTE = [
  '#2e1d12', '#4f301b', '#7a4a2a', '#9a6137', '#b97d4b', '#d29f6e', '#e7c497', '#f3e2c4',
  '#121214', '#2e3034', '#4b4e54', '#6d7077', '#92959b', '#b8bbc0', '#dcdee0', '#ffffff',
  '#8f1d22', '#d8322b', '#f0772a', '#f5cc2e', '#ec5fa6', '#c23f8e', '#8a48d8', '#5a3fb0',
  '#8bd13a', '#2f9e4e', '#1f6e44', '#23b5c9', '#1f8c8c', '#2f62e0', '#1f3580', '#6fa8f0',
];
// '#rgb' / '#rrggbb' (any case, spaces around) -> '#rrggbb'; anything else -> null. Same rule as net.js cleanColour().
export function hexOrNull(c) {
  if (typeof c !== 'string') return null; c = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return null;
}
// net.js's cleanColour() once it has loaded, else our copy; junk -> DEFAULT_COLOUR.
export function cleanColour(c) {
  const own = hexOrNull(c) || DEFAULT_COLOUR;
  if (NETMOD && typeof NETMOD.cleanColour === 'function') { try { const n = hexOrNull(NETMOD.cleanColour(c)); if (n) return n; } catch { /* ours */ } }
  return own;
}
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
export function hexToHsl(hex) {
  const [r, g, b] = rgbOf(cleanColour(hex)).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 1e-9) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  return [h, Math.min(1, s), l];
}
export function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + hex2((r + m) * 255) + hex2((g + m) * 255) + hex2((b + m) * 255);
}
// dir +1 lighter, -1 darker: one step of lightness, kept inside SHADE.min..max (a colour already past the end stays).
// Returns the new hex, or null when it can't go further that way.
export function shadeColour(hex, dir, step = SHADE.step) {
  const [h, s, l] = hexToHsl(hex);
  if (dir > 0 ? l >= SHADE.max - 1e-3 : l <= SHADE.min + 1e-3) return null;
  const out = hslToHex(h, s, dir > 0 ? Math.min(SHADE.max, l + step) : Math.max(SHADE.min, l - step));
  return out === cleanColour(hex) ? null : out;
}
// The swatch a colour is, or (after DARKER / LIGHTER) the one it is nearest to.
export function nearestSwatch(hex) {
  const c = cleanColour(hex), exact = PALETTE.indexOf(c); if (exact >= 0) return { i: exact, exact: true };
  const [r, g, b] = rgbOf(c); let best = 0, bd = Infinity;
  PALETTE.forEach((p, i) => { const [pr, pg, pb] = rgbOf(p), d = (pr - r) ** 2 * 0.3 + (pg - g) ** 2 * 0.59 + (pb - b) ** 2 * 0.11; if (d < bd) { bd = d; best = i; } });
  return { i: best, exact: false };
}
// ink that reads on a colour
export function inkOn(hex) { const [r, g, b] = rgbOf(cleanColour(hex)); return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#1d1a16' : '#f7ecd2'; }

// ------------------------------------------------------------------ layout (canvas pixels)
const _layouts = new Map();
export function worldsLayout(chars = DEFAULT_CODE_CHARS) {
  let L = _layouts.get(chars); if (L) return L;
  const W = WORLDS, s = W.key, step = s + W.gap, cols = W.cols, gw = cols * s + (cols - 1) * W.gap, x0 = Math.round((W.w - gw) / 2), rects = [];
  L = { w: W.w, h: 0, rects, x0, gw, chars, statusY: 124, errorY: 168 };
  const common = [{ c: 'close', x: W.w - 104, y: 18, w: 72, h: 72 }, { c: 'tab', tab: 'codes', x: 292, y: 22, w: 190, h: 66 }, { c: 'tab', tab: 'colour', x: 498, y: 22, w: 250, h: 66 }];
  rects.push(...common);
  L.field = { x: x0, y: 198, w: gw, h: 96, n: CODE_MAX };
  const keys = [...chars, '<'], rows = Math.ceil(keys.length / cols), ky = 322;
  keys.forEach((ch, i) => { const r = (i / cols) | 0, c = i % cols; rects.push(ch === '<' ? { c: 'back', x: x0 + c * step, y: ky + r * step, w: s, h: s } : { c: 'key', ch, x: x0 + c * step, y: ky + r * step, w: s, h: s }); });
  const ay = ky + rows * step + 16, bw = Math.floor((gw - 2 * 20) / 3);
  rects.push({ c: 'join', x: x0, y: ay, w: bw, h: 96 }, { c: 'new', x: x0 + bw + 20, y: ay, w: bw, h: 96 }, { c: 'solo', x: x0 + 2 * (bw + 20), y: ay, w: bw, h: 96 });
  L.recentY = ay + 96 + 44;
  const cy = L.recentY + 26, cw = Math.floor((gw - (RECENT_MAX - 1) * 14) / RECENT_MAX);
  for (let i = 0; i < RECENT_MAX; i++) rects.push({ c: 'recent', i, x: x0 + i * (cw + 14), y: cy, w: cw, h: 80 });
  L.h = cy + 80 + 64; L.hintY = L.h - 36;
  // the COLOUR tab: same header, status and message lines; the keypad's place holds the palette
  const cr = L.colourRects = [...common], sw = W.key, sstep = sw + W.gap, sy = 252;
  L.colourLabelY = 222;
  PALETTE.forEach((_, i) => { const r = (i / cols) | 0, c = i % cols; cr.push({ c: 'swatch', i, x: x0 + c * sstep, y: sy + r * sstep, w: sw, h: sw }); });
  const by = sy + Math.ceil(PALETTE.length / cols) * sstep + 24, bh = 130, side = 240, mid = gw - 2 * side - 40;
  cr.push({ c: 'darker', x: x0, y: by, w: side, h: bh }, { c: 'lighter', x: x0 + gw - side, y: by, w: side, h: bh });
  L.preview = { x: x0 + side + 20, y: by, w: mid, h: bh };
  L.colourNoteY = by + bh + 48;
  _layouts.set(chars, L); return L;
}
export function worldsRectAt(L, px, py, tab = 'codes') { for (const r of (tab === 'colour' ? L.colourRects : L.rects)) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return r; return null; }
const sameRect = (a, b) => !!a && !!b && a.c === b.c && a.ch === b.ch && a.i === b.i && a.tab === b.tab;

// ------------------------------------------------------------------ the rules (pure)
// current: the code of the world you are in, or null for your own world. press(ref) -> { travel?, close? } | null;
// message: a short line for the board (why JOIN did nothing, and so on).
export class WorldsModel {
  constructor({ current = null, storage = null, chars = DEFAULT_CODE_CHARS, clean = null, random = null, colour = DEFAULT_COLOUR } = {}) {
    this.current = current || null; this.storage = storage; this.chars = chars; this.clean = clean; this.random = random;
    this.typed = ''; this.message = ''; this.recent = loadRecent(storage); this.busy = false;
    this.tab = 'codes'; this.colour = cleanColour(colour);
  }
  // the colour changed somewhere else (settings, another board): show it, no onColour
  setColour(hex) { this.colour = cleanColour(hex); }
  get swatch() { return nearestSwatch(this.colour); }
  get canLighter() { return !!shadeColour(this.colour, 1); }
  get canDarker() { return !!shadeColour(this.colour, -1); }
  pickColour(hex, why) { const c = cleanColour(hex); if (c === this.colour) { this.message = 'That is your colour already'; return {}; } this.colour = c; this.message = why; return { colour: c }; }
  get canJoin() { return validCode(this.typed, this) && this.typed !== this.current && !this.busy; }
  type(ch) { if (this.typed.length >= CODE_MAX || !this.chars.includes(ch)) return false; this.typed += ch; this.message = ''; return true; }
  back() { if (!this.typed) return false; this.typed = this.typed.slice(0, -1); this.message = ''; return true; }
  remember(code) { this.recent = pushRecent(this.storage, code); }
  go(code) {
    if (this.busy) { this.message = 'Travelling…'; return null; }
    if (code === this.current) { this.message = 'You are in CODE ' + code + ' already'; return null; }
    this.remember(code); this.busy = true; this.message = 'Joining CODE ' + code + '…';
    return { travel: { code }, close: true };
  }
  press(ref) {
    if (!ref) return null;
    switch (ref.c) {
      case 'key': return this.type(ref.ch) ? {} : null;
      case 'back': return this.back() ? {} : null;
      case 'close': return { close: true };
      case 'new': this.typed = makeCode(this); this.message = 'New code ' + this.typed + ': press JOIN, then tell your friends'; return {};
      case 'join':
        if (this.typed.length < CODE_MIN) { this.message = 'A code is ' + CODE_MIN + ' to ' + CODE_MAX + ' letters and numbers'; return null; }
        if (!validCode(this.typed, this)) { this.message = "That code isn't allowed. Try another"; return null; }
        return this.go(this.typed);
      case 'solo':
        if (!this.current) { this.message = 'This is your own world'; return null; }
        if (this.busy) return null;
        this.busy = true; this.message = 'Going back to your world…'; return { travel: { solo: true }, close: true };
      case 'recent': { const c = this.recent[ref.i]; return c ? this.go(c) : null; }
      case 'tab': if (ref.tab !== 'codes' && ref.tab !== 'colour') return null; if (this.tab === ref.tab) return null; this.tab = ref.tab; this.message = ''; return {};
      case 'swatch': { const c = PALETTE[ref.i]; return c ? this.pickColour(c, 'Colour ' + c.toUpperCase() + ': body, arms and hands') : null; }
      case 'lighter': case 'darker': {
        const up = ref.c === 'lighter', c = shadeColour(this.colour, up ? 1 : -1);
        if (!c) { this.message = up ? 'As light as it goes' : 'As dark as it goes'; return null; }
        return this.pickColour(c, (up ? 'Lighter: ' : 'Darker: ') + c.toUpperCase());
      }
    }
    return null;
  }
}

// ------------------------------------------------------------------ drawing + pointing
// status(): { line, error } — the world line (e.g. 'CODE K7QP · online · 3 players') and the net's error, if any.
// colour: your colour now (gameplay reads settings.colour). A pick comes back from point() as { colour }.
export function createWorldsPanel({ scene = null, loco, audio = null, storage = null, net = null, current = null, status = null, colour = DEFAULT_COLOUR }) {
  const root = new THREE.Group(); root.name = 'worlds'; if (scene) scene.add(root);
  const chars = codeChars(net), L = worldsLayout(chars), b = board(L.w, L.h, WORLDS.metres); b.mesh.name = 'panel-worlds'; root.add(b.mesh);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xd2572b, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  dot.renderOrder = 96; dot.visible = false; b.mesh.add(dot);
  const model = new WorldsModel({ current, storage, chars, clean: netFn(net, 'cleanCode'), random: netFn(net, 'randomCode'), colour });
  netModule.then(() => { if (!model.clean) model.clean = netFn(net, 'cleanCode'); if (!model.random) model.random = netFn(net, 'randomCode'); });
  let open = false, screen = false, hover = null, dirty = true, drawn = '', sigT = 0;
  const armed = { left: true, right: true }, _v = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();
  const scaleOf = () => (loco && loco.scale > 0 ? loco.scale : 1);
  const st = () => { let s = null; try { s = status ? status() : null; } catch { s = null; } return s || { line: current ? 'CODE ' + current : 'MY WORLD', error: '' }; };

  function show() {
    if (open) return; open = true; const S = scaleOf(), head = loco.head;
    _d.set(0, 0, -1).applyQuaternion(loco.headRotation); _d.y = 0; if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1); _d.normalize();
    b.mesh.scale.setScalar(S); b.mesh.position.copy(head).addScaledVector(_d, (screen ? 0.62 : WORLDS.dist) * S); b.mesh.position.y -= (screen ? 0.06 : WORLDS.drop) * S;
    b.mesh.lookAt(head); b.mesh.visible = true; hover = null; armed.left = armed.right = false; dirty = true; model.message = '';
    model.recent = loadRecent(storage);
    if (audio) audio.play('open', { gain: 0.6 });
  }
  function hide() { if (!open) return; open = false; b.mesh.visible = false; dot.visible = false; hover = null; if (audio) audio.play('close', { gain: 0.6 }); }

  function key(g, r, label, { fill = '#e4d2a9', text = INK, size = 44, on = true, hot = false } = {}) {
    const rad = Math.min(r.w, r.h) * 0.24;
    rr(g, r.x, r.y, r.w, r.h, rad); g.fillStyle = on ? fill : '#d8c8a4'; g.fill();
    g.save(); rr(g, r.x, r.y, r.w, r.h, rad); g.clip(); g.fillStyle = 'rgba(122,82,45,.18)'; g.fillRect(r.x, r.y + r.h * 0.82, r.w, r.h * 0.18); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(r.x, r.y, r.w, r.h * 0.1); g.restore();
    rr(g, r.x, r.y, r.w, r.h, rad); g.lineWidth = 5; g.strokeStyle = hot ? SKY : INK; g.stroke();
    if (hot) { rr(g, r.x + 6, r.y + 6, r.w - 12, r.h - 12, rad * 0.8); g.lineWidth = 3; g.strokeStyle = SKY; g.stroke(); }
    if (!label) return;
    fit(g, label, r.w - 18, size, 900); g.fillStyle = on ? text : 'rgba(29,26,22,.4)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 2);
  }
  function fit(g, text, max, size, weight = 800) { g.font = `${weight} ${size}px ${FONT}`; const w = g.measureText ? g.measureText(text).width : text.length * size * 0.55; if (w > max) g.font = `${weight} ${Math.max(14, Math.floor(size * max / w))}px ${FONT}`; }
  function draw() {
    const g = b.g; if (!g) return; const s = st();
    g.clearRect(0, 0, L.w, L.h); paper(g, 6, 6, L.w - 12, L.h - 12, 44);
    fit(g, 'WORLDS', 230, 46, 900); g.fillStyle = EMBER; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('WORLDS', 40, 54);
    g.font = `700 22px ${FONT}`; g.fillStyle = 'rgba(29,26,22,.7)'; g.textAlign = 'center'; g.fillText(screen ? 'click a key · M closes' : 'poke a key with a knuckle, or point and pull the trigger · MENU closes', L.w / 2, L.hintY);
    const colourTab = model.tab === 'colour', rects = colourTab ? L.colourRects : L.rects;
    for (const r of rects) {
      if (r.c === 'close') key(g, r, 'X', { size: 38, hot: sameRect(r, hover) });
      else if (r.c === 'tab') {
        const on = model.tab === r.tab, hot = sameRect(r, hover);
        key(g, r, '', { fill: on ? GOLD : '#e4d2a9', hot });
        if (on) { g.fillStyle = INK; g.fillRect(r.x + 24, r.y + r.h - 9, r.w - 48, 5); }
        g.textBaseline = 'middle';
        if (r.tab === 'colour') { rr(g, r.x + 16, r.y + 13, 40, 40, 10); g.fillStyle = model.colour; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); fit(g, 'COLOUR', r.w - 86, 34, 900); g.fillStyle = INK; g.textAlign = 'left'; g.fillText('COLOUR', r.x + 68, r.y + r.h / 2 + 2); }
        else { fit(g, 'CODES', r.w - 24, 34, 900); g.fillStyle = INK; g.textAlign = 'center'; g.fillText('CODES', r.x + r.w / 2, r.y + r.h / 2 + 2); }
      }
    }
    // where you are
    g.textAlign = 'left'; fit(g, 'NOW: ' + s.line, L.w - 80, 36, 900); g.fillStyle = MOSS; g.fillText('NOW: ' + s.line, 40, L.statusY);
    const err = s.error || model.message || (colourTab ? 'Pick your colour: your body, arms and hands change at once' : model.current ? 'Friends join with this code. Everything you do here is saved.' : "Type a friend's code, or press NEW CODE to start a world");
    fit(g, err, L.w - 80, 26, 700); g.fillStyle = s.error ? EMBER : INK; g.fillText(err, 40, L.errorY);
    if (colourTab) { drawColour(g); b.tex.needsUpdate = true; return; }
    // the typed code
    const F = L.field, bw = (F.w - (F.n - 1) * 10) / F.n;
    for (let i = 0; i < F.n; i++) {
      const x = F.x + i * (bw + 10), ch = model.typed[i] || '', cur = i === model.typed.length;
      rr(g, x, F.y, bw, F.h, 18); g.fillStyle = ch ? '#f7ecd2' : i < CODE_MIN ? '#e4d2a9' : '#ebdcb8'; g.fill(); g.lineWidth = cur ? 6 : 4; g.strokeStyle = cur ? GOLD : INK; g.stroke();
      if (ch) { g.font = `900 60px ${FONT}`; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, x + bw / 2, F.y + F.h / 2 + 3); }
    }
    // keys and buttons
    for (const r of L.rects) {
      const hot = sameRect(r, hover);
      if (r.c === 'key') key(g, r, r.ch, { hot });
      else if (r.c === 'back') key(g, r, 'DEL', { hot, fill: '#f2c9a0', size: 32, on: !!model.typed });
      else if (r.c === 'join') key(g, r, 'JOIN', { hot, fill: '#9cc46f', size: 40, on: model.canJoin });
      else if (r.c === 'new') key(g, r, 'NEW CODE', { hot, fill: SKY, size: 36 });
      else if (r.c === 'solo') key(g, r, model.current ? 'LEAVE · MY WORLD' : 'MY WORLD', { hot, fill: '#eaa17e', size: model.current ? 28 : 36, on: !!model.current && !model.busy });
      else if (r.c === 'recent') { const c = model.recent[r.i]; if (c) key(g, r, c, { hot, fill: c === model.current ? GOLD : '#f1d58c', size: 30 }); else { rr(g, r.x, r.y, r.w, r.h, 18); g.lineWidth = 3; g.strokeStyle = 'rgba(29,26,22,.25)'; g.setLineDash([10, 8]); g.stroke(); g.setLineDash([]); } }
    }
    g.font = `800 24px ${FONT}`; g.fillStyle = MOSS; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(model.recent.length ? 'RECENT CODES (tap to go back)' : 'RECENT CODES show up here', L.x0, L.recentY);
    b.tex.needsUpdate = true;
  }
  function swatchKey(g, r, hex, { hot = false, picked = false, near = false } = {}) {
    const rad = r.w * 0.24;
    if (picked) { rr(g, r.x - 8, r.y - 8, r.w + 16, r.h + 16, rad * 1.3); g.fillStyle = GOLD; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); }
    rr(g, r.x, r.y, r.w, r.h, rad); g.fillStyle = hex; g.fill();
    g.save(); rr(g, r.x, r.y, r.w, r.h, rad); g.clip(); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(r.x, r.y + r.h * 0.8, r.w, r.h * 0.2); g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(r.x, r.y, r.w, r.h * 0.1); g.restore();
    rr(g, r.x, r.y, r.w, r.h, rad); g.lineWidth = 5; g.strokeStyle = hot ? SKY : INK; g.stroke();
    if (hot) { rr(g, r.x + 7, r.y + 7, r.w - 14, r.h - 14, rad * 0.8); g.lineWidth = 4; g.strokeStyle = SKY; g.stroke(); }
    if (near) { rr(g, r.x - 7, r.y - 7, r.w + 14, r.h + 14, rad * 1.3); g.lineWidth = 4; g.strokeStyle = GOLD; g.setLineDash([12, 8]); g.stroke(); g.setLineDash([]); }
    if (picked) { // a tick in the ink that reads on this colour
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2; g.beginPath(); g.moveTo(cx - 20, cy + 1); g.lineTo(cx - 6, cy + 15); g.lineTo(cx + 21, cy - 14);
      g.lineWidth = 10; g.strokeStyle = inkOn(hex); g.stroke();
    }
  }
  function drawColour(g) {
    const c = model.colour, sw = model.swatch;
    g.font = `800 26px ${FONT}`; g.fillStyle = MOSS; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('YOUR COLOUR · body, arms and hands · friends see it too', L.x0, L.colourLabelY);
    for (const r of L.colourRects) {
      const hot = sameRect(r, hover);
      if (r.c === 'swatch') swatchKey(g, r, PALETTE[r.i], { hot, picked: sw.exact && sw.i === r.i, near: !sw.exact && sw.i === r.i });
      else if (r.c === 'lighter' || r.c === 'darker') {
        const up = r.c === 'lighter', next = shadeColour(c, up ? 1 : -1);
        key(g, r, '', { hot, fill: '#e4d2a9', on: !!next });
        rr(g, r.x + 18, r.y + 35, 60, 60, 14); g.fillStyle = next || c; g.fill(); g.lineWidth = 4; g.strokeStyle = next ? INK : 'rgba(29,26,22,.35)'; g.stroke();
        fit(g, up ? 'LIGHTER' : 'DARKER', r.w - 108, 31, 900); g.fillStyle = next ? INK : 'rgba(29,26,22,.4)'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(up ? 'LIGHTER' : 'DARKER', r.x + 92, r.y + r.h / 2 + 2);
      }
    }
    // the preview: your colour, with the darker shade a palm / nail gets, and its code
    const P = L.preview, rad = 26, dark = shadeColour(c, -1) || c;
    rr(g, P.x, P.y, P.w, P.h, rad); g.fillStyle = c; g.fill();
    g.save(); rr(g, P.x, P.y, P.w, P.h, rad); g.clip(); g.fillStyle = dark; g.fillRect(P.x, P.y + P.h * 0.74, P.w, P.h * 0.26); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(P.x, P.y, P.w, P.h * 0.1); g.restore();
    rr(g, P.x, P.y, P.w, P.h, rad); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
    g.font = `900 44px ${FONT}`; g.fillStyle = inkOn(c); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c.toUpperCase(), P.x + P.w / 2, P.y + P.h * 0.38);
    g.font = `800 22px ${FONT}`; g.fillStyle = inkOn(dark); g.fillText('YOU', P.x + P.w / 2, P.y + P.h * 0.87);
    g.font = `700 24px ${FONT}`; g.fillStyle = INK; g.textAlign = 'center';
    g.fillText(sw.exact ? 'The ticked swatch is your colour. It is saved on this headset.' : 'A shade of the ringed swatch. It is saved on this headset.', L.w / 2, L.colourNoteY);
  }
  const signature = () => { const s = st(); return [open, screen, hover ? hover.c + (hover.ch || '') + (hover.i ?? '') + (hover.tab || '') : '-', model.typed, model.message, model.busy, model.recent.join(','), s.line, s.error, model.tab, model.colour].join('|'); };

  // pointers: { pokes: [{ side, tip }], ray: { o, d, click } | null }. Returns what the press asked for ({ travel, close }) or null.
  function point({ pokes = [], ray = null } = {}) {
    if (!open) return null;
    b.mesh.updateMatrixWorld(true); _inv.copy(b.mesh.matrixWorld).invert();
    const W = b.W, H = b.H; let lx = 0, ly = 0, have = false, pressed = false;
    for (const p of pokes) {
      if (!p || !p.tip) continue;
      _v.copy(p.tip).applyMatrix4(_inv); const inside = Math.abs(_v.x) < W / 2 && Math.abs(_v.y) < H / 2;
      if (_v.z > 0.03 || !inside) armed[p.side] = true;
      if (inside && _v.z < 0.12 && _v.z > -0.1 && !have) { lx = _v.x; ly = _v.y; have = true; }
      if (armed[p.side] && inside && _v.z < 0.008 && _v.z > -0.1) { pressed = true; armed[p.side] = false; lx = _v.x; ly = _v.y; have = true; break; }
    }
    if (!have && ray && ray.o && ray.d) {
      _o.copy(ray.o).applyMatrix4(_inv); _d.copy(ray.d).transformDirection(_inv);
      if (_d.z < -1e-4 && _o.z > 0) { const t = -_o.z / _d.z; lx = _o.x + _d.x * t; ly = _o.y + _d.y * t; have = Math.abs(lx) < W / 2 && Math.abs(ly) < H / 2; if (have && ray.click) pressed = true; }
    }
    let ref = null;
    if (have) { ref = worldsRectAt(L, (lx / W + 0.5) * L.w, (0.5 - ly / H) * L.h, model.tab); dot.visible = true; dot.position.set(lx, ly, 0.003); } else dot.visible = false;
    if (!(ref ? sameRect(ref, hover) : !hover)) { hover = ref ? { c: ref.c, ch: ref.ch, i: ref.i, tab: ref.tab } : null; dirty = true; }
    if (pressed && ref) { const r = model.press(ref); if (audio) audio.play('click', { gain: r ? 0.5 : 0.18, rate: r ? 1 : 0.7 }); dirty = true; return r || { none: true }; }
    return null;
  }
  // Each frame: repaint when something changed (net status included, checked a few times a second); true when the player
  // walked away and the board closed itself.
  function update(dt, isScreen) {
    if (isScreen !== screen) { screen = isScreen; dirty = true; }
    if (!open) return false;
    sigT -= dt; if (dirty || sigT <= 0) { sigT = 0.25; const sig = signature(); if (dirty || sig !== drawn) { dirty = false; drawn = sig; draw(); } }
    if (loco.head.distanceTo(b.mesh.position) > 4 * scaleOf()) { hide(); return true; }
    return false;
  }
  function dispose() {
    open = false; if (scene) scene.remove(root); root.remove(b.mesh);
    b.mesh.geometry.dispose(); b.mesh.material.dispose(); if (b.tex) b.tex.dispose(); dot.geometry.dispose(); dot.material.dispose();
  }
  function setColour(hex) { const c = cleanColour(hex); if (c !== model.colour) { model.setColour(c); dirty = true; } }
  function setTab(t) { if ((t === 'codes' || t === 'colour') && t !== model.tab) { model.tab = t; model.message = ''; hover = null; dirty = true; } }
  return { root, board: b, model, layout: L, show, hide, point, update, dispose, setColour, setTab, markDirty() { dirty = true; }, get isOpen() { return open; }, get hover() { return hover; }, get tab() { return model.tab; } };
}
