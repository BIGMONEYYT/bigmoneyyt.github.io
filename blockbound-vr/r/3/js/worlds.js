// BLOCKBOUND worlds board: the left MENU button (laptop M) opens it. It shows the world you are in (MY WORLD, or CODE
// XXXX with who is online), a keypad to type a friend's code, JOIN, NEW CODE (a random code in the field), MY WORLD /
// LEAVE (back to your own world) and the last five codes you joined (tap one to go back). There are no public lobbies:
// a code is a world, saved on every player's headset, so coming back to the same code finds everything as you left it.
// Poke a key with a knuckle, or point and pull the trigger (laptop: click). Same paper look as the pack and stations.
//
// Three parts so the rules are testable in node: worldsLayout (pure rectangles), WorldsModel (typed code, validity,
// recent codes, what a press does) and createWorldsPanel (canvas drawing, placing the board, pointing).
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

// ------------------------------------------------------------------ layout (canvas pixels)
const _layouts = new Map();
export function worldsLayout(chars = DEFAULT_CODE_CHARS) {
  let L = _layouts.get(chars); if (L) return L;
  const W = WORLDS, s = W.key, step = s + W.gap, cols = W.cols, gw = cols * s + (cols - 1) * W.gap, x0 = Math.round((W.w - gw) / 2), rects = [];
  L = { w: W.w, h: 0, rects, x0, gw, chars, statusY: 124, errorY: 168 };
  rects.push({ c: 'close', x: W.w - 104, y: 18, w: 72, h: 72 });
  L.field = { x: x0, y: 198, w: gw, h: 96, n: CODE_MAX };
  const keys = [...chars, '<'], rows = Math.ceil(keys.length / cols), ky = 322;
  keys.forEach((ch, i) => { const r = (i / cols) | 0, c = i % cols; rects.push(ch === '<' ? { c: 'back', x: x0 + c * step, y: ky + r * step, w: s, h: s } : { c: 'key', ch, x: x0 + c * step, y: ky + r * step, w: s, h: s }); });
  const ay = ky + rows * step + 16, bw = Math.floor((gw - 2 * 20) / 3);
  rects.push({ c: 'join', x: x0, y: ay, w: bw, h: 96 }, { c: 'new', x: x0 + bw + 20, y: ay, w: bw, h: 96 }, { c: 'solo', x: x0 + 2 * (bw + 20), y: ay, w: bw, h: 96 });
  L.recentY = ay + 96 + 44;
  const cy = L.recentY + 26, cw = Math.floor((gw - (RECENT_MAX - 1) * 14) / RECENT_MAX);
  for (let i = 0; i < RECENT_MAX; i++) rects.push({ c: 'recent', i, x: x0 + i * (cw + 14), y: cy, w: cw, h: 80 });
  L.h = cy + 80 + 40;
  _layouts.set(chars, L); return L;
}
export function worldsRectAt(L, px, py) { for (const r of L.rects) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return r; return null; }
const sameRect = (a, b) => !!a && !!b && a.c === b.c && a.ch === b.ch && a.i === b.i;

// ------------------------------------------------------------------ the rules (pure)
// current: the code of the world you are in, or null for your own world. press(ref) -> { travel?, close? } | null;
// message: a short line for the board (why JOIN did nothing, and so on).
export class WorldsModel {
  constructor({ current = null, storage = null, chars = DEFAULT_CODE_CHARS, clean = null, random = null } = {}) {
    this.current = current || null; this.storage = storage; this.chars = chars; this.clean = clean; this.random = random;
    this.typed = ''; this.message = ''; this.recent = loadRecent(storage); this.busy = false;
  }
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
    }
    return null;
  }
}

// ------------------------------------------------------------------ drawing + pointing
// status(): { line, error } — the world line (e.g. 'CODE K7QP · online · 3 players') and the net's error, if any.
export function createWorldsPanel({ scene = null, loco, audio = null, storage = null, net = null, current = null, status = null }) {
  const root = new THREE.Group(); root.name = 'worlds'; if (scene) scene.add(root);
  const chars = codeChars(net), L = worldsLayout(chars), b = board(L.w, L.h, WORLDS.metres); b.mesh.name = 'panel-worlds'; root.add(b.mesh);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xd2572b, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  dot.renderOrder = 96; dot.visible = false; b.mesh.add(dot);
  const model = new WorldsModel({ current, storage, chars, clean: netFn(net, 'cleanCode'), random: netFn(net, 'randomCode') });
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
    g.font = `900 ${size}px ${FONT}`; g.fillStyle = on ? text : 'rgba(29,26,22,.4)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 2);
  }
  function fit(g, text, max, size, weight = 800) { g.font = `${weight} ${size}px ${FONT}`; const w = g.measureText ? g.measureText(text).width : text.length * size * 0.55; if (w > max) g.font = `${weight} ${Math.max(14, Math.floor(size * max / w))}px ${FONT}`; }
  function draw() {
    const g = b.g; if (!g) return; const s = st();
    g.clearRect(0, 0, L.w, L.h); paper(g, 6, 6, L.w - 12, L.h - 12, 44);
    g.font = `900 46px ${FONT}`; g.fillStyle = EMBER; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('WORLDS', 40, 54);
    g.font = `700 22px ${FONT}`; g.fillStyle = INK; g.textAlign = 'right'; g.fillText(screen ? 'click a key · M closes' : 'poke a key · MENU closes', L.w - 124, 54);
    for (const r of L.rects) if (r.c === 'close') key(g, r, 'X', { size: 38, hot: sameRect(r, hover) });
    // where you are
    g.textAlign = 'left'; fit(g, 'NOW: ' + s.line, L.w - 80, 36, 900); g.fillStyle = MOSS; g.fillText('NOW: ' + s.line, 40, L.statusY);
    const err = s.error || model.message || (model.current ? 'Friends join with this code. Everything you do here is saved.' : "Type a friend's code, or press NEW CODE to start a world");
    fit(g, err, L.w - 80, 26, 700); g.fillStyle = s.error ? EMBER : INK; g.fillText(err, 40, L.errorY);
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
  const signature = () => { const s = st(); return [open, screen, hover ? hover.c + (hover.ch || '') + (hover.i ?? '') : '-', model.typed, model.message, model.busy, model.recent.join(','), s.line, s.error].join('|'); };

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
    if (have) { ref = worldsRectAt(L, (lx / W + 0.5) * L.w, (0.5 - ly / H) * L.h); dot.visible = true; dot.position.set(lx, ly, 0.003); } else dot.visible = false;
    if (!sameRect(ref, hover)) { hover = ref ? { c: ref.c, ch: ref.ch, i: ref.i } : null; dirty = true; }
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
  return { root, board: b, model, layout: L, show, hide, point, update, dispose, markDirty() { dirty = true; }, get isOpen() { return open; }, get hover() { return hover; } };
}
