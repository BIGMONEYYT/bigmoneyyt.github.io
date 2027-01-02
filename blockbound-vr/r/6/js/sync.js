// BLOCKBOUND world sync for code worlds: every player keeps a full copy of the code's world (store.js), and when copies meet
// they are merged cell by cell (newest t wins, see world.js), so everyone ends with the same world and whoever comes back
// first has everything. Pure logic over world + net (no three, no DOM): node tests drive it with a fake net.
//
//   const sync = createSync({ world, stations, net, capBytes = 24000 })
//   sync.update(dt)   every frame: sends queued world traffic, at most capBytes of JSON per frame (no long freezes)
//   sync.status       { state, phase: 'offline' | 'syncing' | 'live', isHost, hostId, queued, sentBytes, receivedBytes,
//                       lastFrameBytes, maxFrameBytes, chunksSent, chunksReceived, editsSent, editsReceived }
//   sync.dispose()    stops listening (call before world.dispose; net lives on)
//
// How a meeting goes (all messages are net.send JSON, relayed in order by the host):
//   guest -> host   'w:hello' { s, last, d: [cx, cz, count, newest, hash, ...] }   digest of every chunk with edits or data,
//                   in parts; s = the guest's session id (a new one each time the host changes)
//   host -> guest   'w:want' { s, k: [cx, cz, ...] }   chunks whose digests differ and that the guest has
//   host -> guest   'w:c' pieces of every differing chunk the host has, then 'w:end' { s, tod }   (time of day: host wins)
//   guest -> host   'w:c' pieces of the wanted chunks, then 'w:end' { s }
//   'w:c' { cx, cz, b, c: [index, id, (t - b) * 1024, ...], d: [[index, (t - b) * 1024, obj | null], ...] }
//         applied cell by cell with the newest-t rule, so pieces can come in any order and twice. What changes on the host
//         because of a guest's piece is passed on to the other players as a piece of just those cells.
// Live, after (and during) that:
//   'w:e' { c: [x, y, z, id, t, ...] }   every local world edit, batched per frame, to everyone (newest t wins)
//   'w:dq' { c: [[x, y, z, obj | null, seq], ...] }   a guest's chest/furnace change, to the host
//   'w:d'  { c: [[x, y, z, t, obj | null, fromId | null, seq], ...] }   the host's word on block data (applied as is:
//         the host orders changes, so a furnace tick on the host can't undo a guest taking the output). A guest ignores
//         the host's updates for a cell it just changed until the host echoes that change back (or 3 s pass).
//   'w:tod' { v } host's time of day every 15 s.   'w:host' {} sent by a player who just became host: guests start over
//         with it (their digest), so a host leaving in the middle of a transfer still ends with everyone the same.
// Only the host ticks furnaces and grows crops: stations.setAuthority / world.setGrowAuthority (isHost or offline).

const CS = 16;
const KEY = (cx, cz) => cx + ',' + cz;
const DATA_EVERY = 250, ACK_WAIT = 3000, TOD_EVERY = 15000, DIGEST_PART = 150;
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const bytesOf = (type, data) => { try { return JSON.stringify({ type, data }).length; } catch { return 1e9; } };
const isNum = Number.isFinite;

function mix(h, v) { h ^= v; return Math.imul(h, 0x01000193) >>> 0; }
function mixT(h, t) { const q = Math.round(t * 1024); h = mix(h, q % 4294967296 >>> 0); return mix(h, Math.floor(q / 4294967296) >>> 0); }

export function createSync({ world, stations = null, net, capBytes = 24000, now = clock } = {}) {
  const store = world.store;
  let alive = true, wasHost = false, state = 'offline', hostLearned = null;
  let session = null; // guest side: { s, gotWant, gotEnd }
  const hostSessions = new Map(); // host side: peerId -> { s, digest: Map key -> [count, newest, hash] }
  const out = []; // queued traffic: { to, type, data, bytes, bulk } or { to, chunk: [cx, cz], bulk }
  const liveEdits = []; // flat x, y, z, id, t
  const liveDq = []; // guest data changes waiting for this frame
  const liveData = new Map(); // host: cell key -> [x, y, z] data to announce
  const lastDataSent = new Map();
  const pendingAck = new Map(); // guest: cell key -> { seq, until }
  let seq = 0, todAt = 0, pruneAt = 0;
  const status = { state: 'offline', phase: 'offline', isHost: false, hostId: null, queued: 0, sentBytes: 0, receivedBytes: 0, lastFrameBytes: 0, maxFrameBytes: 0, chunksSent: 0, chunksReceived: 0, editsSent: 0, editsReceived: 0 };

  const online = () => state === 'online';
  const grow = (v) => { if (typeof world.setGrowAuthority === 'function') world.setGrowAuthority(v); };
  const isHost = () => !!net.isHost;
  const meId = () => (net.me && net.me.id) || null;
  const hostId = () => (net.hostId !== undefined && net.hostId !== null ? net.hostId : hostLearned);
  const hasPeer = (id) => id === undefined || id === null || !net.peers || (net.peers.has ? net.peers.has(id) : true);
  const cellKey = (x, y, z) => x + ',' + y + ',' + z;

  // ---------------------------------------------------------------- digests and pieces
  function digestOf(cx, cz) {
    const ed = store.get(cx, cz), tm = store.times(cx, cz);
    let h = 0x811c9dc5, count = 0, newest = -1;
    if (ed && ed.size) {
      const idx = [...ed.keys()].sort((a, b) => a - b);
      for (const i of idx) { const t = tm ? tm.get(i) || 0 : 0; h = mix(mix(h, i), ed.get(i)); h = mixT(h, t); if (t > newest) newest = t; count++; }
    }
    const de = [...store.dataEntries(cx, cz)].sort((a, b) => a[0] - b[0]);
    for (const [i, t, o] of de) { h = mix(h, 0x10000 | i); h = mixT(h, t); h = mix(h, o ? 1 : 0); if (t > newest) newest = t; count++; }
    return [count, newest, h >>> 0];
  }
  function digestAll() { const m = new Map(); for (const [cx, cz] of store.chunkKeys()) { const d = digestOf(cx, cz); if (d[0]) m.set(KEY(cx, cz), d); } return m; }

  // every cell of a chunk as pieces of at most ~0.7 capBytes each
  function pieces(cx, cz) {
    const ed = store.get(cx, cz), tm = store.times(cx, cz), cells = [], datas = [];
    let b = Infinity;
    if (ed) for (const [i, id] of ed) { const t = (tm && tm.get(i)) || 0; cells.push(i, id, t); if (t < b) b = t; }
    for (const [i, t, o] of store.dataEntries(cx, cz)) { datas.push([i, t, o]); if (t < b) b = t; }
    if (!isNum(b)) return [];
    return packCells(cx, cz, b, cells, datas);
  }
  function packCells(cx, cz, b, cells, datas) { // cells: flat [i, id, t...]; datas: [[i, t, obj|null]...]
    const res = [], room = Math.max(400, capBytes * 0.7), perCell = 26;
    let c = [], d = [], used = 60;
    const flush = () => { if (c.length || d.length) res.push({ cx, cz, b, c, d }); c = []; d = []; used = 60; };
    const q = (t) => Math.round((t - b) * 1024);
    for (let k = 0; k < cells.length; k += 3) { if (used + perCell > room) flush(); c.push(cells[k], cells[k + 1], q(cells[k + 2])); used += perCell; }
    for (const [i, t, o] of datas) { const sz = 30 + (o ? JSON.stringify(o).length : 4); if (used + sz > room && (c.length || d.length)) flush(); d.push([i, q(t), o]); used += sz; }
    flush();
    return res;
  }
  // a piece from another player: newest t per cell wins. -> { cells: [...], datas: [...] } that changed here (for passing on)
  function applyPiece(p) {
    const changedCells = [], changedData = [];
    if (!p || !isNum(p.cx) || !isNum(p.cz) || !isNum(p.b)) return { changedCells, changedData };
    const bx = p.cx * CS, bz = p.cz * CS, b = p.b;
    const c = Array.isArray(p.c) ? p.c : [];
    for (let k = 0; k + 2 < c.length; k += 3) {
      const i = c[k] | 0, id = c[k + 1] | 0, t = b + c[k + 2] / 1024;
      const x = bx + (i & 15), y = i >> 8, z = bz + ((i >> 4) & 15);
      const t0 = store.timeOf(p.cx, p.cz, i);
      world.setBlock(x, y, z, id, { remote: true, t, bulk: true });
      if (store.timeOf(p.cx, p.cz, i) !== t0) changedCells.push(i, id, t);
      status.editsReceived++;
    }
    for (const e of Array.isArray(p.d) ? p.d : []) {
      if (!Array.isArray(e)) continue;
      const i = e[0] | 0, t = b + e[1] / 1024, o = e[2];
      const x = bx + (i & 15), y = i >> 8, z = bz + ((i >> 4) & 15);
      const ok = o ? world.blockData.set(x, y, z, o, { remote: true, t }) : world.blockData.delete(x, y, z, { remote: true, t });
      if (ok) changedData.push([i, t, o || null]);
    }
    return { changedCells, changedData };
  }

  // ---------------------------------------------------------------- queue
  function queueMsg(to, type, data, bulk = false) { out.push({ to, type, data, bytes: bytesOf(type, data), bulk }); }
  function queueChunk(to, cx, cz) { out.push({ to, chunk: [cx, cz], bulk: true }); }
  function dropQueued(pred) { for (let i = out.length - 1; i >= 0; i--) if (pred(out[i])) out.splice(i, 1); }
  let frameBytes = 0;
  function send(to, type, data, bytes) {
    if (!alive) return;
    try { if (to === undefined || to === null) net.send(type, data); else net.send(type, data, to); } catch (e) { console.warn('sync send', e && e.message); return; }
    frameBytes += bytes; status.sentBytes += bytes;
  }
  function pumpQueue() {
    while (out.length) {
      const it = out[0];
      if (!hasPeer(it.to)) { out.shift(); continue; }
      if (it.chunk) { // turn a chunk into its pieces now (it is sent as it is at this moment)
        out.shift();
        const ps = pieces(it.chunk[0], it.chunk[1]).map((p) => ({ to: it.to, type: 'w:c', data: p, bytes: bytesOf('w:c', p), bulk: it.bulk, counts: true }));
        out.unshift(...ps);
        continue;
      }
      if (frameBytes + it.bytes > capBytes && frameBytes > 0) return;
      out.shift(); send(it.to, it.type, it.data, it.bytes);
      if (it.counts) status.chunksSent++;
    }
  }

  // ---------------------------------------------------------------- guest side
  function startGuest() {
    if (!online() || isHost()) return;
    const old = session;
    session = { s: Math.random().toString(36).slice(2, 10), gotWant: false, gotEnd: false };
    if (old) dropQueued((it) => it.bulk);
    pendingAck.clear();
    const dig = digestAll(), flat = [];
    for (const [k, d] of dig) { const [cx, cz] = k.split(',').map(Number); flat.push(cx, cz, d[0], d[1], d[2]); }
    const to = hostId(), per = DIGEST_PART * 5;
    if (!flat.length) { queueMsg(to, 'w:hello', { s: session.s, last: true, d: [] }, true); return; }
    for (let i = 0; i < flat.length; i += per) queueMsg(to, 'w:hello', { s: session.s, last: i + per >= flat.length, d: flat.slice(i, i + per) }, true);
  }

  // ---------------------------------------------------------------- host side
  function onHello(from, d) {
    if (!isHost() || !d || typeof d.s !== 'string') return;
    let hs = hostSessions.get(from);
    if (!hs || hs.s !== d.s) { dropQueued((it) => it.bulk && it.to === from); hostSessions.set(from, hs = { s: d.s, digest: new Map() }); }
    const a = Array.isArray(d.d) ? d.d : [];
    for (let i = 0; i + 4 < a.length; i += 5) hs.digest.set(KEY(a[i], a[i + 1]), [a[i + 2], a[i + 3], a[i + 4]]);
    if (!d.last) return;
    const mine = digestAll(), want = [], give = [];
    for (const k of new Set([...mine.keys(), ...hs.digest.keys()])) {
      const m = mine.get(k), g = hs.digest.get(k);
      if (m && g && m[2] === g[2] && m[0] === g[0]) continue;
      const [cx, cz] = k.split(',').map(Number);
      if (m) give.push([cx, cz]);
      if (g && g[0] > 0) want.push(cx, cz);
    }
    queueMsg(from, 'w:want', { s: d.s, k: want }, true);
    for (const [cx, cz] of give) queueChunk(from, cx, cz);
    queueMsg(from, 'w:end', { s: d.s, tod: world.timeOfDay }, true);
    hs.digest = new Map();
  }
  function passOn(from, p, res) { // host: what a guest's piece changed goes to the other players
    if (!isHost() || !net.peers) return;
    if (!res.changedCells.length && !res.changedData.length) return;
    const datas = res.changedData.map(([i, t]) => { const o = store.getData(p.cx, p.cz, i); return [i, store.dataTime(p.cx, p.cz, i) >= 0 ? store.dataTime(p.cx, p.cz, i) : t, o === undefined ? null : o]; });
    let b = Infinity; for (let k = 2; k < res.changedCells.length; k += 3) b = Math.min(b, res.changedCells[k]); for (const e of datas) b = Math.min(b, e[1]);
    const ps = packCells(p.cx, p.cz, b, res.changedCells, datas);
    for (const id of net.peers.keys()) if (id !== from && id !== meId()) for (const q of ps) queueMsg(id, 'w:c', q, false);
  }

  // ---------------------------------------------------------------- live changes from this player
  function onWorldChange(x, y, z, oldId, newId, cleared, meta) {
    if (!alive || !online() || (meta && meta.remote)) return;
    const t = meta && isNum(meta.t) ? meta.t : store.timeOf(x >> 4, z >> 4, (x & 15) + ((z & 15) << 4) + (y << 8));
    liveEdits.push(x, y, z, newId, t);
  }
  function onDataChange(x, y, z, obj, meta) {
    if (!alive || !online() || (meta && meta.remote)) return;
    const k = cellKey(x, y, z);
    if (isHost()) { liveData.set(k, [x, y, z]); return; }
    const q = ++seq; pendingAck.set(k, { seq: q, until: now() + ACK_WAIT });
    liveDq.push([x, y, z, obj ? JSON.parse(JSON.stringify(obj)) : null, q]);
  }
  world.onChange.add(onWorldChange);
  if (world.onDataChange) world.onDataChange.add(onDataChange);

  function hostData(x, y, z, from = null, q = 0) { const o = world.blockData.get(x, y, z); return [x, y, z, world.blockData.time(x, y, z), o === undefined ? null : JSON.parse(JSON.stringify(o)), from, q]; }
  function flushLive() {
    const MAXE = Math.max(200, Math.floor(capBytes * 0.7 / 40) * 5);
    while (liveEdits.length) {
      const c = liveEdits.splice(0, MAXE), bytes = bytesOf('w:e', { c });
      if (frameBytes + bytes > capBytes && frameBytes > 0) { liveEdits.unshift(...c); break; }
      send(undefined, 'w:e', { c }, bytes); status.editsSent += c.length / 5;
    }
    if (liveDq.length) { const c = liveDq.splice(0), bytes = bytesOf('w:dq', { c }); send(hostId(), 'w:dq', { c }, bytes); }
    if (liveData.size && isHost()) {
      const tn = now(), c = [];
      for (const [k, p] of liveData) { if (tn - (lastDataSent.get(k) ?? -1e9) < DATA_EVERY) continue; liveData.delete(k); lastDataSent.set(k, tn); c.push(hostData(p[0], p[1], p[2])); }
      if (c.length) send(undefined, 'w:d', { c }, bytesOf('w:d', { c }));
    }
  }

  // ---------------------------------------------------------------- incoming
  function onMessage(type, d, from) {
    if (!alive || typeof type !== 'string' || type.slice(0, 2) !== 'w:') return;
    status.receivedBytes += bytesOf(type, d);
    try {
      switch (type) {
        case 'w:host': if (!isHost()) { hostLearned = from; startGuest(); } break;
        case 'w:hello': onHello(from, d); break;
        case 'w:want':
          if (!session || isHost() || !d || d.s !== session.s) break;
          hostLearned = from; session.gotWant = true;
          { const k = Array.isArray(d.k) ? d.k : []; for (let i = 0; i + 1 < k.length; i += 2) queueChunk(from, k[i], k[i + 1]); }
          queueMsg(from, 'w:end', { s: session.s }, true);
          break;
        case 'w:end':
          if (isHost()) break; // a guest finished sending its chunks
          if (!session || !d || d.s !== session.s) break;
          session.gotEnd = true; hostLearned = from;
          if (isNum(d.tod)) world.timeOfDay = d.tod;
          break;
        case 'w:c': { const res = applyPiece(d); status.chunksReceived++; if (isHost()) passOn(from, d, res); break; }
        case 'w:e': {
          const c = d && Array.isArray(d.c) ? d.c : [];
          for (let i = 0; i + 4 < c.length; i += 5) { world.setBlock(c[i], c[i + 1], c[i + 2], c[i + 3] | 0, { remote: true, t: +c[i + 4] }); status.editsReceived++; }
          break;
        }
        case 'w:dq': {
          if (!isHost()) break;
          const res = [];
          for (const e of d && Array.isArray(d.c) ? d.c : []) {
            if (!Array.isArray(e)) continue;
            const [x, y, z, o, q] = e; if (!isNum(x) || !isNum(y) || !isNum(z)) continue;
            const t = world.stamp(world.blockData.time(x, y, z));
            if (o) world.blockData.set(x, y, z, o, { remote: true, force: true, t }); else world.blockData.delete(x, y, z, { remote: true, force: true, t });
            liveData.delete(cellKey(x, y, z));
            res.push(hostData(x, y, z, from, q));
          }
          if (res.length) send(undefined, 'w:d', { c: res }, bytesOf('w:d', { c: res })); // to everyone, the asker included (its ack)
          break;
        }
        case 'w:d': {
          if (isHost()) break;
          const tn = now();
          for (const e of d && Array.isArray(d.c) ? d.c : []) {
            if (!Array.isArray(e)) continue;
            const [x, y, z, t, o, af, aq] = e; if (!isNum(x) || !isNum(y) || !isNum(z)) continue;
            const k = cellKey(x, y, z), p = pendingAck.get(k);
            if (p) { if (af === meId() && aq === p.seq) pendingAck.delete(k); else if (tn < p.until) continue; else pendingAck.delete(k); }
            if (o) world.blockData.set(x, y, z, o, { remote: true, force: true, t: +t }); else world.blockData.delete(x, y, z, { remote: true, force: true, t: +t });
          }
          break;
        }
        case 'w:tod': if (!isHost() && isNum(d && d.v) && (from === hostId() || !hostId())) world.timeOfDay = d.v; break;
      }
    } catch (e) { console.warn('sync: bad message', type, e && e.message); }
  }

  // ---------------------------------------------------------------- net events
  function setState(s) {
    state = s; status.state = s;
    if (s !== 'online') {
      session = null; hostSessions.clear(); out.length = 0; liveEdits.length = 0; liveDq.length = 0; liveData.clear(); pendingAck.clear(); hostLearned = null; wasHost = false;
      if (stations && stations.setAuthority) stations.setAuthority(true);
      grow(true);
      return;
    }
    if (world.setEditor && meId()) world.setEditor(meId());
    roleCheck(true);
  }
  function roleCheck(fresh = false) {
    if (!online()) return;
    const h = isHost();
    if (stations && stations.setAuthority) stations.setAuthority(h);
    grow(h);
    if (h && (!wasHost || fresh)) { // this player is the host now: guests start over with us
      session = null; dropQueued((it) => it.bulk); pendingAck.clear(); hostLearned = meId();
      wasHost = true; send(undefined, 'w:host', {}, 20);
      return;
    }
    if (!h && (wasHost || fresh)) { wasHost = false; hostSessions.clear(); dropQueued((it) => it.bulk); startGuest(); return; }
    if (h) { for (const id of [...hostSessions.keys()]) if (!hasPeer(id)) hostSessions.delete(id); }
    else {
      const hid = hostId();
      if (net.hostId !== undefined && session && session.host !== undefined && session.host !== hid) startGuest();
      if (hostLearned && !hasPeer(hostLearned)) hostLearned = null; // wait for the new host's 'w:host'
    }
    if (session) session.host = hostId();
  }
  const offs = [];
  function listen(type, fn) { const r = net.on(type, fn); offs.push(typeof r === 'function' ? r : () => { if (net.off) net.off(type, fn); }); }
  listen('state', (s) => { if (alive) setState(s); });
  listen('roster', () => { if (alive) roleCheck(false); });
  listen('message', (type, data, from) => onMessage(type, data, from));
  if (net.state) setState(net.state);

  // ---------------------------------------------------------------- frame
  function update() {
    if (!alive) return;
    frameBytes = 0;
    if (online()) {
      flushLive();
      pumpQueue();
      const tn = now();
      if (isHost() && tn >= todAt) { todAt = tn + TOD_EVERY; send(undefined, 'w:tod', { v: world.timeOfDay }, 40); }
      if (tn >= pruneAt) { pruneAt = tn + 5000; for (const [k, t] of lastDataSent) if (tn - t > 5000) lastDataSent.delete(k); for (const [k, p] of pendingAck) if (tn > p.until) pendingAck.delete(k); }
    }
    status.lastFrameBytes = frameBytes; if (frameBytes > status.maxFrameBytes) status.maxFrameBytes = frameBytes;
    status.queued = out.length + liveEdits.length / 5 + liveDq.length + liveData.size;
    status.isHost = online() && isHost(); status.hostId = online() ? hostId() : null;
    status.phase = !online() ? 'offline' : isHost() ? (out.some((it) => it.bulk) ? 'syncing' : 'live') : session && session.gotWant && session.gotEnd && !out.some((it) => it.bulk) ? 'live' : 'syncing';
  }
  function dispose() {
    if (!alive) return; alive = false;
    world.onChange.delete(onWorldChange); if (world.onDataChange) world.onDataChange.delete(onDataChange);
    for (const f of offs) { try { f(); } catch { /* net gone */ } } offs.length = 0;
    out.length = 0; hostSessions.clear(); liveData.clear(); pendingAck.clear(); session = null;
    if (stations && stations.setAuthority) stations.setAuthority(true);
    grow(true);
  }
  return { update, dispose, status, get alive() { return alive; }, _digestAll: digestAll };
}
