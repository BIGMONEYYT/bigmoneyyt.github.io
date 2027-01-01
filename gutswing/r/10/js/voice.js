// voice.js - GUTSWING voice chat. PeerJS media calls in a full mesh inside the room (10 players at most, so 9 calls each),
// on the personal Peer that net.js already keeps open. Rules, so every pair has exactly one call:
//  - only players on the room roster are called, and only their calls are answered (a call from someone not listed yet waits a few seconds for the roster);
//  - of each pair, the player whose ID sorts lower places the call; the other one only answers;
//  - leaving or changing room, or a player leaving, hangs up; a call that drops while both are still in the room is placed again, with backoff.
// Sound: remote stream -> analyser (who is talking) -> gain (voiceVol, per-player mute) -> HRTF panner at that player's head -> audio.voiceBus().
// No microphone (refused, missing, or not answered yet) means listen-only: calls carry a silent track, swapped for the mic in place once it comes.
// Nothing here may stop the game: every browser call is guarded, and missing WebRTC, mic or WebAudio just means less voice.
const TALK_RISE = 0.45, TALK_FALL = 0.06, WAIT_MS = 6000, DEAD_MS = 15000, LOST_MS = 6000, MUTES = 'gutswing.mutes.v1';
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const now = () => performance.now();
const quiet = (f) => { try { return f(); } catch (_) { return undefined; } };

// ---------------------------------------------------------------- the imposter's deep voice (r/10)
// Sender side only: my mic -> pitch shifter (about 4.5 semitones down) -> darker tone -> a MediaStreamDestination whose track is
// swapped into every call in place of the mic (replaceTrack, no new calls). Everyone who hears me hears it deeper.
// The shifter is a two-head delay-line granular shifter (SOLA-style): two read heads glide through a short delay line at the new
// speed, each faded in and out with a sin^2 window half a grain apart (the windows always add up to 1, and a head only jumps
// while it is silent, so there are no clicks). Where a head jumps back to, it lines up with the waveform the other head is playing,
// so the cross-fades never cancel (no warble). 40 ms grains: about 25 ms of added delay. The same class runs in an AudioWorklet
// (built from its own source in a Blob URL) or, where worklets are missing, in a ScriptProcessor; with neither, filters alone
// make the voice darker and heavier. Off = the raw mic track goes out exactly as before.
export const DEEP = { semis: -4.5, grainMs: 40, lowHz: 220, lowDb: 3, highHz: 2800, highDb: -5 };
export class ShiftDSP {
  constructor(sr, semis, grainMs) {
    let n = 1; while (n < sr * 0.25) n <<= 1; this.buf = new Float32Array(n); this.mask = n - 1; this.w = 0;
    this.win = Math.max(64, Math.round(sr * grainMs / 1000)); this.dmin = Math.round(sr * 0.0015) + 2;
    this.search = Math.round(sr * 0.0125); this.M = Math.round(sr * 0.008); // new grains line up with the playing one within one 80 Hz period, matched over 8 ms
    this.h = [{ d: this.dmin, a: 0 }, { d: this.dmin + this.win / 2, a: 0.5 }]; this.set(semis);
  }
  set(semis) { this.inc = 1 - Math.pow(2, semis / 12); this.ainc = this.inc / this.win; } // heads read at 2^(semis/12) of real time
  tap(d) { const b = this.buf, m = this.mask, x = this.w - d, i = Math.floor(x), f = x - i, y0 = b[(i - 1) & m], y1 = b[i & m], y2 = b[(i + 1) & m], y3 = b[(i + 2) & m];
    const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2); return ((c3 * f + c2) * f + c1) * f + y1; } // cubic Hermite
  // The delay where a new grain should start: the one whose recent past best matches what the other head is playing (so the
  // two never cancel while they cross-fade). Normalised correlation over M samples, every second sample.
  align(od) {
    const b = this.buf, m = this.mask, w = this.w, o = w - Math.round(od), M = this.M; let best = this.dmin, bs = -2, eo = 0;
    for (let j = 0; j < M; j += 2) { const v = b[(o - j) & m]; eo += v * v; } if (eo < 1e-10) return best;
    for (let d = this.dmin; d <= this.dmin + this.search; d++) { const c0 = w - d; let c = 0, e = 0;
      for (let j = 0; j < M; j += 2) { const u = b[(c0 - j) & m]; c += u * b[(o - j) & m]; e += u * u; }
      const sc = c / Math.sqrt(e * eo + 1e-12); if (sc > bs) { bs = sc; best = d; } }
    return best;
  }
  process(inp, out, n) {
    const b = this.buf, m = this.mask, W = this.win, A = this.h[0], B = this.h[1], inc = this.inc, ai = this.ainc;
    for (let i = 0; i < n; i++) {
      const x = inp ? inp[i] : 0; b[this.w & m] = x === x && x < 8 && x > -8 ? x : 0; // never let a NaN or a spike into the line
      A.d += inc; A.a += ai; if (A.a >= 1) { A.a -= 1; A.d = this.align(B.d) + A.a * W; }
      B.d += inc; B.a += ai; if (B.a >= 1) { B.a -= 1; B.d = this.align(A.d) + B.a * W; }
      const s1 = Math.sin(Math.PI * A.a), s2 = Math.sin(Math.PI * B.a); // sin^2 + cos^2: the heads are half a grain apart
      out[i] = s1 * s1 * this.tap(A.d) + s2 * s2 * this.tap(B.d); this.w = (this.w + 1) & 0x3fffffff;
    }
  }
}
const WORKLET = 'gutswing-deep';
const workletSource = () => `${ShiftDSP.toString()}
class DeepProc extends AudioWorkletProcessor {
  constructor(o) { super(); const p = (o && o.processorOptions) || {}; this.dsp = new ShiftDSP(sampleRate, p.semis ?? ${DEEP.semis}, p.grainMs ?? ${DEEP.grainMs}); this.live = true; this.port.onmessage = () => { this.live = false; }; }
  process(ins, outs) { const i = ins[0] && ins[0][0], o = outs[0] && outs[0][0]; if (o && this.live) this.dsp.process(i, o, o.length); return this.live; } // 'stop' lets the browser free it
}
registerProcessor('${WORKLET}', DeepProc);`;
const modules = new WeakMap(); // context -> Promise of the worklet module (added once per context)
function loadWorklet(ctx) {
  if (modules.has(ctx)) return modules.get(ctx);
  const p = (async () => { if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) throw new Error('no worklets');
    const url = URL.createObjectURL(new Blob([workletSource()], { type: 'application/javascript' })); try { await ctx.audioWorklet.addModule(url); } finally { quiet(() => URL.revokeObjectURL(url)); } })();
  modules.set(ctx, p); return p;
}

export function createVoice({ net, audio, settings }) {
  const calls = new Map();   // player id -> one call: { id, peer, call, caller, t0, live, stream, el, nodes, lvl, pos }
  const waiting = new Map(); // peer id -> { call, t } incoming from someone the roster doesn't list (yet)
  const backoff = new Map(); // player id -> { at, n } when the next try at a dropped call is allowed
  const muted = new Set(quiet(() => JSON.parse(localStorage.getItem(MUTES) || '[]')) || []);
  let state = 'off', asking = null, mic = null, micTrack = null, silent = null, send = null, sendTrack = null, peer = null, ctx = null, bus = null;
  let mine = null, myLvl = 0, tick = 0, frame = 0, started = false;
  let deep = false, chain = null, worklet = 'no'; // worklet: 'no' | 'loading' | 'ready' | 'failed'
  const buf = new Float32Array(256);

  // ---------------------------------------------------------------- the sound side
  // audio.context is a getter in audio.js and a function in the contract: voiceBus().context answers either way.
  function context() {
    if (ctx) return ctx; const b = quiet(() => audio.voiceBus && audio.voiceBus()); if (!b || !b.context) return null;
    bus = b; ctx = b.context; for (const C of calls.values()) if (C.stream && !C.nodes) wire(C); listenToMe(); if (!sendTrack || deep) choose(); return ctx;
  }
  const volume = () => Math.max(0, Math.min(10, +settings.get('voiceVol') || 0)) / 10 * 1.25; // 8 of 10 = unity
  function regain(C) {
    const v = muted.has(C.id) ? 0 : volume(), n = C.nodes;
    if (n) quiet(() => n.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.05)); else if (C.el && !ctx) C.el.volume = Math.min(1, v); // no WebAudio at all: plain element, not spatial
  }
  function wire(C) { // remote stream into the mix; Chrome only feeds WebAudio from a remote stream that an element is also playing (muted)
    if (!ctx || C.nodes || !C.stream) return;
    quiet(() => {
      const src = ctx.createMediaStreamSource(C.stream), an = ctx.createAnalyser(), gain = ctx.createGain(), pan = ctx.createPanner();
      an.fftSize = 256; an.smoothingTimeConstant = 0; gain.gain.value = 0;
      pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 1.2; pan.rolloffFactor = 1.3; pan.maxDistance = 25;
      src.connect(an); src.connect(gain); gain.connect(pan); pan.connect(bus); C.nodes = { src, an, gain, pan }; if (C.el) { C.el.muted = true; const p = C.el.play(); if (p && p.catch) p.catch(() => {}); } place(C.nodes.pan, C.pos); regain(C);
    });
  }
  function unwire(C) { const n = C.nodes; C.nodes = null; if (n) for (const k of ['src', 'an', 'gain', 'pan']) quiet(() => n[k].disconnect()); if (C.el) { quiet(() => C.el.pause()); C.el.srcObject = null; C.el = null; } }
  function listenToMe() { if (mine || !ctx || !mic) return; quiet(() => { const src = ctx.createMediaStreamSource(mic), an = ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0; src.connect(an); mine = { src, an }; }); }
  const rms = (an) => { an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return Math.sqrt(s / buf.length); };
  const follow = (lvl, x) => { const t = Math.min(1, x * 5); return lvl + (t - lvl) * (t > lvl ? TALK_RISE : TALK_FALL); }; // speech rms ~0.03..0.2 after AGC: 0.024 is the talking line
  function place(pan, p) {
    if (!pan || !p) return; const t = ctx.currentTime;
    if (pan.positionX) { pan.positionX.setTargetAtTime(p.x, t, 0.02); pan.positionY.setTargetAtTime(p.y, t, 0.02); pan.positionZ.setTargetAtTime(p.z, t, 0.02); } else pan.setPosition(p.x, p.y, p.z);
  }

  // ---------------------------------------------------------------- what I send
  // One stream, one audio track that is swapped in place (no renegotiation): the mic when there is one, silence otherwise.
  function choose() {
    let t = micTrack && micTrack.readyState !== 'ended' ? micTrack : null;
    if (t && deep) t = deepOf(t) || t; // no WebAudio yet: the plain mic until it comes
    if (!t && !silent && context()) silent = quiet(() => ctx.createMediaStreamDestination().stream.getAudioTracks()[0]) || null;
    t = t || silent; if (chain && chain.track !== t) drop(); // the deep chain is only kept while it is the one being sent
    if (!t || t === sendTrack) return; sendTrack = t;
    if (typeof MediaStream === 'undefined') return;
    if (!send) send = new MediaStream([t]); else { for (const o of send.getAudioTracks()) if (o !== t) send.removeTrack(o); if (!send.getAudioTracks().includes(t)) send.addTrack(t); }
    for (const C of calls.values()) swap(C);
  }
  // The deep version of the mic track t: built once per mic track and kind of shifter, rebuilt when a better kind arrives.
  function deepOf(t) {
    if (!ctx && !context()) return null;
    if (worklet === 'no' && ctx.audioWorklet) { worklet = 'loading'; loadWorklet(ctx).then(() => { worklet = 'ready'; if (deep) choose(); }, () => { worklet = 'failed'; if (deep) choose(); }); }
    const kind = worklet === 'ready' ? 'worklet' : ctx.createScriptProcessor ? 'script' : 'filter';
    if (chain && chain.mic === t && chain.kind === kind) return chain.track;
    const c = quiet(() => build(t, kind)) || (kind !== 'filter' ? quiet(() => build(t, 'filter')) : null); if (!c) return chain ? chain.track : null;
    const old = chain; chain = c; if (old) setTimeout(() => dropChain(old), 250); // the old chain keeps sending until replaceTrack has switched
    return c.track;
  }
  function build(t, kind) {
    const nodes = [], mk = (n) => (nodes.push(n), n);
    const src = mk(ctx.createMediaStreamSource(new MediaStream([t]))), dest = mk(ctx.createMediaStreamDestination()); let head = src, shifter = null;
    quiet(() => { dest.channelCount = 1; });
    if (kind === 'worklet') shifter = mk(new AudioWorkletNode(ctx, WORKLET, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions: { semis: DEEP.semis, grainMs: DEEP.grainMs } }));
    else if (kind === 'script') { shifter = mk(ctx.createScriptProcessor(512, 1, 1)); const dsp = new ShiftDSP(ctx.sampleRate, DEEP.semis, DEEP.grainMs);
      shifter.onaudioprocess = (e) => { const o = e.outputBuffer.getChannelData(0); dsp.process(e.inputBuffer.getChannelData(0), o, o.length); }; }
    if (shifter) { head.connect(shifter); head = shifter; }
    const shelf = (type, f, g) => { const b = mk(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.gain.value = g; head.connect(b); head = b; return b; };
    if (kind === 'filter') { shelf('lowshelf', 180, 7); const pk = shelf('peaking', 1400, -5); pk.Q.value = 0.8; const lp = shelf('lowpass', 2400, 0); lp.Q.value = 0.5; } // no shifter at all: heavy, muffled, darker
    else { shelf('lowshelf', DEEP.lowHz, DEEP.lowDb); shelf('highshelf', DEEP.highHz, DEEP.highDb); }
    head.connect(dest); const track = dest.stream.getAudioTracks()[0]; if (!track) { for (const n of nodes) quiet(() => n.disconnect()); return null; }
    return { mic: t, kind, nodes, shifter, track };
  }
  function dropChain(c) { if (!c) return; for (const n of c.nodes) quiet(() => n.disconnect()); if (c.shifter) { quiet(() => { c.shifter.onaudioprocess = null; }); quiet(() => { if (c.shifter.port) { c.shifter.port.postMessage('stop'); c.shifter.port.close(); } }); } quiet(() => c.track.stop()); c.nodes.length = 0; }
  function drop() { const c = chain; chain = null; if (c) setTimeout(() => dropChain(c), 250); }
  function swap(C) { const pc = C.call && C.call.peerConnection; if (!pc || !pc.getSenders || !sendTrack) return; for (const s of pc.getSenders()) if (!s.track || s.track.kind === 'audio') quiet(() => s.replaceTrack(sendTrack).catch(() => {})); }
  const micOn = () => { if (micTrack) micTrack.enabled = !!settings.get('mic'); };
  async function askMic() {
    const md = typeof navigator !== 'undefined' && navigator.mediaDevices; if (!md || !md.getUserMedia) { state = 'listen-only'; return state; }
    state = 'asking';
    try {
      const s = await md.getUserMedia({ audio: AUDIO, video: false }), t = s.getAudioTracks()[0]; if (!t) throw Object.assign(new Error('no mic'), { name: 'NotFoundError' });
      if (micTrack && micTrack !== t) quiet(() => micTrack.stop()); mic = s; micTrack = t; micOn(); state = 'on';
      t.addEventListener('ended', () => { if (micTrack !== t) return; micTrack = null; mic = null; mine = null; state = 'listen-only'; choose(); }); // unplugged, or the browser took it back
      listenToMe(); choose();
    } catch (e) { state = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'listen-only'; choose(); }
    return state;
  }

  // ---------------------------------------------------------------- calls
  const myId = () => net.myId || '';
  const members = () => { const m = new Map(); if (net.state !== 'online') return m; for (const id of net.peers.keys()) { const p = net.peerIdOf(id); if (p) m.set(id, p); } return m; };
  const whose = (pid, M) => { for (const [id, p] of M) if (p === pid) return id; return null; };
  function hang(id) {
    const C = calls.get(id); if (!C) return; calls.delete(id); unwire(C); C.dead = true;
    quiet(() => C.call.close());
  }
  function later(id) { const b = backoff.get(id) || { at: 0, n: 0 }; b.at = now() + Math.min(15000, 1000 * 2 ** b.n++); backoff.set(id, b); } // 1, 2, 4, 8, 15 s
  function lost(C) { if (C.dead || calls.get(C.id) !== C) return; hang(C.id); later(C.id); } // dropped by the network, not by us: the caller tries again

  function bind(C) {
    const c = C.call;
    c.on('stream', (s) => { if (C.dead || C.stream === s) return; if (C.stream) unwire(C); C.stream = s; C.live = true; backoff.delete(C.id); hear(C); });
    c.on('close', () => lost(C)); c.on('error', () => lost(C));
    calls.set(C.id, C);
  }
  function hear(C) {
    if (typeof Audio !== 'undefined') quiet(() => { const el = new Audio(); el.autoplay = true; el.muted = false; el.srcObject = C.stream; C.el = el; const p = el.play(); if (p && p.catch) p.catch(() => {}); });
    wire(C); regain(C);
  }
  function dial(id, pid) {
    const C = { id, peer: pid, call: null, caller: true, t0: now(), live: false, lvl: 0, pos: null };
    C.call = quiet(() => peer.call(pid, send, { metadata: { gutswing: 3 } })); if (!C.call) { later(id); return; } // our Peer is between servers: wait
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
    waiting.set(call.peer, { call, t: now() }); call.on('close', () => { if (waiting.get(call.peer)?.call === call) waiting.delete(call.peer); });
    sync();
  }
  function attach() { // follow net.js's personal Peer, which it may replace after a network drop
    const p = quiet(() => net.voicePeer && net.voicePeer()) || null; if (p === peer) return; peer = p;
    if (p && p.on) p.on('call', (c) => { if (peer === p) ring(c); else quiet(() => c.close()); });
  }
  // Bring the calls into line with the roster. Safe to run any number of times.
  function sync() {
    if (!started) return; attach(); const M = members(), me = myId(), t = now();
    for (const [id, C] of [...calls]) if (M.get(id) !== C.peer || !peer) hang(id);
    for (const id of [...backoff.keys()]) if (!M.has(id)) backoff.delete(id);
    for (const [pid, w] of [...waiting]) {
      const id = whose(pid, M);
      if (id && id < me && send) { waiting.delete(pid); pickUp(w.call, id); } // the lower ID calls: answer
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
  net.on('roster', sync); net.on('host', () => sync()); net.on('status', () => sync());
  settings.on('mic', micOn); settings.on('voiceVol', () => { for (const C of calls.values()) regain(C); });

  return {
    // Asks for the mic (again, if it was refused, dismissed or missing: a browser that already said no answers at once without a prompt) and starts calling.
    start() { started = true; context(); choose(); sync(); if (!asking && state !== 'on') asking = askMic().finally(() => { asking = null; sync(); }); return asking || Promise.resolve(state); },
    update(listener, headOf) {
      frame++; if (!started) return; context();
      if ((tick -= 1) <= 0) { tick = 60; watch(); sync(); } // about once a second at 72 fps
      if (!ctx) return; const read = frame % 2 === 0;
      for (const C of calls.values()) {
        const p = headOf ? quiet(() => headOf(C.id)) : null; if (p) { C.pos = C.pos ? C.pos.copy(p) : p.clone(); if (C.nodes) place(C.nodes.pan, C.pos); }
        else if (!C.pos && listener && C.nodes && listener.getWorldPosition) { C.pos = listener.getWorldPosition(listener.position.clone()); place(C.nodes.pan, C.pos); } // not seen yet: in your head until they show
        if (read && C.nodes) C.lvl = follow(C.lvl, quiet(() => rms(C.nodes.an)) || 0);
      }
      if (read) myLvl = mine && micTrack && micTrack.enabled ? follow(myLvl, quiet(() => rms(mine.an)) || 0) : follow(myLvl, 0);
    },
    mute(id, on) { if (on) muted.add(id); else muted.delete(id); quiet(() => localStorage.setItem(MUTES, JSON.stringify([...muted].slice(-200)))); const C = calls.get(id); if (C) regain(C); },
    isMuted: (id) => muted.has(id),
    level: (id) => calls.get(id)?.lvl || 0,
    myLevel: () => myLvl,
    get state() { return state; },
    /** Imposter: my outgoing voice pitched down about 4.5 semitones, darker, for everyone who hears me. false = exactly the old path. */
    setDeep(on) { on = !!on; if (on === deep) return; deep = on; choose(); },
    get deep() { return deep; },
    get deepKind() { return chain ? chain.kind : null; }, // for tests and the debug console
    get calls() { return calls; }, // for tests and the debug console
    hangUpAll() { for (const id of [...calls.keys()]) hang(id); for (const w of waiting.values()) quiet(() => w.call.close()); waiting.clear(); },
  };
}
