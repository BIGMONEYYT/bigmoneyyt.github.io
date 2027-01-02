// BLOCKBOUND gameplay: the mining fist (trigger held + a hard swing breaks blocks), held tools, dropping and picking up,
// placing the held block where your right hand is, the hotbar and backpack, hand-slap and water sounds, ambience,
// and saving the player (position, facing, inventory). main.js wires loco.onTouch -> gp.onTouch and calls gp.update.
import * as THREE from 'three';
import { BLOCKS, SOLID, CROSS, LIQUID, AIR, UNLOADED, B, replaceable } from './blocks.js';
import { Inventory, HOTBAR } from './inventory.js';
import { itemInfo, isBlockItem, isTool, toolPower, makeItemMesh, toolHeadOffset, blockColour } from './items.js';
import { createDrops } from './drops.js';
import { createHud } from './hud.js';
import { createFx, CRACK_STAGES } from './fx.js';
import { createAmbience } from './ambience.js';

export const STRIKE = { minSpeed: 1.2, fullSpeed: 3.0, cooldown: 0.16, decayAfter: 2.5, decayTime: 1.5, reach: 4.5, laptopRate: 0.25, toolSpeed: 2.0 };
export const BODY = { headR: 0.15, bodyR: 0.15, bodyDown: 0.7 }; // head sphere + a short body below it (hands are the legs)
export const SAVE_KEY = 'blockbound.player.v1';

// How hard a swing at this speed (m/s) hits: 0 below the threshold, 0.35 just over it, 1 at full speed.
export function swingStrength(speed) {
  if (!(speed >= STRIKE.minSpeed)) return 0;
  return Math.min(1, 0.35 + 0.65 * (speed - STRIKE.minSpeed) / (STRIKE.fullSpeed - STRIKE.minSpeed));
}
const cellKey = (x, y, z) => ((x + 32768) * 65536 + (z + 32768)) * 128 + y;

// Block damage bookkeeping. hit() adds damage = strength x tool multiplier; the block breaks at its hardness.
// Damage left alone for decayAfter seconds drains away. Pure apart from world.getBlock/setBlock (tested in node).
export class Breaker {
  constructor(world) { this.world = world; this.map = new Map(); this.latest = []; }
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
    w.setBlock(x, y, z, wet ? B.WATER : AIR);
    const res = { state: 'broken', id, x, y, z, drop: tier >= (b.needs || 0) && b.drop != null ? b.drop : null, extra: null };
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
export function touchedBlock(world, point, normal, wantId, out) {
  const nx = normal ? normal.x : 0, ny = normal ? normal.y : 1, nz = normal ? normal.z : 0;
  for (const d of [0.02, 0.06, 0.1, 0.16, 0.24, 0.34]) {
    const x = Math.floor(point.x - nx * d), y = Math.floor(point.y - ny * d), z = Math.floor(point.z - nz * d), id = world.getBlock(x, y, z);
    if (id === UNLOADED) return null;
    if (wantId !== undefined && wantId !== null ? id === wantId : SOLID[id]) { out.x = x; out.y = y; out.z = z; out.id = id; return out; }
  }
  return wantId !== undefined && wantId !== null ? touchedBlock(world, point, normal, null, out) : null;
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
  for (let d = 0.1; d <= o.bodyDown + 1e-6; d += 0.1) if (cellDist2(head.x, head.y - d, head.z, x, y, z) < o.bodyR * o.bodyR) return true;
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
export function placeCell(tip, fwd, out) { out.x = Math.floor(tip.x + fwd.x * 0.1); out.y = Math.floor(tip.y + fwd.y * 0.1); out.z = Math.floor(tip.z + fwd.z * 0.1); return out; }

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

export function createGameplay({ scene, camera, world, loco, hands = null, input, audio = null, settings = null, storage = undefined }) {
  const sound = audio || { play() {}, loop() { return { setGain() {}, setPos() {}, stop() {} }; } };
  const store = storage !== undefined ? storage : (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
  const atlas = world.atlas || null;
  const inventory = new Inventory(36);
  const drops = createDrops({ scene, world, inventory, audio: sound, atlas });
  const fx = createFx({ scene, world });
  const hud = createHud({ camera, scene, inventory, loco, atlas, audio: sound });
  const breaker = new Breaker(world);
  const ambience = createAmbience({ audio: sound, world, loco });
  const saveName = () => world.saveName || ((settings && settings.get ? settings.get('world') : 'world1') + ':' + (settings && settings.get ? settings.get('seed') : 0));

  let time = 0, saveT = 0, fullT = 0, loaded = false, laptopHitT = 0, tabPressed = false, ownSet = -1, ownDelta = 0;
  const last = { left: -9, right: -9 }, toolArm = { ok: true, t: 0 };
  const V = () => new THREE.Vector3();
  const hand = { left: { tip: V(), prev: V(), vel: V(), speed: 0, has: false, wet: false, strokeT: 0 }, right: { tip: V(), prev: V(), vel: V(), speed: 0, has: false, wet: false, strokeT: 0 } };
  const btn = { left: { trig: false, grip: false, a: false, b: false, trigDown: false, gripDown: false, aDown: false, bDown: false, flick: false }, right: { trig: false, grip: false, a: false, b: false, trigDown: false, gripDown: false, aDown: false, bDown: false, flick: false } };
  const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _q = new THREE.Quaternion(), _col = new THREE.Color(), cell = { x: 0, y: 0, z: 0, id: 0 }, ghost = { x: 0, y: 0, z: 0, ok: false };
  const toolHead = { now: V(), prev: V(), has: false, id: 0 };
  const targets = [{ p: loco.head, r: 1.0 }, { p: hand.left.tip, r: 1.0 }, { p: hand.right.tip, r: 1.0 }];

  // laptop keys that the input object may not give (Tab opens the backpack; digits/wheel if input has no hotbarSet)
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('keydown', (e) => {
      if (!input.screen) return;
      if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) tabPressed = true; }
      else if (/^Digit[1-9]$/.test(e.code)) ownSet = +e.code.slice(5) - 1;
    });
    window.addEventListener('wheel', (e) => { if (input.screen) ownDelta += Math.sign(e.deltaY); }, { passive: true });
  }

  // ---- held item in the right hand
  let heldId = -1, heldMesh = null, fallbackAnchor = null;
  const anchorOf = (side) => { try { const a = hands && hands.anchor && hands.anchor(side); if (a) return a; } catch { /* no anchor */ } if (!fallbackAnchor) { fallbackAnchor = new THREE.Group(); if (scene) scene.add(fallbackAnchor); } return fallbackAnchor; };
  function syncHeld() {
    const id = inventory.selectedId();
    if (id === heldId) return; heldId = id;
    if (heldMesh) { heldMesh.parent && heldMesh.parent.remove(heldMesh); heldMesh = null; }
    if (!id) return;
    heldMesh = makeItemMesh(id, atlas);
    if (isTool(id)) heldMesh.position.set(0, 0, 0);
    else if (CROSS[id]) { heldMesh.scale.setScalar(0.2); heldMesh.position.set(0, 0.06, 0.05); }
    else { heldMesh.scale.setScalar(0.13); heldMesh.position.set(0, 0.01, 0.06); }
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
      if (h.has && dt > 0) { h.vel.subVectors(h.tip, h.prev).multiplyScalar(1 / dt); h.speed = Math.min(15, h.vel.length()); } else h.speed = 0;
      h.prev.copy(h.tip); h.has = true;
    }
  }
  function handForward(side, out) {
    const a = anchorOf(side);
    if (a !== fallbackAnchor) { a.updateWorldMatrix(true, false); return a.getWorldDirection(out); }
    const L = loco[side]; return out.set(0, 0, -1).applyQuaternion(L && L.rotation ? L.rotation : loco.rotation);
  }
  function aimRay(o, d) {
    const a = input.aim; if (!a || !a.ok || !a.pos || !a.quat) return false;
    o.copy(a.pos).applyQuaternion(loco.rotation).add(loco.position); _q.copy(loco.rotation).multiply(a.quat); d.set(0, 0, -1).applyQuaternion(_q); return true;
  }

  // ---- breaking
  function strike(side, x, y, z, strength, itemId, point, normal) {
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
    if (res.drop != null) drops.spawn(res.drop, 1, centre);
    if (res.extra && res.extra.drop != null) drops.spawn(res.extra.drop, 1, _a.set(res.extra.x + 0.5, res.extra.y + 0.3, res.extra.z + 0.5));
  }
  // Plants go with any touch of a hand (running through grass, a swipe at a bloom).
  function touchPlants() {
    for (const side of SIDES) {
      const h = hand[side]; if (h.speed < 0.4 && !btn[side].trig) continue;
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
    a.updateWorldMatrix(true, false); toolHeadOffset(id, toolHead.now); a.localToWorld(toolHead.now);
    const inSolid = SOLID[world.getBlock(Math.floor(toolHead.now.x), Math.floor(toolHead.now.y), Math.floor(toolHead.now.z))] === 1;
    if (!inSolid || time - toolArm.t > 0.35) toolArm.ok = true;
    if (toolHead.has && btn.right.trig && toolArm.ok && dt > 0) {
      _a.subVectors(toolHead.now, toolHead.prev); const len = _a.length(), speed = len / dt;
      if (speed > STRIKE.toolSpeed && len > 1e-4) {
        _a.multiplyScalar(1 / len); const hit = world.raycast(toolHead.prev, _a, len + 0.02);
        if (hit && SOLID[hit.id] && hit.id !== UNLOADED) { const r = strike('right', hit.x, hit.y, hit.z, swingStrength(speed * 0.8), id, hit.point, _b.set(hit.nx || 0, hit.ny || 0, hit.nz || 0)); if (r && r.state !== 'none') { toolArm.ok = false; toolArm.t = time; } }
      }
    }
    toolHead.prev.copy(toolHead.now); toolHead.has = true;
  }

  // ---- placing
  function placeAt(x, y, z) {
    const id = inventory.selectedId(); if (!canPlace(world, x, y, z, id, loco.head)) return false;
    const prev = world.getBlock(x, y, z);
    if (!world.setBlock(x, y, z, id)) return false;
    breaker.forget(x, y, z);
    if (CROSS[prev] && BLOCKS[prev].drop != null) drops.spawn(BLOCKS[prev].drop, 1, _a.set(x + 0.5, y + 1.1, z + 0.5));
    inventory.remove(inventory.selected, 1);
    sound.play('place_' + (BLOCKS[id].sound || 'stone'), { pos: _e.set(x + 0.5, y + 0.5, z + 0.5), gain: 0.8 }); if (input.pulse) input.pulse('right', 0.55, 35);
    return true;
  }
  function vrPlacing() {
    const id = inventory.selectedId();
    if (!isBlockItem(id) || hud.backpackOpen) { ghost.ok = false; fx.hideGhost(); return; }
    handForward('right', _d); placeCell(hand.right.tip, _d, ghost); ghost.ok = canPlace(world, ghost.x, ghost.y, ghost.z, id, loco.head);
    if (!ghost.ok && !replaceable(world.getBlock(ghost.x, ghost.y, ghost.z))) { // knuckles against a face: the cell the hand is in
      placeCell(hand.right.tip, _c.set(0, 0, 0), ghost); ghost.ok = canPlace(world, ghost.x, ghost.y, ghost.z, id, loco.head);
    }
    if (ghost.ok) fx.showGhost(ghost.x, ghost.y, ghost.z); else fx.hideGhost();
    if (btn.right.gripDown && ghost.ok) placeAt(ghost.x, ghost.y, ghost.z);
  }
  // Laptop: the view ray picks the block; left mouse hits it (full-strength hits while held), right mouse places.
  function laptop(dt) {
    fx.hideGhost(); if (hud.backpackOpen || !aimRay(_a, _b)) { fx.hideOutline(); return; }
    const hit = world.raycast(_a, _b, STRIKE.reach); if (!hit) { fx.hideOutline(); laptopHitT = 0; return; }
    fx.showOutline(hit.x, hit.y, hit.z);
    const id = inventory.selectedId();
    let px = hit.x + (hit.nx | 0), py = hit.y + (hit.ny | 0), pz = hit.z + (hit.nz | 0); if (CROSS[hit.id]) { px = hit.x; py = hit.y; pz = hit.z; }
    const ok = isBlockItem(id) && canPlace(world, px, py, pz, id, loco.head); if (ok) fx.showGhost(px, py, pz);
    if (btn.right.trig) { laptopHitT -= dt; if (btn.right.trigDown || laptopHitT <= 0) { laptopHitT = STRIKE.laptopRate; last.right = -9; strike('right', hit.x, hit.y, hit.z, 1, id, hit.point, _c.set(hit.nx || 0, hit.ny || 0, hit.nz || 0)); } } else laptopHitT = 0;
    if (btn.right.gripDown && ok) placeAt(px, py, pz);
  }

  // ---- water: splashes when a hand goes in, strokes while it sweeps through
  function water(dt) {
    for (const side of SIDES) {
      const h = hand[side], p = h.tip, wet = LIQUID[world.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))] === 1;
      if (wet && !h.wet && h.speed > 0.7) sound.play('splash', { pos: p, gain: Math.min(1, h.speed / 4) });
      h.strokeT -= dt; if (wet && h.wet && h.speed > 1.6 && h.strokeT <= 0) { h.strokeT = 0.35; sound.play('stroke', { pos: p, gain: Math.min(0.9, h.speed / 5) }); }
      h.wet = wet;
    }
  }

  function hotbar() {
    let d = 0;
    if (!hud.backpackOpen) { d += btn.left.flickDir || 0; if (btn.right.aDown) d += 1; }
    const set = typeof input.hotbarSet === 'number' ? input.hotbarSet : ownSet; ownSet = -1;
    const wheel = typeof input.hotbarDelta === 'number' ? input.hotbarDelta : ownDelta; ownDelta = 0;
    d += wheel;
    let changed = false;
    if (set >= 0 && set < HOTBAR) changed = inventory.setSelected(set) || changed;
    if (d) changed = inventory.cycle(d > 0 ? 1 : -1) || changed;
    if (changed) selectionChanged();
  }
  function dropStack(s) { if (!s) return; _a.set(0, 0, -0.4).applyQuaternion(loco.headRotation).add(loco.head); drops.spawn(s.id, s.count, _a, _b.set(0, 1, 0), 1.5); }

  function update(dt) {
    if (!(dt > 0)) return; time += dt; if (!loaded) load();
    readButtons(); trackHands(dt);
    const screen = !!input.screen;
    if (typeof (input.right || {}).bDown === 'boolean') tabPressed = false; // the input maps Tab to B itself
    if (btn.right.bDown || tabPressed) { if (hud.backpackOpen) dropStack(hud.closeBackpack()); else hud.openBackpack(); }
    tabPressed = false;
    hotbar();
    if (hud.backpackOpen) {
      let have = aimRay(_a, _b);
      hud.pointPack(screen ? null : hand.right.tip, have ? _a : null, have ? _b : null, btn.right.trigDown);
      fx.hideGhost(); fx.hideOutline();
    } else {
      touchPlants();
      if (screen) laptop(dt); else { fx.hideOutline(); toolSweep(dt); vrPlacing(); }
    }
    water(dt);
    breaker.update(dt);
    const L = breaker.latest; cracks.length = 0; for (let i = 0; i < L.length && cracks.length < 2; i++) { const e = L[i]; if (e.damage > 0) { cracks.push(crackBuf[cracks.length]); const c = cracks[cracks.length - 1]; c.x = e.x; c.y = e.y; c.z = e.z; c.stage = breaker.stage(e); } }
    fx.showCracks(cracks); fx.update(dt);
    // magnet: head and both hands pull drops in; a closed grip reaches further (grab)
    targets[1].r = btn.left.grip ? 1.5 : 1.0; targets[2].r = btn.right.grip && !isBlockItem(inventory.selectedId()) ? 1.5 : 1.0;
    drops.fullNear = false; drops.update(dt, targets);
    fullT -= dt; if (drops.fullNear && fullT <= 0) { fullT = 6; hud.showName('Pack is full'); }
    syncHeld();
    try { if (hands && hands.hold) hands.hold('right', heldId > 0 ? 0.85 : 0); } catch { /* optional */ }
    if (fallbackAnchor) { // no hands module: carry the held item at the collided right hand, +Z out of the fist
      const R = loco.right; if (R && R.last) fallbackAnchor.position.copy(R.last); if (R && R.rotation) fallbackAnchor.quaternion.copy(R.rotation).multiply(TURN);
    }
    const left = hud.update(dt, screen); if (left) dropStack(left);
    ambience.update(dt);
    saveT += dt; if (saveT > 10) { saveT = 0; save(); }
  }
  const cracks = [], crackBuf = [{ x: 0, y: 0, z: 0, stage: 0 }, { x: 0, y: 0, z: 0, stage: 0 }];

  function onTouch(side, speed, surface, point, normal) {
    if (!point) return;
    const fam = surface && surface.type ? surface.type : 'stone';
    sound.play('slap_' + fam, { pos: point, gain: Math.max(0.12, Math.min(1, speed / 3.2)) });
    if (hud.backpackOpen || input.screen || !btn[side] || !btn[side].trig || !(speed >= STRIKE.minSpeed)) return;
    if (!touchedBlock(world, point, normal, surface && typeof surface.id === 'number' ? surface.id : null, cell)) return;
    strike(side, cell.x, cell.y, cell.z, swingStrength(speed), side === 'right' ? inventory.selectedId() : 0, point, normal);
  }

  function save() {
    if (!loaded) return false;
    const h = loco.head; if (!(h && Number.isFinite(h.x + h.y + h.z))) return false;
    return savePlayer(store, saveName(), { head: [h.x, h.y, h.z], yaw: yawOf(loco.headRotation, _c), inv: inventory.toJSON(), selected: inventory.selected });
  }
  function load() {
    loaded = true; const p = loadPlayer(store, saveName()); if (!p) return null;
    if (p.inv) inventory.fromJSON(p.inv); if (Number.isInteger(p.selected)) inventory.setSelected(p.selected);
    if (Array.isArray(p.head) && p.head.length === 3 && p.head.every(Number.isFinite)) return { head: new THREE.Vector3(p.head[0], p.head[1], p.head[2]), yaw: num(p.yaw) };
    return null;
  }

  return {
    onTouch, update, save, load, inventory, drops, hud, breaker, fx, ambience,
    give(id, n = 1) { return inventory.add(id, n); }, // for tests and the debug console (window.__dig.gameplay.give)
    strike, placeAt, canPlace: (x, y, z, id) => canPlace(world, x, y, z, id ?? inventory.selectedId(), loco.head),
    get ghost() { return ghost; },
  };
}
