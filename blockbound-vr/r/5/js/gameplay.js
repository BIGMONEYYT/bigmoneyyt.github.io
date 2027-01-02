// BLOCKBOUND gameplay: the mining fist (index trigger held + a hard swing breaks blocks), held tools, dropping and picking
// up, placing the held block where your right hand is (grip), the hotbar, the inventory button that opens your pack or the
// station your hand is on / you look at (B or Y, laptop Tab), the pack/bench/chest/furnace panels, water sounds,
// ambience, and saving the player (position, facing, inventory). main.js wires loco.onTouch -> gp.onTouch and calls
// gp.update. The player is loco.scale (S) times real size: every length and speed below is for S = 1 and grows by S.
// Update 3: the left MENU button (laptop M) opens the WORLDS board (worlds.js: join a friend's code, a new code, back to
// your own world, recent codes), which calls the travel() main passes in. In a code world, drops are shared with the
// other players (netdrops.js) and chest/furnace boards redraw when someone else changes them. gp.dispose() takes
// everything back out of the scene so main can build a fresh gameplay for the next world.
// Update 4: the WORLDS board has a COLOUR tab. A pick saves settings.colour and calls onColour(hex) (main tints hands,
// body and tells the net); onColour is also called once at the start with the saved colour.
// Update 5: health and fighting (health.js). 10 hearts on the wrist and the laptop strip, slow regen, gp.hurt(amount,
// fromPos) (red flash round the view, both hands buzz, hurt sound, knockback), DEFEATED at 0 (the pack drops where you
// fell, back at world.spawnPoint() after 3 s through onRespawn(headPos), full health; saved with the player). A fast hand
// (trigger held or not) or a held tool's head through a night monster hits it (mobs.hitTest / mobs.damage from mobs.js);
// a strike that finds a monster never digs the block behind it. Laptop: left click on a monster within reach hits it.
import * as THREE from 'three';
import { BLOCKS, SOLID, CROSS, LIQUID, AIR, UNLOADED, B, replaceable, withFacing, facingToward } from './blocks.js';
import { Inventory, HOTBAR } from './inventory.js';
import { itemInfo, isBlockItem, isTool, isMaterial, toolPower, makeItemMesh, toolHeadOffset, blockColour } from './items.js';
import { createDrops } from './drops.js';
import { createHud } from './hud.js';
import { createPanels } from './panels.js';
import { createFx, CRACK_STAGES } from './fx.js';
import { createAmbience } from './ambience.js';
import { createWorldsPanel, pushRecent, cleanColour } from './worlds.js';
import { createNetDrops, listen } from './netdrops.js';
import { Health, HEALTH, FIGHT, fistDamage, toolDamage, knockVector, createHurtFx } from './health.js';

export const STRIKE = { minSpeed: 1.2, fullSpeed: 3.0, cooldown: 0.16, decayAfter: 2.5, decayTime: 1.5, reach: 4.5, laptopRate: 0.25, toolSpeed: 2.0 };
export const BODY = { headR: 0.15, bodyR: 0.15, bodyDown: 0.7 }; // head sphere + a short body below it (hands are the legs)
// station: head ray to open a station; touch: a hand this close to a station opens it; placeRay: fallback placing ray;
// ghost: the cell this far in front of the knuckles; magnet/grab: drop pickup radius (grab = grip closed)
export const REACH = { station: 3, touch: 0.15, placeRay: 1.5, ghost: 0.1, magnet: 1.0, grab: 1.5, placeBuffer: 0.25 };
// Water sounds: one quiet sound per hand at a time. Gaps in seconds, speeds in m/s (x S), gains are the loudest they get.
export const WATER_SOUND = { splashGap: 0.5, strokeGap: 0.6, anyGap: 0.22, entrySpeed: 0.7, strokeSpeed: 1.8, wetFor: 0.15, splashMax: 0.3, strokeMax: 0.18, under: 0.6 };
export const SAVE_KEY = 'blockbound.player.v1';

// How hard a swing at this speed (m/s) hits: 0 below the threshold, 0.35 just over it, 1 at full speed. S = player scale.
export function swingStrength(speed, S = 1) {
  const lo = STRIKE.minSpeed * S, hi = STRIKE.fullSpeed * S;
  if (!(speed >= lo)) return 0;
  return Math.min(1, 0.35 + 0.65 * (speed - lo) / (hi - lo));
}
export const bodyFor = (S = 1) => (S === 1 ? BODY : { headR: BODY.headR * S, bodyR: BODY.bodyR * S, bodyDown: BODY.bodyDown * S });
export const stationKind = (id) => { const b = BLOCKS[id]; return (b && b.station) || null; };
const cellKey = (x, y, z) => ((x + 32768) * 65536 + (z + 32768)) * 128 + y;

// Block damage bookkeeping. hit() adds damage = strength x tool multiplier; the block breaks at its hardness.
// Damage left alone for decayAfter seconds drains away. Pure apart from world.getBlock/setBlock (tested in node).
export class Breaker {
  constructor(world) { this.world = world; this.map = new Map(); this.latest = []; this.stations = null; this.beforeBreak = null; }
  hit(x, y, z, strength, itemId = 0) {
    const w = this.world, id = w.getBlock(x, y, z), b = BLOCKS[id];
    if (!b || id === AIR || id === UNLOADED || b.liquid || !(b.hardness > 0) || !(strength > 0)) return { state: 'none', id };
    const power = toolPower(itemId, id), k = cellKey(x, y, z);
    let e = this.map.get(k);
    if (!e || e.id !== id) { e = { x, y, z, id, damage: 0, idle: 0, hardness: b.hardness, key: k }; this.map.set(k, e); }
    e.damage += b.cross ? b.hardness : strength * power.mult; e.idle = 0;
    this.latest = this.latest.filter((q) => q !== e); this.latest.unshift(e); if (this.latest.length > 4) this.latest.length = 4;
    if (e.damage + 1e-6 < b.hardness) return { state: 'damaged', id, damage: e.damage, hardness: b.hardness, stage: this.stage(e) };
    return this.breakAt(x, y, z, power.tier);
  }
  // Removes the block (water next to it flows into the hole) and says what drops; a plant on top goes with it.
  breakAt(x, y, z, tier = 0) {
    const w = this.world, id = w.getBlock(x, y, z), b = BLOCKS[id]; this.forget(x, y, z);
    if (!b || id === AIR || id === UNLOADED || b.liquid) return { state: 'none', id };
    const wet = !b.cross && (LIQUID[w.getBlock(x, y + 1, z)] || LIQUID[w.getBlock(x + 1, y, z)] || LIQUID[w.getBlock(x - 1, y, z)] || LIQUID[w.getBlock(x, y, z + 1)] || LIQUID[w.getBlock(x, y, z - 1)]);
    // a station: close a panel that is open on it first, then take what is inside (it drops with the block)
    let contents = null;
    if (b.station) {
      if (this.beforeBreak) { try { this.beforeBreak(x, y, z, id); } catch (e) { console.warn('beforeBreak', e); } }
      if (this.stations && typeof this.stations.broken === 'function') { try { contents = this.stations.broken(x, y, z) || null; } catch (e) { console.warn('stations.broken', e); } }
    }
    w.setBlock(x, y, z, wet ? B.WATER : AIR);
    const res = { state: 'broken', id, x, y, z, drop: tier >= (b.needs || 0) && b.drop != null ? b.drop : null, extra: null, contents: contents && contents.length ? contents : null };
    const above = w.getBlock(x, y + 1, z);
    if (!b.cross && CROSS[above]) { w.setBlock(x, y + 1, z, AIR); this.forget(x, y + 1, z); res.extra = { id: above, x, y: y + 1, z, drop: BLOCKS[above].drop }; }
    return res;
  }
  forget(x, y, z) { const e = this.map.get(cellKey(x, y, z)); if (e) { this.map.delete(e.key); this.latest = this.latest.filter((q) => q !== e); } }
  damageAt(x, y, z) { const e = this.map.get(cellKey(x, y, z)); return e ? e.damage : 0; }
  stage(e) { return Math.min(CRACK_STAGES - 1, Math.floor(e.damage / e.hardness * CRACK_STAGES)); }
  update(dt) {
    if (!this.map.size) return;
    for (const e of this.map.values()) {
      e.idle += dt;
      if (this.world.getBlock(e.x, e.y, e.z) !== e.id) { this.forget(e.x, e.y, e.z); continue; }
      if (e.idle > STRIKE.decayAfter) { e.damage -= e.hardness / STRIKE.decayTime * dt; if (e.damage <= 0) this.forget(e.x, e.y, e.z); }
    }
  }
}

// The block a hand touched: step back from the hand's centre against the surface normal until a cell holds it.
const TOUCH_STEPS = [0.02, 0.06, 0.1, 0.16, 0.24, 0.34];
export function touchedBlock(world, point, normal, wantId, out, S = 1) {
  const nx = normal ? normal.x : 0, ny = normal ? normal.y : 1, nz = normal ? normal.z : 0;
  for (const d0 of TOUCH_STEPS) {
    const d = d0 * S;
    const x = Math.floor(point.x - nx * d), y = Math.floor(point.y - ny * d), z = Math.floor(point.z - nz * d), id = world.getBlock(x, y, z);
    if (id === UNLOADED) return null;
    if (wantId !== undefined && wantId !== null ? id === wantId : SOLID[id]) { out.x = x; out.y = y; out.z = z; out.id = id; return out; }
  }
  return wantId !== undefined && wantId !== null ? touchedBlock(world, point, normal, null, out, S) : null;
}

// Distance from a point to a unit cell box, squared.
function cellDist2(px, py, pz, x, y, z) {
  const dx = px < x ? x - px : px > x + 1 ? px - x - 1 : 0, dy = py < y ? y - py : py > y + 1 ? py - y - 1 : 0, dz = pz < z ? z - pz : pz > z + 1 ? pz - z - 1 : 0;
  return dx * dx + dy * dy + dz * dz;
}
// Would a block here overlap the head sphere or the body capsule under it?
export function hitsPlayer(x, y, z, head, o = BODY) {
  if (!head) return false;
  if (cellDist2(head.x, head.y, head.z, x, y, z) < o.headR * o.headR) return true;
  const step = o.bodyDown / 7; // 0.1 m at S = 1
  for (let d = step; d <= o.bodyDown + 1e-6; d += step) if (cellDist2(head.x, head.y - d, head.z, x, y, z) < o.bodyR * o.bodyR) return true;
  return false;
}
// Can item id be placed at cell x,y,z? Replaceable cell, a solid face neighbour (plants: solid ground under them),
// never water as an item, never inside the player.
export function canPlace(world, x, y, z, id, head = null, o = BODY) {
  if (!isBlockItem(id) || LIQUID[id] || id === UNLOADED) return false;
  const cur = world.getBlock(x, y, z);
  if (cur === UNLOADED || cur === id || !replaceable(cur)) return false;
  if (CROSS[id]) { const under = world.getBlock(x, y - 1, z); return cur === AIR && under !== UNLOADED && SOLID[under] === 1; }
  let touch = false;
  for (const [dx, dy, dz] of NEIGH) { const n = world.getBlock(x + dx, y + dy, z + dz); if (n !== UNLOADED && SOLID[n]) { touch = true; break; } }
  if (!touch) return false;
  if (SOLID[id] && hitsPlayer(x, y, z, head, o)) return false;
  return true;
}
const NEIGH = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// The cell in front of the knuckles: tip + 0.1 m along the hand's forward.
export function placeCell(tip, fwd, out, S = 1) { const k = REACH.ghost * S; out.x = Math.floor(tip.x + fwd.x * k); out.y = Math.floor(tip.y + fwd.y * k); out.z = Math.floor(tip.z + fwd.z * k); return out; }
// Fallback placing: a short ray; the cell on the face it hits (a plant's own cell). null if nothing or no face (started inside).
export function rayPlaceCell(world, o, d, dist, out) {
  let hit = null; try { hit = world.raycast(o, d, dist); } catch { hit = null; }
  if (!hit || hit.id === UNLOADED) return null;
  if (CROSS[hit.id]) { out.x = hit.x; out.y = hit.y; out.z = hit.z; return out; }
  const nx = hit.nx | 0, ny = hit.ny | 0, nz = hit.nz | 0; if (!nx && !ny && !nz) return null;
  out.x = hit.x + nx; out.y = hit.y + ny; out.z = hit.z + nz; return out;
}
// The id actually put in the world: a block with a front turns it towards the player's head.
export function placedId(id, x, z, head) { const b = BLOCKS[id]; return b && b.facing !== undefined && head ? withFacing(id, facingToward(x, z, head.x, head.z)) : id; }
// A station block the point is in or within r of (nearest), or null.
export function stationNear(world, p, r, out = {}) {
  if (!p) return null; let best = Infinity, found = null;
  for (let y = Math.floor(p.y - r); y <= Math.floor(p.y + r); y++) for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
    const id = world.getBlock(x, y, z); if (!stationKind(id)) continue;
    const d2 = cellDist2(p.x, p.y, p.z, x, y, z); if (d2 <= r * r && d2 < best) { best = d2; out.x = x; out.y = y; out.z = z; out.id = id; found = out; }
  }
  return found;
}
// The station a ray (head or view) hits within maxDist, or null (a block in front of it hides it).
export function stationLookedAt(world, o, d, maxDist) {
  let hit = null; try { hit = world.raycast(o, d, maxDist); } catch { hit = null; }
  return hit && stationKind(hit.id) ? { x: hit.x, y: hit.y, z: hit.z, id: hit.id } : null;
}

// ------------------------------------------------------------------ player save
export function savePlayer(storage, name, data) {
  if (!storage) return false;
  try { let all = {}; try { all = JSON.parse(storage.getItem(SAVE_KEY) || '{}') || {}; } catch { all = {}; } all[name] = { v: 1, ...data, t: Date.now() }; storage.setItem(SAVE_KEY, JSON.stringify(all)); return true; } catch { return false; }
}
export function loadPlayer(storage, name) {
  if (!storage) return null;
  try { const all = JSON.parse(storage.getItem(SAVE_KEY) || '{}'); const p = all && all[name]; return p && p.v === 1 ? p : null; } catch { return null; }
}

// ------------------------------------------------------------------ the game
const SIDES = ['left', 'right'], TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const num = (v) => (typeof v === 'number' && v === v ? v : 0);
const yawOf = (q, tmp) => { tmp.set(0, 0, -1).applyQuaternion(q); return Math.hypot(tmp.x, tmp.z) > 0.05 ? Math.atan2(-tmp.x, -tmp.z) : 0; };

// stations / recipes: pass them in (tests, or main.js owning them), or leave them out and gameplay loads recipes.js and
// stations.js itself (createStations(world), ticked here). gp.ready resolves once they are in.
// travel({ code }) / travel({ solo: true }): main's world switch (may return a Promise). net: B's net.js object (or null).
// code: the code of this world (null = your own world); left out, it is read from world.saveName ('code:XXXX').
export function worldCode(world, code) {
  if (typeof code === 'string' && code) return code;
  if (code === null) return null;
  const n = world && typeof world.saveName === 'string' ? world.saveName : '';
  return n.startsWith('code:') ? n.slice(5) || null : null;
}
// The world line for the wrist and the worlds board.
export function worldLine(code, net) {
  if (!code) return 'MY WORLD';
  const st = net ? net.state : 'offline';
  if (st === 'connecting') return 'CODE ' + code + ' · connecting…';
  if (st !== 'online') return 'CODE ' + code + ' · offline';
  const n = 1 + (net.peers && typeof net.peers.size === 'number' ? net.peers.size : 0);
  return 'CODE ' + code + ' · ' + n + (n === 1 ? ' player' : ' players');
}

// onColour(hex): the player's colour ('#rrggbb'), once at the start (the saved settings.colour) and on every pick.
export function createGameplay({ scene, camera, world, loco, hands = null, input, audio = null, settings = null, storage = undefined, stations: givenStations, recipes: givenRecipes, travel = null, net = null, code: givenCode, onColour = null, mobs: givenMobs = null, onRespawn: givenRespawn = null }) {
  const sound = audio || { play() {}, loop() { return { setGain() {}, setPos() {}, stop() {} }; } };
  const store = storage !== undefined ? storage : (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
  const atlas = world.atlas || null;
  const inventory = new Inventory(36);
  const drops = createDrops({ scene, world, inventory, audio: sound, atlas });
  const fx = createFx({ scene, world });
  const hud = createHud({ camera, scene, inventory, loco, atlas, audio: sound });
  const panels = createPanels({ scene, inventory, loco, atlas, audio: sound, recipes: givenRecipes || null });
  const breaker = new Breaker(world);
  const ambience = createAmbience({ audio: sound, world, loco });
  const code = worldCode(world, givenCode);
  if (code && store) pushRecent(store, code); // joined by link or by the board: it's a recent code either way
  const netDrops = createNetDrops({ drops, net, inventory, audio: sound, where: () => loco.head });
  const spawnDrop = (id, n, pos, vel, delay) => netDrops.spawn(id, n, pos, vel, delay);
  // health (update 5). mobs: mobs.js's object (or a function giving it), may be null or set later (gp.mobs = m).
  const health = new Health(HEALTH.max), hurtFx = createHurtFx(camera);
  let mobsRef = givenMobs, respawnCb = typeof givenRespawn === 'function' ? givenRespawn : null, deathPos = null, lastSec = -1, lastMobHit = null;
  const mobHitAt = { left: -9, right: -9 };
  health.onChange.add((h, what) => hud.setHealth(h.hp, h.max, { glow: what === 'hurt' || what === 'heal' }));
  hud.setHealth(health.hp, health.max);
  const netError = () => { try { const e = net && net.error; return e ? String(e.message || e) : ''; } catch { return ''; } };
  // your colour: saved in settings.colour, shown on the board's COLOUR tab, handed to main
  let colour = cleanColour(settings && typeof settings.get === 'function' ? settings.get('colour') : null);
  const tellColour = (c) => { if (typeof onColour === 'function') { try { onColour(c); } catch (e) { console.warn('onColour', e); } } };
  const worlds = createWorldsPanel({ scene, loco, audio: sound, storage: store, net, current: code, status: () => ({ line: worldLine(code, net), error: netError() }), colour });
  function setColour(hex, { save: keep = true, tell = true } = {}) {
    const c = cleanColour(hex); if (disposed) return c;
    const changed = c !== colour; colour = c; worlds.setColour(c);
    if (keep && settings && typeof settings.set === 'function') { try { settings.set('colour', c); } catch (e) { console.warn('settings colour', e); } }
    if (tell && changed) tellColour(c);
    return c;
  }
  // settings.colour changed elsewhere (another page control): follow it, and let main know
  const offColour = settings && typeof settings.on === 'function' ? settings.on('colour', (v) => { if (!disposed && cleanColour(v) !== colour) setColour(v, { save: false }); }) : null;
  tellColour(colour);
  let disposed = false, pendingTravel = null, statusT = 0;
  const saveName = () => world.saveName || ((settings && settings.get ? settings.get('world') : 'world1') + ':' + (settings && settings.get ? settings.get('seed') : 0));
  const scale = () => (loco && loco.scale > 0 ? loco.scale : 1);

  let stations = givenStations !== undefined ? givenStations : null, recipes = givenRecipes !== undefined ? givenRecipes : null, ownStations = false;
  breaker.stations = stations;
  const ready = (async () => {
    if (givenRecipes === undefined) { try { recipes = await import('./recipes.js'); } catch (e) { console.warn('recipes.js', e); } }
    panels.recipes = recipes;
    if (givenStations === undefined && world.blockData) {
      try { const m = await import('./stations.js'); if (disposed) return; stations = m.createStations(world); ownStations = true; } catch (e) { console.warn('stations.js', e); }
    }
    if (disposed) return; // thrown away before it finished loading
    breaker.stations = stations;
    if (!disposed && stations && stations.onChange && stations.onChange.add) stations.onChange.add(onStationChange);
  })();
  // A chest or furnace changed (someone else's board, the host's furnace tick, a world merge): the board open on it
  // shows the new contents. A whole new state object (synced from another player) replaces the board's copy.
  function onStationChange(x, y, z, state) {
    const m = panels.model; if (!m || !m.at || m.at.x !== x || m.at.y !== y || m.at.z !== z) return;
    if (m.kind === 'bench') return;
    const s = state && typeof state === 'object' ? state : stations && stations.at ? stations.at(x, y, z) : null;
    if (s && s.kind === m.kind && s !== m.station) { m.station = s; if (m.kind === 'chest' && !Array.isArray(s.slots)) s.slots = new Array(27).fill(null); }
    if (m.kind !== 'furnace') panels.markDirty(); // furnaces repaint from their own signature (they tick every frame)
  }
  panels.onStation = (m) => { if (stations && m.at && typeof stations.changed === 'function') stations.changed(m.at.x, m.at.y, m.at.z); };
  breaker.beforeBreak = (x, y, z) => { const m = panels.model; if (m && m.at && m.at.x === x && m.at.y === y && m.at.z === z) dropStacks(panels.close()); };

  let time = 0, saveT = 0, fullT = 0, loaded = false, laptopHitT = 0, tabPressed = false, ownSet = -1, ownDelta = 0, shiftHeld = false, placeBuf = 0, waterAny = -9, heldT = 0;
  const last = { left: -9, right: -9 }, toolArm = { ok: true, t: 0 };
  const V = () => new THREE.Vector3();
  const handState = () => ({ tip: V(), prev: V(), from: V(), vel: V(), speed: 0, has: false, wet: false, wetT: 0, waterT: -9 });
  const hand = { left: handState(), right: handState() };
  const btnState = () => ({ trig: false, grip: false, a: false, b: false, trigDown: false, gripDown: false, aDown: false, bDown: false, flick: false, flickDir: 0 });
  const btn = { left: btnState(), right: btnState() };
  const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _s = V(), _f = V(), _g = V(), _k = V(), _q = new THREE.Quaternion(), _col = new THREE.Color(), cell = { x: 0, y: 0, z: 0, id: 0 }, ghost = { x: 0, y: 0, z: 0, ok: false, how: '' }, found = { x: 0, y: 0, z: 0, id: 0 };
  const toolHead = { now: V(), prev: V(), has: false, id: 0 };
  const targets = [{ p: loco.head, r: 1.0 }, { p: hand.left.tip, r: 1.0 }, { p: hand.right.tip, r: 1.0 }];

  // laptop keys that the input object may not give (Tab opens the pack; digits/wheel if input has no hotbarSet; Shift)
  const winOn = [];
  if (typeof window !== 'undefined' && window.addEventListener) {
    const on = (type, fn, opt) => { window.addEventListener(type, fn, opt); winOn.push([type, fn, opt]); };
    on('keydown', (e) => {
      if (e.key === 'Shift') shiftHeld = true;
      if (!input.screen) return;
      if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) tabPressed = true; }
      else if (e.code === 'KeyM' && !e.repeat) menuKey = true;
      else if (/^Digit[1-9]$/.test(e.code)) ownSet = +e.code.slice(5) - 1;
    });
    on('keyup', (e) => { if (e.key === 'Shift') shiftHeld = false; });
    on('blur', () => { shiftHeld = false; });
    on('wheel', (e) => { if (input.screen) ownDelta += Math.sign(e.deltaY); }, { passive: true });
  }
  let menuKey = false;

  // ---- held item in the right hand (sized for the player: S / the anchor's own world scale)
  let heldId = -1, heldMesh = null, heldK = 0, fallbackAnchor = null;
  const anchorOf = (side) => { try { const a = hands && hands.anchor && hands.anchor(side); if (a) return a; } catch { /* no anchor */ } if (!fallbackAnchor) { fallbackAnchor = new THREE.Group(); if (scene) scene.add(fallbackAnchor); } return fallbackAnchor; };
  function heldScale() {
    const a = anchorOf('right'); a.updateWorldMatrix(true, false); a.getWorldScale(_s);
    const w = _s.x > 1e-6 && Number.isFinite(_s.x) ? _s.x : 1; return scale() / w;
  }
  function syncHeld(dt) {
    const id = inventory.selectedId(); heldT -= dt;
    let k = heldK; if (heldT <= 0 || id !== heldId) { heldT = 0.5; k = heldScale(); }
    if (id === heldId && Math.abs(k - heldK) < 1e-3) return;
    heldId = id; heldK = k;
    if (heldMesh) { heldMesh.parent && heldMesh.parent.remove(heldMesh); heldMesh = null; }
    if (!id) return;
    heldMesh = makeItemMesh(id, atlas);
    if (isTool(id)) { heldMesh.scale.setScalar(k); heldMesh.position.set(0, 0, 0); }
    else if (isMaterial(id)) { heldMesh.scale.setScalar(k); heldMesh.position.set(0, 0.02 * k, 0.06 * k); }
    else if (CROSS[id]) { heldMesh.scale.setScalar(0.2 * k); heldMesh.position.set(0, 0.06 * k, 0.05 * k); }
    else { heldMesh.scale.setScalar(0.13 * k); heldMesh.position.set(0, 0.01 * k, 0.06 * k); }
    anchorOf('right').add(heldMesh);
  }
  function selectionChanged() { const s = inventory.selectedStack(), info = s && itemInfo(s.id); hud.showName(info ? info.name : 'Empty hand'); sound.play('click', { gain: 0.45 }); }

  // ---- input reading (uses the input's own edge flags when it has them)
  function readButtons() {
    for (const side of SIDES) {
      const h = input[side] || {}, s = btn[side];
      let trig = num(h.trigger) > 0.5, grip = (typeof h.grip === 'number' ? h.grip : h.fingers ? num(h.fingers.grip) : 0) > 0.6;
      if (input.screen && side === 'right' && typeof h.grip !== 'number' && Array.isArray(input.buttons)) { trig = trig || !!input.buttons[0]; grip = !!input.buttons[1]; }
      const a = typeof h.a === 'boolean' ? h.a : !!h.button, b = !!h.b;
      s.trigDown = typeof h.triggerDown === 'boolean' ? h.triggerDown : trig && !s.trig;
      s.gripDown = typeof h.gripDown === 'boolean' ? h.gripDown : grip && !s.grip;
      s.aDown = typeof h.aDown === 'boolean' ? h.aDown : a && !s.a;
      s.bDown = typeof h.bDown === 'boolean' ? h.bDown : b && !s.b;
      s.trig = trig; s.grip = grip; s.a = a; s.b = b;
      const sx = h.stick ? num(h.stick.x) : 0; s.flickDir = 0;
      if (!s.flick && Math.abs(sx) > 0.7) { s.flick = true; s.flickDir = Math.sign(sx); } else if (Math.abs(sx) < 0.35) s.flick = false;
      if (typeof h.stickFlick === 'number') s.flickDir = h.stickFlick;
    }
  }
  function trackHands(dt) {
    for (const side of SIDES) {
      const h = hand[side], L = loco[side];
      let got = false; try { if (hands && hands.tip) { hands.tip(side, h.tip); got = true; } } catch { got = false; }
      if (!got && L && L.last) h.tip.copy(L.last);
      const jumped = h.has && h.tip.distanceToSquared(h.prev) > (FIGHT.teleport * scale()) ** 2; // teleported / respawned: no swing
      if (h.has && dt > 0 && !jumped) { h.vel.subVectors(h.tip, h.prev).multiplyScalar(1 / dt); h.speed = Math.min(15 * scale(), h.vel.length()); } else { h.speed = 0; h.vel.set(0, 0, 0); }
      h.from.copy(jumped || !h.has ? h.tip : h.prev); h.prev.copy(h.tip); h.has = true;
    }
  }
  function handForward(side, out) {
    const a = anchorOf(side);
    if (a !== fallbackAnchor) { a.updateWorldMatrix(true, false); return a.getWorldDirection(out); }
    const L = loco[side]; return out.set(0, 0, -1).applyQuaternion(L && L.rotation ? L.rotation : loco.rotation);
  }
  // input.aim (VR: right controller ray, laptop: the view) is in rig space, in real metres: the rig is S times bigger.
  function aimRay(o, d) {
    const a = input.aim; if (!a || !a.ok || !a.pos || !a.quat) return false;
    o.copy(a.pos).multiplyScalar(scale()).applyQuaternion(loco.rotation).add(loco.position); _q.copy(loco.rotation).multiply(a.quat); d.set(0, 0, -1).applyQuaternion(_q); return true;
  }
  function headRay(o, d) { if (!loco.head || !loco.headRotation) return false; o.copy(loco.head); d.set(0, 0, -1).applyQuaternion(loco.headRotation); return true; }

  // ---- breaking
  function strike(side, x, y, z, strength, itemId, point, normal) {
    if (health.dead || time - mobHitAt[side] < FIGHT.cooldown) return null; // that swing hit a monster: the block behind it is safe
    if (time - last[side] < STRIKE.cooldown) return null; last[side] = time;
    const res = breaker.hit(x, y, z, strength, itemId); if (res.state === 'none') return res;
    const b = BLOCKS[res.id], fam = b.sound || 'stone', centre = _e.set(x + 0.5, y + 0.5, z + 0.5);
    blockColour(res.id, atlas, _col);
    if (res.state === 'damaged') {
      sound.play('dig_' + fam, { pos: centre, gain: 0.45 + 0.5 * strength }); fx.burst(point || centre, normal, _col, 3 + (strength * 3 | 0), 1.4);
      if (input.pulse) input.pulse(side, 0.25 + 0.45 * strength, 28);
    } else broke(res, side, centre);
    return res;
  }
  function broke(res, side, centre) {
    const b = BLOCKS[res.id]; blockColour(res.id, atlas, _col);
    sound.play('break_' + (b.sound || 'stone'), { pos: centre, gain: 0.9 }); fx.burst(centre, null, _col, b.cross ? 5 : 14, 2.2);
    if (input.pulse && side) input.pulse(side, 0.85, 55);
    if (res.drop != null) spawnDrop(res.drop, 1, centre);
    if (res.contents) for (const s of res.contents) if (s && s.count > 0) spawnDrop(s.id, s.count, centre);
    if (res.extra && res.extra.drop != null) spawnDrop(res.extra.drop, 1, _a.set(res.extra.x + 0.5, res.extra.y + 0.3, res.extra.z + 0.5));
  }
  // Plants go with any touch of a hand (running through grass, a swipe at a bloom).
  function touchPlants() {
    for (const side of SIDES) {
      const h = hand[side]; if (h.speed < 0.4 * scale() && !btn[side].trig) continue;
      for (let k = 0; k < 2; k++) {
        const p = k ? loco[side] && loco[side].last : h.tip; if (!p) continue; const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z), id = world.getBlock(x, y, z);
        if (!CROSS[id]) continue; const res = breaker.breakAt(x, y, z, 9); if (res.state === 'broken') broke(res, null, _e.set(x + 0.5, y + 0.3, z + 0.5));
      }
    }
  }
  // The held tool's head sweeping through a block at speed counts as a strike (trigger held, right hand).
  function toolSweep(dt) {
    const id = inventory.selectedId(); if (id !== toolHead.id) { toolHead.has = false; toolHead.id = id; }
    if (!isTool(id) || input.screen) { toolHead.has = false; return; }
    const a = anchorOf('right'); if (a === fallbackAnchor) { toolHead.has = false; return; }
    a.updateWorldMatrix(true, false); toolHeadOffset(id, toolHead.now).multiplyScalar(heldK || 1); a.localToWorld(toolHead.now);
    const inSolid = SOLID[world.getBlock(Math.floor(toolHead.now.x), Math.floor(toolHead.now.y), Math.floor(toolHead.now.z))] === 1;
    if (!inSolid || time - toolArm.t > 0.35) toolArm.ok = true;
    let mobbed = false;
    if (toolHead.has && dt > 0 && mobsNow()) { // the tool's head through a monster hits it (trigger or not) and digs nothing
      const S = scale(), speed = toolHead.now.distanceTo(toolHead.prev) / dt;
      if (speed > FIGHT.minSpeed * S && speed < 60 * S) {
        const mob = mobAlong(toolHead.prev, toolHead.now, FIGHT.radius * S);
        if (mob) { mobbed = true; hitMob('right', mob, toolDamage(id) || fistDamage(0, speed, S), mobDir(_f.subVectors(toolHead.now, toolHead.prev), _g), toolHead.now); }
      }
    }
    if (toolHead.has && !mobbed && btn.right.trig && toolArm.ok && dt > 0) {
      _a.subVectors(toolHead.now, toolHead.prev); const len = _a.length(), speed = len / dt, S = scale();
      if (speed > STRIKE.toolSpeed * S && len > 1e-4) {
        _a.multiplyScalar(1 / len); const hit = world.raycast(toolHead.prev, _a, len + 0.02 * S);
        if (hit && SOLID[hit.id] && hit.id !== UNLOADED) { const r = strike('right', hit.x, hit.y, hit.z, swingStrength(speed * 0.8, S), id, hit.point, _b.set(hit.nx || 0, hit.ny || 0, hit.nz || 0)); if (r && r.state !== 'none') { toolArm.ok = false; toolArm.t = time; } }
      }
    }
    toolHead.prev.copy(toolHead.now); toolHead.has = true;
  }

  // ---- fighting (update 5)
  const mobsNow = () => { const m = typeof mobsRef === 'function' && typeof mobsRef.hitTest !== 'function' ? mobsRef() : mobsRef; return m && typeof m.hitTest === 'function' ? m : null; };
  // The monster a segment a -> b (radius r) passes through, or null (a dead one doesn't count).
  function mobAlong(a, b, r) {
    const m = mobsNow(); if (!m || !a || !b) return null;
    let hit = null; try { hit = m.hitTest(a, b, r); } catch (e) { hit = null; }
    if (!hit || (typeof hit.hp === 'number' && hit.hp <= 0) || hit.dead === true) return null;
    return hit;
  }
  // The push direction for a hit: along the swing, mostly level.
  function mobDir(v, out) {
    out.copy(v); out.y = Math.max(-0.2 * Math.hypot(out.x, out.z), Math.min(0.5 * Math.hypot(out.x, out.z) + 0.2 * Math.abs(out.y), out.y));
    if (out.lengthSq() < 1e-8) { out.set(0, 0, -1).applyQuaternion(loco.headRotation || _q.identity()); out.y = 0; }
    return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 0, -1);
  }
  // One hit per hand per FIGHT.cooldown. Returns true if it landed.
  function hitMob(side, mob, amount, dir, at) {
    if (health.dead || !mob || !(amount > 0) || time - mobHitAt[side] < FIGHT.cooldown) return false;
    const m = mobsNow(); if (!m) return false;
    mobHitAt[side] = time; last[side] = time; // the block behind is left alone too
    try { m.damage(mob.id, amount, dir.clone ? dir.clone() : dir); } catch (e) { console.warn('mobs.damage', e); }
    const p = (mob.pos && Number.isFinite(mob.pos.x)) ? mob.pos : (mob.position && Number.isFinite(mob.position.x)) ? mob.position : at;
    sound.play('punch_mob', { pos: p, gain: Math.min(1, 0.45 + amount * 0.07) });
    if (input.pulse) input.pulse(side, Math.min(1, 0.55 + amount * 0.05), 45);
    if (fx.burst && at) fx.burst(at, null, _col.set(0xefe3c6), 4, 1.2);
    lastMobHit = { side, id: mob.id, amount, t: time };
    return true;
  }
  // Fast knuckles (either hand, trigger or not) through a monster between last frame and this one.
  function fight() {
    if (!mobsNow()) return;
    const S = scale(), r = FIGHT.radius * S;
    for (const side of SIDES) {
      const h = hand[side]; if (!h.has || !(h.speed >= FIGHT.minSpeed * S) || time - mobHitAt[side] < FIGHT.cooldown) continue;
      const mob = mobAlong(h.from, h.tip, r); if (!mob) continue;
      hitMob(side, mob, fistDamage(side === 'right' ? inventory.selectedId() : 0, h.speed, S), mobDir(h.vel, _d), h.tip);
    }
  }

  // ---- health (update 5)
  function hurt(amount, fromPos = null) {
    if (disposed || health.dead) return 0;
    const r = health.hurt(amount); if (!(r.dealt > 0)) return 0;
    const S = scale();
    hurtFx.flash(Math.min(1, 0.45 + r.dealt / 8));
    if (input.pulse) { input.pulse('left', r.died ? 1 : 0.75, r.died ? 160 : 90); input.pulse('right', r.died ? 1 : 0.75, r.died ? 160 : 90); }
    sound.play(r.died ? 'player_die' : 'player_hurt', { gain: 0.75 });
    const from = fromPos && Number.isFinite(fromPos.x + fromPos.y + fromPos.z) ? fromPos : null;
    if (from && loco.velocity && loco.head) { // pushed away from whatever hit you, a little up
      knockVector(loco.head, from, S, _k); const v = loco.velocity;
      v.x += _k.x; v.z += _k.z; v.y = Math.max(v.y, _k.y);
      const hs = Math.hypot(v.x, v.z), cap = HEALTH.knockCap * S; if (hs > cap) { v.x *= cap / hs; v.z *= cap / hs; }
    }
    if (r.died) die();
    return r.dealt;
  }
  // DEFEATED: boards close, the whole pack (and whatever was in a crafting grid or held on the cursor) drops where you fell.
  function die() {
    deathPos = loco.head ? loco.head.clone() : new THREE.Vector3();
    const stacks = [];
    const keep = (x) => { if (Array.isArray(x)) { for (const q of x) keep(q); } else if (x && x.count > 0 && x.id) stacks.push({ id: x.id, count: x.count }); };
    if (panels.isOpen) keep(panels.close());
    if (worlds.isOpen) worlds.hide();
    keep(inventory.cursor); inventory.cursor = null;
    for (const st of inventory.slots) keep(st);
    inventory.clear();
    dropPack(stacks, deathPos);
    fx.hideGhost(); fx.hideOutline(); placeBuf = 0; tapStart = -1; lastSec = -1;
    hud.showNotice('DEFEATED', 'Back in ' + Math.ceil(HEALTH.respawnAfter));
    save();
    return stacks;
  }
  function dropPack(stacks, at) {
    const S = scale(), p = _f.copy(at); p.y -= 0.35 * S;
    stacks.forEach((st, i) => { const a = i * 2.39996, k = 0.6 + (i % 3) * 0.35; spawnDrop(st.id, st.count, p, _g.set(Math.cos(a) * k * 1.6, 2.2 + (i % 4) * 0.25, Math.sin(a) * k * 1.6), 1.2); });
  }
  function respawn() {
    health.revive(); lastSec = -1; hud.hideNotice(); hud.showName('Back on your feet');
    let head = bedSpawn(); if (!head) { try { head = world.spawnPoint ? world.spawnPoint() : null; } catch (e) { head = null; } }
    if (!head || !Number.isFinite(head.x + head.y + head.z)) head = deathPos || (loco.head ? loco.head.clone() : new THREE.Vector3());
    head = head.clone();
    for (const sd of SIDES) hand[sd].has = false; toolHead.has = false;
    let done = false;
    if (respawnCb) { try { respawnCb(head.clone()); done = true; } catch (e) { console.warn('onRespawn', e); } }
    if (!done && typeof loco.teleport === 'function') { try { loco.teleport(head.clone(), yawOf(loco.headRotation, _c)); } catch (e) { console.warn('teleport', e); } }
    if (loco.velocity) loco.velocity.set(0, 0, 0);
    save({ head }); deathPos = null;
    return head;
  }
  function healthFrame(dt) {
    const ev = health.update(dt);
    if (health.dead) {
      const left = Math.max(0, Math.ceil(HEALTH.respawnAfter - health.deadT - 1e-6));
      if (left !== lastSec) { lastSec = left; hud.showNotice('DEFEATED', left > 0 ? 'Back in ' + left : 'Here you go'); }
      if (ev === 'respawn') respawn();
    }
    hurtFx.setHold(health.dead ? 0.75 : 0); hurtFx.update(dt);
  }

  // ---- placing (grip). A station turns its front to the player.
  function placeAt(x, y, z) {
    const sel = inventory.selectedId(), id = placedId(sel, x, z, loco.head); if (!canPlace(world, x, y, z, id, loco.head, bodyFor(scale()))) return false;
    const prev = world.getBlock(x, y, z);
    if (!world.setBlock(x, y, z, id)) return false;
    breaker.forget(x, y, z);
    if (CROSS[prev] && BLOCKS[prev].drop != null) spawnDrop(BLOCKS[prev].drop, 1, _a.set(x + 0.5, y + 1.1, z + 0.5));
    inventory.remove(inventory.selected, 1);
    sound.play('place_' + (BLOCKS[id].sound || 'stone'), { pos: _e.set(x + 0.5, y + 0.5, z + 0.5), gain: 0.8 }); if (input.pulse) input.pulse('right', 0.55, 35);
    return true;
  }
  const okAt = (id) => canPlace(world, ghost.x, ghost.y, ghost.z, placedId(id, ghost.x, ghost.z, loco.head), loco.head, bodyFor(scale()));
  // Where the held block would go: the cell in front of the knuckles; the cell the fist is in (knuckles on a face); or
  // else the face that a short ray from the right hand hits (pointing at a spot a little out of reach).
  function findGhost(id) {
    const S = scale(), tip = hand.right.tip;
    handForward('right', _d); placeCell(tip, _d, ghost, S); ghost.how = 'hand'; ghost.ok = okAt(id);
    if (!ghost.ok && !replaceable(world.getBlock(ghost.x, ghost.y, ghost.z))) { placeCell(tip, _c.set(0, 0, 0), ghost, S); ghost.ok = okAt(id); }
    if (!ghost.ok) {
      let dir = _d; if (!input.screen && aimRay(_c, _b)) dir = _b;
      if (rayPlaceCell(world, tip, dir, REACH.placeRay * S, ghost)) { ghost.how = 'ray'; ghost.ok = okAt(id); }
    }
    return ghost.ok;
  }
  function vrPlacing(dt) {
    const id = inventory.selectedId();
    if (!isBlockItem(id)) { ghost.ok = false; fx.hideGhost(); placeBuf = 0; return; }
    findGhost(id);
    if (ghost.ok) fx.showGhost(ghost.x, ghost.y, ghost.z); else fx.hideGhost();
    if (btn.right.gripDown) placeBuf = REACH.placeBuffer; // a press just before the hand gets there still counts
    if (placeBuf > 0) { if (ghost.ok && placeAt(ghost.x, ghost.y, ghost.z)) placeBuf = 0; else placeBuf -= dt; }
  }
  // Laptop: the view ray picks the block; left mouse hits it (full-strength hits while held), right mouse places
  // (or opens a station it points at).
  function laptop(dt) {
    fx.hideGhost(); if (!aimRay(_a, _b)) { fx.hideOutline(); return; }
    const hit = world.raycast(_a, _b, STRIKE.reach * scale()); let shielded = false;
    if (mobsNow()) { // a monster on the view ray: a click within reach hits it; further off it still shields the block behind it
      const S = scale(), far = hit ? hit.distance : STRIKE.reach * S, near = Math.min(far + 0.05 * S, FIGHT.reach * S);
      let mob = mobAlong(_a, _f.copy(_a).addScaledVector(_b, near), 0.02 * S), close = !!mob;
      if (!mob && far > near) mob = mobAlong(_a, _f.copy(_a).addScaledVector(_b, far), 0.02 * S);
      if (mob) {
        shielded = true; laptopHitT = 0;
        if (close && btn.right.trig) hitMob('right', mob, fistDamage(inventory.selectedId(), FIGHT.fullSpeed * S, S), mobDir(_g.copy(_b), _d), _f.copy(_a).addScaledVector(_b, Math.min(near, 1.5 * S)));
      }
    }
    if (!hit) { fx.hideOutline(); laptopHitT = 0; return; }
    if (shielded) fx.hideOutline(); else fx.showOutline(hit.x, hit.y, hit.z);
    const id = inventory.selectedId();
    let px = hit.x + (hit.nx | 0), py = hit.y + (hit.ny | 0), pz = hit.z + (hit.nz | 0); if (CROSS[hit.id]) { px = hit.x; py = hit.y; pz = hit.z; }
    const ok = isBlockItem(id) && canPlace(world, px, py, pz, placedId(id, px, pz, loco.head), loco.head, bodyFor(scale())); if (ok) fx.showGhost(px, py, pz);
    if (btn.right.trig && !shielded) { laptopHitT -= dt; if (btn.right.trigDown || laptopHitT <= 0) { laptopHitT = STRIKE.laptopRate; last.right = -9; strike('right', hit.x, hit.y, hit.z, 1, id, hit.point, _c.set(hit.nx || 0, hit.ny || 0, hit.nz || 0)); } } else laptopHitT = 0;
    if (btn.right.gripDown && isBed(hit.id) && !shiftHeld) setBed(hit, 'right'); else if (btn.right.gripDown) { if (stationKind(hit.id) && !shiftHeld) openStation({ x: hit.x, y: hit.y, z: hit.z, id: hit.id }); else if (ok) placeAt(px, py, pz); }
  }

  // ---- panels: the inventory button opens the station a hand is on, else the one looked at, else the pack
  function touchingStation(side) {
    const S = scale();
    try {
      if (hands && typeof hands.touching === 'function') {
        const t = hands.touching(side);
        if (t && Number.isFinite(t.x)) { const id = world.getBlock(t.x, t.y, t.z); if (stationKind(id)) return { x: t.x, y: t.y, z: t.z, id }; }
      }
    } catch { /* fall back to the tip test */ }
    const r = REACH.touch * S;
    if (stationNear(world, hand[side].tip, r, found)) return { ...found };
    const L = loco[side]; if (L && L.last && stationNear(world, L.last, r + 0.05 * S, found)) return { ...found };
    return null;
  }
  function findStation(side) {
    if (!input.screen) for (const s of side === 'left' ? ['left', 'right'] : ['right', 'left']) { const t = touchingStation(s); if (t) return t; }
    if (input.screen ? aimRay(_a, _b) : headRay(_a, _b)) { const t = stationLookedAt(world, _a, _b, REACH.station * scale()); if (t) return t; }
    return null;
  }
  function openStation(t) {
    const kind = stationKind(t.id); if (!kind) return false;
    let state = null;
    if (kind !== 'bench') {
      if (!stations || typeof stations.at !== 'function') { hud.showName(BLOCKS[t.id].name + ' is still loading'); return false; }
      state = stations.at(t.x, t.y, t.z); if (!state) return false;
    }
    if (panels.isOpen) dropStacks(panels.close());
    if (worlds.isOpen) worlds.hide();
    panels.open(kind, { station: state, at: { x: t.x, y: t.y, z: t.z } });
    fx.hideGhost(); placeBuf = 0; return true;
  }
  function inventoryButton(side = 'right') {
    if (worlds.isOpen) { worlds.hide(); return null; }
    if (panels.isOpen) { dropStacks(panels.close()); return null; }
    const t = findStation(side);
    if (t && openStation(t)) return panels.kind;
    panels.open('player'); fx.hideGhost(); placeBuf = 0; return 'player';
  }
  function panelFrame() {
    const m = panels.model;
    if (m && m.at) { // the station went (broken, replaced): close; a furnace that lit keeps its panel
      const id = world.getBlock(m.at.x, m.at.y, m.at.z);
      if (id !== UNLOADED && stationKind(id) !== m.kind) { dropStacks(panels.close()); return; }
      if (stations && m.kind !== 'bench' && typeof stations.at === 'function') { const st = stations.at(m.at.x, m.at.y, m.at.z); if (st && st !== m.station) { m.station = st; panels.markDirty(); } }
    }
    panels.shift = shiftHeld;
    const screen = !!input.screen, pokes = screen ? [] : [{ side: 'right', tip: hand.right.tip, alt: btn.right.grip }, { side: 'left', tip: hand.left.tip, alt: btn.left.grip }];
    const have = aimRay(_a, _b);
    panels.point({ pokes, ray: have ? { o: _a, d: _b, click: btn.right.trigDown, alt: btn.right.gripDown, shift: shiftHeld } : null });
    fx.hideGhost(); fx.hideOutline();
  }

  // ---- the WORLDS board (left MENU button, laptop M; also the WORLDS button on the pack)
  function worldsButton() {
    if (worlds.isOpen) { worlds.hide(); return false; }
    if (panels.isOpen) dropStacks(panels.close());
    worlds.show(); fx.hideGhost(); fx.hideOutline(); placeBuf = 0; return true;
  }
  panels.onWorlds = () => { worldsButton(); };
  function worldsFrame() {
    const screen = !!input.screen, pokes = screen ? [] : [{ side: 'right', tip: hand.right.tip }, { side: 'left', tip: hand.left.tip }];
    const have = aimRay(_a, _b);
    const r = worlds.point({ pokes, ray: have ? { o: _a, d: _b, click: btn.right.trigDown } : null });
    if (r && r.colour) setColour(r.colour);
    if (r && r.travel) { if (goTravel(r.travel)) worlds.hide(); } // a failed travel keeps the board up with its reason
    else if (r && r.close) worlds.hide();
    fx.hideGhost(); fx.hideOutline();
  }
  // The world switch happens after this frame's update (main disposes this gameplay while it builds the next world).
  function goTravel(to) {
    if (typeof travel !== 'function') { worlds.model.busy = false; worlds.model.message = "Worlds can't be switched here"; worlds.markDirty(); return false; }
    pendingTravel = to; hud.showName(to.code ? 'Joining CODE ' + to.code : 'Back to your world'); return true;
  }
  function runTravel() {
    const to = pendingTravel; pendingTravel = null;
    const fail = (e) => { console.warn('travel', e); if (disposed) return; worlds.model.busy = false; worlds.model.message = "Couldn't switch worlds: " + String(e && e.message || e).slice(0, 60); worlds.markDirty(); hud.showName("Couldn't switch worlds"); };
    try { const p = travel(to); if (p && typeof p.then === 'function') p.then((ok) => { if (ok === false) fail('try again'); }, fail); } catch (e) { fail(e); }
  }
  // 'CODE K7QP · 3 players' on the wrist / laptop bar, refreshed a few times a second
  function statusLine(dt) { statusT -= dt; if (statusT > 0) return; statusT = 0.5; hud.setStatus(code ? worldLine(code, net) : ''); }

  // ---- water: one soft sound per hand at a time (entry splash, then strokes while it sweeps through)
  function waterSound(side, kind, speed, pos) {
    const h = hand[side], W = WATER_SOUND, S = scale();
    if (time - h.waterT < (kind === 'splash' ? W.splashGap : W.strokeGap) || time - waterAny < W.anyGap) return false;
    let gain = kind === 'splash' ? Math.min(W.splashMax, 0.06 + speed / (S * 14)) : Math.min(W.strokeMax, speed / (S * 16));
    if (loco.headInWater) gain *= W.under;
    if (gain < 0.02) return false;
    sound.play(kind, { pos, gain }); h.waterT = time; waterAny = time; return true;
  }
  function water(dt) {
    const S = scale();
    for (const side of SIDES) {
      const h = hand[side], p = h.tip, wet = LIQUID[world.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))] === 1;
      if (wet && !h.wet) { h.wetT = 0; if (h.speed > WATER_SOUND.entrySpeed * S) waterSound(side, 'splash', h.speed, p); }
      if (wet) h.wetT += dt;
      if (wet && h.wet && h.wetT > WATER_SOUND.wetFor && h.speed > WATER_SOUND.strokeSpeed * S) waterSound(side, 'stroke', h.speed, p);
      h.wet = wet;
    }
  }

  function hotbar() {
    let d = 0;
    if (!panels.isOpen && !worlds.isOpen) { d += btn.left.flickDir || 0; if (btn.right.aDown) d += 1; }
    const set = typeof input.hotbarSet === 'number' ? input.hotbarSet : ownSet; ownSet = -1;
    const wheel = typeof input.hotbarDelta === 'number' ? input.hotbarDelta : ownDelta; ownDelta = 0;
    d += wheel;
    let changed = false;
    if (set >= 0 && set < HOTBAR) changed = inventory.setSelected(set) || changed;
    if (d) changed = inventory.cycle(d > 0 ? 1 : -1) || changed;
    if (changed) selectionChanged();
  }
  // A quick tap of the right index trigger (pressed and let go within TAP.time with no dig strike in between) throws one
  // of the held item a few steps ahead of you. Holding the trigger while swinging still digs, as before. Laptop: G.
  const TAP = { time: 0.28, ahead: 0.55, speed: 4.2, up: 2.2, delay: 2.0 };
  let tapStart = -1, gWas = false, tapLeftStart = -1;
  // Your bed: a tap of either index trigger on a bed (hand on it, or looking at it within 3 m x S) makes it your spawn point
  // instead of dropping anything. Saved with the player for this world. Respawn goes there while the bed is still standing.
  let bedAt = null;
  const isBed = (id) => { const b = BLOCKS[id]; return !!(b && b.bed); };
  function bedTarget(side) {
    try { const t = hands && hands.touching ? hands.touching(side) : null; if (t && isBed(t.id)) return { x: t.x, y: t.y, z: t.z }; } catch { /* optional */ }
    const tip = hand[side].tip, S = scale();
    for (const dy of [0, -0.12 * S]) { const x = Math.floor(tip.x), y = Math.floor(tip.y + dy), z = Math.floor(tip.z); if (isBed(world.getBlock(x, y, z))) return { x, y, z }; }
    if (headRay(_d, _e)) { const h = world.raycast(_d, _e, 3 * S); if (h && isBed(h.id)) return { x: h.x, y: h.y, z: h.z }; }
    return null;
  }
  function setBed(b, side) {
    bedAt = { x: b.x, y: b.y, z: b.z }; hud.showName('Spawn point set at your bed'); sound.play('click', { gain: 0.6 }); sound.play('place_wood', { pos: _a.set(b.x + 0.5, b.y + 0.9, b.z + 0.5), gain: 0.5 });
    if (input.pulse) { input.pulse(side || 'right', 0.5, 40); } save();
  }
  function bedSpawn() {
    if (!bedAt) return null;
    if (!isBed(world.getBlock(bedAt.x, bedAt.y, bedAt.z))) { if (world.isLoaded && !world.isLoaded(bedAt.x, bedAt.z)) return new THREE.Vector3(bedAt.x + 0.5, bedAt.y + 1 + 1.2 * scale(), bedAt.z + 0.5); bedAt = null; hud.showName('Your bed is gone'); return null; }
    return new THREE.Vector3(bedAt.x + 0.5, bedAt.y + 1 + 1.2 * scale(), bedAt.z + 0.5);
  }
  function tapToDrop() {
    const r = btn.right;
    if (r.trigDown) tapStart = time;
    let go = false;
    if (!r.trig && tapStart >= 0) { go = time - tapStart <= TAP.time && last.right < tapStart && !input.screen; tapStart = -1; }
    const l = btn.left; if (l.trigDown) tapLeftStart = time;
    if (!l.trig && tapLeftStart >= 0) { const tap = time - tapLeftStart <= TAP.time && last.left < tapLeftStart && !input.screen; tapLeftStart = -1; if (tap && !panels.isOpen && !worlds.isOpen) { const b = bedTarget('left'); if (b) setBed(b, 'left'); } }
    if (go && !panels.isOpen && !worlds.isOpen) { const b = bedTarget('right'); if (b) { setBed(b, 'right'); return; } }
    const g = !!(input.screen && input.keys && input.keys.has && input.keys.has('KeyG')); if (g && !gWas) go = true; gWas = g;
    if (!go || panels.isOpen || worlds.isOpen) return;
    const slot = inventory.selected, st = inventory.slots[slot]; if (!st || !(st.count > 0)) return;
    const id = st.id; inventory.remove(slot, 1);
    const S = scale(), f = _b.set(0, 0, -1).applyQuaternion(loco.headRotation); f.y = Math.max(-0.2, f.y); f.normalize();
    _a.copy(loco.head).addScaledVector(f, TAP.ahead * S); _a.y -= 0.25 * S;
    const v = _c.copy(f).multiplyScalar(TAP.speed * Math.sqrt(S)); v.y += TAP.up;
    spawnDrop(id, 1, _a, v, TAP.delay); sound.play('pop', { pos: _a, gain: 0.35, rate: 0.7 });
  }
  function dropStack(s) { if (!s) return; _a.set(0, 0, -0.4 * scale()).applyQuaternion(loco.headRotation).add(loco.head); spawnDrop(s.id, s.count, _a, _b.set(0, 1, 0), 1.5); }
  function dropStacks(list) { if (Array.isArray(list)) for (const s of list) dropStack(s); else dropStack(list); }

  function update(dt) {
    if (disposed || !(dt > 0)) return; time += dt; if (!loaded) load();
    readButtons(); trackHands(dt);
    healthFrame(dt);
    const dead = health.dead;
    if (!dead) { tapToDrop(); fight(); }
    const screen = !!input.screen, S = scale();
    if (typeof (input.right || {}).bDown === 'boolean') tabPressed = false; // the input maps Tab to B itself
    // MENU opens the worlds board. Some inputs also report Y as MENU: a Y press (left B) is the pack's button, not MENU.
    const menu = typeof input.menuPressed === 'boolean' ? input.menuPressed : menuKey; menuKey = false; // laptop M: ScreenInput's own, else ours
    if (dead) { /* DEFEATED: no boards, no digging or placing until you are back */ }
    else if (btn.right.bDown || tabPressed) inventoryButton('right'); else if (btn.left.bDown) inventoryButton('left');
    else if (menu) worldsButton();
    tabPressed = false;
    if (!dead) hotbar();
    if (dead) { fx.hideGhost(); fx.hideOutline(); }
    else if (worlds.isOpen) worldsFrame();
    else if (panels.isOpen) panelFrame();
    else {
      touchPlants();
      if (screen) laptop(dt); else { fx.hideOutline(); toolSweep(dt); vrPlacing(dt); }
    }
    water(dt);
    if (ownStations && stations && stations.update) { try { stations.update(dt); } catch (e) { console.warn('stations.update', e); } }
    breaker.update(dt);
    const L = breaker.latest; cracks.length = 0; for (let i = 0; i < L.length && cracks.length < 2; i++) { const e = L[i]; if (e.damage > 0) { cracks.push(crackBuf[cracks.length]); const c = cracks[cracks.length - 1]; c.x = e.x; c.y = e.y; c.z = e.z; c.stage = breaker.stage(e); } }
    fx.showCracks(cracks); fx.update(dt);
    // magnet: head and both hands pull drops in; a closed grip reaches further (grab)
    targets[0].r = REACH.magnet * S; targets[1].r = (btn.left.grip ? REACH.grab : REACH.magnet) * S; targets[2].r = (btn.right.grip && !isBlockItem(inventory.selectedId()) ? REACH.grab : REACH.magnet) * S;
    drops.scale = S; drops.fullNear = false; drops.update(dt, dead ? null : targets);
    fullT -= dt; if (drops.fullNear && fullT <= 0) { fullT = 6; hud.showName('Pack is full'); }
    syncHeld(dt);
    try { if (hands && hands.hold) hands.hold('right', heldId > 0 ? 0.85 : 0); } catch { /* optional */ }
    if (fallbackAnchor) { // no hands module: carry the held item at the collided right hand, +Z out of the fist
      const R = loco.right; if (R && R.last) fallbackAnchor.position.copy(R.last); if (R && R.rotation) fallbackAnchor.quaternion.copy(R.rotation).multiply(TURN);
    }
    statusLine(dt);
    hud.crosshairHidden = panels.isOpen || worlds.isOpen; hud.update(dt, screen);
    const left = panels.update(dt, screen); if (left) dropStacks(left);
    worlds.update(dt, screen);
    ambience.update(dt);
    saveT += dt; if (saveT > 10) { saveT = 0; save(); }
    if (pendingTravel) runTravel(); // last: main may dispose this gameplay right here
  }
  const cracks = [], crackBuf = [{ x: 0, y: 0, z: 0, stage: 0 }, { x: 0, y: 0, z: 0, stage: 0 }];

  function onTouch(side, speed, surface, point, normal) {
    if (disposed || !point) return;
    const fam = surface && surface.type ? surface.type : 'stone', S = scale();
    if (fam === 'water') { if (speed > WATER_SOUND.entrySpeed * S) waterSound(side, 'splash', speed, point); return; } // the hand went into water
    sound.play('slap_' + fam, { pos: point, gain: Math.max(0.12, Math.min(1, speed / (3.2 * S))) });
    if (health.dead || panels.isOpen || worlds.isOpen || input.screen || !btn[side]) return;
    // the fist went through a monster on its way here: hit the monster (when fast enough), never the block behind it
    if (mobsNow()) {
      const h = hand[side], from = h.has ? h.tip : point, near = mobAlong(from, point, FIGHT.radius * S * 2); // a wider guard: no digging
      if (near) { const mob = mobAlong(from, point, FIGHT.radius * S); if (mob && speed >= FIGHT.minSpeed * S) hitMob(side, mob, fistDamage(side === 'right' ? inventory.selectedId() : 0, speed, S), mobDir(_f.subVectors(point, from), _g), point); return; }
    }
    if (time - mobHitAt[side] < FIGHT.cooldown) return;
    if (!btn[side].trig || !(speed >= STRIKE.minSpeed * S)) return;
    if (!touchedBlock(world, point, normal, surface && typeof surface.id === 'number' ? surface.id : null, cell, S)) return;
    strike(side, cell.x, cell.y, cell.z, swingStrength(speed, S), side === 'right' ? inventory.selectedId() : 0, point, normal);
  }

  function invJSON() { const m = panels.model; return inventory.toJSON(m ? m.gridStacks() : null); }
  // head: where to save you (respawn passes the spawn point before main has moved you there).
  function save({ head = null } = {}) {
    if (!loaded || disposed) return false;
    const h = head || loco.head; if (!(h && Number.isFinite(h.x + h.y + h.z))) return false;
    return savePlayer(store, saveName(), { head: [h.x, h.y, h.z], yaw: yawOf(loco.headRotation, _c), inv: invJSON(), selected: inventory.selected, hp: health.hp, dead: health.dead, bed: bedAt ? [bedAt.x, bedAt.y, bedAt.z] : null });
  }
  // A save made while DEFEATED (or with no health left) comes back at full health at the world's spawn: { respawned: true }.
  function load() {
    loaded = true; const p = loadPlayer(store, saveName()); if (!p) return null;
    if (p.inv) inventory.fromJSON(p.inv); if (Number.isInteger(p.selected)) inventory.setSelected(p.selected);
    if (inventory.cursor) { const left = inventory.returnCursor(); if (left) inventory.cursor = left; }
    bedAt = Array.isArray(p.bed) && p.bed.length === 3 && p.bed.every(Number.isInteger) ? { x: p.bed[0], y: p.bed[1], z: p.bed[2] } : null;
    if (p.dead || (typeof p.hp === 'number' && !(p.hp > 0))) {
      health.revive(); hud.hideNotice();
      let sp = bedAt ? new THREE.Vector3(bedAt.x + 0.5, bedAt.y + 1 + 1.2 * scale(), bedAt.z + 0.5) : null; if (!sp) { try { sp = world.spawnPoint ? world.spawnPoint() : null; } catch { sp = null; } }
      if (sp && Number.isFinite(sp.x + sp.y + sp.z)) return { head: sp.clone(), yaw: 0, respawned: true };
      return null;
    }
    if (typeof p.hp === 'number') health.fromJSON(p); // older saves have no health: full
    if (Array.isArray(p.head) && p.head.length === 3 && p.head.every(Number.isFinite)) return { head: new THREE.Vector3(p.head[0], p.head[1], p.head[2]), yaw: num(p.yaw) };
    return null;
  }

  // Takes everything this gameplay put in the scene, on the camera and in the right hand back out, stops its sound loops
  // and listeners, and saves the player first (save: false to skip). Safe to call twice. Main then builds a new one.
  function dispose({ save: doSave = true } = {}) {
    if (disposed) return; 
    if (panels.isOpen) { const left = panels.close(); if (Array.isArray(left)) for (const st of left) if (st) inventory.add(st.id, st.count); }
    if (doSave) { try { save(); } catch (e) { console.warn('save', e); } }
    disposed = true; pendingTravel = null;
    if (typeof offColour === 'function') { try { offColour(); } catch { /* fine */ } }
    for (const [type, fn, opt] of winOn) { try { window.removeEventListener(type, fn, opt); } catch { /* gone */ } } winOn.length = 0;
    try { ambience.stop(); } catch { /* fine */ }
    netDrops.dispose();
    if (stations && stations.onChange && stations.onChange.delete) stations.onChange.delete(onStationChange);
    if (ownStations && stations && stations.dispose) { try { stations.dispose(); } catch { /* fine */ } }
    breaker.stations = null; breaker.beforeBreak = null;
    if (heldMesh) { if (heldMesh.parent) heldMesh.parent.remove(heldMesh); heldMesh = null; } heldId = -1;
    try { if (hands && hands.hold) hands.hold('right', 0); } catch { /* optional */ }
    if (fallbackAnchor) { if (fallbackAnchor.parent) fallbackAnchor.parent.remove(fallbackAnchor); fallbackAnchor = null; }
    drops.dispose(); fx.dispose(); hud.dispose(); panels.dispose(); worlds.dispose(); hurtFx.dispose(); health.onChange.clear();
    inventory.onChange.clear();
  }

  return {
    onTouch, update, save, load, inventory, drops, hud, panels, breaker, fx, ambience, ready, dispose, worlds, netDrops, code,
    worldsButton, get worldsOpen() { return worlds.isOpen; }, get disposed() { return disposed; },
    setColour, get colour() { return colour; }, // laptop / console: gp.setColour('#3366ff') saves it and calls onColour
    get stations() { return stations; }, get recipes() { return recipes; },
    give(id, n = 1) { return inventory.add(id, n); }, // for tests and the debug console (window.__dig.gameplay.give)
    strike, placeAt, inventoryButton, openStation, findStation,
    // update 5: health and fighting
    hurt, get health() { return health; }, get dead() { return health.dead; }, hurtFx, respawn, fight, hitMob,
    get bed() { return bedAt; }, setBed, bedSpawn, get onRespawn() { return respawnCb; }, set onRespawn(fn) { respawnCb = typeof fn === 'function' ? fn : null; },
    get mobs() { return mobsNow(); }, set mobs(m) { mobsRef = m || null; },
    dropItem(id, count = 1, pos = null) { if (!pos) return null; return spawnDrop(id, count, pos, null, 0.5); }, // mobs.js onDrop
    get lastMobHit() { return lastMobHit; },
    canPlace: (x, y, z, id) => canPlace(world, x, y, z, placedId(id ?? inventory.selectedId(), x, z, loco.head), loco.head, bodyFor(scale())),
    closePanel() { if (panels.isOpen) dropStacks(panels.close()); if (worlds.isOpen) worlds.hide(); },
    get panelOpen() { return panels.isOpen; },
    get ghost() { return ghost; },
  };
}
