// voice.js - BLOCKBOUND proximity voice (update 3), GUTSWING's voice mesh (same author, proven in headsets) without its
// game-mode extras. PeerJS media calls in a full mesh inside the world code (8 players at most, so 7 calls each), on the
// personal Peer that net.js keeps open. Rules, so every pair has exactly one call:
//  - only players on the room roster are called, and only their calls are answered (a call from someone not listed yet
//    waits a few seconds for the roster);
//  - of each pair, the player whose id sorts lower places the call; the other one only answers;
//  - leaving or changing world, or a player leaving, hangs up; a call that drops while both are still in the world is
//    placed again, with backoff.
// Sound: their stream -> analyser (who is talking) -> gain (voice volume, per-player mute) -> HRTF panner at their head
// -> audio.voiceBus() (or, until audio.js has one, a gain of our own straight to the speakers).
// No microphone (refused, missing, or not answered yet) means listen-only: calls carry a silent track, swapped for the
// mic in place once it comes. Nothing here may stop the game: every browser call is guarded.
//
//   const voice = createVoice({ net, audio, settings })
//   voice.start()                  on the PLAY tap, on the flat page (asks for the mic there); safe to call again
//   voice.update(camera, headOf?)  every frame; headOf(id) -> world position of that player's head (default: net.poseOf)
//   voice.mute(id, on) / isMuted(id) / level(id) 0..1 / myLevel() / state ('off'|'asking'|'on'|'listen-only'|'denied')
//   voice.dispose()
// Settings read (all optional): 'mic' (false = mic off, default on), 'voiceVol' 0..10 (default 8 = unity).
const TALK_RISE = 0.45, TALK_FALL = 0.06, WAIT_MS = 6000, DEAD_MS = 15000, LOST_MS = 6000, MUTES = 'blockbound.mutes.v1';
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const now = () => performance.now();
const quiet = (f) => { try { return f(); } catch (_) { return undefined; } };

export function createVoice({ net, audio, settings }) {
  const calls = new Map();   // player id -> one call: { id, peer, call, caller, t0, live, stream, el, nodes, lvl, pos }
  const waiting = new Map(); // peer id -> { call, t } incoming from someone the roster doesn't list (yet)
  const backoff = new Map(); // player id -> { at, n } when the next try at a dropped call is allowed
  const muted = new Set(quiet(() => JSON.parse(localStorage.getItem(MUTES) || '[]')) || []);
  const offs = [];
  let state = 'off', asking = null, mic = null, micTrack = null, silent = null, send = null, sendTrack = null, peer = null, ctx = null, bus = null, ownBus = null;
  let mine = null, myLvl = 0, tick = 0, frame = 0, started = false, dead = false;
  const buf = new Float32Array(256);
  const get = (k) => quiet(() => settings && settings.get && settings.get(k));

  // ---------------------------------------------------------------- the sound side
  function context() {
    if (ctx) return ctx;
    let b = quiet(() => audio && audio.voiceBus && audio.voiceBus()) || null;
    if (!b || !b.context) { // audio.js has no voice bus: a gain of our own into the speakers
      const c = quiet(() => audio && (typeof audio.context === 'function' ? audio.context() : audio.context)) || null; if (!c || !c.createGain) return null;
      b = quiet(() => { const g = c.createGain(); g.gain.value = 1; g.connect(c.destination); return g; }); if (!b) return null; ownBus = b;
    }
    bus = b; ctx = b.context; for (const C of calls.values()) if (C.stream && !C.nodes) wire(C); listenToMe(); choose(); return ctx;
  }
  const volume = () => { const v = get('voiceVol'); return Math.max(0, Math.min(10, v == null ? 8 : +v || 0)) / 10 * 1.25; }; // 8 of 10 = unity
  function regain(C) {
    const v = muted.has(C.id) ? 0 : volume(), n = C.nodes;
    if (n) quiet(() => n.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.05)); else if (C.el && !ctx) C.el.volume = Math.min(1, v); // no WebAudio at all: plain element, not spatial
  }
  function wire(C) { // their stream into the mix; Chrome only feeds WebAudio from a remote stream that an element is also playing (muted)
    if (!ctx || C.nodes || !C.stream) return;
    quiet(() => {
      const src = ctx.createMediaStreamSource(C.stream), an = ctx.createAnalyser(), gain = ctx.createGain(), pan = ctx.createPanner();
      an.fftSize = 256; an.smoothingTimeConstant = 0; gain.gain.value = 0;
      pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 1.5; pan.rolloffFactor = 1.2; pan.maxDistance = 40;
      src.connect(an); src.connect(gain); gain.connect(pan); pan.connect(bus); C.nodes = { src, an, gain, pan }; if (C.el) { C.el.muted = true; const p = C.el.play(); if (p && p.catch) p.catch(() => {}); } place(C.nodes.pan, C.pos); regain(C);
    });
  }
  function unwire(C) { const n = C.nodes; C.nodes = null; if (n) for (const k of ['src', 'an', 'gain', 'pan']) quiet(() => n[k].disconnect()); if (C.el) { quiet(() => C.el.pause()); quiet(() => { C.el.srcObject = null; }); C.el = null; } }
  function listenToMe() { if (mine || !ctx || !mic) return; quiet(() => { const src = ctx.createMediaStreamSource(mic), an = ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0; src.connect(an); mine = { src, an }; }); }
  const rms = (an) => { an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return Math.sqrt(s / buf.length); };
  const follow = (lvl, x) => { const t = Math.min(1, x * 5); return lvl + (t - lvl) * (t > lvl ? TALK_RISE : TALK_FALL); };
  function place(pan, p) {
    if (!pan || !p) return; const t = ctx.currentTime;
    if (pan.positionX) { pan.positionX.setTargetAtTime(p.x, t, 0.02); pan.positionY.setTargetAtTime(p.y, t, 0.02); pan.positionZ.setTargetAtTime(p.z, t, 0.02); } else pan.setPosition(p.x, p.y, p.z);
  }

  // ---------------------------------------------------------------- what I send
  // One stream, one audio track that is swapped in place (no renegotiation): the mic when there is one, silence otherwise.
  function choose() {
    let t = micTrack && micTrack.readyState !== 'ended' ? micTrack : null;
    if (!t && !silent && context()) silent = quiet(() => ctx.createMediaStreamDestination().stream.getAudioTracks()[0]) || null;
    t = t || silent; if (!t || t === sendTrack) return; sendTrack = t;
    if (typeof MediaStream === 'undefined') return;
    quiet(() => { if (!send) send = new MediaStream([t]); else { for (const o of send.getAudioTracks()) if (o !== t) send.removeTrack(o); if (!send.getAudioTracks().includes(t)) send.addTrack(t); } });
    for (const C of calls.values()) swap(C);
  }
  function swap(C) { const pc = C.call && C.call.peerConnection; if (!pc || !pc.getSenders || !sendTrack) return; for (const s of pc.getSenders()) if (!s.track || s.track.kind === 'audio') quiet(() => s.replaceTrack(sendTrack).catch(() => {})); }
  const micOn = () => { if (micTrack) micTrack.enabled = get('mic') !== false; };
  async function askMic() {
    const md = typeof navigator !== 'undefined' && navigator.mediaDevices; if (!md || !md.getUserMedia) { state = 'listen-only'; return state; }
    state = 'asking';
    try {
      const s = await md.getUserMedia({ audio: AUDIO, video: false }), t = s.getAudioTracks()[0]; if (!t) throw Object.assign(new Error('no mic'), { name: 'NotFoundError' });
      if (dead) { quiet(() => t.stop()); return state; }
      if (micTrack && micTrack !== t) quiet(() => micTrack.stop()); mic = s; micTrack = t; micOn(); state = 'on';
      t.addEventListener('ended', () => { if (micTrack !== t) return; micTrack = null; mic = null; mine = null; state = 'listen-only'; choose(); }); // unplugged, or the browser took it back
      listenToMe(); choose();
    } catch (e) { state = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'listen-only'; choose(); }
    return state;
  }

  // ---------------------------------------------------------------- calls
  const myId = () => net.myId || (net.me && net.me.id) || '';
  const members = () => { const m = new Map(); if (net.state !== 'online') return m; for (const id of net.peers.keys()) { const p = quiet(() => net.peerIdOf(id)); if (p) m.set(id, p); } return m; };
  const whose = (pid, M) => { for (const [id, p] of M) if (p === pid) return id; return null; };
  function hang(id) { const C = calls.get(id); if (!C) return; calls.delete(id); unwire(C); C.dead = true; quiet(() => C.call.close()); }
  function later(id) { const b = backoff.get(id) || { at: 0, n: 0 }; b.at = now() + Math.min(15000, 1000 * 2 ** b.n++); backoff.set(id, b); } // 1, 2, 4, 8, 15 s
  function lost(C) { if (C.dead || calls.get(C.id) !== C) return; hang(C.id); later(C.id); } // dropped by the network, not by us: the caller tries again
  function bind(C) {
    const c = C.call;
    quiet(() => { c.on('stream', (s) => { if (C.dead || C.stream === s) return; if (C.stream) unwire(C); C.stream = s; C.live = true; backoff.delete(C.id); hear(C); }); c.on('close', () => lost(C)); c.on('error', () => lost(C)); });
    calls.set(C.id, C);
  }
  function hear(C) {
    if (typeof Audio !== 'undefined') quiet(() => { const el = new Audio(); el.autoplay = true; el.muted = false; el.srcObject = C.stream; C.el = el; const p = el.play(); if (p && p.catch) p.catch(() => {}); });
    wire(C); regain(C);
  }
  function dial(id, pid) {
    const C = { id, peer: pid, call: null, caller: true, t0: now(), live: false, lvl: 0, pos: null };
    C.call = quiet(() => peer.call(pid, send, { metadata: { blockbound: 1 } })); if (!C.call) { later(id); return; } // our Peer is between servers: wait
    bind(C); swap(C);
  }
  function pickUp(call, id) {
    hang(id); // a fresh call from the same player replaces an old one (they lost theirs first)
    const C = { id, peer: call.peer, call, caller: false, t0: now(), live: false, lvl: 0, pos: null };
    if (!quiet(() => { call.answer(send); return true; })) { quiet(() => call.close()); return; }
    bind(C); swap(C);
  }
  function ring(call) { // someone's personal Peer is calling us
    if (!call || typeof call.peer !== 'string') return;
    const old = waiting.get(call.peer); if (old && old.call !== call) quiet(() => old.call.close());
    waiting.set(call.peer, { call, t: now() }); quiet(() => call.on('close', () => { if (waiting.get(call.peer)?.call === call) waiting.delete(call.peer); }));
    sync();
  }
  function attach() { // follow net.js's personal Peer, which it may replace after a network drop
    const p = quiet(() => net.voicePeer && net.voicePeer()) || null; if (p === peer) return; peer = p;
    if (p && p.on) quiet(() => p.on('call', (c) => { if (peer === p && !dead) ring(c); else quiet(() => c.close()); }));
  }
  // Bring the calls into line with the roster. Safe to run any number of times.
  function sync() {
    if (!started || dead) return; attach(); const M = members(), me = myId(), t = now();
    for (const [id, C] of [...calls]) if (M.get(id) !== C.peer || !peer) hang(id);
    for (const id of [...backoff.keys()]) if (!M.has(id)) backoff.delete(id);
    for (const [pid, w] of [...waiting]) {
      const id = whose(pid, M);
      if (id && id < me && send) { waiting.delete(pid); pickUp(w.call, id); } // the lower id calls: answer
      else if ((id && id > me) || t - w.t > WAIT_MS || !peer) { waiting.delete(pid); quiet(() => w.call.close()); } // wrong way round, or never joined
    }
    if (!peer || !send || !me) return;
    for (const [id, pid] of M) if (id > me && !calls.has(id) && !((backoff.get(id)?.at || 0) > t)) dial(id, pid);
  }
  function watch() { // calls that never came up, or whose connection died without telling PeerJS
    const t = now();
    for (const C of [...calls.values()]) {
      const pc = C.call && C.call.peerConnection, ice = pc && (pc.iceConnectionState || pc.connectionState);
      if (ice === 'failed' || ice === 'closed') { lost(C); continue; }
      if (ice === 'disconnected') { C.gone ||= t; if (t - C.gone > LOST_MS) lost(C); continue; } C.gone = 0;
      if (!C.live && t - C.t0 > DEAD_MS) lost(C);
    }
  }
  const onNet = (e) => quiet(() => { const off = net.on(e, () => sync()); if (typeof off === 'function') offs.push(off); });
  onNet('roster'); onNet('host'); onNet('state');
  quiet(() => { if (settings && settings.on) { const a = settings.on('mic', micOn), b = settings.on('voiceVol', () => { for (const C of calls.values()) regain(C); }); for (const f of [a, b]) if (typeof f === 'function') offs.push(f); } });
  const defaultHead = (id) => { const p = net.poseOf && net.poseOf(id); return p ? p.head.pos : null; };

  return {
    // Asks for the mic (again, if it was refused, dismissed or missing) and starts calling. Never throws.
    start() {
      if (dead) return Promise.resolve(state); started = true; quiet(context); quiet(choose); quiet(sync);
      if (!asking && state !== 'on') asking = askMic().catch(() => state).finally(() => { asking = null; quiet(sync); });
      return asking || Promise.resolve(state);
    },
    update(listener, headOf = defaultHead) {
      frame++; if (!started || dead) return; quiet(context);
      if ((tick -= 1) <= 0) { tick = 60; quiet(watch); quiet(sync); } // about once a second at 72 fps
      if (!ctx) return; const read = frame % 2 === 0;
      for (const C of calls.values()) {
        const p = quiet(() => headOf(C.id));
        if (p) { C.pos ||= { x: 0, y: 0, z: 0 }; C.pos.x = p.x; C.pos.y = p.y; C.pos.z = p.z; if (C.nodes) quiet(() => place(C.nodes.pan, C.pos)); }
        else if (!C.pos && listener && C.nodes && listener.getWorldPosition && listener.position) { const w = quiet(() => listener.getWorldPosition(listener.position.clone())); if (w) { C.pos = { x: w.x, y: w.y, z: w.z }; quiet(() => place(C.nodes.pan, C.pos)); } } // not seen yet: in your head until they show
        if (read && C.nodes) C.lvl = follow(C.lvl, quiet(() => rms(C.nodes.an)) || 0);
      }
      if (read) myLvl = mine && micTrack && micTrack.enabled ? follow(myLvl, quiet(() => rms(mine.an)) || 0) : follow(myLvl, 0);
    },
    mute(id, on) { if (on) muted.add(id); else muted.delete(id); quiet(() => localStorage.setItem(MUTES, JSON.stringify([...muted].slice(-200)))); const C = calls.get(id); if (C) regain(C); },
    isMuted: (id) => muted.has(id),
    level: (id) => calls.get(id)?.lvl || 0,
    myLevel: () => myLvl,
    get state() { return state; },
    get calls() { return calls; }, // for tests and the debug console
    hangUpAll() { for (const id of [...calls.keys()]) hang(id); for (const w of waiting.values()) quiet(() => w.call.close()); waiting.clear(); },
    dispose() {
      if (dead) return; this.hangUpAll(); dead = true; started = false; for (const f of offs) quiet(f); offs.length = 0;
      if (micTrack) quiet(() => micTrack.stop()); micTrack = null; mic = null; if (mine) quiet(() => mine.src.disconnect()); mine = null;
      if (ownBus) quiet(() => ownBus.disconnect());
    },
  };
}
