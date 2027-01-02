// animals.js - BLOCKBOUND farm animals (update 6): sheep, cows, pigs, chickens, rabbits and goats. Logic, saving and sync;
// the look is animalmodels.js (B). Same pattern as mobs.js: the host (or you alone) simulates, guests in a code draw what
// the host sends and send their hits / shears / feeding to the host.
//
//   const animals = createAnimals({ scene, world, models, net, audio, getPlayers, onDrop, seed, now, persist })
//     models      createAnimalModels({ scene }) -> { create(kind) -> rig }. rig { object, height, radius, setPose(p),
//                 setSheared(bool), setBaby(bool), dispose() }; rig.object is placed with its feet at the animal's position,
//                 rotation.y = yaw (yaw 0 faces +Z). p = { t, walk, run, eat, hurt, dead, headYaw, headPitch }.
//     net         net.js or null. Message types: animals, animaldie, animalsnd, animalhit, animaluse, animalhatch,
//                 animalheld, animalmerge, animalmerged.
//     getPlayers  () -> [{ id, head: Vector3, scale, me, alive, held? }] (the same list main gives mobs.js). Animals follow
//                 a player holding their food; your own held item comes from animals.setHeld(id) (gameplay calls it),
//                 friends send theirs to the host.
//     onDrop      (itemId, count, pos: Vector3) on the host: what an animal leaves (gameplay.dropItem shares it).
//     persist     { load() -> data | null, save(data) }; default: the world's own store (world.store meta 'animals', saved
//                 with the world's edits every few seconds). Every player keeps a copy, as with the world itself.
//   animals.update(dt)                  every frame
//   animals.isHost                      this copy simulates
//   animals.hitTest(a, b, radius)       -> animal | null (segment vs boxes grown by radius; same as mobs.hitTest)
//   animals.at(point, radius)           -> the nearest animal whose box grown by radius holds the point, or null
//   animals.damage(idOrAnimal, amount, dir) -> true if it landed (host: hp, knockback, panic, death + drops)
//   animals.shear(a) -> true when a sheared sheep gives 1-3 wool   animals.canShear(a)
//   animals.canMilk(a) -> true for an adult cow or goat (the bucket swap is gameplay's)
//   animals.feed(a, itemId) -> true if the animal took the food (adults fall in love, babies grow a little faster)
//   animals.likes(a, itemId)            that food is what this kind eats / follows
//   animals.hatch(pos, n = 1)           a thrown egg hatched: n baby chicks (a guest asks the host)
//   animals.setHeld(itemId)             what you hold (animals 8 m away follow their food)
//   animals.spawn(kind, pos, { baby, u }) -> animal (host; tests and debug)   animals.populate(cx, cz)   animals.save()
//   animals.list  animals.stats  animals.dispose()
// Rules (the genre's standard): chunk groups of 2-4 in fitting biomes the first time a chunk is near a player (the same
// animals on every copy of a code world: their ids come from the world seed), a slow top-up by day when few are around,
// cap 16 near a player. They wander, graze, flee when hit, follow their food within 8 m, breed (two adults fed -> a baby
// after a moment, parents wait 5 min), babies grow up in 10 min. Sheared sheep grow their wool back by eating grass
// (the grass under them turns to dirt). Chickens lay an egg every 5-10 min. Drops: sheep 1 wool (unless sheared) + 1-2 raw
// mutton, cow 0-2 leather + 1-3 raw beef, chicken 0-2 feathers + 1 raw chicken, pig 1-3 raw pork, rabbit 0-1 rabbit hide +
// 0-1 raw rabbit, goat nothing; babies drop nothing.
import * as THREE from 'three';
import { B, AIR, UNLOADED, SOLID, LIQUID, CROSS } from './blocks.js';

const V3 = THREE.Vector3;
export const KINDS = ['sheep', 'cow', 'pig', 'chicken', 'rabbit', 'goat'];
export const ITEM = { STRING: 281, FEATHER: 282, LEATHER: 283, EGG: 285, SEEDS: 286, WHEAT: 287, CARROT: 288, RAW_BEEF: 290, RAW_PORK: 292, RAW_CHICKEN: 294, RAW_MUTTON: 296, RAW_RABBIT: 298, RABBIT_HIDE: 300, BUCKET: 301, MILK_BUCKET: 302, SHEARS: 303 };
const WOOL = B.WOOL !== undefined ? B.WOOL : 45;
// hp, box (h tall, r half-width; babies are smaller), speeds in m/s, the food they follow and breed with
export const ANIMAL = {
  sheep: { hp: 8, h: 1.3, r: 0.45, walk: 1.1, run: 3.0, food: [ITEM.WHEAT], grazes: true },
  cow: { hp: 10, h: 1.4, r: 0.45, walk: 1.0, run: 2.8, food: [ITEM.WHEAT], grazes: true, milk: true },
  pig: { hp: 10, h: 0.9, r: 0.45, walk: 1.0, run: 2.9, food: [ITEM.CARROT] },
  chicken: { hp: 4, h: 0.7, r: 0.22, walk: 0.9, run: 2.8, food: [ITEM.SEEDS] },
  rabbit: { hp: 3, h: 0.5, r: 0.2, walk: 1.8, run: 4.4, food: [ITEM.CARROT, B.BLOOM_GOLD] },
  goat: { hp: 10, h: 1.3, r: 0.42, walk: 1.1, run: 3.2, food: [ITEM.WHEAT], grazes: true, milk: true },
};
export const AN = {
  popChance: 0.12, popR: 72, popPerTick: 6, capNear: 16, nearR: 48,
  topUpEvery: 20, topUpBelow: 4, topUpMin: 24, topUpMax: 48,
  simR: 64, drawR: 80, rigR: 96, snapR: 72, snapEvery: 0.15, interp: 150,
  follow: 8, stopAt: 1.4, loveTime: 30, breedCD: 300, mateR: 8, babyTime: 600, babyDelay: 1.2, babyFeed: 0.1, babyScale: 0.55,
  panic: 5, knock: 5, knockUp: 4, gravity: 22, jumpV: 7.4, hopV: 4.4, maxDrop: 2, chickenFall: 2.2,
  eggMin: 300, eggMax: 600, grazeMin: 20, grazeMax: 60, grazeShearMin: 8, grazeShearMax: 24, grazeTime: 2, grazeGrow: 60,
  rigsPerFrame: 3, sayMin: 12, sayMax: 32, hearR: 24, dieTime: 1.0, saveEvery: 5, deadKeep: 4000, hatch: 1 / 8, hatchFour: 1 / 32, tickT: 1,
};
// biome -> [kind, weight]; where each kind may stand
const SPAWN = {
  plains: [['sheep', 12], ['cow', 8], ['pig', 10], ['chicken', 10]],
  forest: [['sheep', 10], ['cow', 8], ['pig', 10], ['chicken', 10], ['rabbit', 4]],
  snow: [['rabbit', 6], ['goat', 4]],
  desert: [['rabbit', 3]],
  mountains: [['goat', 8]],
};
const GROUND = {
  sheep: [B.GRASS], cow: [B.GRASS], pig: [B.GRASS], chicken: [B.GRASS],
  rabbit: [B.GRASS, B.SNOW_GRASS, B.SNOW, B.SAND], goat: [B.STONE, B.SNOW, B.SNOW_GRASS, B.GRASS],
};
const PLANTISH = new Uint8Array(256); for (const id of [B.OAK_LEAVES, B.PINE_LEAVES, B.OAK_LOG, B.PINE_LOG, B.CACTUS]) PLANTISH[id] = 1;
const NET_TYPES = new Set(['animals', 'animaldie', 'animalsnd', 'animalhit', 'animaluse', 'animalhatch', 'animalheld', 'animalmerge', 'animalmerged']);
const SOUNDS = []; for (const k of KINDS) SOUNDS.push(k + '_say', k + '_hurt'); SOUNDS.push('animal_die', 'egg_pop', 'shear');
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function chunkSeed(seed, cx, cz) { let h = (seed | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (cx | 0), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13) ^ (cz | 0) * 0x27d4eb2f, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; }

// What an animal leaves behind: [[itemId, count], ...] (standard table; babies leave nothing).
export function animalDrops(kind, { baby = false, sheared = false } = {}, rand = Math.random) {
  if (baby) return [];
  const n = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1)), out = [];
  const add = (id, c) => { if (c > 0) out.push([id, c]); };
  if (kind === 'sheep') { if (!sheared) add(WOOL, 1); add(ITEM.RAW_MUTTON, n(1, 2)); }
  else if (kind === 'cow') { add(ITEM.LEATHER, n(0, 2)); add(ITEM.RAW_BEEF, n(1, 3)); }
  else if (kind === 'chicken') { add(ITEM.FEATHER, n(0, 2)); add(ITEM.RAW_CHICKEN, 1); }
  else if (kind === 'pig') add(ITEM.RAW_PORK, n(1, 3));
  else if (kind === 'rabbit') { add(ITEM.RABBIT_HIDE, n(0, 1)); add(ITEM.RAW_RABBIT, n(0, 1)); }
  return out;
}
export const likesFood = (kind, itemId) => !!(ANIMAL[kind] && ANIMAL[kind].food.includes(itemId));

export function createAnimals({ scene = null, world, models = null, net = null, audio = null, getPlayers = () => [], onDrop = null, seed = 0, now = null, persist: givenPersist = null } = {}) {
  const rng = mulberry((seed || (world && world.seed) || 1) ^ 0xa11e);
  const worldSeed = (world && world.seed) | 0;
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const gb = (x, y, z) => world.getBlock(x, y, z);
  const list = [], byU = new Map(), dead = new Map(), pop = new Set(), held = new Map(), pending = [];
  const stats = { animals: 0, simulated: 0, drawn: 0, spawned: 0, populated: 0, killed: 0, bred: 0, born: 0, eggs: 0, sheared: 0, snapshots: 0, merges: 0, ms: 0 };
  const api = { list, stats, onDrop };
  let disposed = false, wasHost = isHost(), players = [], snapT = 0, tickT = 0, topUpT = AN.topUpEvery * 0.5, saveT = AN.saveEvery, myHeld = 0, heldSentT = 0, heldSent = -1, mergedWith = null, seq = 0;
  const salt = Math.random().toString(36).slice(2, 6);
  function isHost() { return !net || net.isHost !== false; }
  const online = () => !!(net && net.state === 'online' && net.peers && net.peers.size > 0);
  const send = (type, data, to) => { if (!net) return; try { to ? net.send(type, data, to) : net.send(type, data); } catch (e) { console.warn('animals send', type, e && e.message); } };
  const hostId = () => (net && net.hostId ? net.hostId : undefined);
  const persist = givenPersist || (world && world.store && typeof world.store.setMeta === 'function'
    ? { load: () => world.store.meta && world.store.meta.animals, save: (o) => world.store.setMeta('animals', o) } : null);

  // ---------------------------------------------------------------- sounds
  const sfx = new V3();
  const localSound = (name, x, y, z, gain = 1) => { if (audio && audio.play) { sfx.set(x, y, z); try { audio.play(name, { pos: sfx, gain }); } catch (_) { /* no sound */ } } };
  function sound(name, x, y, z, gain = 1) { localSound(name, x, y, z, gain); if (isHost() && online()) send('animalsnd', { n: SOUNDS.indexOf(name), p: [r2(x), r2(y), r2(z)], g: r2(gain) }); }

  // ---------------------------------------------------------------- hearts (love), drawn only where there is a DOM
  let heartTex = null; const hearts = [];
  function heartTexture() {
    if (heartTex !== null || typeof document === 'undefined') return heartTex;
    try {
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
      g.beginPath(); g.moveTo(32, 20); g.bezierCurveTo(26, 6, 4, 8, 7, 28); g.bezierCurveTo(9, 40, 24, 50, 32, 58); g.bezierCurveTo(40, 50, 55, 40, 57, 28); g.bezierCurveTo(60, 8, 38, 6, 32, 20); g.closePath();
      g.fillStyle = '#d2572b'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#1d1a16'; g.stroke(); g.fillStyle = '#ffd7b8'; g.fillRect(17, 18, 7, 5);
      heartTex = new THREE.CanvasTexture(c); heartTex.colorSpace = THREE.SRGBColorSpace;
    } catch (_) { heartTex = false; }
    return heartTex;
  }
  function heart(x, y, z) {
    const tex = heartTexture(); if (!tex || !scene) return;
    let h = hearts.find((q) => q.life <= 0);
    if (!h) { if (hearts.length >= 24) return; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.setScalar(0.32); scene.add(s); h = { s, life: 0 }; hearts.push(h); }
    h.life = 1.3; h.s.visible = true; h.s.position.set(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4); h.s.material.opacity = 1;
  }
  function heartsFrame(dt) { for (const h of hearts) { if (h.life <= 0) continue; h.life -= dt; h.s.position.y += dt * 0.7; h.s.material.opacity = clamp(h.life / 0.5, 0, 1); if (h.life <= 0) h.s.visible = false; } }

  // ---------------------------------------------------------------- animals
  const sizeOf = (a) => (a.age > 0 ? AN.babyScale : 1);
  const boxR = (a) => a.def.r * (a.age > 0 ? 0.6 : 1), boxH = (a) => a.def.h * (a.age > 0 ? AN.babyScale : 1);
  function newAnimal(kind, x, y, z, u, { baby = false, remote = false } = {}) {
    const def = ANIMAL[kind]; if (!def) return null;
    const a = {
      u, id: u, kind, k: KINDS.indexOf(kind), def, pos: new V3(x, y, z), vel: new V3(), yaw: rng() * Math.PI * 2, hp: def.hp, maxHp: def.hp,
      age: baby ? AN.babyTime : 0, sheared: false, eggT: AN.eggMin + rng() * (AN.eggMax - AN.eggMin), breedCD: 0, love: 0, panic: 0, fx: x, fz: z,
      t: Date.now(), remote, hidden: false, dying: false, dieT: 0, onGround: false, inWater: false, hitWall: false, mx: 0, mz: 0,
      wanderT: rng() * 3, wx: 0, wz: 0, grazeT: AN.grazeMin + rng() * (AN.grazeMax - AN.grazeMin), eat: 0, eatT: 0, hurt: 0, walk: 0, run: 0,
      sayT: AN.sayMin + rng() * (AN.sayMax - AN.sayMin), headYaw: 0, headPitch: 0, hopT: 0, heartT: 0, followId: null, simT: 0,
      rig: null, rigBaby: null, rigSheared: null, samples: remote ? [{ t: 0, x, y, z, yaw: 0 }, { t: 0, x, y, z, yaw: 0 }] : null,
      pose: { t: 0, walk: 0, run: 0, eat: 0, hurt: 0, dead: 0, headYaw: 0, headPitch: 0 }, t0: rng() * 10,
    };
    list.push(a); byU.set(u, a); return a;
  }
  function dropRig(a) { if (!a.rig) return; try { if (a.rig.object && a.rig.object.parent) a.rig.object.parent.remove(a.rig.object); a.rig.dispose && a.rig.dispose(); } catch (_) { /* gone */ } a.rig = null; a.rigBaby = a.rigSheared = null; }
  function removeAnimal(a) { const i = list.indexOf(a); if (i >= 0) { list[i] = list[list.length - 1]; list.pop(); } byU.delete(a.u); dropRig(a); }
  function tombstone(u, t = Date.now()) { const o = dead.get(u); if (o === undefined || o < t) dead.set(u, t); if (dead.size > AN.deadKeep) { const k = dead.keys().next().value; dead.delete(k); } }
  const newU = (p) => p + Date.now().toString(36).slice(-5) + salt + (seq++).toString(36);
  function spawn(kind, pos, { baby = false, u = null } = {}) {
    if (!ANIMAL[kind] || !pos) return null; u = u || newU('r'); if (byU.has(u)) return byU.get(u);
    const a = newAnimal(kind, pos.x, pos.y, pos.z, u, { baby }); if (a) { a.onGround = true; stats.spawned++; } return a;
  }

  // ---------------------------------------------------------------- spawning (host)
  function groundSpot(x, z, kind) {
    if (!world.isLoaded(x, z)) return null;
    let y = world.surfaceY(x, z); if (y < 1) return null;
    while (y > 1 && PLANTISH[gb(x, y, z)]) y--;
    const g = gb(x, y, z); if (!GROUND[kind].includes(g)) return null;
    const a = gb(x, y + 1, z), b = gb(x, y + 2, z);
    if (SOLID[a] || SOLID[b] || LIQUID[a] || LIQUID[b] || a === UNLOADED) return null;
    return new V3(x + 0.5, y + 1, z + 0.5);
  }
  function nearCount(x, z, R) { let n = 0; const R2 = R * R; for (const a of list) { if (a.dying) continue; const dx = a.pos.x - x, dz = a.pos.z - z; if (dx * dx + dz * dz < R2) n++; } return n; }
  function pick(table, r) { let sum = 0; for (const [, w] of table) sum += w; let v = r * sum; for (const [k, w] of table) { v -= w; if (v < 0) return k; } return table[table.length - 1][0]; }
  function nearNonDesert(x, z) { for (const [dx, dz] of [[32, 0], [-32, 0], [0, 32], [0, -32]]) { let b = 'desert'; try { b = world.biomeAt(x + dx, z + dz); } catch (_) { /* */ } if (b !== 'desert') return true; } return false; }
  const biomeAt = (x, z) => { try { return world.biomeAt ? world.biomeAt(x, z) : 'plains'; } catch (_) { return 'plains'; } };
  // The animals a chunk starts with: the same on every copy of the world (ids and places come from the seed).
  function populate(cx, cz) {
    const key = cx + ',' + cz; if (pop.has(key)) return 0; pop.add(key); stats.populated++;
    const R = mulberry(chunkSeed(worldSeed, cx, cz));
    if (R() >= AN.popChance) return 0;
    const x = cx * 16 + Math.floor(R() * 16), z = cz * 16 + Math.floor(R() * 16), kr = R(), n = 2 + Math.floor(R() * 3);
    const offs = []; for (let k = 0; k < 4; k++) offs.push([Math.floor(R() * 7) - 3, Math.floor(R() * 7) - 3]); // always drawn: every copy stays in step
    const table = SPAWN[biomeAt(x, z)]; if (!table) return 0;
    const kind = pick(table, kr);
    if (kind === 'rabbit' && biomeAt(x, z) === 'desert' && !nearNonDesert(x, z)) return 0;
    if (nearCount(x, z, AN.nearR) >= AN.capNear) return 0;
    let made = 0;
    for (let k = 0; k < n; k++) {
      const u = 'g' + cx + '.' + cz + '.' + k; if (byU.has(u) || dead.has(u)) continue;
      const p = groundSpot(x + offs[k][0], z + offs[k][1], kind); if (!p) continue;
      if (spawn(kind, p, { u })) made++;
    }
    return made;
  }
  function populating() {
    let budget = AN.popPerTick; const R = AN.popR, CR = Math.ceil(R / 16);
    for (const p of players) {
      if (!p.head) continue; const pcx = Math.floor(p.head.x / 16), pcz = Math.floor(p.head.z / 16);
      for (let dz = -CR; dz <= CR && budget > 0; dz++) for (let dx = -CR; dx <= CR && budget > 0; dx++) {
        const cx = pcx + dx, cz = pcz + dz; if (pop.has(cx + ',' + cz)) continue;
        const mx = cx * 16 + 8 - p.head.x, mz = cz * 16 + 8 - p.head.z; if (mx * mx + mz * mz > R * R) continue;
        if (!world.isLoaded(cx * 16, cz * 16) || !world.isLoaded(cx * 16 + 15, cz * 16 + 15)) continue;
        populate(cx, cz); budget--;
      }
    }
  }
  // A few more by day when hardly any are around a player (everything was eaten).
  function topUp(dt) {
    topUpT -= dt; if (topUpT > 0) return; topUpT = AN.topUpEvery;
    if (!(world.timeOfDay < 0.5)) return;
    for (const p of players) {
      if (!p.head || nearCount(p.head.x, p.head.z, AN.simR) >= AN.topUpBelow) continue;
      for (let tries = 0; tries < 4; tries++) {
        const ang = rng() * Math.PI * 2, d = AN.topUpMin + rng() * (AN.topUpMax - AN.topUpMin), x = Math.floor(p.head.x + Math.cos(ang) * d), z = Math.floor(p.head.z + Math.sin(ang) * d);
        const table = SPAWN[biomeAt(x, z)]; if (!table || !world.isLoaded(x, z)) continue;
        const kind = pick(table, rng()), n = 2 + Math.floor(rng() * 2); let made = 0;
        for (let k = 0; k < n; k++) { const q = groundSpot(x + Math.floor(rng() * 5) - 2, z + Math.floor(rng() * 5) - 2, kind); if (q && spawn(kind, q)) made++; }
        if (made) break;
      }
    }
  }

  // ---------------------------------------------------------------- voxel physics (host)
  function boxHits(x, y, z, r, h) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r - 1e-4), y0 = Math.floor(y + 1e-4), y1 = Math.floor(y + h - 1e-4), z0 = Math.floor(z - r), z1 = Math.floor(z + r - 1e-4);
    for (let yy = y0; yy <= y1; yy++) for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) if (SOLID[gb(xx, yy, zz)]) return true;
    return false;
  }
  function moveAxis(a, axis, delta) {
    const r = boxR(a), h = boxH(a), p = a.pos;
    const fix = (cur, c) => (delta > 0 ? (c > cur ? Math.min(c, cur + delta) : cur) : (c < cur ? Math.max(c, cur + delta) : cur));
    if (axis === 0) { if (!boxHits(p.x + delta, p.y, p.z, r, h)) { p.x += delta; return false; } p.x = fix(p.x, delta > 0 ? Math.floor(p.x + r + delta) - r - 1e-3 : Math.floor(p.x - r + delta) + 1 + r + 1e-3); a.vel.x = 0; return true; }
    if (axis === 2) { if (!boxHits(p.x, p.y, p.z + delta, r, h)) { p.z += delta; return false; } p.z = fix(p.z, delta > 0 ? Math.floor(p.z + r + delta) - r - 1e-3 : Math.floor(p.z - r + delta) + 1 + r + 1e-3); a.vel.z = 0; return true; }
    if (!boxHits(p.x, p.y + delta, p.z, r, h)) { p.y += delta; return false; }
    if (delta < 0) { p.y = fix(p.y, Math.floor(p.y + delta) + 1); a.onGround = true; } else p.y = fix(p.y, Math.floor(p.y + h + delta) - h - 1e-3);
    a.vel.y = 0; return true;
  }
  function physics(a, dt) {
    const p = a.pos, v = a.vel;
    a.inWater = LIQUID[gb(Math.floor(p.x), Math.floor(p.y + 0.3), Math.floor(p.z))] === 1;
    if (boxHits(p.x, p.y, p.z, boxR(a) * 0.8, boxH(a) * 0.9)) { if (!boxHits(p.x, Math.floor(p.y) + 1, p.z, boxR(a) * 0.8, boxH(a))) p.y = Math.floor(p.y) + 1; else p.y += dt * 2; v.set(0, 0, 0); }
    const acc = (a.onGround ? 14 : 3) * dt, wmul = a.inWater ? 0.5 : 1;
    v.x = approach(v.x, a.mx * wmul, acc); v.z = approach(v.z, a.mz * wmul, acc);
    if (a.inWater) { v.y = approach(v.y, 1.6, 10 * dt); if (a.hitWall && (a.mx || a.mz)) v.y = Math.max(v.y, 4.5); a.jump = 0; } // float and climb out at the bank
    else { v.y -= AN.gravity * dt; if (a.jump && a.onGround) { v.y = a.jump; a.onGround = false; } a.jump = 0; if (a.kind === 'chicken' && v.y < -AN.chickenFall) v.y = -AN.chickenFall; }
    if (v.y < -40) v.y = -40;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) * dt / 0.3)), sdt = dt / steps;
    a.hitWall = false; const wasGround = a.onGround; a.onGround = false;
    for (let s = 0; s < steps; s++) { moveAxis(a, 1, v.y * sdt); if (v.x && moveAxis(a, 0, v.x * sdt)) a.hitWall = true; if (v.z && moveAxis(a, 2, v.z * sdt)) a.hitWall = true; }
    if (!a.onGround && wasGround && v.y <= 0 && boxHits(p.x, p.y - 0.05, p.z, boxR(a), 0.05)) a.onGround = true;
    if (p.y < -10) p.y = -10;
  }
  // What lies ahead in (dx, dz): 0 blocked / a drop too deep / water (unless fleeing), 1 walk, 2 a step up.
  function ahead(a, dx, dz, brave) {
    const fy = Math.floor(a.pos.y + 0.05), reach = boxR(a) + 0.45, cx = Math.floor(a.pos.x + dx * reach), cz = Math.floor(a.pos.z + dz * reach);
    const a0 = gb(cx, fy, cz), a1 = gb(cx, fy + 1, cz);
    if (a0 === UNLOADED || a1 === UNLOADED) return 0;
    if (!SOLID[a0]) {
      if (LIQUID[a0] && !brave && !a.inWater) return 0;
      if (boxH(a) > 1 && SOLID[a1]) return 0;
      let d = 0; while (d <= AN.maxDrop + (brave ? 1 : 0)) { const id = gb(cx, fy - 1 - d, cz); if (SOLID[id] || LIQUID[id]) break; d++; }
      if (d > AN.maxDrop + (brave ? 1 : 0)) return 0;
      if (!brave && LIQUID[gb(cx, fy - 1 - d, cz)] && !a.inWater) return 0;
      return 1;
    }
    if (!SOLID[a1] && !SOLID[gb(cx, fy + 2, cz)] && !SOLID[gb(Math.floor(a.pos.x), fy + 2, Math.floor(a.pos.z))]) return 2;
    return 0;
  }
  const TURNS = [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2];
  function steer(a, dx, dz, speed, brave = false) {
    const l = Math.hypot(dx, dz); if (l < 1e-4 || speed <= 0) { a.mx = a.mz = 0; return false; }
    dx /= l; dz /= l;
    for (const t of TURNS) {
      const c = Math.cos(t), s = Math.sin(t), ex = dx * c - dz * s, ez = dx * s + dz * c, w = ahead(a, ex, ez, brave);
      if (w) { a.mx = ex * speed; a.mz = ez * speed; if (w === 2 && a.onGround && (a.hitWall || Math.abs(t) < 0.1)) a.jump = AN.jumpV; return true; }
    }
    a.mx = a.mz = 0; return false;
  }
  function faceToward(a, dx, dz, dt, rate = 5) { if (Math.abs(dx) + Math.abs(dz) < 1e-4) return; const want = Math.atan2(dx, dz); a.yaw += clamp(angDiff(a.yaw, want), -rate * dt, rate * dt); }

  // ---------------------------------------------------------------- behaviour (host)
  const heldOf = (p) => (p.me ? myHeld : typeof p.held === 'number' ? p.held : held.get(p.id) || 0);
  function tempter(a) {
    let best = null, bd = AN.follow;
    for (const p of players) {
      if (!p.alive || !p.head || !likesFood(a.kind, heldOf(p))) continue;
      const d = Math.hypot(p.head.x - a.pos.x, p.head.z - a.pos.z); if (d < bd && Math.abs(p.head.y - a.pos.y) < 6 * (p.scale || 1)) { bd = d; best = p; }
    }
    return best;
  }
  function mateFor(a) {
    let best = null, bd = AN.mateR;
    for (const b of list) { if (b === a || b.kind !== a.kind || b.dying || b.age > 0 || b.love <= 0 || b.remote || b.hidden) continue; const d = a.pos.distanceTo(b.pos); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  function breed(a, b) {
    a.love = b.love = 0; a.breedCD = b.breedCD = AN.breedCD; stats.bred++;
    pending.push({ kind: a.kind, at: new V3().addVectors(a.pos, b.pos).multiplyScalar(0.5), t: AN.babyDelay });
    for (let i = 0; i < 5; i++) heart(a.pos.x, a.pos.y + boxH(a) + 0.2, a.pos.z);
  }
  function births(dt) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const q = pending[i]; q.t -= dt; if (q.t > 0) continue; pending.splice(i, 1);
      const x = Math.floor(q.at.x), z = Math.floor(q.at.z); let y = Math.floor(q.at.y + 0.05);
      if (SOLID[gb(x, y, z)]) y++;
      const b = spawn(q.kind, new V3(q.at.x, y, q.at.z), { baby: true }); if (b) { stats.born++; sound(q.kind + '_say', b.pos.x, b.pos.y + 0.4, b.pos.z, 0.8); }
    }
  }
  const nearestPlayerDist = (a) => { let b = Infinity; for (const p of players) { if (!p.head) continue; const d = Math.hypot(p.head.x - a.pos.x, p.head.y - a.pos.y, p.head.z - a.pos.z); if (d < b) b = d; } return b; };
  function graze(a, dt) {
    if (a.eatT > 0) {
      a.eatT -= dt; a.mx = a.mz = 0; a.eat = approach(a.eat, 1, dt * 3);
      if (a.eatT <= 0) { // done: a sheep takes the tall grass it stands in, or the grass under it (it turns to dirt)
        const x = Math.floor(a.pos.x), y = Math.floor(a.pos.y + 0.05), z = Math.floor(a.pos.z);
        if (a.kind === 'sheep') {
          let ate = false;
          if (gb(x, y, z) === B.TALL_GRASS) { world.setBlock(x, y, z, AIR); ate = true; }
          else if (gb(x, y - 1, z) === B.GRASS) { world.setBlock(x, y - 1, z, B.DIRT); ate = true; }
          if (ate) { if (a.sheared) { a.sheared = false; a.t = Date.now(); } if (a.age > 0) a.age = Math.max(0, a.age - AN.grazeGrow); }
        }
        a.grazeT = a.kind === 'sheep' && a.sheared ? AN.grazeShearMin + rng() * (AN.grazeShearMax - AN.grazeShearMin) : AN.grazeMin + rng() * (AN.grazeMax - AN.grazeMin);
      }
      return true;
    }
    a.eat = approach(a.eat, 0, dt * 3);
    a.grazeT -= dt;
    if (a.grazeT <= 0 && a.onGround && !a.inWater) {
      const x = Math.floor(a.pos.x), y = Math.floor(a.pos.y + 0.05), z = Math.floor(a.pos.z);
      if (gb(x, y - 1, z) === B.GRASS || gb(x, y, z) === B.TALL_GRASS) { a.eatT = AN.grazeTime; return true; }
      a.grazeT = 3 + rng() * 5;
    }
    return false;
  }
  function wander(a, dt) {
    a.wanderT -= dt;
    if (a.wanderT <= 0) {
      a.wanderT = 2 + rng() * 5;
      if (rng() < 0.45) { a.wx = 0; a.wz = 0; } else { const t = rng() * Math.PI * 2; a.wx = Math.sin(t); a.wz = Math.cos(t); }
    }
    if (a.wx || a.wz) { if (!steer(a, a.wx, a.wz, a.def.walk)) a.wanderT = Math.min(a.wanderT, 0.3); } else { a.mx = a.mz = 0; }
  }
  function hostAnimal(a, dt) {
    a.hurt = Math.max(0, a.hurt - dt * 3);
    if (a.dying) { a.dieT += dt; a.mx = a.mz = 0; a.vel.x *= 0.9; a.vel.z *= 0.9; if (world.isLoaded(a.pos.x, a.pos.z)) physics(a, dt); return a.dieT < AN.dieTime; }
    if (a.age > 0) { a.age -= dt; if (a.age <= 0) { a.age = 0; a.t = Date.now(); } }
    if (a.breedCD > 0) a.breedCD -= dt;
    if (a.love > 0) { a.love -= dt; a.heartT -= dt; if (a.heartT <= 0) { a.heartT = 0.7; heart(a.pos.x, a.pos.y + boxH(a) + 0.2, a.pos.z); } }
    if (a.kind === 'chicken' && a.age <= 0) { a.eggT -= dt; if (a.eggT <= 0) { a.eggT = AN.eggMin + rng() * (AN.eggMax - AN.eggMin); stats.eggs++; sound('egg_pop', a.pos.x, a.pos.y + 0.2, a.pos.z, 0.8); if (api.onDrop) api.onDrop(ITEM.EGG, 1, new V3(a.pos.x, a.pos.y + 0.3, a.pos.z)); } }
    let lookAt = null;
    if (a.panic > 0) {
      a.panic -= dt; a.eatT = 0; a.eat = 0; a.wanderT -= dt;
      if (a.wanderT <= 0) { a.wanderT = 0.6 + rng() * 0.8; const dx = a.pos.x - a.fx, dz = a.pos.z - a.fz, l = Math.hypot(dx, dz) || 1, w = (rng() - 0.5) * 1.6, c = Math.cos(w), s = Math.sin(w); a.wx = (dx / l) * c - (dz / l) * s; a.wz = (dx / l) * s + (dz / l) * c; }
      steer(a, a.wx, a.wz, a.def.run, true);
    } else {
      const mate = a.love > 0 && a.age <= 0 ? mateFor(a) : null;
      const p = !mate ? tempter(a) : null;
      if (mate) {
        a.eatT = 0; const dx = mate.pos.x - a.pos.x, dz = mate.pos.z - a.pos.z, d = Math.hypot(dx, dz);
        if (d < boxR(a) + boxR(mate) + 0.5) { breed(a, mate); a.mx = a.mz = 0; } else steer(a, dx, dz, a.def.walk * 1.2);
        lookAt = mate.pos;
      } else if (p) {
        a.eatT = 0; a.eat = approach(a.eat, 0, dt * 3);
        const dx = p.head.x - a.pos.x, dz = p.head.z - a.pos.z, d = Math.hypot(dx, dz), stop = AN.stopAt * (p.scale || 1) * 0.6 + boxR(a);
        if (d > stop) steer(a, dx, dz, a.def.walk * 1.25); else { a.mx = a.mz = 0; faceToward(a, dx, dz, dt); }
        lookAt = p.head; a.followId = p.id;
      } else {
        a.followId = null;
        if (!(a.def.grazes && graze(a, dt))) wander(a, dt);
      }
    }
    if (a.kind === 'rabbit' && (a.mx || a.mz) && a.onGround && !a.inWater) { a.hopT -= dt; if (a.hopT <= 0) { a.hopT = 0.32; a.jump = Math.max(a.jump || 0, AN.hopV); } } // rabbits hop along
    physics(a, dt);
    if (a.mx || a.mz) faceToward(a, a.mx, a.mz, dt, a.panic > 0 ? 9 : 4);
    const hs = Math.hypot(a.vel.x, a.vel.z); a.walk = clamp(hs / (a.def.walk * 1.1), 0, 1); a.run = clamp((hs - a.def.walk * 1.1) / Math.max(0.5, a.def.run - a.def.walk * 1.1), 0, 1);
    if (lookAt) {
      const want = Math.atan2(lookAt.x - a.pos.x, lookAt.z - a.pos.z), eye = a.pos.y + boxH(a) * 0.85;
      a.headYaw = clamp(angDiff(a.yaw, want), -1, 1); a.headPitch = clamp(Math.atan2(lookAt.y - eye, Math.hypot(lookAt.x - a.pos.x, lookAt.z - a.pos.z) || 1e-3), -0.7, 0.7);
    } else { a.headYaw *= 0.96; a.headPitch *= 0.96; }
    a.sayT -= dt;
    if (a.sayT <= 0) { a.sayT = AN.sayMin + rng() * (AN.sayMax - AN.sayMin); if (nearestPlayerDist(a) < AN.hearR) sound(a.kind + '_say', a.pos.x, a.pos.y + boxH(a) * 0.8, a.pos.z, a.age > 0 ? 0.7 : 1); }
    a.simT += dt; if (a.simT > 1) { a.simT = 0; a.t = Date.now(); }
    return true;
  }
  function separate() {
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.dying || a.remote || a.hidden || a.frozen) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.dying || b.remote || b.hidden || b.frozen) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz, min = boxR(a) + boxR(b);
        if (d2 >= min * min || Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
        const d = Math.sqrt(d2) || 1e-3, push = (min - d) * 0.5, ux = d2 > 1e-8 ? dx / d : 1, uz = d2 > 1e-8 ? dz / d : 0;
        if (!boxHits(a.pos.x - ux * push, a.pos.y, a.pos.z - uz * push, boxR(a), boxH(a))) { a.pos.x -= ux * push; a.pos.z -= uz * push; }
        if (!boxHits(b.pos.x + ux * push, b.pos.y, b.pos.z + uz * push, boxR(b), boxH(b))) { b.pos.x += ux * push; b.pos.z += uz * push; }
      }
    }
  }

  // ---------------------------------------------------------------- damage, death, use
  function kill(a, { quiet = false } = {}) {
    if (a.dying) return; a.dying = true; a.dieT = 0; a.hp = 0; a.mx = a.mz = 0; stats.killed++; tombstone(a.u);
    if (!quiet) sound(a.kind + '_hurt', a.pos.x, a.pos.y + boxH(a) * 0.7, a.pos.z, 0.9);
    if (!quiet) sound('animal_die', a.pos.x, a.pos.y + 0.3, a.pos.z, 0.8);
    if (isHost()) {
      if (online()) send('animaldie', { u: a.u });
      if (!quiet && api.onDrop) { const at = new V3(a.pos.x, a.pos.y + boxH(a) * 0.5, a.pos.z); for (const [id, c] of animalDrops(a.kind, { baby: a.age > 0, sheared: a.sheared }, rng)) api.onDrop(id, c, at.clone()); }
    }
  }
  function applyDamage(a, amount, dir) {
    if (!a || a.dying || !(amount > 0)) return false;
    a.hp -= amount; a.hurt = 1; a.panic = AN.panic; a.love = 0; a.eatT = 0; a.wanderT = 0; a.t = Date.now();
    if (dir) { a.fx = a.pos.x - dir.x; a.fz = a.pos.z - dir.z; const l = Math.hypot(dir.x, dir.z); if (l > 1e-4) { a.vel.x += (dir.x / l) * AN.knock; a.vel.z += (dir.z / l) * AN.knock; } }
    else { a.fx = a.pos.x + (rng() - 0.5); a.fz = a.pos.z + (rng() - 0.5); }
    if (a.onGround || a.inWater) { a.vel.y = AN.knockUp; a.onGround = false; }
    if (a.hp <= 0) kill(a); else sound(a.kind + '_hurt', a.pos.x, a.pos.y + boxH(a) * 0.7, a.pos.z, a.age > 0 ? 0.7 : 1);
    return true;
  }
  const resolve = (x) => (x && typeof x === 'object' ? x : byU.get(x));
  function damage(idOrAnimal, amount, dir = null) {
    const a = resolve(idOrAnimal); if (!a || a.dying || a.hidden || !(amount > 0)) return false;
    if (isHost() && !a.remote) return applyDamage(a, amount, dir);
    a.hurt = 1; localSound(a.kind + '_hurt', a.pos.x, a.pos.y + boxH(a) * 0.7, a.pos.z);
    send('animalhit', { u: a.u, a: amount, d: dir ? [r2(dir.x), r2(dir.y), r2(dir.z)] : null }, hostId());
    return true;
  }
  const usable = (a) => !!(a && !a.dying && !a.hidden);
  const canShear = (a) => usable(a) && a.kind === 'sheep' && a.age <= 0 && !a.sheared;
  const canMilk = (a) => usable(a) && !!a.def.milk && a.age <= 0;
  function doShear(a) {
    a.sheared = true; a.t = Date.now(); stats.sheared++; a.grazeT = Math.min(a.grazeT, AN.grazeShearMax);
    sound('shear', a.pos.x, a.pos.y + boxH(a) * 0.7, a.pos.z);
    if (api.onDrop) api.onDrop(WOOL, 1 + Math.floor(rng() * 3), new V3(a.pos.x, a.pos.y + boxH(a) * 0.8, a.pos.z));
  }
  function shear(x) {
    const a = resolve(x); if (!canShear(a)) return false;
    if (isHost() && !a.remote) { doShear(a); return true; }
    a.sheared = true; localSound('shear', a.pos.x, a.pos.y + boxH(a) * 0.7, a.pos.z); // the host drops the wool for everyone
    send('animaluse', { u: a.u, w: 'shear' }, hostId()); return true;
  }
  const wantsFeed = (a, itemId) => usable(a) && likesFood(a.kind, itemId) && (a.age > 0 || (a.love <= 0 && a.breedCD <= 0));
  function doFeed(a) {
    if (a.age > 0) a.age = Math.max(0, a.age - a.age * AN.babyFeed);
    else { a.love = AN.loveTime; a.heartT = 0; }
    a.panic = 0; a.t = Date.now();
    sound(a.kind + '_say', a.pos.x, a.pos.y + boxH(a) * 0.8, a.pos.z, 0.7);
  }
  function feed(x, itemId) {
    const a = resolve(x); if (!wantsFeed(a, itemId)) return false;
    if (isHost() && !a.remote) { doFeed(a); return true; }
    if (a.age <= 0) { a.love = AN.loveTime; } heart(a.pos.x, a.pos.y + boxH(a) + 0.2, a.pos.z);
    send('animaluse', { u: a.u, w: 'feed', i: itemId }, hostId()); return true;
  }
  function hatch(pos, n = 1) {
    if (!pos) return 0; n = clamp(n | 0, 1, 4);
    if (!isHost()) { send('animalhatch', { p: [r2(pos.x), r2(pos.y), r2(pos.z)], n }, hostId()); return n; }
    let made = 0; for (let i = 0; i < n; i++) { const c = spawn('chicken', new V3(pos.x + (rng() - 0.5) * 0.4, pos.y, pos.z + (rng() - 0.5) * 0.4), { baby: true }); if (c) { made++; c.onGround = false; } }
    if (made) sound('chicken_say', pos.x, pos.y + 0.3, pos.z, 0.6); return made;
  }
  // segment a->b vs every animal's box grown by radius; the nearest along the segment
  const SL = { t0: 0, t1: 1 };
  function slab(o, d, lo, hi) {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let ta = (lo - o) / d, tb = (hi - o) / d; if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > SL.t0) SL.t0 = ta; if (tb < SL.t1) SL.t1 = tb; return SL.t0 <= SL.t1;
  }
  function hitTest(a, b, radius = 0) {
    let best = null, bt = Infinity; const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    for (const m of list) {
      if (m.dying || m.hidden) continue; const r = boxR(m) + radius; SL.t0 = 0; SL.t1 = 1;
      if (slab(a.x, dx, m.pos.x - r, m.pos.x + r) && slab(a.y, dy, m.pos.y - radius, m.pos.y + boxH(m) + radius) && slab(a.z, dz, m.pos.z - r, m.pos.z + r) && SL.t0 < bt) { bt = SL.t0; best = m; }
    }
    return best;
  }
  function at(p, radius = 0) {
    let best = null, bd = Infinity;
    for (const m of list) {
      if (m.dying || m.hidden) continue; const r = boxR(m) + radius;
      if (Math.abs(p.x - m.pos.x) > r || Math.abs(p.z - m.pos.z) > r || p.y < m.pos.y - radius || p.y > m.pos.y + boxH(m) + radius) continue;
      const d = Math.hypot(p.x - m.pos.x, p.y - (m.pos.y + boxH(m) / 2), p.z - m.pos.z); if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  // ---------------------------------------------------------------- saving (every copy keeps all its animals)
  const rec = (a) => [a.u, a.k, r2(a.pos.x), r2(a.pos.y), r2(a.pos.z), r2(a.yaw), Math.ceil(a.hp), Math.round(a.age), a.sheared ? 1 : 0, Math.round(a.eggT), Math.round(Math.max(0, a.breedCD)), a.t];
  function fromRec(r, { remote = false } = {}) {
    if (!Array.isArray(r) || r.length < 12 || typeof r[0] !== 'string') return null;
    const kind = KINDS[r[1]]; if (!kind || ![r[2], r[3], r[4]].every(Number.isFinite)) return null;
    let a = byU.get(r[0]);
    if (!a) a = newAnimal(kind, r[2], r[3], r[4], r[0], { remote }); else a.pos.set(r[2], r[3], r[4]);
    if (!a) return null;
    a.yaw = +r[5] || 0; a.hp = clamp(+r[6] || a.def.hp, 1, a.def.hp); a.age = clamp(+r[7] || 0, 0, AN.babyTime); a.sheared = !!r[8];
    a.eggT = clamp(+r[9] || AN.eggMin, 1, AN.eggMax); a.breedCD = clamp(+r[10] || 0, 0, AN.breedCD); a.t = +r[11] || 0;
    return a;
  }
  function data() {
    const a = []; for (const m of list) if (!m.dying) a.push(rec(m));
    return { v: 1, a, dead: [...dead].slice(-AN.deadKeep), pop: [...pop] };
  }
  function save() { if (!persist || disposed) return false; try { persist.save(data()); return true; } catch (e) { console.warn('animals save', e); return false; } }
  function load() {
    if (!persist) return 0; let d = null; try { d = persist.load(); } catch (_) { d = null; }
    if (!d || d.v !== 1) return 0;
    if (Array.isArray(d.dead)) for (const e of d.dead) if (Array.isArray(e) && typeof e[0] === 'string') dead.set(e[0], +e[1] || 0);
    if (Array.isArray(d.pop)) for (const k of d.pop) if (typeof k === 'string') pop.add(k);
    let n = 0; if (Array.isArray(d.a)) for (const r of d.a) { if (dead.has(r && r[0])) continue; const a = fromRec(r); if (a) { a.onGround = false; n++; } }
    if (!isHost()) for (const a of list) a.hidden = true; // a guest shows the host's animals; its own copy waits to be merged
    return n;
  }

  // ---------------------------------------------------------------- sync
  function snapshot() {
    const out = [];
    for (const a of list) {
      if (a.dying || a.hidden) continue;
      let near = false; for (const p of players) if (p.head && Math.hypot(p.head.x - a.pos.x, p.head.z - a.pos.z) < AN.snapR) { near = true; break; }
      if (!near) continue;
      const flags = (a.age > 0 ? 1 : 0) | (a.sheared ? 2 : 0) | (a.love > 0 ? 4 : 0);
      out.push([a.u, a.k, r2(a.pos.x), r2(a.pos.y), r2(a.pos.z), r2(a.yaw), r2(a.walk), r2(a.run), r2(a.eat), r2(a.hurt), flags, r2(a.headYaw), r2(a.headPitch), Math.ceil(a.hp), Math.round(a.age)]);
    }
    send('animals', { a: out }); stats.snapshots++;
  }
  function onSnapshot(d) {
    if (isHost() || !d || !Array.isArray(d.a)) return;
    const t = clock(), seen = new Set(), wall = Date.now();
    for (const e of d.a) {
      if (!Array.isArray(e) || e.length < 15 || typeof e[0] !== 'string') continue;
      const [u, k, x, y, z, yaw, walk, run, eat, hurt, flags, hy, hp2, hp, age] = e, kind = KINDS[k]; if (!kind || !Number.isFinite(x + y + z)) continue;
      if (dead.has(u)) continue; seen.add(u);
      let a = byU.get(u); if (a && a.kind !== kind) { removeAnimal(a); a = null; }
      if (!a) { a = newAnimal(kind, x, y, z, u, { remote: true }); a.samples[0].t = a.samples[1].t = t - AN.interp; a.samples[0].yaw = a.samples[1].yaw = yaw; a.yaw = yaw; }
      if (a.dying) continue;
      if (!a.remote) { a.remote = true; a.hidden = false; a.samples = [{ t, x, y, z, yaw }, { t, x, y, z, yaw }]; }
      const s0 = a.samples[0], s1 = a.samples[1]; s0.t = s1.t; s0.x = s1.x; s0.y = s1.y; s0.z = s1.z; s0.yaw = s1.yaw; s1.t = t; s1.x = x; s1.y = y; s1.z = z; s1.yaw = yaw;
      a.walk = walk; a.run = run; a.eat = eat; if (hurt > a.hurt) a.hurt = hurt; a.headYaw = hy; a.headPitch = hp2; a.hp = hp;
      a.age = age > 0 ? Math.max(age, 0.5) : 0; a.sheared = !!(flags & 2); a.love = flags & 4 ? Math.max(a.love, 1) : 0; a.t = wall;
    }
    // out of the host's view now: keep the record (saved), stop drawing it
    for (const a of list) if (a.remote && !a.dying && !seen.has(a.u)) { a.remote = false; a.hidden = true; a.samples = null; }
  }
  function guestAnimal(a, dt) {
    a.hurt = Math.max(0, a.hurt - dt * 3);
    if (a.dying) { a.dieT += dt; return a.dieT < AN.dieTime; }
    if (!a.remote) return true; // hidden: waits for the host's word
    if (a.love > 0) { a.heartT -= dt; if (a.heartT <= 0) { a.heartT = 0.7; heart(a.pos.x, a.pos.y + boxH(a) + 0.2, a.pos.z); } }
    const s0 = a.samples[0], s1 = a.samples[1], rt = clock() - AN.interp, span = s1.t - s0.t;
    let k = span > 1 ? (rt - s0.t) / span : 1; k = clamp(k, 0, 1.25);
    a.pos.set(s0.x + (s1.x - s0.x) * k, s0.y + (s1.y - s0.y) * k, s0.z + (s1.z - s0.z) * k);
    a.yaw = s0.yaw + angDiff(s0.yaw, s1.yaw) * Math.min(1, k);
    return true;
  }
  function mergeIn(recs, deads) {
    let n = 0;
    if (Array.isArray(deads)) for (const e of deads) {
      if (!Array.isArray(e) || typeof e[0] !== 'string') continue; const u = e[0], t = +e[1] || 0; tombstone(u, t);
      const a = byU.get(u); if (a && !a.dying && a.t <= t) { kill(a, { quiet: true }); n++; }
    }
    if (Array.isArray(recs)) for (const r of recs) {
      if (!Array.isArray(r) || typeof r[0] !== 'string') continue; const u = r[0], t = +r[11] || 0;
      if (dead.has(u) && dead.get(u) >= t) continue;
      const a = byU.get(u);
      if (a && a.t >= t) continue;
      const b = fromRec(r); if (b) { b.remote = false; b.hidden = false; b.samples = null; b.vel.set(0, 0, 0); b.onGround = false; n++; }
    }
    stats.merges++; return n;
  }
  function sendMerge() {
    const recs = []; for (const a of list) if (!a.dying && a.hidden) recs.push(rec(a));
    for (let i = 0; i < recs.length || i === 0; i += 120) send('animalmerge', { a: recs.slice(i, i + 120), dead: i === 0 ? [...dead].slice(-AN.deadKeep) : [], first: i === 0 }, hostId());
  }
  function onMessage(type, d, from) {
    if (!NET_TYPES.has(type) || disposed || !d) return;
    if (type === 'animals') onSnapshot(d);
    else if (type === 'animaldie') { const a = byU.get(d.u); tombstone(String(d.u)); if (a && !a.dying && !isHost()) { a.dying = true; a.dieT = 0; a.hp = 0; } }
    else if (type === 'animalsnd') { const name = SOUNDS[d.n], p = d.p; if (name && Array.isArray(p)) localSound(name, +p[0] || 0, +p[1] || 0, +p[2] || 0, clamp(+d.g || 1, 0, 1.5)); }
    else if (!isHost()) { if (type === 'animalmerged') mergeIn(null, d.dead); }
    else if (type === 'animalhit') { const a = byU.get(d.u), dir = Array.isArray(d.d) ? new V3(+d.d[0] || 0, +d.d[1] || 0, +d.d[2] || 0) : null; if (a && !a.remote) applyDamage(a, clamp(+d.a || 0, 0, 40), dir); }
    else if (type === 'animaluse') { const a = byU.get(d.u); if (!a || a.remote) return; if (d.w === 'shear' && canShear(a)) doShear(a); else if (d.w === 'feed' && wantsFeed(a, d.i | 0)) doFeed(a); }
    else if (type === 'animalhatch') { const p = d.p; if (Array.isArray(p) && p.every(Number.isFinite)) hatch(new V3(p[0], p[1], p[2]), d.n | 0); }
    else if (type === 'animalheld') { if (from) held.set(from, d.i | 0); }
    else if (type === 'animalmerge') { mergeIn(d.a, d.dead); if (from && d.first) send('animalmerged', { dead: [...dead].slice(-AN.deadKeep) }, from); }
  }
  function onHost(host) {
    if (host === wasHost) return; wasHost = host;
    if (host) { for (const a of list) { if (a.remote) { a.remote = false; a.samples = null; a.vel.set(0, 0, 0); a.onGround = false; } a.hidden = false; } mergedWith = null; }
    else { for (const a of list) { if (a.dying) continue; a.remote = false; a.hidden = true; a.samples = null; dropRig(a); } mergedWith = null; }
  }
  const offs = [];
  if (net && net.on) { offs.push(net.on('message', onMessage)); offs.push(net.on('host', (h) => onHost(!!h))); }

  // ---------------------------------------------------------------- frame
  let rigBudget = 0; // new rigs per frame (a saved world full of animals fades in over a few frames, no hitch)
  function rigFor(a) {
    if (!models || !models.create) return null;
    if (!a.rig) { if (rigBudget <= 0) return null; rigBudget--; try { const r = models.create(a.kind); if (r && r.object && scene && !r.object.parent) scene.add(r.object); a.rig = r || null; a.rigBaby = a.rigSheared = null; } catch (e) { console.warn('animal model', e && e.message); a.rig = null; } }
    return a.rig;
  }
  function draw(a, nearD) {
    if (a.hidden || nearD > AN.rigR) { dropRig(a); return; }
    const r = rigFor(a); if (!r) return;
    if (r.object) { r.object.visible = nearD < AN.drawR; if (!r.object.visible) return; r.object.position.copy(a.pos); r.object.rotation.y = a.yaw; }
    const baby = a.age > 0; if (a.rigBaby !== baby) { a.rigBaby = baby; if (r.setBaby) r.setBaby(baby); }
    if (a.kind === 'sheep' && a.rigSheared !== a.sheared) { a.rigSheared = a.sheared; if (r.setSheared) r.setSheared(a.sheared); }
    const p = a.pose; p.t = a.t0 + clock() / 1000; p.walk = a.walk; p.run = a.run; p.eat = a.eat; p.hurt = a.hurt; p.dead = a.dying ? Math.min(1, a.dieT / AN.dieTime) : 0; p.headYaw = a.headYaw; p.headPitch = a.headPitch;
    if (r.setPose) r.setPose(p); stats.drawn++;
  }
  function nearestXZ(a) { let b = Infinity; for (const p of players) { if (!p.head) continue; const d = Math.hypot(p.head.x - a.pos.x, p.head.z - a.pos.z); if (d < b) b = d; } return b; }
  function update(dt) {
    if (disposed || !world || world.disposed) return;
    const t0 = clock(); dt = clamp(+dt || 0, 0, 0.1);
    const host = isHost(); if (host !== wasHost) onHost(host);
    players = getPlayers() || [];
    if (host) {
      tickT -= dt; if (tickT <= 0) { tickT = AN.tickT; populating(); }
      topUp(dt); births(dt);
      stats.simulated = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i], d = nearestXZ(a);
        a.frozen = !a.dying && (d > AN.simR || !world.isLoaded(a.pos.x, a.pos.z) || !world.isLoaded(a.pos.x + 2, a.pos.z + 2) || !world.isLoaded(a.pos.x - 2, a.pos.z - 2));
        if (a.frozen) continue; stats.simulated++;
        if (!hostAnimal(a, dt)) removeAnimal(a);
      }
      separate();
      snapT -= dt; if (snapT <= 0) { snapT = AN.snapEvery; if (online()) snapshot(); }
    } else {
      for (let i = list.length - 1; i >= 0; i--) { const a = list[i]; if (!guestAnimal(a, dt)) removeAnimal(a); }
      if (online() && mergedWith !== hostId()) { mergedWith = hostId(); sendMerge(); }
      heldSentT -= dt; if (online() && (myHeld !== heldSent || heldSentT <= 0)) { heldSent = myHeld; heldSentT = 2; send('animalheld', { i: myHeld }, hostId()); }
    }
    stats.drawn = 0; rigBudget = AN.rigsPerFrame; for (const a of list) draw(a, nearestXZ(a));
    heartsFrame(dt);
    saveT -= dt; if (saveT <= 0) { saveT = AN.saveEvery; save(); }
    stats.animals = list.length; stats.ms = clock() - t0;
  }
  function clear() { for (let i = list.length - 1; i >= 0; i--) removeAnimal(list[i]); pending.length = 0; }
  function dispose() {
    if (disposed) return; save(); clear(); disposed = true;
    for (const f of offs) { try { f && f(); } catch (_) { /* gone */ } }
    for (const h of hearts) { if (h.s.parent) h.s.parent.remove(h.s); h.s.material.dispose(); } hearts.length = 0; if (heartTex) heartTex.dispose();
  }
  load();
  Object.assign(api, {
    update, hitTest, at, damage, shear, canShear, canMilk, feed, hatch, clear, dispose, save, load, populate,
    likes: (a, itemId) => !!(a && likesFood(a.kind, itemId)), wantsFeed: (a, itemId) => wantsFeed(resolve(a), itemId),
    spawn: (kind, pos, o) => (isHost() ? spawn(kind, pos, o) : null),
    setHeld(id) { myHeld = id | 0; },
    get(u) { return byU.get(u) || null; }, dead, pop, data, boxH, boxR,
  });
  Object.defineProperty(api, 'isHost', { get: isHost, enumerable: true });
  Object.defineProperty(api, 'held', { get: () => myHeld, enumerable: true });
  return api;
}
