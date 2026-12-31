// AI apes and the monsters that hunt them share one brain: route finding over the climb graph, ballistic leaps between
// real hand holds, and tumbling when they are knocked loose. Nothing here teleports or passes walls.
import { Vector3, Quaternion, Euler } from 'three';
import { Hit } from './locomotion.js';
import { gripQuat } from './ape.js';

// Flip to false to take bots out of the game for good. Private rooms never have any.
export const BOTS_ENABLED = true;
export const FILL_TO = 6; // public rooms and solo play are topped up to this many apes

const G = 9.81, UP = new Vector3(0, 1, 0);
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _e = new Vector3(), _hit = new Hit();
const _q = new Quaternion(), _eu = new Euler(0, 0, 0, 'YXZ');
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (x) => x * x * (3 - 2 * x);

export class NavGraph {
  constructor(world, collider) {
    this.collider = collider; const { nodes, links } = world.nav;
    this.nodes = nodes; const n = nodes.length; this.n = n;
    this.adj = Array.from({ length: n }, () => []);
    this.perch = nodes.map((node) => { // where a head sits when hanging on at this node
      const from = _a.copy(node.p).addScaledVector(node.n, 0.06);
      let d = node.n.y > 0.7 ? 0.56 : 0.48;
      if (collider.sphereCast(from, 0.05, node.n, d + 0.12, _hit)) d = Math.max(0.2, _hit.distance - 0.1);
      return new Vector3().copy(node.p).addScaledVector(node.n, d);
    });
    for (const [i, j] of links) if (i !== j && nodes[i] && nodes[j]) { this.adj[i].push(j); this.adj[j].push(i); }
    this.legs = new Map();
    this.g = new Float32Array(n); this.f = new Float32Array(n); this.from = new Int32Array(n); this.mark = new Int32Array(n); this.stamp = 0;
    this.heap = [];
    this._groups();
    this._near = []; this.off = new Uint8Array(n); // nodes no computer player may use: the Stump and its tunnels (filled in by modes.js)
  }
  // A leap from perch i to perch j: how long it takes and whether the air between is clear.
  leg(i, j) {
    const key = i * this.n + j; let leg = this.legs.get(key);
    if (leg) return leg;
    leg = { ok: false, time: 0 }; const A = this.perch[i], B = this.perch[j], dist = A.distanceTo(B);
    for (const speed of [4.6, 3.4, 6, 2.5]) {
      const T = Math.max(0.24, dist / speed), vy = (B.y - A.y) / T + 0.5 * G * T;
      if (Math.hypot((B.x - A.x) / T, vy, (B.z - A.z) / T) > 7.6) continue;
      if (this.arcClear(A, B, T, 0.13)) { leg.ok = true; leg.time = T; break; }
    }
    this.legs.set(key, leg); return leg;
  }
  arcClear(A, B, T, r) {
    const N = 6, vx = (B.x - A.x) / T, vy = (B.y - A.y) / T + 0.5 * G * T, vz = (B.z - A.z) / T;
    _b.copy(A);
    for (let k = 1; k <= N; k++) {
      const t = T * k / N; _c.set(A.x + vx * t, A.y + vy * t - 0.5 * G * t * t, A.z + vz * t); _d.subVectors(_c, _b);
      if (this.collider.sphereCast(_b, r, _d, _d.length(), _hit)) return false;
      _b.copy(_c);
    }
    return true;
  }
  clear(a, b, r = 0) { _d.subVectors(b, a); const l = _d.length(); return r ? !this.collider.sphereCast(a, r, _d, l, _hit) : !this.collider.rayCast(a, _d, l, _hit); }
  nearest(pos, maxDist = 4, needClear = true, filter) {
    const near = this._near; near.length = 0; const m2 = maxDist * maxDist;
    for (let i = 0; i < this.n; i++) {
      if (!this.adj[i].length || (filter && !filter(i))) continue;
      const d = this.perch[i].distanceToSquared(pos); if (d < m2) near.push([d, i]);
    }
    near.sort((x, y) => x[0] - y[0]);
    for (let k = 0; k < Math.min(near.length, 10); k++) if (!needClear || this.clear(pos, this.perch[near[k][1]], 0.1)) return near[k][1];
    return -1;
  }
  // Which nodes can reach each other. Goals are only ever picked inside the group a bot is standing in.
  _groups() {
    const { n, adj, nodes } = this, comp = this.comp = new Int32Array(n).fill(-1), stack = []; this.groups = [];
    for (let i = 0; i < n; i++) {
      if (comp[i] >= 0) continue; const id = this.groups.length, g = { all: [], area: {} }; this.groups.push(g); comp[i] = id; stack.push(i);
      while (stack.length) { const c = stack.pop(); g.all.push(c); (g.area[nodes[c].area] ||= []).push(c); for (const m of adj[c]) if (comp[m] < 0 && this.leg(c, m).ok && this.leg(m, c).ok) { comp[m] = id; stack.push(m); } }
    }
    this.main = this.groups.reduce((a, b) => (b.all.length > a.all.length ? b : a)); this.home = {};
    for (const area of ['lobby', 'forest', 'ward']) { let best = null; for (const g of this.groups) if ((g.area[area] || []).length > (best ? best.length : 3)) best = g.area[area]; this.home[area] = best || this.main.all; }
  }
  // Any node of an area; `from` keeps it to places that node can actually get to.
  random(area, from = -1) {
    let l = this.home[area] || this.main.all;
    if (from >= 0) { const g = this.groups[this.comp[from]], mine = g.area[area]; l = mine && mine.length > 3 ? mine : g.all; }
    return l[(Math.random() * l.length) | 0];
  }
  // A*. danger(i) adds cost to nodes near things worth avoiding. Writes the route into `out`, next node first.
  path(start, goal, out, danger, limit = 5000, ban = null) {
    out.length = 0; if (start < 0 || goal < 0) return false; if (start === goal) return true;
    const { g, f, from, mark, heap, perch } = this, S = ++this.stamp, target = perch[goal];
    heap.length = 0; g[start] = 0; f[start] = perch[start].distanceTo(target); from[start] = -1; mark[start] = S; heap.push(start);
    let best = start, bestH = f[start], pops = 0;
    while (heap.length && pops++ < limit) {
      const cur = this._pop();
      if (cur === goal) { best = goal; break; }
      const near = this.adj[cur];
      for (let k = 0; k < near.length; k++) {
        const nx = near[k]; if (ban && ban(nx)) continue; const leg = this.leg(cur, nx); if (!leg.ok) continue;
        const cost = g[cur] + leg.time * 4.5 + 0.35 + (danger ? danger(nx) : 0);
        if (mark[nx] === S && cost >= g[nx]) continue;
        mark[nx] = S; g[nx] = cost; const h = perch[nx].distanceTo(target); f[nx] = cost + h; from[nx] = cur; this._push(nx);
        if (h < bestH) { bestH = h; best = nx; }
      }
    }
    for (let c = best; c !== start && c >= 0; c = from[c]) out.push(c);
    out.reverse(); return best === goal;
  }
  _push(i) { const h = this.heap, f = this.f; let k = h.length; h.push(i); while (k) { const p = (k - 1) >> 1; if (f[h[p]] <= f[i]) break; h[k] = h[p]; k = p; } h[k] = i; }
  _pop() { const h = this.heap, f = this.f, top = h[0], last = h.pop(); if (h.length) { let k = 0; for (;;) { let c = k * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && f[h[c + 1]] < f[h[c]]) c++; if (f[h[c]] >= f[last]) break; h[k] = h[c]; k = c; } h[k] = last; } return top; }
}

const makeHand = (side) => ({ side, s: side === 'left' ? -1 : 1, pos: new Vector3(), vel: new Vector3(), prev: new Vector3(), quat: new Quaternion(),
  from: new Vector3(), plant: new Vector3(), normal: new Vector3(0, 1, 0), planted: false, strike: 0, strikeLen: 0, strikeAt: new Vector3(), cool: 0 });

// Shared fields for anything that can be hit: the player uses the same shape (see modes.js).
export function makeFighter(name, color) {
  return { name, color, pos: new Vector3(), vel: new Vector3(), quat: new Quaternion(), infected: false, claw: { left: false, right: false },
    dead: false, escaped: false, mk: null, npc: false, hurt: 0, respawn: 0, protect: 0, score: 0, kills: 0, role: '', hitCool: new Map(), ape: null };
}

export class Bot {
  constructor(graph, name, color, trait = {}) {
    Object.assign(this, makeFighter(name, color));
    this.isBot = true; this.graph = graph;
    // Traits: skill 0..1 (aim, prediction, fumbles), nerve (how close before it runs), climber (likes height).
    this.skill = trait.skill ?? rand(0.55, 0.95); this.nerve = trait.nerve ?? Math.random(); this.climber = trait.climber ?? Math.random();
    this.react = 0.35 - 0.17 * this.skill; this.mem = new Map(); this.now = 0; this.hands = { left: makeHand('left'), right: makeHand('right') };
    this.state = 'perch'; this.t = 0; this.wait = 0; this.node = -1; this.next = -1; this.route = []; this.replan = 0;
    this.goal = { type: 'wander', key: null, point: new Vector3(), vel: new Vector3(), dist: 99, node: -1, avoid: null, area: 'lobby' };
    this.speed = rand(0.92, 1.12); this.boost = 1;
    this.a = new Vector3(); this.v0 = new Vector3(); this.b = new Vector3(); this.v1 = new Vector3(); this.T = 0; this.legT = 0;
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.look = null; this.lead = Math.random() < 0.5 ? -1 : 1; this.lost = 0; this.pounceCool = rand(0, 2);
    this.pose = { head: { pos: this.pos, quat: this.quat }, left: this.hands.left, right: this.hands.right, fingers: { left: { index: 0.2, grip: 0.2, thumb: 0.2 }, right: { index: 0.2, grip: 0.2, thumb: 0.2 } } };
    this.ban = (i) => this.graph.off[i] === 1 || (this.homeArea !== null && this.graph.nodes[i].area !== this.homeArea); this.homeArea = null;
    this.fence = null; this.sight = 34; this.hearing = 9; this.keenness = -0.2; this.windUp = 0.2; this.swing = 0.75; this.rest = [0.6, 1.1]; this.linger = 0.16; this.brace = 0; this.blind = null;
    this.seed = Math.random() * 100; this.stats = { legs: 0, tumbles: 0, rescues: 0, blocked: 0 };
  }
  place(node) { this.node = node; this.next = -1; this.pos.copy(this.graph.perch[node]); this.vel.set(0, 0, 0); this.route.length = 0; this.state = 'perch'; this.wait = rand(0.2, 0.9); this.yaw = rand(-3, 3); this.lost = 0; this._plan(node); this._plant(node, true); }
  setGoal(type, key = null, node = -1) { const g = this.goal; if (g.type === type && g.key === key && g.node === node) return; g.type = type; g.key = key; g.node = node; this.replan = 0; this.route.length = 0; }

  // Eyes and ears. A bot knows only what it saw or heard, `react` seconds ago (180 to 350 ms), and guesses from there.
  sense(others) {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const e of others) {
      if (e === this) continue;
      let m = this.mem.get(e.id);
      if (e.dead || e.escaped || (this.blind && this.blind(e))) { if (m) this.mem.delete(e.id); continue; }
      const d = this.pos.distanceTo(e.pos); if (d > this.sight) continue;
      const facing = ((e.pos.x - this.pos.x) * fx + (e.pos.z - this.pos.z) * fz) / (d || 1);
      const seen = (facing > this.keenness || d < 3) && this.graph.clear(this.pos, e.pos), loud = e.vel.length() > 2.5;
      if (!seen && d > (loud ? this.hearing : 3)) continue;
      if (!m) { m = { e, q: [], pos: new Vector3(), vel: new Vector3(), t: -99, visible: false, dist: 99 }; this.mem.set(e.id, m); }
      const smp = m.q.length > 6 ? m.q.shift() : { p: new Vector3(), v: new Vector3(), t: 0, seen: false };
      smp.p.copy(e.pos); smp.v.copy(e.vel); smp.t = this.now; smp.seen = seen; m.q.push(smp);
      if (!seen) { const err = 0.4 + d * 0.12; smp.p.x += rand(-err, err); smp.p.z += rand(-err, err); smp.v.multiplyScalar(0.3); }
    }
    for (const [id, m] of this.mem) {
      let s = null; for (const q of m.q) if (q.t <= this.now - this.react) s = q;
      if (s) { const ahead = Math.min(0.7, this.now - s.t) * this.skill; m.pos.copy(s.p).addScaledVector(s.v, ahead); m.vel.copy(s.v); m.t = s.t; m.visible = s.seen && this.now - s.t < 0.6; m.dist = m.pos.distanceTo(this.pos); }
      if (this.now - m.q[m.q.length - 1].t > 7) this.mem.delete(id);
    }
  }
  knows(id) { const m = this.mem.get(id); return m && m.t > 0 ? m : null; }

  // Choose where each hand will land for a node, on the actual surface.
  _plan(node) {
    const n = this.graph.nodes[node].n, p = this.graph.nodes[node].p, perch = this.graph.perch[node], reach = perch.distanceTo(p);
    const fwd = _a.copy(this.next >= 0 ? perch : p).sub(this.pos); fwd.addScaledVector(n, -fwd.dot(n));
    if (fwd.lengthSq() < 0.01) fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).addScaledVector(n, -n.dot(fwd));
    if (fwd.lengthSq() < 1e-4) fwd.copy(UP); fwd.normalize();
    const side = _b.crossVectors(fwd, n).normalize();
    for (const h of [this.hands.left, this.hands.right]) {
      // On a wall, right is right as seen facing the wall; crossVectors(fwd,n) gives that for floors, walls and ceilings alike.
      _c.copy(side).multiplyScalar(h.s * rand(0.24, 0.32)).addScaledVector(fwd, h.s === this.lead ? 0.26 : -0.04).addScaledVector(n, -reach);
      const l = _c.length();
      if (this.graph.collider.sphereCast(perch, 0.045, _c, l + 0.35, _hit)) { h.plant.copy(_hit.point).addScaledVector(_hit.normal, 0.05); h.normal.copy(_hit.normal); }
      else { h.plant.copy(p).addScaledVector(n, 0.05).addScaledVector(side, h.s * 0.08); h.normal.copy(n); }
    }
    this.lead = -this.lead;
  }
  _plant(node, quiet) {
    for (const h of [this.hands.left, this.hands.right]) {
      if (quiet) { h.pos.copy(h.plant); h.prev.copy(h.pos); h.vel.set(0, 0, 0); }
      h.planted = true;
    }
  }

  _choose() { // next node to leap to, or -1 to stay
    const g = this.goal, gr = this.graph;
    if (g.type === 'hold' || this.brace > 0) return -1;
    if (g.type !== 'wander' && Math.random() < (1 - this.skill) * 0.07) { this.route.length = 0; return -1; } // fluffed it
    if (g.type === 'flee' && g.dist < 3.6 && this.jukeCool <= 0) { const j = this._juke(); if (j >= 0) return j; }
    if (this.replan <= 0 || !this.route.length) {
      let goal = -1, danger = null;
      if (g.type === 'chase') { // aim for where they will be, not where they are
        const lead = Math.min(1.3, g.dist / 6) * this.skill * (this.flank ? 1.7 : 1);
        _e.copy(g.point).addScaledVector(g.vel, lead); if (Math.abs(g.vel.y) > 1) _e.y = g.point.y;
        const mine = gr.comp[this.node], same = (i) => gr.comp[i] === mine && !this.ban(i);
        goal = gr.nearest(_e, 5, false, same); if (goal < 0) goal = gr.nearest(g.point, 14, false, same); if (goal < 0) goal = gr.random(g.area, this.node);
      } else if (g.type === 'goto') { goal = g.node; if (goal === this.node) return -1; }
      else if (g.type === 'flee') goal = this._refuge();
      else goal = gr.random(g.area, this.node);
      const threat = g.type === 'flee' ? g.point : g.avoid;
      if (threat) danger = (i) => { const d = gr.perch[i].distanceTo(threat); return d < 7 ? (7 - d) * 3 : 0; };
      gr.path(this.node, goal, this.route, danger, 1500, this.ban);
      this.replan = g.type === 'chase' ? rand(0.35, 0.7) : g.type === 'flee' ? rand(0.9, 1.6) : 6;
      if (!this.route.length) { // boxed in or already there: shuffle to any neighbour
        if (g.type === 'chase' && goal === this.node && (this.stuck = (this.stuck || 0) + 1) < 5) return -1; this.stuck = 0;
        const near = gr.adj[this.node]; for (let k = 0; k < 4; k++) { const c = near[(Math.random() * near.length) | 0]; if (c !== undefined && !this.ban(c) && gr.leg(this.node, c).ok) return c; }
        return -1;
      }
    }
    const c = this.route.shift(); return c !== undefined && gr.leg(this.node, c).ok ? c : -1;
  }
  _refuge() { // far from the threat, out of its sight, preferably up something, not a dead end
    const g = this.goal, gr = this.graph; let goal = -1, best = -1e9;
    for (let k = 0; k < 16; k++) {
      const c = gr.random(g.area, this.node), p = gr.perch[c], own = p.distanceTo(this.pos), foe = p.distanceTo(g.point); if (own > 30) continue;
      let s = Math.min(16, foe) * 1.3 - own * 0.45 + Math.max(-2, Math.min(5, p.y - g.point.y)) * (0.4 + this.climber) - (gr.adj[c].length < 3 ? 4 : 0) + rand(0, 3) * (1.2 - this.skill);
      if (foe < own) s -= 4; // would have to run past it
      if (s > best - 5 && this.skill > 0.45 && !gr.clear(g.point, p)) s += 5;
      if (s > best) { best = s; goal = c; }
    }
    return goal;
  }
  _juke() { // cut hard sideways, or straight up, when something is about to land on us
    const g = this.goal, gr = this.graph, near = gr.adj[this.node]; let pick = -1, best = -1e9;
    _a.subVectors(this.pos, g.point); const l = _a.length() || 1; _a.multiplyScalar(1 / l);
    for (const c of near) {
      if (this.ban(c) || !gr.leg(this.node, c).ok) continue; _b.subVectors(gr.perch[c], this.pos); const m = _b.length() || 1, away = _b.dot(_a) / m;
      const s = (away < -0.2 ? -3 : 0) + (1 - Math.abs(away - 0.3)) * 2 + _b.y / m * this.climber * 1.5 + Math.min(m, 3) * 0.3 + rand(0, 1.4); if (s > best) { best = s; pick = c; }
    }
    this.jukeCool = rand(0.7, 1.6); this.route.length = 0; this.replan = 0; return pick;
  }

  _launch(next) { // push off: hands stay planted while the body swings from arriving to leaving
    const leg = this.graph.leg(this.node, next); this.next = next;
    this.legT = Math.max(0.2, leg.time / Math.min(this.legCap || 1.4, this.speed * this.boost)); // legCap/jumpCap/pushK: hunting monsters only (bots leave them unset)
    const B = this.graph.perch[next]; let T = this.legT;
    if (T !== leg.time && !this.graph.arcClear(this.pos, B, T, 0.13)) T = this.legT = leg.time;
    this.v1.set((B.x - this.pos.x) / T, (B.y - this.pos.y) / T + 0.5 * G * T, (B.z - this.pos.z) / T);
    // Same take-off limits as a player: 6.5 m/s, or 8.5 when infected or IT (legs were planned at up to 7.6).
    const cap = this.jumpCap || (this.boost > 1 ? 8.5 : 6.5); if (this.v1.length() > cap && T < leg.time) { T = this.legT = leg.time; this.v1.set((B.x - this.pos.x) / T, (B.y - this.pos.y) / T + 0.5 * G * T, (B.z - this.pos.z) / T); }
    this.a.copy(this.pos); this.v0.copy(this.vel);
    const n = this.graph.nodes[this.node].n, still = this.vel.lengthSq() < 0.3;
    this.T = (still ? rand(0.2, 0.3) : rand(0.12, 0.17)) * (this.pushK || 1);
    // Drift with the motion a little rather than stopping dead over the hands.
    this.b.copy(this.pos).addScaledVector(_a.copy(this.v0).add(this.v1).setY(0), this.T * 0.22);
    if (still) this.v0.copy(n).multiplyScalar(-1.2); // crouch first
    if (!this.graph.clear(this.pos, this.b, 0.15)) this.b.copy(this.pos);
    this.state = 'push'; this.t = 0; this.stats.legs++;
  }
  knock(v) {
    this.vel.addScaledVector(v, 1); if (this.vel.length() > 9) this.vel.setLength(9);
    this.state = 'air'; this.t = 0; this.lost = 0; this.route.length = 0; this.hands.left.planted = this.hands.right.planted = false;
  }
  pounce(targetPos, targetVel) {
    const d = this.pos.distanceTo(targetPos), T = Math.max(0.22, d / 6.2), miss = (1 - this.skill) * 0.9;
    _a.copy(targetPos).addScaledVector(targetVel, T * this.skill); _a.y += 0.05; _a.x += rand(-miss, miss); _a.z += rand(-miss, miss);
    this.vel.set((_a.x - this.pos.x) / T, (_a.y - this.pos.y) / T + 0.5 * G * T, (_a.z - this.pos.z) / T);
    if (this.vel.length() > 8) this.vel.setLength(8);
    for (const h of [this.hands.left, this.hands.right]) { h.planted = false; h.from.copy(h.pos).sub(this.pos); }
    this.state = 'air'; this.t = 0; this.lost = 0; this.route.length = 0; this.pounceCool = rand(1, 2.2);
  }
  strikeAt(point, speed, wind = this.windUp) { // whichever arm is freer swings at a point
    const h = this.hands.left.cool <= 0 && (this.hands.right.cool > 0 || Math.random() < 0.5) ? this.hands.left : this.hands.right;
    if (h.cool > 0 || h.strike > 0) return false;
    h.strikeLen = h.strike = wind + this.swing / speed; h.high = this.npc; h.strikeSpeed = speed; h.strikeAt.copy(point); h.cool = h.strikeLen + rand(this.rest[0], this.rest[1]) - 0.3; h.planted = false; h.from.copy(h.pos).sub(this.pos); return true;
  }

  update(dt) {
    if (this.dead || this.escaped) return;
    this.t += dt; this.now += dt; this.replan -= dt; this.brace -= dt; this.pounceCool -= dt; this.jukeCool = (this.jukeCool || 0) - dt; const old = this._old || (this._old = new Vector3()); old.copy(this.pos);
    const gr = this.graph; let guard = true;
    if (this.state === 'perch') {
      this.wait -= dt; this.vel.multiplyScalar(Math.exp(-dt * 14)); const P = gr.perch[this.node], n = gr.nodes[this.node].n;
      _a.copy(P).addScaledVector(n, Math.sin(this.t * 2.4 + this.seed) * 0.02); if (this.shy) _a.add(this.shy); _a.sub(this.pos).multiplyScalar(Math.min(1, dt * 9)); this.pos.add(_a);
      if (this.wait <= 0) { const nx = this._choose(); if (nx >= 0) this._launch(nx); else this.wait = rand(0.12, 0.3); }
    } else if (this.state === 'push') {
      const u = Math.min(1, this.t / this.T), u2 = u * u, u3 = u2 * u, T = this.T;
      const h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = -2 * u3 + 3 * u2, h3 = u3 - u2;
      this.pos.set(0, 0, 0).addScaledVector(this.a, h0).addScaledVector(this.v0, h1 * T).addScaledVector(this.b, h2).addScaledVector(this.v1, h3 * T);
      if (u >= 1) { // let go
        const B = gr.perch[this.next], L = this.legT; this.a.copy(this.pos);
        this.v1.set((B.x - this.a.x) / L, (B.y - this.a.y) / L + 0.5 * G * L, (B.z - this.a.z) / L);
        this.state = 'flight'; this.t = 0; this._plan(this.next);
        for (const h of [this.hands.left, this.hands.right]) { h.planted = false; h.from.copy(h.pos).sub(this.pos); }
      }
    } else if (this.state === 'flight') {
      const t = Math.min(this.t, this.legT);
      this.pos.copy(this.a).addScaledVector(this.v1, t); this.pos.y -= 0.5 * G * t * t;
      if (this.t >= this.legT) {
        this.vel.copy(this.v1); this.vel.y -= G * this.legT; guard = false; this.node = this.next; this.next = -1; this._plant(this.node); this.lost = 0;
        const g = this.goal, idle = g.type === 'wander' && Math.random() < this.linger, nx = idle ? -1 : this._choose();
        if (nx >= 0) this._launch(nx); else { this.state = 'perch'; this.t = 0; this.wait = idle ? rand(0.6, 2.4) : 0.1; }
      }
    } else if (this.state === 'grab') { // swing in to a hold after a tumble
      const u = Math.min(1, this.t / this.T), u2 = u * u, u3 = u2 * u; const B = gr.perch[this.next];
      this.pos.set(0, 0, 0).addScaledVector(this.a, 2 * u3 - 3 * u2 + 1).addScaledVector(this.v0, (u3 - 2 * u2 + u) * this.T).addScaledVector(B, -2 * u3 + 3 * u2);
      if (u >= 1) { this.node = this.next; this.next = -1; this._plant(this.node); this.state = 'perch'; this.t = 0; this.wait = rand(0, 0.15); this.lost = 0; }
    } else this._air(dt);

    if (guard && this.state !== 'air') { // last line of defence: never cross a surface
      _a.subVectors(this.pos, old); const l = _a.length();
      if (l > 1e-5 && gr.collider.sphereCast(old, 0.09, _a, l, _hit)) {
        this.pos.copy(old); this.vel.copy(_a).multiplyScalar(0.3 / dt); const into = this.vel.dot(_hit.normal); if (into < 0) this.vel.addScaledVector(_hit.normal, -into * 1.2);
        this.stats.blocked++; this.state = 'air'; this.t = 0; for (const h of [this.hands.left, this.hands.right]) h.planted = false;
      }
    }
    if (this.fence && this.fence(this.pos)) { // the Stump is off limits, tumbling included
      if (this.fence(old)) this.needsRescue = true;
      else { this.vel.copy(old).sub(this.pos).multiplyScalar(0.35 / dt); if (this.vel.length() > 3) this.vel.setLength(3); this.pos.copy(old); this.state = 'air'; this.t = 0; this.route.length = 0; for (const h of [this.hands.left, this.hands.right]) h.planted = false; }
    }
    if (this.state !== 'air' && this.state !== 'perch' && guard) this.vel.subVectors(this.pos, old).multiplyScalar(1 / dt);
    this._hands(dt); this._face(dt);
  }

  _air(dt) {
    const gr = this.graph, c = gr.collider; this.vel.y -= G * dt; this.lost += dt;
    const n = Math.max(1, Math.ceil(this.vel.length() * dt / 0.07)), h = dt / n; let touched = false;
    for (let i = 0; i < n; i++) {
      this.pos.addScaledVector(this.vel, h);
      for (let k = 0; k < 4; k++) {
        _b.copy(this.pos); _b.y -= 0.32; const d = c.penetration(_b, this.pos, 0.16, _c); if (d <= 0) break;
        this.pos.addScaledVector(_c, d); const into = this.vel.dot(_c); if (into < 0) this.vel.addScaledVector(_c, -into * 1.15); touched = true;
      }
    }
    if (touched) { const f = Math.exp(-dt * 3.5); this.vel.x *= f; this.vel.z *= f; }
    if (this.t > (touched ? 0.18 : 0.4) && (this.scan = (this.scan || 0) - dt) <= 0) {
      this.scan = 0.12; const node = gr.nearest(this.pos, touched ? 3.2 : 1.7, true, (i) => !this.ban(i));
      if (node >= 0) {
        this.next = node; this.a.copy(this.pos); this.v0.copy(this.vel); if (this.v0.length() > 3) this.v0.setLength(3);
        this.T = Math.max(0.28, this.pos.distanceTo(gr.perch[node]) / 3.6); this._plan(node); this.state = 'grab'; this.t = 0; this.stats.tumbles++;
        for (const hd of [this.hands.left, this.hands.right]) { hd.planted = false; hd.from.copy(hd.pos).sub(this.pos); }
      }
    }
    if (this.lost > 6) this.needsRescue = true; // modes.js respawns it as if it had died, never a silent hop
  }

  _hands(dt) {
    const fwd = _a.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), right = _b.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const dur = this.state === 'flight' ? this.legT : this.state === 'grab' ? this.T : 0.45, landing = this.state === 'flight' || this.state === 'grab';
    for (const h of [this.hands.left, this.hands.right]) {
      h.prev.copy(h.pos); h.cool -= dt;
      if (h.strike > 0) {
        h.strike -= dt; const swing = this.swing / h.strikeSpeed, tl = h.strike;
        _c.copy(this.pos).addScaledVector(right, h.s * 0.42).addScaledVector(fwd, -0.12); _c.y += 0.12; // wind-up point
        if (h.high) { _c.addScaledVector(right, h.s * -0.1); _c.y += 0.38; } // monsters rear a fist up where you can see it coming
        if (tl > swing) h.pos.lerp(_c, Math.min(1, dt * (h.high ? 9 : 16)));
        else { _d.copy(h.strikeAt).sub(h.pos); const l = _d.length(), st = h.strikeSpeed * dt; if (l > st) h.pos.addScaledVector(_d, st / l); else h.pos.addScaledVector(_d, 1); }
        if (h.strike <= 0) h.from.copy(h.pos).sub(this.pos);
      } else if (h.planted && h.plant.distanceToSquared(this.pos) < 1.3) h.pos.copy(h.plant);
      else {
        if (h.planted) { h.planted = false; h.from.copy(h.pos).sub(this.pos); } // out of reach: peel off, never stretch
        // From where it let go, trailing low past the hip, then out to the next hold.
        const u = Math.min(1, this.t / dur), k = smooth(u), w = 1 - k;
        _c.copy(this.pos).addScaledVector(right, h.s * 0.36).addScaledVector(fwd, landing ? -0.05 : 0.2); _c.y -= landing ? 0.38 : 0.12 - 0.12 * Math.sin(this.t * 11 + h.s);
        if (landing) _d.copy(h.plant).addScaledVector(h.normal, 0.16 * w); else _d.copy(this.pos).addScaledVector(right, h.s * 0.34).addScaledVector(fwd, 0.42);
        h.pos.copy(this.pos).add(h.from).multiplyScalar(w * w).addScaledVector(_c, 2 * w * k).addScaledVector(_d, k * k);
      }
      _c.subVectors(h.pos, this.pos); const l = _c.length(); if (l > 1.15) h.pos.copy(this.pos).addScaledVector(_c, 1.15 / l);
      h.vel.subVectors(h.pos, h.prev).multiplyScalar(1 / dt); if (h.vel.lengthSq() > 144) h.vel.setLength(12);
      this._handQuat(h, fwd, dt);
    }
  }
  // Palm on the surface, fingers the way it is going.
  _handQuat(h, fwd, dt) {
    const back = _c.copy(h.planted || this.state === 'flight' ? h.normal : UP), f = _d.copy(fwd);
    f.addScaledVector(back, -f.dot(back)); if (f.lengthSq() < 0.05) f.copy(UP).addScaledVector(back, -back.y); if (f.lengthSq() < 1e-4) f.set(1, 0, 0); f.normalize();
    gripQuat(_q, h.side, f, back.multiplyScalar(-1)); h.quat.slerp(_q, Math.min(1, dt * 14));
  }
  _face(dt) {
    let want = this.yaw, pitch = 0; const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.look) { _a.subVectors(this.look, this.pos); want = Math.atan2(-_a.x, -_a.z); pitch = Math.atan2(_a.y, Math.hypot(_a.x, _a.z)); }
    else if (sp > 0.6) { want = Math.atan2(-this.vel.x, -this.vel.z); pitch = Math.max(-0.5, Math.min(0.6, this.vel.y * 0.09)); }
    else if (this.node >= 0 && Math.abs(this.graph.nodes[this.node].n.y) < 0.6) { const n = this.graph.nodes[this.node].n; want = Math.atan2(n.x, n.z); }
    else { want = this.yaw + Math.sin(this.t * 0.9 + this.seed) * 0.6 * dt; pitch = Math.sin(this.t * 0.7 + this.seed) * 0.15; }
    let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); const step = d * Math.min(1, dt * 8);
    this.yaw += step; this.pitch += (pitch - this.pitch) * Math.min(1, dt * 7); this.roll += (Math.max(-0.35, Math.min(0.35, step / dt * 0.05)) - this.roll) * Math.min(1, dt * 6);
    this.quat.setFromEuler(_eu.set(this.pitch, this.yaw, this.roll));
  }
}

// A monster nobody is playing. Same body, hands and senses as a bot; what differs is appetite and patience.
const TEMPER = { // sight and hearing in metres, seconds of wind-up, how likely it is to creep before it charges
  choirmaw: { skill: 0.72, nerve: 0.7, climber: 0.8, sight: 21, hearing: 13, stalker: 0.75, windUp: 0.55, chase: 1.28 },
  knucklewright: { skill: 0.6, nerve: 0.95, climber: 0.3, sight: 17, hearing: 9, stalker: 0.15, windUp: 0.72, chase: 1.2 },
  tallow: { skill: 0.66, nerve: 0.45, climber: 0.55, sight: 15, hearing: 11, stalker: 0.5, windUp: 0.62, chase: 1.14 },
};
// CASUAL map monsters hunt like Gilla's: a glance and a scream, then straight at you, to where it last saw or heard you,
// and on to the next ape after a short feed. gait: leg speed (bots run at about 1); legCap/jumpCap: how far past a bot's
// limits it may go; push: how long it crouches before each leap (x a bot's); haul: seconds it hangs before each climb up
// (heavier = slower up a tree); spot: seconds of looking + scream before the first chase; grab: chance a close swing is a
// grab rather than a blow; reach: m/s of the grabbing hand; lunge: tell before a jump at you; pounce: seconds between jumps.
export const HUNT = {
  choirmaw: { gait: 1.78, roam: 1.1, legCap: 1.9, jumpCap: 9, push: 0.6, haul: 0.3, sight: 30, hearing: 18, spot: 0.4, grab: 0.8, reach: 7.5, lunge: 0.24, pounce: [1.1, 1.9], patience: [40, 55] },
  knucklewright: { gait: 1.68, roam: 0.95, legCap: 1.75, jumpCap: 8.6, push: 0.8, haul: 0.75, sight: 26, hearing: 15, spot: 0.55, grab: 0.55, reach: 6.5, lunge: 0.32, pounce: [2, 3], patience: [35, 50] },
  tallow: { gait: 1.58, roam: 1.0, legCap: 1.68, jumpCap: 8.6, push: 0.7, haul: 0.45, sight: 28, hearing: 16, spot: 0.45, grab: 0.65, reach: 7, lunge: 0.28, pounce: [1.5, 2.5], patience: [35, 50] },
  scent: [3, 5], lost: 1.6, search: 11, again: 14, feed: [1.2, 2], taste: 0.35, room: 0.55, freed: 0.8, tired: 5,
};
export class MonsterNPC extends Bot {
  constructor(graph, info, area) {
    const T = TEMPER[info.id] || TEMPER.tallow, j = () => rand(0.9, 1.1); super(graph, info.name, info.color, T);
    this.mk = info.id; this.npc = true; this.homeArea = this.goal.area = area; this.awake = false; this.toughness = 3; this.temper = T;
    this.sight = T.sight * j(); this.hearing = T.hearing * j(); this.keenness = 0.15; this.stalker = T.stalker * j(); this.windUp = T.windUp * j(); this.swing = 1.1; this.rest = [1.0, 1.9];
    this.react = rand(0.26, 0.36); this.patience = rand(18, 34); this.gait = T.chase * j(); this.pose.mouth = 0; this.pose.state = 0; this.shy = new Vector3(); const kept = this.ban; this.calm();
    this.ban = (i) => kept(i) || (!this.hunter && this.mood === 'chase' && this.prey !== null && this.graph.perch[i].distanceToSquared(this.prey.pos) < 0.8); // arm's length, never on top of you (a hunter comes right up to grab)
  }
  // CASUAL hunter (modes.js calls this for the map monsters). Rot's monster stays the old stalker (starve()).
  hunt() {
    const H = this.hunt0 = HUNT[this.mk] || HUNT.tallow, j = () => rand(0.95, 1.05); this.hunter = true;
    this.sight = H.sight * j(); this.hearing = this.ears = H.hearing * j(); this.keenness = -0.4; this.react = rand(0.16, 0.24); this.gait = H.gait * j(); this.legCap = H.legCap; this.jumpCap = H.jumpCap; this.pushK = H.push;
    this.skill = Math.max(this.skill, 0.88); this.swing = 1.6; this.windUp *= 0.7; this.rest = [0.55, 1.05]; this.patience = rand(H.patience[0], H.patience[1]); this.calm();
  }
  starve() { this.patience = 1e9; this.windUp *= 0.72; this.gait *= 1.12; this.sight = 24; this.hearing = 14; this.rest = [0.7, 1.3]; this.stalker *= 0.6; this.relentless = true; } // the one that hunts in Rot never tires
  calm() { this.mood = 'roam'; this.moodT = 0; this.prey = null; this.eyeing = 0; this.chased = 0; this.lunge = 0; this.stun = 0; this.linger = 0.4; this.screamCool = 0; this.holding = null; this.lastSaw = -99; this.lastPos = this.lastPos || new Vector3(); this.hops = 0; this.hauledAt = -9; for (const h of [this.hands.left, this.hands.right]) h.grip = false; }
  feel(mood) { if (this.mood !== mood) { this.mood = mood; this.moodT = 0; } }
  flinch() { this.stun = 1.1; this.lunge = 0; for (const h of [this.hands.left, this.hands.right]) h.strike = 0; }
  // Several times a second. `prey` tests a fighter; `lure()` names a node worth looking at; `say(what)` is heard by everyone.
  think(dt, pick, go, lure, say) {
    if (this.hunter) return this._hunt(dt, pick, go, lure, say);
    this.moodT += dt; this.screamCool -= dt; this.look = null; this.goal.avoid = null; if (this.stun > 0) { this.stun -= dt; this.setGoal('hold'); return; }
    const m = pick(), roam = () => { this.speed = 0.74; this.linger = 0.4; const n = lure(); if (n >= 0) this.setGoal('goto', null, n); else if (this.goal.type !== 'goto' || this.node === this.goal.node || this.moodT > 14) this.setGoal('wander'); };
    if (this.mood === 'feed') { this.setGoal('hold'); if (this.moodT > this.full) { this.feel('roam'); this.sulk = this.now + this.after; } return; }
    if (this.mood === 'tired') { if (this.moodT > 6) this.feel('roam'); roam(); this.setGoal('wander'); return; }
    if (!m || this.now < (this.sulk || 0)) { if (this.mood !== 'roam') this.feel('roam'); this.eyeing = 0; this.chased = 0; roam(); return; }
    this.prey = m.e; const d = m.dist;
    if (this.mood === 'roam') { // something moved. Look at it properly before doing anything about it.
      if (m.visible) this.eyeing += dt * (d < 5 ? 2.5 : 1); else this.eyeing = Math.max(0, this.eyeing - dt);
      if (this.eyeing > 0.7) { this.feel(d > 7 && Math.random() < this.stalker ? 'stalk' : 'rouse'); this.creep = rand(4, 9); }
      else if (!m.visible) { const n = this.graph.nearest(m.pos, 6, false, (i) => !this.ban(i)); this.speed = 0.74; if (n >= 0 && n !== this.node) this.setGoal('goto', null, n); else roam(); this.look = m.pos; return; }
      else { this.setGoal('hold'); this.look = m.pos; return; }
    }
    if (this.mood === 'stalk') { // creep closer, stop when it is close enough to charge
      this.look = m.visible ? m.pos : null; this.speed = 0.62; this.linger = 0; if (d < 6 || this.moodT > this.creep) this.feel('rouse'); else { if (this.wait < 0.2 && this.state === 'perch' && Math.random() < 0.2) this.wait = rand(0.4, 1.1); go(m); return; }
    }
    if (this.mood === 'rouse') { // the scream: a full second's warning
      if (this.moodT === 0 && this.screamCool <= 0) { this.screamCool = 9; say('scream'); }
      this.setGoal('hold'); this.look = m.pos; if (this.moodT > 0.95) { this.feel('chase'); this.chased = 0; } return;
    }
    this.chased += dt; this.speed = this.gait; this.linger = 0;
    if (this.chased > this.patience) { this.chased = 0; this.feel('tired'); return; }
    go(m); if (m.visible && d < 6) this.look = m.pos;
  }
  // Every step. Arms and jaw.
  act(dt, clear, say) {
    if (this.hunter) return this._actHunt(dt, clear, say);
    const busy = this.hands.left.strike > 0 || this.hands.right.strike > 0, m = this.mood === 'chase' && this.stun <= 0 && this.prey ? this.knows(this.prey.id) : null;
    for (const h of [this.hands.left, this.hands.right]) if (h.strike > this.swing / (h.strikeSpeed || 6) + (this.relentless ? 0 : 0.13) && m) h.strikeAt.copy(m.pos).addScaledVector(m.vel, this.relentless ? 0.16 : 0.08).setY(m.pos.y - 0.12); // aims until just before it lets go
    { // elbow room: lean back from whoever is right in front, so nobody ends up looking at the inside of its mouth
      let push = 0; if (this.prey && !this.prey.dead) { _a.subVectors(this.pos, this.prey.pos).setY(0); const l = _a.length(); if (l < 1.05 && Math.abs(this.pos.y - this.prey.pos.y) < 0.9) { push = 1.05 - l; if (l < 0.05) _a.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).negate(); else _a.multiplyScalar(1 / l); } }
      if (push > 0) { _b.copy(this.shy).addScaledVector(_a, Math.min(push, dt * 4)); if (_b.length() > 1) _b.setLength(1); _e.copy(this.pos).addScaledVector(_a, 0.25); if (this.graph.clear(this.pos, _e, 0.15)) this.shy.copy(_b); } else this.shy.multiplyScalar(Math.exp(-dt * (this.state === 'perch' && this.prey && m && m.dist < 1.5 ? 0.2 : 2)));
    }
    if (m && m.visible && !busy) {
      const d = m.pos.distanceTo(this.pos);
      if (this.lunge > 0) { this.brace = 0.1; if ((this.lunge -= dt) <= 0 && this.state === 'perch' && d < 4.4) { _e.subVectors(this.pos, m.pos).setY(0).normalize().multiplyScalar(0.75).add(m.pos); this.pounce(_e, m.vel); this.pounceCool = rand(5, 8); this.strikeAt(_a.copy(m.pos).setY(m.pos.y - 0.12), 6.4, 0.3); } }
      else if (d < (this.relentless ? 1.9 : 1.55) && this.hands.left.cool <= 0 && this.hands.right.cool <= 0) { if (this.strikeAt(_a.copy(m.pos).setY(m.pos.y - 0.12), this.relentless ? 7 : 6.6)) { this.brace = this.relentless ? 0 : this.windUp; say('tell'); } }
      else if (d >= 1.5 && d < 3.8 && this.pounceCool <= 0 && this.state === 'perch' && clear(m.pos)) { this.lunge = 0.5; this.brace = 0.5; say('tell'); }
    }
    const open = this.stun > 0 ? 0.8 : this.mood === 'rouse' ? 1 : busy || this.lunge > 0 ? 0.95 : this.mood === 'feed' ? 0.4 + 0.4 * Math.sin(this.t * 9) : this.mood === 'chase' ? 0.3 + 0.12 * Math.sin(this.now * 7) : 0.04;
    this.pose.mouth += (open - this.pose.mouth) * Math.min(1, dt * 9); this.pose.state = this.mood === 'chase' || this.mood === 'rouse' ? 2 : this.mood === 'stalk' ? 1 : 0;
  }

  // ---- the CASUAL hunter ------------------------------------------------------------------------------------------
  // Moods: roam (follows its nose to the nearest ape in its map), spot (a glance and a scream), chase, search (the last
  // place it saw or heard you, then a few hops around it), hold (an ape in its fist), feed (short), tired (gave up a while).
  _hunt(dt, pick, go, lure, say) {
    const H = this.hunt0, A = HUNT; this.moodT += dt; this.screamCool -= dt; this.look = null; this.goal.avoid = null;
    if (this.holding) { this.setGoal('hold'); this.look = this.holding.v.pos; return; }
    if (this.stun > 0) { this.stun -= dt; this.setGoal('hold'); return; }
    if (this.mood === 'feed') { this.setGoal('hold'); if (this.moodT > this.full) this.feel('roam'); return; }
    if (this.mood !== 'chase') this.hearing = this.ears; const m = pick(), fresh = m && m.visible, heard = m && !m.visible && this.now - m.t < 0.35, roam = () => {
      this.speed = H.roam; this.linger = 0.05; const n = lure(); if (n >= 0) this.setGoal('goto', null, n); else if (this.goal.type !== 'goto' || this.node === this.goal.node || this.moodT > 10) this.setGoal('wander');
    };
    const seek = (p) => { this.lastPos.copy(p); this.feel('search'); this.hops = 0; this.searchT = 0; this._seek(p, 5); };
    if (fresh) { this.prey = m.e; this.lastSaw = this.now; this.lastPos.copy(m.pos).addScaledVector(m.vel, 0.5); }
    if (this.mood === 'tired') { if (this.moodT > A.tired || (fresh && m.dist < 4)) this.feel(fresh ? 'chase' : 'roam'); else { roam(); this.speed = H.roam * 0.8; return; } }
    if (this.mood === 'roam' || this.mood === 'search') {
      if (fresh) { // it has you. A known face (lost a moment ago) gets no second look
        if (this.now - (this.huntedAt ?? -99) < A.again) { this.feel('chase'); say('tell'); } else { this.feel('spot'); this.spotFor = H.spot * rand(0.85, 1.15); }
      } else if (heard && (this.mood === 'roam' || m.pos.distanceTo(this.lastPos) > 2.5)) { seek(m.pos); return; }
      else if (this.mood === 'search') { this._searching(dt, H); if (this.mood === 'search') return; }
      if (this.mood === 'roam') { roam(); return; }
    }
    if (this.mood === 'spot') { // a glance and a scream, well under a second
      if (this.moodT <= dt + 1e-6 && this.screamCool <= 0) { this.screamCool = 6; say('scream'); }
      this.setGoal('hold'); this.look = m ? m.pos : this.lastPos; if (this.moodT >= this.spotFor) { if (m) { this.feel('chase'); this.chased = 0; } else seek(this.lastPos); } return;
    }
    // chase: straight at you, at full stride, until it loses you (then it searches) or runs out of patience
    if (!m || this.now - m.t > A.lost) { seek(this.lastPos); return; }
    this.prey = m.e; this.huntedAt = this.now; this.chased += dt; this.speed = this.second ? this.hunt0.roam : this.gait; this.linger = 0; this.hearing = this.ears * 1.35; // second: another one is already closer to you (modes.js), so this one comes on slower
    if (this.chased > this.patience) { this.chased = 0; this.feel('tired'); this.huntedAt = -99; return; }
    go(m); if (m.visible && m.dist < 6) this.look = m.pos;
  }
  _seek(p, r) { const gr = this.graph, n = gr.nearest(p, r, false, (i) => !this.ban(i) && gr.comp[i] === gr.comp[this.node]); if (n >= 0 && n !== this.node) { this.setGoal('goto', null, n); return true; } return false; }
  _searching(dt, H) { // run to the spot, then cast about it
    this.searchT += dt; this.speed = this.gait * 0.92; this.linger = 0; this.look = null;
    if (this.searchT > HUNT.search) { this.feel('roam'); return; }
    const there = this.goal.type !== 'goto' || (this.node === this.goal.node && this.state === 'perch');
    if (there) { if (this.hops++ > 3 || !this._seek(_d.copy(this.lastPos).add(_e.set(rand(-6, 6), 0, rand(-6, 6))), 4)) { if (this.hops > 4) this.feel('roam'); else this.setGoal('hold'); } }
  }
  // modes.js: an ape is in that fist now / not any more (why: 'kill' | 'struggle' | 'gone')
  grabbed(side, v) { const h = this.hands[side]; this.holding = { side, v }; h.strike = 0; h.grip = false; this.lunge = 0; this.route.length = 0; this.setGoal('hold'); this.feel('hold'); }
  letGo(why) {
    if (!this.holding) return; this.holding = null;
    if (why === 'kill') this.fed();
    else if (why === 'struggle') { this.feel('chase'); this.stun = HUNT.freed; this.huntedAt = this.now; }
    else this.feel('roam');
  }
  fed() { this.feel('feed'); this.full = rand(HUNT.feed[0], HUNT.feed[1]); this.huntedAt = -99; this.chased = 0; } // a kill: a short feed, then the next ape
  tasted() { this.feel('feed'); this.full = HUNT.taste; this.huntedAt = this.now; } // took an arm: a moment, then on again
  annoyed(by) { if (this.holding || this.mood === 'feed') return; this.prey = by; this.lastSaw = this.huntedAt = this.now; this.lastPos.copy(by.pos); if (this.mood !== 'chase') this.feel('chase'); } // a punch only tells it where you are
  reach(point, speed, wind = 0.07) { // a grabbing hand: fingers open, homing on the body until the fist closes (wind: held back that long first)
    const h = this.hands.left.cool <= 0 && (this.hands.right.cool > 0 || Math.random() < 0.5) ? this.hands.left : this.hands.right;
    if (h.cool > 0 || h.strike > 0) return null;
    h.strikeLen = h.strike = wind + this.swing / speed; h.high = false; h.grip = true; h.strikeSpeed = speed; h.strikeAt.copy(point); h.cool = h.strikeLen + rand(0.45, 0.8); h.planted = false; h.from.copy(h.pos).sub(this.pos); return h;
  }
  _launch(next) { // a hunter hauls itself up before each climb: the heavier, the longer
    const up = this.graph.perch[next].y - this.pos.y;
    if (this.hunter && up > 0.8 && this.hunt0.haul > 0 && this.now - this.hauledAt > 0.6) { this.hauledAt = this.now; this.route.unshift(next); this.state = 'perch'; this.t = 0; this.wait = this.hunt0.haul * Math.min(2, up / 1.5); return; }
    super._launch(next);
  }
  _hands(dt) {
    super._hands(dt); if (!this.hunter) return; const F = this.pose.fingers;
    for (const h of [this.hands.left, this.hands.right]) { if (h.grip && h.strike <= 0) h.grip = false; F[h.side].grip = h.grip ? 0.15 : 0.2; }
    const H = this.holding; if (!H) return; // the fist with an ape in it comes up in front of the jaw, and shakes
    const h = this.hands[H.side], fwd = _a.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); h.strike = 0; h.planted = false; F[H.side].grip = 1;
    _c.copy(this.pos).addScaledVector(fwd, 0.62); _c.y -= 0.32; _c.x += Math.sin(this.now * 23) * 0.04; _c.y += Math.sin(this.now * 17) * 0.05;
    h.pos.lerp(_c, Math.min(1, dt * 12)); h.vel.set(0, 0, 0); h.from.copy(h.pos).sub(this.pos);
  }
  _actHunt(dt, clear, say) {
    if (this.state === 'perch') this.dive = false; // a leap at you ends in open hands (dive), a fist, or nothing
    const H = this.hunt0, L = this.hands.left, R = this.hands.right, busy = L.strike > 0 || R.strike > 0, m = this.mood === 'chase' && this.stun <= 0 && this.prey && !this.holding ? this.knows(this.prey.id) : null;
    for (const h of [L, R]) if (h.strike > 0 && m && (h.grip || h.strike > this.swing / (h.strikeSpeed || 6) + 0.06)) h.strikeAt.copy(m.pos).addScaledVector(m.vel, h.grip ? 0.06 : 0.12).setY(m.pos.y - (h.grip ? 0.22 : 0.12)); // a fist aims until it lets go; a grab homes all the way
    { // a little elbow room, so the jaw is not in your face, but close enough to take hold
      let push = 0; const p = this.prey; if (p && !p.dead && !this.holding) { _a.subVectors(this.pos, p.pos).setY(0); const l = _a.length(); if (l < HUNT.room && Math.abs(this.pos.y - p.pos.y) < 0.9) { push = HUNT.room - l; if (l < 0.05) _a.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); else _a.multiplyScalar(1 / l); } }
      if (push > 0) { _b.copy(this.shy).addScaledVector(_a, Math.min(push, dt * 4)); if (_b.length() > 0.6) _b.setLength(0.6); _e.copy(this.pos).addScaledVector(_a, 0.25); if (this.graph.clear(this.pos, _e, 0.15)) this.shy.copy(_b); } else this.shy.multiplyScalar(Math.exp(-dt * 2.5));
    }
    if (m && m.visible && !busy && !this.holding) {
      const d = m.pos.distanceTo(this.pos);
      if (this.lunge > 0) { this.brace = 0.1; if ((this.lunge -= dt) <= 0 && this.state === 'perch' && d < 4.8) { _e.subVectors(this.pos, m.pos).setY(0).normalize().multiplyScalar(0.55).add(m.pos); this.pounce(_e, m.vel); this.pounceCool = rand(H.pounce[0], H.pounce[1]); this.dive = Math.random() < H.grab + 0.15; if (!this.dive) this.strikeAt(_a.copy(m.pos).setY(m.pos.y - 0.12), 6.6, 0.22); else this.strikeAt(_a.copy(m.pos).setY(m.pos.y - 0.12), 6.6, 0.22); } }
      else if (d < 1.5 && L.cool <= 0 && R.cool <= 0) { const grab = this.dive || Math.random() < H.grab; this.dive = false; if (grab) { if (this.reach(_a.copy(m.pos).setY(m.pos.y - 0.22), H.reach)) this.brace = 0.15; } else if (this.strikeAt(_a.copy(m.pos).setY(m.pos.y - 0.12), 6.8)) { this.brace = this.windUp * 0.6; say('tell'); } }
      else if (d >= 1.5 && d < 4.4 && this.pounceCool <= 0 && (this.state === 'perch' || this.state === 'push') && clear(m.pos)) { this.lunge = H.lunge; this.brace = H.lunge; say('tell'); }
    }
    const mood = this.mood, open = this.holding ? 0.85 + 0.15 * Math.sin(this.now * 14) : this.stun > 0 ? 0.8 : mood === 'spot' ? 1 : busy || this.lunge > 0 ? 0.95 : mood === 'feed' ? 0.4 + 0.4 * Math.sin(this.t * 9) : mood === 'chase' ? 0.3 + 0.12 * Math.sin(this.now * 7) : mood === 'search' ? 0.15 : 0.04;
    this.pose.mouth += (open - this.pose.mouth) * Math.min(1, dt * 9); this.pose.state = mood === 'chase' || mood === 'spot' || mood === 'hold' ? 2 : mood === 'search' ? 1 : 0;
  }
}
