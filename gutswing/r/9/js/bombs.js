// Bombs: in CASUAL the only thing that stops the map monsters (a punch does nothing to them).
// A few bombs lie at spots in the forest and the ward. Close a hand on one to pick it up, open the hand to throw it.
// It lights when it leaves the hand, flies with gravity and goes off on the first thing it touches or when the fuse
// runs out. Map monsters in the blast come apart; apes in it are thrown, and one right next to it loses an arm.
//   BombSim  : host only (HostSim.bombs). Picks the spots, checks grabs and throws, flies them, does the damage.
//   BombView : every headset (Game.bombView). Draws them (bombfx.js), and notices my own hand grabbing and throwing.
// Rows in the world snapshot (S.bm), one per bomb: [id, ver, map 0 forest | 1 ward, sx, sy, sz, state, ...]
//   state 0 at its spot | 1 carried: who, side 0 left / 1 right | 2 flying: px py pz vx vy vz fuseLeft throwNo thrower
//   | 3 used: seconds until it is back. ver counts that bomb's changes, so an old snapshot never undoes a newer effect.
import { Vector3, Quaternion, Mesh, SphereGeometry, CylinderGeometry, MeshStandardMaterial, MeshBasicMaterial, Group } from 'three';
import { Hit } from './locomotion.js';

export const BOMB = { perMap: 4, respawn: 45, fuse: 3, radius: 3.2, sever: 1.1, knock: 9, reach: 0.3, maxSpeed: 20, monsterBack: 60 };
// The rest of the numbers. Most players drop things by accident, so a hand opened slower than `drop` m/s just puts the
// bomb back where it came from instead of setting it off at their feet.
const K = { size: 0.11, gravity: 9.81, close: 0.7, open: 0.45, window: 0.35, screenReach: 1.6, slack: 0.4, from: 0.6, drop: 1.5,
  self: 0.3, apeR: 0.22, monR: 0.38, apeLow: 0.42, monLow: 0.6, sub: 1 / 90, gap: 18, den: 3.5, spawn: 3, screenSpeed: 10 };
const MAPS = ['forest', 'ward'], SIDES = ['left', 'right'], FREE = 0, CARRIED = 1, FLYING = 2, USED = 3;
const DEAD = 4, OUT = 8, HID = 256, CAUGHT = 512; // ClientView row flags (modes.js F)
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _q = new Quaternion(), _hit = new Hit(), UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);
const r3 = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)], r2 = (n) => +(+n).toFixed(2);
const finite3 = (v) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(Number.isFinite);
const isStump = (sim, p) => sim.game.inStump(p);
// Distance from a point to somebody's body: a short upright segment from the head down, minus its radius.
function bodyGap(p, head, low, r) { const y = Math.max(head.y - low, Math.min(head.y, p.y)); return Math.hypot(p.x - head.x, p.y - y, p.z - head.z) - r; }
// Where a held bomb sits: a little into the palm of the hand pose (see gripQuat in ape.js: fingers along -Y, palm along -s X).
export function palm(out, pos, quat, side) { return out.set(side === 'left' ? 0.045 : -0.045, -0.035, 0).applyQuaternion(quat).add(pos); }
// One step of flight. Returns true when it touched the world (p is then the contact, n its normal).
function fly(p, v, dt, collider, n) {
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(K.sub, left); left -= h; v.y -= K.gravity * h; _d.copy(v).multiplyScalar(h); const l = _d.length(); if (l < 1e-6) continue;
    if (collider.sphereCast(p, K.size * 0.7, _d, l, _hit)) { p.addScaledVector(_d, _hit.distance / l); if (n) n.copy(_hit.normal); return true; }
    p.add(_d);
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
export class BombSim {
  constructor(sim) {
    this.sim = sim; this.list = []; this.active = false; this.said = new Set(); this.n = 0;
    Object.assign(sim.stats, { bombGrabs: 0, bombThrows: 0, bombBlasts: 0, bombKills: 0, bombRefused: 0 });
    this._spots();
  }
  // Spots: open, flat floor in each map that players can get to, spread out, not by the tunnels, the dens or the spawns.
  _spots(from) {
    this.list = [];
    if (from) { for (const s of from) this.list.push(this._bomb(s.id, s.map, s.at)); return; }
    const pools = this._pools();
    MAPS.forEach((area, mi) => {
      const pool = pools[area], got = [];
      for (let gap = K.gap; got.length < BOMB.perMap && gap > 1; gap *= 0.8) { // spread out, but anywhere in the map, not pushed to its edges
        got.length = 0; const left = [...pool].sort(() => Math.random() - 0.5);
        for (const c of left) if (got.length < BOMB.perMap && got.every((q) => q.distanceTo(c) >= gap)) got.push(c);
      }
      got.forEach((at, i) => this.list.push(this._bomb(mi * BOMB.perMap + i, mi, at)));
    });
  }
  _pools() { // worked out once per nav graph
    const g = this.sim.graph; if (g._bombPools) return g._bombPools;
    const W = this.sim.world, col = this.sim.game.collider, out = {};
    for (const area of MAPS) {
      const dens = (W.monsterSpawns && W.monsterSpawns[area]) || [], spawns = [].concat(W.spawn[area] || []).map((s) => s.pos), c = [];
      for (const i of g.home[area] || []) {
        const nd = g.nodes[i], p = nd.p; if (nd.area !== area || nd.n.y < 0.85 || g.off[i] || !g.adj[i].length || W.areaAt(p) !== area || (W.isSafe && W.isSafe(p))) continue;
        _a.copy(p).addScaledVector(UP, 0.5); if (!col.rayCast(_a, DOWN, 1, _hit) || _hit.normal.y < 0.8) continue; const at = _hit.point.clone(); at.y += K.size + 0.01;
        if (dens.some((q) => q.distanceTo(at) < K.den) || spawns.some((q) => q.distanceTo(at) < K.spawn) || W.areaAt(at) !== area || (W.isSafe && W.isSafe(at))) continue;
        _a.copy(at); if (col.rayCast(_a, UP, 1.4, _hit)) continue; let tight = false; // room to stand and reach it from any side
        for (let k = 0; k < 8 && !tight; k++) { _b.set(Math.cos(k * 0.785), 0, Math.sin(k * 0.785)); _a.copy(at); _a.y += 0.25; if (col.rayCast(_a, _b, 0.55, _hit)) tight = true; }
        if (!tight) c.push(at);
      }
      const ys = c.map((p) => p.y).sort((x, y) => x - y), ground = ys.length ? ys[Math.floor(ys.length * 0.2)] : 0; // on the floor, not up a tree
      out[area] = c.filter((p) => p.y < ground + 1.6);
    }
    return (g._bombPools = out);
  }
  _bomb(id, map, at) { return { id, map, spot: at.clone(), st: FREE, ver: 0, who: null, side: 'left', p: at.clone(), v: new Vector3(), fuse: 0, wait: 0, n: 0, by: null, born: 0, nrm: new Vector3(0, 1, 0) }; }
  _isOn() { const s = this.sim; return s.mode === 'CASUAL' && !(s.btm && s.btm.ph === 'hunt') && !s.list.some((e) => e.mk); }
  _change(b, st) { b.st = st; b.ver++; b.t = this.sim.now; this.sim.dirty = true; }
  _home(b, fx) { const wasOut = b.st !== FREE; b.who = null; b.by = null; b.p.copy(b.spot); b.v.set(0, 0, 0); this._change(b, FREE); if (fx && wasOut) this.sim.emit('bomb_back', { id: b.id, ver: b.ver, why: fx }); }
  reset() { for (const b of this.list) if (b.st !== FREE) { b.who = b.by = null; b.p.copy(b.spot); b.v.set(0, 0, 0); this._change(b, FREE); } }
  _oops(where, e) { if (!this.said.has(where)) { this.said.add(where); console.warn('bombs', where, e); } }

  update(dt) { try { this._update(dt); } catch (e) { this._oops('update', e); } }
  _update(dt) {
    const s = this.sim, on = this._isOn();
    if (on !== this.active) { this.active = on; this.reset(); s.dirty = true; } // a hunt starting (or another mode) takes them all away
    if (!on) return;
    for (const b of this.list) {
      if (b.st === CARRIED) { const e = s.ents.get(b.who); if (e ? !this._canHold(e) : !s.held.has(b.who)) this._home(b, 'drop'); }
      else if (b.st === FLYING) this._fly(b, dt);
      else if (b.st === USED && (b.wait -= dt) <= 0) this._home(b, 'back');
    }
  }
  _canHold(e) { const s = this.sim; return e.isPlayer && !e.mk && !e.dead && !e.escaped && !e.caught && !e.heldBy && !s.grabs.some((g) => g.v === e) && !isStump(s, e.pos); }

  // --- a player's hand ---------------------------------------------------------
  event(from, type, d) { try { return this._event(from, type, d); } catch (e) { this._oops('event', e); return false; } }
  _event(from, type, d) {
    const s = this.sim, e = s.ents.get(from), no = () => { s.stats.bombRefused++; return false; };
    if (!this.active || !e || !d || typeof d !== 'object') return no(); const b = this.list.find((x) => x.id === d.id), side = d.side === 'right' ? 'right' : 'left'; if (!b) return no();
    if (type === 'bgrab') {
      if (b.st !== FREE || !this._canHold(e) || (e.isPlayer && !e.poseOk) || this.list.some((x) => x.st === CARRIED && x.who === from && x.side === side)) return no();
      const reach = BOMB.reach * K.screenReach + (e.local ? 0.05 : K.slack); if (e.hands[side].pos.distanceTo(b.p) > reach) return no();
      b.who = from; b.side = side; s.stats.bombGrabs++; this._change(b, CARRIED); s.emit('bomb_grab', { id: b.id, ver: b.ver, a: from, side, p: r3(b.p) }); return true;
    }
    if (type === 'bthrow') {
      if (b.st !== CARRIED || b.who !== from || !finite3(d.p) || !finite3(d.v)) return no();
      const hand = e.hands[b.side].pos, p = _a.fromArray(d.p), off = _b.subVectors(p, hand); if (off.length() > K.from) off.setLength(K.from);
      const v = _c.fromArray(d.v); if (v.length() > BOMB.maxSpeed) v.setLength(BOMB.maxSpeed);
      if (v.length() < K.drop) { this._home(b, 'drop'); return true; } // let go, not thrown
      b.p.copy(hand).add(off); b.v.copy(v); b.fuse = BOMB.fuse; b.by = from; b.who = null; b.n = ++this.n; b.born = s.now; s.stats.bombThrows++; this._change(b, FLYING);
      s.emit('bomb_throw', { id: b.id, ver: b.ver, a: from, n: b.n, p: r3(b.p), v: r3(b.v), t: BOMB.fuse }); return true;
    }
    return no();
  }

  // --- flight: the host's arc is the one that counts ------------------------------
  _fly(b, dt) {
    const s = this.sim; b.fuse -= dt; _a.copy(b.p); const wall = fly(b.p, b.v, Math.max(0, Math.min(dt, dt + b.fuse)), s.game.collider, b.nrm);
    if (isStump(s, b.p)) { b.wait = BOMB.respawn; this._change(b, USED); s.emit('bomb_dud', { id: b.id, ver: b.ver, p: r3(b.p) }); return; } // the Stump is safe, always
    if (b.p.y < s.world.killY) { b.wait = BOMB.respawn; this._change(b, USED); s.emit('bomb_dud', { id: b.id, ver: b.ver, p: r3(b.p), lost: 1 }); return; }
    const own = s.now - b.born < K.self; let hit = null, ht = 2;
    for (const o of s.list) { // touching somebody on the way: the nearest point of this step's path
      if (o.dead || o.escaped || (o.isPlayer && !o.poseOk) || (own && o.id === b.by) || isStump(s, o.pos)) continue;
      const t = this._touch(_a, b.p, o.pos, o.mk ? K.monLow : K.apeLow, o.mk ? K.monR : K.apeR); if (t < ht) { ht = t; hit = o; }
    }
    for (const m of s.mons) { if (!m.awake || m.dead) continue; const t = this._touch(_a, b.p, m.pos, K.monLow, K.monR); if (t < ht) { ht = t; hit = m; } }
    if (hit) { b.p.lerpVectors(_a, b.p, ht); b.nrm.subVectors(b.p, hit.pos).setY(0).normalize(); this._blast(b, hit); }
    else if (wall || b.fuse <= 0) this._blast(b, null, wall);
  }
  _touch(a, b, head, low, r) { // first t in 0..1 along a->b that comes within r of that body, or 2
    const L = Math.max(1e-6, a.distanceTo(b)), n = Math.max(1, Math.ceil(L / 0.08)); if (head.distanceTo(b) > L + low + r + 0.5) return 2;
    for (let i = 0; i <= n; i++) { const t = i / n; _d.lerpVectors(a, b, t); if (bodyGap(_d, head, low, r) < K.size) return t; }
    return 2;
  }
  _blast(b, on, wall) {
    const s = this.sim, at = b.p.clone(), R = BOMB.radius, by = s.ents.get(b.by), credit = by && !by.mk ? by : { id: b.by || 'bomb', kills: 0, score: 0 }, hits = [], kills = [];
    const eye = _a.copy(at); if (wall) eye.addScaledVector(b.nrm, 0.15); const from = eye.clone();
    const seen = (p) => { _b.subVectors(p, from); const l = _b.length(); return l < 0.3 || !s.game.collider.rayCast(from, _b, l - 0.2, _hit); }; // walls stop a blast
    s.stats.bombBlasts++; b.wait = BOMB.respawn; b.v.set(0, 0, 0); this._change(b, USED);
    for (const m of [...s.mons]) { // map monsters: blown apart, back much later
      if (!m.awake || m.dead) continue; const d = Math.max(0, bodyGap(at, m.pos, K.monLow, K.monR)); if (d > R || (m !== on && !seen(m.pos))) continue;
      const dir = _c.subVectors(m.pos, at); if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0); dir.normalize(); dir.y += 0.5; dir.normalize();
      credit.kills++; if (s.mode === 'CASUAL') credit.score++; s.stats.bombKills++; s.burst(m, dir.clone(), credit); m.respawn = Math.max(m.respawn || 0, BOMB.monsterBack); kills.push(m.id);
    }
    const harm = [];
    for (const v of [...s.list]) { // apes: thrown away and up, hardest at the middle; right next to it an arm comes off
      if (v.mk || v.dead || v.escaped || (v.isPlayer && !v.poseOk) || isStump(s, v.pos)) continue;
      const d = Math.max(0, bodyGap(at, v.pos, K.apeLow, K.apeR)); if (d > R || (v !== on && !seen(v.pos))) continue;
      const f = 1 - d / R, k = _c.subVectors(v.pos, at).setY(0); if (k.lengthSq() < 1e-4) k.set(Math.random() - 0.5, 0, Math.random() - 0.5); k.normalize().multiplyScalar(BOMB.knock * (0.3 + 0.7 * f)); k.y = 2 + BOMB.knock * 0.65 * f;
      hits.push([v.id, ...r3(k)]); if (v.isBot && v.knock) v.knock(k.clone());
      if (d < BOMB.sever && v.protect <= 0) harm.push([v, _d.subVectors(v.pos, at).normalize().clone()]);
    }
    s.emit('bomb_blast', { id: b.id, ver: b.ver, p: r3(at), s: on || kills.length ? 1 : 0.8, a: b.by, hits, kills });
    for (const [v, dir] of harm) { const a = v === by ? { id: v.id, kills: 0, score: 0 } : credit; s._harm(a, v, dir, at); }
    b.by = null; s.dirty = true;
  }

  // --- host migration -----------------------------------------------------------
  snapshot() {
    if (!this.active) return [];
    return this.list.map((b) => {
      const r = [b.id, b.ver, b.map, r2(b.spot.x), r2(b.spot.y), r2(b.spot.z), b.st];
      if (b.st === CARRIED) r.push(b.who, b.side === 'right' ? 1 : 0); else if (b.st === FLYING) r.push(...r3(b.p), ...r3(b.v), r2(b.fuse), b.n, b.by); else if (b.st === USED) r.push(Math.ceil(b.wait));
      return r;
    });
  }
  restore(rows) {
    try {
      if (!Array.isArray(rows) || !rows.length) return; const ok = rows.filter((r) => Array.isArray(r) && Number.isInteger(r[0]) && finite3(r.slice(3, 6)) && (r[2] === 0 || r[2] === 1));
      if (!ok.length) return; this._spots(ok.map((r) => ({ id: r[0], map: r[2], at: new Vector3(r[3], r[4], r[5]) }))); const s = this.sim;
      for (const r of ok) {
        const b = this.list.find((x) => x.id === r[0]); b.ver = (+r[1] || 0) + 1; const st = r[6];
        if (st === CARRIED && typeof r[7] === 'string' && (s.ents.has(r[7]) || s.held.has(r[7]))) { b.st = CARRIED; b.who = r[7]; b.side = r[8] ? 'right' : 'left'; }
        else if (st === FLYING && finite3(r.slice(7, 10)) && finite3(r.slice(10, 13))) { b.st = FLYING; b.p.fromArray(r, 7); b.v.fromArray(r, 10); b.fuse = Math.max(0.05, +r[13] || 0.05); b.n = +r[14] || 0; b.by = typeof r[15] === 'string' ? r[15] : null; b.born = s.now - 1; this.n = Math.max(this.n, b.n); }
        else if (st === USED) { b.st = USED; b.wait = Math.max(0.5, +r[7] || BOMB.respawn); }
        else b.st = FREE;
      }
      this.active = this._isOn(); s.dirty = true;
    } catch (e) { this._oops('restore', e); }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The look comes from bombfx.js. It is loaded on its own, so a missing or broken file only costs the looks:
// a plain stand-in ball is drawn instead.
let FXM; const FXMOD = import('./bombfx.js').catch((e) => { console.warn('bombfx', e); return null; }).then((M) => (FXM = M)); // FXM: the module once loaded
export class BombView {
  constructor(game) {
    this.game = game; this.b = new Map(); this.look = null; this.said = new Set(); this.now = 0; this.tipShown = false; this.on = false;
    this.hand = { left: this._hand(), right: this._hand() };
    const make = (M) => { if (!this.look && M && typeof M.createBombFX === 'function') this.look = this._try('create', () => M.createBombFX({ scene: game.scene, audio: game.audio, gore: game.gore, world: game.world })) || null; };
    if (FXM !== undefined) make(FXM); this.ready = FXMOD.then(make);
  }
  _hand() { return { grip: 0.2, closedAt: -9, pend: null, pendAt: 0, vel: [] }; }
  _try(what, f) { try { return f(); } catch (e) { if (!this.said.has(what)) { this.said.add(what); console.warn('bombfx', what, e); } return undefined; } }
  _fx(fn, ...a) { const F = this.look; if (!F || typeof F[fn] !== 'function') return undefined; return this._try(fn, () => F[fn](...a)); }
  _get(id) { let b = this.b.get(id); if (!b) { b = { id, ver: -1, st: FREE, spot: new Vector3(), who: null, side: 'left', fl: null, h: null, pred: 0, spin: Math.random() * 6 }; this.b.set(id, b); } return b; }
  _drop(b) { if (b.h) this._try('dispose', () => b.h.dispose()); b.h = null; this.b.delete(b.id); }
  _start(b, p, v, left, n, by) { b.fl = { p: new Vector3().fromArray(p), v: new Vector3().fromArray(v), left: Math.max(0, +left || 0), n, by, stop: false }; }

  // The host's word on where every bomb is. An older row never undoes something newer.
  apply(rows) {
    if (!Array.isArray(rows)) rows = []; const seen = new Set(); this.on = rows.length > 0;
    for (const r of rows) {
      if (!Array.isArray(r) || !Number.isInteger(r[0]) || !finite3(r.slice(3, 6))) continue; const b = this._get(r[0]), ver = +r[1] || 0; seen.add(b.id);
      b.spot.set(r[3], r[4], r[5]); b.last = r; if (ver < b.ver || (ver === b.ver && this.now < b.pred)) continue; // my own grab or throw, not yet answered
      this._row(b, r);
    }
    for (const b of [...this.b.values()]) if (!seen.has(b.id)) this._drop(b);
  }
  _row(b, r) {
    b.ver = +r[1] || 0; b.pred = 0; b.st = r[6];
    if (b.st === CARRIED) { b.who = r[7]; b.side = r[8] ? 'right' : 'left'; b.fl = null; }
    else if (b.st === FLYING) { if (!b.fl || b.fl.n !== r[14]) this._start(b, r.slice(7, 10), r.slice(10, 13), r[13], r[14], r[15]); }
    else { b.fl = null; b.who = null; }
  }
  // Effects (host's word), in order.
  fx(k, d) {
    const g = this.game, me = g.myId, b = d && Number.isInteger(d.id) ? this.b.get(d.id) : null, p = d && finite3(d.p) ? new Vector3().fromArray(d.p) : null;
    if (b && Number.isFinite(d.ver)) { if (d.ver < b.ver) return; b.ver = d.ver; b.pred = 0; }
    const near = p ? p.distanceTo(g.loco.head) : 99, au = g.audio, has = (n) => !!(au && au.has && au.has(n));
    switch (k) {
      case 'bomb_grab':
        if (b) { b.st = CARRIED; b.who = d.a; b.side = d.side === 'right' ? 'right' : 'left'; b.fl = null; }
        if (p) this._fx('pickup', d.p);
        if (d.a === me) { this._buzz(d.side, 0.6, 60); if (!this.tipShown) { this.tipShown = true; g.hud.flash('', 'THROW IT AT A MONSTER', 2.6); } }
        break;
      case 'bomb_throw':
        if (b && finite3(d.p) && finite3(d.v)) { const f = b.fl; if (!(f && d.a === me && f.n === -1 && f.p0 && f.p0.distanceTo(p) < 0.35)) this._start(b, d.p, d.v, d.t ?? BOMB.fuse, d.n, d.a); else { f.n = d.n; } b.st = FLYING; b.who = null; }
        if (p && has('bomb_throw')) au.play('bomb_throw', { pos: p, gain: 0.8 });
        break;
      case 'bomb_blast':
        if (b) { b.st = USED; b.fl = null; b.who = null; }
        if (p) { this._fx('blast', d.p, Math.max(0.5, Math.min(1, +d.s || 1))); if (!this.look) au.play('burst', { pos: p, gain: 1 }); }
        if (near < 14) this._buzz(null, Math.max(0.2, 1 - near / 14), 160);
        for (const h of Array.isArray(d.hits) ? d.hits : []) if (Array.isArray(h) && h[0] === me && Number.isFinite(h[1] + h[2] + h[3])) { g.loco.velocity.add(_a.set(h[1], h[2], h[3])); this._buzz(null, 1, 260); }
        break;
      case 'bomb_dud': if (b) { b.st = USED; b.fl = null; b.who = null; } if (p && !d.lost) this._fx('dud', d.p); break;
      case 'bomb_back': if (b) { b.st = FREE; b.fl = null; b.who = null; } break;
    }
  }
  _buzz(side, s, ms) { const i = this.game.input; if (!i || !i.pulse) return; if (side !== 'right') i.pulse('left', s, ms); if (side !== 'left') i.pulse('right', s, ms); }

  // Every step: fly what is flying, and watch my own hands.
  update(dt) {
    this.now += dt;
    for (const b of this.b.values()) if (b.pred && this.now >= b.pred) { b.pred = 0; if (b.last && (+b.last[1] || 0) >= b.ver) this._row(b, b.last); } // the host never took it: back to what it last said
    for (const b of this.b.values()) { const f = b.fl; if (!f || f.stop) continue; f.left -= dt; if (fly(f.p, f.v, dt, this.game.collider, null) || f.left <= 0) f.stop = true; } // it waits there for the host's bang
    const g = this.game, me = g.myId, mine = g.view && g.view.mine, L = g.loco, screen = !(g.input && g.input.sources);
    const able = this.on && !!mine && !mine.mk && !(mine.flags & (DEAD | OUT | HID | CAUGHT)) && !g.view.mute && !(g.view.holds && g.view.holds.has(me)) && !(g.inStump && g.inStump(L.head));
    for (const side of SIDES) {
      const H = this.hand[side], fing = (g.input && g.input[side] && g.input[side].fingers) || (g.myPose && g.myPose.fingers[side]), grip = fing ? +fing.grip || 0 : 0, hp = L[side].last;
      const v = _a.copy(L[side].velocity).add(L.velocity); H.vel.push(v.clone()); if (H.vel.length > 5) H.vel.shift(); // the fastest of the last few frames: a throw peaks just before the fingers open
      if (grip > K.close && H.grip <= K.close) H.closedAt = this.now; H.grip = grip;
      const held = this._inHand(me, side);
      if (held) {
        if (grip >= K.open) continue; H.pend = null; let best = H.vel[0] || v; for (const x of H.vel) if (x.lengthSq() > best.lengthSq()) best = x;
        const out = _b.copy(best); if (screen) { _c.set(0, 0, -1).applyQuaternion(L.headRotation); _c.y = Math.max(_c.y, -0.25); _c.normalize(); out.copy(_c).multiplyScalar(K.screenSpeed).add(L.velocity); out.y += 2; } // a mouse has no arm to swing: it goes where you look
        const p = palm(_c, hp, L[side].rotation, side), d = { id: held.id, side, p: r3(p), v: r3(out) };
        if (out.length() >= K.drop) { held.fl = { p: p.clone(), p0: p.clone(), v: out.clone().clampLength(0, BOMB.maxSpeed), left: BOMB.fuse, n: -1, by: me, stop: false }; held.st = FLYING; held.who = null; held.pred = this.now + 0.6; } // fly it now, the host's word follows
        else { held.st = FREE; held.who = null; held.fl = null; held.pred = this.now + 0.6; } // only let go of: it goes back to its spot
        this._send('bthrow', d); continue;
      }
      if (H.pend !== null && this.now - H.pendAt > 0.8) H.pend = null; // the host said no
      if (!able || grip <= K.close || H.pend !== null || (!screen && this.now - H.closedAt > K.window)) continue;
      let best = null, bd = BOMB.reach * (screen ? K.screenReach : 1);
      for (const b of this.b.values()) { if (b.st !== FREE) continue; const dd = hp.distanceTo(b.spot); if (dd < bd) { bd = dd; best = b; } }
      if (!best) continue;
      H.pend = best.id; H.pendAt = this.now; best.st = CARRIED; best.who = me; best.side = side; best.pred = this.now + 0.6; // in my hand straight away
      this._send('bgrab', { id: best.id, side });
    }
  }
  _inHand(me, side) { for (const b of this.b.values()) if (b.st === CARRIED && b.who === me && b.side === side) return b; return null; }
  _send(type, d) { const g = this.game; if (g.sim && g.sim.bombs) g.sim.bombs.event(g.myId, type, d); else if (g.net && g.net.state === 'online') g.net.sendEvent(type, d); }

  // Once per drawn frame.
  present(dt) {
    const g = this.game;
    for (const b of this.b.values()) {
      let show = false, lit = 0, q = null; const at = _a;
      if (b.st === FREE) { show = true; at.copy(b.spot); }
      else if (b.st === CARRIED) { const av = g.view && g.view.avatars.get(b.who); if (av && av.ok && av.shown) { const P = av.pose[b.side]; palm(at, P.pos, P.quat, b.side); q = P.quat; show = true; } }
      else if (b.st === FLYING && b.fl) { show = true; at.copy(b.fl.p); lit = Math.max(0.02, Math.min(1, 1 - b.fl.left / BOMB.fuse)); if (!b.fl.stop) b.spin += dt * 9; q = this.look ? null : _q.setFromAxisAngle(_b.set(0.6, 0, 0.8), b.spin); } // bombfx tumbles it itself
      if (b.h && b.h.stand && this.look) { this._try('dispose', () => b.h.dispose()); b.h = null; } // bombfx arrived: swap the stand-in
      if (!b.h) b.h = this._handle(b.id); const h = b.h; if (!h) continue;
      this._try('handle', () => { h.setVisible(show); if (show) { h.setPos(at, q); h.setLit(lit); } });
    }
    this._fx('update', dt);
  }
  _handle(id) {
    const F = this.look; if (F && typeof F.add === 'function') { const h = this._try('add', () => F.add(id)); if (h && typeof h.setPos === 'function' && typeof h.setLit === 'function' && typeof h.setVisible === 'function') return h; }
    return this._standIn(); // stand-in until (or instead of) bombfx
  }
  _standIn() { // a black ball with a fuse that glows and burns down while lit (no flicker)
    const scene = this.game.scene; if (!scene) return null; const S = (this.stand ||= { ball: new SphereGeometry(K.size, 12, 8), fuse: new CylinderGeometry(0.012, 0.012, 0.07, 5), mat: new MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.5, metalness: 0.2 }), spark: new MeshBasicMaterial({ color: 0xffb347 }) });
    const grp = new Group(), ball = new Mesh(S.ball, S.mat), fuse = new Mesh(S.fuse, S.mat); fuse.position.y = K.size + 0.03; grp.add(ball, fuse); grp.visible = false; scene.add(grp);
    return { stand: true, get pos() { return grp.position; }, get vis() { return grp.visible; }, setPos(p, q) { grp.position.copy(p); if (q) grp.quaternion.copy(q); else grp.quaternion.identity(); }, setLit(f) { fuse.scale.y = f > 0 ? Math.max(0.15, 1 - f) : 1; fuse.material = f > 0 ? S.spark : S.mat; }, setVisible(on) { grp.visible = !!on; }, dispose() { scene.remove(grp); } };
  }
}
