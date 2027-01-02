// BLOCKBOUND shared drops: in a code world with friends, every drop that appears on one headset (a broken block, a thrown
// item, what a closed panel spills) is announced with its own id, and every other player spawns the same drop. Each
// headset runs the drop's physics itself. Picking one up asks the host, and the first claim wins, so nothing is taken
// twice: the host grants it to one player and tells everyone to remove it. The host's own pickups are decided at once.
// Solo, offline or with no net at all, drops are plain local drops as before.
//
// Messages (net.send(type, data, toId?); the host relays):
//   'drop'      { n, i, c, p: [x,y,z], v: [x,y,z], w }  a new drop: net id, item, count, position, velocity, pickup delay
//   'drops'     { list: [drop...] }                    host -> a player who just arrived: the shared drops lying about
//   'dropclaim' { n }                                  a player would like drop n (the host answers)
//   'droptake'  { n, to, i, c }                        host: drop n goes to player `to` (everyone removes it; `to` adds it)
//   'dropdeny'  { n }                                  host -> claimer: it's gone already
import * as THREE from 'three';

export const NET_DROP_TYPES = ['drop', 'drops', 'dropclaim', 'droptake', 'dropdeny'];
const arr = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
const vec = (a, out) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? out.set(a[0], a[1], a[2]) : null);
const okCount = (c) => Number.isInteger(c) && c > 0 && c <= 4096;

// net.on(type, fn) may give back an unsubscribe function, or the net may have off(type, fn): either works.
export function listen(net, type, fn) {
  if (!net || typeof net.on !== 'function') return () => {};
  let off = null; try { off = net.on(type, fn); } catch (e) { console.warn('net.on', type, e); }
  return () => {
    try { if (typeof off === 'function') off(); else if (typeof net.off === 'function') net.off(type, fn); else if (net._on && net._on[type] && net._on[type].delete) net._on[type].delete(fn); } catch { /* gone */ }
  };
}

export function createNetDrops({ drops, net = null, inventory, audio = null, where = null }) {
  let seq = 0, disposed = false; const salt = Math.random().toString(36).slice(2, 6);
  const known = new Set(), _p = new THREE.Vector3(), _v = new THREE.Vector3();
  const online = () => !!net && !disposed && net.state === 'online';
  const meId = () => (net && net.me && net.me.id) || 'me';
  const send = (type, data, to) => { try { net.send(type, data, to); } catch (e) { console.warn('net.send', type, e); } };
  const pack = (d) => ({ n: d.netId, i: d.id, c: d.count, p: arr(d.p), v: arr(d.v), w: Math.max(0, +d.delay.toFixed(2)) });

  // A drop made on this headset. Shared (and announced) while online, else local. Returns the drop.
  function spawn(id, count, pos, vel = null, delay) {
    if (!online()) return drops.spawn(id, count, pos, vel, delay);
    const n = meId() + ':' + salt + ':' + (++seq);
    const d = drops.spawn(id, count, pos, vel, delay, n);
    if (d) send('drop', pack(d));
    return d;
  }
  function add(i, c, pos) { // into the pack; what won't fit drops again at pos
    if (!pos) { const w = where && where(); pos = w && Number.isFinite(w.x) ? _p.copy(w) : _p.set(0, 0, 0); }
    const left = inventory.add(i, c);
    if (left < c && audio) audio.play('pop', { pos, gain: 0.55, rate: 0.9 + Math.random() * 0.3 });
    if (left > 0) spawn(i, left, pos, _v.set(0, 1, 0), 1.5);
  }
  function take(d, to) { // host: drop d goes to player `to`
    send('droptake', { n: d.netId, to, i: d.id, c: d.count });
  }

  // drops.js asks before a shared drop is picked up: true = take it now
  drops.net = {
    want(d) {
      if (!net || disposed || net.state === 'offline') return true; // alone now: it's ours
      if (net.isHost) { take(d, meId()); return true; }
      if (net.state !== 'online') return false; // host changing hands: ask again in a moment
      send('dropclaim', { n: d.netId }); return false;
    },
    leftover(i, c, pos) { spawn(i, c, pos, _v.set(0, 1, 0), 1.5); },
  };

  function onMessage(type, data, from) {
    if (disposed || !data || typeof data !== 'object') return false;
    switch (type) {
      case 'drop': return !!spawnRemote(data);
      case 'drops': { let k = 0; if (Array.isArray(data.list)) for (const q of data.list.slice(0, 200)) if (spawnRemote(q)) k++; return k > 0; }
      case 'dropclaim': {
        if (!net.isHost) return false;
        const d = drops.findNet(data.n);
        if (!d) { send('dropdeny', { n: data.n }, from); return true; }
        const r = drops.removeNet(data.n); take({ netId: data.n, id: r.id, count: r.count }, from); return true;
      }
      case 'droptake': {
        const d = drops.findNet(data.n); if (d) _p.copy(d.p);
        drops.removeNet(data.n);
        if (data.to === meId() && okCount(data.c)) { add(data.i, data.c, d ? _p : null); return true; }
        return !!d;
      }
      case 'dropdeny': return !!drops.removeNet(data.n);
    }
    return false;
  }
  function spawnRemote(q) {
    if (!q || q.n == null || !okCount(q.c) || !vec(q.p, _p)) return null;
    if (drops.findNet(q.n)) return null;
    return drops.spawn(q.i, q.c, _p, vec(q.v, _v) ? _v : new THREE.Vector3(), Number.isFinite(q.w) ? q.w : 0.35, q.n);
  }
  // the host sends a new arrival the shared drops lying about
  function onRoster() {
    if (disposed || !net || !net.peers) return;
    const ids = [...(net.peers.keys ? net.peers.keys() : [])];
    const fresh = ids.filter((id) => !known.has(id)); known.clear(); for (const id of ids) known.add(id);
    if (!fresh.length || !net.isHost || !online()) return;
    const list = drops.drops.filter((d) => d.netId != null).slice(0, 200).map(pack);
    if (list.length) for (const id of fresh) send('drops', { list }, id);
  }
  if (net && net.peers && net.peers.keys) for (const id of net.peers.keys()) known.add(id);
  const offs = [listen(net, 'message', (type, data, from) => { if (NET_DROP_TYPES.includes(type)) onMessage(type, data, from); }), listen(net, 'roster', onRoster)];

  return {
    spawn, onMessage, onRoster,
    get online() { return online(); },
    dispose() { disposed = true; for (const f of offs) f(); if (drops.net) drops.net = null; },
  };
}
