// net.js - GUTSWING multiplayer. Peer-to-peer star: the room host relays to everyone (max 10).
// Identity: each device makes a signing key once. Player ID = hash of its public key, proven on every join,
// so a name can be copied but an ID cannot. Voice chat (voice.js) rides on the same personal Peer: voicePeer(), peerIdOf(id), 'roster' events.
// Bans live in gutswing/bans.json (only the repo owner can change it):
//   {"v":1,"bans":[{"id":"<first 8+ characters of player ID>","name":"note","reason":"...","until":"2027-01-31" or null}]}
const VERSION = 6, PREFIX = 'gutswing-' + VERSION + '-', MAX = 10, SHARDS = 20;
const HB_MS = 1000, DEAD_MS = 5000, DELAY = 100, U_ID = 37, PKT = 80;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];
const now = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => { const o = new Uint8Array(s.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
const isHex = (s, max) => typeof s === 'string' && s.length <= max && s.length % 2 === 0 && /^[0-9a-f]+$/.test(s);
const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const BAD = /n[i1]gg|f[a4]gg|r[a4]p[i1e]|h[i1]tler|n[a4]z[i1]|cunt|ch[i1]nk|k[i1]ke|tr[a4]nny|ret[a4]rd|p[e3]do/i;

export function cleanName(s) {
  s = String(s || '').replace(/[^\w .-]/g, '').trim().slice(0, 20);
  return !s || BAD.test(s.replace(/[ ._-]/g, '')) ? 'APE' + (100 + Math.floor(Math.random() * 900)) : s;
}
// First-visit name, Gorilla Tag style: no typing needed to play. Web pages can't read the Meta username (only the native Platform SDK can).
export function autoName() { return cleanName('GORILLA' + String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0')); }
export function cleanCode(c) { c = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length >= 4 && c.length <= 10 && !BAD.test(c) ? c : null; }
export function randomCode() { return [...crypto.getRandomValues(new Uint32Array(6))].map((v) => CODE_CHARS[v % CODE_CHARS.length]).join(''); }
const cleanColor = (c) => [0, 1, 2].map((i) => { const v = Math.round(+c?.[i]); return v >= 0 && v <= 9 ? v : 5; });

async function pidOf(pubHex) { return hex(await crypto.subtle.digest('SHA-256', unhex(pubHex))).slice(0, 24); }
async function loadIdentity(key) {
  let jwk = null; try { jwk = JSON.parse(localStorage.getItem(key)); } catch (_) {}
  let priv, pub;
  try {
    if (jwk) { priv = await crypto.subtle.importKey('jwk', jwk, ALG, true, ['sign']); pub = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, ALG, true, ['verify']); }
  } catch (_) { priv = null; }
  if (!priv) {
    const k = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']); priv = k.privateKey; pub = k.publicKey;
    try { localStorage.setItem(key, JSON.stringify(await crypto.subtle.exportKey('jwk', priv))); } catch (_) {}
  }
  const pubHex = hex(await crypto.subtle.exportKey('raw', pub));
  return { pubHex, id: await pidOf(pubHex), sign: async (t) => hex(await crypto.subtle.sign(SIG, priv, new TextEncoder().encode(t))) };
}
async function verify(pubHex, sigHex, text) {
  if (!isHex(pubHex, 130) || !isHex(sigHex, 128)) return false;
  try { const k = await crypto.subtle.importKey('raw', unhex(pubHex), ALG, true, ['verify']); return await crypto.subtle.verify(SIG, k, unhex(sigHex), new TextEncoder().encode(text)); } catch (_) { return false; }
}

let peerLib = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return peerLib || (peerLib = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = () => res(window.Peer); s.onerror = () => { peerLib = null; rej(new Error('network library')); }; document.head.appendChild(s);
  }));
}

/* ---------- binary poses: [type u8][slot u8][seq u16][ts f32][3 x (pos f32x3, quat i16x4)][6 finger u8][mouth u8][mood u8][pad] ---------- */
function packPose(type, slot, seq, ts, h, l, r, f, mouth, mood) {
  const b = new ArrayBuffer(PKT), D = new DataView(b); D.setUint8(0, type); D.setUint8(1, slot); D.setUint16(2, seq & 65535, true); D.setFloat32(4, ts, true);
  let o = 8; for (const p of [h, l, r]) { for (let i = 0; i < 3; i++) D.setFloat32(o + i * 4, p[i], true); for (let i = 0; i < 4; i++) D.setInt16(o + 12 + i * 2, Math.max(-1, Math.min(1, p[3 + i])) * 32767, true); o += 20; }
  for (let i = 0; i < 6; i++) D.setUint8(68 + i, Math.max(0, Math.min(1, f?.[i] || 0)) * 255);
  D.setUint8(74, Math.max(0, Math.min(1, mouth || 0)) * 255); D.setUint8(75, mood | 0); return b;
}
const SN = 29; // floats per snapshot
function unpack(D, out) {
  let o = 8, k = 0; for (let p = 0; p < 3; p++) { for (let i = 0; i < 3; i++) { const v = D.getFloat32(o + i * 4, true); if (!(Math.abs(v) < 2000)) return false; out[k++] = v; } for (let i = 0; i < 4; i++) out[k++] = D.getInt16(o + 12 + i * 2, true) / 32767; o += 20; }
  for (let i = 0; i < 6; i++) out[k++] = D.getUint8(68 + i) / 255; out[k++] = D.getUint8(74) / 255; out[k] = D.getUint8(75); return true;
}
class Track { // jitter buffer, interpolates DELAY ms behind
  constructor() { this.t = new Float64Array(16); this.d = Array.from({ length: 16 }, () => new Float32Array(SN)); this.n = 0; this.off = null; this.seq = -1; this.last = 0; this.o = new Float32Array(SN); }
  push(buf) {
    const D = new DataView(buf), seq = D.getUint16(2, true); if (this.seq >= 0 && now() - this.last < 2000 && ((seq - this.seq) & 65535) > 32768) return;
    const i = this.n % 16; const ts = D.getFloat32(4, true); if (!Number.isFinite(ts) || !unpack(D, this.d[i])) return;
    const off = now() - ts; if (this.off === null || Math.abs(off - this.off) > 1500) { this.off = off; this.n = i; } else this.off = off < this.off ? off : this.off + (off - this.off) * 0.01;
    this.t[i] = ts; this.n++; this.seq = seq; this.last = now();
  }
  sample() {
    if (!this.n) return null; const T = now() - this.off - DELAY; let a = -1, b = -1;
    for (let k = 0; k < Math.min(this.n, 16); k++) { const i = (this.n - 1 - k) % 16; if (this.t[i] <= T) { a = i; break; } b = i; }
    if (a < 0) a = b; if (b < 0) b = a; const A = this.d[a], B = this.d[b], O = this.o, u = a === b ? 0 : (T - this.t[a]) / Math.max(1, this.t[b] - this.t[a]);
    for (let i = 0; i < SN; i++) O[i] = A[i] + (B[i] - A[i]) * u; O[28] = A[28];
    for (const q of [3, 10, 17]) { let d = 0, l = 0; for (let i = 0; i < 4; i++) d += A[q + i] * B[q + i]; if (d < 0) for (let i = 0; i < 4; i++) O[q + i] = A[q + i] + (-B[q + i] - A[q + i]) * u; for (let i = 0; i < 4; i++) l += O[q + i] ** 2; l = Math.sqrt(l) || 1; for (let i = 0; i < 4; i++) O[q + i] /= l; }
    return O;
  }
}
function fillPose(O, out) {
  const parts = [out.head, out.left, out.right];
  for (let p = 0; p < 3; p++) { const k = p * 7; parts[p].pos.set(O[k], O[k + 1], O[k + 2]); parts[p].quat.set(O[k + 3], O[k + 4], O[k + 5], O[k + 6]); }
  const f = out.fingers || (out.fingers = { left: {}, right: {} }); f.left.index = O[21]; f.left.grip = O[22]; f.left.thumb = O[23]; f.right.index = O[24]; f.right.grip = O[25]; f.right.thumb = O[26]; out.mouth = O[27]; out.state = O[28];
}

export function createNet({ getProfile, Peer: PeerClass = null, storageKey = 'gutswing-id', banUrl = new URL('../../../bans.json', import.meta.url).href } = {}) {
  const L = {}; const emit = (e, ...a) => { for (const f of L[e] || []) try { f(...a); } catch (err) { console.error(err); } };
  let me = null, mePeer = null, room = null, seq = 0, joinN = 0, bans = [], lastWorld = null, npcSeq = 0, npcMetaKey = '', merging = false;
  const peers = new Map(), tracks = new Map(), npcs = new Map(), npcTracks = new Map();
  const prof = () => { const p = getProfile?.() || {}; return { name: cleanName(p.name), color: cleanColor(p.color) }; };
  const banOf = (id) => bans.find((b) => typeof b?.id === 'string' && b.id.length >= 8 && id.startsWith(b.id.toLowerCase()) && (!b.until || Date.parse(b.until) > Date.now()));
  const status = (t) => emit('status', t);
  async function loadBans() {
    if (!banUrl) return; try { const r = await fetch(banUrl + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (Array.isArray(j.bans)) bans = j.bans; } } catch (_) { return; }
    if (!me || !room) return; const b = banOf(me.id); if (b) { api.leave(); emit('kicked', 'BANNED' + (b.reason ? ': ' + b.reason : '')); return; }
    if (room.host) for (const m of [...room.members.values()]) { const x = banOf(m.id); if (x) boot(m, 'BANNED' + (x.reason ? ': ' + x.reason : '')); }
  }
  setInterval(loadBans, 120000);

  const newPeer = (id) => new PeerClass(id, { debug: 0, pingInterval: 3000, config: { iceServers: ICE, sdpSemantics: 'unified-plan' } });
  const waitPeer = (p, ms = 7000) => new Promise((res) => { let d = 0; const fin = (v) => { if (!d) { d = 1; clearTimeout(t); res(v); } }; const t = setTimeout(() => fin('timeout'), ms); p.on('open', () => fin('ok')); p.on('error', (e) => fin(e?.type || 'error')); });
  function keepUp(p, alive) { let n = 0; const go = () => { if (p.destroyed || !alive()) return; if (!p.disconnected) { n = 0; return; } try { p.reconnect(); } catch (_) {} setTimeout(go, Math.min(8000, 700 * 2 ** n++)); }; p.on('disconnected', () => setTimeout(go, 200)); }
  async function getMe() {
    if (!PeerClass) PeerClass = await loadPeer(); if (!me) me = await loadIdentity(storageKey); api.myId = me.id;
    if (mePeer && !mePeer.destroyed) { if (mePeer.disconnected) try { mePeer.reconnect(); } catch (_) {} return mePeer; }
    const id = PREFIX + 'p-' + me.id.slice(0, 10) + nonce().slice(0, 10); const p = newPeer(id); const r = await waitPeer(p);
    if (r !== 'ok') { try { p.destroy(); } catch (_) {} throw new Error(r); }
    mePeer = p; keepUp(p, () => mePeer === p); p.on('connection', (c) => incoming(c)); return p;
  }
  function wrap(conn) {
    const K = { conn, u: null, last: now(), closed: false, onMsg: null, onBin: null, onClose: null, rate: 0, rateT: now(), peer: conn.peer };
    K.close = () => { if (K.closed) return; K.closed = true; try { K.u?.close(); } catch (_) {} try { conn.close(); } catch (_) {} K.onClose?.(); };
    const over = () => { const t = now(); if (t - K.rateT > 1000) { K.rateT = t; K.rate = 0; } return ++K.rate > 600; };
    conn.on('data', (m) => { K.last = now(); if (K.closed || !m || typeof m !== 'object' || over()) return; if (m.t === 'pb') { if (isHex(m.b, PKT * 2)) K.onBin?.(unhex(m.b).buffer); return; } K.onMsg?.(m); });
    conn.on('close', K.close); conn.on('error', () => {});
    const setU = () => { const pc = conn.peerConnection; if (K.u || K.closed || !pc?.createDataChannel) return; try { const u = pc.createDataChannel('u', { negotiated: true, id: U_ID, ordered: false, maxRetransmits: 0 }); u.binaryType = 'arraybuffer'; u.onmessage = (e) => { K.last = now(); if (!K.closed && e.data instanceof ArrayBuffer && e.data.byteLength === PKT && !over()) K.onBin?.(e.data); }; u.onclose = () => { if (K.u === u) K.u = null; }; K.u = u; } catch (_) {} };
    if (conn.open) setU(); else conn.on('open', setU);
    K.send = (m) => { if (!K.closed && conn.open) try { conn.send(m); } catch (_) {} };
    K.sendU = (b) => { if (K.closed) return; if (K.u?.readyState === 'open') { if (K.u.bufferedAmount < 24000) try { K.u.send(b); } catch (_) {} } else if (conn.open && (conn.dataChannel?.bufferedAmount || 0) < 65536) K.send({ t: 'pb', b: hex(b) }); };
    return K;
  }
  const connect = (p, id, ms = 5000) => new Promise((res) => {
    let d = 0, c = null; const fin = (v) => { if (d) return; d = 1; clearTimeout(t); p.off?.('error', bad); if (!v && c) try { c.close(); } catch (_) {} res(v); };
    const bad = (e) => { if (e?.type === 'peer-unavailable' && String(e.message || id).includes(id)) fin(null); }; const t = setTimeout(() => fin(null), ms); p.on('error', bad);
    try { c = p.connect(id, { serialization: 'json', reliable: true, label: 'r' }); } catch (_) {} if (!c) return fin(null); c.on('open', () => fin(wrap(c))); c.on('error', () => fin(null));
  });
  const ask = (K, m, types, ms = 5000) => new Promise((res) => { let d = 0; const fin = (v) => { if (d) return; d = 1; clearTimeout(t); K.onMsg = null; K.onClose = null; res(v); }; const t = setTimeout(() => fin(null), ms); K.onMsg = (x) => { if (types.includes(x.t)) fin(x); }; K.onClose = () => fin(null); K.send(m); });

  /* ---------- shared bookkeeping ---------- */
  function addPeer(e) {
    const had = peers.has(e.id), p = peers.get(e.id) || { id: e.id, lastSeen: now() }, name = cleanName(e.name), peer = typeof e.peer === 'string' && e.peer ? e.peer.slice(0, 80) : null, moved = !had || p.name !== name || p.peer !== peer;
    p.name = name; p.color = cleanColor(e.color); p.slot = e.slot; p.peer = peer; peers.set(e.id, p); if (!tracks.has(e.id)) tracks.set(e.id, new Track()); if (!had) emit('join', p); if (moved) emit('roster');
  }
  function dropPeer(id) { const p = peers.get(id); if (!p) return; peers.delete(id); tracks.delete(id); emit('leave', p); emit('roster'); }
  function clearNpcs() { npcs.clear(); npcTracks.clear(); npcMetaKey = ''; }
  function goOffline(keep) { room = null; api.state = keep || 'offline'; api.room = null; api.isHost = true; for (const id of [...peers.keys()]) dropPeer(id); clearNpcs(); }

  /* ---------- host ---------- */
  function incoming(conn) { const K = wrap(conn); if (room?.host) accept(K); else { K.onMsg = (m) => { if (room?.host) { accept(K); K.onMsg(m); } else if (m.t === 'hello') { K.send({ t: 'notyet' }); setTimeout(K.close, 300); } }; } }
  const roster = () => [{ id: me.id, slot: room.slot, peer: mePeer.id, ...prof() }, ...[...room.members.values()].map((m) => ({ id: m.id, slot: m.slot, peer: m.peer, name: m.name, color: m.color }))];
  const tellRoster = () => { const r = { t: 'roster', list: roster(), host: me.id }; for (const m of room.members.values()) m.K.send(r); };
  function boot(m, why) { room.blocked.add(m.id); m.K.send({ t: 'kick', why }); remove(m); }
  function remove(m) { if (!room?.host || room.members.get(m.id) !== m) return; room.members.delete(m.id); m.K.onClose = null; setTimeout(m.K.close, 250); dropPeer(m.id); tellRoster(); }
  function accept(K) {
    let mem = null, hi = null, ch = null, busy = false; const mine = room; const kill = setTimeout(() => { if (!mem) K.close(); }, 9000);
    K.onClose = () => { clearTimeout(kill); if (mem) remove(mem); };
    K.onMsg = async (m) => {
      if (room !== mine) { K.close(); return; }
      if (mem) {
        if (m.t === 'ev' && typeof m.ty === 'string') emit('event', m.ty, m.d, mem.id); else if (m.t === 'bye') remove(mem);
        else if (m.t === 'me') { mem.name = cleanName(m.name); mem.color = cleanColor(m.color); addPeer(mem); tellRoster(); } return;
      }
      if (busy) return;
      if (m.t === 'hello' && !hi) { if (room.members.size >= MAX - 1) { K.send({ t: 'full' }); setTimeout(K.close, 300); return; } if (!isHex(m.pub, 130) || !isHex(m.n, 64)) return K.close(); hi = m; ch = nonce(); busy = true; const sig = await me.sign('host' + m.n + room.id); busy = false; K.send({ t: 'prove', n: ch, pub: me.pubHex, sig }); return; }
      if (m.t === 'proof' && hi) {
        busy = true; const ok = await verify(hi.pub, m.sig, 'join' + ch + mine.id); const id = ok ? await pidOf(hi.pub) : ''; busy = false;
        if (room !== mine || !ok || id === me.id) { K.send({ t: 'kick', why: ok ? 'YOU ARE ALREADY IN THIS ROOM' : 'ID CHECK FAILED' }); setTimeout(K.close, 300); return; }
        const b = banOf(id); if (b || room.blocked.has(id)) { K.send({ t: 'kick', why: b ? 'BANNED' + (b.reason ? ': ' + b.reason : '') : 'KICKED BY HOST' }); setTimeout(K.close, 300); return; }
        const old = room.members.get(id); if (old) { room.members.delete(id); old.K.onClose = null; old.K.close(); }
        if (room.members.size >= MAX - 1) { K.send({ t: 'full' }); setTimeout(K.close, 300); return; }
        const used = new Set([room.slot, ...[...room.members.values()].map((x) => x.slot)]); let slot = 0; while (used.has(slot)) slot++;
        mem = { id, slot, K, peer: String(K.peer || hi.peer).slice(0, 80), name: cleanName(hi.name), color: cleanColor(hi.color) }; room.members.set(id, mem);
        K.send({ t: 'welcome', slot, list: roster(), host: me.id, world: lastWorld, npcs: [...npcs.values()] }); addPeer(mem); tellRoster();
      }
    };
    K.onBin = (b) => { if (!mem || room !== mine) return; const D = new DataView(b); if (D.getUint8(0) !== 1) return; D.setUint8(1, mem.slot); tracks.get(mem.id)?.push(b); const p = peers.get(mem.id); if (p) p.lastSeen = now(); for (const x of room.members.values()) if (x !== mem) x.K.sendU(b); };
  }
  function becomeHost(info, claim, slot = 0) {
    room = { host: true, id: info.id, code: info.code || null, shard: info.shard || 0, members: new Map(), blocked: new Set(), slot, claim: null, t0: now() };
    api.state = 'online'; api.isHost = true; api.room = { code: room.code, private: !!room.code }; const R = room;
    const take = (p) => { R.claim = p; keepUp(p, () => R.claim === p && room === R); p.on('connection', (c) => { if (room === R) accept(wrap(c)); else c.close(); }); };
    if (claim) take(claim); else (async () => { for (let i = 0; i < 60 && room === R && !R.claim; i++) { const p = newPeer(R.id); const r = await waitPeer(p); if (room !== R) { p.destroy(); return; } if (r === 'ok') { take(p); return; } p.destroy(); await sleep(1500); } })();
  }
  /* ---------- client ---------- */
  async function helloTo(K, info) {
    const n = nonce(), p = prof(); const a = await ask(K, { t: 'hello', pub: me.pubHex, n, peer: mePeer.id, ...p }, ['prove', 'full', 'notyet', 'kick']);
    if (a?.t !== 'prove') { K.close(); return a?.t === 'kick' ? { kick: a.why } : { err: a?.t || 'gone' }; }
    if (!(await verify(a.pub, a.sig, 'host' + n + info.id)) || banOf(await pidOf(a.pub))) { K.close(); return { err: 'badhost' }; }
    const w = await ask(K, { t: 'proof', sig: await me.sign('join' + a.n + info.id) }, ['welcome', 'full', 'kick']);
    if (w?.t !== 'welcome') { K.close(); return w?.t === 'kick' ? { kick: w.why } : { err: w?.t || 'gone' }; } return { w, K };
  }
  function becomeClient({ w, K }, info) {
    room = { host: false, id: info.id, code: info.code || null, shard: info.shard || 0, K, slot: w.slot | 0, list: [], hostId: w.host }; const R = room;
    api.state = 'online'; api.isHost = false; api.room = { code: R.code, private: !!R.code }; clearNpcs();
    const setList = (l, host) => { if (!Array.isArray(l)) return; R.list = l.slice(0, MAX).filter((e) => e && isHex(e.id, 24)); R.hostId = host; const ids = new Set(R.list.map((e) => e.id)); for (const id of [...peers.keys()]) if (!ids.has(id)) dropPeer(id); for (const e of R.list) if (e.id === me.id) R.slot = e.slot; else addPeer(e); };
    const setNpcs = (l) => { if (!Array.isArray(l)) return; npcs.clear(); for (const n of l.slice(0, 16)) if (n && typeof n.id === 'string') { npcs.set(n.id, n); if (!npcTracks.has(n.id)) npcTracks.set(n.id, new Track()); } for (const k of [...npcTracks.keys()]) if (!npcs.has(k)) npcTracks.delete(k); R.npcList = [...npcs.values()]; };
    K.onMsg = (m) => { if (room !== R) return; if (m.t === 'roster') setList(m.list, m.host); else if (m.t === 'ev') emit('event', m.ty, m.d, m.from || R.hostId); else if (m.t === 'w') { lastWorld = m.w; emit('world', m.w); } else if (m.t === 'npc') setNpcs(m.list); else if (m.t === 'kick') { R.over = true; goOffline(); K.close(); emit('host', true, null); emit('kicked', String(m.why || 'KICKED').slice(0, 80)); } };
    K.onBin = (b) => { const D = new DataView(b), ty = D.getUint8(0), s = D.getUint8(1); if (ty === 1) { const e = R.list.find((x) => x.slot === s); if (e && e.id !== me.id) { tracks.get(e.id)?.push(b); const p = peers.get(e.id); if (p) p.lastSeen = now(); } } else if (ty === 2) { const n = R.npcList?.[s]; if (n) npcTracks.get(n.id)?.push(b); } };
    K.onClose = () => { if (room === R && !R.over) migrate(R); };
    setList(w.list, w.host); setNpcs(w.npcs || []); emit('host', false, w.world || null); if (w.world) { lastWorld = w.world; emit('world', w.world); }
  }
  async function migrate(R) {
    const left = R.list.filter((e) => e.id !== R.hostId); const my = ++joinN; dropPeer(R.hostId); status('HOST LEFT, FINDING A NEW ONE'); api.state = 'connecting'; room = null;
    for (let i = 0; i < left.length; i++) {
      const nx = left[i];
      if (nx.id === me.id) { becomeHost(R, null, R.slot); for (const id of [...peers.keys()]) dropPeer(id); emit('host', true, lastWorld); status(R.code ? 'YOU ARE NOW HOST OF ' + R.code : 'YOU ARE NOW HOST'); return; }
      for (let k = 0; k < 3; k++) { await sleep(500 + k * 700); if (my !== joinN) return; const K = await connect(mePeer, nx.peer, 3500); if (my !== joinN) { K?.close(); return; } if (K) { const r = await helloTo(K, R); if (my !== joinN) { r.K?.close(); return; } if (r.w) { becomeClient(r, R); status('RECONNECTED'); return; } } }
    }
    goOffline(); emit('host', true, lastWorld); status('LOST THE ROOM');
  }
  /* ---------- joining ---------- */
  async function tryRoom(info, my, onlyJoin) { // -> true joined/hosting, 'full', 'kick', false
    if (!onlyJoin) { const p = newPeer(info.id); const r = await waitPeer(p); if (my !== joinN) { p.destroy(); return true; } if (r === 'ok') { becomeHost(info, p); emit('host', true, null); return true; } p.destroy(); if (r !== 'unavailable-id') return 'net'; }
    const K = await connect(mePeer, info.id); if (my !== joinN) { K?.close(); return true; } if (!K) return false; const r = await helloTo(K, info); if (my !== joinN) { r.K?.close(); return true; }
    if (r.kick) { emit('kicked', String(r.kick).slice(0, 80)); return 'kick'; } if (r.w) { if (onlyJoin) closeRoom(); becomeClient(r, info); return true; } return r.err === 'full' ? 'full' : false;
  }
  function closeRoom() { const R = room; if (!R) return; room = null; if (R.host) { for (const m of R.members.values()) { m.K.onClose = null; setTimeout(m.K.close, 60); } R.members.clear(); const c = R.claim; R.claim = null; if (c) setTimeout(() => c.destroy(), 80); } else { R.K.send({ t: 'bye' }); R.K.onClose = null; setTimeout(R.K.close, 80); } for (const id of [...peers.keys()]) dropPeer(id); clearNpcs(); }
  async function begin(text) { const my = ++joinN; closeRoom(); lastWorld = null; api.state = 'connecting'; api.room = null; status(text); await Promise.all([getMe(), loadBans()]); const b = banOf(me.id); if (b) { goOffline(); emit('kicked', 'BANNED' + (b.reason ? ': ' + b.reason : '')); return 0; } return my === joinN ? my : 0; }
  const fail = (t) => { goOffline(); emit('host', true, null); status(t); return false; };
  const pub = (n) => ({ id: PREFIX + 'pub-' + n, shard: n });
  const api = {
    state: 'offline', isHost: true, room: null, myId: null, peers, npcs, cleanCode, randomCode,
    async init() { if (!me) me = await loadIdentity(storageKey); api.myId = me.id; await loadBans(); return me.id; },
    async joinPublic() { let my; try { my = await begin('FINDING A ROOM'); } catch (_) { return fail("CAN'T REACH THE SERVER. PLAYING OFFLINE."); } if (!my) return false; for (let n = 1; n <= SHARDS; n++) { const r = await tryRoom(pub(n), my); if (my !== joinN) return false; if (r === 'kick') { goOffline(); return false; } if (r === true) { status('PUBLIC ROOM ' + n); return true; } if (r === 'net') return fail("CAN'T REACH THE SERVER. PLAYING OFFLINE."); } return fail('ALL ROOMS FULL. PLAYING OFFLINE.'); },
    async joinPrivate(code) { code = cleanCode(code); if (!code) { status("THAT CODE ISN'T ALLOWED. PICK ANOTHER."); return false; } let my; try { my = await begin('JOINING ' + code); } catch (_) { return fail("CAN'T REACH THE SERVER."); } if (!my) return false; const info = { id: PREFIX + 'x-' + code, code }; for (let i = 0; i < 6; i++) { const r = await tryRoom(info, my); if (my !== joinN) return false; if (r === 'kick') { goOffline(); return false; } if (r === 'full') return fail('ROOM FULL, 10 OF 10.'); if (r === true) { status('ROOM ' + code); return true; } await sleep(1200); } return fail("COULDN'T JOIN " + code + '. TRY AGAIN.'); },
    leave() { joinN++; closeRoom(); goOffline(); lastWorld = null; emit('host', true, null); status('OFFLINE'); },
    updateProfile() { if (!room) return; if (room.host) tellRoster(); else room.K.send({ t: 'me', ...prof() }); },
    sendPose(p) { if (!room || !peers.size) return; const b = packPose(1, room.slot, ++seq, now(), p.h, p.l, p.r, p.f, p.m, p.s); if (room.host) for (const m of room.members.values()) m.K.sendU(b); else room.K.sendU(b); },
    getPose(id, out) { const O = tracks.get(id)?.sample(); if (!O) return false; fillPose(O, out); return true; },
    sendEvent(ty, d, to) { if (!room) return; if (!room.host) { room.K.send({ t: 'ev', ty, d }); return; } const m = { t: 'ev', ty, d }; if (to) room.members.get(to)?.K.send(m); else for (const x of room.members.values()) x.K.send(m); },
    setWorldState(w) { lastWorld = w; if (room?.host) for (const m of room.members.values()) m.K.send({ t: 'w', w }); },
    setNpcPoses(list) {
      if (!room?.host) return; list = list.slice(0, 16); const key = JSON.stringify(list.map((n) => [n.id, n.kind, n.mk, n.name, n.color]));
      if (key !== npcMetaKey) { npcMetaKey = key; npcs.clear(); for (const n of list) npcs.set(n.id, { id: n.id, kind: n.kind, mk: n.mk || null, name: n.name, color: n.color }); for (const m of room.members.values()) m.K.send({ t: 'npc', list: [...npcs.values()] }); }
      if (!room.members.size) return; npcSeq++; const q = (a) => [a.pos.x, a.pos.y, a.pos.z, a.quat.x, a.quat.y, a.quat.z, a.quat.w];
      list.forEach((n, i) => { const p = n.pose, f = p.fingers, b = packPose(2, i, npcSeq, now(), q(p.head), q(p.left), q(p.right), f ? [f.left.index, f.left.grip, f.left.thumb, f.right.index, f.right.grip, f.right.thumb] : null, p.mouth, p.state); for (const m of room.members.values()) m.K.sendU(b); });
    },
    getNpc(id, out) { const n = npcs.get(id), O = npcTracks.get(id)?.sample(); if (!n || !O) return false; fillPose(O, out); return true; },
    voicePeer() { return mePeer && !mePeer.destroyed ? mePeer : null; }, // the personal Peer: media calls go peer to peer, not through the host
    peerIdOf(id) { if (me && id === me.id) return mePeer && !mePeer.destroyed ? mePeer.id : null; return peers.get(id)?.peer || null; },
    kick(id) { const m = room?.host && room.members.get(id); if (m) boot(m, 'KICKED BY HOST'); },
    players() { const a = me ? [{ id: me.id, shortId: me.id.slice(0, 8).toUpperCase(), name: prof().name, isHost: !room || room.host, isMe: true }] : []; for (const p of peers.values()) a.push({ id: p.id, shortId: p.id.slice(0, 8).toUpperCase(), name: p.name, isHost: !!room && !room.host && room.hostId === p.id, isMe: false }); return a; },
    on(e, f) { (L[e] || (L[e] = [])).push(f); return () => { L[e] = L[e].filter((x) => x !== f); }; },
  };
  setInterval(() => {
    const R = room; if (!R) return; const t = now();
    if (R.host) { for (const m of [...R.members.values()]) if (t - m.K.last > DEAD_MS) remove(m); else m.K.send({ t: 'hb' });
      if (!R.code && R.shard > 1 && !R.members.size && !merging && t - R.t0 > 20000) { R.t0 = t; merging = true; const my = joinN; (async () => { for (let n = 1; n < R.shard && room === R && !R.members.size && my === joinN; n++) if ((await tryRoom(pub(n), my, true)) === true) break; merging = false; })(); }
    } else if (t - R.K.last > DEAD_MS) R.K.close(); else R.K.send({ t: 'hb' });
  }, HB_MS);
  addEventListener('pagehide', () => { closeRoom(); try { mePeer?.destroy(); } catch (_) {} });
  return api;
}
