// BLOCKBOUND panels: the paper boards that float in front of you when you open your pack (36 slots + a 2x2 craft grid),
// a Crafting Bench (3x3 grid), a Chest (27 slots) or a Furnace (fuel, flame, cook slot, progress arrow, result).
// Poke a slot with a knuckle, or point at it and pull the trigger (laptop: click): pick a stack up, put it down, top up,
// swap. With the grip held while poking (laptop: right click) you take half a stack, or put down one item. Taking the
// result of a craft grid crafts once and uses one of each item in the grid; the grip on the result crafts straight into
// the pack. Laptop Shift+click moves a stack across. Closing gives grid items back to the pack (what won't fit drops).
//
// Three parts, so the rules are testable in node: layout (pure rectangles), PanelModel (pure slot logic over the
// inventory, a grid and a station's state) and createPanels (canvas drawing, placing the board, pointing).
import * as THREE from 'three';
import { HOTBAR } from './inventory.js';
import { itemInfo, maxStack, itemBase } from './items.js';
import { board, rr, paper, slot, INK, PAPER, MOSS, EMBER, SKY, GOLD, FONT } from './hud.js';

// ------------------------------------------------------------------ layout (canvas pixels)
export const PANEL = { w: 1024, s: 92, gap: 10, metres: 0.72, dist: 0.5, drop: 0.22 };
export const PANEL_KINDS = {
  player: { title: 'PACK', top: 100, grid: 2 },
  bench: { title: 'CRAFTING TABLE', top: 100, grid: 3 },
  chest: { title: 'CHEST', top: 100, grid: 0 },
  furnace: { title: 'FURNACE', top: 100, grid: 0 },
};
const STEP = PANEL.s + PANEL.gap, X9 = (PANEL.w - (9 * PANEL.s + 8 * PANEL.gap)) / 2, BIG = 110;
const _layouts = new Map();
export function panelLayout(kind) {
  let L = _layouts.get(kind); if (L) return L;
  const K = PANEL_KINDS[kind]; if (!K) throw new Error('no panel ' + kind);
  const s = PANEL.s, rects = []; L = { kind, w: PANEL.w, h: 0, title: K.title, rects, arrow: null, flame: null, labels: [] };
  let bottom = K.top;
  if (K.grid) {
    const n = K.grid, gw = n * s + (n - 1) * PANEL.gap, x0 = Math.round((PANEL.w - (gw + 40 + 100 + 40 + BIG)) / 2);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) rects.push({ c: 'grid', i: r * n + c, x: x0 + c * STEP, y: K.top + r * STEP, w: s, h: s });
    const oy = K.top + Math.round((gw - BIG) / 2);
    L.arrow = { x: x0 + gw + 40, y: oy + 20, w: 100, h: 70 };
    rects.push({ c: 'out', i: 0, x: x0 + gw + 180, y: oy, w: BIG, h: BIG, big: true });
    L.labels.push({ text: n === 2 ? 'craft' : 'bench grid', x: x0 - 20, y: K.top + gw / 2, align: 'right' });
    bottom = K.top + gw;
  } else if (kind === 'chest') {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) rects.push({ c: 'chest', i: r * 9 + c, x: X9 + c * STEP, y: K.top + r * STEP, w: s, h: s });
    bottom = K.top + 3 * STEP - PANEL.gap;
  } else if (kind === 'furnace') {
    const y = 160, x = 214;
    rects.push({ c: 'ffuel', i: 0, x, y, w: s, h: s }); L.flame = { x: x + 112, y, w: s, h: s };
    rects.push({ c: 'fin', i: 0, x: x + 224, y, w: s, h: s }); L.arrow = { x: x + 336, y: y + 11, w: 120, h: 70 };
    rects.push({ c: 'fout', i: 0, x: x + 486, y: y - 9, w: BIG, h: BIG, big: true });
    L.labels.push({ text: 'fuel', x: x + s / 2, y: 128, align: 'center' }, { text: 'cook', x: x + 224 + s / 2, y: 128, align: 'center' }, { text: 'done', x: x + 486 + BIG / 2, y: 128, align: 'center' });
    bottom = 296;
  }
  if (kind === 'player') rects.push({ c: 'worlds', i: 0, x: PANEL.w - 246, y: 22, w: 210, h: 60, button: true });
  L.divider = bottom + 20;
  const y0 = bottom + 40;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) rects.push({ c: 'inv', i: HOTBAR + r * 9 + c, x: X9 + c * STEP, y: y0 + r * STEP, w: s, h: s });
  for (let c = 0; c < 9; c++) rects.push({ c: 'inv', i: c, x: X9 + c * STEP, y: y0 + 3 * STEP + 18, w: s, h: s, hot: true });
  L.nameY = y0 + 4 * STEP + 18 + 40; L.h = L.nameY + 64; // the name line, with room for the carried stack beside it
  _layouts.set(kind, L); return L;
}
export function panelSlotAt(kind, px, py) { for (const r of panelLayout(kind).rects) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return r; return null; }
export const sameRef = (a, b) => !!a && !!b && a.c === b.c && a.i === b.i;

// ------------------------------------------------------------------ the slot rules (pure)
// How long an item burns, from recipes.js (fuelSeconds() or its FUEL table). null: no table known (anything goes in).
export function fuelSeconds(recipes, id) {
  if (!recipes) return null;
  try {
    if (typeof recipes.fuelSeconds === 'function') return +recipes.fuelSeconds(id) || 0;
    const F = recipes.FUEL; if (!F) return null;
    if (F instanceof Map) return +F.get(itemBase(id)) || 0;
    return +F[itemBase(id)] || 0;
  } catch { return 0; }
}
const copy = (s) => (s ? { id: s.id, count: s.count } : null);

export class PanelModel {
  // kind: 'player' | 'bench' | 'chest' | 'furnace'; station: the state from stations.at() (chest { slots }, furnace
  // { input, fuel, output, burn, burnMax, cook }); recipes: { matchRecipe, FUEL }; onStation(): called after a change.
  constructor(kind, inventory, { station = null, recipes = null, onStation = null, at = null } = {}) {
    this.kind = kind; this.inv = inventory; this.station = station; this.recipes = recipes; this.onStation = onStation; this.at = at;
    this.gw = PANEL_KINDS[kind] ? PANEL_KINDS[kind].grid : 0; this.grid = new Array(this.gw * this.gw).fill(null);
    if (kind === 'chest' && station && !Array.isArray(station.slots)) station.slots = new Array(27).fill(null);
  }
  get cursor() { return this.inv.cursor; }
  set cursor(v) { this.inv.cursor = v && v.count > 0 ? v : null; }
  refs(c) { return panelLayout(this.kind).rects.filter((r) => r.c === c); }
  get(ref) {
    const st = this.station;
    switch (ref.c) {
      case 'inv': return this.inv.slots[ref.i] || null;
      case 'grid': return this.grid[ref.i] || null;
      case 'out': return this.output();
      case 'chest': return (st && st.slots && st.slots[ref.i]) || null;
      case 'fin': return (st && st.input) || null;
      case 'ffuel': return (st && st.fuel) || null;
      case 'fout': return (st && st.output) || null;
      default: return null;
    }
  }
  put(ref, stack) {
    const s = stack && stack.count > 0 && itemInfo(stack.id) ? { id: itemBase(stack.id), count: stack.count } : null, st = this.station;
    switch (ref.c) {
      case 'inv': this.inv.slots[ref.i] = s; break;
      case 'grid': this.grid[ref.i] = s; break;
      case 'chest': if (st) st.slots[ref.i] = s; break;
      case 'fin': if (st) st.input = s; break;
      case 'ffuel': if (st) st.fuel = s; break;
      case 'fout': if (st) st.output = s; break;
    }
  }
  accepts(ref, id) {
    if (ref.c === 'out' || ref.c === 'fout') return false;
    if (ref.c === 'ffuel') { const f = fuelSeconds(this.recipes, id); return f === null || f > 0; }
    return !!itemInfo(id);
  }
  // What the craft grid makes right now (preview), or null.
  output() {
    if (!this.gw || !this.recipes || typeof this.recipes.matchRecipe !== 'function') return null;
    let any = false; const ids = this.grid.map((s) => { if (s) any = true; return s ? s.id : 0; }); if (!any) return null;
    let r = null; try { r = this.recipes.matchRecipe(ids, this.gw); } catch { r = null; }
    return r && r.count > 0 && itemInfo(r.id) ? { id: itemBase(r.id), count: Math.min(r.count, maxStack(r.id)) } : null;
  }
  consume() { for (let i = 0; i < this.grid.length; i++) { const s = this.grid[i]; if (s) { s.count -= 1; if (s.count <= 0) this.grid[i] = null; } } }
  changed(ref) { if (ref && ref.c !== 'inv' && ref.c !== 'grid' && ref.c !== 'out' && this.onStation) { try { this.onStation(this); } catch (e) { console.warn('station change', e); } } this.inv.touch(); }

  // Crafts once. to: 'cursor' (on the stack you carry) or 'inv' (straight into the pack). Returns true if it crafted.
  craftOnce(to = 'cursor') {
    const r = this.output(); if (!r) return false;
    if (to === 'inv') { if (this.inv.canAdd(r.id) < r.count) return false; this.consume(); this.inv.add(r.id, r.count); return true; }
    const c = this.cursor;
    if (!c) this.cursor = { id: r.id, count: r.count };
    else if (c.id === r.id && c.count + r.count <= maxStack(r.id)) c.count += r.count;
    else return false;
    this.consume(); return true;
  }
  // The one action: poke/click a slot. alt = grip held / right click (half a stack, or one item), shift = laptop move across.
  click(ref, { alt = false, shift = false } = {}) {
    if (!ref) return false;
    let did = false;
    if (ref.c === 'out') {
      if (shift) { let n = 0; while (n < 64 && this.craftOnce('inv')) n++; did = n > 0; }
      else did = this.craftOnce(alt ? 'inv' : 'cursor');
    } else if (shift) did = this.quickMove(ref);
    else if (ref.c === 'fout') did = this.take(ref, alt);
    else did = alt ? this.clickOne(ref) : this.clickMain(ref);
    if (did) this.changed(ref);
    return did;
  }
  clickMain(ref) {
    const s = this.get(ref), c = this.cursor;
    if (!c) { if (!s) return false; this.cursor = copy(s); this.put(ref, null); return true; }
    if (!this.accepts(ref, c.id)) return false;
    if (!s) { this.put(ref, c); this.cursor = null; return true; }
    if (s.id === c.id) {
      const max = maxStack(s.id), k = Math.min(c.count, max - s.count);
      if (k <= 0) { this.put(ref, c); this.cursor = copy(s); return true; }
      s.count += k; c.count -= k; if (c.count <= 0) this.cursor = null; return true;
    }
    this.put(ref, c); this.cursor = copy(s); return true;
  }
  clickOne(ref) {
    const s = this.get(ref), c = this.cursor;
    if (!c) { if (!s) return false; const k = Math.ceil(s.count / 2); this.cursor = { id: s.id, count: k }; s.count -= k; if (s.count <= 0) this.put(ref, null); return true; }
    if (!this.accepts(ref, c.id)) return false;
    if (!s) { this.put(ref, { id: c.id, count: 1 }); }
    else if (s.id === c.id && s.count < maxStack(s.id)) s.count += 1;
    else return false;
    c.count -= 1; if (c.count <= 0) this.cursor = null; return true;
  }
  // Take-only slots (furnace result): onto the cursor, or with alt straight into the pack.
  take(ref, alt) {
    const s = this.get(ref); if (!s) return false;
    if (alt) { const left = this.inv.add(s.id, s.count); if (left === s.count) return false; this.put(ref, left ? { id: s.id, count: left } : null); return true; }
    const c = this.cursor;
    if (!c) { this.cursor = copy(s); this.put(ref, null); return true; }
    if (c.id !== s.id) return false;
    const k = Math.min(s.count, maxStack(s.id) - c.count); if (k <= 0) return false;
    c.count += k; s.count -= k; if (s.count <= 0) this.put(ref, null); return true;
  }
  // Puts a stack into a list of slots (tops up first, then empty ones). Returns how many are left.
  fill(refs, id, n) {
    const max = maxStack(id);
    for (const r of refs) { if (n <= 0) break; const s = this.get(r); if (s && s.id === id && s.count < max && this.accepts(r, id)) { const k = Math.min(n, max - s.count); s.count += k; n -= k; } }
    for (const r of refs) { if (n <= 0) break; if (!this.get(r) && this.accepts(r, id)) { const k = Math.min(n, max); this.put(r, { id, count: k }); n -= k; } }
    return n;
  }
  quickMove(ref) {
    const s = this.get(ref); if (!s) return false;
    let left;
    if (ref.c === 'inv') {
      let dest;
      if (this.kind === 'chest') dest = this.refs('chest');
      else if (this.kind === 'furnace') dest = fuelSeconds(this.recipes, s.id) > 0 && !(this.get({ c: 'fin' }) && this.get({ c: 'fin' }).id === s.id) ? [{ c: 'ffuel', i: 0 }] : [{ c: 'fin', i: 0 }];
      else dest = this.refs('inv').filter((r) => (ref.i < HOTBAR ? r.i >= HOTBAR : r.i < HOTBAR));
      const n = s.count; this.put(ref, null); left = this.fill(dest, s.id, n);
      if (left === n) { this.put(ref, s); return false; }
      if (left > 0) this.put(ref, { id: s.id, count: left });
      return true;
    }
    left = this.inv.add(s.id, s.count); if (left === s.count) return false;
    this.put(ref, left ? { id: s.id, count: left } : null); return true;
  }
  // Stacks in the craft grid (saved with the player if the game closes while a panel is open).
  gridStacks() { return this.grid.filter(Boolean).map(copy); }
  // Closing: grid items and the carried stack go back into the pack. Returns what didn't fit (to drop at the player).
  close() {
    const out = [];
    for (let i = 0; i < this.grid.length; i++) { const s = this.grid[i]; if (!s) continue; this.grid[i] = null; const left = this.inv.add(s.id, s.count); if (left > 0) out.push({ id: s.id, count: left }); }
    const c = this.inv.returnCursor(); if (c) out.push(c);
    this.inv.touch(); return out;
  }
}

// ------------------------------------------------------------------ drawing + pointing
// Furnace progress 0..1: flame = burn / burnMax (seconds of fire), arrow = cook / cookSeconds (seconds cooked).
export function furnaceProgress(st, cookSeconds = 10) {
  if (!st) return { flame: 0, arrow: 0 };
  const flame = st.burnMax > 0 ? Math.max(0, Math.min(1, st.burn / st.burnMax)) : 0;
  return { flame, arrow: Math.max(0, Math.min(1, (+st.cook || 0) / (cookSeconds > 0 ? cookSeconds : 10))) };
}

export function createPanels({ scene = null, inventory, loco, atlas = null, audio = null, recipes = null }) {
  const boards = {}, root = new THREE.Group(); root.name = 'panels'; if (scene) scene.add(root);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xd2572b, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  dot.renderOrder = 96; dot.visible = false;
  let model = null, cur = null, kind = null, hover = null, drawn = '', dirty = true, screen = false, sigT = 0, shift = false;
  const armed = { left: true, right: true }, _v = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();
  const scaleOf = () => (loco && loco.scale > 0 ? loco.scale : 1), cookS = () => (api.recipes && api.recipes.COOK_SECONDS) || 10;
  if (inventory && inventory.onChange) inventory.onChange.add(() => { dirty = true; });
  const api = { recipes, root, dot, boards, onStation: null, onWorlds: null };

  function boardFor(k) {
    let b = boards[k]; if (b) return b;
    const L = panelLayout(k); b = board(L.w, L.h, PANEL.metres); b.layout = L; b.mesh.name = 'panel-' + k; root.add(b.mesh); boards[k] = b; return b;
  }
  function open(k, { station = null, at = null } = {}) {
    if (model) close();
    const b = boardFor(k), S = scaleOf(); kind = k; cur = b;
    model = new PanelModel(k, inventory, { station, recipes: api.recipes, at, onStation: (m) => { if (api.onStation) api.onStation(m); } });
    hover = null; armed.left = armed.right = false; dirty = true; drawn = '';
    const head = loco.head; _d.set(0, 0, -1).applyQuaternion(loco.headRotation); _d.y = 0; if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1); _d.normalize();
    b.mesh.scale.setScalar(S);
    b.mesh.position.copy(head).addScaledVector(_d, (screen ? 0.66 : PANEL.dist) * S); b.mesh.position.y -= (screen ? 0.1 : PANEL.drop) * S;
    b.mesh.lookAt(head); b.mesh.visible = true; b.mesh.add(dot); dot.visible = false;
    if (audio) audio.play('open', { gain: 0.6 });
    return model;
  }
  function close() {
    if (!model) return null;
    const left = model.close(); if (cur) cur.mesh.visible = false; dot.visible = false;
    model = null; cur = null; kind = null; hover = null;
    if (audio) audio.play('close', { gain: 0.6 });
    return left;
  }

  function signature() {
    let s = (hover ? hover.c + hover.i : '-') + '|' + (screen ? 1 : 0);
    if (kind === 'furnace' && model && model.station) { const p = furnaceProgress(model.station, cookS()); s += '|' + Math.round(p.flame * 40) + ',' + Math.round(p.arrow * 40); const st = model.station; for (const q of [st.input, st.fuel, st.output]) s += q ? ',' + q.id + 'x' + q.count : ',0'; }
    return s;
  }
  function drawArrow(g, a, fill) {
    const path = () => { g.beginPath(); g.moveTo(a.x, a.y + a.h * 0.3); g.lineTo(a.x + a.w * 0.62, a.y + a.h * 0.3); g.lineTo(a.x + a.w * 0.62, a.y); g.lineTo(a.x + a.w, a.y + a.h / 2); g.lineTo(a.x + a.w * 0.62, a.y + a.h); g.lineTo(a.x + a.w * 0.62, a.y + a.h * 0.7); g.lineTo(a.x, a.y + a.h * 0.7); g.closePath(); };
    path(); g.fillStyle = '#e4d2a9'; g.fill();
    if (fill > 0) { g.save(); path(); g.clip(); g.fillStyle = EMBER; g.fillRect(a.x, a.y, a.w * fill, a.h); g.restore(); }
    path(); g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = INK; g.stroke();
  }
  function drawFlame(g, f, fill) {
    const cx = f.x + f.w / 2, b = f.y + f.h * 0.92, t = f.y + f.h * 0.06, w = f.w * 0.36;
    const path = () => { g.beginPath(); g.moveTo(cx, t); g.bezierCurveTo(cx + w * 0.4, t + f.h * 0.25, cx + w * 1.25, t + f.h * 0.42, cx + w, b - f.h * 0.18); g.quadraticCurveTo(cx + w * 0.7, b, cx, b); g.quadraticCurveTo(cx - w * 0.7, b, cx - w, b - f.h * 0.18); g.bezierCurveTo(cx - w * 1.2, t + f.h * 0.45, cx - w * 0.2, t + f.h * 0.35, cx, t); g.closePath(); };
    path(); g.fillStyle = '#e4d2a9'; g.fill();
    if (fill > 0) { g.save(); path(); g.clip(); const h = (b - t) * fill; g.fillStyle = EMBER; g.fillRect(f.x, b - h, f.w, h); g.fillStyle = GOLD; g.fillRect(f.x, b - h * 0.45, f.w, h * 0.45); g.restore(); }
    path(); g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = INK; g.stroke();
  }
  function drawButton(g, r, text, hot) {
    rr(g, r.x, r.y, r.w, r.h, 20); g.fillStyle = SKY; g.fill(); g.lineWidth = 5; g.strokeStyle = hot ? GOLD : INK; g.stroke();
    g.font = `900 30px ${FONT}`; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 2);
  }
  function draw() {
    if (!cur || !cur.g) return; const g = cur.g, L = cur.layout, m = model;
    g.clearRect(0, 0, L.w, L.h); paper(g, 6, 6, L.w - 12, L.h - 12, 44);
    g.font = `900 46px ${FONT}`; g.fillStyle = EMBER; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(L.title, 40, 52);
    const btnR = L.rects.find((r) => r.c === 'worlds'), right = btnR ? btnR.x - 24 : L.w - 40;
    const tw = g.measureText ? g.measureText(L.title).width : L.title.length * 30, room = right - 40 - tw - 30;
    const hint = screen ? 'click: pick up / put · right click: half / one · shift: move · Tab closes' : 'poke a slot · grip + poke: half / one · B or Y closes';
    g.font = `700 22px ${FONT}`; const hw = g.measureText ? g.measureText(hint).width : hint.length * 11; if (hw > room) g.font = `700 ${Math.max(14, Math.floor(22 * room / hw))}px ${FONT}`;
    g.fillStyle = INK; g.textAlign = 'right';
    g.fillText(hint, right, 52);
    g.font = `800 24px ${FONT}`; g.fillStyle = MOSS; g.textBaseline = 'middle';
    for (const l of L.labels) { g.textAlign = l.align; g.fillText(l.text, l.x, l.y); }
    g.strokeStyle = 'rgba(29,26,22,.35)'; g.lineWidth = 4; g.setLineDash([14, 10]); g.beginPath(); g.moveTo(40, L.divider); g.lineTo(L.w - 40, L.divider); g.stroke(); g.setLineDash([]);
    const out = m.gw ? m.output() : null;
    if (L.arrow) drawArrow(g, L.arrow, kind === 'furnace' ? furnaceProgress(m.station, cookS()).arrow : out ? 1 : 0);
    if (L.flame) drawFlame(g, L.flame, furnaceProgress(m.station, cookS()).flame);
    for (const r of L.rects) {
      if (r.button) { drawButton(g, r, 'WORLDS', sameRef(r, hover)); continue; }
      const st = r.c === 'out' ? out : m.get(r), isHover = sameRef(r, hover);
      slot(g, r.x, r.y, r.w, st, { hover: isHover, selected: (r.c === 'inv' && r.i === inventory.selected) || ((r.c === 'out' || r.c === 'fout') && !!st), label: r.hot ? String(r.i + 1) : '', atlas });
    }
    const c = inventory.cursor;
    if (c) { // the stack you carry, drawn over the hovered slot (or in the corner)
      const r = hover ? L.rects.find((q) => sameRef(q, hover)) : null, x = r ? r.x + 34 : L.w - 140, y = r ? r.y - 34 : L.nameY - 40;
      g.save(); g.shadowColor = 'rgba(29,26,22,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 6; slot(g, x, y, 80, c, { atlas }); g.restore();
    }
    const hs = hover ? (hover.c === 'out' ? out : m.get(hover)) : null, info = hs && itemInfo(hs.id);
    g.font = `800 30px ${FONT}`; g.fillStyle = INK; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(info ? info.name + (hover.c === 'out' ? '  (take to craft)' : '') : c ? (itemInfo(c.id) || {}).name || '' : '', 40, L.nameY);
    cur.tex.needsUpdate = true;
  }

  // pointers: { pokes: [{ side, tip: Vector3 (world), alt }], ray: { o, d, click, alt } | null }. Returns the action done or null.
  function point({ pokes = [], ray = null } = {}) {
    if (!model || !cur) return null;
    const b = cur, L = b.layout; b.mesh.updateMatrixWorld(true); _inv.copy(b.mesh.matrixWorld).invert();
    const W = PANEL.metres, H = PANEL.metres * L.h / L.w;
    let lx = 0, ly = 0, have = false, pressed = false, alt = false;
    for (const p of pokes) {
      if (!p || !p.tip) continue;
      _v.copy(p.tip).applyMatrix4(_inv); // board space (unscaled metres: the board's own scale is S)
      const inside = Math.abs(_v.x) < W / 2 && Math.abs(_v.y) < H / 2, zz = _v.z; // z in board units = world / S
      if (_v.z > 0.03 || !inside) armed[p.side] = true;
      if (inside && zz < 0.12 && zz > -0.1 && !have) { lx = _v.x; ly = _v.y; have = true; }
      if (armed[p.side] && inside && zz < 0.008 && zz > -0.1) { pressed = true; alt = !!p.alt; armed[p.side] = false; lx = _v.x; ly = _v.y; have = true; break; }
    }
    if (!have && ray && ray.o && ray.d) {
      _o.copy(ray.o).applyMatrix4(_inv); _d.copy(ray.d).transformDirection(_inv);
      if (_d.z < -1e-4 && _o.z > 0) { const t = -_o.z / _d.z; lx = _o.x + _d.x * t; ly = _o.y + _d.y * t; have = Math.abs(lx) < W / 2 && Math.abs(ly) < H / 2; if (have && (ray.click || ray.alt)) { pressed = true; alt = !ray.click && !!ray.alt; } }
    }
    let ref = null;
    if (have) { ref = panelSlotAt(kind, (lx / W + 0.5) * L.w, (0.5 - ly / H) * L.h); dot.visible = true; dot.position.set(lx, ly, 0.003); } else dot.visible = false;
    if (!sameRef(ref, hover)) hover = ref ? { c: ref.c, i: ref.i } : null;
    if (pressed && ref && ref.c === 'worlds') { if (audio) audio.play('click', { gain: 0.5 }); if (api.onWorlds) api.onWorlds(); return { ref, did: true, alt }; }
    if (pressed && ref) {
      const did = model.click(ref, { alt, shift: !!(ray && ray.shift) || shift });
      if (audio) audio.play('click', { gain: did ? 0.5 : 0.18, rate: did ? 1 : 0.7 });
      dirty = true; return { ref, did, alt };
    }
    return null;
  }

  // Each frame: repaint when something changed; closes (returning leftovers) if the player moved away.
  function update(dt, isScreen) {
    if (isScreen !== screen) { screen = isScreen; dirty = true; }
    if (!model) return null;
    sigT -= dt; const sig = sigT <= 0 || dirty ? signature() : drawn;
    if (sigT <= 0) sigT = 1 / 12;
    if (dirty || sig !== drawn) { dirty = false; drawn = sig; draw(); }
    if (loco.head.distanceTo(cur.mesh.position) > 4 * scaleOf()) return close() || [];
    return null;
  }
  const more = {
    open, close, point, update,
    get isOpen() { return !!model; },
    get kind() { return kind; },
    get model() { return model; },
    get hover() { return hover; },
    get board() { return cur; },
    set shift(v) { shift = !!v; },
    markDirty() { dirty = true; },
    layout: panelLayout,
    // Removes the boards from the scene. Close first (dispose does not give grid items back).
    dispose() {
      model = null; cur = null; kind = null; if (scene) scene.remove(root);
      for (const k in boards) { const b = boards[k]; root.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); if (b.tex) b.tex.dispose(); delete boards[k]; }
      dot.geometry.dispose(); dot.material.dispose();
    },
  };
  Object.defineProperties(api, Object.getOwnPropertyDescriptors(more)); // keeps the getters live (Object.assign would not)
  return api;
}
