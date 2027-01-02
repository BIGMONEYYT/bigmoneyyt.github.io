// mobs.js - BLOCKBOUND night monsters (update 5): zombies and skeletons of our own design. Logic + sync only; the look is
// mobmodels.js (B). The host simulates (solo = host); guests draw what the host sends and send their hits to the host.
//
//   const mobs = createMobs({ scene, world, models, net, audio, getPlayers, onHurtMe, onDrop, seed, now })
//     models      createMobModels(...) -> { create(kind) -> rig, createArrow() -> Object3D }. rig.object is placed with its
//                 feet at the mob's position and rotation.y = yaw; yaw 0 faces +Z (forward = (sin yaw, 0, cos yaw)).
//                 Arrows: arrow.lookAt(point ahead) so the arrow's +Z is its flight direction.
//     net         net.js (or null offline). Message types used: mobs, mobdie, mobsnd, arrow, arrowgone, mobhit, hurtme.
//     getPlayers  () -> [{ id, head: Vector3, scale, me, alive }] called once per update (you + remote players). id must be
//                 the net id (net.me.id / net.peers keys): remote players are hurt with net.send('hurtme', .., id).
//     onHurtMe    (amount, fromPos: Vector3) when a mob or an arrow hits YOU (also when the host tells you over the net).
//     onDrop      (itemId, count, pos: Vector3) on the host when a mob dies (gameplay spawns + announces the drops).
//     seed        randomness seed (tests); now () -> ms clock for guest interpolation (default performance.now).
//   mobs.update(dt)                    every frame (after gameplay); host: spawn, AI, A* paths, physics, arrows, snapshots
//   mobs.isHost                        (getter) this copy simulates; host change is followed via net 'host' events
//   mobs.hitTest(a, b, radius)         -> mob or null: segment a->b (Vector3) vs every living mob's box grown by radius
//   mobs.damage(idOrMob, amount, dir)  -> true if it landed. Host: hp, knockback along dir, hurt flash, death + drops.
//                                         Guest: sent to the host as 'mobhit' (flash + sound at once locally).
//   mobs.spawn(kind, pos) -> mob (host; tests/debug)   mobs.fireArrow(pos, vel) (host; tests)   mobs.clear()
//   mobs.list (live array of mobs: { id, kind, pos, yaw, hp, maxHp, dying, burn, remote, ... })   mobs.arrows   mobs.stats
//   mobs.dispose()
// Night = world.timeOfDay in [0.5, 1). Sounds: audio.play(name, { pos }) with zombie_groan, zombie_hurt, zombie_die,
// skeleton_rattle, skeleton_hurt, skeleton_die, bow_shoot, arrow_hit, mob_burn.
import * as THREE from 'three';
import { B, AIR, UNLOADED, SOLID, OPAQUE, LIQUID } from './blocks.js';

const V3 = THREE.Vector3;
const CH = 128;
const KINDS = ['zombie', 'skeleton'];
export const MOB = {
  zombie: { hp: 20, h: 1.9, r: 0.3, walk: 1.0, run: 3.2, spot: 24, hear: 24, lose: 32, eye: 1.65 },
  skeleton: { hp: 16, h: 1.9, r: 0.3, walk: 1.0, run: 2.6, spot: 20, hear: 12, lose: 28, eye: 1.65 },
};
export const TUNE = {
  gravity: 25, jumpV: 8.2, gapJumpV: 6.5, groundAcc: 18, airAcc: 4, maxDrop: 3, turn: 7,
  spawnEvery: 1.5, ringMin: 24, ringMax: 64, noSight: 32, capNear: 6, capAll: 14, nearR: 80, despawnR: 96, noSpawnLight: 8,
  zombieReach: 1.3, zombieHit: 2, zombieEvery: 1.0, zombieStop: 0.85,
  skelMin: 8, skelMax: 14, skelEvery: 3.0, arrowSpeed: 24, arrowG: 12, arrowSpread: 0.018, arrowMin: 2, arrowMax: 3,
  arrowStuck: 20, arrowFly: 6, knock: 6.5, knockUp: 4.5, burnTime: 5.5, dieTime: 1.3, snapEvery: 0.1, interp: 120,
};
const SOUNDS = ['zombie_groan', 'zombie_hurt', 'zombie_die', 'skeleton_rattle', 'skeleton_hurt', 'skeleton_die', 'bow_shoot', 'arrow_hit', 'mob_burn'];
const ROT_SCRAP = 280, BONE = 278, ARROW = 279;
const LEAF = new Uint8Array(256); LEAF[B.OAK_LEAVES] = 1; LEAF[B.PINE_LEAVES] = 1;
const NET_TYPES = new Set(['mobs', 'mobdie', 'mobsnd', 'arrow', 'arrowgone', 'mobhit', 'hurtme']);
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const approach = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export function createMobs({ scene, world, models = null, net = null, audio = null, getPlayers = () => [], onHurtMe = null, onDrop = null, seed = 0, now = null } = {}) {
  const rng = mulberry((seed || (world && world.seed) || 1) ^ 0x5eed);
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const gb = (x, y, z) => world.getBlock(x, y, z);
  const solid = (x, y, z) => SOLID[gb(x, y, z)] === 1;
  const liquid = (x, y, z) => LIQUID[gb(x, y, z)] === 1;
  const list = [], arrows = [], byId = new Map();
  const stats = { mobs: 0, arrows: 0, ms: 0, spawned: 0, despawned: 0, killed: 0, shots: 0, snapshots: 0, paths: 0, nodes: 0 };
  const api = { list, arrows, stats, onDrop, onHurtMe };
  let nextId = 1, nextArrow = 1, spawnT = TUNE.spawnEvery * (0.5 + rng()), despawnT = 0, snapT = 0, players = [], disposed = false, wasHost = isHost();
  function isHost() { return !net || net.isHost !== false; }
  const online = () => !!(net && net.state === 'online' && net.peers && net.peers.size > 0);
  const send = (type, data, to) => { if (!net) return; try { to ? net.send(type, data, to) : net.send(type, data); } catch (e) { console.warn('mobs send', type, e && e.message); } };

  // ---------------------------------------------------------------- column shade cache (open sky / darkness)
  // per column: highest opaque block and highest shading block (opaque or leaves); -1 = none. Cleared on edits.
  const cols = new Map();
  const colKey = (x, z) => (x + 32768) * 65536 + (z + 32768);
  function column(x, z) {
    const k = colKey(x, z); let v = cols.get(k);
    if (v !== undefined) return v;
    if (!world.isLoaded(x, z)) return -2; // unknown
    let op = -1, sh = -1;
    for (let y = CH - 1; y >= 0; y--) { const id = gb(x, y, z); if (id === AIR) continue; if (sh < 0 && (OPAQUE[id] || LEAF[id])) sh = y; if (OPAQUE[id]) { op = y; break; } }
    if (sh < 0) sh = op;
    v = (op + 1) * 256 + (sh + 1);
    if (cols.size > 30000) cols.clear();
    cols.set(k, v); return v;
  }
  const opaqueTop = (x, z) => { const v = column(x, z); return v < 0 ? 999 : (v >> 8) - 1; };
  const shadeTop = (x, z) => { const v = column(x, z); return v < 0 ? 999 : (v & 255) - 1; };
  const openSky = (x, y, z) => shadeTop(x, z) < y; // nothing shades cell y from above
  function dark(x, y, z) { // cave darkness by day: covered by rock here and all around (no shaft or mouth next to it)
    for (let dz = -5; dz <= 5; dz += 5) for (let dx = -5; dx <= 5; dx += 5) if (opaqueTop(x + dx, z + dz) < y + 4) return false;
    return true;
  }
  const onEdit = (x, y, z) => { cols.delete(colKey(x, z)); };
  if (world.onChange) world.onChange.add(onEdit);

  // ---------------------------------------------------------------- voxel ray (solid blocks only; UNLOADED blocks)
  const HIT = { x: 0, y: 0, z: 0, t: 0, nx: 0, ny: 0, nz: 0 };
  function rayBlock(ox, oy, oz, dx, dy, dz, max) {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sy = dy > 0 ? 1 : dy < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tdx = sx ? Math.abs(1 / dx) : Infinity, tdy = sy ? Math.abs(1 / dy) : Infinity, tdz = sz ? Math.abs(1 / dz) : Infinity;
    let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity, tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity, tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
    let t = 0, nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 256; i++) {
      if (y >= 0 && y < CH && SOLID[gb(x, y, z)]) { HIT.x = x; HIT.y = y; HIT.z = z; HIT.t = t; HIT.nx = nx; HIT.ny = ny; HIT.nz = nz; return t; }
      if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
      if (t > max) return -1;
    }
    return -1;
  }
  function sight(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz); if (d < 1e-6) return true;
    return rayBlock(ax, ay, az, dx / d, dy / d, dz / d, d) < 0;
  }
  // player body: a vertical capsule from the head down ~1.2 * scale
  const pScale = (p) => (p.scale > 0 ? p.scale : 1);
  const chestY = (p) => p.head.y - 0.4 * pScale(p);

  // ---------------------------------------------------------------- mobs
  function makeRig(kind) { if (!models || !models.create) return null; try { const r = models.create(kind); if (r && r.object && scene && !r.object.parent) scene.add(r.object); return r; } catch (e) { console.warn('mob model', e && e.message); return null; } }
  function newMob(kind, x, y, z, id, remote) {
    const def = MOB[kind];
    const m = {
      id, kind, k: KINDS.indexOf(kind), def, pos: new V3(x, y, z), vel: new V3(), yaw: rng() * Math.PI * 2, hp: def.hp, maxHp: def.hp,
      remote: !!remote, onGround: false, inWater: false, hitWall: false, dying: false, dieT: 0,
      target: null, targetId: null, path: null, pathN: 0, pathI: 0, pathOk: false, planT: 0, goalX: 0, goalY: -99, goalZ: 0, thinkT: rng() * 0.5, steerT: 0, side: 0, mx: 0, mz: 0, jumpAsk: 0,
      wanderT: 1 + rng() * 3, wx: 0, wz: 0, attackCD: 0.5, attack: 0, shootCD: 1 + rng(), aim: 0, strafe: rng() < 0.5 ? -1 : 1, strafeT: 1 + rng() * 2,
      hurt: 0, burn: 0, burnSndT: 0, groanT: 3 + rng() * 8, stuckT: 0, px: x, pz: z, walk: 0, phase: 0, t: rng() * 10, headYaw: 0, headPitch: 0,
      samples: remote ? [{ t: 0, x, y, z, yaw: 0 }, { t: 0, x, y, z, yaw: 0 }] : null, snapHurt: 0,
      rig: makeRig(kind),
      pose: { t: 0, walk: 0, attack: 0, aim: 0, hurt: 0, dead: 0, burn: 0, headYaw: 0, headPitch: 0, phase: 0 },
    };
    list.push(m); byId.set(id, m); return m;
  }
  function removeMob(m) {
    const i = list.indexOf(m); if (i >= 0) { list[i] = list[list.length - 1]; list.pop(); }
    byId.delete(m.id);
    if (m.rig) { try { if (m.rig.object && m.rig.object.parent) m.rig.object.parent.remove(m.rig.object); m.rig.dispose && m.rig.dispose(); } catch (_) { /* gone */ } m.rig = null; }
  }
  function spawn(kind, pos) { const m = newMob(kind, pos.x, pos.y, pos.z, nextId++, false); stats.spawned++; return m; }
  const sfxPos = new V3();
  function sound(name, x, y, z, exclude) {
    sfxPos.set(x, y, z);
    if (audio && audio.play) { try { audio.play(name, { pos: sfxPos }); } catch (_) { /* no sound */ } }
    if (isHost() && online()) send('mobsnd', exclude ? { n: SOUNDS.indexOf(name), p: [r2(x), r2(y), r2(z)], x: exclude } : { n: SOUNDS.indexOf(name), p: [r2(x), r2(y), r2(z)] });
  }
  const localSound = (name, x, y, z) => { if (audio && audio.play) { sfxPos.set(x, y, z); try { audio.play(name, { pos: sfxPos }); } catch (_) { /* no sound */ } } };

  // ---------------------------------------------------------------- spawning (host)
  function validSpot(x, y, z, night) {
    if (y < 2 || y > CH - 3) return false;
    const f = gb(x, y - 1, z); if (!SOLID[f] || f === UNLOADED || LEAF[f] || LIQUID[f]) return false;
    const a = gb(x, y, z), b = gb(x, y + 1, z);
    if (SOLID[a] || SOLID[b] || LIQUID[a] || LIQUID[b] || a === UNLOADED || b === UNLOADED) return false;
    if (!night && !dark(x, y, z)) return false;
    if (lit(x, y, z)) return false; // torchlight (update 6): no monsters spawn where block light is 8 or more
    return true;
  }
  const lit = (x, y, z) => { try { return typeof world.blockLightAt === 'function' && world.blockLightAt(x, y, z) >= TUNE.noSpawnLight; } catch { return false; } };
  function tooSeen(x, y, z) {
    for (const p of players) {
      const dx = p.head.x - x, dy = p.head.y - y, dz = p.head.z - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < TUNE.ringMin * TUNE.ringMin) return true;
      if (d2 < TUNE.noSight * TUNE.noSight && sight(p.head.x, p.head.y, p.head.z, x, y + 1.2, z)) return true;
    }
    return false;
  }
  const caveYs = new Int16Array(16);
  function trySpawn(p) {
    const night = world.timeOfDay >= 0.5;
    const ang = rng() * Math.PI * 2, d = TUNE.ringMin + rng() * (TUNE.ringMax - TUNE.ringMin);
    const x = Math.floor(p.head.x + Math.cos(ang) * d), z = Math.floor(p.head.z + Math.sin(ang) * d);
    if (!world.isLoaded(x, z)) return null;
    let y = -1;
    if (night && rng() < 0.75) { const s = world.surfaceY(x, z); if (s > 0) y = s + 1; if (y > 0 && !validSpot(x, y, z, true)) y = -1; }
    else { // a cave floor under the rock of this column
      let n = 0; const top = Math.min(opaqueTop(x, z), CH - 3) - 6;
      for (let yy = top; yy >= 3 && n < caveYs.length; yy--) if (validSpot(x, yy, z, night) && dark(x, yy, z)) { caveYs[n++] = yy; yy -= 2; }
      if (n) y = caveYs[Math.floor(rng() * n)];
    }
    if (y < 0) return null;
    if (tooSeen(x + 0.5, y, z + 0.5)) return null;
    const m = spawn(rng() < 0.55 ? 'zombie' : 'skeleton', new V3(x + 0.5, y, z + 0.5));
    m.onGround = true; return m;
  }
  function nearCount(p) { let n = 0; const R = TUNE.nearR * TUNE.nearR; for (const m of list) { const dx = m.pos.x - p.head.x, dz = m.pos.z - p.head.z; if (dx * dx + dz * dz < R) n++; } return n; }
  let spawnIdx = 0;
  function spawning(dt) {
    spawnT -= dt; if (spawnT > 0) return; spawnT += TUNE.spawnEvery; if (spawnT < 0) spawnT = 0;
    if (!players.length || list.length >= TUNE.capAll) return;
    for (let k = 0; k < players.length; k++) {
      const p = players[(spawnIdx + k) % players.length]; if (!p.alive || !p.head) continue;
      if (list.length >= TUNE.capAll) break;
      if (nearCount(p) >= TUNE.capNear) continue;
      trySpawn(p);
    }
    spawnIdx++;
  }
  function despawning(dt) {
    despawnT -= dt; if (despawnT > 0) return; despawnT = 1;
    if (!players.length) return;
    const R = TUNE.despawnR * TUNE.despawnR;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]; let near = false;
      for (const p of players) { const dx = m.pos.x - p.head.x, dy = m.pos.y - p.head.y, dz = m.pos.z - p.head.z; if (dx * dx + dy * dy + dz * dz < R) { near = true; break; } }
      if (!near) { removeMob(m); stats.despawned++; }
    }
  }

  // ---------------------------------------------------------------- steering + voxel physics (host)
  // what lies ahead in direction (dx, dz): 0 blocked, 1 walk (level or a drop <= 3), 2 step up one block, 3 jump a gap
  function ahead(m, dx, dz) {
    const fy = Math.floor(m.pos.y + 0.05), cx = Math.floor(m.pos.x + dx * 0.8), cz = Math.floor(m.pos.z + dz * 0.8);
    const a0 = gb(cx, fy, cz), a1 = gb(cx, fy + 1, cz);
    if (!SOLID[a0] && !SOLID[a1]) {
      if (LIQUID[a0] || m.inWater) return 1;
      let d = 0; while (d <= TUNE.maxDrop) { const id = gb(cx, fy - 1 - d, cz); if (SOLID[id] || LIQUID[id]) break; d++; }
      if (d <= TUNE.maxDrop) return 1;
      // a gap: is there ground a little further at about this height?
      const gx = Math.floor(m.pos.x + dx * 2.1), gz = Math.floor(m.pos.z + dz * 2.1);
      if (SOLID[gb(gx, fy - 1, gz)] && !SOLID[gb(gx, fy, gz)] && !SOLID[gb(gx, fy + 1, gz)]) return 3;
      return 0;
    }
    if (SOLID[a0] && a0 !== UNLOADED && !SOLID[a1] && !SOLID[gb(cx, fy + 2, cz)] && !SOLID[gb(Math.floor(m.pos.x), fy + 2, Math.floor(m.pos.z))]) return 2;
    if (m.inWater && !SOLID[a1]) return 2;
    return 0;
  }
  const ANG_ANY = [0, 0.785, -0.785, 1.571, -1.571, 2.356, -2.356], ANG_L = [0, 0.785, 1.571, 2.356, -0.785, -1.571, -2.356], ANG_R = ANG_L.map((a) => -a);
  // steer toward (tx, tz) at speed: greedy, then around walls keeping to one side until the straight way opens
  function steer(m, tx, tz, speed, dt) {
    let dx = tx - m.pos.x, dz = tz - m.pos.z; const d = Math.hypot(dx, dz);
    if (d < 0.05 || speed <= 0) { m.mx = 0; m.mz = 0; return; }
    dx /= d; dz /= d;
    m.steerT -= dt;
    if (m.steerT <= 0 || m.hitWall) {
      m.steerT = 0.2; let chosen = null, code = 0; const order = m.side > 0 ? ANG_L : m.side < 0 ? ANG_R : ANG_ANY;
      for (let k = 0; k < order.length; k++) {
        const a = order[k], c = Math.cos(a), s = Math.sin(a), ex = dx * c - dz * s, ez = dx * s + dz * c;
        const w = ahead(m, ex, ez);
        if (w) { chosen = a; code = w; m.ex = ex; m.ez = ez; break; }
      }
      if (chosen === null) { m.side = m.side ? -m.side : 1; m.ex = -dx; m.ez = -dz; code = 1; }
      else m.side = chosen === 0 ? 0 : Math.sign(chosen);
      m.code = code;
    }
    if (m.ex === undefined) { m.ex = dx; m.ez = dz; m.code = 1; }
    m.mx = m.ex * speed; m.mz = m.ez * speed;
    if (m.onGround && (m.code === 2 && m.hitWall)) m.jumpAsk = TUNE.jumpV;
    if (m.onGround && m.code === 3) { // at the lip of the gap: jump
      const fy = Math.floor(m.pos.y + 0.05);
      if (!SOLID[gb(Math.floor(m.pos.x + m.ex * 0.45), fy - 1, Math.floor(m.pos.z + m.ez * 0.45))]) m.jumpAsk = TUNE.gapJumpV;
    }
  }
  // does the mob's box at (x, y, z) overlap a solid cell?
  function boxHits(x, y, z, r, h) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r - 1e-4), y0 = Math.floor(y + 1e-4), y1 = Math.floor(y + h - 1e-4), z0 = Math.floor(z - r), z1 = Math.floor(z + r - 1e-4);
    for (let yy = y0; yy <= y1; yy++) for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) if (SOLID[gb(xx, yy, zz)]) return true;
    return false;
  }
  function moveAxis(m, axis, delta) {
    const r = m.def.r, h = m.def.h, p = m.pos;
    // blocked: slide up to the face of the cell we ran into (only ever forward, never back through something)
    const fix = (cur, c) => (delta > 0 ? (c > cur ? Math.min(c, cur + delta) : cur) : (c < cur ? Math.max(c, cur + delta) : cur));
    if (axis === 0) { if (!boxHits(p.x + delta, p.y, p.z, r, h)) { p.x += delta; return false; } p.x = fix(p.x, delta > 0 ? Math.floor(p.x + r + delta) - r - 1e-3 : Math.floor(p.x - r + delta) + 1 + r + 1e-3); m.vel.x = 0; return true; }
    if (axis === 2) { if (!boxHits(p.x, p.y, p.z + delta, r, h)) { p.z += delta; return false; } p.z = fix(p.z, delta > 0 ? Math.floor(p.z + r + delta) - r - 1e-3 : Math.floor(p.z - r + delta) + 1 + r + 1e-3); m.vel.z = 0; return true; }
    if (!boxHits(p.x, p.y + delta, p.z, r, h)) { p.y += delta; return false; }
    if (delta < 0) { p.y = fix(p.y, Math.floor(p.y + delta) + 1); m.onGround = true; } else p.y = fix(p.y, Math.floor(p.y + h + delta) - h - 1e-3);
    m.vel.y = 0; return true;
  }
  function physics(m, dt) {
    const p = m.pos, v = m.vel;
    m.inWater = liquid(Math.floor(p.x), Math.floor(p.y + 0.5), Math.floor(p.z));
    // unstick: a block was put inside the mob
    if (boxHits(p.x, p.y, p.z, m.def.r * 0.8, m.def.h * 0.9)) { if (!boxHits(p.x, Math.floor(p.y) + 1, p.z, m.def.r * 0.8, m.def.h)) p.y = Math.floor(p.y) + 1; else p.y += dt * 2; v.set(0, 0, 0); }
    const acc = (m.onGround ? TUNE.groundAcc : TUNE.airAcc) * dt, wmul = m.inWater ? 0.55 : 1;
    v.x = approach(v.x, m.mx * wmul, acc); v.z = approach(v.z, m.mz * wmul, acc);
    if (m.inWater) { v.y = approach(v.y, 2.2, 14 * dt); if ((m.hitWall && (m.mx || m.mz)) || m.jumpAsk) v.y = Math.max(v.y, 5.5); m.jumpAsk = 0; } // against a bank: climb out
    else { v.y -= TUNE.gravity * dt; if (m.jumpAsk && m.onGround) { v.y = m.jumpAsk; m.onGround = false; } m.jumpAsk = 0; }
    if (v.y < -40) v.y = -40;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) * dt / 0.4));
    const sdt = dt / steps; m.hitWall = false; const wasGround = m.onGround; m.onGround = false;
    for (let s = 0; s < steps; s++) {
      moveAxis(m, 1, v.y * sdt);
      if (v.x && moveAxis(m, 0, v.x * sdt)) m.hitWall = true;
      if (v.z && moveAxis(m, 2, v.z * sdt)) m.hitWall = true;
    }
    if (!m.onGround && wasGround && v.y <= 0 && boxHits(p.x, p.y - 0.05, p.z, m.def.r, 0.05)) m.onGround = true;
    if (p.y < -10) p.y = -10;
  }

  // ---------------------------------------------------------------- path finding (host): A* over cells a mob can stand in
  // standable: the cell and the one above are free and there is ground under it (or it is water: swimming).
  // Moves: 8 directions level (no corner cutting), up one block, down up to 3, and a straight jump over a 1-cell gap.
  // Budget: 900 nodes per search (about 30 m of twisty ground), at most 1 search per frame for all mobs.
  const freeC = (x, y, z) => SOLID[gb(x, y, z)] !== 1;
  function standable(x, y, z) {
    if (y < 1 || y > CH - 3) return false;
    const a = gb(x, y, z), b = gb(x, y + 1, z);
    if (SOLID[a] || SOLID[b]) return false;
    const f = gb(x, y - 1, z);
    return (SOLID[f] === 1 && f !== UNLOADED) || LIQUID[a] === 1 || LIQUID[f] === 1;
  }
  const NB = 900;
  const nX = new Int32Array(NB), nY = new Int32Array(NB), nZ = new Int32Array(NB), nG = new Float32Array(NB), nF = new Float32Array(NB), nP = new Int32Array(NB), nJ = new Uint8Array(NB), nC = new Uint8Array(NB);
  const heap = new Int32Array(NB * 10), nodeOf = new Map(); let hN = 0, nN = 0;
  function hPush(i) { let k = hN++; heap[k] = i; while (k > 0) { const q = (k - 1) >> 1; if (nF[heap[q]] <= nF[heap[k]]) break; const t = heap[q]; heap[q] = heap[k]; heap[k] = t; k = q; } }
  function hPop() {
    const top = heap[0], last = heap[--hN];
    if (hN > 0) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let s = k; if (l < hN && nF[heap[l]] < nF[heap[s]]) s = l; if (r < hN && nF[heap[r]] < nF[heap[s]]) s = r; if (s === k) break; const t = heap[s]; heap[s] = heap[k]; heap[k] = t; k = s; } }
    return top;
  }
  let GX = 0, GY = 0, GZ = 0;
  const heur = (x, y, z) => { const dx = Math.abs(x - GX), dz = Math.abs(z - GZ); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz) + Math.abs(y - GY) * 0.5; };
  function open(x, y, z, g, parent, j) {
    const key = ((x & 1023) << 17) | ((z & 1023) << 7) | y; let i = nodeOf.get(key);
    if (i === undefined) { if (nN >= NB || hN >= heap.length) return; i = nN++; nodeOf.set(key, i); nX[i] = x; nY[i] = y; nZ[i] = z; nC[i] = 0; nG[i] = Infinity; }
    if (nC[i] || g >= nG[i] || hN >= heap.length) return;
    nG[i] = g; nF[i] = g + heur(x, y, z); nP[i] = parent; nJ[i] = j; hPush(i);
  }
  const DX8 = [1, -1, 0, 0, 1, 1, -1, -1], DZ8 = [0, 0, 1, -1, 1, -1, 1, -1];
  function findPath(m, gx, gy, gz) {
    nodeOf.clear(); hN = 0; nN = 0; GX = gx; GY = gy; GZ = gz;
    const sx = Math.floor(m.pos.x), sz = Math.floor(m.pos.z); let sy = Math.floor(m.pos.y + 0.05);
    for (let k = 0; k < 4 && !standable(sx, sy, sz); k++) sy--; // mid-jump or falling: plan from what is under us
    if (!standable(sx, sy, sz)) sy = Math.floor(m.pos.y + 0.05);
    open(sx, sy, sz, 0, -1, 0);
    let best = 0, bestH = Infinity, goal = -1;
    while (hN > 0) {
      const i = hPop(); if (nC[i]) continue; nC[i] = 1;
      const x = nX[i], y = nY[i], z = nZ[i], h = heur(x, y, z);
      if (h < bestH) { bestH = h; best = i; }
      if (Math.abs(x - gx) <= 1 && Math.abs(z - gz) <= 1 && Math.abs(y - gy) <= 1) { goal = i; break; }
      if (nN >= NB - 24) break;
      const g = nG[i], head = freeC(x, y + 2, z);
      for (let d = 0; d < 8; d++) {
        const dx = DX8[d], dz = DZ8[d], x2 = x + dx, z2 = z + dz, diag = d >= 4;
        if (diag && !(freeC(x2, y, z) && freeC(x2, y + 1, z) && freeC(x, y, z2) && freeC(x, y + 1, z2))) continue;
        const step = diag ? 1.414 : 1;
        if (standable(x2, y, z2)) { open(x2, y, z2, g + step, i, 0); continue; }
        if (head && standable(x2, y + 1, z2) && (!diag || (freeC(x2, y + 2, z) && freeC(x, y + 2, z2)))) { open(x2, y + 1, z2, g + step + 0.6, i, 1); continue; }
        if (!freeC(x2, y, z2) || !freeC(x2, y + 1, z2)) continue;
        let down = false;
        for (let k = 1; k <= TUNE.maxDrop; k++) { if (!freeC(x2, y - k, z2)) break; if (standable(x2, y - k, z2)) { open(x2, y - k, z2, g + step + 0.25 * k, i, 0); down = true; break; } }
        if (!down && !diag && head && freeC(x2, y + 2, z2)) { // a gap: jump across to the far side (level or one down)
          const x3 = x2 + dx, z3 = z2 + dz;
          if (standable(x3, y, z3)) open(x3, y, z3, g + 2.6, i, 2); else if (standable(x3, y - 1, z3)) open(x3, y - 1, z3, g + 2.8, i, 2);
        }
      }
    }
    const end = goal >= 0 ? goal : best;
    let n = 0; for (let i = end; i >= 0 && nP[i] >= 0; i = nP[i]) n++;
    if (!m.path || m.path.length < n * 4) m.path = new Int32Array(Math.max(64, n * 4)); // grows rarely
    let k = n; for (let i = end; i >= 0 && nP[i] >= 0; i = nP[i]) { k--; m.path[k * 4] = nX[i]; m.path[k * 4 + 1] = nY[i]; m.path[k * 4 + 2] = nZ[i]; m.path[k * 4 + 3] = nJ[i]; }
    m.pathN = n; m.pathI = 0; m.pathOk = goal >= 0; stats.paths++; stats.nodes += nN;
    return n;
  }
  let planBudget = 1;
  // chase player p: A* path while it is around a corner / up a hill, straight at it when close
  function chase(m, p, speed, dt) {
    const S = pScale(p), gx = Math.floor(p.head.x), gz = Math.floor(p.head.z), gy = Math.floor(p.head.y - 1.2 * S + 0.3);
    m.planT -= dt;
    const d = hDist(m, p.head);
    if (d < 2.2 && Math.abs(gy - m.pos.y) < 1.5) { m.pathN = 0; steer(m, p.head.x, p.head.z, speed, dt); return; }
    const goalMoved = Math.abs(gx - m.goalX) + Math.abs(gz - m.goalZ) + Math.abs(gy - m.goalY) > 2;
    if ((m.planT <= 0 || (goalMoved && m.planT < 0.6)) && planBudget > 0) {
      planBudget--; findPath(m, gx, gy, gz); m.goalX = gx; m.goalY = gy; m.goalZ = gz; m.planT = (m.pathOk ? 1.2 : 0.7) + rng() * 0.4;
    }
    if (!m.pathN || m.pathI >= m.pathN) { steer(m, p.head.x, p.head.z, speed, dt); return; }
    followPath(m, speed);
  }
  function followPath(m, speed) {
    const P = m.path, n = m.pathN; let i = m.pathI;
    for (;;) { // past waypoints we are at (or nearer the next one than it is to this)
      if (i >= n) break;
      const wx = P[i * 4] + 0.5, wy = P[i * 4 + 1], wz = P[i * 4 + 2] + 0.5, dx = wx - m.pos.x, dz = wz - m.pos.z, d2 = dx * dx + dz * dz;
      const yOk = m.pos.y > wy - 0.45;
      if (d2 < 0.16 && yOk) { i++; continue; }
      if (i + 1 < n && yOk && P[(i + 1) * 4 + 1] === wy && P[(i + 1) * 4 + 3] === 0) {
        const nx = P[(i + 1) * 4] + 0.5 - m.pos.x, nz = P[(i + 1) * 4 + 2] + 0.5 - m.pos.z, ax = P[(i + 1) * 4] - P[i * 4], az = P[(i + 1) * 4 + 2] - P[i * 4 + 2];
        if (nx * nx + nz * nz < ax * ax + az * az && d2 < 1) { i++; continue; }
      }
      break;
    }
    m.pathI = i; if (i >= n) { m.mx = m.mz = 0; return; }
    const wx = P[i * 4] + 0.5, wy = P[i * 4 + 1], wz = P[i * 4 + 2] + 0.5, j = P[i * 4 + 3];
    const dx = wx - m.pos.x, dz = wz - m.pos.z, d = Math.hypot(dx, dz) || 1e-3;
    m.mx = (dx / d) * speed; m.mz = (dz / d) * speed;
    if (m.onGround && !m.inWater) {
      if (j === 1 && wy > m.pos.y + 0.5 && (d < 1.25 || m.hitWall)) m.jumpAsk = TUNE.jumpV;
      else if (j === 2 && d < 1.75) { m.jumpAsk = TUNE.gapJumpV; const v = Math.max(speed, 3.4); m.vel.x = (dx / d) * v; m.vel.z = (dz / d) * v; }
      else if (m.hitWall && wy > m.pos.y + 0.5) m.jumpAsk = TUNE.jumpV;
    }
    if (m.inWater && wy > m.pos.y + 0.3) m.vel.y = Math.max(m.vel.y, 2.5);
  }

  // ---------------------------------------------------------------- AI (host)
  function pickTarget(m) {
    let best = null, bd = Infinity; const def = m.def;
    if (m.target && m.target.alive) { const d = hDist(m, m.target.head); if (d < def.lose) { best = m.target; bd = d * 0.7; } }
    for (const p of players) {
      if (!p.alive || !p.head || p === best) continue;
      const d = Math.hypot(p.head.x - m.pos.x, p.head.y - m.pos.y, p.head.z - m.pos.z); if (d > def.spot || d >= bd) continue;
      // close by they always notice you (they hear / smell you); further off only when they can see you
      if (d > def.hear && !sight(m.pos.x, m.pos.y + def.eye, m.pos.z, p.head.x, p.head.y, p.head.z)) continue;
      best = p; bd = d;
    }
    m.target = best; m.targetId = best ? best.id : null;
  }
  const hDist = (m, q) => Math.hypot(q.x - m.pos.x, q.z - m.pos.z);
  function faceToward(m, x, z, dt, rate = TUNE.turn) {
    const want = Math.atan2(x - m.pos.x, z - m.pos.z); const d = angDiff(m.yaw, want);
    m.yaw += clamp(d, -rate * dt, rate * dt);
  }
  function wander(m, dt) {
    m.wanderT -= dt;
    if (m.wanderT <= 0) {
      m.wanderT = 2 + rng() * 4; const q = nearest(m, 56);
      if (rng() < 0.3) { m.wx = 0; m.wz = 0; }
      else if (q && rng() < 0.55) { const dx = q.head.x - m.pos.x, dz = q.head.z - m.pos.z, l = Math.hypot(dx, dz) || 1, a = (rng() - 0.5) * 1.2, c = Math.cos(a), s = Math.sin(a); m.wx = (dx * c - dz * s) / l; m.wz = (dx * s + dz * c) / l; } // drift toward someone nearby
      else { const a = rng() * Math.PI * 2; m.wx = Math.sin(a); m.wz = Math.cos(a); }
    }
    if (m.wx || m.wz) { steer(m, m.pos.x + m.wx * 4, m.pos.z + m.wz * 4, m.def.walk, dt); if (m.hitWall && m.code === 0) m.wanderT = 0; }
    else { m.mx = 0; m.mz = 0; }
    if (m.mx || m.mz) faceToward(m, m.pos.x + m.mx, m.pos.z + m.mz, dt, 3);
  }
  function hurtPlayer(p, amount, fx, fy, fz) {
    if (p.me) { if (api.onHurtMe) api.onHurtMe(amount, new V3(fx, fy, fz)); }
    else send('hurtme', { a: amount, p: [r2(fx), r2(fy), r2(fz)] }, p.id);
  }
  function inReach(m, p) {
    const S = pScale(p), pr = 0.17 * S;
    if (hDist(m, p.head) > TUNE.zombieReach + pr) return false;
    const bottom = p.head.y - 1.2 * S, top = p.head.y + 0.15 * S;
    return m.pos.y < top && m.pos.y + m.def.h > bottom;
  }
  function zombie(m, dt) {
    const p = m.target;
    if (!p) { wander(m, dt); return; }
    const d = hDist(m, p.head);
    if (d > TUNE.zombieStop) chase(m, p, m.def.run, dt); else { m.mx = 0; m.mz = 0; }
    faceToward(m, p.head.x, p.head.z, dt);
    if (m.attackCD <= 0 && inReach(m, p)) {
      m.attackCD = TUNE.zombieEvery; m.attack = 1;
      hurtPlayer(p, TUNE.zombieHit, m.pos.x, m.pos.y + 1.2, m.pos.z);
    }
  }
  function skeleton(m, dt) {
    const p = m.target;
    if (!p) { wander(m, dt); m.aim = approach(m.aim, 0, dt * 2); return; }
    const d = hDist(m, p.head), ex = m.pos.x, ey = m.pos.y + m.def.eye, ez = m.pos.z, cy = chestY(p);
    m.losT = (m.losT || 0) - dt;
    if (m.losT <= 0) { m.losT = 0.25; m.los = sight(ex, ey, ez, p.head.x, cy, p.head.z); if (m.los) m.seenT = 0; }
    m.seenT = (m.seenT || 0) + dt; // time since it last saw the target (hysteresis: a flicker doesn't send it walking)
    const dx = (p.head.x - m.pos.x) / (d || 1), dz = (p.head.z - m.pos.z) / (d || 1);
    if (d > TUNE.skelMax || m.seenT > 1.2) chase(m, p, m.def.run, dt);
    else if (d < TUNE.skelMin) steer(m, m.pos.x - dx * 4, m.pos.z - dz * 4, m.def.run, dt);
    else {
      m.strafeT -= dt; if (m.strafeT <= 0 || m.hitWall) { m.strafe = -m.strafe; m.strafeT = 1 + rng() * 2; }
      steer(m, m.pos.x - dz * m.strafe * 3, m.pos.z + dx * m.strafe * 3, 1.3, dt);
    }
    faceToward(m, p.head.x, p.head.z, dt);
    m.shootCD -= dt;
    if (!m.los || d > 22) { m.aim = approach(m.aim, m.seenT < 1 ? m.aim : 0, dt * 2); if (m.shootCD < 0.15) m.shootCD = 0.15; return; }
    if (m.shootCD < 0.8) m.aim = approach(m.aim, 1, dt / 0.8);
    if (m.shootCD <= 0) { m.shootCD = TUNE.skelEvery * (0.85 + rng() * 0.3); m.aim = 0; shootAt(m, p); }
  }
  const _o = new V3(), _v = new V3();
  function shootAt(m, p) {
    const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
    _o.set(m.pos.x + fx * 0.45, m.pos.y + 1.45, m.pos.z + fz * 0.45);
    const tx = p.head.x - _o.x, tz = p.head.z - _o.z, D = Math.hypot(tx, tz) || 1e-3, H = chestY(p) - _o.y;
    const v = TUNE.arrowSpeed, g = TUNE.arrowG, disc = v ** 4 - g * (g * D * D + 2 * H * v * v);
    let th = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * D)) : Math.PI / 4;
    const sp = TUNE.arrowSpread, yaw = Math.atan2(tx, tz) + (rng() - 0.5) * 2 * sp; th += (rng() - 0.5) * 2 * sp;
    _v.set(Math.sin(yaw) * Math.cos(th) * v, Math.sin(th) * v, Math.cos(yaw) * Math.cos(th) * v);
    fireArrow(_o, _v, TUNE.arrowMin + Math.floor(rng() * (TUNE.arrowMax - TUNE.arrowMin + 1)));
  }

  // ---------------------------------------------------------------- arrows (host flies + hits; guests fly for the look)
  function makeArrowObj() { if (!models || !models.createArrow) return null; try { const o = models.createArrow(); if (o && scene) scene.add(o); return o; } catch (_) { return null; } }
  function fireArrow(pos, vel, dmg = 3, id = 0, remote = false) {
    const a = { id: id || nextArrow++, pos: new V3().copy(pos), vel: new V3().copy(vel), stuck: 0, age: 0, dmg, remote, obj: makeArrowObj(), gone: false };
    arrows.push(a); stats.shots++;
    localSound('bow_shoot', pos.x, pos.y, pos.z);
    if (!remote && isHost() && online()) send('arrow', { i: a.id, p: [r2(pos.x), r2(pos.y), r2(pos.z)], v: [r2(vel.x), r2(vel.y), r2(vel.z)] });
    placeArrow(a); return a;
  }
  function dropArrow(i) { const a = arrows[i]; if (a.obj) { if (a.obj.parent) a.obj.parent.remove(a.obj); if (typeof a.obj.dispose === 'function') { try { a.obj.dispose(); } catch (_) { /* gone */ } } a.obj = null; } arrows[i] = arrows[arrows.length - 1]; arrows.pop(); }
  const _look = new V3();
  function placeArrow(a) { if (!a.obj) return; a.obj.position.copy(a.pos); if (!a.stuck) { _look.copy(a.pos).add(a.vel); a.obj.lookAt(_look); } }
  function arrowHitsPlayer(x, y, z) {
    for (const p of players) {
      if (!p.alive || !p.head) continue; const S = pScale(p), pr = 0.17 * S + 0.08;
      const dx = x - p.head.x, dz = z - p.head.z;
      if (dx * dx + dz * dz < pr * pr && y < p.head.y + 0.15 * S && y > p.head.y - 1.2 * S) return p;
    }
    return null;
  }
  function updateArrows(dt, host) {
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i]; a.age += dt;
      if (a.stuck) { a.stuck -= dt; if (a.stuck <= 0) dropArrow(i); continue; }
      if (a.age > TUNE.arrowFly) { dropArrow(i); continue; }
      a.vel.y -= TUNE.arrowG * dt;
      const sp = a.vel.length(), len = sp * dt; if (len < 1e-6) continue;
      const dx = a.vel.x / sp, dy = a.vel.y / sp, dz = a.vel.z / sp;
      const tb = rayBlock(a.pos.x, a.pos.y, a.pos.z, dx, dy, dz, len);
      const travel = tb >= 0 ? tb : len;
      if (host) { // players along the way (sampled every 0.2 m)
        let hit = null; const n = Math.max(1, Math.ceil(travel / 0.2));
        for (let k = 1; k <= n && !hit; k++) { const t = travel * k / n; hit = arrowHitsPlayer(a.pos.x + dx * t, a.pos.y + dy * t, a.pos.z + dz * t); }
        if (hit) {
          hurtPlayer(hit, a.dmg, a.pos.x, a.pos.y, a.pos.z);
          localSound('arrow_hit', hit.head.x, chestY(hit), hit.head.z);
          if (online()) send('arrowgone', { i: a.id });
          dropArrow(i); continue;
        }
      }
      if (tb >= 0) {
        a.pos.set(a.pos.x + dx * (tb + 0.12), a.pos.y + dy * (tb + 0.12), a.pos.z + dz * (tb + 0.12)); // tip a little into the block
        a.stuck = TUNE.arrowStuck; a.cell = [HIT.x, HIT.y, HIT.z];
        localSound('arrow_hit', a.pos.x, a.pos.y, a.pos.z);
        placeArrow(a); continue;
      }
      a.pos.addScaledVector(a.vel, dt); placeArrow(a);
    }
    // a stuck arrow whose block was broken falls away
    for (let i = arrows.length - 1; i >= 0; i--) { const a = arrows[i]; if (a.stuck && a.cell && !SOLID[gb(a.cell[0], a.cell[1], a.cell[2])]) dropArrow(i); }
  }

  // ---------------------------------------------------------------- damage, death
  function kill(m) {
    if (m.dying) return; m.dying = true; m.dieT = 0; m.hp = 0; stats.killed++;
    m.mx = m.mz = 0;
    sound(m.kind + '_die', m.pos.x, m.pos.y + 1, m.pos.z);
    if (isHost()) {
      if (online()) send('mobdie', { i: m.id });
      const drop = api.onDrop, at = new V3(m.pos.x, m.pos.y + 0.8, m.pos.z);
      if (drop) {
        if (m.kind === 'zombie') { const n = Math.floor(rng() * 3); if (n) drop(ROT_SCRAP, n, at.clone()); }
        else { const b = Math.floor(rng() * 3), a = Math.floor(rng() * 3); if (b) drop(BONE, b, at.clone()); if (a) drop(ARROW, a, at.clone()); }
      }
    }
  }
  function applyDamage(m, amount, dir, exclude) {
    if (!m || m.dying || !(amount > 0)) return false;
    m.hp -= amount; m.hurt = 1;
    if (dir) {
      const l = Math.hypot(dir.x, dir.z);
      if (l > 1e-4) { m.vel.x += (dir.x / l) * TUNE.knock; m.vel.z += (dir.z / l) * TUNE.knock; }
      if (m.onGround || m.inWater) { m.vel.y = TUNE.knockUp; m.onGround = false; }
    }
    if (m.hp <= 0) kill(m); else sound(m.kind + '_hurt', m.pos.x, m.pos.y + 1.2, m.pos.z, exclude);
    return true;
  }
  function damage(idOrMob, amount, dir = null) {
    const m = typeof idOrMob === 'object' && idOrMob ? idOrMob : byId.get(idOrMob);
    if (!m || m.dying || !(amount > 0)) return false;
    if (isHost() && !m.remote) return applyDamage(m, amount, dir);
    // guest: flash + sound at once, the host decides
    m.hurt = 1; localSound(m.kind + '_hurt', m.pos.x, m.pos.y + 1.2, m.pos.z);
    send('mobhit', { i: m.id, a: amount, d: dir ? [r2(dir.x), r2(dir.y), r2(dir.z)] : null }, net && net.hostId ? net.hostId : undefined);
    return true;
  }
  const SL = { t0: 0, t1: 1 };
  function slab(o, d, lo, hi) {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let ta = (lo - o) / d, tb = (hi - o) / d; if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > SL.t0) SL.t0 = ta; if (tb < SL.t1) SL.t1 = tb; return SL.t0 <= SL.t1;
  }
  // segment a->b vs every living mob's box grown by radius; nearest along the segment
  function hitTest(a, b, radius = 0) {
    let best = null, bt = Infinity;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    for (const m of list) {
      if (m.dying) continue;
      const r = m.def.r + radius;
      SL.t0 = 0; SL.t1 = 1;
      if (slab(a.x, dx, m.pos.x - r, m.pos.x + r) && slab(a.y, dy, m.pos.y - radius, m.pos.y + m.def.h + radius) && slab(a.z, dz, m.pos.z - r, m.pos.z + r) && SL.t0 < bt) { bt = SL.t0; best = m; }
    }
    return best;
  }

  // ---------------------------------------------------------------- host step per mob
  function hostMob(m, dt) {
    m.t += dt; m.hurt = Math.max(0, m.hurt - dt * 3); m.attack = Math.max(0, m.attack - dt * 2); m.attackCD -= dt;
    if (m.dying) { m.dieT += dt; m.vel.x *= 0.9; m.vel.z *= 0.9; m.mx = m.mz = 0; if (world.isLoaded(m.pos.x, m.pos.z)) physics(m, dt); return m.dieT < TUNE.dieTime; }
    if (!world.isLoaded(m.pos.x, m.pos.z) || !world.isLoaded(m.pos.x + 2, m.pos.z + 2) || !world.isLoaded(m.pos.x - 2, m.pos.z - 2)) return true; // frozen at the edge of the loaded world
    if (m.target) m.target = findPlayer(m.targetId, m.target); // main builds new player objects every frame
    m.thinkT -= dt; if (m.thinkT <= 0) { m.thinkT = 0.5; pickTarget(m); }
    if (m.target && !m.target.alive) m.target = null;
    if (m.kind === 'zombie') zombie(m, dt); else skeleton(m, dt);
    physics(m, dt);
    // stuck: no progress while trying to move -> flip the side we go round
    m.stuckT += dt;
    if (m.stuckT > 1.5) { const moved = Math.hypot(m.pos.x - m.px, m.pos.z - m.pz); if (moved < 0.5 && (m.mx || m.mz)) { m.side = m.side ? -m.side : (rng() < 0.5 ? 1 : -1); m.steerT = 0; m.planT = 0; m.pathN = 0; } m.px = m.pos.x; m.pz = m.pos.z; m.stuckT = 0; }
    const hs = Math.hypot(m.vel.x, m.vel.z); m.walk = clamp(hs / 3.2, 0, 1); m.phase += hs * dt;
    // the sun: open sky by day burns (water puts it out)
    const day = world.timeOfDay < 0.5;
    if (day && !m.inWater && openSky(Math.floor(m.pos.x), Math.floor(m.pos.y + m.def.h - 0.1), Math.floor(m.pos.z))) {
      if (m.burn === 0) sound('mob_burn', m.pos.x, m.pos.y + 1, m.pos.z);
      m.burn = Math.min(1, m.burn + dt * 2); m.burnSndT -= dt; if (m.burnSndT <= 0) { m.burnSndT = 1.6; if (m.burn >= 1) sound('mob_burn', m.pos.x, m.pos.y + 1, m.pos.z); }
      m.hp -= (m.maxHp / TUNE.burnTime) * dt; if (m.hp <= 0) kill(m);
    } else m.burn = Math.max(0, m.burn - dt * 0.7);
    // head looks at the target
    if (m.target) {
      const p = m.target, want = Math.atan2(p.head.x - m.pos.x, p.head.z - m.pos.z);
      m.headYaw = clamp(angDiff(m.yaw, want), -0.9, 0.9); m.headPitch = clamp(Math.atan2(p.head.y - (m.pos.y + m.def.eye), hDist(m, p.head) || 1e-3), -0.8, 0.8);
    } else { m.headYaw *= 0.95; m.headPitch *= 0.95; }
    // now and then a groan / rattle near someone
    m.groanT -= dt;
    if (m.groanT <= 0) { m.groanT = 5 + rng() * 9; if (m.target || nearestPlayer(m) < 24) sound(m.kind === 'zombie' ? 'zombie_groan' : 'skeleton_rattle', m.pos.x, m.pos.y + 1.6, m.pos.z); }
    return true;
  }
  function findPlayer(id, old) { for (const p of players) if (p === old || (id != null && p.id === id)) return p; return null; }
  function nearest(m, R) { let b = null, bd = R; for (const p of players) { if (!p.alive || !p.head) continue; const d = Math.hypot(p.head.x - m.pos.x, p.head.z - m.pos.z); if (d < bd) { bd = d; b = p; } } return b; }
  function nearestPlayer(m) { let b = Infinity; for (const p of players) { if (!p.head) continue; const d = Math.hypot(p.head.x - m.pos.x, p.head.y - m.pos.y, p.head.z - m.pos.z); if (d < b) b = d; } return b; }
  function separate() {
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.dying || a.remote) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.dying || b.remote) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz, min = a.def.r + b.def.r;
        if (d2 >= min * min || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
        const d = Math.sqrt(d2) || 1e-3, push = (min - d) * 0.5, ux = d2 > 1e-8 ? dx / d : 1, uz = d2 > 1e-8 ? dz / d : 0;
        if (!boxHits(a.pos.x - ux * push, a.pos.y, a.pos.z - uz * push, a.def.r, a.def.h)) { a.pos.x -= ux * push; a.pos.z -= uz * push; }
        if (!boxHits(b.pos.x + ux * push, b.pos.y, b.pos.z + uz * push, b.def.r, b.def.h)) { b.pos.x += ux * push; b.pos.z += uz * push; }
      }
    }
  }

  // ---------------------------------------------------------------- sync
  function snapshot() {
    const out = [];
    for (const m of list) { if (m.dying) continue; out.push([m.id, m.k, r2(m.pos.x), r2(m.pos.y), r2(m.pos.z), r2(m.yaw), Math.ceil(m.hp), r2(m.walk), r2(m.attack), r2(m.aim), r2(m.burn), r2(m.hurt), r2(m.headYaw), r2(m.headPitch)]); }
    send('mobs', { m: out }); stats.snapshots++;
  }
  function onSnapshot(data) {
    if (isHost() || !data || !Array.isArray(data.m)) return;
    const t = clock(), seen = new Set();
    for (const e of data.m) {
      if (!Array.isArray(e) || e.length < 14) continue;
      const [id, k, x, y, z, yaw, hp, walk, attack, aim, burn, hurt, hy, hp2] = e; const kind = KINDS[k]; if (!kind || !Number.isFinite(x + y + z)) continue;
      seen.add(id);
      let m = byId.get(id);
      if (m && m.kind !== kind) { removeMob(m); m = null; }
      if (!m) { m = newMob(kind, x, y, z, id, true); m.samples[0].t = m.samples[1].t = t - TUNE.interp; m.samples[0].yaw = m.samples[1].yaw = yaw; m.yaw = yaw; }
      if (m.dying) continue;
      if (!m.remote) { m.remote = true; m.samples = [{ t, x, y, z, yaw }, { t, x, y, z, yaw }]; }
      const s0 = m.samples[0], s1 = m.samples[1];
      s0.t = s1.t; s0.x = s1.x; s0.y = s1.y; s0.z = s1.z; s0.yaw = s1.yaw;
      s1.t = t; s1.x = x; s1.y = y; s1.z = z; s1.yaw = yaw;
      m.hp = hp; m.walk = walk; m.attackSnap = attack; m.aim = aim; m.burn = burn; m.headYaw = hy; m.headPitch = hp2;
      if (hurt > m.hurt) m.hurt = hurt;
      if (attack > 0.9 && (m.attack || 0) < 0.5) m.attack = attack;
    }
    for (let i = list.length - 1; i >= 0; i--) { const m = list[i]; if (!seen.has(m.id) && !m.dying) removeMob(m); }
    for (const id of seen) if (Number.isFinite(id) && id >= nextId) nextId = id + 1;
  }
  function guestMob(m, dt) {
    m.t += dt; m.hurt = Math.max(0, m.hurt - dt * 3); m.attack = Math.max(0, (m.attack || 0) - dt * 2);
    if (m.dying) { m.dieT += dt; return m.dieT < TUNE.dieTime; }
    const s0 = m.samples[0], s1 = m.samples[1], rt = clock() - TUNE.interp;
    const span = s1.t - s0.t; let a = span > 1 ? (rt - s0.t) / span : 1; a = clamp(a, 0, 1.25);
    const px = m.pos.x, pz = m.pos.z;
    m.pos.set(s0.x + (s1.x - s0.x) * a, s0.y + (s1.y - s0.y) * a, s0.z + (s1.z - s0.z) * a);
    m.yaw = s0.yaw + angDiff(s0.yaw, s1.yaw) * Math.min(1, a);
    m.phase += Math.hypot(m.pos.x - px, m.pos.z - pz);
    m.groanT -= dt; // guests hear the host's groans (mobsnd); nothing to do here
    return true;
  }
  function onMessage(type, data, from) {
    if (!NET_TYPES.has(type) || disposed || !data) return;
    if (type === 'mobs') onSnapshot(data);
    else if (type === 'hurtme') { const a = +data.a, p = Array.isArray(data.p) ? data.p : null; if (a > 0 && a < 40 && api.onHurtMe) api.onHurtMe(a, p ? new V3(+p[0] || 0, +p[1] || 0, +p[2] || 0) : null); }
    else if (type === 'mobhit') { if (!isHost()) return; const m = byId.get(data.i); const d = Array.isArray(data.d) ? new V3(+data.d[0] || 0, +data.d[1] || 0, +data.d[2] || 0) : null; if (m && !m.remote) applyDamage(m, clamp(+data.a || 0, 0, 40), d, from); }
    else if (type === 'mobdie') { if (isHost()) return; const m = byId.get(data.i); if (m && !m.dying) { m.dying = true; m.dieT = 0; m.hp = 0; } }
    else if (type === 'mobsnd') { if (data.x && net && net.me && data.x === net.me.id) return; const name = SOUNDS[data.n], p = data.p; if (name && Array.isArray(p)) localSound(name, +p[0] || 0, +p[1] || 0, +p[2] || 0); }
    else if (type === 'arrow') { if (isHost()) return; const p = data.p, v = data.v; if (!Array.isArray(p) || !Array.isArray(v)) return; _o.set(+p[0], +p[1], +p[2]); _v.set(+v[0], +v[1], +v[2]); if (Number.isFinite(_o.x + _o.y + _o.z + _v.x + _v.y + _v.z)) fireArrow(_o, _v, 0, data.i, true); }
    else if (type === 'arrowgone') { for (let i = arrows.length - 1; i >= 0; i--) if (arrows[i].id === data.i && arrows[i].remote) dropArrow(i); }
  }
  function onHost(host) {
    if (host === wasHost) return; wasHost = host;
    if (host) { // take over: the last positions we were shown become the simulation
      for (const m of list) { if (!m.remote) continue; m.remote = false; m.samples = null; m.vel.set(0, 0, 0); m.onGround = false; m.thinkT = 0; m.target = null; nextId = Math.max(nextId, m.id + 1); }
      for (const a of arrows) a.remote = false;
    } else { // joined someone: their mobs are the world's
      for (let i = list.length - 1; i >= 0; i--) removeMob(list[i]);
      for (let i = arrows.length - 1; i >= 0; i--) dropArrow(i);
    }
  }
  const offs = [];
  if (net && net.on) { offs.push(net.on('message', onMessage)); offs.push(net.on('host', (h) => onHost(!!h))); }

  // ---------------------------------------------------------------- frame
  function draw(m) {
    const r = m.rig; if (!r) return;
    if (r.object) { r.object.position.copy(m.pos); r.object.rotation.y = m.yaw; }
    const p = m.pose; p.t = m.t; p.walk = m.walk; p.attack = m.attack; p.aim = m.aim; p.hurt = m.hurt; p.burn = m.burn; p.phase = m.phase;
    p.dead = m.dying ? Math.min(1, m.dieT / TUNE.dieTime) : 0; p.headYaw = m.headYaw; p.headPitch = m.headPitch;
    if (r.setPose) r.setPose(p);
  }
  function update(dt) {
    if (disposed || !world || world.disposed) return;
    const t0 = clock();
    dt = clamp(+dt || 0, 0, 0.1);
    const host = isHost(); if (host !== wasHost) onHost(host);
    players = getPlayers() || []; planBudget = 1;
    if (host) {
      spawning(dt); despawning(dt);
      for (let i = list.length - 1; i >= 0; i--) { const m = list[i]; if (!hostMob(m, dt)) removeMob(m); }
      separate();
      snapT -= dt; if (snapT <= 0) { snapT = TUNE.snapEvery; if (online()) snapshot(); }
    } else {
      for (let i = list.length - 1; i >= 0; i--) { const m = list[i]; if (!guestMob(m, dt)) removeMob(m); }
    }
    updateArrows(dt, host);
    for (const m of list) draw(m);
    stats.mobs = list.length; stats.arrows = arrows.length; stats.ms = clock() - t0;
  }
  function clear() { for (let i = list.length - 1; i >= 0; i--) removeMob(list[i]); for (let i = arrows.length - 1; i >= 0; i--) dropArrow(i); }
  function dispose() {
    if (disposed) return; clear(); disposed = true;
    for (const f of offs) { try { f && f(); } catch (_) { /* gone */ } }
    if (world.onChange) world.onChange.delete(onEdit); cols.clear();
  }
  Object.assign(api, {
    update, hitTest, damage, spawn: (kind, pos) => (isHost() ? spawn(kind, pos) : null), fireArrow: (pos, vel, dmg = 3) => fireArrow(pos, vel, dmg), clear, dispose,
    openSky: (x, y, z) => openSky(Math.floor(x), Math.floor(y), Math.floor(z)), isDark: (x, y, z) => dark(Math.floor(x), Math.floor(y), Math.floor(z)),
    sight: (a, b) => sight(a.x, a.y, a.z, b.x, b.y, b.z),
  });
  Object.defineProperty(api, 'isHost', { get: isHost, enumerable: true });
  // onDrop / onHurtMe may be set later by main: api.onDrop = fn
  return api;
}
