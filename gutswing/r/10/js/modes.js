// Match rules and multiplayer roles.
//   HostSim    : the only thing that decides anything. Runs on whoever hosts the room (or on you, when alone).
//   ClientView : what everybody sees. Applies world snapshots + events, draws apes, tags, sounds, readouts.
//   Game       : picks which of the two this headset is running and feeds them.
// Your own hits are always *requests*: the host checks them, then tells everyone what happened.
import { Vector3, Quaternion, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { NavGraph, Bot, MonsterNPC, makeFighter, BOTS_ENABLED, FILL_TO, HUNT } from './bots.js';
import { Hit } from './locomotion.js';
import { gripQuat } from './ape.js';
import { MONSTERS } from './monster.js';
import * as MFX from './monsterfx.js'; // namespace import: a part that is not there yet is undefined, not a failed load
import { progress, LEVELS } from './progress.js';
import * as BM from './btmmaps.js'; // the four Be the Monster maps (update 10): the list here, the places themselves on world.btm

const ROSTER = [ // name, colour, traits
  ['UNCLE FEMUR', 0x6b4a2f, { skill: 0.92, nerve: 0.8, climber: 0.3 }], ['GRISTLE', 0x7d8a3a, { skill: 0.78, nerve: 0.5, climber: 0.9 }],
  ['LIL SPLEEN', 0x7a3f8c, { skill: 0.6, nerve: 0.1, climber: 0.7 }], ['TENDON DAVE', 0x2f6f8f, { skill: 0.86, nerve: 0.6, climber: 0.5 }],
  ['MINCE', 0xb8562a, { skill: 0.7, nerve: 0.9, climber: 0.2 }], ['BIG MARROW', 0xcfc3a4, { skill: 0.82, nerve: 0.7, climber: 0.6 }],
];
const SLAP = 2.4, HEAVY = 5.2, IT_COLOR = 0xc3160c, HOLD_FOR = 8;
const F = { INF: 1, IT: 2, DEAD: 4, OUT: 8, CL: 16, CR: 32, SAFE: 64, TURNING: 128, HID: 256, CAUGHT: 512 };
const AWAY = 18; // how far off NPC monsters first appear. Nothing can hurt a monster (update 10): no hit points, no bombs
// Be the Monster rounds (CASUAL only, update 10): seconds of each phase (START -> map vote -> mode vote -> roles -> hunt in
// the chosen map -> results -> back in the monster room), Stump time that costs the survive XP, real players a round needs
// before it pays XP, how much less likely last round's monster (or imposter) is picked again, seconds a caught ape lies
// there before it rises (INFECTION), the imposter's bloodshot eyes (every blood[0]..blood[1] s for bloodFor s), and how
// long a new host waits for the imposter's headset to say who it is before the round is called off.
const BTM = { mapvote: 10, modevote: 10, roles: 3, hunt: 180, over: 8, camp: 20, players: 2, again: 0.35, rise: 2.5, blood: [10, 25], bloodFor: 1.2, impLost: 10 };
const PHASE = { mapvote: BTM.mapvote, modevote: BTM.modevote, roles: BTM.roles, hunt: BTM.hunt, over: BTM.over };
export const BTM_MODES = [
  { id: 'one', name: 'ONE MONSTER', blurb: 'One monster hunts everybody.' },
  { id: 'two', name: 'TWO MONSTERS', blurb: 'Two monsters hunt together. 3+ players.' },
  { id: 'imposter', name: 'IMPOSTER', blurb: 'One of you is secretly a killer.' },
  { id: 'infection', name: 'INFECTION', blurb: 'Whoever gets caught rises as a monster.' },
];
const isMode = (m) => BTM_MODES.some((x) => x.id === m), modeName = (m) => (BTM_MODES.find((x) => x.id === m) || { name: '' }).name;
// The Be the Monster maps, in the order the boards show them. btmmaps.js owns them; a missing list or map falls back to the forest/ward.
const FALLBACK_MAPS = [{ id: 'killfloor', name: 'THE KILL FLOOR' }, { id: 'drain', name: 'THE DRAIN' }, { id: 'boneyard', name: 'BONEYARD' }, { id: 'furnace', name: 'THE FURNACE' }];
export const btmMaps = () => { const l = Array.isArray(BM.BTM_MAPS) ? BM.BTM_MAPS.filter((m) => m && typeof m.id === 'string') : []; return l.length ? l : FALLBACK_MAPS; };
const isBtmMap = (m) => typeof m === 'string' && btmMaps().some((x) => x.id === m), btmName = (m) => { const x = btmMaps().find((q) => q.id === m); return x ? String(x.name || m).toUpperCase() : MAP_NAME[m] || 'THE MAPS'; };
const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }; // the imposter's token, as the snapshot carries it
const token = () => Array.from({ length: 12 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[(Math.random() * 32) | 0]).join('');
// The grab every monster has. A closed fist (grip past `close`, opened past `rearm` since its last grab) within `reach`
// of an ape's body takes hold; it lets go below `open`. `hold`: seconds to overpower. `free`: struggle needed, in metres
// of hand travel above `shake` m/s (both hands count). `lift`: the held ape's head sits that far above the fist.
// Shaking both arms 3 times a second over 40 cm frees you from Bone Guy in about 0.6 s and from Fire Guy in about 1.1 s;
// Knuckle Guy needs wild flailing (5 a second over 60 cm) for 0.65 s of his 0.9 s, so almost nobody gets out.
const GRAB = { reach: 0.28, slack: 0.08, close: 0.7, open: 0.45, rearm: 0.5, shake: 1.2, safe: 2, lift: 0.3,
  hold: { choirmaw: 1.6, knucklewright: 0.9, tallow: 1.6 }, free: { choirmaw: 1.4, knucklewright: 6, tallow: 2.4 } };
// How a player monster moves: only the two jump knobs apes already have (apes: 1.1 / 8.64, IT and rot: 1.3 / 10.8).
// Knuckle Guy is the heavy one: shorter, slower hops, made up for by his slam.
const HEFT = { choirmaw: [1.25, 10.3], knucklewright: [1.12, 9.0], tallow: [1.2, 9.8] };
const FLAME = MFX.FLAME || { speed: 11, range: 16, cooldown: 5, radius: (s) => 0.18 + 0.32 * s };
const CRUSH = MFX.CRUSH || { radius: (s) => 1.2 + 1.8 * s, cooldown: 4 };
const SLAM = { from: 4.2, to: 10 }, BIG_FLAME = 0.75, SIDES = ['left', 'right'];
const DENS = [['forest', 'knucklewright'], ['forest', 'tallow'], ['ward', 'choirmaw'], ['ward', 'tallow']];
// Be the Monster maps (update 9): any monster hunts in either. A volunteer's map is where their round happens.
export const MAPS = ['forest', 'ward'], MAP_NAME = { forest: 'THE FOREST', ward: 'THE WARD' }, MAP_SAY = { forest: 'the forest', ward: 'the Ward' };
const isMap = (m) => MAPS.includes(m);
export const homeMap = (kind) => { const h = monsterInfo(kind) && monsterInfo(kind).home; return isMap(h) ? h : 'forest'; }; // Fire Guy lives in both: the forest unless asked
export const monsterInfo = (id) => MONSTERS.find((m) => m.id === id) || null;
export const MODES = {
  CASUAL: { area: 'lobby', name: 'CASUAL', blurb: 'No rules. Things live outside the Stump.' },
  TAG: { area: 'forest', name: 'TAG', blurb: 'One ape is IT. Least time as IT wins.', time: 180 },
  INFECTION: { area: 'forest', name: 'INFECTION', blurb: 'The rot spreads by touch. Last clean ape wins.', time: 240 },
  ROT: { area: 'ward', name: 'ROT', blurb: 'Crank three generators. Get out before it gets in.', time: 420 },
};
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _dir = new Vector3(), _hit = new Hit();
const rand = (a, b) => a + Math.random() * (b - a), pick = (l) => l[(Math.random() * l.length) | 0];
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const arr = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
const finite3 = (v) => Array.isArray(v) && v.length >= 3 && v.every(Number.isFinite);
// A spawn spot is { pos: Vector3, yaw } (a bare Vector3 is read as one facing yaw 0); anything else is skipped.
const spotOf = (x) => (x && x.pos ? x : x && Number.isFinite(x.x) ? { pos: x, yaw: 0 } : null), okSpot = (x) => { const s = spotOf(x); return !!s && !!s.pos && Number.isFinite(s.pos.x + s.pos.y + s.pos.z); };
export const rgb = (c) => { if (typeof c === 'number') return c; if (!Array.isArray(c)) return 0x7a5a3a; const k = (n) => Math.round(Math.max(0, Math.min(9, +n || 0)) / 9 * 255); return (k(c[0]) << 16) | (k(c[1]) << 8) | k(c[2]); };
export const makePose = () => ({ head: { pos: new Vector3(), quat: new Quaternion() }, left: { pos: new Vector3(), quat: new Quaternion() }, right: { pos: new Vector3(), quat: new Quaternion() }, fingers: { left: { index: 0.2, grip: 0.2, thumb: 0.2 }, right: { index: 0.2, grip: 0.2, thumb: 0.2 } } });
// Squared distance from a hand to somebody's head or torso. Under TOUCH means contact.
const _q = new Quaternion(), grip0 = (s) => gripQuat(new Quaternion(), s, new Vector3(0, 0, -1), new Vector3(0, -1, 0)).invert(), FLAT = { left: grip0('left'), right: grip0('right') };
const TOUCH = 0.075, BIG = 0.12, DOWN = new Vector3(0, -1, 0);
function bodyDist2(h, head) {
  const x = h.x - head.x, z = h.z - head.z; let y = h.y - head.y; const d = x * x + y * y + z * z + 0.0125;
  y = y > -0.18 ? y + 0.18 : y < -0.42 ? y + 0.42 : 0; return Math.min(d, x * x + y * y + z * z);
}

// ---------------------------------------------------------------------------------------------------------------
export class HostSim {
  constructor(game, saved) {
    this.game = game; this.world = game.world; this.graph = game.graph; this.emit = (k, d, to) => game.broadcast(k, d, to);
    this.ents = new Map(); this.list = []; this.mode = 'CASUAL'; this.phase = 'play'; this.phaseT = 0; this.time = 0; this.now = 0; this.brainT = 0;
    this.mons = []; this.noise = -1; this.calmUntil = -1; this.vacant = { forest: 0, ward: 0 }; this.beat = 0; // mons: monsters nobody is playing. Never in `list`, which holds the apes.
    const flat = (n) => this.graph.nodes[n].n.y > 0.7;
    this.gens = this.world.generators.map((g, i) => ({ pos: g.pos, i, progress: 0, on: false, user: null, node: this.graph.nearest(_a.copy(g.pos).setY(g.pos.y + 0.4), 4, false, flat) }));
    this.exits = this.world.exits.map((x) => ({ pos: x.pos, node: this.graph.nearest(_a.copy(x.pos).setY(x.pos.y + 0.4), 5, false, flat) }));
    this.exitsOpen = false; this.exitT = 0; this.prey = []; this.held = new Map(); this.stats = { hits: 0, refused: 0, severs: 0, bursts: 0, tags: 0, rounds: 0, rescues: 0, npcHits: 0, npcBursts: 0, grabs: 0, slams: 0, flames: 0, hunts: 0 };
    this.btm = this._btm0(); this.grabs = []; this.flames = []; this.flameN = 0;
    if (saved && MODES[saved.mode]) this._restore(saved); else { this.start('CASUAL', true); }
  }

  // --- who is here ----------------------------------------------------------
  syncRoster() {
    const g = this.game, want = new Map([[g.myId, null]]), priv = !!(g.net.room && g.net.room.private);
    if (g.net.state === 'online') for (const [id, p] of g.net.peers) if (id !== g.myId) want.set(id, p);
    for (const e of [...this.list]) if (!e.isBot && !want.has(e.id)) this._drop(e);
    for (const [id, peer] of want) {
      let e = this.ents.get(id); const p = peer || g.profile();
      if (!e) {
        e = makeFighter('', 0); e.id = id; e.isPlayer = true; e.local = id === g.myId; e.pose = e.local ? g.myPose : makePose(); e.pos = e.pose.head.pos; e.quat = e.pose.head.quat; e.prev = new Vector3(); e.poseOk = e.local;
        e.hands = { left: e.pose.left, right: e.pose.right }; e.hvel = { left: new Vector3(), right: new Vector3() }; e.hprev = { left: new Vector3(), right: new Vector3() }; e.shake = { left: 0, right: 0 }; e.armed = { left: true, right: true }; this._add(e);
        const row = this.held.get(id); if (row) { this.held.delete(id); this._row(e, row); } else this._late(e);
      }
      const name = String(p.name || 'APE').slice(0, 20), color = rgb(p.color); if (e.name !== name || e.color !== color) { e.name = name; e.color = color; this.dirty = true; }
    }
    if (this.now > HOLD_FOR) this.held.clear();
    const players = this.list.filter((e) => !e.isBot).length + this.held.size, fill = BOTS_ENABLED && !priv && this.mode !== 'CASUAL' ? Math.max(0, FILL_TO - players) : 0, bots = this.list.filter((e) => e.isBot);
    while (bots.length > fill) this._drop(bots.pop());
    for (let i = 0; i < ROSTER.length && bots.length < fill; i++) {
      const [name, color, trait] = ROSTER[i], id = 'b' + i; if (this.ents.has(id)) continue;
      const b = new Bot(this.graph, name, color, trait); b.id = id; this._leash(b); this._add(b); bots.push(b); this._spawnBot(b); this._late(b);
    }
    this._monsters();
  }
  // Computer players keep out of the Stump: no route, no tumble, no look inside.
  _leash(b) { b.fence = this.game.fence; b.blind = (e) => this.game.inStump(e.pos); }

  // --- monsters -------------------------------------------------------------
  someoneIsMonster() { if (this.list.some((e) => e.mk)) return true; for (const r of this.held.values()) if (r[7]) return true; const ph = this.btm && this.btm.ph; return ph === 'roles' || ph === 'hunt'; } // an imposter round counts too
  _monsters() { // exactly the monsters this mode calls for, and none while a player is one
    let want = [];
    if (this.someoneIsMonster()) this.calmUntil = this.now + 5;
    else if (this.mode === 'CASUAL') { if (this.now >= this.calmUntil) want = DENS.map(([area, mk], i) => ['n' + i, area, mk]); }
    else if (this.mode === 'ROT' && this.phase !== 'wait') want = [['m', 'ward', this.rotKind ||= pick(MONSTERS).id]];
    for (const m of [...this.mons]) if (!want.some((w) => w[0] === m.id && w[2] === m.mk)) { this.mons.splice(this.mons.indexOf(m), 1); this.ents.delete(m.id); for (const b of this.list) if (b.isBot) b.mem.delete(m.id); this.dirty = true; }
    for (const [id, area, mk] of want) {
      if (this.ents.has(id)) continue; const m = new MonsterNPC(this.graph, monsterInfo(mk), area);
      m.id = id; m.cool = new Map(); m.itTime = 0; m.lured = -1; this._leash(m); if (id === 'm') m.starve(); else m.hunt(); m.pos.set(0, -50, 0); this.ents.set(id, m); this.mons.push(m); this.dirty = true;
    }
  }
  _awayNode(m) { // a floor in its own map, far from everybody and out of their sight if there is such a place
    const g = this.graph; let best = -1, bs = -1e9;
    for (let i = 0; i < 60; i++) {
      const n = g.random(m.homeArea); if (g.nodes[n].n.y < 0.6 || m.ban(n)) continue; const p = g.perch[n]; let near = 99, seen = 0;
      for (const e of this.list) if (e.isPlayer ? e.poseOk : !e.dead) { const d = p.distanceTo(e.pos); if (d < near) near = d; if (d < 40 && !this.game.inStump(e.pos) && g.clear(p, e.pos)) seen = 1; }
      for (const o of this.mons) if (o !== m && o.awake) near = Math.min(near, p.distanceTo(o.pos) + 6);
      if (near < AWAY) continue; const s = -seen * 40 - Math.abs(near - 24) + rand(0, 4); if (s > bs) { bs = s; best = n; }
    }
    return best;
  }
  _wake(m) { const n = this._awayNode(m); if (n < 0) return; m.dead = false; m.hurt = 0; m.mem.clear(); m.calm(); m.stun = 0; m.needsRescue = false; m.protect = 0; m.goal.type = 'wander'; m.place(n); m.awake = true; this.dirty = true; }
  _runMonsters(dt) {
    this._npcGrabStep(dt); if (!this.mons.length) return;
    for (const a of ['forest', 'ward']) { let here = false; for (const e of this.list) if (e.isPlayer && e.poseOk && this.world.areaAt(e.pos) === a) here = true; this.vacant[a] = here ? 0 : this.vacant[a] + dt; }
    const rot = this.mode === 'ROT', quiet = rot && (this.phase !== 'play' || this.phaseT < 6), think = (this.beat -= dt) <= 0; if (think) this.beat = 0.1;
    for (const m of this.mons) {
      const wanted = rot ? this.phase !== 'over' && this.phaseT > 1.5 + (this.phase === 'play' ? -2 : 0) : this.vacant[m.homeArea] <= (m.awake ? 4 : 0);
      if (m.dead) { if ((m.respawn -= dt) > 0) continue; if (m.awake) { m.awake = false; this.dirty = true; } }
      if (!wanted) { if (m.awake) { m.awake = false; this.dirty = true; } continue; } // nobody in that map: it does not exist
      if (!m.awake) { if (think) this._wake(m); continue; }
      if (m.hurt > 0 && this.now - m.hurtAt > 30) { m.hurt--; m.hurtAt = this.now; }
      const say = (what) => this.emit(what, { a: m.id, p: arr(m.pos) });
      if (think) {
        if (m.hunter) { const d = m.prey ? m.pos.distanceTo(m.prey.pos) : 0; m.second = !!m.prey && this.mons.some((o) => o !== m && o.hunter && o.awake && !o.dead && o.mood === 'chase' && o.prey === m.prey && o.pos.distanceTo(o.prey.pos) < d); } // two on one ape: only the nearer runs flat out
        m.sense(this.list);
        m.think(0.1, () => (quiet ? null : this._pick(m, (e) => this._edible(m, e) && !(m.hunter && e.heldBy && e.heldBy.m !== m), (e) => (e.protect > 0 ? 8 : 0))), (k) => this._go(m, 'chase', k), () => this._lure(m), say);
      }
      if (m.holding && !this.grabs.some((g) => g.m === m)) m.letGo('gone'); // a mode change: whatever it held is gone
      m.update(dt); m.act(dt, (p) => this.graph.clear(m.pos, p, 0.12), say); this._npcPowers(m, dt);
      if (m.hunter) { this._npcGrabTry(m); this._npcHits(m); } else this._botHits(m);
      if (m.needsRescue || m.pos.y < this.world.killY) { m.awake = false; m.needsRescue = false; this.stats.rescues++; this.dirty = true; }
    }
  }
  _edible(m, e) { return !e.dead && !e.escaped && !e.mk && !(this.mode === 'ROT' && e.infected) && !this.game.inStump(e.pos); }
  _lure(m) { // in Rot it is drawn to noise: a generator coming on, somebody cranking
    if (m.lured >= 0 && this.now < m.lureT && m.node !== m.lured) return m.lured; m.lured = -1;
    if (m.hunter) { // a CASUAL hunter smells the nearest ape in its map and heads there; its eyes and ears do the rest
      if (this.now < (m.nextEar ??= this.now + rand(1, 2.5))) return -1; m.nextEar = this.now + rand(HUNT.scent[0], HUNT.scent[1]);
      let e = null, bd = 1e9; for (const o of this.list) if (this._edible(m, o) && !o.heldBy && this.world.areaAt(o.pos) === m.homeArea && (!o.isPlayer || o.poseOk)) { const d = o.pos.distanceTo(m.pos); if (d < bd) { bd = d; e = o; } }
      if (!e) return -1; const r = Math.min(4, bd * 0.15), w = rand(0, 6.28); _c.set(e.pos.x + Math.cos(w) * r, e.pos.y, e.pos.z + Math.sin(w) * r);
      m.lured = this.graph.nearest(_c, 6, false, (i) => !m.ban(i) && this.graph.comp[i] === this.graph.comp[m.node]); m.lureT = this.now + 6; return m.lured;
    }
    if (this.mode !== 'ROT') { // now and then it drifts towards where somebody is, never straight at them
      if (this.now < (m.nextEar ??= this.now + rand(6, 14))) return -1; m.nextEar = this.now + rand(14, 26);
      const l = this.list.filter((e) => this._edible(m, e) && this.world.areaAt(e.pos) === m.homeArea); if (!l.length) return -1;
      const e = pick(l), x = e.pos.x, z = e.pos.z, w = rand(0, 6.28), r = rand(5, 10); _c.set(x + Math.cos(w) * r, e.pos.y, z + Math.sin(w) * r);
      m.lured = this.graph.nearest(_c, 6, false, (i) => !m.ban(i)); m.lureT = this.now + 16; return m.lured;
    }
    if (this.noise >= 0) { m.lured = this.noise; m.lureT = this.now + 20; this.noise = -1; return m.lured; }
    if (this.now > (m.nextEar || 0)) { m.nextEar = this.now + 9; const busy = this.gens.filter((x) => !x.on && x.user && x.node >= 0); if (busy.length && Math.random() < 0.6) { m.lured = pick(busy).node; m.lureT = this.now + 20; return m.lured; } }
    return -1;
  }
  // CASUAL hunters' hands. A reaching hand (h.grip) that gets within GRAB.reach of an ape's body takes hold; the fist then
  // overpowers in GRAB.hold[kind] seconds unless the ape shakes free (GRAB.free[kind]), the same numbers as a player's monster.
  _npcGrabTry(m) {
    if (m.holding || m.dead || !m.awake) return;
    for (const side of SIDES) {
      const h = m.hands[side]; if (!h.grip || h.strike <= 0) continue; let best = null, bd = 1e9; const r = GRAB.reach + GRAB.slack;
      for (const v of this.list) {
        if (!this._edible(m, v) || v.heldBy || v.caught || v.protect > 0 || (v.isPlayer && !v.poseOk) || this.now < (v.grabSafe || 0) || h.pos.distanceToSquared(v.pos) > 1.5) continue;
        const d = bodyDist2(h.pos, v.pos); if (d < r * r && d < bd) { bd = d; best = v; }
      }
      if (!best) continue; const g = { m, v: best, side, t: 0, shake: 0 }; best.heldBy = g; this.grabs.push(g); this.stats.grabs++; m.grabbed(side, best);
      this.emit('grab', { a: m.id, v: best.id, side, p: arr(h.pos), mk: m.mk }); this.dirty = true; return;
    }
  }
  _npcGrabStep(dt) {
    for (const g of [...this.grabs]) {
      const { m, v, side } = g; if (!m.npc) continue;
      if (m.dead || !m.awake || this.mode !== 'CASUAL' || !this.ents.has(m.id) || !this.ents.has(v.id) || v.dead || v.escaped || this.game.inStump(v.pos)) { this._release(g, 'gone'); m.letGo('gone'); continue; }
      g.t += dt; if (v.shake) g.shake += (Math.max(0, v.shake.left - GRAB.shake) + Math.max(0, v.shake.right - GRAB.shake)) * dt;
      if (v.isBot) { v.pos.copy(m.hands[side].pos); v.pos.y += GRAB.lift; v.vel.set(0, 0, 0); }
      if (g.shake >= GRAB.free[m.mk]) { v.grabSafe = this.now + GRAB.safe; _a.subVectors(v.pos, m.pos).setY(0); if (_a.lengthSq() < 1e-4) _a.set(0, 0, 1); _a.normalize().multiplyScalar(3); _a.y = 2.4; this._release(g, 'struggle', _a); m.letGo('struggle'); continue; }
      if (g.t >= GRAB.hold[m.mk]) { this._release(g, 'kill'); m.letGo('kill'); m.kills++; m.score++; this.burst(v, _a.subVectors(v.pos, m.pos).normalize(), m); }
    }
  }
  _npcHits(m) { // a hunter's blows and body; a reaching hand grabs instead, and nobody in a fist or just shaken loose is hit
    for (const v of this.list) {
      if (v.dead || v.escaped || v.heldBy || this.now < (v.grabSafe || 0) || (v.isPlayer && !v.poseOk) || this.game.inStump(v.pos) || m.pos.distanceToSquared(v.pos) > 4) continue;
      for (const side of SIDES) { const h = m.hands[side]; if (h.grip || (m.holding && m.holding.side === side) || bodyDist2(h.pos, v.pos) > BIG) continue; _dir.copy(h.vel).sub(v.vel); if (this._contact(m, side, v, _dir.length(), h.pos, _dir)) break; }
    }
  }
  // A player asks to be the monster (`kind`) or a gorilla again (null). Only ever in CASUAL; the host's own wish there
  // ends whatever round was on. Asking does not make you the monster: it puts you in the pick for the next Be the
  // Monster round (asking again with another monster swaps it). null leaves the pick, or gives your round up.
  // `map` is only remembered for old boards: the round's map is voted on (update 10).
  become(id, kind, map) {
    const e = this.ents.get(id); let B = this.btm; if (!e || !e.isPlayer || (kind && !monsterInfo(kind))) return false;
    if (!kind) {
      if ((B.qm.delete(id), B.q.delete(id))) this.dirty = true; if (!e.mk) return true;
      const live = B.ph === 'hunt' || B.ph === 'roles'; if (live && B.ms.has(id)) { B.ms.delete(id); this._unmonster(e, 'room'); if (!this._monstersLeft()) this._btmEnd('forfeit'); this.dirty = true; return true; } // the last monster giving up ends the round
      this._unmonster(e); return true;
    }
    if (this.mode !== 'CASUAL') { if (!e.local) { this.emit('refuse', { v: id, why: 'WAIT FOR CASUAL' }); return false; } this.game.settings.set('mode', 'CASUAL'); this.start('CASUAL'); B = this.btm; }
    if (B.ms.has(id) && (B.ph === 'hunt' || B.ph === 'roles')) return false; if (this.now < (e.changeAt || 0)) return false; e.changeAt = this.now + 0.3; B.pref.set(id, kind);
    const mp = isMap(map) ? map : null; if (B.q.get(id) !== kind || (B.qm.get(id) || null) !== mp) { B.q.set(id, kind); if (mp) B.qm.set(id, mp); else B.qm.delete(id); this.dirty = true; } return true;
  }
  _monstersLeft() { for (const id of this.btm.ms.keys()) { const e = this.ents.get(id); if ((e && e.mk) || this.held.has(id)) return true; } return false; }
  _unmonster(e, area = 'lobby') { // the round's monster turns back into a gorilla, in the Stump (or the monster room)
    e.mk = null; e.dead = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; this._dropGrabs(e, 'gone');
    this._monsters(); this.emit('become', { v: e.id, mk: null }); this._respawnEvent(e, null, area); this.dirty = true;
  }
  toStump(id) { const e = this.ents.get(id); if (!e || !e.isPlayer || e.dead || e.heldBy) return; if (e.mk) this.become(id, null); else { e.protect = 2; this._respawnEvent(e, null, 'lobby'); this.dirty = true; } }
  // The left menu button (update 9): a quick trip home, only in CASUAL and never out of a hunt you are running from.
  quickStump(id) {
    const e = this.ents.get(id), B = this.btm, a = B.ph === 'hunt' && (B.apes.get(id) || (id === B.imp ? { c: false } : null)); if (!e || !e.isPlayer) return false;
    const no = (why) => { this.emit('refuse', { v: id, why }); return false; };
    if (this.mode !== 'CASUAL') return no('ONLY IN CASUAL'); if (e.mk || (B.ms.has(id) && B.ph === 'hunt')) return no('PRESS MENU TWICE TO GIVE UP'); if (a && !a.c) return no('NO WAY OUT DURING A HUNT'); // the imposter hears what every ape hears
    if (e.dead || e.heldBy) return false; this.toStump(id); return true; // from the Be the Monster room too
  }
  _add(e) { e.itTime = 0; e.protect = 3; e.cool = new Map(); this.ents.set(e.id, e); this.list.push(e); this.dirty = true; }
  _drop(e) {
    this._dropGrabs(e, 'gone'); if ((this.btm.qm.delete(e.id), this.btm.q.delete(e.id))) this.dirty = true; this.ents.delete(e.id); for (const m of this.mons) m.mem.delete(e.id); this.list.splice(this.list.indexOf(e), 1); this.dirty = true; for (const b of this.list) if (b.isBot) b.mem.delete(e.id);
    if (e.it && this.list.length && this.phase !== 'over') this._makeIt(pick(this.list), null);
  }
  _late(e) { // walked in on a round already going
    if (this.phase === 'play' && ((this.mode === 'INFECTION' && this.phaseT > 5) || (this.mode === 'ROT' && this.phaseT > 60))) { e.infected = true; this._boost(e); }
  }
  hello(id) { const e = this.ents.get(id); if (e && this.now - (e.greeted ?? -9) > 1) { e.greeted = this.now; e.protect = 3; this._respawnEvent(e); this.dirty = true; } }

  // --- snapshot / restore ---------------------------------------------------
  snapshot() {
    return { v: 1, mode: this.mode, phase: this.phase, pt: +this.phaseT.toFixed(2), time: +this.time.toFixed(2), xo: this.exitsOpen, xt: +this.exitT.toFixed(2), rk: this.mode === 'ROT' ? this.rotKind : null, calm: +(this.calmUntil - this.now).toFixed(1), last: this.lastClean || null,
      gens: this.gens.map((x) => [+x.progress.toFixed(3), x.on ? 1 : 0, x.user ? x.user.id : 0]),
      ents: [...this.list, ...this.mons].map((e) => [e.id, e.name, e.color, (e.infected ? F.INF : 0) | (e.it ? F.IT : 0) | (e.dead ? F.DEAD : 0) | (e.escaped ? F.OUT : 0) | (e.claw.left ? F.CL : 0) | (e.claw.right ? F.CR : 0) | (e.protect > 0 ? F.SAFE : 0) | (e.pendingRot ? F.TURNING : 0) | (e.npc && !e.awake ? F.HID : 0) | (e.caught ? F.CAUGHT : 0), e.score, +e.itTime.toFixed(1), e.isBot ? 1 : 0, e.mk || 0, e.hurt]), b: this._btmRow() };
  }
  _row(e, r) { const f = r[3]; e.infected = !!(f & F.INF); e.it = !!(f & F.IT); e.dead = !!(f & F.DEAD); e.respawn = 1.5; e.escaped = !!(f & F.OUT); e.claw.left = !!(f & F.CL); e.claw.right = !!(f & F.CR); e.pendingRot = !!(f & F.TURNING); e.caught = !!(f & F.CAUGHT); e.score = +r[4] || 0; e.itTime = +r[5] || 0; e.protect = 2; if (monsterInfo(r[7]) && (!e.isPlayer || this.btm.ms.has(e.id))) { e.mk = r[7]; e.hurt = 0; if (e.isPlayer) e.den = this.btm.area || homeMap(e.mk); } this._boost(e); }
  _restore(w) { // the old host left: carry the same round on, and keep everyone's place while they reconnect
    this.mode = w.mode; this.phase = w.phase; this.phaseT = +w.pt || 0; this.time = +w.time || 0; this.exitsOpen = !!w.xo; this.exitT = +w.xt || 0; this.lastClean = w.last; this.rotKind = monsterInfo(w.rk) ? w.rk : null; if (+w.calm > 0) this.calmUntil = +w.calm;
    for (const r of w.ents || []) if (!r[6] && r[0] !== this.game.lastLeft) this.held.set(r[0], r);
    if (w.mode === 'CASUAL') this._btmRestore(w.b);
    (w.gens || []).forEach((x, i) => { if (this.gens[i]) { this.gens[i].progress = +x[0] || 0; this.gens[i].on = !!x[1]; } });
    this.syncRoster();
    for (const r of w.ents || []) if (r[6]) { const e = this.ents.get(r[0]); if (!e) continue; this._row(e, r); const p = this.game.view.poseOf(e.id), n = p ? this.graph.nearest(p.head.pos, 6, false, (i) => !e.ban(i)) : -1; if (e.npc) { e.awake = !(r[3] & F.HID) && n >= 0 && !e.dead; if (e.dead) e.respawn = 20; e.protect = 0; } if (n >= 0) e.place(n); }
    if (this.mode === 'TAG' && !this.list.some((e) => e.it) && ![...this.held.values()].some((r) => r[3] & F.IT)) this._makeIt(pick(this.list), null);
    this._btmRegrab(); this._impSelf(); this.restored = true; this.dirty = true;
  }

  // --- rounds ---------------------------------------------------------------
  start(mode, first = false) {
    if (!MODES[mode]) return;
    this._btmReset(); this.mode = mode; for (const e of this.list) { e.mk = null; e.hurt = 0; e.caught = false; } this.rotKind = null; this.calmUntil = -1; this.syncRoster(); this.phaseT = 0; this.stats.rounds++; this.time = MODES[mode].time || 0; this.exitsOpen = false; this.exitT = 0; this.lastClean = null; this.noise = -1;
    this.phase = mode === 'CASUAL' ? 'play' : this.list.length < 2 ? 'wait' : 'ready';
    for (const x of this.gens) { x.progress = 0; x.on = false; x.user = null; }
    for (const e of this.list) { e.dead = e.escaped = e.infected = e.it = e.pendingRot = false; e.itTime = 0; e.score = 0; e.claw.left = e.claw.right = false; e.grudge = e.play = e.job = null; e.protect = 3; this._boost(e); }
    this.emit('round', { m: mode, first });
    this._monsters(); for (const m of this.mons) { m.awake = false; m.dead = false; m.score = 0; }
    const used = []; for (const e of this.list) if (e.isBot) this._spawnBot(e); else this._respawnEvent(e, used);
    if (this.phase === 'ready') this._deal();
    this.dirty = true;
  }
  _deal() {
    if (this.mode === 'TAG') this._makeIt(pick(this.list), null);
    if (this.mode === 'INFECTION') { const pool = [...this.list]; for (let n = this.list.length > 7 ? 2 : 1; n > 0; n--) { const e = pool.splice((Math.random() * pool.length) | 0, 1)[0]; e.infected = true; this._boost(e); } }
  }
  _spots(area = MODES[this.mode].area) {
    if (area === 'room') return [this._arrival()]; const bm = this._btmPlace(area); if (bm) return bm.spawns.filter(okSpot).map(spotOf); // the monster room; a Be the Monster map
    const s = this.world.spawn[area] || this.world.spawn.lobby; return Array.isArray(s) ? s : [s];
  }
  // Where somebody goes when nothing says: in a hunt, its map (a caught ape waits in the monster room); a monster, its den.
  _areaFor(e) {
    const B = this.btm; if (this.mode !== 'CASUAL' || B.ph !== 'hunt' || !B.area || (B.ms.has(e.id) && e.mk)) return undefined;
    if (e.id === B.imp) return B.area; const a = B.apes.get(e.id); return a ? (a.c ? 'room' : B.area) : undefined;
  }
  _respawnEvent(e, used, area) {
    if (!area) area = this._areaFor(e);
    const l = this._spots(area || (e.mk ? e.den : undefined)); let free = used ? l.filter((x) => !used.includes(x)) : l, at = null;
    if (e.mk && !area) { // a monster never pops up on top of somebody: the spot furthest from every ape and from where apes are being sent
      const bm = this._btmPlace(e.den), own = bm && Array.isArray(bm.monsterSpawns) ? bm.monsterSpawns.filter(okSpot).map((x) => (x.pos ? x : { pos: x, yaw: rand(-3, 3) })) : []; // a Be the Monster map: its monster spawns only
      const far = (this.world.monsterSpawns && this.world.monsterSpawns[e.den]) || [], all = own.length ? own : l.concat(far.map((p) => ({ pos: p, yaw: rand(-3, 3) }))); let bs = -1;
      for (const x of all) { let d = 60; for (const o of this.list) if (o !== e && !o.dead && (!o.isPlayer || o.poseOk)) d = Math.min(d, o.pos.distanceTo(x.pos)); if (used) for (const u of used) d = Math.min(d, u.pos.distanceTo(x.pos)); d += rand(0, 2); if (d > bs) { bs = d; at = x; } }
      free = [at];
    }
    at ||= pick(free.length ? free : l); if (used) used.push(at);
    const j = free.length > 1 || e.mk ? 0.15 : 0.6; this.emit('respawn', { v: e.id, at: [at.pos.x + rand(-j, j), at.pos.y + 0.62, at.pos.z + rand(-j, j), at.yaw || 0], rot: e.infected });
  }
  _spawnBot(b) {
    let n = 0; const area = MODES[this.mode].area;
    for (let i = 0; i < 24; i++) { n = this.graph.random(area); if (this.graph.nodes[n].n.y < 0.6 || b.ban(n)) continue; let near = 99; for (const e of this.list) if (e !== b && !e.dead) near = Math.min(near, this.graph.perch[n].distanceTo(e.pos)); if (near > (area === 'lobby' ? 1.6 : 6)) break; }
    b.goal.area = area; b.place(n); b.mem.clear(); b.needsRescue = false; b.protect = 3;
  }
  _finish(win, how, data) { if (this.phase === 'over') return; this.phase = 'over'; this.phaseT = 0; this.dirty = true; this.emit('end', { win, how, ...data }); }
  _boost(e) { e.boost = e.infected || e.it ? 1.25 : 1; }
  _makeIt(e, by) { for (const x of this.list) if (x.it) { x.it = false; this._boost(x); } e.it = true; e.noTagBack = by; e.tagBackT = 3; e.protect = Math.max(e.protect, 0.5); this._boost(e); this.dirty = true; }

  // --- be the monster: rounds in CASUAL (update 10) ---------------------------
  // idle -> START -> mapvote (BTM.mapvote s) -> modevote (BTM.modevote s) -> roles (BTM.roles s) -> hunt (BTM.hunt s) in the
  // chosen Be the Monster map -> over (BTM.over s) -> idle, everybody back in the monster room. Every player in the room
  // (the server room) goes. ms: this round's monsters (id -> kind; INFECTION adds the risen), st: the ones it started with,
  // imp: the IMPOSTER (host memory only: the snapshot carries ih, a hash of the token only the imposter's headset was told).
  _btm0() {
    return { ph: 'idle', t: 0, m: null, k: null, ms: new Map(), st: [], q: new Map(), qm: new Map(), pref: new Map(), mv: new Map(), dv: new Map(), map: null, area: null, mode: null, one: false,
      imp: null, tok: null, ih: null, lost: 0, blood: 0, rise: new Map(), last: [], real: false, n0: 0, apes: new Map(), end: null, rows: null, rid: 0, la: null };
  }
  _btmRow() {
    const B = this.btm; if (B.ph === 'idle' && !B.q.size && !this.grabs.length) return null; // g also carries map monsters' fists
    const hide = B.mode === 'imposter' && B.imp && (B.ph === 'roles' || B.ph === 'hunt'), a = [...B.apes].map(([id, x]) => [id, x.c ? 1 : 0, +x.s.toFixed(1)]); // IMPOSTER: the imposter is one more ape row, in id order, and n0 counts it, so the list gives nothing away
    if (hide) { a.push([B.imp, 0, 0]); a.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)); }
    return { ph: B.ph, t: +Math.max(0, (PHASE[B.ph] || 0) - B.t).toFixed(1), m: B.m, k: B.k, mp: B.map, md: B.mode, one: B.one ? 1 : 0, rid: B.rid, ms: [...B.ms], st: B.st,
      q: [...B.q].map(([id, k]) => [id, k, B.qm.get(id) || null]), l: hide ? [] : B.last, r: B.real ? 1 : 0, n0: B.n0 + (hide ? 1 : 0), e: B.end, la: B.la, mv: [...B.mv], dv: [...B.dv],
      ih: B.ih, iu: B.mode === 'imposter' && (B.ph === 'roles' || B.ph === 'hunt') && !B.imp ? 1 : 0, rs: [...B.rise].map(([id, t]) => [id, +t.toFixed(1)]),
      a, g: this.grabs.map((g) => [g.m.id, g.side === 'left' ? 0 : 1, g.v.id, +g.t.toFixed(2)]) };
  }
  _btmRestore(b) {
    const B = this.btm = this._btm0(); if (!b || typeof b !== 'object' || !PHASE[b.ph]) return; const str = (x) => typeof x === 'string';
    B.ph = b.ph; B.t = Math.max(0, PHASE[b.ph] - (+b.t || 0)); B.m = str(b.m) ? b.m : null; B.k = monsterInfo(b.k) ? b.k : null; B.map = isBtmMap(b.mp) ? b.mp : null; B.area = this._area(B.map);
    B.mode = isMode(b.md) ? b.md : null; B.one = !!b.one; B.rid = +b.rid || 0; B.last = Array.isArray(b.l) ? b.l.filter(str) : []; B.real = !!b.r; B.n0 = +b.n0 || 0; B.end = b.e || null; B.la = str(b.la) ? b.la : null;
    B.ih = str(b.ih) ? b.ih : null; B.st = Array.isArray(b.st) ? b.st.filter(str) : []; B.blood = rand(BTM.blood[0], BTM.blood[1]);
    const rows = (x) => (Array.isArray(x) ? x.filter((r) => Array.isArray(r) && str(r[0])) : []);
    for (const r of rows(b.ms)) if (monsterInfo(r[1])) B.ms.set(r[0], r[1]);
    for (const r of rows(b.q)) if (monsterInfo(r[1])) { B.q.set(r[0], r[1]); if (isMap(r[2])) B.qm.set(r[0], r[2]); }
    for (const r of rows(b.mv)) if (isBtmMap(r[1])) B.mv.set(r[0], r[1]); for (const r of rows(b.dv)) if (isMode(r[1])) B.dv.set(r[0], r[1]);
    for (const r of rows(b.rs)) B.rise.set(r[0], Math.max(0.2, +r[1] || BTM.rise));
    for (const r of rows(b.a)) B.apes.set(r[0], { c: !!r[1], s: +r[2] || 0 });
    if ((B.ph === 'hunt' || B.ph === 'roles') && (!B.mode || (B.mode === 'imposter' ? !B.ih : !B.ms.size))) { B.ph = 'over'; B.t = 0; B.end = 'gone'; } B.rows = Array.isArray(b.g) ? b.g : null;
    if (B.mode === 'imposter' && B.ih && (B.ph === 'hunt' || B.ph === 'roles')) B.n0 = Math.max(0, B.n0 - 1); // the snapshot counted the imposter among the apes; _found() takes its row out again
  }
  _btmRegrab() { // whoever was in a fist when the old host left still is, if both are here
    const B = this.btm, rows = B.rows; B.rows = null; if (B.ph !== 'hunt' || !rows) return;
    for (const [mid, side, vid, t] of rows) { const m = this.ents.get(mid), v = this.ents.get(vid), s = side ? 'right' : 'left'; if (!m || !v || !this._grabber(m) || v.heldBy || this.grabs.some((g) => g.m === m && g.side === s)) continue; const g = { m, v, side: s, t: +t || 0, shake: 0 }; v.heldBy = g; m.armed[s] = false; this.grabs.push(g); }
  }
  // A new host that is itself the imposter knows it from what its own headset was told.
  _impSelf() { const B = this.btm, v = this.game.view; if (B.mode === 'imposter' && B.ih && !B.imp && v && v.impRid === B.rid && typeof v.impTok === 'string' && fnv(v.impTok) === B.ih) this._found(this.game.myId, v.impTok); }
  _found(id, tok) { const B = this.btm; B.imp = id; B.tok = tok; B.lost = 0; B.apes.delete(id); B.last = [id]; this.dirty = true; }
  // After a host change the imposter's headset says so, with the token only it was given.
  claimImp(id, d) {
    const B = this.btm, tok = d && d.tok, e = this.ents.get(id); if (B.mode !== 'imposter' || B.imp || !B.ih || (B.ph !== 'roles' && B.ph !== 'hunt') || typeof tok !== 'string' || tok.length > 40 || fnv(tok) !== B.ih || !e || !e.isPlayer) return false;
    this._found(id, tok); return true;
  }
  _btmReset() { for (const g of [...this.grabs]) this._release(g, 'end'); this.flames.length = 0; for (const e of this.list) { e.caught = false; e.heldBy = null; } const last = this.btm.last; this.btm = this._btm0(); this.btm.last = last; this.dirty = true; }
  _btmPhase(ph, more) { const B = this.btm; B.ph = ph; B.t = 0; this.dirty = true; if (ph !== 'idle') this.emit('btm', { ph, t: PHASE[ph], n: B.q.size, ...more }); }
  // The map a round is really played in: the Be the Monster map when world.btm has it, else the forest or the ward.
  // world.btm.maps[id] (btmmaps.js) or, where the world only lists them, world.spawn[id] / world.monsterSpawns[id] (world.addArea).
  _btmPlace(id) {
    const W = this.world; if (!isBtmMap(id)) return null; const m = W.btm && W.btm.maps ? W.btm.maps[id] : null; if (m && Array.isArray(m.spawns) && m.spawns.some(okSpot)) return m;
    const s = W.spawn && W.spawn[id]; return Array.isArray(s) && s.some(okSpot) ? { spawns: s, monsterSpawns: (W.monsterSpawns && W.monsterSpawns[id]) || [] } : null;
  }
  _area(map) { if (!map) return null; if (this._btmPlace(map)) return map; const i = Math.max(0, btmMaps().findIndex((m) => m.id === map)); return MAPS[i % MAPS.length]; }
  // Where the monster room's doorway lands you (main.js gives the Game the room), else the Stump.
  _arrival() {
    const R = this.game.room, p = R && Array.isArray(R.portals) ? R.portals.find((x) => x && x.name === 'in') : null, to = p && p.to;
    if (to && to.pos && Number.isFinite(to.pos.x + to.pos.y + to.pos.z)) return { pos: new Vector3(to.pos.x, to.pos.y - 0.62, to.pos.z), yaw: to.yaw || 0 }; // respawn adds the 0.62 back
    const s = this.world.spawn.lobby; return Array.isArray(s) ? s[0] : s;
  }
  // Somebody pressed START on the big button (update 10). Votes: one each, changeable until the vote closes.
  startBtm(id, d) {
    const e = this.ents.get(id); if (!e || !e.isPlayer) return false; this._prefer(id, d);
    if (this.mode !== 'CASUAL') { if (!e.local) { this.emit('refuse', { v: id, why: 'WAIT FOR CASUAL' }); return false; } this.game.settings.set('mode', 'CASUAL'); this.start('CASUAL'); }
    const B = this.btm; if (B.ph !== 'idle') return false;
    B.mv.clear(); B.dv.clear(); B.map = B.area = B.mode = null; B.rid = 1 + ((Math.random() * 1e9) | 0); this._btmPhase('mapvote', { by: id }); return true;
  }
  voteMap(id, d) { const B = this.btm, e = this.ents.get(id), m = d && d.m; this._prefer(id, d); if (B.ph !== 'mapvote' || !e || !e.isPlayer || !isBtmMap(m)) return false; if (B.mv.get(id) !== m) { B.mv.set(id, m); this.dirty = true; } return true; }
  voteMode(id, d) { const B = this.btm, e = this.ents.get(id), m = d && d.m; this._prefer(id, d); if (B.ph !== 'modevote' || !e || !e.isPlayer || !isMode(m)) return false; if (B.dv.get(id) !== m) { B.dv.set(id, m); this.dirty = true; } return true; }
  _prefer(id, d) { const k = d && d.mk; if (typeof k === 'string' && monsterInfo(k)) this.btm.pref.set(id, k); } // the monster chosen on the pedestals (unlocked on that headset): what an INFECTION catch rises as
  // Most votes wins; a tie, or no votes at all, is settled at random. Votes of players who left don't count.
  _tally(votes, ids) { const n = new Map(ids.map((i) => [i, 0])); for (const [id, v] of votes) if (n.has(v) && (this.ents.has(id) || this.held.has(id))) n.set(v, n.get(v) + 1); const top = Math.max(...n.values()); return pick(ids.filter((i) => n.get(i) === top)); }
  _btmStep(dt) {
    const B = this.btm; B.t += dt;
    for (const id of [...B.q.keys()]) if (!this.ents.has(id) && !this.held.has(id)) { B.q.delete(id); B.qm.delete(id); this.dirty = true; }
    for (const V of [B.mv, B.dv, B.pref]) for (const id of [...V.keys()]) if (!this.ents.has(id) && !this.held.has(id)) { V.delete(id); this.dirty = true; } // a vote leaves with its player
    if (B.ph === 'mapvote') { if (B.t >= BTM.mapvote) { B.map = this._tally(B.mv, btmMaps().map((m) => m.id)); B.area = this._area(B.map); this._btmPhase('modevote', { map: B.map }); } }
    else if (B.ph === 'modevote') { if (B.t >= BTM.modevote) { B.mode = this._tally(B.dv, BTM_MODES.map((m) => m.id)); this._roles(); } }
    else if (B.ph === 'roles') { if (!this._gone(dt) && B.t >= BTM.roles) this._hunt(); }
    else if (B.ph === 'over') { if (B.t >= BTM.over) this._btmIdle(); }
    else if (B.ph === 'hunt') this._huntStep(dt);
  }
  // Roles: the monsters (or the imposter) are picked. Volunteers first, at random, last round's ones less likely; nobody
  // volunteered: a random player as Bone Guy. TWO MONSTERS with fewer than 3 players plays as ONE.
  _roles() {
    const B = this.btm, players = this.list.filter((e) => e.isPlayer); if (!players.length) { this._btmIdle(); return; }
    for (const g of [...this.grabs]) this._release(g, 'end'); this.flames.length = 0;
    const n = players.length, was = new Set(B.last), draw = (pool) => { const w = pool.map((e) => (was.has(e.id) && n > 1 ? BTM.again : 1)); let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0; while (i < pool.length - 1 && (r -= w[i]) >= 0) i++; return pool.splice(i, 1)[0]; };
    B.ms.clear(); B.st = []; B.imp = B.tok = B.ih = null; B.lost = 0; B.rise.clear(); B.la = null; B.one = false; B.m = B.k = null;
    if (B.mode === 'imposter') { const e = draw([...players]); B.imp = e.id; B.tok = token(); B.ih = fnv(B.tok); B.last = [e.id]; }
    else {
      let want = 1; if (B.mode === 'two') { if (n >= 3) want = 2; else B.one = true; }
      const vol = players.filter((e) => B.q.has(e.id)), rest = players.filter((e) => !B.q.has(e.id));
      while (B.ms.size < want && vol.length) { const e = draw(vol); B.ms.set(e.id, B.q.get(e.id)); }
      while (B.ms.size < want && rest.length) { const e = draw(rest); B.ms.set(e.id, 'choirmaw'); }
      for (const id of B.ms.keys()) { B.q.delete(id); B.qm.delete(id); } B.st = [...B.ms.keys()]; B.last = [...B.st]; [B.m, B.k] = [...B.ms][0];
    }
    const apes = players.filter((e) => !B.ms.has(e.id) && e.id !== B.imp);
    B.ph = 'roles'; B.t = 0; B.end = null; B.n0 = apes.length; B.real = n >= BTM.players; B.apes = new Map(apes.map((e) => [e.id, { c: false, s: 0 }])); this.stats.hunts++;
    for (const e of players) { e.caught = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; e.fell = null; }
    for (const [id, kind] of B.ms) { const m = this.ents.get(id); m.mk = kind; m.dead = false; m.den = B.area; m.flameAt = m.slamAt = -99; m.armed.left = m.armed.right = true; this.emit('become', { v: id, mk: kind, q: 1 }); }
    if (B.imp) { const e = this.ents.get(B.imp); e.armed.left = e.armed.right = true; }
    this._monsters(); this.emit('btm', { ph: 'roles', t: BTM.roles, md: B.mode, map: B.map, ms: [...B.ms], n: apes.length, one: B.one ? 1 : 0, real: B.real ? 1 : 0, rid: B.rid });
    if (B.imp) this._tell(B.imp, 'imposter', { tok: B.tok, rid: B.rid }); // nobody else is told
    this.dirty = true;
  }
  // An event for one headset only (never `emit`, which every headset and the host's own screen get).
  _tell(id, k, d) { const g = this.game; if (id === g.myId) g.show(k, d); else if (g.net.state === 'online') g.net.sendEvent('fx', { ...d, k }, id); }
  // Everybody in the round goes to the map: apes (and the imposter, one of them) spread over its spawns, monsters to its monster spawns.
  _hunt() {
    const B = this.btm; for (const g of [...this.grabs]) this._release(g, 'end'); this.flames.length = 0;
    B.ph = 'hunt'; B.t = 0; B.blood = rand(BTM.blood[0], BTM.blood[1]); const used = [], apes = [...B.apes.keys()]; if (B.imp) apes.splice((Math.random() * (apes.length + 1)) | 0, 0, B.imp);
    this.emit('btm', { ph: 'hunt', v: B.m, mk: B.k, ms: [...B.ms], md: B.mode, map: B.map, t: BTM.hunt, n: B.n0, real: B.real ? 1 : 0, one: B.one ? 1 : 0, rid: B.rid });
    for (const id of apes) { const e = this.ents.get(id); if (!e) continue; e.caught = false; e.dead = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; this._respawnEvent(e, used, B.area); }
    for (const id of B.ms.keys()) { const m = this.ents.get(id); if (!m || !m.mk) continue; m.den = B.area; m.dead = false; m.protect = 3; this._respawnEvent(m, used); }
    this.dirty = true;
  }
  // A round whose monsters (or imposter) have all left for good is over. After a host change the imposter has
  // BTM.impLost s to say who it is.
  _gone(dt) {
    const B = this.btm, here = (id) => this.ents.has(id) || this.held.has(id);
    if (B.mode === 'imposter') { if (B.imp ? !here(B.imp) : (B.lost += dt) > BTM.impLost) { this._btmEnd('gone'); return true; } return false; }
    for (const [id, k] of [...B.ms]) { const e = this.ents.get(id); if (e ? e.mk !== k && !B.rise.has(id) : !this.held.has(id)) { B.ms.delete(id); this.dirty = true; } }
    if (!B.ms.size) { this._btmEnd('gone'); return true; } return false;
  }
  _huntStep(dt) {
    const B = this.btm; if (this._gone(dt)) return;
    if (B.imp && (B.blood -= dt) <= 0) { B.blood = rand(BTM.blood[0], BTM.blood[1]); this.emit('blood', { v: B.imp, s: BTM.bloodFor }); } // the imposter's eyes, for everybody to see
    for (const [id, t] of [...B.rise]) { const e = this.ents.get(id); if (!e) { if (!this.held.has(id)) B.rise.delete(id); continue; } if (t - dt > 0) B.rise.set(id, t - dt); else { B.rise.delete(id); this._rise(e); } }
    let left = 0, one = null;
    for (const [id, a] of B.apes) {
      const e = this.ents.get(id); if (!e) { if (!this.held.has(id)) { B.apes.delete(id); this.dirty = true; } else if (!a.c) { left++; one = id; } continue; }
      if (!a.c) { left++; one = id; if (!e.dead && e.poseOk && this.game.inStump(e.pos)) a.s += dt; }
    }
    if (left === 1 && B.n0 > 1 && B.la !== one) { B.la = one; this.dirty = true; } // the last ape alive
    if (B.n0 && !B.apes.size) this._btmEnd('empty'); else if (B.apes.size && !left) this._btmEnd('monster'); else if (B.t >= BTM.hunt) this._btmEnd(B.n0 ? 'apes' : 'practice');
  }
  // INFECTION: a caught ape gets up where it fell as a monster: the one it volunteered as or chose on the pedestals, else Bone Guy.
  _rise(e) {
    const B = this.btm, c = [B.q.get(e.id), B.pref.get(e.id)].find((k) => monsterInfo(k)), kind = c || 'choirmaw', at = e.fell || e.pos;
    e.mk = kind; e.den = B.area; e.dead = false; e.caught = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 2; e.flameAt = e.slamAt = -99; e.armed.left = e.armed.right = true; e.fell = null; B.ms.set(e.id, kind); B.q.delete(e.id); B.qm.delete(e.id);
    _a.copy(at); _a.y += 0.2; const y = this.game.collider && this.game.collider.rayCast(_a, DOWN, 3, _hit) ? _hit.point.y : at.y - 0.6;
    this.emit('become', { v: e.id, mk: kind, rise: 1 }); this.emit('respawn', { v: e.id, at: [+at.x.toFixed(3), +(y + 0.62).toFixed(3), +at.z.toFixed(3), e.quat ? Math.atan2(-_dir.set(0, 0, -1).applyQuaternion(e.quat).x, -_dir.z) : 0] }); this.dirty = true;
  }
  // XP (LEVELS.xp, 2+ players): the monster side (the starting monsters, or the imposter) gets monsterWin when no ape is
  // left, else monsterTry; INFECTION's risen apes get `infected` when the monsters win. Apes get apesWin (+ survive if
  // they lived and did not camp the Stump) when the clock runs out; in INFECTION an ape that rose gets nothing for that.
  // Every catch pays `catch` to whoever made it (risen apes too). Forfeits, empty rooms and practice pay nothing.
  _btmEnd(how) {
    const B = this.btm; if (B.ph !== 'hunt' && B.ph !== 'roles') return; B.ph = 'over'; B.t = 0; B.end = how; for (const g of [...this.grabs]) this._release(g, 'end'); this.flames.length = 0;
    for (const id of B.rise.keys()) { const e = this.ents.get(id); if (e && e.dead) e.respawn = 1; } B.rise.clear();
    const X = LEVELS.xp, give = (id, xp, why) => { if (xp > 0) this.emit('reward', { v: id, xp, why }); }; let alive = 0; for (const a of B.apes.values()) if (!a.c) alive++;
    this.emit('btmend', { how, v: B.m, mk: B.k, ms: [...B.ms], st: B.st, md: B.mode, imp: B.imp, n: alive, of: B.n0, real: B.real ? 1 : 0, la: alive === 1 ? B.la : null });
    if (B.real && (how === 'monster' || how === 'apes')) {
      const won = how === 'monster', team = B.mode === 'imposter' ? (B.imp ? [B.imp] : []) : B.st;
      for (const id of team) if (this.ents.has(id)) give(id, won ? X.monsterWin : X.monsterTry, won ? (B.mode === 'imposter' ? 'IMPOSTER WINS' : 'MONSTER WINS') : 'GOOD TRY');
      if (won && B.mode === 'infection') for (const id of B.ms.keys()) if (!team.includes(id) && this.ents.has(id)) give(id, X.infected ?? X.monsterTry, 'THE ROT WON');
      if (!won) for (const [id, a] of B.apes) if (this.ents.has(id) && !(B.mode === 'infection' && a.c)) { const lived = !a.c && a.s <= BTM.camp; give(id, X.apesWin + (lived ? X.survive : 0), lived ? 'SURVIVED' : a.c ? 'APES WIN' : 'APES WIN, STUMP CAMPER'); }
    }
    this.dirty = true;
  }
  _btmIdle() { // round over: everybody in it back in the monster room as a gorilla
    const B = this.btm, back = [...B.apes.keys()].filter((id) => !B.ms.has(id)); if (B.imp) back.push(B.imp);
    for (const id of B.ms.keys()) { const m = this.ents.get(id); if (m && m.mk) this._unmonster(m, 'room'); else if (m) back.push(id); }
    for (const id of back) { const e = this.ents.get(id); if (!e) continue; e.caught = false; if (!e.dead) { e.protect = 2; this._respawnEvent(e, null, 'room'); } else e.backTo = 'room'; }
    Object.assign(B, { ph: 'idle', t: 0, m: null, k: null, end: null, map: null, area: null, mode: null, imp: null, tok: null, ih: null, n0: 0, real: false, one: false, la: null, st: [], lost: 0 });
    B.ms.clear(); B.mv.clear(); B.dv.clear(); B.apes.clear(); B.rise.clear(); this.dirty = true; this.emit('btm', { ph: 'idle' });
  }
  _caught(v, by) { // a monster (or the imposter) killed an ape that was in the round: out until the next one (INFECTION: it rises)
    const B = this.btm, a = B.ph === 'hunt' && by && ((B.ms.has(by.id) && by.mk) || by.id === B.imp) && B.apes.get(v.id); if (!a || a.c) return;
    a.c = true; v.caught = true; this.emit('caught', { v: v.id, a: by.id, md: B.mode }); if (B.real) this.emit('reward', { v: by.id, xp: LEVELS.xp.catch, why: 'CAUGHT ' + v.name });
    if (B.mode === 'infection') { B.rise.set(v.id, BTM.rise); v.respawn = 99; v.fell = v.pos.clone(); } this.dirty = true;
  }
  // Who grabs with a fist in a hunt: the round's monsters, and in IMPOSTER the imposter (with Bone Guy's numbers).
  _grabber(m) { const B = this.btm; return !!m && m.isPlayer && !m.dead && B.ph === 'hunt' && (B.ms.has(m.id) ? !!m.mk : m.id === B.imp); }
  _gk(m) { return monsterInfo(m.mk) ? m.mk : 'choirmaw'; }

  // --- monster hands: the grab all three share (and the imposter, as Bone Guy) ----
  _grabStep(dt) {
    const live = this.btm.ph === 'hunt';
    for (const g of [...this.grabs]) {
      const { m, v, side } = g; if (m.npc) continue; // map monsters' fists: _npcGrabStep
      if (!live || !this._grabber(m) || v.dead || !this.ents.has(m.id) || !this.ents.has(v.id)) { this._release(g, 'gone'); continue; } const gk = this._gk(m);
      if (m.pose.fingers[side].grip < GRAB.open) { this._release(g, 'open', m.hvel[side]); continue; }
      g.t += dt; g.shake += (Math.max(0, v.shake.left - GRAB.shake) + Math.max(0, v.shake.right - GRAB.shake)) * dt;
      if (g.shake >= GRAB.free[gk]) { v.grabSafe = this.now + GRAB.safe; _a.subVectors(v.pos, m.pos).setY(0); if (_a.lengthSq() < 1e-4) _a.set(0, 0, 1); _a.normalize().multiplyScalar(3); _a.y = 2.4; this._release(g, 'struggle', _a); continue; }
      if (g.t >= GRAB.hold[gk]) { this._release(g, 'kill'); m.kills++; if (m.mk) m.score++; this.burst(v, _a.subVectors(v.pos, m.pos).normalize(), m); } // the imposter's score stays put: the snapshot must not give it away
    }
    if (!live) return;
    for (const m of this.list) { if (!this._grabber(m) || !m.poseOk || m.protect > 2) continue; for (const side of SIDES) this._grabTry(m, side); }
  }
  _grabTry(m, side) {
    const grip = m.pose.fingers[side].grip; if (grip < GRAB.rearm) m.armed[side] = true; if (!m.armed[side] || grip <= GRAB.close || this.grabs.some((g) => g.m === m && g.side === side)) return;
    const h = m.pose[side].pos; let best = null, bd = 1e9;
    for (const v of this.list) {
      if (v === m || v.mk || v.dead || v.escaped || v.caught || v.heldBy || v.protect > 0 || (v.isPlayer && !v.poseOk) || this.now < (v.grabSafe || 0) || h.distanceToSquared(v.pos) > 1.5 || this.game.inStump(v.pos)) continue;
      const r = GRAB.reach + (m.local && v.local ? 0 : GRAB.slack), d = bodyDist2(h, v.pos); if (d < r * r && d < bd) { bd = d; best = v; }
    }
    if (!best) return; const g = { m, v: best, side, t: 0, shake: 0 }; m.armed[side] = false; best.heldBy = g; this.grabs.push(g); this.stats.grabs++;
    this.emit('grab', { a: m.id, v: best.id, side, p: arr(h), mk: m.mk || null }); this.dirty = true;
  }
  _release(g, why, vel) {
    const i = this.grabs.indexOf(g); if (i < 0) return; this.grabs.splice(i, 1); if (g.v.heldBy === g) g.v.heldBy = null; this.dirty = true; if (why === 'kill') return;
    const k = _b.set(0, 0, 0); if (vel) { k.copy(vel); if (k.lengthSq() > 100) k.setLength(10); } if (why === 'hit') k.set(0, 2.5, 0);
    this.emit('release', { a: g.m.id, v: g.v.id, side: g.side, why, p: arr(g.m.pose[g.side].pos), kb: arr(k), mk: g.m.mk || null });
  }
  _dropGrabs(e, why) { for (const g of [...this.grabs]) if (g.m === e || g.v === e) this._release(g, why); }
  // A monster's heavy blow that is not a hand: an arm comes off, or the ape bursts if one is already gone.
  _harm(a, v, dir, point) {
    if (v.mk || v.dead || v.protect > 0) return; if (v.claw.left || v.claw.right) { a.kills++; if (this.mode === 'CASUAL') a.score++; this.burst(v, dir, a); this.dirty = true; return; }
    const s = _c.subVectors(point, v.pos).dot(_b.set(1, 0, 0).applyQuaternion(v.quat)) < 0 ? 'left' : 'right'; v.claw[s] = true; this.stats.severs++; this.emit('sever', { a: a.id, v: v.id, side: s, d: arr(dir) }); this.dirty = true;
  }
  _target(v, from) { return v !== from && !v.mk && !v.dead && !v.escaped && !v.caught && !(v.isPlayer && !v.poseOk) && !this.game.inStump(v.pos); }
  _nearHand(e, p, r) { return e.hands.left.pos.distanceTo(p) < r || e.hands.right.pos.distanceTo(p) < r; }
  // Knuckle Guy's fist came down hard on something (his own headset felt it). Everyone close is thrown; right under it, crushed.
  slam(from, d) {
    const e = this.ents.get(from), no = () => { this.stats.refused++; return false; };
    if (!e || !e.isPlayer || e.mk !== 'knucklewright' || e.dead || !d || !finite3(d.p) || !Number.isFinite(d.s) || this.now - (e.slamAt ?? -99) < CRUSH.cooldown - 0.3) return no();
    const p = new Vector3().fromArray(d.p); if (!this._nearHand(e, p, 1.2)) return no();
    e.slamAt = this.now; this._crush(e, p, Math.max(0.2, Math.min(1, d.s))); return true;
  }
  _crush(e, p, s, soft) { // soft: knock-back only (an NPC's fist already hit whoever it came down on)
    const R = CRUSH.radius(s), hits = [], under = []; this.stats.slams++;
    for (const v of this.list) {
      if (!this._target(v, e) || v.protect > 0 || v.heldBy) continue; const dist = Math.sqrt(bodyDist2(p, v.pos)); if (dist > R) continue;
      const f = 1 - dist / R, k = _a.subVectors(v.pos, p).setY(0); if (k.lengthSq() < 1e-4) k.set(rand(-1, 1), 0, rand(-1, 1)); k.normalize().multiplyScalar(2 + 7 * f * s); k.y = 2 + 5 * f * s;
      hits.push([v.id, ...arr(k)]); if (v.isBot) v.knock(k); if (dist < 0.35 + 0.35 * s) under.push(v);
    }
    this.emit('crush', { a: e.id, p: arr(p), s: +s.toFixed(2), hits }); if (!soft) for (const v of under) this._harm(e, v, DOWN, p);
  }
  // Fire Guy let a burst go from his hand. The host flies it, so everyone agrees on what it hit.
  flame(from, d) {
    const e = this.ents.get(from), no = () => { this.stats.refused++; return false; };
    if (!e || !e.isPlayer || e.mk !== 'tallow' || e.dead || !d || !finite3(d.p) || !finite3(d.d) || this.now - (e.flameAt ?? -99) < FLAME.cooldown - 0.3) return no();
    const p = new Vector3().fromArray(d.p), dir = new Vector3().fromArray(d.d), l = dir.length(); if (!(l > 0.5 && l < 2) || !this._nearHand(e, p, 1.2)) return no();
    e.flameAt = this.now; this._throw(e, p, dir.multiplyScalar(1 / l), Math.max(0.3, Math.min(1, +d.s || 0.3))); return true;
  }
  _throw(e, p, dir, s) { const id = ++this.flameN; this.stats.flames++; this.flames.push({ id, a: e, p, d: dir, s, gone: 0 }); this.emit('flame', { a: e.id, id, p: arr(p), d: arr(dir), s: +s.toFixed(2) }); }
  // The monsters nobody plays use their specials too, but only on prey they can see, and only after a tell:
  // Fire Guy lifts a hand and charges it (0.7 s) before he throws; Knuckle Guy rears a fist up before it comes down.
  _npcPowers(m, dt) {
    if (m.dead || !m.awake || m.stun > 0 || m.holding || this.mode !== 'CASUAL') { m.charging = 0; m.slamHand = null; return; } const H = m.hunter; const prey = m.mood === 'chase' && m.prey ? m.knows(m.prey.id) : null;
    if (m.mk === 'tallow') {
      if (m.charging > 0) { const h = m.hands.right; h.strike = 0; h.planted = false; h.pos.lerp(_a.copy(m.pos).add(_b.set(0.3, 0.25, 0).applyQuaternion(m.quat)), Math.min(1, dt * 10)); // the hand comes up where you can see it
        if ((m.charging -= dt) > 0) return; m.charging = 0; if (!prey || !prey.visible || !this._target(prey.e, m)) return;
        _c.copy(prey.pos).addScaledVector(prey.vel, Math.min(1.2, prey.dist / FLAME.speed) * m.skill); _c.y -= 0.2; const dir = _c.sub(h.pos).normalize(), from = h.pos.clone().addScaledVector(dir, 0.12);
        if (this.graph.clear(from, prey.pos)) this._throw(m, from, dir.clone(), m.hunter ? rand(0.35, 0.8) : rand(0.4, 0.85)); /* a hunter throws twice as often, so its big ones (0.75+: an arm) are rarer */ m.flameAt = this.now; return; }
      if (prey && prey.visible && prey.dist > (H ? 3.5 : 4) && prey.dist < (H ? 15 : 13) && this.now - (m.flameAt ?? -99) > FLAME.cooldown * (H ? rand(1, 1.5) : rand(1.4, 2.4)) && this._target(prey.e, m) && this.graph.clear(m.pos, prey.pos)) { m.charging = H ? 0.55 : 0.7; m.flameAt = this.now; this.emit('tell', { a: m.id, p: arr(m.pos) }); }
    } else if (m.mk === 'knucklewright') {
      const h = m.slamHand; if (h) { if (h.strike > 0) return; m.slamHand = null; _a.copy(h.pos); if (this.game.collider.rayCast(_a.setY(_a.y + 0.3), DOWN, 0.9, _hit)) this._crush(m, _hit.point.clone(), 0.55, true); return; }
      if (prey && prey.visible && prey.dist < (H ? 3 : 2.6) && this.now - (m.slamAt ?? -99) > CRUSH.cooldown * (H ? rand(1, 1.6) : rand(1.5, 2.5)) && this._target(prey.e, m)) {
        _c.copy(prey.pos).addScaledVector(prey.vel, 0.4); if (!this.game.collider.rayCast(_c, DOWN, 2, _hit)) return; m.slamAt = this.now;
        if (m.strikeAt(_hit.point.clone(), 7.5, 0.5)) { m.slamHand = m.hands.left.strike > 0 && m.hands.left.strikeAt.distanceToSquared(_hit.point) < 1e-6 ? m.hands.left : m.hands.right; this.emit('tell', { a: m.id, p: arr(m.pos) }); }
      }
    }
  }
  _flameStep(dt) {
    for (const f of [...this.flames]) {
      const r = FLAME.radius(f.s), step = Math.min(FLAME.speed * dt, FLAME.range - f.gone); let best = step, who = null, wall = false;
      if (this.game.collider.rayCast(f.p, f.d, step + r * 0.5, _hit)) { best = Math.max(0, _hit.distance - r * 0.5); wall = true; }
      for (const v of this.list) {
        if (!this._target(v, f.a) || f.p.distanceToSquared(v.pos) > (step + 2) * (step + 2)) continue;
        _c.copy(v.pos); _c.y -= 0.2; const t = Math.max(0, Math.min(best, _a.subVectors(_c, f.p).dot(f.d))); _b.copy(f.p).addScaledVector(f.d, t);
        if (bodyDist2(_b, v.pos) < (r + 0.1) * (r + 0.1) && t <= best) { best = t; who = v; }
      }
      f.p.addScaledVector(f.d, best); f.gone += best;
      if (who || wall) this._flameHit(f, who); else if (f.gone >= FLAME.range - 1e-3) this.flames.splice(this.flames.indexOf(f), 1); // fizzled out: every headset ends it alone
    }
  }
  _flameHit(f, v) {
    this.flames.splice(this.flames.indexOf(f), 1); const s = f.s, d = { id: f.id, a: f.a.id, p: arr(f.p), s: +s.toFixed(2), hits: [] }, splash = v ? 0 : 0.5 + 1.1 * s;
    for (const o of this.list) { // the one it hit, and on a wall or floor anybody standing in the splash
      if (!this._target(o, f.a) || o.protect > 0) continue; const dist = o === v ? 0 : Math.sqrt(bodyDist2(f.p, o.pos)); if (o !== v && dist > splash) continue;
      const k = _a.copy(f.d).setY(0); if (o !== v) k.subVectors(o.pos, f.p).setY(0); if (k.lengthSq() < 1e-4) k.set(0, 0, 1); k.normalize().multiplyScalar((2 + 5 * s) * (o === v ? 1 : 0.6 * (1 - dist / splash))); k.y = (1.5 + 2.5 * s) * (o === v ? 1 : 0.6);
      d.hits.push([o.id, ...arr(k)]); if (o.isBot) o.knock(k);
    }
    if (v) d.v = v.id; this.emit('flamehit', d); if (v && s >= BIG_FLAME) this._harm(f.a, v, f.d, f.p);
  }

  // --- step -----------------------------------------------------------------
  update(dt) {
    this.now += dt; this.phaseT += dt; const L = this.list, net = this.game.net, waiting = this.held.size > 0;
    if ((this.rosterT = (this.rosterT || 0) - dt) <= 0) { this.rosterT = 0.5; this.syncRoster(); }
    for (const e of L) {
      if (e.isPlayer) this._track(e, dt, net);
      if (e.protect > 0 && (e.protect -= dt) <= 0) this.dirty = true;
      if (e.tagBackT > 0) e.tagBackT -= dt; if (e.it && this.phase === 'play') e.itTime += dt;
      if (e.dead && (e.respawn -= dt) <= 0) this._respawn(e);
    }
    if (this.phase === 'wait' && L.length > 1) this.start(this.mode);
    else if (this.phase !== 'wait' && this.mode !== 'CASUAL' && L.length < 2 && !waiting) { this.phase = 'wait'; for (const e of L) { e.it = e.infected = false; this._boost(e); } this.dirty = true; }
    if (this.phase === 'ready' && this.phaseT > 4) { this.phase = 'play'; this.phaseT = 0; this.emit('go', {}); this.dirty = true; }
    if ((this.brainT -= dt) <= 0) { this.brainT = 0.1; const all = this.mode === 'ROT' ? [...L, ...this.mons.filter((m) => m.awake)] : L; for (const b of L) if (b.isBot && !b.dead && !b.escaped) { b.sense(all); this._think(b); } }
    for (const b of L) {
      if (!b.isBot || b.dead || b.escaped) continue;
      b.update(dt); this._act(b); this._botHits(b);
      if (b.needsRescue || b.pos.y < this.world.killY) { b.needsRescue = false; b.dead = true; b.respawn = 1; this.stats.rescues++; this.dirty = true; }
    }
    if (this.phase === 'play' && this.mode !== 'CASUAL') this._rules(dt);
    else if (this.phase === 'over' && this.phaseT > 15) this.start(this.mode);
    if (this.mode === 'CASUAL') this._btmStep(dt); this._grabStep(dt); this._flameStep(dt);
    this._runMonsters(dt);
  }
  // Where a player is and how fast it and its hands go. shake: each hand's speed against the head, for struggling free.
  _track(e, dt, net) {
    if (e.local) { const L = this.game.loco; e.vel.copy(L.velocity); for (const s of SIDES) { e.hvel[s].copy(L[s].velocity).add(L.velocity); e.shake[s] = L[s].velocity.length(); } return; }
    e.prev.copy(e.pos); for (const s of SIDES) e.hprev[s].copy(e.pose[s].pos); if (!net.getPose(e.id, e.pose)) return;
    if (!e.poseOk) { e.poseOk = true; e.prev.copy(e.pos); for (const s of SIDES) e.hprev[s].copy(e.pose[s].pos); }
    _a.subVectors(e.pos, e.prev).multiplyScalar(1 / dt); if (_a.lengthSq() < 400) e.vel.lerp(_a, Math.min(1, dt * 10));
    for (const s of SIDES) { _b.subVectors(e.pose[s].pos, e.hprev[s]).multiplyScalar(1 / dt); if (_b.lengthSq() > 900) continue; e.hvel[s].lerp(_b, Math.min(1, dt * 12)); e.shake[s] += (_b.sub(_a).length() - e.shake[s]) * Math.min(1, dt * 12); }
  }
  _respawn(e) {
    const B = this.btm; if (e.mk && e.isPlayer && !(B.ph === 'hunt' && B.ms.has(e.id))) { this._unmonster(e); return; } // the round is over: back as a gorilla
    e.dead = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; if (e.pendingRot) { e.pendingRot = false; e.infected = true; this._boost(e); }
    const to = e.backTo || (e.caught ? 'room' : undefined); e.backTo = null; // the caught wait for the next round in the monster room
    if (e.isBot) this._spawnBot(e); else this._respawnEvent(e, null, to); this.dirty = true;
  }

  // --- combat ---------------------------------------------------------------
  _friends(a, b) { return !a.npc && !b.npc && (this.mode === 'INFECTION' || this.mode === 'ROT') && a.infected === b.infected; }
  _botHits(b) {
    for (const v of this.list) {
      if (v === b || v.dead || v.escaped || (v.isPlayer && !v.poseOk) || this.game.inStump(v.pos) || b.pos.distanceToSquared(v.pos) > 4) continue;
      for (const side of ['left', 'right']) { const h = b.hands[side]; if (bodyDist2(h.pos, v.pos) > (b.mk ? BIG : TOUCH)) continue; _dir.copy(h.vel).sub(v.vel); if (this._contact(b, side, v, _dir.length(), h.pos, _dir)) break; }
    }
  }
  // A player says their hand hit someone. Believe it only if it could be true.
  request(from, d) {
    const a = this.ents.get(from), no = () => { this.stats.refused++; return false; };
    if (!a || !d || !finite3(d.p) || !finite3(d.d) || !Number.isFinite(d.power) || a.dead || a.escaped || !a.poseOk || a.heldBy) return no(); // in a fist: struggle, don't punch
    const at = new Vector3().fromArray(d.p), side = d.side === 'left' ? 'left' : 'right', speed = Math.max(0, Math.min(14, d.power)); _dir.fromArray(d.d);
    if (a.pos.distanceTo(at) > 2.5) return no();
    const v = this.ents.get(d.target); if (!v || v === a || v.dead || v.escaped || (v.npc && !v.awake) || Math.sqrt(bodyDist2(at, v.pos)) > 0.9) return no();
    return this._contact(a, side, v, speed, at, _dir) || no();
  }
  _contact(a, side, v, speed, point, dir) {
    if ((a.cool.get(v.id) || 0) > this.now) return false;
    if (this.btm.ph === 'hunt' && ((a.caught && v.mk) || (v.caught && a.mk))) return false; // the caught are out of it: no help, no harm
    if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0); dir.normalize(); const base = { a: a.id, v: v.id, side, p: arr(point), d: arr(dir), s: +speed.toFixed(1) };
    if (this.mode === 'TAG' && a.it && this.phase === 'play') {
      if (v.protect > 0 || (a.noTagBack === v && a.tagBackT > 0)) return false;
      a.cool.set(v.id, this.now + 0.5); this._makeIt(v, a); a.protect = 1.2; this.stats.tags++; this.emit('tag', base); return true;
    }
    if (this.mode === 'INFECTION' && a.infected && !v.infected && this.phase === 'play') {
      if (v.protect > 0) return false;
      a.cool.set(v.id, this.now + 0.5); a.score++; v.infected = true; v.protect = 1; this._boost(v); this.stats.tags++; this.dirty = true; this.emit('tag', base); return true;
    }
    const B = this.btm; if (B.ph === 'hunt' && B.mode === 'imposter' && (B.apes.has(a.id) || a.id === B.imp)) return this._impHit(a, v, speed, base, dir); // IMPOSTER: nothing but the imposter's heavy hit does anything
    if (speed < SLAP || v.protect > 0 || a.protect > 2 || this._friends(a, v) || (a.npc && this.phase !== 'play')) return false;
    if (v.mk) { // nothing fights back (update 10): a hand on a monster, any monster, is a dull thud and a nudge, and now it knows where you are
      if (a.mk) return false; // monsters don't fight each other
      a.cool.set(v.id, this.now + 0.42); this.stats.thuds = (this.stats.thuds || 0) + 1; if (v.npc) { _a.copy(dir).setY(0).multiplyScalar(Math.min(0.12, 0.03 + speed * 0.01)); _b.copy(v.pos).add(_a); if (this.graph.clear(v.pos, _b, 0.15)) { v.shy.add(_a); if (v.shy.length() > 0.6) v.shy.setLength(0.6); } }
      if (v.hunter) { if (a.isPlayer && this._edible(v, a)) v.annoyed(a); } else if (v.npc && v.mood !== 'chase') { v.feel('chase'); v.sulk = 0; }
      this.emit('thud', { a: a.id, v: v.id, side, p: arr(point), d: arr(dir), s: +speed.toFixed(1), mk: v.mk }); return true;
    }
    a.cool.set(v.id, this.now + 0.42); this.stats.hits++; const power = Math.min(1, speed / 9), hitDir = dir.clone();
    const heavy = speed >= HEAVY || (a.mk && !v.mk) || (this.mode === 'ROT' && a.infected && speed > 3.4), shove = hitDir.clone().multiplyScalar(1.2 + power * 4); shove.y = Math.max(1, dir.y * 3 + 1.4); if (a.npc) this.stats.npcHits++;
    base.kb = arr(shove); this.emit('hit', base); if (v.isBot) { v.knock(shove); v.grudge = a; v.grudgeT = 7 + 6 * v.nerve; }
    if (heavy) {
      if (v.claw.left || v.claw.right) { a.kills++; if (this.mode === 'CASUAL') a.score++; this.burst(v, hitDir, a); if (a.hunter) a.fed(); else if (a.npc) { a.feel('feed'); a.full = rand(3.5, 5.5); a.after = 6; } }
      else { if (a.hunter) a.tasted(); else if (a.npc) { a.feel('feed'); a.full = rand(0.7, 1.4); a.after = 1.6; } const s = _a.subVectors(point, v.pos).dot(_b.set(1, 0, 0).applyQuaternion(v.quat)) < 0 ? 'left' : 'right'; v.claw[s] = true; this.stats.severs++; this.emit('sever', { a: a.id, v: v.id, side: s, d: base.d }); }
      this.dirty = true;
    }
    return true;
  }
  // IMPOSTER round (update 10): only the imposter can kill, with a heavy hit (or a grab, _grabStep); every other hit in the round does nothing.
  _impHit(a, v, speed, base, dir) {
    const B = this.btm, t = B.apes.get(v.id); if (a.id !== B.imp || !t || t.c || v.dead || v.protect > 0 || a.protect > 2 || speed < HEAVY) return false;
    a.cool.set(v.id, this.now + 0.42); this.stats.hits++; const shove = dir.clone().multiplyScalar(1.2 + Math.min(1, speed / 9) * 4); shove.y = Math.max(1, dir.y * 3 + 1.4); base.kb = arr(shove); this.emit('hit', base);
    a.kills++; this.burst(v, dir.clone(), a); return true; // no score: the snapshot must not give the imposter away
  }
  burst(v, dir, by) {
    if (v.dead) return; v.dead = true; v.respawn = v.npc ? 20 : 3; this.stats.bursts++; if (v.npc) this.stats.npcBursts++; if (this.mode === 'ROT' && !v.infected && !v.mk) v.pendingRot = true;
    this._dropGrabs(v, 'gone'); const mk = by && by.mk && !v.mk ? by.mk : undefined; // a monster's kill gets that monster's gore
    this.emit('burst', { a: by ? by.id : 'm', v: v.id, d: arr(dir), p: arr(v.pos), mk }); this.dirty = true;
    if (by && !v.mk) this._caught(v, by); // counts only when a round's monster or the imposter did it
  }

  // --- rules ----------------------------------------------------------------
  _rules(dt) {
    this.time -= dt; const alive = this.list.filter((e) => !e.infected && !e.pendingRot);
    if (this.mode === 'TAG') { if (this.time <= 0) this._finish([...this.list].sort((a, b) => a.itTime - b.itTime)[0].id, 'tag'); }
    else if (this.mode === 'INFECTION') {
      if (!alive.length) { if (!this.held.size) this._finish(this.lastClean, 'allrot'); }
      else if (alive.length === this.list.length && !this.held.size) { const e = pick(this.list); e.infected = true; this._boost(e); this.dirty = true; } // the rotten one left the room
      else { if (alive.length === 1) this.lastClean = alive[0].id; if (this.time <= 0) this._finish(null, 'clean', { n: alive.length }); }
    } else this._rot(dt, alive);
  }
  _rot(dt, alive) {
    let on = 0;
    for (const x of this.gens) {
      if (x.on) { on++; continue; }
      let rate = 0; x.user = null;
      for (const e of alive) { if (e.dead || e.escaped) continue; for (const s of ['left', 'right']) if (e.hands[s].pos.distanceToSquared(x.pos) < 0.72) { const r = e.isPlayer ? 1 / 16 : 1 / 30; if (r > rate) { rate = r; x.user = e; } break; } }
      if (!rate) continue; x.progress = Math.min(1, x.progress + rate * dt);
      if (x.progress >= 1) { x.on = true; on++; this.noise = x.node; this.dirty = true; this.emit('gen', { i: x.i, n: this.gens.filter((q) => q.on).length, of: this.gens.length }); }
    }
    if (!this.exitsOpen && on === this.gens.length) { this.exitsOpen = true; this.exitT = 45; this.dirty = true; this.emit('exits', {}); }
    if (this.exitsOpen) { this.exitT -= dt; for (const e of alive) if (!e.dead && !e.escaped) for (const x of this.exits) if (e.pos.distanceToSquared(x.pos) < 3.6) { e.escaped = true; e.score++; this.dirty = true; this.emit('escape', { v: e.id }); break; } }
    if ((!alive.some((e) => !e.escaped) && !this.held.size) || (this.exitsOpen && this.exitT <= 0) || this.time <= 0) this._finish(null, 'rot', { out: this.list.filter((e) => e.escaped).length, of: this.list.length });
  }

  // --- bot brains: everything goes through b.mem, i.e. what that bot has seen or heard ------------------------------
  _pick(b, test, cost) { let best = null, bd = 1e9; for (const m of b.mem.values()) { if (m.t < 0 || (m.e.npc && !b.npc) || !test(m.e)) continue; let d = m.dist + (cost ? cost(m.e) : 0) + (b.now - m.t) * 1.5; if (m.e.id === b.goal.key) d *= 0.75; if (d < bd) { bd = d; best = m; } } return best; }
  _go(b, type, m) { const g = b.goal; b.setGoal(type, m.e.id); g.point.copy(m.pos); g.vel.copy(m.vel); g.dist = m.dist; b.look = type === 'chase' && m.visible && m.dist < 5 ? g.point : null; }
  _hunters(b, e) { let n = 0; for (const o of this.list) if (o !== b && o.isBot && !o.dead && o.goal.type === 'chase' && o.goal.key === e.id) n++; return n; }
  _think(b) {
    const area = MODES[this.mode].area, roam = () => b.setGoal('wander'); b.goal.area = area; b.goal.avoid = null; b.look = null; b.flank = false;
    if (b.grudgeT > 0) b.grudgeT -= 0.1; else b.grudge = null;
    if (this.phase === 'over' || this.phase === 'wait') return roam();
    const soft = (e) => (e.protect > 0 ? 6 : 0);
    if (this.phase === 'ready' && (b.it || b.infected)) return b.setGoal('hold');
    if (this.mode === 'TAG') {
      if (b.it) { const m = this._pick(b, (e) => !(e === b.noTagBack && b.tagBackT > 0), soft); return m ? this._go(b, 'chase', m) : roam(); }
      const m = this._pick(b, (e) => e.it); return m && m.dist < (b.goal.type === 'flee' ? 13 : 9 - b.nerve * 3) ? this._go(b, 'flee', m) : roam();
    }
    if (b.infected) { // spread out: a second hunter cuts the corner, a third finds someone else
      const m = this._pick(b, (e) => !e.infected, (e) => soft(e) + this._hunters(b, e) * 5); if (!m) return roam();
      this._go(b, 'chase', m); b.flank = this._hunters(b, m.e) > 0; return;
    }
    const foe = this._pick(b, (e) => e.infected);
    if (this.mode === 'INFECTION') return foe && foe.dist < (b.goal.type === 'flee' ? 14 : 11 - b.nerve * 3) ? this._go(b, 'flee', foe) : roam();
    const h = b.knows('m');
    if (this.exitsOpen) {
      let ex = null; for (const x of this.exits) if (x.node >= 0 && this.graph.comp[x.node] === this.graph.comp[b.node] && (!ex || x.pos.distanceTo(b.pos) < ex.pos.distanceTo(b.pos))) ex = x; if (!ex) return roam();
      if (h) b.goal.avoid = h.pos; if (b.node !== ex.node) return b.setGoal('goto', null, ex.node);
      b.setGoal('hold'); if (b.state === 'perch' && b.pounceCool <= 0) b.pounce(ex.pos, _a.set(0, 0, 0)); return;
    }
    if (h && h.dist < (b.goal.type === 'flee' ? 11 : h.visible ? 9 - b.nerve * 3 : 5)) return this._go(b, 'flee', h);
    if (foe && foe.dist < 5) return this._go(b, 'flee', foe);
    if (!b.job || b.job.on || Math.random() < 0.003) { // share the generators out
      let best = null, bs = 1e9; for (const x of this.gens) { if (x.on || x.node < 0 || this.graph.comp[x.node] !== this.graph.comp[b.node]) continue; let s = x.pos.distanceTo(b.pos) * 0.3 - x.progress * 4 + rand(0, 3); for (const o of this.list) if (o !== b && o.isBot && !o.dead && !o.infected && o.job === x) s += 6; if (s < bs) { bs = s; best = x; } } b.job = best;
    }
    if (!b.job || this.graph.comp[b.job.node] !== this.graph.comp[b.node]) return roam();
    if (h) b.goal.avoid = h.pos; if (b.node === b.job.node && b.state === 'perch') { b.setGoal('hold'); b.look = b.job.pos; } else b.setGoal('goto', null, b.job.node);
  }
  _act(b) { // what the hands do on top of getting around
    if (this.phase !== 'play') return; const g = b.goal;
    if (this.mode === 'ROT' && g.type === 'hold' && b.job && !b.job.on && b.state === 'perch') { // work the crank
      const h = b.hands.right, a = this.phaseT * 5.5; h.planted = true; h.plant.copy(b.job.pos); _a.subVectors(b.pos, h.plant); const l = _a.length();
      h.plant.addScaledVector(_a, Math.max(0, l - 0.95) / (l || 1)); h.plant.y += Math.sin(a) * 0.09; h.plant.addScaledVector(_c.set(-_a.z, 0, _a.x).normalize(), Math.cos(a) * 0.09); return;
    }
    if (g.type !== 'chase' && !(g.type === 'flee' && g.dist < 1.3 && b.nerve > 0.35 && this.mode !== 'TAG' && Math.random() < 0.012)) return;
    const m = b.knows(g.key); if (!m || !m.visible || m.e.npc) return; _a.copy(m.pos); _a.y -= 0.12;
    if (g.type === 'flee') { b.strikeAt(_a, 6.4); return; } // cornered: hit back
    const d = m.pos.distanceTo(b.pos), hunt = b.it || b.infected;
    if (d < 1.4) b.strikeAt(_a, hunt ? (this.mode === 'ROT' ? 5.6 : 4.4) : 6.2);
    else if (d < 2.4 + b.skill * 1.4 && b.pounceCool <= 0 && (b.state === 'perch' || b.state === 'push') && this.graph.clear(b.pos, m.pos, 0.12)) b.pounce(m.pos, m.vel);
  }
}

// ---------------------------------------------------------------------------------------------------------------
class NameTag {
  constructor(scene) {
    this.canvas = document.createElement('canvas'); this.canvas.width = 512; this.canvas.height = 96; this.tex = new CanvasTexture(this.canvas); this.tex.colorSpace = SRGBColorSpace; this.tex.anisotropy = 4;
    this.sprite = new Sprite(new SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, fog: false })); this.sprite.visible = false; this.scene = scene; scene.add(this.sprite); this.text = null;
  }
  set(text, color, talk = this.talk) { // talk: a little speaker mark in front of the name while that player's voice is heard
    const key = text + color + (talk ? '*' : ''); if (key === this.text) return; this.text = key; this.name = text; this.color = color; this.talk = talk; const c = this.canvas.getContext('2d'); c.clearRect(0, 0, 512, 96);
    c.font = '700 60px "Arial Narrow", "Roboto Condensed", Roboto, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = 'rgba(12,6,5,.92)';
    const max = talk ? 410 : 490, w = Math.min(max, c.measureText(text).width), x = talk ? 256 + 36 : 256; c.strokeText(text, x, 50, max); c.fillStyle = color; c.fillText(text, x, 50, max);
    if (talk) { const ix = x - w / 2 - 58; c.save(); c.translate(ix, 50); c.lineCap = 'round'; for (const [pass, col, lw] of [[0, 'rgba(12,6,5,.92)', 15], [1, color, 6]]) { c.strokeStyle = col; c.fillStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(-18, -10); c.lineTo(-8, -10); c.lineTo(4, -21); c.lineTo(4, 21); c.lineTo(-8, 10); c.lineTo(-18, 10); c.closePath(); if (pass) c.fill(); c.stroke(); for (const r of [14, 26]) { c.beginPath(); c.arc(8, 0, r, -0.8, 0.8); c.stroke(); } } c.restore(); }
    this.tex.needsUpdate = true;
  }
  speaking(on) { if (on !== !!this.talk && this.name !== undefined) this.set(this.name, this.color, on); }
  place(head, d) { const s = this.sprite; s.position.copy(head); s.position.y += 0.42; s.material.opacity = d > 12 ? 1 - (d - 12) / 4 : 1; const k = 0.75 + d * 0.045; s.scale.set(0.96 * k, 0.18 * k, 1); }
  dispose() { this.scene.remove(this.sprite); this.tex.dispose(); this.sprite.material.dispose(); }
}

const title = (mk) => { const n = monsterInfo(mk).name.toUpperCase(); return n.startsWith('THE ') ? n : 'THE ' + n; };
const VOICE = { // [wanted sound, stand-in, gain, rate]
  move: { choirmaw: ['bone_rattle', 'ribs_creak', 0.55, 1], knucklewright: ['knuckle_crack', 'crack', 0.45, 0.7], tallow: ['tallow_drip', 'splat', 0.3, 0.6] },
  scream: { choirmaw: ['scream', 'scream', 1, 1], knucklewright: ['knuckle_roar', 'scream', 1, 0.62], tallow: ['tallow_hiss', 'scream', 0.8, 1.35] },
  tell: { choirmaw: ['ribs_creak', 'ribs_creak', 1, 1.35], knucklewright: ['knuckle_grunt', 'crack', 0.9, 0.55], tallow: ['flame_charge', 'tallow_hiss', 0.7, 1] },
};
export class ClientView {
  constructor(game) {
    this.game = game; this.avatars = new Map(); this.S = null; this.creak = 0; this.beating = false; this.mute = false; // mute: a menu is open, hands are for poking
    this.frame = 0; this.slapAt = 0; this.mine = null; this.holds = new Map(); this.bt = 0; this.queue = []; this.heldAt = new Vector3(); // holds: victim id -> [holder id, side]
    this.gens = game.world.generators.map(() => ({ p: -1, on: null, loop: null, tick: 0 })); this.exitsOpen = null;
  }
  poseOf(id) { const a = this.avatars.get(id); return a && a.ok ? a.pose : null; }
  _body(mk, local, color) { const g = this.game; return mk ? g.createMonsterBody(mk, { local }) : g.createApe({ color, local }); }
  _avatar(id, mk, npc) {
    const g = this.game, local = id === g.myId, pose = local ? g.myPose : makePose(), hand = () => ({ p: new Vector3(), v: 0, down: false, n: new Vector3(0, 1, 0), hasN: false, flat: 0, out: new Vector3() });
    const a = { id, local, npc, mk, pose, ape: this._body(mk, local, 0x7a5a3a), flags: 0, color: -1, name: '', shown: true, claw: { left: false, right: false }, inf: false, blood: 0, lag: 0, ok: local, vel: new Vector3(), prev: new Vector3(), slap: { left: hand(), right: hand() }, cool: 0, row: null, tag: local || npc ? null : new NameTag(g.scene), fx: null }; if (!('mouth' in pose)) pose.mouth = 0; a.fx = mk ? g.fxAttach(mk, a.ape, local) : null;
    g.scene.add(a.ape.group); if (!a.ok) a.ape.setVisible(false); this.avatars.set(id, a); if (local) this.mine = a; return a;
  }
  _remove(a) { this.avatars.delete(a.id); this.game.fxDrop(a); this.game.scene.remove(a.ape.group); a.ape.dispose(); if (a.tag) a.tag.dispose(); if (this.mine === a) this.mine = null; }
  _swap(a, mk) { // ape to monster or back: same player, new body
    this.game.fxDrop(a); this.game.scene.remove(a.ape.group); a.ape.dispose(); a.mk = mk; a.ape = this._body(mk, a.local, 0x7a5a3a); this.game.scene.add(a.ape.group); a.fx = mk ? this.game.fxAttach(mk, a.ape, a.local) : null;
    a.color = -1; a.inf = false; a.blood = 0; a.claw.left = a.claw.right = false; a.ape.setVisible(a.shown && a.ok);
  }
  clear() { for (const a of [...this.avatars.values()]) this._remove(a); this.S = null; this._hush(); }
  _hush() { if (this.beating) { this.beating = false; this.game.audio.setHeartbeat(0); } }

  // Bring everything drawn into line with a snapshot. Safe to apply any number of times.
  apply(S) {
    if (!S || !Array.isArray(S.ents) || !Array.isArray(S.gens) || !MODES[S.mode]) return; if (!this.S || this.S.mode !== S.mode) this.game.settings.set('mode', S.mode); this.S = S; this.t = S.time; this.pt = S.pt; this.xt = S.xt; const seen = new Set(), g = this.game;
    for (const r of S.ents) {
      const [id, name, color, flags] = r; seen.add(id); const mk = monsterInfo(r[7]) ? r[7] : null, a = this.avatars.get(id) || this._avatar(id, mk, !!(mk && r[6])); if (a.mk !== mk) this._swap(a, mk); a.row = r; a.flags = flags; a.name = name;
      const inf = !!(flags & F.INF), it = !!(flags & F.IT), tint = it ? IT_COLOR : color; if (a.color !== tint) { a.color = tint; if (!mk) a.ape.setColor(tint); } if (a.inf !== inf) { a.inf = inf; if (!mk) a.ape.setInfected(inf); }
      for (const [s, bit] of [['left', F.CL], ['right', F.CR]]) { const c = !!(flags & bit); if (c !== a.claw[s] && !mk) { a.claw[s] = c; if (c) a.ape.sever(s); else a.ape.regrow(s); } }
      const show = !(flags & (F.DEAD | F.HID)) && !(flags & F.OUT && !a.local); if (show !== a.shown) { a.shown = show; a.ape.setVisible(show && a.ok); if (show) { if (a.npc) a.ok = false; a.ape.setVisible(a.ok); a.ape.clearWounds(); a.blood = 0; a.ape.setBlood(0); } }
      const caught = !!(flags & F.CAUGHT); if (a.tag) a.tag.set(mk ? name + ' - ' + monsterInfo(mk).name.toUpperCase() : caught ? name + ' - CAUGHT' : name, mk ? '#ff7a5c' : caught ? '#9a8a74' : it ? '#ff5038' : inf ? '#b7e05a' : '#f0e4c8');
      else if (a.local) { g.loco.setInfected(inf || it); const h = mk && HEFT[mk]; if (h && !a.npc) { g.loco.jumpMultiplier = h[0]; g.loco.maxJumpSpeed = h[1]; } } // a player monster moves like its monster
    }
    const B = S.b; this.holds.clear(); if (B) { this.bt = +B.t || 0; for (const r of Array.isArray(B.g) ? B.g : []) if (Array.isArray(r)) this.holds.set(r[2], [r[0], r[1] ? 'right' : 'left']); }
    for (const a of [...this.avatars.values()]) if (!seen.has(a.id)) this._remove(a);
    S.gens.forEach(([p, on], i) => {
      const v = this.gens[i], w = g.world.generators[i]; if (!w) return; if (v.p !== p) { v.p = p; w.setProgress(p); }
      if (v.on !== !!on) { v.on = !!on; w.setOn(v.on); if (v.loop) { v.loop.stop(); v.loop = null; } if (v.on) v.loop = g.audio.loop('generator', { pos: w.pos, gain: 0.5 }); }
    });
    if (this.exitsOpen !== !!S.xo) { this.exitsOpen = !!S.xo; for (const e of g.world.exits) e.setOpen(this.exitsOpen); }
    this.hud(false);
  }

  update(dt) { // every step: poses, my hits, ticking clocks
    this.frame++; const g = this.game, S = this.S, au = g.audio; if (!S) return;
    if (S.phase === 'play' && S.mode !== 'CASUAL') { this.t -= dt; if (S.xo) this.xt -= dt; } this.pt += dt; if (this.frame % 12 === 0) this.hud(false);
    for (const a of this.avatars.values()) {
      if (a.cool > 0) a.cool -= dt; if (a.local || (a.npc && !a.shown)) continue;
      a.prev.copy(a.pose.head.pos); const got = g.fetchPose(a.id, a.pose); if (!a.ok) { if (!got) continue; a.ok = true; a.ape.setVisible(a.shown); a.prev.copy(a.pose.head.pos); for (const s of ['left', 'right']) a.slap[s].p.copy(a.pose[s].pos); }
      this._inFist(a); _a.subVectors(a.pose.head.pos, a.prev).multiplyScalar(1 / dt); if (_a.lengthSq() < 400) a.vel.lerp(_a, Math.min(1, dt * 12)); if (a.shown) this._slaps(a, dt);
    }
    { const at = this._fist(g.myId); if (at) g.loco.held = this.heldAt.copy(at); else if (g.loco.held) g.loco.held = null; } // my own body goes where the fist is (locomotion.js)
    if (this.bt > 0) this.bt -= dt; this._news(); this._imposter(dt);
    const mf = this.mine ? this.mine.flags : F.DEAD; if (!(mf & (F.DEAD | F.OUT)) && this.mine.shown && !this.mute && !this.holds.has(g.myId)) this._myHits();
    S.gens.forEach((x, i) => { const v = this.gens[i]; if (v && x[2] && !x[1] && (v.tick -= dt) <= 0) { v.tick = 0.42; au.play('ribs_creak', { pos: g.world.generators[i].pos, gain: 0.25, rate: 0.8 + x[0] }); if (x[2] === g.myId) this._buzz(null, 0.25 + 0.4 * x[0], 50); } });
    let near = null, nd = 1e9; // the nearest thing with a mouth
    if (this.mine && !this.mine.mk && !(mf & (F.INF | F.DEAD | F.OUT)) && S.phase === 'play') for (const a of this.avatars.values()) if (a.mk && a.ok && a.shown) { const d = a.pose.head.pos.distanceTo(g.loco.head); if (d < nd) { nd = d; near = a; } }
    const after = near && ((near.pose.state | 0) === 2 || !near.npc), reach = S.mode === 'ROT' ? 24 : after ? 16 : 9, beat = near ? Math.max(0, Math.min(1, (reach - nd) / (reach - 4))) : 0;
    if (beat > 0 || this.beating) { this.beating = beat > 0; au.setHeartbeat(beat); }
    if (near && (this.creak -= dt) <= 0) { this.creak = after ? 0.9 : rand(2, 4.5); if (nd < 25) this._voice(near, 'move'); }
  }
  // IMPOSTER on this headset: my voice goes deep for the hunt (voice.js setDeep), and after a host change I tell the new
  // host it's me, with the token only I was given (it checks it against the snapshot's hash).
  _imposter(dt) {
    const g = this.game, B = this.S && this.S.b, imp = this._imp(), deep = imp && B.ph === 'hunt';
    if (deep !== !!this.deep) { this.deep = deep; const v = g.voice; if (v && typeof v.setDeep === 'function') try { v.setDeep(deep); } catch (e) { console.warn('voice deep', e); } }
    if (imp && B.iu && !g.sim && (this.claimT = (this.claimT || 0) - dt) <= 0) { this.claimT = 1; g.net.sendEvent('imp', { tok: this.impTok }); }
  }
  // Where a held ape's head belongs: just above the fist that has it. Null when nobody has it.
  _fist(id) { const h = this.holds.get(id), m = h && this.avatars.get(h[0]); if (!m || !m.ok) return null; _c.copy(m.pose[h[1]].pos); _c.y += GRAB.lift; return _c; }
  _inFist(a) { const at = this._fist(a.id); if (!at) return; _b.subVectors(at, a.pose.head.pos); for (const k of ['head', 'left', 'right']) a.pose[k].pos.add(_b); } // drawn in the fist, whatever the lag
  // Big messages one after another (round result, then XP, then a level, then an unlock), never over each other.
  _later(title, text, secs, sound) { this.queue.push([title, text, secs, sound]); if (this.queue.length > 6) this.queue.shift(); this._news(); }
  _news() { const H = this.game.hud; if (!this.queue.length || (H.until || 0) > 0.35) return; const [t, x, s, snd] = this.queue.shift(); H.flash(t, x, s); if (snd) this._sound(snd[0], snd[1], { gain: snd[2] ?? 0.9 }); }
  _sound(name, alt, o) { const au = this.game.audio; au.play(au.has && au.has(name) ? name : alt, o); } // names B adds this update, with an old stand-in
  // Each monster has its own noises. Names that audio.js lacks fall back to ones it has always had.
  _voice(a, what) {
    const au = this.game.audio, V = VOICE[what], name = V[a.mk] || V.choirmaw, p = a.pose.head.pos;
    au.play(au.has && au.has(name[0]) ? name[0] : name[1], { pos: p, gain: name[2], rate: name[3] * rand(0.93, 1.07) });
  }
  _slaps(a, dt) { // hear other apes' hands land: a fast hand that stops dead has hit something
    for (const s of ['left', 'right']) {
      const h = a.slap[s], p = a.pose[s].pos, v = h.p.distanceTo(p) / dt; if (!h.down) h.hasN = false; h.p.copy(p); const was = h.v; h.v += (v - h.v) * 0.5;
      if (h.down) { if (v > 1.2) h.down = false; continue; }
      if (v > 0.35 || was < 0.5) continue; h.down = true; if (p.distanceToSquared(this.game.loco.head) > 200 || this.frame < this.slapAt) continue; this.slapAt = this.frame + 3;
      _dir.subVectors(p, a.pose.head.pos).normalize(); _a.copy(p).addScaledVector(_dir, -0.12); if (!this.game.collider.rayCast(_a, _dir, 0.4, _hit)) continue; h.n.copy(_hit.normal); h.hasN = true;
      this.game.slap(this.game.collider.surfaceOf(_hit.face), p, 0.14 + Math.min(0.4, was * 0.07), a.claw[s]);
    }
  }
  // Lay a planted palm on whatever it is touching. Eased in and out; a hand touching back-first is left alone.
  _flatten(a, s, dt) {
    const h = a.slap[s], P = a.pose[s]; let on = h.hasN && h.down;
    if (a.local) { const L = this.game.loco[s]; on = L.touching; if (on) h.n.lerp(L.normal, h.flat > 0.05 ? Math.min(1, dt * 16) : 1).normalize(); }
    _q.copy(P.quat).multiply(FLAT[s]); _b.set(0, 1, 0).applyQuaternion(_q); // where the back of the drawn hand points
    if (_b.dot(h.n) < 0.05) on = false;
    h.flat += ((on ? 1 : 0) - h.flat) * Math.min(1, dt * (on ? 18 : 11)); if (h.flat < 0.02) { P.normal = undefined; return; }
    P.normal = h.out.copy(_b).lerp(h.n, h.flat).normalize();
  }
  _myHits() {
    const g = this.game, L = g.loco, mark = this.mine.flags & (F.IT | F.INF), big = !!this.mine.mk;
    for (const side of ['left', 'right']) {
      const h = L[side], hp = h.last;
      for (const a of this.avatars.values()) {
        if (a.local || !a.ok || !a.shown || a.cool > 0 || hp.distanceToSquared(a.pose.head.pos) > 1 || bodyDist2(hp, a.pose.head.pos) > (big || a.mk ? BIG : TOUCH)) continue;
        _dir.copy(h.velocity).add(L.velocity); const own = _dir.length(); _dir.sub(a.vel); const speed = Math.min(_dir.length(), own * 1.35); // somebody running into a still hand is not a punch
        if (speed < SLAP && !(mark && !(a.flags & F.INF))) continue;
        a.cool = 0.42; this._buzz(side, 0.4 + Math.min(0.6, speed / 14), 40 + Math.min(80, speed * 9)); g.request({ target: a.id, side, power: +speed.toFixed(2), p: arr(hp), d: arr(_dir) });
      }
    }
  }
  _buzz(side, s, ms) { const i = this.game.input; if (side !== 'right') i.pulse('left', s, ms); if (side !== 'left') i.pulse('right', s, ms); }
  _meet(d) { // the first time a map monster comes for me (or I hit one) this session: tell me how this works, once
    const g = this.game, a = this.avatars.get(d.a), x = this.avatars.get(d.v), m = a && a.npc && a.mk ? a : x && x.npc && x.mk ? x : null; if (!m) return;
    if (d.v !== g.myId && d.a !== g.myId && !(m.ok && m.pose.head.pos.distanceTo(g.loco.head) < 22) && !(d.hits || []).some((h) => h[0] === g.myId)) return;
    this.warned = true; this._later("IT CAN'T BE HURT", 'Nothing stops it. Run, climb, hide.', 3);
  }
  _name(id) { const a = this.avatars.get(id); return a ? (a.local ? 'YOU' : a.npc ? title(a.mk) : a.name) : 'SOMETHING'; }
  _bloody(id, n) { const a = this.avatars.get(id); if (a) { a.blood = Math.min(1, a.blood + n); a.ape.setBlood(a.blood); } }

  // Something happened (host's word). Same code on every headset.
  fx(k, d) {
    const g = this.game, { audio, gore, hud } = g, me = g.myId, V = d.v !== undefined ? this.avatars.get(d.v) : null, mine = d.v === me, color = V ? (V.mk ? monsterInfo(V.mk).color : V.color) : 0x7a5a3a, tag = this.S && this.S.mode === 'TAG';
    const p = finite3(d.p) ? new Vector3().fromArray(d.p) : new Vector3(), dir = finite3(d.d) ? new Vector3().fromArray(d.d) : new Vector3(0, 1, 0);
    if (!this.warned && this.S && this.S.mode === 'CASUAL' && (k === 'scream' || k === 'grab' || k === 'hit' || k === 'sever' || k === 'thud' || k === 'flamehit' || k === 'crush')) this._meet(d);
    switch (k) {
      case 'thud': { // a punch on a map monster: nothing happens to it
        const has = audio.has && audio.has('monster_thud'); audio.play(has ? 'monster_thud' : 'hit', { pos: p, gain: has ? 0.9 : 0.45, rate: has ? rand(0.92, 1.08) : 0.5 });
        gore.hit(p, dir, 0.12, color, V && V.mk); break;
      }
      case 'round': gore.clear(); this.game.fxCall('clear'); for (const a of this.avatars.values()) { a.ape.clearWounds(); a.blood = 0; a.ape.setBlood(0); } audio.setHeartbeat(0); if (!d.first && MODES[d.m]) { audio.play('round_start', {}); hud.flash(MODES[d.m].name, MODES[d.m].blurb, 4); } break;
      case 'go': audio.play('tag', {}); break;
      case 'respawn': if (mine) { g.placeMe(d.at); if (d.rot && this.S && this.S.mode === 'ROT') hud.flash('YOU ARE ROTTING', 'Hunt the ones still breathing.', 4); } break;
      case 'hit': {
        const pw = Math.min(1, (+d.s || 0) / 9); audio.play('hit', { pos: p, gain: 0.4 + pw * 0.6, rate: rand(0.9, 1.1) }); gore.hit(p, dir, pw, color, V && V.mk); if (V) V.ape.wound(p, pw * 0.5); this._bloody(d.a, pw * 0.5);
        if (mine) { this._buzz(null, 0.5 + pw * 0.5, 70); if (finite3(d.kb)) g.loco.velocity.add(_b.fromArray(d.kb).multiplyScalar(0.6)); } break;
      }
      case 'sever': {
        if (!V || V.mk || (d.side !== 'left' && d.side !== 'right')) break; const h = V.pose.head; p.set(d.side === 'left' ? -0.24 : 0.24, -0.2, 0).applyQuaternion(h.quat).add(h.pos); if (!V.claw[d.side]) { V.claw[d.side] = true; V.ape.sever(d.side); }
        gore.limb(p, dir, color, d.side); audio.play('tear', { pos: p }); audio.play('crack', { pos: p }); if (mine) { this._buzz(d.side, 1, 220); hud.flash('ARM OFF', 'The bone still works. One more and you burst.', 2.5); } break;
      }
      case 'burst':
        if (!V) break; this.holds.delete(d.v); if (d.mk && !V.mk && gore.monsterKill) gore.monsterKill(V.local ? p : V.ape, dir, color, d.mk); else gore.burst(V.local ? p : V.ape, dir, color, V.mk); audio.play('burst', { pos: p }); audio.play('splat', { pos: p }); if (V.mk) audio.play('crack', { pos: p }); V.shown = false; V.ape.setVisible(false); this._bloody(d.a, 0.6);
        if (mine) { this._buzz(null, 1, 400); hud.flash('BURST', this._name(d.a) + ' opened you up. Back in 3.', 2.8); } else if (d.a === me) hud.flash('', this._name(d.v) + ' BURST', 1.6); break;
      case 'tag':
        audio.play('tag', { pos: p }); audio.play('splat', { pos: p, gain: 0.7 }); if (!tag) gore.hit(p, dir, 0.8, color);
        if (mine) { this._buzz(null, 1, 180); hud.flash(tag ? 'YOU ARE IT' : 'YOU ARE ROTTING', tag ? 'You are faster now. Go get somebody.' : 'You are faster now. Spread it.', 3); } else if (d.a === me) hud.flash('GOT ' + this._name(d.v), '', 1.8); break;
      case 'gen': { const w = g.world.generators[d.i]; if (w) audio.play('gen_on', { pos: w.pos }); hud.flash('GENERATOR ' + d.n + ' OF ' + d.of, d.n === d.of ? '' : 'It heard that.', 3); break; }
      case 'exits': audio.play('round_start', {}); hud.flash('EXITS OPEN', '45 seconds. Run.', 5); break;
      case 'escape': if (mine) hud.flash('YOU GOT OUT', 'With most of your insides.', 5); else hud.flash('', this._name(d.v) + ' GOT OUT', 2); break;
      case 'scream': case 'tell': { const a = this.avatars.get(d.a); if (a && a.mk) this._voice(a, k); break; }
      case 'become': {
        const a = this.avatars.get(d.v), m = monsterInfo(d.mk), who = a ? a.name : 'SOMEBODY';
        if (d.rise && m) { audio.play('scream', { pos: a ? a.pose.head.pos : undefined, gain: 0.7, rate: 0.7 }); if (d.v === me) { this.queue.length = 0; hud.flash('YOU ROSE', 'You are ' + title(m.id) + ' now. Catch the rest.', 4); } else hud.flash('', who + ' ROSE AS ' + m.name, 2.5); break; } // INFECTION
        if (d.q) break; // a round's roles: the 'btm' news says it all
        if (d.v === me) { if (m) { g.hud.flash(title(m.id), 'That is you now. Nothing can hurt you.', 4); audio.play('scream', { rate: 0.8, gain: 0.7 }); } else hud.flash('', 'GORILLA AGAIN', 2); }
        else if (m) { audio.play('scream', { gain: 0.6, rate: 0.75 }); hud.flash(who + ' IS THE MONSTER', title(m.id) + ' is out there.', 4); } else hud.flash('', who + ' IS A GORILLA AGAIN', 2.5); break;
      }
      case 'refuse': if (mine) hud.flash('', String(d.why || 'NOT NOW').slice(0, 40), 2.5); break;
      // --- be the monster ---
      case 'btm': {
        const ms = Array.isArray(d.ms) ? d.ms.filter((r) => Array.isArray(r) && monsterInfo(r[1])) : [], meM = ms.find((r) => r[0] === me), imp = d.md === 'imposter', inf = d.md === 'infection';
        const names = ms.map((r) => this._name(r[0])).join(' AND '), they = ms.length > 1 ? ' ARE THE MONSTERS' : ' IS THE MONSTER', where = btmName(d.map);
        if (d.ph === 'mapvote') { this.queue.length = 0; audio.play('round_start', { gain: 0.6 }); hud.flash('BE THE MONSTER', 'Vote for a map. ' + BTM.mapvote + ' seconds.', 3); }
        else if (d.ph === 'modevote') { try { const W = this.game.world; if (W.btm && W.btm.prepare && typeof d.map === 'string') W.btm.prepare(d.map); } catch { /* the map still finishes under the blackout */ } this.queue.length = 0; audio.play('tag', { gain: 0.5 }); hud.flash(where, 'Now vote for a mode. ' + BTM.modevote + ' seconds.', 3); }
        else if (d.ph === 'roles') {
          this.queue.length = 0; audio.play('round_start', { gain: 0.8 });
          if (imp) hud.flash('IMPOSTER', 'ONE OF YOU IS THE IMPOSTER', 3); // the imposter's own headset is told next, by itself
          else if (meM) { hud.flash('YOU ARE ' + title(meM[1]), modeName(d.md) + ' IN ' + where, 3); audio.play('scream', { rate: 0.8, gain: 0.7 }); }
          else if (ms.length) hud.flash(names + they, modeName(d.md) + ' IN ' + where, 3);
          if (d.one) this._later('', 'Fewer than 3 players: one monster', 2.5); if (inf) this._later('', 'Whoever gets caught rises as a monster.', 2.5);
        } else if (d.ph === 'hunt') {
          this.queue.length = 0; gore.clear(); audio.play('round_start', {}); const left = clock(+d.t || BTM.hunt);
          if (imp) { if (this._imp()) { hud.flash('YOU ARE THE IMPOSTER', 'Kill them all. ' + left + '. A heavy hit or a grab.', 5); this._later('', 'Your eyes go red now and then. Careful.', 3); } else { hud.flash('ONE OF YOU IS THE IMPOSTER', 'Survive ' + left + '. Watch their eyes.', 5); this._later('', 'Nobody can fight back.', 2.5); } }
          else {
            audio.play('scream', { gain: meM ? 0.7 : 0.6, rate: 0.75 }); const m = monsterInfo(meM ? meM[1] : d.mk);
            const what = !m ? '' : m.ability === 'flame' ? ' Hold A or X, let go to throw fire.' : m.ability === 'crush' ? ' Make a fist and slam it down to crush.' : '';
            if (meM) hud.flash('YOU ARE ' + title(meM[1]), (d.n ? 'Catch every ape in ' : 'Practice round in ') + where + '. ' + left + '.' + what, 5);
            else { hud.flash(names + they, ms.map((r) => monsterInfo(r[1]).name).join(' AND ') + ' HUNTING IN ' + where, 5); this._later('', 'Survive ' + left + '. Closed fists grab. Nobody can fight back.', 3); }
          }
          if (!d.real && d.n) this._later('', 'Fewer than ' + BTM.players + ' players: no XP this round', 2.5);
        } break;
      }
      case 'imposter': { // only the imposter's own headset ever gets this
        if (!d || typeof d.tok !== 'string') break; this.impTok = d.tok; this.impRid = +d.rid || 0; this.queue.length = 0; this._buzz(null, 0.8, 200);
        hud.flash('YOU ARE THE IMPOSTER', 'Nobody knows. A heavy hit or a grab kills.', 4); break;
      }
      case 'blood': { const a = this.avatars.get(d.v); if (a && !a.mk) a.shot = { t: 0, s: Math.max(0.3, Math.min(3, +d.s || BTM.bloodFor)) }; break; } // the imposter's eyes
      case 'btmend': {
        const won = d.how === 'monster', ms = Array.isArray(d.ms) ? d.ms : [], meM = ms.some((r) => Array.isArray(r) && r[0] === me) || d.v === me, meI = !!d.imp && d.imp === me, f = this.mine ? this.mine.flags : 0, B = this.S && this.S.b, inRound = !!(B && Array.isArray(B.a) && B.a.some((r) => r[0] === me));
        const imp = d.md === 'imposter', inf = d.md === 'infection', was = imp && d.imp ? 'The imposter was ' + (meI ? 'you' : this._name(d.imp)) : ''; audio.play('round_end', {}); audio.setHeartbeat(0); this.queue.length = 0; let t, x;
        if (d.how === 'forfeit') { t = meM ? 'YOU GAVE UP' : 'THE MONSTER GAVE UP'; x = 'No XP this round'; }
        else if (d.how === 'gone') { t = imp ? 'THE IMPOSTER LEFT' : 'THE MONSTER LEFT'; x = 'No XP this round'; } else if (d.how === 'empty') { t = 'EVERYBODY LEFT'; x = 'No XP this round'; }
        else if (d.how === 'practice') { t = 'PRACTICE OVER'; x = 'Rounds with ' + BTM.players + '+ players give XP'; }
        else if (won) { t = imp ? (meI ? 'YOU KILLED THEM ALL' : 'THE IMPOSTER WINS') : inf ? (meM ? 'THE ROT WINS' : 'NOBODY MADE IT') : meM ? 'YOU CAUGHT THEM ALL' : ms.length > 1 ? 'THE MONSTERS WIN' : 'THE MONSTER WINS'; x = imp ? was : d.of + ' caught'; }
        else { t = meI ? 'THEY SURVIVED YOU' : meM ? 'THEY GOT AWAY' : f & F.CAUGHT || !inRound || (inf && this.mine && this.mine.mk) ? 'APES WIN' : 'YOU SURVIVED'; x = imp ? was : inf && d.la ? 'Last ape alive: ' + (d.la === me ? 'YOU' : this._name(d.la)) : d.n + ' of ' + d.of + ' made it'; }
        hud.flash(t, x, 3.6); break;
      }
      case 'caught':
        if (mine) { this._buzz(null, 1, 300); if (d.md === 'infection') this._later('INFECTED', 'You rise as a monster in a moment.', 2.5); else this._later('CAUGHT', 'Out until the next round. Wait in the monster room.', 3.5); }
        else if (d.a === me) hud.flash('', 'CAUGHT ' + this._name(d.v), 1.8); else hud.flash('', this._name(d.v) + ' WAS CAUGHT', 1.8); break;
      case 'reward': { // the host says who earned what; each headset keeps only its own
        if (!mine || !(+d.xp > 0)) break; const r = progress.add(+d.xp, String(d.why || '')); this._later('+' + Math.floor(+d.xp) + ' XP', String(d.why || '').slice(0, 40), 2.6, ['hit', 'tag', 0.4]);
        if (r.levelUp) this._later('LEVEL ' + r.level, 'Keep going.', 2.6, ['level_up', 'round_start']);
        for (const id of r.unlocked) { const m = monsterInfo(id); if (m) this._later(m.name + ' UNLOCKED', 'Pick it in the Be the Monster room.', 3.4, ['unlock', 'gen_on']); } break;
      }
      case 'grab': {
        const A = this.avatars.get(d.a); this.game.fxCall('grab', d.p, d.mk); this._sound('grab_squelch', 'splat', { pos: p, gain: 0.9 }); if (A && A.mk === 'choirmaw') this._sound('bone_rattle', 'ribs_creak', { pos: p, gain: 0.6 });
        if (V) this.holds.set(d.v, [d.a, d.side === 'left' ? 'left' : 'right']);
        if (mine) { this._buzz(null, 1, 250); hud.flash('GRABBED', d.mk === 'knucklewright' ? 'He is crushing you. Shake hard!' : 'Shake your arms to get free!', 2.2); } else if (d.a === me) { this._buzz(d.side, 0.8, 120); hud.flash('', 'GOT ' + this._name(d.v), 1.4); } break;
      }
      case 'release': {
        this.holds.delete(d.v); this.game.fxCall('release', d.p, d.mk);
        if (mine) { g.loco.held = null; if (finite3(d.kb)) g.loco.velocity.fromArray(d.kb); if (d.why === 'struggle') hud.flash('FREE', 'Run!', 1.6); else if (d.why === 'hit') hud.flash('', 'IT DROPPED YOU', 1.6); }
        else if (d.a === me && d.why === 'struggle') hud.flash('', this._name(d.v) + ' GOT LOOSE', 1.6); break;
      }
      case 'crush': {
        const s = Math.max(0.2, Math.min(1, +d.s || 0.5)); this.game.fxCall('crush', d.p, s); this._sound('crush_slam', 'crack', { pos: p, gain: 0.6 + 0.4 * s, rate: 0.6 }); if (!(g.audio.has && g.audio.has('crush_slam'))) audio.play('hit', { pos: p, gain: 0.8, rate: 0.55 });
        const near = p.distanceTo(g.loco.head); if (near < 8) this._buzz(null, Math.min(1, 0.3 + s - near / 12), 120);
        for (const h of Array.isArray(d.hits) ? d.hits : []) if (h[0] === me && Number.isFinite(h[1] + h[2] + h[3])) { g.loco.velocity.add(_b.set(h[1], h[2], h[3])); this._buzz(null, 1, 200); } break;
      }
      case 'flame': if (finite3(d.p) && finite3(d.d)) { this.game.fxCall('flame', d.id, d.p, d.d, Math.max(0.3, Math.min(1, +d.s || 0.3))); this._sound('flame_whoosh', 'tear', { pos: p, gain: 0.5 + 0.4 * (+d.s || 0) }); } break;
      case 'flamehit': {
        const s = Math.max(0.3, Math.min(1, +d.s || 0.3)); this.game.fxCall('impact', d.id, d.p, s, !!V); this._sound('flame_hit', 'burst', { pos: p, gain: 0.35 + 0.6 * s });
        if (V) { V.ape.wound(p, 0.3 + 0.5 * s); gore.hit(p, dir, 0.4 * s, color, V.mk); }
        for (const h of Array.isArray(d.hits) ? d.hits : []) if (h[0] === me && Number.isFinite(h[1] + h[2] + h[3])) { g.loco.velocity.add(_b.set(h[1], h[2], h[3]).multiplyScalar(0.8)); this._buzz(null, 0.6 + 0.4 * s, 160); if (mine) hud.flash('', s >= BIG_FLAME ? 'BURNT BAD' : 'BURNT', 1.4); } break;
      }
      case 'end': {
        audio.play('round_end', {}); audio.setHeartbeat(0); const my = this.mine, f = my ? my.flags : 0, won = d.win === me; let t, s;
        if (d.how === 'tag') { t = won ? 'YOU WIN' : this._name(d.win) + ' WINS'; s = 'You were IT for ' + clock(my ? Math.floor(my.row[5]) : 0); }
        else if (d.how === 'allrot') { t = 'ALL ROT'; s = d.win ? (won ? 'You were the last one clean.' : this._name(d.win) + ' lasted longest.') : ''; }
        else if (d.how === 'clean') { t = f & F.INF ? 'CLEAN APES WIN' : 'YOU MADE IT'; s = d.n + ' still clean'; }
        else { t = f & F.OUT ? 'YOU GOT OUT' : d.out ? 'SOME GOT OUT' : 'THE CHOIR IS FED'; s = d.out + ' escaped, ' + (d.of - d.out) + ' did not'; }
        hud.flash(t, s, 8);
      }
    }
  }

  present(dt, cam) { // once per drawn frame
    let i = 0;
    for (const a of this.avatars.values()) {
      i++; if (a.blood > 0) { const was = Math.ceil(a.blood * 10); a.blood = Math.max(0, a.blood - dt / 45); if (Math.ceil(a.blood * 10) !== was) a.ape.setBlood(a.blood); }
      const see = a.ok && a.shown, d = a.pose.head.pos.distanceTo(cam); if (a.tag) { a.tag.sprite.visible = see && d < 16; if (a.tag.sprite.visible) { a.tag.place(a.pose.head.pos, d); if ((this.frame + i) % 6 === 0) a.tag.speaking(this.game.talking(a.id)); } }
      if (a.fx && see) this.game.fxRun(a, dt);
      if (a.shot) this._shot(a, dt);
      if (!see) continue; a.lag += dt; if (d < 30 || (this.frame + i) % 3 === 0) {
        if (d < 30) a.pose.ground = this.game.collider.rayCast(a.pose.head.pos, DOWN, 1.2, _hit) ? _hit.distance : null; // how low it crouches
        if (a.row && !a.row[6]) { this._flatten(a, 'left', a.lag); this._flatten(a, 'right', a.lag); }
        if (a.mk) a.ape.setMouth(a.pose.mouth || 0); a.ape.update(a.lag, a.pose); a.lag = 0; }
    }
    this.game.gore.update(dt); this.game.fxCall('update', dt);
  }
  // The imposter's bloodshot eyes: up in 0.15 s, held, down in 0.3 s (ape.js setBloodshot; nothing if the body has none).
  _shot(a, dt) {
    const S = a.shot; S.t += dt; const t = S.t, f = t >= S.s ? 0 : Math.min(1, t / 0.15, (S.s - t) / 0.3); if (t >= S.s) a.shot = null;
    const b = a.ape; if (b && typeof b.setBloodshot === 'function') try { b.setBloodshot(Math.max(0, f)); } catch (e) { a.shot = null; if (!this.game.fxSaid.has('bloodshot')) { this.game.fxSaid.add('bloodshot'); console.warn('bloodshot', e); } }
  }
  hud(force) {
    const S = this.S, m = S.mode, my = this.mine, row = my && my.row, f = my ? my.flags : 0, P = S.phase, H = this.game.hud; let role, line, time = '';
    if (P === 'wait') { H.set(MODES[m].name, 'WAITING', 'NEEDS 2 APES', 'SEND THEM THE CODE', force); return; }
    const B = S.b; if (m === 'CASUAL' && B && PHASE[B.ph]) { this._btmHud(B, my, f, force); return; }
    if (m === 'CASUAL') { role = my && my.mk ? title(my.mk) : 'NO RULES'; line = my && my.mk ? 'NOTHING CAN HURT YOU' : 'LEVEL ' + progress.level() + '   BURSTS ' + (row ? row[4] : 0); }
    else {
      time = P === 'over' ? 'NEXT ' + clock(15 - this.pt) : P === 'ready' ? 'READY ' + Math.max(0, Math.ceil(4 - this.pt)) : clock(S.xo ? this.xt : this.t);
      if (m === 'TAG') { const it = S.ents.find((r) => r[3] & F.IT); role = f & F.IT ? 'YOU ARE IT' : 'IT: ' + (it ? it[1] : '-'); line = 'AS IT ' + clock(row ? Math.floor(row[5]) : 0); }
      else if (m === 'INFECTION') { const c = S.ents.filter((r) => !(r[3] & F.INF)).length; role = f & F.INF ? 'ROTTEN' : 'CLEAN'; line = c + ' CLEAN  ' + (S.ents.length - c) + ' ROTTEN'; }
      else { const on = S.gens.filter((x) => x[1]).length, crank = S.gens.find((x) => x[2] === this.game.myId && !x[1]); role = f & F.OUT ? 'OUT' : f & F.INF ? 'ROTLING' : 'SURVIVOR'; line = S.xo ? 'EXITS OPEN' : crank ? 'CRANK ' + Math.floor(crank[0] * 20) * 5 + '%' : 'GENERATORS ' + on + '/' + S.gens.length; }
    }
    H.set(MODES[m].name, time, role, line, force);
  }
  _btmHud(B, my, f, force) { // the wrist tag during a Be the Monster round
    const g = this.game, me = g.myId, t = Math.max(0, this.bt), hid = B.md === 'imposter' && (B.ph === 'roles' || B.ph === 'hunt') ? 1 : 0, left = Math.max(0, (B.a || []).filter((r) => !r[1]).length - hid), inPick = (B.q || []).some((r) => r[0] === me), imp = this._imp(); // hid: the imposter's row among the apes
    const mine = (Array.isArray(B.ms) ? B.ms : []).find((r) => Array.isArray(r) && r[0] === me), inRound = (B.a || []).some((r) => r[0] === me) || !!mine || imp, vote = (l) => (Array.isArray(l) ? l.find((r) => Array.isArray(r) && r[0] === me) : null);
    let time = clock(t), role, line;
    if (B.ph === 'mapvote') { const v = vote(B.mv); time = 'VOTE ' + Math.ceil(t); role = 'MAP VOTE'; line = v ? 'YOU: ' + btmName(v[1]) : 'POKE A MAP TO VOTE'; }
    else if (B.ph === 'modevote') { const v = vote(B.dv); time = 'VOTE ' + Math.ceil(t); role = 'MODE VOTE'; line = v ? 'YOU: ' + modeName(v[1]) : 'POKE A MODE TO VOTE'; }
    else if (B.ph === 'roles') { time = 'GO IN ' + Math.ceil(t); role = imp ? 'THE IMPOSTER' : mine ? title(mine[1]) : 'SURVIVOR'; line = modeName(B.md) + '  ' + btmName(B.mp); }
    else if (B.ph === 'over') { time = 'NEXT ' + clock(t); role = B.e === 'monster' ? (B.md === 'imposter' ? 'IMPOSTER WON' : B.md === 'infection' ? 'THE ROT WON' : 'MONSTER WON') : B.e === 'apes' ? 'APES WON' : 'ROUND OVER'; line = inPick ? 'YOU ARE IN THE NEXT PICK' : left + ' OF ' + (B.n0 || 0) + ' MADE IT'; }
    else {
      const k = mine ? mine[1] : null; role = imp ? 'THE IMPOSTER' : mine ? 'THE MONSTER' : f & F.CAUGHT ? 'CAUGHT' : inRound ? 'SURVIVOR' : inPick ? 'IN THE NEXT PICK' : 'NEXT ROUND';
      line = imp ? 'APES LEFT ' + left + '  KILL THEM' : k === 'tallow' ? g.flameLine() : k === 'knucklewright' && g.slamWait() > 0 ? 'APES LEFT ' + left + '  SLAM ' + Math.ceil(g.slamWait()) : B.md === 'imposter' && inRound && !(f & F.CAUGHT) ? 'ONE OF YOU IS THE IMPOSTER' : 'APES LEFT ' + left;
    }
    g.hud.set('BE THE MONSTER', time, role, line, force);
  }
  // This headset is this round's imposter: told so by the host, for this round (rid) only.
  _imp() { const B = this.S && this.S.b; return !!(B && this.impTok && this.impRid && B.rid === this.impRid && B.md === 'imposter' && (B.ph === 'roles' || B.ph === 'hunt' || B.ph === 'over')); }
}

// ---------------------------------------------------------------------------------------------------------------
export class Game {
  // o: world collider loco audio gore hud settings scene input createApe createMonsterBody fade net profile slap
  constructor(o) {
    Object.assign(this, o); this.graph = new NavGraph(this.world, this.collider);
    // Outside the maps proper, or within 1.5 m of leaving them, is the Stump's side: no computer player goes there.
    const W = this.world, t = new Vector3(), at = (p, x, z) => W.areaAt(t.set(p.x + x, p.y, p.z + z));
    this.inStump = (p) => W.areaAt(p) === 'lobby'; this.fence = (p) => { const a = W.areaAt(p); return a === 'lobby' || at(p, 1.5, 0) !== a || at(p, -1.5, 0) !== a || at(p, 0, 1.5) !== a || at(p, 0, -1.5) !== a; };
    this.graph.perch.forEach((p, i) => { this.graph.off[i] = this.fence(p) || this.graph.nodes[i].area === 'lobby' ? 1 : 0; }); this.useInput(this.input);
    this.view = new ClientView(this); this.sim = null; this.saved = null; this.lastLeft = null; this.tPose = this.tNpc = this.tWorld = this.tNetWorld = 0; this.helloT = 1e9; this.npcList = [];
    this.gore.setLevel(this.settings.get('gore')); this.settings.on('gore', (v) => this.gore.setLevel(v));
    this.mfx = null; this.fxSaid = new Set(); this.now = 0; this.lastVel = new Vector3(); this.touch = { left: false, right: false }; this.charge = { side: null, t: 0 }; this.flameAt = this.slamAt = -99;
    try { if (MFX.createMonsterFX) this.mfx = MFX.createMonsterFX({ scene: this.scene, audio: this.audio, gore: this.gore, world: this.world }); } catch (e) { console.warn('monster fx', e); }
    this._pk = { h: new Array(7), l: new Array(7), r: new Array(7), f: new Array(6), m: 0, s: 0 };
    const n = this.net;
    n.on('event', (type, data, from) => {
      if (this.sim) { if (type === 'hit') this.sim.request(from, data); else if (type === 'become') this.sim.become(from, data && typeof data.mk === 'string' ? data.mk : null, data && typeof data.map === 'string' ? data.map : null); else if (type === 'home') this.sim.quickStump(from); else if (type === 'stump') this.sim.toStump(from); else if (type === 'hello') { this.sim.syncRoster(); this.sim.hello(from); } else if (type === 'slam') this.sim.slam(from, data); else if (type === 'flame') this.sim.flame(from, data); else if (type === 'btmstart') this.sim.startBtm(from, data); else if (type === 'vmap') this.sim.voteMap(from, data); else if (type === 'vmode') this.sim.voteMode(from, data); else if (type === 'imp') this.sim.claimImp(from, data); }
      else if (type === 'fx' && data && typeof data.k === 'string') this.show(data.k, data);
    });
    n.on('world', (w) => { if (!this.sim) { this.saved = w; this.view.apply(w); } });
    n.on('host', (isHost, last) => {
      if (isHost && last && !this.sim) { this._host(last); this.key = this._key(); } // promoted: carry the round on
      else if (!isHost && (this.sim || this._key() !== this.key)) { this._visit(); this.key = this._key(); }
    });
    n.on('join', () => this.sim && this.sim.syncRoster()); n.on('leave', (p) => { this.lastLeft = p && p.id; if (this.sim) this.sim.syncRoster(); });
    this.key = this._key(); this._host(null);
  }
  useInput(input) { const L = this.loco; this.input = input; this.myPose ||= { mouth: 0, state: 0, head: { pos: L.head, quat: L.headRotation }, left: { pos: L.left.last, quat: L.left.rotation }, right: { pos: L.right.last, quat: L.right.rotation }, fingers: { left: null, right: null } }; this.myPose.fingers.left = input.left.fingers; this.myPose.fingers.right = input.right.fingers; }
  get hosting() { return !!this.sim; }
  _key() { const n = this.net; return n.state === 'online' ? (n.room && n.room.code) || 'PUBLIC' : ''; }
  _host(saved) { this.sim = null; this.myId = this.net.myId || 'me'; if (!saved) this.view.clear(); this.sim = new HostSim(this, saved); this.view.apply(this.sim.snapshot()); }
  _visit() { this.sim = null; this.saved = null; this.myId = this.net.myId; this.view.clear(); this.helloT = 0; }
  _sync() { // follow the network: alone, hosting, or visiting
    const n = this.net, key = this._key(), client = n.state === 'online' && !n.isHost;
    if (n.state === 'connecting' && n.room && !this.sim) return; // old host left, a new one is being found: hold still
    if (client) { if (this.sim || key !== this.key) this._visit(); }
    else if (!this.sim || key !== this.key || (n.myId && n.myId !== this.myId)) this._host(null);
    this.key = key;
  }
  start(mode) { if (!this.sim) return false; this.settings.set('mode', mode); this.sim.start(mode); this.view.apply(this.sim.snapshot()); return true; }
  broadcast(k, d, to) { if (this.net.state === 'online' && this.net.peers.size) this.net.sendEvent('fx', { ...d, k }, to); this.show(k, d); } // (was { k, ...d }: a hit's knock-back `k` replaced the type, so visitors never saw hits)
  show(k, d) { try { this.view.fx(k, d); } catch (e) { this.oops ||= new Set(); if (!this.oops.has(k)) { this.oops.add(k); console.warn('effect', k, e); } } } // a failed splash must not stop the round
  request(d) { if (this.sim) this.sim.request(this.myId, d); else this.net.sendEvent('hit', d); }
  placeMe(at) {
    if (!finite3(at)) return; this.helloT = 1e9; const to = new Vector3().fromArray(at), go = () => { this.loco.teleport(to, at[3] || 0); this.hud.follow = null; }; // messages re-hang in front of the new view
    if (this.fade && this.placed) this.fade(go); else go(); this.placed = true;
  }
  fetchPose(id, pose) {
    if (!this.sim) return this.net.npcs.has(id) ? this.net.getNpc(id, pose) : this.net.getPose(id, pose);
    const e = this.sim.ents.get(id); if (!e || (e.isPlayer && !e.poseOk)) return false; const a = e.pose;
    for (const k of ['head', 'left', 'right']) { pose[k].pos.copy(a[k].pos); pose[k].quat.copy(a[k].quat); }
    for (const s of ['left', 'right']) { const f = a.fingers[s], t = pose.fingers[s]; t.index = f.index; t.grip = f.grip; t.thumb = f.thumb; } pose.mouth = a.mouth || 0; pose.state = a.state || 0; return true;
  }
  // --- be the monster: what the monster room shows and does ---
  // Levels and unlocks are this headset's own (progress.js); the round is the host's (S.b).
  // map: the map this headset would hunt in (its place in the pick, else the last one chosen, else the monster's home);
  // volunteers: who is in the pick [{id,name,mk,map}] (name 'YOU' for this headset, myId); monsterId: this round's monster;
  // huntMap: where this round's hunt is; phase / timeLeft: the round.
  // btm (update 10): the round as the monster room's boards show it: { ph: 'idle'|'mapvote'|'modevote'|'roles'|'hunt'|'over',
  // left (s), maps / modes: [{ id, name, blurb, votes }] (board order), myMap / myMode (my vote or null), map / mode (chosen),
  // imposter (true only on the imposter's own headset), monsters: [ids], one (TWO MONSTERS played as ONE), canStart, end }.
  pickMap(kind) { const m = this.settings.get('pickMap'); return isMap(m) ? m : homeMap(kind || this.settings.get('pickMonster')); }
  menuState() {
    const S = this.view.S, my = this.view.mine, isMonster = !!(my && my.mk), ok = !!this.sim || !!(S && S.mode === 'CASUAL'), B = (S && S.mode === 'CASUAL' && S.b) || null, me = this.myId;
    const q = B && Array.isArray(B.q) ? B.q.find((r) => r[0] === me) : null, hunter = B && B.m && B.m !== me && (B.ph === 'roles' || B.ph === 'hunt' || B.ph === 'over') ? this.view._name(B.m) : null;
    const rows = (l) => (B && Array.isArray(l) ? l.filter((r) => Array.isArray(r)) : []), mv = rows(B && B.mv), dv = rows(B && B.dv), mine = (l) => { const r = l.find((x) => x[0] === me); return r ? r[1] : null; }, ph = B && PHASE[B.ph] ? B.ph : 'idle';
    const btm = { ph, left: Math.max(0, Math.ceil(this.view.bt)), maps: btmMaps().map((m) => ({ id: m.id, name: String(m.name || m.id).toUpperCase(), blurb: m.blurb || '', votes: mv.filter((r) => r[1] === m.id).length })),
      modes: BTM_MODES.map((m) => ({ id: m.id, name: m.name, blurb: m.blurb, votes: dv.filter((r) => r[1] === m.id).length })), myMap: mine(mv), myMode: mine(dv), map: (B && B.mp) || null, mode: (B && B.md) || null,
      imposter: this.view._imp(), monsters: rows(B && B.ms).map((r) => r[0]), one: !!(B && B.one), canStart: ok && !!S && ph === 'idle', end: (B && B.e) || null };
    return { isMonster, kind: isMonster ? my.mk : null, canBecome: ok && !!S, reason: ok ? '' : S ? 'WAIT FOR CASUAL' : 'FINDING A ROOM', monsters: MONSTERS,
      btm, phase: B ? B.ph : 'idle', left: Math.max(0, Math.ceil(this.view.bt)), inPick: q ? q[1] : null, hunter, hunterKind: hunter ? B.k : null,
      level: progress.level(), toNext: progress.toNext(), needs: (id) => progress.needs(id), unlocked: (id) => progress.isUnlocked(id), voice: this.voice ? this.voice.state : 'off',
      map: q ? (isMap(q[2]) ? q[2] : homeMap(q[1])) : this.pickMap(), maps: MAPS, huntMap: B && (isMap(B.mp) || isBtmMap(B.mp)) ? B.mp : null, myId: me, monsterId: (B && B.m) || null, timeLeft: Math.max(0, Math.ceil(this.view.bt)),
      volunteers: B && Array.isArray(B.q) ? B.q.filter((r) => Array.isArray(r) && monsterInfo(r[1])).map((r) => ({ id: r[0], name: r[0] === me ? 'YOU' : this.view._name(r[0]), mk: r[1], map: isMap(r[2]) ? r[2] : homeMap(r[1]) })) : [] };
  }
  _ask(type, data, act) { if (this.sim) { act(); this.sim.dirty = false; this.view.apply(this.sim.snapshot()); if (this.net.state === 'online') this.net.setWorldState(this.sim.snapshot()); } else if (this.net.state === 'online') this.net.sendEvent(type, data); }
  become(kind, map) { // into the pick (or swap the monster or map in it). map: 'forest' | 'ward', else the last map chosen, else its home
    if (kind && !progress.isUnlocked(kind)) { this.hud.flash('', 'LOCKED: REACH LEVEL ' + progress.needs(kind), 2.5); return; }
    if (kind && isMap(map)) this.settings.set('pickMap', map); if (kind && monsterInfo(kind)) this.settings.set('pickMonster', kind);
    const mp = kind ? (isMap(map) ? map : this.pickMap(kind)) : null; this._ask('become', { mk: kind, map: mp }, () => this.sim.become(this.myId, kind, mp));
  }
  gorilla() { this._ask('become', { mk: null }, () => this.sim.become(this.myId, null)); } // out of the pick, or give the round up
  // Be the Monster round (update 10): START, then one vote each for the map and the mode (changeable until it closes).
  // Each carries the monster chosen on the pedestals (if unlocked here): what I rise as in INFECTION.
  _myPick() { const k = this.settings.get('pickMonster'); return monsterInfo(k) && progress.isUnlocked(k) ? k : null; }
  startBtm() { const d = { mk: this._myPick() }; this._ask('btmstart', d, () => this.sim.startBtm(this.myId, d)); }
  voteMap(id) { if (!isBtmMap(id)) return; const d = { m: id, mk: this._myPick() }; this._ask('vmap', d, () => this.sim.voteMap(this.myId, d)); }
  voteMode(id) { if (!isMode(id)) return; const d = { m: id, mk: this._myPick() }; this._ask('vmode', d, () => this.sim.voteMode(this.myId, d)); }
  stump() { this._ask('stump', {}, () => this.sim.toStump(this.myId)); }
  home() { this._ask('home', {}, () => this.sim.quickStump(this.myId)); } // the left menu button: back to the Stump (CASUAL, not out of a hunt)
  // --- monster looks (monsterfx.js): a failing effect is logged once and never stops the game ---
  fxCall(fn, ...a) { const m = this.mfx; if (!m || typeof m[fn] !== 'function') return undefined; try { return m[fn](...a); } catch (e) { if (!this.fxSaid.has(fn)) { this.fxSaid.add(fn); console.warn('monster fx', fn, e); } return undefined; } }
  fxAttach(kind, body, local) { const h = this.fxCall('attach', kind, body, { local }); return h && typeof h.update === 'function' ? h : null; }
  fxDrop(a) { const h = a.fx; a.fx = null; if (h && h.dispose) try { h.dispose(); } catch (e) { console.warn('monster fx dispose', e); } }
  fxRun(a, dt) { try { a.fx.update(dt, a.pose); } catch (e) { if (!this.fxSaid.has('look')) { this.fxSaid.add('look'); console.warn('monster fx look', e); } this.fxDrop(a); } }
  talking(id) { const v = this.voice; if (!v || typeof v.level !== 'function') return false; try { return v.level(id) > 0.12; } catch { return false; } }
  flameLine() { const w = FLAME.cooldown - (this.now - this.flameAt); return this.charge.side ? 'CHARGING ' + Math.round(this._chargeSize() * 100) + '%' : w > 0 ? 'FLAME IN ' + Math.ceil(w) + 'S' : 'FLAME READY'; }
  slamWait() { return Math.max(0, CRUSH.cooldown - (this.now - this.slamAt)); }
  _chargeSize() { return 0.3 + 0.7 * Math.max(0, Math.min(1, (this.charge.t - 0.25) / 0.75)); }
  _power(type, d) { if (this.sim) { if (type === 'slam') this.sim.slam(this.myId, d); else this.sim.flame(this.myId, d); } else if (this.net.state === 'online') this.net.sendEvent(type, d); }
  // A player monster's own powers, felt and aimed on its own headset; the host checks and runs them.
  _powers(dt) {
    const my = this.view.mine, L = this.loco, mk = my && my.mk, ok = !!mk && !(my.flags & (F.DEAD | F.HID)) && !this.view.mute && !this.view.holds.has(this.myId);
    for (const s of SIDES) { // KNUCKLE GUY: a fist brought down hard on the ground (or anything flat enough) is a slam
      const was = this.touch[s], now = this.touch[s] = L[s].touching; if (!ok || mk !== 'knucklewright' || !now || was || this.slamWait() > 0) continue;
      const n = L[s].normal, fist = !this.input.sources || this.input[s].fingers.grip > 0.6; // on a laptop there is no grip to squeeze
      const sp = -_a.copy(L[s].velocity).add(this.lastVel).y; if (sp < SLAM.from || !fist || (n && n.y < 0.5)) continue; // straight down, not a running hand
      this.slamAt = this.now; this._power('slam', { p: arr(L[s].last), s: +Math.min(1, 0.2 + 0.8 * (sp - SLAM.from) / (SLAM.to - SLAM.from)).toFixed(2) }); this.input.pulse(s, 1, 120);
    }
    this.lastVel.copy(L.velocity);
    const C = this.charge; // FIRE GUY: hold A (right) or X (left) to charge, let go to throw it
    if (mk !== 'tallow' || !ok) { if (C.side) { this.fxCall('charge', my && my.ape, C.side, 0); C.side = null; } return; }
    if (!C.side) { if (this.now - this.flameAt < FLAME.cooldown) return; for (const s of SIDES) if (this.input[s] && this.input[s].button) { C.side = s; C.t = 0; break; } return; } // monsterfx.js plays the charge sound
    const s = C.side; if (this.input[s] && this.input[s].button && C.t < 3) { C.t += dt; this.fxCall('charge', my.ape, s, this._chargeSize()); if (C.t < 1.05) this.input.pulse(s, 0.15 + 0.35 * C.t, 30); return; }
    const size = this._chargeSize(); C.side = null; this.fxCall('charge', my.ape, s, 0); this.flameAt = this.now;
    const dir = _dir.set(0, 0, -1).applyQuaternion(this._aim(s)); _a.copy(L[s].last).addScaledVector(dir, 0.12); this._power('flame', { p: arr(_a), d: arr(dir), s: +size.toFixed(2) }); this.input.pulse(s, 1, 90);
  }
  _killY(p) { const W = this.world, m = W.btm && W.btm.maps && W.btm.maps[W.areaAt(p)]; return m && Number.isFinite(m.killY) ? m.killY : W.killY; } // a Be the Monster map may set its own
  _aim(s) { // the way a hand points: its controller's pointing ray where the headset gives one, else the head's facing
    const i = this.input, a = s === 'left' ? i.aimLeft : i.aim; if (i.sources && a && a.ok) return _q.copy(this.loco.rotation).multiply(a.quat); return this.loco.headRotation;
  }
  update(dt) {
    this._sync(); this.now += dt; const L = this.loco, n = this.net, live = n.state === 'online' && n.peers.size > 0, s = this.sim;
    if (L.head.y < this._killY(L.head)) { L.velocity.set(0, 0, 0); if (s) s.hello(this.myId); else if (this.helloT > 1e8) this.helloT = 0; }
    if (s) {
      s.update(dt); this.tWorld -= dt; this.tNetWorld -= dt;
      if (s.dirty || this.tWorld <= 0) { const now = s.dirty || this.tNetWorld <= 0; s.dirty = false; this.tWorld = 0.1; const w = s.snapshot(); this.view.apply(w); if (now && n.state === 'online') { this.tNetWorld = 0.3; n.setWorldState(w); } }
      if (live && (this.tNpc -= dt) <= 0) {
        this.tNpc = 1 / 15; const l = this.npcList; l.length = 0; for (const e of s.list) if (e.isBot) l.push(e.wire ||= { id: e.id, kind: 'bot', name: e.name, color: e.color, pose: e.pose }); for (const e of s.mons) if (e.awake) l.push(e.wire ||= { id: e.id, kind: 'monster', mk: e.mk, name: e.name, color: e.color, pose: e.pose });
        n.setNpcPoses(l);
      }
    } else if ((this.helloT -= dt) <= 0) { this.helloT = 1.5; n.sendEvent('hello', {}); }
    { const i = this.input, P = this.myPose; P.mouth += (Math.max(i.left.fingers.index, i.right.fingers.index) > 0.6 ? 1 - P.mouth : 0.06 - P.mouth) * Math.min(1, dt * 12); } // a trigger opens a player monster's mouth
    if (live && (this.tPose -= dt) <= 0) { this.tPose = 0.05; n.sendPose(pack(this.myPose, this._pk)); }
    this.view.update(dt); this._powers(dt);
  }
  present(dt, cam) { this.view.present(dt, cam); }
}
function pack(p, o) {
  p.head.pos.toArray(o.h, 0); p.head.quat.toArray(o.h, 3); p.left.pos.toArray(o.l, 0); p.left.quat.toArray(o.l, 3); p.right.pos.toArray(o.r, 0); p.right.quat.toArray(o.r, 3);
  const l = p.fingers.left, r = p.fingers.right, f = o.f; f[0] = l.index; f[1] = l.grip; f[2] = l.thumb; f[3] = r.index; f[4] = r.grip; f[5] = r.thumb; o.m = p.mouth; return o;
}
