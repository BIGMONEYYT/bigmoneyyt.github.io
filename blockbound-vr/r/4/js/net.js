// net.js - BLOCKBOUND multiplayer (update 3, colours update 4): world codes with friends, no public lobbies.
// Peer-to-peer star like GUTSWING's net.js (same author, proven in headsets): whoever holds the room peer id
// 'blockbound-1-<CODE>' on the public PeerJS server is the host and relays everything; up to 8 players.
// Identity: each device makes a signing key once; player id = hash of its public key, proven on every join.
// If the host leaves, the next player on the roster takes over within a few seconds (the others reconnect to that
// player's personal peer, and it claims the room id again for late joiners).
//
//   const net = createNet({ getProfile: () => ({ name, scale, colour }) })   colour '#rrggbb' (cleanColour)
//   await net.join(code) -> true when online (hosting or joined), false when it failed (net.error says why)
//   net.leave()
//   net.state            'offline' | 'connecting' | 'online'
//   net.isHost           true while hosting, and while offline (your world is yours); false as a guest
//   net.code             the code joined / being joined, or null
//   net.me               { id, name } (id is null until the first join or net.init())
//   net.peers            Map id -> { id, name, scale, colour } of the OTHER players in the room
//   net.hostId           id of the room's host (me while hosting or offline)
//   net.error / net.note last failure text ('' when none) / last status text, both short and upper case
//   net.on(type, fn)     -> unsubscribe. Types:
//       'roster'  (list)             list = every player in the room, me included: [{ id, name, scale, colour, host, me }]
//                                    Fires on every player when anyone's name / scale / colour changes.
//       'state'   (state, note)
//       'message' (type, data, fromId)
//       'host'    (isHost)           whenever the host is (re)decided: after a join, a host change, or leaving.
//                                    World sync should (re)start its exchange here.
//   net.send(type, data, toId?)      reliable, ordered JSON; relayed by the host; toId omitted = every other player.
//                                    Any size (big messages are split and joined again). Never delivered to yourself.
//   net.backlog()                    bytes still waiting in the reliable channels (pace bulk transfers on it)
//   net.sendPose(pose)               call every frame; sent unreliable at ~20 Hz as 80 bytes binary.
//       pose = { head: { pos, quat }, left: { pos, quat }, right: { pos, quat },           world space
//                fingers: { left: { index, grip, thumb }, right: { ... } }, scale }    (remote.js capturePose fills it)
//   net.poseOf(id)                   -> interpolated pose (same shape, plus age ms; reused object) or null if none
//                                       has arrived in the last 3 s
//   net.updateProfile()              re-send name / scale / colour after they change (reaches everyone live)
//   net.voicePeer(), net.peerIdOf(id), net.myId    for voice.js
//   net.dispose()                    stop timers (tests)
// Exports: createNet, autoName, cleanName, cleanCode, cleanColour, DEFAULT_COLOUR, randomCode, CODE_CHARS, packPose, unpackPose.
// Older clients (no colour in their hello / roster / 'me') are fine: their colour reads as DEFAULT_COLOUR.
// Nothing here throws into the game: a missing PeerJS / WebRTC / crypto leaves the state 'offline' with net.error set.
const VERSION = 1, PREFIX = 'blockbound-' + VERSION + '-', MAX = 8;
const HB_MS = 1000, DEAD_MS = 5000, DELAY = 100, STALE_MS = 3000, POSE_MS = 50, U_ID = 37, PKT = 80;
const PIECE = 6000, RATE = 4000; // characters per piece of a big message (PeerJS drops JSON >= 16300 bytes); messages/s per link
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];
const now = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => { const o = new Uint8Array(s.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
const isHex = (s, max) => typeof s === 'string' && s.length <= max && s.length % 2 === 0 && /^[0-9a-f]+$/.test(s);
const rand32 = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0]; } catch (_) { return (Math.random() * 4294967296) >>> 0; } };
const nonce = () => { try { return hex(crypto.getRandomValues(new Uint8Array(16))); } catch (_) { let s = ''; for (let i = 0; i < 4; i++) s += rand32().toString(16).padStart(8, '0'); return s; } };
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const BAD = /n[i1]gg|f[a4]gg|r[a4]p[i1e]|h[i1]tler|n[a4]z[i1]|cunt|ch[i1]nk|k[i1]ke|tr[a4]nny|ret[a4]rd|p[e3]do/i;

export function cleanName(s) {
  s = String(s || '').replace(/[^\w .-]/g, '').trim().slice(0, 16);
  return !s || BAD.test(s.replace(/[ ._-]/g, '')) ? autoName() : s;
}
// First-visit name: no typing needed to play.
export function autoName() { return 'APE' + String(rand32() % 10000).padStart(4, '0'); }
// 4..8 characters from CODE_CHARS (what the keypad offers); spaces and dashes are ignored, lower case is fine.
export function cleanCode(c) {
  c = String(c ?? '').toUpperCase().replace(/[\s_-]/g, '');
  if (c.length < 4 || c.length > 8) return null;
  for (const ch of c) if (!CODE_CHARS.includes(ch)) return null;
  return BAD.test(c) ? null : c;
}
export function randomCode(n = 6) { let c; do { c = ''; for (let i = 0; i < n; i++) c += CODE_CHARS[rand32() % CODE_CHARS.length]; } while (!cleanCode(c)); return c; }
export const DEFAULT_COLOUR = '#7a4a2a';
// '#rgb' or '#rrggbb' (any case, spaces around ignored) -> '#rrggbb' lower case; anything else -> DEFAULT_COLOUR.
export function cleanColour(c) {
  if (typeof c !== 'string') return DEFAULT_COLOUR; c = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return DEFAULT_COLOUR;
}
const cleanScale = (s) => { s = +s; return s >= 0.5 && s <= 3 ? Math.round(s * 1000) / 1000 : 1.8; };

async function pidOf(pubHex) { return hex(await crypto.subtle.digest('SHA-256', unhex(pubHex))).slice(0, 24); }
async function loadIdentity(key) {
  if (!globalThis.crypto?.subtle) throw new Error('NEEDS A SECURE (HTTPS) PAGE');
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
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  if (typeof document === 'undefined') return Promise.reject(new Error('no network library'));
  return peerLib || (peerLib = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = () => (globalThis.Peer ? res(globalThis.Peer) : (peerLib = null, rej(new Error('no network library'))));
    s.onerror = () => { peerLib = null; rej(new Error('no network library')); }; document.head.appendChild(s);
  }));
}

/* ---------- binary poses: [type u8][slot u8][seq u16][ts f32][3 x (pos f32x3, quat i16x4)][6 finger u8][scale u16][height u16 mm][pad] ---------- */
const SN = 29; // floats per snapshot: 3 x 7, 6 fingers, scale, head height above the rig floor (0 = not sent)
const _pq = [[0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 1]];
function partOf(p, a) { const P = p?.pos, Q = p?.quat; a[0] = +P?.x || 0; a[1] = +P?.y || 0; a[2] = +P?.z || 0; a[3] = +Q?.x || 0; a[4] = +Q?.y || 0; a[5] = +Q?.z || 0; a[6] = Q && Number.isFinite(+Q.w) ? +Q.w : 1; return a; }
export function packPose(slot, seq, ts, pose) {
  const b = new ArrayBuffer(PKT), D = new DataView(b); D.setUint8(0, 1); D.setUint8(1, slot); D.setUint16(2, seq & 65535, true); D.setFloat32(4, ts, true);
  const parts = [partOf(pose.head, _pq[0]), partOf(pose.left, _pq[1]), partOf(pose.right, _pq[2])];
  let o = 8; for (const p of parts) { for (let i = 0; i < 3; i++) D.setFloat32(o + i * 4, p[i], true); for (let i = 0; i < 4; i++) D.setInt16(o + 12 + i * 2, Math.round(Math.max(-1, Math.min(1, p[3 + i])) * 32767), true); o += 20; }
  const f = pose.fingers || {}, fl = [f.left?.index, f.left?.grip, f.left?.thumb, f.right?.index, f.right?.grip, f.right?.thumb];
  for (let i = 0; i < 6; i++) D.setUint8(68 + i, Math.round(Math.max(0, Math.min(1, +fl[i] || 0)) * 255));
  D.setUint16(74, Math.round(cleanScale(pose.scale) * 1000), true);
  const h = +pose.height; D.setUint16(76, Number.isFinite(h) && h > 0 ? Math.min(65535, Math.round(h * 1000)) : 0, true); return b;
}
// -> false when the packet is not a sane pose
export function unpackPose(D, out) {
  let o = 8, k = 0; for (let p = 0; p < 3; p++) { for (let i = 0; i < 3; i++) { const v = D.getFloat32(o + i * 4, true); if (!(Math.abs(v) < 100000)) return false; out[k++] = v; } for (let i = 0; i < 4; i++) out[k++] = D.getInt16(o + 12 + i * 2, true) / 32767; o += 20; }
  for (let i = 0; i < 6; i++) out[k++] = D.getUint8(68 + i) / 255; out[k++] = cleanScale(D.getUint16(74, true) / 1000); out[k] = D.getUint16(76, true) / 1000; return true;
}
class Track { // jitter buffer, interpolates DELAY ms behind the newest packet's clock
  constructor() { this.t = new Float64Array(16); this.d = Array.from({ length: 16 }, () => new Float32Array(SN)); this.n = 0; this.off = null; this.seq = -1; this.last = 0; this.o = new Float32Array(SN); }
  push(buf) {
    const D = new DataView(buf), seq = D.getUint16(2, true); if (this.seq >= 0 && now() - this.last < 2000 && ((seq - this.seq) & 65535) > 32768) return; // old, out of order
    const i = this.n % 16; const ts = D.getFloat32(4, true); if (!Number.isFinite(ts) || !unpackPose(D, this.d[i])) return;
    const off = now() - ts; if (this.off === null || Math.abs(off - this.off) > 1500) { this.off = off; this.n = i; } else this.off = off < this.off ? off : this.off + (off - this.off) * 0.01;
    this.t[i] = ts; this.n++; this.seq = seq; this.last = now();
  }
  sample() {
    if (!this.n) return null; const T = now() - this.off - DELAY; let a = -1, b = -1;
    for (let k = 0; k < Math.min(this.n, 16); k++) { const i = (this.n - 1 - k) % 16; if (this.t[i] <= T) { a = i; break; } b = i; }
    if (a < 0) a = b; if (b < 0) b = a; const A = this.d[a], B = this.d[b], O = this.o, u = a === b ? 0 : Math.max(0, Math.min(1, (T - this.t[a]) / Math.max(1, this.t[b] - this.t[a])));
    for (let i = 0; i < SN; i++) O[i] = A[i] + (B[i] - A[i]) * u;
    for (const q of [3, 10, 17]) { let d = 0, l = 0; for (let i = 0; i < 4; i++) d += A[q + i] * B[q + i]; if (d < 0) for (let i = 0; i < 4; i++) O[q + i] = A[q + i] + (-B[q + i] - A[q + i]) * u; for (let i = 0; i < 4; i++) l += O[q + i] ** 2; l = Math.sqrt(l) || 1; for (let i = 0; i < 4; i++) O[q + i] /= l; }
    return O;
  }
}
const v3 = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } });
const q4 = () => ({ x: 0, y: 0, z: 0, w: 1, set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; } });
const newPose = () => ({ head: { pos: v3(), quat: q4() }, left: { pos: v3(), quat: q4() }, right: { pos: v3(), quat: q4() }, fingers: { left: { index: 0, grip: 0, thumb: 0 }, right: { index: 0, grip: 0, thumb: 0 } }, scale: 1.8, age: 0 });
function fillPose(O, out) {
  const parts = [out.head, out.left, out.right];
  for (let p = 0; p < 3; p++) { const k = p * 7; parts[p].pos.set(O[k], O[k + 1], O[k + 2]); parts[p].quat.set(O[k + 3], O[k + 4], O[k + 5], O[k + 6]); }
  const f = out.fingers; f.left.index = O[21]; f.left.grip = O[22]; f.left.thumb = O[23]; f.right.index = O[24]; f.right.grip = O[25]; f.right.thumb = O[26]; out.scale = O[27]; out.height = O[28] > 0.01 ? O[28] : undefined;
  return out;
}

export function createNet({ getProfile, Peer: PeerClass = null, storageKey = 'blockbound.id.v1', server = null } = {}) {
  const L = {}; const emit = (e, ...a) => { for (const f of (L[e] || []).slice()) try { f(...a); } catch (err) { console.error(err); } };
  let me = null, mePeer = null, room = null, seq = 0, joinN = 0, poseT = -1e9, disposed = false;
  const peers = new Map(), tracks = new Map(), poses = new Map();
  const prof = () => { let p = {}; try { p = getProfile?.() || {}; } catch (_) {} return { name: p.name ? cleanName(p.name) : (api.me.name || (api.me.name = autoName())), scale: cleanScale(p.scale), colour: cleanColour(p.colour) }; };
  const setState = (s, note) => { const was = api.state; api.state = s; if (note !== undefined) api.note = note; if (was !== s || note !== undefined) emit('state', s, api.note); };
  const status = (t) => { api.note = t; emit('state', api.state, t); };

  const newPeer = (id) => new PeerClass(id, { debug: 0, pingInterval: 3000, ...(server || {}), config: { iceServers: ICE, sdpSemantics: 'unified-plan' } });
  const waitPeer = (p, ms = 7000) => new Promise((res) => { let d = 0; const fin = (v) => { if (!d) { d = 1; clearTimeout(t); res(v); } }; const t = setTimeout(() => fin('timeout'), ms); p.on('open', () => fin('ok')); p.on('error', (e) => fin(e?.type || 'error')); });
  function keepUp(p, alive) { let n = 0; const go = () => { if (p.destroyed || !alive()) return; if (!p.disconnected) { n = 0; return; } try { p.reconnect(); } catch (_) {} setTimeout(go, Math.min(8000, 700 * 2 ** n++)); }; p.on('disconnected', () => setTimeout(go, 200)); }
  async function getMe() {
    if (!PeerClass) PeerClass = await loadPeer(); if (!me) { me = await loadIdentity(storageKey); api.me.id = api.myId = me.id; }
    if (mePeer && !mePeer.destroyed) { if (mePeer.disconnected) try { mePeer.reconnect(); } catch (_) {} return mePeer; }
    const id = PREFIX + 'p-' + me.id.slice(0, 10) + nonce().slice(0, 10); const p = newPeer(id); const r = await waitPeer(p);
    if (r !== 'ok') { try { p.destroy(); } catch (_) {} throw new Error(r); }
    mePeer = p; keepUp(p, () => mePeer === p); p.on('connection', (c) => incoming(c)); return p;
  }

  // One reliable link (a PeerJS DataConnection) plus a negotiated unreliable channel for poses.
  function wrap(conn) {
    const K = { conn, u: null, last: now(), closed: false, onMsg: null, onBin: null, onClose: null, rate: 0, rateT: now(), peer: conn.peer, parts: null, pid: 0 };
    K.close = () => { if (K.closed) return; K.closed = true; try { K.u?.close(); } catch (_) {} try { conn.close(); } catch (_) {} K.onClose?.(); };
    const over = () => { const t = now(); if (t - K.rateT > 1000) { K.rateT = t; K.rate = 0; } return ++K.rate > RATE; };
    const take = (m) => { if (m.t === 'pb') { if (isHex(m.b, PKT * 2)) K.onBin?.(unhex(m.b).buffer); return; } K.onMsg?.(m); };
    conn.on('data', (m) => {
      K.last = now(); if (K.closed || !m || typeof m !== 'object' || over()) return;
      if (m.t === 'ck') { // a piece of a big message: pieces of one message arrive in order on this ordered link
        if (typeof m.s !== 'string' || !(m.n > 1 && m.n < 100000) || !(m.i >= 0 && m.i < m.n)) return;
        if (m.i === 0) K.parts = { id: m.id, n: m.n, s: [] }; const P = K.parts; if (!P || P.id !== m.id || P.s.length !== m.i) { K.parts = null; return; }
        P.s.push(m.s); if (P.s.length < P.n) return; K.parts = null; let whole = null; try { whole = JSON.parse(P.s.join('')); } catch (_) { return; }
        if (whole && typeof whole === 'object' && whole.t !== 'ck') take(whole); return;
      }
      take(m);
    });
    conn.on('close', K.close); conn.on('error', () => {});
    const setU = () => { const pc = conn.peerConnection; if (K.u || K.closed || !pc?.createDataChannel) return; try { const u = pc.createDataChannel('u', { negotiated: true, id: U_ID, ordered: false, maxRetransmits: 0 }); u.binaryType = 'arraybuffer'; u.onmessage = (e) => { K.last = now(); if (!K.closed && e.data instanceof ArrayBuffer && e.data.byteLength === PKT && !over()) K.onBin?.(e.data); }; u.onclose = () => { if (K.u === u) K.u = null; }; K.u = u; } catch (_) {} };
    if (conn.open) setU(); else conn.on('open', setU);
    const raw = (m) => { try { conn.send(m); } catch (_) {} };
    K.send = (m) => {
      if (K.closed || !conn.open) return;
      let s = null; if (m.t === 'm' || m.t === 'welcome' || m.t === 'roster') { try { s = JSON.stringify(m); } catch (_) { return; } }
      if (!s || s.length < PIECE) { raw(m); return; }
      const id = ++K.pid, n = Math.ceil(s.length / PIECE); for (let i = 0; i < n; i++) raw({ t: 'ck', id, i, n, s: s.slice(i * PIECE, (i + 1) * PIECE) });
    };
    K.backlog = () => (conn.dataChannel?.bufferedAmount || 0) + (conn.bufferSize || 0) * 1000;
    K.sendU = (b) => { if (K.closed) return; if (K.u?.readyState === 'open') { if (K.u.bufferedAmount < 24000) try { K.u.send(b); } catch (_) {} } else if (conn.open && (conn.dataChannel?.bufferedAmount || 0) < 65536) raw({ t: 'pb', b: hex(b) }); };
    return K;
  }
  const connect = (p, id, ms = 5000) => new Promise((res) => {
    let d = 0, c = null; const fin = (v) => { if (d) return; d = 1; clearTimeout(t); try { p.off?.('error', bad); } catch (_) {} if (!v && c) try { c.close(); } catch (_) {} res(v); };
    const bad = (e) => { if (e?.type === 'peer-unavailable' && String(e.message || id).includes(id)) fin(null); }; const t = setTimeout(() => fin(null), ms); p.on('error', bad);
    try { c = p.connect(id, { serialization: 'json', reliable: true, label: 'r' }); } catch (_) {} if (!c) return fin(null); c.on('open', () => fin(wrap(c))); c.on('error', () => fin(null));
  });
  const ask = (K, m, types, ms = 5000) => new Promise((res) => { let d = 0; const fin = (v) => { if (d) return; d = 1; clearTimeout(t); K.onMsg = null; K.onClose = null; res(v); }; const t = setTimeout(() => fin(null), ms); K.onMsg = (x) => { if (types.includes(x.t)) fin(x); }; K.onClose = () => fin(null); K.send(m); });

  /* ---------- shared bookkeeping ---------- */
  function list() {
    const P = prof();
    if (!room) return me ? [{ id: me.id, name: P.name, scale: P.scale, colour: P.colour, host: true, me: true }] : [];
    const a = [{ id: me.id, name: P.name, scale: P.scale, colour: P.colour, host: room.host, me: true }];
    for (const p of peers.values()) a.push({ id: p.id, name: p.name, scale: p.scale, colour: p.colour, host: !room.host && room.hostId === p.id, me: false });
    return a;
  }
  const tellRoster = () => emit('roster', list());
  function addPeer(e, quiet) {
    const had = peers.has(e.id), p = peers.get(e.id) || { id: e.id }, name = cleanName(e.name), scale = cleanScale(e.scale), colour = cleanColour(e.colour), peer = typeof e.peer === 'string' && e.peer ? e.peer.slice(0, 80) : null;
    const moved = !had || p.name !== name || p.peer !== peer || p.scale !== scale || p.colour !== colour;
    p.name = name; p.scale = scale; p.colour = colour; p.slot = e.slot; p.peer = peer; peers.set(e.id, p); if (!tracks.has(e.id)) tracks.set(e.id, new Track()); if (moved && !quiet) tellRoster(); return moved;
  }
  function dropPeer(id, quiet) { if (!peers.has(id)) return; peers.delete(id); tracks.delete(id); poses.delete(id); if (!quiet) tellRoster(); }
  function dropAll() { const had = peers.size; for (const id of [...peers.keys()]) dropPeer(id, true); if (had) tellRoster(); }
  function goOffline(text, err = '') { room = null; api.code = null; api.isHost = true; api.hostId = me?.id || null; api.error = err; for (const id of [...peers.keys()]) dropPeer(id, true); tellRoster(); setState('offline', text ?? 'OFFLINE'); }

  /* ---------- host ---------- */
  function incoming(conn) { const K = wrap(conn); if (room?.host) accept(K); else { K.onMsg = (m) => { if (room?.host) { accept(K); K.onMsg(m); } else if (m.t === 'hello') { K.send({ t: 'notyet' }); setTimeout(K.close, 300); } }; } }
  const rosterMsg = () => ({ t: 'roster', list: [{ id: me.id, slot: room.slot, peer: mePeer.id, ...prof() }, ...[...room.members.values()].map((m) => ({ id: m.id, slot: m.slot, peer: m.peer, name: m.name, scale: m.scale, colour: m.colour }))], host: me.id });
  const sendRoster = () => { const r = rosterMsg(); for (const m of room.members.values()) m.K.send(r); };
  function remove(m) { if (!room?.host || room.members.get(m.id) !== m) return; room.members.delete(m.id); m.K.onClose = null; setTimeout(m.K.close, 250); dropPeer(m.id); sendRoster(); }
  function route(from, m) { // a guest's message: deliver to me and/or pass it on, in the order it arrived
    if (typeof m.ty !== 'string' || m.ty.length > 40) return; const to = typeof m.to === 'string' ? m.to : null, out = { t: 'm', ty: m.ty, d: m.d, from: from.id };
    if (!to) { for (const x of room.members.values()) if (x !== from) x.K.send(out); emit('message', m.ty, m.d, from.id); }
    else if (to === me.id) emit('message', m.ty, m.d, from.id);
    else room.members.get(to)?.K.send(out);
  }
  function accept(K) {
    let mem = null, hi = null, ch = null, busy = false; const mine = room; const kill = setTimeout(() => { if (!mem) K.close(); }, 9000);
    K.onClose = () => { clearTimeout(kill); if (mem) remove(mem); };
    K.onMsg = async (m) => {
      if (room !== mine) { K.close(); return; }
      if (mem) {
        if (m.t === 'm') route(mem, m); else if (m.t === 'bye') remove(mem);
        else if (m.t === 'me') { mem.name = cleanName(m.name); mem.scale = cleanScale(m.scale); mem.colour = cleanColour(m.colour); addPeer(mem); sendRoster(); } return;
      }
      if (busy) return;
      if (m.t === 'hello' && !hi) { if (room.members.size >= MAX - 1) { K.send({ t: 'full' }); setTimeout(K.close, 300); return; } if (!isHex(m.pub, 130) || !isHex(m.n, 64)) return K.close(); hi = m; ch = nonce(); busy = true; const sig = await me.sign('host' + m.n + room.id); busy = false; K.send({ t: 'prove', n: ch, pub: me.pubHex, sig }); return; }
      if (m.t === 'proof' && hi) {
        busy = true; const ok = await verify(hi.pub, m.sig, 'join' + ch + mine.id); const id = ok ? await pidOf(hi.pub) : ''; busy = false;
        if (room !== mine || !ok || id === me.id) { K.send({ t: 'kick', why: ok ? 'YOU ARE ALREADY IN THIS WORLD' : 'ID CHECK FAILED' }); setTimeout(K.close, 300); return; }
        const old = room.members.get(id); if (old) { room.members.delete(id); old.K.onClose = null; old.K.close(); }
        if (room.members.size >= MAX - 1) { K.send({ t: 'full' }); setTimeout(K.close, 300); return; }
        const used = new Set([room.slot, ...[...room.members.values()].map((x) => x.slot)]); let slot = 0; while (used.has(slot)) slot++;
        mem = { id, slot, K, peer: String(K.peer || hi.peer || '').slice(0, 80), name: cleanName(hi.name), scale: cleanScale(hi.scale), colour: cleanColour(hi.colour) }; room.members.set(id, mem);
        const r = rosterMsg(); K.send({ t: 'welcome', slot, list: r.list, host: me.id }); addPeer(mem); sendRoster();
      }
    };
    K.onBin = (b) => { if (!mem || room !== mine) return; const D = new DataView(b); if (D.getUint8(0) !== 1) return; D.setUint8(1, mem.slot); tracks.get(mem.id)?.push(b); for (const x of room.members.values()) if (x !== mem) x.K.sendU(b); };
  }
  function becomeHost(info, claim, slot = 0) {
    room = { host: true, id: info.id, code: info.code, members: new Map(), slot, claim: null, t0: now(), tries: 0 };
    api.code = info.code; api.isHost = true; api.hostId = me.id; api.error = ''; const R = room;
    const take = (p) => { R.claim = p; keepUp(p, () => R.claim === p && room === R); p.on('connection', (c) => { if (room === R) accept(wrap(c)); else try { c.close(); } catch (_) {} }); };
    if (claim) take(claim); else (async () => { // after a host change: claim the room id again so late joiners find us
      for (let i = 0; i < 120 && room === R && !R.claim; i++) { const p = newPeer(R.id); const r = await waitPeer(p); if (room !== R) { try { p.destroy(); } catch (_) {} return; } if (r === 'ok') { take(p); return; } try { p.destroy(); } catch (_) {} if (r === 'unavailable-id') R.tries++; await sleep(i < 10 ? 400 : 1500); }
    })();
  }
  /* ---------- guest ---------- */
  async function helloTo(K, info) {
    const n = nonce(), p = prof(); const a = await ask(K, { t: 'hello', pub: me.pubHex, n, peer: mePeer.id, ...p }, ['prove', 'full', 'notyet', 'kick']);
    if (a?.t !== 'prove') { K.close(); return a?.t === 'kick' ? { kick: a.why } : { err: a?.t || 'gone' }; }
    if (!(await verify(a.pub, a.sig, 'host' + n + info.id))) { K.close(); return { err: 'badhost' }; }
    const w = await ask(K, { t: 'proof', sig: await me.sign('join' + a.n + info.id) }, ['welcome', 'full', 'kick']);
    if (w?.t !== 'welcome') { K.close(); return w?.t === 'kick' ? { kick: w.why } : { err: w?.t || 'gone' }; } return { w, K };
  }
  function becomeClient({ w, K }, info) {
    room = { host: false, id: info.id, code: info.code, K, slot: w.slot | 0, list: [], hostId: w.host }; const R = room;
    api.code = info.code; api.isHost = false; api.hostId = w.host; api.error = '';
    const setList = (l, host, quiet) => {
      if (!Array.isArray(l)) return; R.list = l.slice(0, MAX).filter((e) => e && isHex(e.id, 24)); R.hostId = api.hostId = host;
      const ids = new Set(R.list.map((e) => e.id)); let ch = false;
      for (const id of [...peers.keys()]) if (!ids.has(id)) { dropPeer(id, true); ch = true; }
      for (const e of R.list) if (e.id === me.id) R.slot = e.slot; else if (addPeer(e, true)) ch = true;
      if (ch && !quiet) tellRoster();
    };
    K.onMsg = (m) => {
      if (room !== R) return;
      if (m.t === 'm') { if (typeof m.ty === 'string') emit('message', m.ty, m.d, typeof m.from === 'string' ? m.from : R.hostId); }
      else if (m.t === 'roster') setList(m.list, m.host);
      else if (m.t === 'bye') { R.hostLeft = true; K.close(); } // the host is leaving on purpose: change host now, don't wait for the timeout
      else if (m.t === 'goto') { R.goto = true; K.close(); } // our host found the code's real host (it holds the room id): follow it there
      else if (m.t === 'kick') { R.over = true; K.close(); goOffline(String(m.why || 'REMOVED').slice(0, 60), String(m.why || 'REMOVED').slice(0, 60)); emit('host', true); }
    };
    K.onBin = (b) => { const D = new DataView(b), s = D.getUint8(1); if (D.getUint8(0) !== 1) return; const e = R.list.find((x) => x.slot === s); if (e && e.id !== me.id) tracks.get(e.id)?.push(b); };
    K.onClose = () => { if (room === R && !R.over) migrate(R); };
    setList(w.list, w.host, true);
  }
  // The host is gone: the first player left on the roster hosts; the rest reconnect to it (or to the room id).
  async function migrate(R) {
    const left = R.list.filter((e) => e.id !== R.hostId), my = ++joinN, info = { id: R.id, code: R.code };
    room = null; dropPeer(R.hostId); setState('connecting', 'HOST LEFT, SWITCHING HOST');
    if (!R.hostLeft) for (let k = 0; k < (R.goto ? 5 : 1); k++) { // the host may still be there (our line dropped), or (goto) the room id's holder is
      if (k) await sleep(400 * k); if (my !== joinN) return;
      const K = await connect(mePeer, info.id, R.goto ? 3000 : 1500); if (my !== joinN) { K?.close(); return; }
      if (K) { const r = await helloTo(K, info); if (my !== joinN) { r.K?.close(); return; } if (r.w) { becomeClient(r, info); setState('online', 'BACK IN ' + info.code); emit('host', false); return; } }
    }
    for (let i = 0; i < left.length; i++) {
      const nx = left[i];
      if (nx.id === me.id) { becomeHost(info, null, R.slot); dropAll(); setState('online', 'YOU ARE NOW THE HOST OF ' + info.code); emit('host', true); return; }
      for (let k = 0; k < 4; k++) {
        await sleep(300 + k * 600); if (my !== joinN) return;
        const K = await connect(mePeer, k % 2 ? info.id : nx.peer, 3000); if (my !== joinN) { K?.close(); return; }
        if (K) { const r = await helloTo(K, info); if (my !== joinN) { r.K?.close(); return; } if (r.w) { becomeClient(r, info); setState('online', 'NEW HOST, STILL IN ' + info.code); emit('host', false); return; } }
      }
    }
    goOffline('LOST THE WORLD ' + info.code, 'LOST THE CONNECTION'); emit('host', true);
  }
  /* ---------- joining ---------- */
  async function tryRoom(info, my) { // -> true joined/hosting, 'full', 'kick', 'net', false
    const p = newPeer(info.id); const r = await waitPeer(p); if (my !== joinN) { try { p.destroy(); } catch (_) {} return true; }
    if (r === 'ok') { becomeHost(info, p); return true; } try { p.destroy(); } catch (_) {} if (r !== 'unavailable-id') return 'net';
    const K = await connect(mePeer, info.id); if (my !== joinN) { K?.close(); return true; } if (!K) return false; const h = await helloTo(K, info); if (my !== joinN) { h.K?.close(); return true; }
    if (h.kick) return 'kick:' + String(h.kick).slice(0, 60); if (h.w) { becomeClient(h, info); return true; } return h.err === 'full' ? 'full' : false;
  }
  function closeRoom() {
    const R = room; if (!R) return; room = null;
    if (R.host) { for (const m of R.members.values()) { m.K.onClose = null; m.K.send({ t: 'bye' }); setTimeout(m.K.close, 60); } R.members.clear(); const c = R.claim; R.claim = null; if (c) setTimeout(() => { try { c.destroy(); } catch (_) {} }, 80); }
    else { R.K.send({ t: 'bye' }); R.K.onClose = null; setTimeout(R.K.close, 80); }
    dropAll();
  }
  const api = {
    state: 'offline', isHost: true, code: null, hostId: null, error: '', note: '', me: { id: null, name: '' }, myId: null, peers,
    cleanCode, cleanColour, randomCode, autoName,
    async init() { try { if (!me) { me = await loadIdentity(storageKey); api.me.id = api.myId = me.id; } api.hostId ||= me.id; } catch (e) { api.error = String(e?.message || e); } api.me.name = prof().name; return api.me.id; },
    async join(code) {
      const c = cleanCode(code); if (!c) { api.error = "THAT CODE WON'T WORK"; status(api.error); return false; }
      if (disposed) return false; const my = ++joinN; closeRoom(); api.code = c; api.error = ''; api.me.name = prof().name; setState('connecting', 'JOINING ' + c);
      try { await getMe(); api.hostId = me.id; } catch (e) { if (my !== joinN) return false; const why = /secure|https/i.test(String(e?.message)) ? String(e.message) : "CAN'T REACH THE NETWORK"; goOffline(why, why); emit('host', true); return false; }
      if (my !== joinN) return false; const info = { id: PREFIX + c, code: c };
      for (let i = 0; i < 6; i++) {
        let r; try { r = await tryRoom(info, my); } catch (e) { console.warn('net', e); r = 'net'; }
        if (my !== joinN) return false;
        if (r === true) { setState('online', (room?.host ? 'HOSTING ' : 'JOINED ') + c); emit('host', api.isHost); tellRoster(); return true; }
        if (r === 'full') { goOffline('WORLD FULL (' + MAX + ' OF ' + MAX + ')', 'WORLD FULL'); emit('host', true); return false; }
        if (typeof r === 'string' && r.startsWith('kick:')) { goOffline(r.slice(5), r.slice(5)); emit('host', true); return false; }
        if (r === 'net' && i >= 1) break;
        await sleep(1200);
      }
      if (my !== joinN) return false; goOffline("COULDN'T JOIN " + c, "COULDN'T JOIN " + c + '. TRY AGAIN.'); emit('host', true); return false;
    },
    leave() { const was = api.state !== 'offline'; joinN++; closeRoom(); goOffline('OFFLINE'); if (was) emit('host', true); },
    updateProfile() { api.me.name = prof().name; if (!room) return; if (room.host) sendRoster(); else room.K.send({ t: 'me', ...prof() }); tellRoster(); },
    send(type, data, toId) {
      if (!room || typeof type !== 'string') return false; const to = toId && toId !== me.id ? toId : null; if (toId && !to) return false;
      if (!room.host) { room.K.send(to ? { t: 'm', ty: type, d: data, to } : { t: 'm', ty: type, d: data }); return true; }
      const m = { t: 'm', ty: type, d: data, from: me.id };
      if (to) { const x = room.members.get(to); if (!x) return false; x.K.send(m); } else for (const x of room.members.values()) x.K.send(m);
      return true;
    },
    backlog() { if (!room) return 0; if (!room.host) return room.K.backlog(); let n = 0; for (const x of room.members.values()) n = Math.max(n, x.K.backlog()); return n; },
    sendPose(pose) {
      if (!room || !peers.size || !pose) return false; const t = now(); if (t - poseT < POSE_MS - 4) return false; poseT = t;
      let b; try { b = packPose(room.slot, ++seq, t, pose); } catch (_) { return false; }
      if (room.host) for (const m of room.members.values()) m.K.sendU(b); else room.K.sendU(b); return true;
    },
    poseOf(id) {
      const T = tracks.get(id); if (!T || !T.n || now() - T.last > STALE_MS) return null; const O = T.sample(); if (!O) return null;
      let p = poses.get(id); if (!p) poses.set(id, (p = newPose())); fillPose(O, p); p.age = now() - T.last; return p;
    },
    players() { return list(); },
    voicePeer() { return mePeer && !mePeer.destroyed ? mePeer : null }, // media calls go peer to peer, not through the host
    peerIdOf(id) { if (me && id === me.id) return mePeer && !mePeer.destroyed ? mePeer.id : null; return peers.get(id)?.peer || null; },
    on(e, f) { (L[e] || (L[e] = [])).push(f); return () => { L[e] = (L[e] || []).filter((x) => x !== f); }; },
    dispose() { disposed = true; api.leave(); clearInterval(beat); try { mePeer?.destroy(); } catch (_) {} mePeer = null; },
    get _room() { return room; },
  };
  const beat = setInterval(() => {
    const R = room; if (!R) return; const t = now();
    if (R.host) {
      for (const m of [...R.members.values()]) if (t - m.K.last > DEAD_MS) remove(m); else m.K.send({ t: 'hb' });
      // Two hosts of one code (someone claimed the room id while we were taking over, or the old host's line came back):
      // the room id's holder is the real host. We can't claim it, so we join it, and our guests follow us there.
      if (!R.claim && R.tries >= 2 && !R.merging && t - R.t0 > 2500) {
        R.merging = true; R.t0 = t; const my = joinN, info = { id: R.id, code: R.code };
        (async () => {
          const K = await connect(mePeer, info.id, 3000); if (room !== R || my !== joinN || R.claim) { K?.close(); R.merging = false; return; }
          if (K) {
            const h = await helloTo(K, info);
            if (room === R && my === joinN && !R.claim && h.w) { for (const m of R.members.values()) { m.K.onClose = null; m.K.send({ t: 'goto' }); setTimeout(m.K.close, 200); } R.members.clear(); room = null; dropAll(); becomeClient(h, info); setState('online', 'JOINED ' + info.code); emit('host', false); tellRoster(); return; }
            h.K?.close();
          }
          R.merging = false;
        })();
      }
    } else if (t - R.K.last > DEAD_MS) R.K.close(); else R.K.send({ t: 'hb' });
  }, HB_MS);
  if (typeof addEventListener === 'function') try { addEventListener('pagehide', () => { closeRoom(); try { mePeer?.destroy(); } catch (_) {} }); } catch (_) {}
  api.me.name = prof().name;
  return api;
}
