// Match rules and multiplayer roles.
//   HostSim    : the only thing that decides anything. Runs on whoever hosts the room (or on you, when alone).
//   ClientView : what everybody sees. Applies world snapshots + events, draws apes, tags, sounds, readouts.
//   Game       : picks which of the two this headset is running and feeds them.
// Your own hits are always *requests*: the host checks them, then tells everyone what happened.
import { Vector3, Quaternion, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { NavGraph, Bot, MonsterNPC, makeFighter, BOTS_ENABLED, FILL_TO } from './bots.js';
import { Hit } from './locomotion.js';
import { gripQuat } from './ape.js';
import { MONSTERS } from './monster.js';

const ROSTER = [ // name, colour, traits
  ['UNCLE FEMUR', 0x6b4a2f, { skill: 0.92, nerve: 0.8, climber: 0.3 }], ['GRISTLE', 0x7d8a3a, { skill: 0.78, nerve: 0.5, climber: 0.9 }],
  ['LIL SPLEEN', 0x7a3f8c, { skill: 0.6, nerve: 0.1, climber: 0.7 }], ['TENDON DAVE', 0x2f6f8f, { skill: 0.86, nerve: 0.6, climber: 0.5 }],
  ['MINCE', 0xb8562a, { skill: 0.7, nerve: 0.9, climber: 0.2 }], ['BIG MARROW', 0xcfc3a4, { skill: 0.82, nerve: 0.7, climber: 0.6 }],
];
const SLAP = 2.4, HEAVY = 5.2, IT_COLOR = 0xc3160c, HOLD_FOR = 8;
const F = { INF: 1, IT: 2, DEAD: 4, OUT: 8, CL: 16, CR: 32, SAFE: 64, TURNING: 128, HID: 256 };
const PLAYER_HP = 6, AWAY = 18; // heavy hits a player's monster takes; how far off NPC monsters first appear
const DENS = [['forest', 'knucklewright'], ['forest', 'tallow'], ['ward', 'choirmaw'], ['ward', 'tallow']];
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
    this.exitsOpen = false; this.exitT = 0; this.prey = []; this.held = new Map(); this.stats = { hits: 0, refused: 0, severs: 0, bursts: 0, tags: 0, rounds: 0, rescues: 0, npcHits: 0, npcBursts: 0 };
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
        e.hands = { left: e.pose.left, right: e.pose.right }; this._add(e);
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
  someoneIsMonster() { if (this.list.some((e) => e.mk)) return true; for (const r of this.held.values()) if (r[7]) return true; return false; }
  _monsters() { // exactly the monsters this mode calls for, and none while a player is one
    let want = [];
    if (this.someoneIsMonster()) this.calmUntil = this.now + 5;
    else if (this.mode === 'CASUAL') { if (this.now >= this.calmUntil) want = DENS.map(([area, mk], i) => ['n' + i, area, mk]); }
    else if (this.mode === 'ROT' && this.phase !== 'wait') want = [['m', 'ward', this.rotKind ||= pick(MONSTERS).id]];
    for (const m of [...this.mons]) if (!want.some((w) => w[0] === m.id && w[2] === m.mk)) { this.mons.splice(this.mons.indexOf(m), 1); this.ents.delete(m.id); for (const b of this.list) if (b.isBot) b.mem.delete(m.id); this.dirty = true; }
    for (const [id, area, mk] of want) {
      if (this.ents.has(id)) continue; const m = new MonsterNPC(this.graph, monsterInfo(mk), area);
      m.id = id; m.cool = new Map(); m.itTime = 0; m.lured = -1; this._leash(m); if (id === 'm') m.starve(); m.pos.set(0, -50, 0); this.ents.set(id, m); this.mons.push(m); this.dirty = true;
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
    if (!this.mons.length) return;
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
        m.sense(this.list);
        m.think(0.1, () => (quiet ? null : this._pick(m, (e) => this._edible(m, e), (e) => (e.protect > 0 ? 8 : 0))), (k) => this._go(m, 'chase', k), () => this._lure(m), say);
      }
      m.update(dt); m.act(dt, (p) => this.graph.clear(m.pos, p, 0.12), say); this._botHits(m);
      if (m.needsRescue || m.pos.y < this.world.killY) { m.awake = false; m.needsRescue = false; this.stats.rescues++; this.dirty = true; }
    }
  }
  _edible(m, e) { return !e.dead && !e.escaped && !e.mk && !(this.mode === 'ROT' && e.infected) && !this.game.inStump(e.pos); }
  _lure(m) { // in Rot it is drawn to noise: a generator coming on, somebody cranking
    if (m.lured >= 0 && this.now < m.lureT && m.node !== m.lured) return m.lured; m.lured = -1;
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
  // A player asks to be a monster (or an ape again). Only ever in CASUAL; the host's own wish ends the round.
  become(id, kind) {
    const e = this.ents.get(id), info = kind ? monsterInfo(kind) : null; if (!e || !e.isPlayer || (kind && !info)) return false; if (!kind && !e.mk) return false;
    if (this.mode !== 'CASUAL') { if (!kind || !e.local) { this.emit('refuse', { v: id, why: 'WAIT FOR CASUAL' }); return false; } this.game.settings.set('mode', 'CASUAL'); this.start('CASUAL'); }
    if (e.mk === (kind || null)) return true; if (this.now < (e.changeAt || 0)) return false; e.changeAt = this.now + 1;
    e.mk = kind || null; e.dead = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; if (kind) e.den = info.home === 'both' ? pick(['forest', 'ward']) : info.home;
    this._monsters(); this.emit('become', { v: id, mk: e.mk }); this._respawnEvent(e); this.dirty = true; return true;
  }
  toStump(id) { const e = this.ents.get(id); if (!e || !e.isPlayer || e.dead) return; if (e.mk) this.become(id, null); else { e.protect = 2; this._respawnEvent(e, null, 'lobby'); this.dirty = true; } }
  _add(e) { e.itTime = 0; e.protect = 3; e.cool = new Map(); this.ents.set(e.id, e); this.list.push(e); this.dirty = true; }
  _drop(e) {
    this.ents.delete(e.id); for (const m of this.mons) m.mem.delete(e.id); this.list.splice(this.list.indexOf(e), 1); this.dirty = true; for (const b of this.list) if (b.isBot) b.mem.delete(e.id);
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
      ents: [...this.list, ...this.mons].map((e) => [e.id, e.name, e.color, (e.infected ? F.INF : 0) | (e.it ? F.IT : 0) | (e.dead ? F.DEAD : 0) | (e.escaped ? F.OUT : 0) | (e.claw.left ? F.CL : 0) | (e.claw.right ? F.CR : 0) | (e.protect > 0 ? F.SAFE : 0) | (e.pendingRot ? F.TURNING : 0) | (e.npc && !e.awake ? F.HID : 0), e.score, +e.itTime.toFixed(1), e.isBot ? 1 : 0, e.mk || 0, e.hurt]) };
  }
  _row(e, r) { const f = r[3]; e.infected = !!(f & F.INF); e.it = !!(f & F.IT); e.dead = !!(f & F.DEAD); e.respawn = 1.5; e.escaped = !!(f & F.OUT); e.claw.left = !!(f & F.CL); e.claw.right = !!(f & F.CR); e.pendingRot = !!(f & F.TURNING); e.score = +r[4] || 0; e.itTime = +r[5] || 0; e.protect = 2; if (monsterInfo(r[7])) { e.mk = r[7]; e.hurt = +r[8] || 0; if (e.isPlayer) { const h = monsterInfo(e.mk).home; e.den = h === 'both' ? 'forest' : h; } } this._boost(e); }
  _restore(w) { // the old host left: carry the same round on, and keep everyone's place while they reconnect
    this.mode = w.mode; this.phase = w.phase; this.phaseT = +w.pt || 0; this.time = +w.time || 0; this.exitsOpen = !!w.xo; this.exitT = +w.xt || 0; this.lastClean = w.last; this.rotKind = monsterInfo(w.rk) ? w.rk : null; if (+w.calm > 0) this.calmUntil = +w.calm;
    for (const r of w.ents || []) if (!r[6] && r[0] !== this.game.lastLeft) this.held.set(r[0], r);
    (w.gens || []).forEach((x, i) => { if (this.gens[i]) { this.gens[i].progress = +x[0] || 0; this.gens[i].on = !!x[1]; } });
    this.syncRoster();
    for (const r of w.ents || []) if (r[6]) { const e = this.ents.get(r[0]); if (!e) continue; this._row(e, r); const p = this.game.view.poseOf(e.id), n = p ? this.graph.nearest(p.head.pos, 6, false, (i) => !e.ban(i)) : -1; if (e.npc) { e.awake = !(r[3] & F.HID) && n >= 0 && !e.dead; if (e.dead) e.respawn = 20; e.protect = 0; } if (n >= 0) e.place(n); }
    if (this.mode === 'TAG' && !this.list.some((e) => e.it) && ![...this.held.values()].some((r) => r[3] & F.IT)) this._makeIt(pick(this.list), null);
    this.restored = true; this.dirty = true;
  }

  // --- rounds ---------------------------------------------------------------
  start(mode, first = false) {
    if (!MODES[mode]) return;
    this.mode = mode; for (const e of this.list) { e.mk = null; e.hurt = 0; } this.rotKind = null; this.calmUntil = -1; this.syncRoster(); this.phaseT = 0; this.stats.rounds++; this.time = MODES[mode].time || 0; this.exitsOpen = false; this.exitT = 0; this.lastClean = null; this.noise = -1;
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
  _spots(area = MODES[this.mode].area) { const s = this.world.spawn[area]; return Array.isArray(s) ? s : [s]; }
  _respawnEvent(e, used, area) {
    const l = this._spots(area || (e.mk ? e.den : undefined)); let free = used ? l.filter((x) => !used.includes(x)) : l;
    if (e.mk) { const quiet = l.filter((x) => !this.list.some((o) => o !== e && o.pos.distanceTo(x.pos) < 9)); if (quiet.length) free = quiet; } // a monster never pops up on top of somebody
    const at = pick(free.length ? free : l); if (used) used.push(at);
    const j = free.length > 1 ? 0.15 : 0.6; this.emit('respawn', { v: e.id, at: [at.pos.x + rand(-j, j), at.pos.y + 0.62, at.pos.z + rand(-j, j), at.yaw || 0], rot: e.infected });
  }
  _spawnBot(b) {
    let n = 0; const area = MODES[this.mode].area;
    for (let i = 0; i < 24; i++) { n = this.graph.random(area); if (this.graph.nodes[n].n.y < 0.6 || b.ban(n)) continue; let near = 99; for (const e of this.list) if (e !== b && !e.dead) near = Math.min(near, this.graph.perch[n].distanceTo(e.pos)); if (near > (area === 'lobby' ? 1.6 : 6)) break; }
    b.goal.area = area; b.place(n); b.mem.clear(); b.needsRescue = false; b.protect = 3;
  }
  _finish(win, how, data) { if (this.phase === 'over') return; this.phase = 'over'; this.phaseT = 0; this.dirty = true; this.emit('end', { win, how, ...data }); }
  _boost(e) { e.boost = e.infected || e.it ? 1.25 : 1; }
  _makeIt(e, by) { for (const x of this.list) if (x.it) { x.it = false; this._boost(x); } e.it = true; e.noTagBack = by; e.tagBackT = 3; e.protect = Math.max(e.protect, 0.5); this._boost(e); this.dirty = true; }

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
    this._runMonsters(dt);
  }
  _track(e, dt, net) {
    if (e.local) { e.vel.copy(this.game.loco.velocity); return; }
    e.prev.copy(e.pos); if (!net.getPose(e.id, e.pose)) return;
    if (!e.poseOk) { e.poseOk = true; e.prev.copy(e.pos); }
    _a.subVectors(e.pos, e.prev).multiplyScalar(1 / dt); if (_a.lengthSq() < 400) e.vel.lerp(_a, Math.min(1, dt * 10));
  }
  _respawn(e) {
    e.dead = false; e.hurt = 0; e.claw.left = e.claw.right = false; e.protect = 3; if (e.pendingRot) { e.pendingRot = false; e.infected = true; this._boost(e); }
    if (e.isBot) this._spawnBot(e); else this._respawnEvent(e); this.dirty = true;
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
    if (!a || !d || !finite3(d.p) || !finite3(d.d) || !Number.isFinite(d.power) || a.dead || a.escaped || !a.poseOk) return no();
    const at = new Vector3().fromArray(d.p), side = d.side === 'left' ? 'left' : 'right', speed = Math.max(0, Math.min(14, d.power)); _dir.fromArray(d.d);
    if (a.pos.distanceTo(at) > 2.5) return no();
    const v = this.ents.get(d.target); if (!v || v === a || v.dead || v.escaped || (v.npc && !v.awake) || Math.sqrt(bodyDist2(at, v.pos)) > 0.9) return no();
    return this._contact(a, side, v, speed, at, _dir) || no();
  }
  _contact(a, side, v, speed, point, dir) {
    if ((a.cool.get(v.id) || 0) > this.now) return false;
    if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0); dir.normalize(); const base = { a: a.id, v: v.id, side, p: arr(point), d: arr(dir), s: +speed.toFixed(1) };
    if (this.mode === 'TAG' && a.it && this.phase === 'play') {
      if (v.protect > 0 || (a.noTagBack === v && a.tagBackT > 0)) return false;
      a.cool.set(v.id, this.now + 0.5); this._makeIt(v, a); a.protect = 1.2; this.stats.tags++; this.emit('tag', base); return true;
    }
    if (this.mode === 'INFECTION' && a.infected && !v.infected && this.phase === 'play') {
      if (v.protect > 0) return false;
      a.cool.set(v.id, this.now + 0.5); a.score++; v.infected = true; v.protect = 1; this._boost(v); this.stats.tags++; this.dirty = true; this.emit('tag', base); return true;
    }
    if (speed < SLAP || v.protect > 0 || a.protect > 2 || this._friends(a, v) || (a.npc && this.phase !== 'play')) return false;
    a.cool.set(v.id, this.now + 0.42); this.stats.hits++; const power = Math.min(1, speed / 9), hitDir = dir.clone();
    const heavy = speed >= HEAVY || (a.mk && !v.mk) || (this.mode === 'ROT' && a.infected && speed > 3.4), shove = hitDir.clone().multiplyScalar(1.2 + power * 4); shove.y = Math.max(1, dir.y * 3 + 1.4); if (v.mk) shove.multiplyScalar(0.5); if (a.npc) this.stats.npcHits++;
    base.k = arr(shove); this.emit('hit', base); if (v.npc) { v.knock(shove); if (heavy) v.flinch(); if (!a.mk && v.mood !== 'chase') { v.feel('chase'); v.sulk = 0; } } else if (v.isBot) { v.knock(shove); v.grudge = a; v.grudgeT = 7 + 6 * v.nerve; }
    if (heavy) {
      if (v.mk) { v.hurt++; v.hurtAt = this.now; if (v.hurt >= (v.npc ? v.toughness : PLAYER_HP)) { a.kills++; if (this.mode === 'CASUAL') a.score++; this.burst(v, hitDir, a); } }
      else if (v.claw.left || v.claw.right) { a.kills++; if (this.mode === 'CASUAL') a.score++; this.burst(v, hitDir, a); if (a.npc) { a.feel('feed'); a.full = rand(3.5, 5.5); a.after = 6; } }
      else { if (a.npc) { a.feel('feed'); a.full = rand(0.7, 1.4); a.after = 1.6; } const s = _a.subVectors(point, v.pos).dot(_b.set(1, 0, 0).applyQuaternion(v.quat)) < 0 ? 'left' : 'right'; v.claw[s] = true; this.stats.severs++; this.emit('sever', { a: a.id, v: v.id, side: s, d: base.d }); }
      this.dirty = true;
    }
    return true;
  }
  burst(v, dir, by) {
    if (v.dead) return; v.dead = true; v.respawn = v.npc ? (this.mode === 'ROT' ? 20 : 40) : 3; this.stats.bursts++; if (v.npc) this.stats.npcBursts++; if (this.mode === 'ROT' && !v.infected && !v.mk) v.pendingRot = true;
    this.emit('burst', { a: by ? by.id : 'm', v: v.id, d: arr(dir), p: arr(v.pos) }); this.dirty = true;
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
  set(text, color) {
    const key = text + color; if (key === this.text) return; this.text = key; const c = this.canvas.getContext('2d'); c.clearRect(0, 0, 512, 96);
    c.font = '700 60px "Arial Narrow", "Roboto Condensed", Roboto, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = 'rgba(12,6,5,.92)'; c.strokeText(text, 256, 50, 490); c.fillStyle = color; c.fillText(text, 256, 50, 490); this.tex.needsUpdate = true;
  }
  place(head, d) { const s = this.sprite; s.position.copy(head); s.position.y += 0.42; s.material.opacity = d > 12 ? 1 - (d - 12) / 4 : 1; const k = 0.75 + d * 0.045; s.scale.set(0.96 * k, 0.18 * k, 1); }
  dispose() { this.scene.remove(this.sprite); this.tex.dispose(); this.sprite.material.dispose(); }
}

const title = (mk) => { const n = monsterInfo(mk).name.toUpperCase(); return n.startsWith('THE ') ? n : 'THE ' + n; };
const VOICE = { // [wanted sound, stand-in, gain, rate]
  move: { choirmaw: ['ribs_creak', 'ribs_creak', 0.7, 1], knucklewright: ['knuckle_crack', 'crack', 0.45, 0.7], tallow: ['tallow_drip', 'splat', 0.3, 0.6] },
  scream: { choirmaw: ['scream', 'scream', 1, 1], knucklewright: ['knuckle_roar', 'scream', 1, 0.62], tallow: ['tallow_hiss', 'scream', 0.8, 1.35] },
  tell: { choirmaw: ['ribs_creak', 'ribs_creak', 1, 1.35], knucklewright: ['knuckle_grunt', 'crack', 0.9, 0.55], tallow: ['tallow_hiss', 'ribs_creak', 0.8, 1.6] },
};
export class ClientView {
  constructor(game) {
    this.game = game; this.avatars = new Map(); this.S = null; this.creak = 0; this.beating = false; this.mute = false; // mute: a menu is open, hands are for poking
    this.frame = 0; this.slapAt = 0; this.mine = null;
    this.gens = game.world.generators.map(() => ({ p: -1, on: null, loop: null, tick: 0 })); this.exitsOpen = null;
  }
  poseOf(id) { const a = this.avatars.get(id); return a && a.ok ? a.pose : null; }
  _body(mk, local, color) { const g = this.game; return mk ? g.createMonsterBody(mk, { local }) : g.createApe({ color, local }); }
  _avatar(id, mk, npc) {
    const g = this.game, local = id === g.myId, pose = local ? g.myPose : makePose(), hand = () => ({ p: new Vector3(), v: 0, down: false, n: new Vector3(0, 1, 0), hasN: false, flat: 0, out: new Vector3() });
    const a = { id, local, npc, mk, pose, ape: this._body(mk, local, 0x7a5a3a), flags: 0, color: -1, name: '', shown: true, claw: { left: false, right: false }, inf: false, blood: 0, lag: 0, ok: local, vel: new Vector3(), prev: new Vector3(), slap: { left: hand(), right: hand() }, cool: 0, row: null, tag: local || npc ? null : new NameTag(g.scene) }; if (!('mouth' in pose)) pose.mouth = 0;
    g.scene.add(a.ape.group); if (!a.ok) a.ape.setVisible(false); this.avatars.set(id, a); if (local) this.mine = a; return a;
  }
  _remove(a) { this.avatars.delete(a.id); this.game.scene.remove(a.ape.group); a.ape.dispose(); if (a.tag) a.tag.dispose(); if (this.mine === a) this.mine = null; }
  _swap(a, mk) { // ape to monster or back: same player, new body
    this.game.scene.remove(a.ape.group); a.ape.dispose(); a.mk = mk; a.ape = this._body(mk, a.local, 0x7a5a3a); this.game.scene.add(a.ape.group);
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
      if (a.tag) a.tag.set(mk ? name + ' - ' + monsterInfo(mk).name.toUpperCase() : name, mk ? '#ff7a5c' : it ? '#ff5038' : inf ? '#b7e05a' : '#f0e4c8'); else if (a.local) g.loco.setInfected(inf || it);
    }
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
      _a.subVectors(a.pose.head.pos, a.prev).multiplyScalar(1 / dt); if (_a.lengthSq() < 400) a.vel.lerp(_a, Math.min(1, dt * 12)); if (a.shown) this._slaps(a, dt);
    }
    const mf = this.mine ? this.mine.flags : F.DEAD; if (!(mf & (F.DEAD | F.OUT)) && this.mine.shown && !this.mute) this._myHits();
    S.gens.forEach((x, i) => { const v = this.gens[i]; if (v && x[2] && !x[1] && (v.tick -= dt) <= 0) { v.tick = 0.42; au.play('ribs_creak', { pos: g.world.generators[i].pos, gain: 0.25, rate: 0.8 + x[0] }); if (x[2] === g.myId) this._buzz(null, 0.25 + 0.4 * x[0], 50); } });
    let near = null, nd = 1e9; // the nearest thing with a mouth
    if (this.mine && !this.mine.mk && !(mf & (F.INF | F.DEAD | F.OUT)) && S.phase === 'play') for (const a of this.avatars.values()) if (a.mk && a.ok && a.shown) { const d = a.pose.head.pos.distanceTo(g.loco.head); if (d < nd) { nd = d; near = a; } }
    const after = near && ((near.pose.state | 0) === 2 || !near.npc), reach = S.mode === 'ROT' ? 24 : after ? 16 : 9, beat = near ? Math.max(0, Math.min(1, (reach - nd) / (reach - 4))) : 0;
    if (beat > 0 || this.beating) { this.beating = beat > 0; au.setHeartbeat(beat); }
    if (near && (this.creak -= dt) <= 0) { this.creak = after ? 0.9 : rand(2, 4.5); if (nd < 25) this._voice(near, 'move'); }
  }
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
  _name(id) { const a = this.avatars.get(id); return a ? (a.local ? 'YOU' : a.npc ? title(a.mk) : a.name) : 'SOMETHING'; }
  _bloody(id, n) { const a = this.avatars.get(id); if (a) { a.blood = Math.min(1, a.blood + n); a.ape.setBlood(a.blood); } }

  // Something happened (host's word). Same code on every headset.
  fx(k, d) {
    const g = this.game, { audio, gore, hud } = g, me = g.myId, V = d.v !== undefined ? this.avatars.get(d.v) : null, mine = d.v === me, color = V ? (V.mk ? monsterInfo(V.mk).color : V.color) : 0x7a5a3a, tag = this.S && this.S.mode === 'TAG';
    const p = finite3(d.p) ? new Vector3().fromArray(d.p) : new Vector3(), dir = finite3(d.d) ? new Vector3().fromArray(d.d) : new Vector3(0, 1, 0);
    switch (k) {
      case 'round': gore.clear(); for (const a of this.avatars.values()) { a.ape.clearWounds(); a.blood = 0; a.ape.setBlood(0); } audio.setHeartbeat(0); if (!d.first && MODES[d.m]) { audio.play('round_start', {}); hud.flash(MODES[d.m].name, MODES[d.m].blurb, 4); } break;
      case 'go': audio.play('tag', {}); break;
      case 'respawn': if (mine) { g.placeMe(d.at); if (d.rot && this.S && this.S.mode === 'ROT') hud.flash('YOU ARE ROTTING', 'Hunt the ones still breathing.', 4); } break;
      case 'hit': {
        const pw = Math.min(1, (+d.s || 0) / 9); audio.play('hit', { pos: p, gain: 0.4 + pw * 0.6, rate: rand(0.9, 1.1) }); gore.hit(p, dir, pw, color, V && V.mk); if (V) V.ape.wound(p, pw * 0.5); this._bloody(d.a, pw * 0.5);
        if (mine) { this._buzz(null, 0.5 + pw * 0.5, 70); if (finite3(d.k)) g.loco.velocity.add(_b.fromArray(d.k).multiplyScalar(0.6)); } break;
      }
      case 'sever': {
        if (!V || V.mk || (d.side !== 'left' && d.side !== 'right')) break; const h = V.pose.head; p.set(d.side === 'left' ? -0.24 : 0.24, -0.2, 0).applyQuaternion(h.quat).add(h.pos); if (!V.claw[d.side]) { V.claw[d.side] = true; V.ape.sever(d.side); }
        gore.limb(p, dir, color, d.side); audio.play('tear', { pos: p }); audio.play('crack', { pos: p }); if (mine) { this._buzz(d.side, 1, 220); hud.flash('ARM OFF', 'The bone still works. One more and you burst.', 2.5); } break;
      }
      case 'burst':
        if (!V) break; gore.burst(V.local ? p : V.ape, dir, color, V.mk); audio.play('burst', { pos: p }); audio.play('splat', { pos: p }); if (V.mk) audio.play('crack', { pos: p }); V.shown = false; V.ape.setVisible(false); this._bloody(d.a, 0.6);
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
        if (d.v === me) { if (m) { g.hud.flash(title(m.id), 'That is you now. Six heavy hits put you down.', 4); audio.play('scream', { rate: 0.8, gain: 0.7 }); } else hud.flash('GORILLA AGAIN', '', 2); }
        else if (m) { audio.play('scream', { gain: 0.6, rate: 0.75 }); hud.flash(who + ' IS THE MONSTER', title(m.id) + ' is out there.', 4); } else hud.flash('', who + ' IS A GORILLA AGAIN', 2.5); break;
      }
      case 'refuse': if (mine) hud.flash('', String(d.why || 'NOT NOW').slice(0, 40), 2.5); break;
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
      const see = a.ok && a.shown, d = a.pose.head.pos.distanceTo(cam); if (a.tag) { a.tag.sprite.visible = see && d < 16; if (a.tag.sprite.visible) a.tag.place(a.pose.head.pos, d); }
      if (!see) continue; a.lag += dt; if (d < 30 || (this.frame + i) % 3 === 0) {
        if (d < 30) a.pose.ground = this.game.collider.rayCast(a.pose.head.pos, DOWN, 1.2, _hit) ? _hit.distance : null; // how low it crouches
        if (a.row && !a.row[6]) { this._flatten(a, 'left', a.lag); this._flatten(a, 'right', a.lag); }
        if (a.mk) a.ape.setMouth(a.pose.mouth || 0); a.ape.update(a.lag, a.pose); a.lag = 0; }
    }
    this.game.gore.update(dt);
  }
  hud(force) {
    const S = this.S, m = S.mode, my = this.mine, row = my && my.row, f = my ? my.flags : 0, P = S.phase, H = this.game.hud; let role, line, time = '';
    if (P === 'wait') { H.set(MODES[m].name, 'WAITING', 'NEEDS 2 APES', 'SEND THEM THE CODE', force); return; }
    if (m === 'CASUAL') { role = my && my.mk ? title(my.mk) : 'NO RULES'; line = my && my.mk ? 'HITS TAKEN ' + (row ? row[8] : 0) + '/' + PLAYER_HP : 'BURSTS ' + (row ? row[4] : 0); }
    else {
      time = P === 'over' ? 'NEXT ' + clock(15 - this.pt) : P === 'ready' ? 'READY ' + Math.max(0, Math.ceil(4 - this.pt)) : clock(S.xo ? this.xt : this.t);
      if (m === 'TAG') { const it = S.ents.find((r) => r[3] & F.IT); role = f & F.IT ? 'YOU ARE IT' : 'IT: ' + (it ? it[1] : '-'); line = 'AS IT ' + clock(row ? Math.floor(row[5]) : 0); }
      else if (m === 'INFECTION') { const c = S.ents.filter((r) => !(r[3] & F.INF)).length; role = f & F.INF ? 'ROTTEN' : 'CLEAN'; line = c + ' CLEAN  ' + (S.ents.length - c) + ' ROTTEN'; }
      else { const on = S.gens.filter((x) => x[1]).length, crank = S.gens.find((x) => x[2] === this.game.myId && !x[1]); role = f & F.OUT ? 'OUT' : f & F.INF ? 'ROTLING' : 'SURVIVOR'; line = S.xo ? 'EXITS OPEN' : crank ? 'CRANK ' + Math.floor(crank[0] * 20) * 5 + '%' : 'GENERATORS ' + on + '/' + S.gens.length; }
    }
    H.set(MODES[m].name, time, role, line, force);
  }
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
    this._pk = { h: new Array(7), l: new Array(7), r: new Array(7), f: new Array(6), m: 0, s: 0 };
    const n = this.net;
    n.on('event', (type, data, from) => {
      if (this.sim) { if (type === 'hit') this.sim.request(from, data); else if (type === 'become') this.sim.become(from, data && typeof data.mk === 'string' ? data.mk : null); else if (type === 'stump') this.sim.toStump(from); else if (type === 'hello') { this.sim.syncRoster(); this.sim.hello(from); } }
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
  broadcast(k, d, to) { if (this.net.state === 'online' && this.net.peers.size) this.net.sendEvent('fx', { k, ...d }, to); this.show(k, d); }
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
  // --- be the monster: what the menu shows and does ---
  menuState() {
    const S = this.view.S, my = this.view.mine, isMonster = !!(my && my.mk), ok = !!this.sim || !!(S && S.mode === 'CASUAL');
    return { isMonster, kind: isMonster ? my.mk : null, canBecome: ok && !!S, reason: ok ? '' : S ? 'WAIT FOR CASUAL' : 'FINDING A ROOM', monsters: MONSTERS };
  }
  _ask(type, data, act) { if (this.sim) { act(); this.sim.dirty = false; this.view.apply(this.sim.snapshot()); if (this.net.state === 'online') this.net.setWorldState(this.sim.snapshot()); } else if (this.net.state === 'online') this.net.sendEvent(type, data); }
  become(kind) { this._ask('become', { mk: kind }, () => this.sim.become(this.myId, kind)); }
  gorilla() { this._ask('become', { mk: null }, () => this.sim.become(this.myId, null)); }
  stump() { this._ask('stump', {}, () => this.sim.toStump(this.myId)); }
  update(dt) {
    this._sync(); const L = this.loco, n = this.net, live = n.state === 'online' && n.peers.size > 0, s = this.sim;
    if (L.head.y < this.world.killY) { L.velocity.set(0, 0, 0); if (s) s.hello(this.myId); else if (this.helloT > 1e8) this.helloT = 0; }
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
    this.view.update(dt);
  }
  present(dt, cam) { this.view.present(dt, cam); }
}
function pack(p, o) {
  p.head.pos.toArray(o.h, 0); p.head.quat.toArray(o.h, 3); p.left.pos.toArray(o.l, 0); p.left.quat.toArray(o.l, 3); p.right.pos.toArray(o.r, 0); p.right.quat.toArray(o.r, 3);
  const l = p.fingers.left, r = p.fingers.right, f = o.f; f[0] = l.index; f[1] = l.grip; f[2] = l.thumb; f[3] = r.index; f[4] = r.grip; f[5] = r.thumb; o.m = p.mouth; return o;
}
