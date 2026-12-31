// GUTSWING: boot, landing page, frame loop.
import * as THREE from 'three';
import { settings } from './settings.js';
import { Collider, Locomotion } from './locomotion.js';
import { XRInput, ScreenInput } from './xrinput.js';
import { Game } from './modes.js';
import { createNet, cleanCode, randomCode, autoName } from './net.js';
import { loadApe, createApe, gripQuat } from './ape.js';
import { loadMonster, createMonsterBody } from './monster.js';
import { createMenu } from './menu.js';
import { loadGore, createGore } from './gore.js';
import { buildWorld } from './world.js';
import { createTerminal } from './terminal.js';
import { createAudio } from './audio.js';
import { createVoice } from './voice.js';

const $ = (id) => document.getElementById(id), V3 = THREE.Vector3, say = (t, bad) => { $('note').textContent = t; $('note').classList.toggle('bad', !!bad); };
const params = new URLSearchParams(location.search);
const FONT = '"Roboto Condensed","Arial Narrow",Impact,Roboto,Arial,sans-serif';

// ---------------------------------------------------------------- renderer
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFramebufferScaleFactor(1.0); renderer.xr.setFoveation(0.7);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(80, 1, 0.05, 140);
rig.add(camera); scene.add(rig);
const fit = () => { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', fit); fit();

// ---------------------------------------------------------------- readouts
const RED = '#a8140c', INK = '#241010';
function board(w, h, metres, order) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: order < 90, toneMapped: false, fog: false, side: THREE.DoubleSide })); mesh.renderOrder = order; return { c, g, tex, mesh, w, h };
}
// Text that shrinks to its space instead of spilling.
function fitText(g, text, x, y, max, size) { g.font = '800 ' + size + 'px ' + FONT; const w = g.measureText(text).width; if (w > max) g.font = '800 ' + Math.floor(size * max / w) + 'px ' + FONT; g.fillText(text, x, y); }
const hud = {
  wrist: board(512, 288, 0.15, 5), big: board(1024, 384, 1.5, 95), key: '', until: 0, age: 0,
  set(mode, time, role, line, force) { // a small butcher's tag tied to the back of the left wrist
    const key = mode + '|' + time + '|' + role + '|' + line; if (key === this.key && !force) return; if (key === this.key) return; this.key = key;
    const { g, tex } = this.wrist; g.clearRect(0, 0, 512, 288);
    g.beginPath(); g.moveTo(52, 6); g.lineTo(506, 6); g.lineTo(506, 282); g.lineTo(52, 282); g.lineTo(6, 226); g.lineTo(6, 62); g.closePath(); g.fillStyle = '#d8c49c'; g.fill(); g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
    g.beginPath(); g.arc(38, 144, 13, 0, 7); g.fillStyle = '#1a0b09'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#a06a35'; g.stroke();
    g.textBaseline = 'middle'; g.fillStyle = INK; g.fillRect(74, 20, 416, 74); g.textAlign = 'left'; g.fillStyle = '#f0dfb9'; fitText(g, mode, 88, 60, time ? 210 : 390, 54); g.textAlign = 'right'; fitText(g, time, 478, 60, 180, 54);
    g.textAlign = 'left'; g.fillStyle = RED; fitText(g, role, 78, 144, 408, 66); g.fillStyle = INK; fitText(g, line, 78, 226, 408, 50); tex.needsUpdate = true;
  },
  flash(title, text, seconds = 3) {
    if (!title && this.until > 0.6 && this.hot) return; // small news never covers big news
    this.hot = !!title; const { g, tex, mesh } = this.big; g.clearRect(0, 0, 1024, 384); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const put = (t, y, size, fill) => { g.font = '800 ' + size + 'px ' + FONT; const w = g.measureText(t).width; if (w > 960) g.font = '800 ' + Math.floor(size * 960 / w) + 'px ' + FONT; g.lineWidth = size * 0.16; g.strokeStyle = 'rgba(16,6,5,.94)'; g.strokeText(t, 512, y); g.fillStyle = fill; g.fillText(t, 512, y); };
    if (title) put(title, text ? 140 : 192, 150, '#f3e3bd'); if (text) put(text, title ? 285 : 192, 66, title ? '#ff8a6a' : '#f3e3bd'); tex.needsUpdate = true;
    // Hang it in the world ahead of the player; it stays put while they look around.
    this.follow = null; mesh.visible = true; this.until = seconds; this.age = 0;
  },
  update(dt) {
    const m = this.big.mesh; if (!m.visible) return; this.until -= dt; this.age += dt; if (this.until <= 0) { m.visible = false; return; }
    if (!this.follow) { _d.set(0, 0, -1).applyQuaternion(loco.headRotation).setY(0); if (_d.lengthSq() < 0.01) _d.set(0, 0, -1); this.follow = _d.normalize().clone(); }
    m.position.copy(loco.head).addScaledVector(this.follow, 2.1); m.position.y += 0.22; m.rotation.set(0, Math.atan2(-this.follow.x, -this.follow.z), 0);
    m.material.opacity = Math.min(1, this.age * 6, this.until * 2.5); const s = 1 + 0.25 * Math.max(0, 1 - this.age * 7); m.scale.setScalar(s);
  },
};
const _d = new V3(), _q = new THREE.Quaternion(), _s = new V3();
// Drawn over the forearm fur, and only from its own side, so the arm can bend any way without swallowing it.
hud.wrist.mesh.material.depthTest = false; hud.wrist.mesh.material.side = THREE.FrontSide; hud.wrist.mesh.renderOrder = 80;
hud.big.mesh.visible = false; scene.add(hud.big.mesh, hud.wrist.mesh);
const oopsBoard = board(1024, 384, 1.1, 99); oopsBoard.mesh.position.set(0, -0.15, -1.2); oopsBoard.mesh.visible = false; camera.add(oopsBoard.mesh);
window.__oopsVR = (m) => {
  const { g, tex, mesh } = oopsBoard; g.fillStyle = '#7d0c06'; g.fillRect(0, 0, 1024, 384); g.fillStyle = '#fff1d6'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = '800 48px ' + FONT; g.fillText('SOMETHING BROKE', 40, 30); g.font = '30px monospace';
  for (let i = 0; i < 6; i++) g.fillText(m.slice(i * 52, i * 52 + 52), 40, 110 + i * 42); tex.needsUpdate = true; mesh.visible = true; clearTimeout(mesh.t); mesh.t = setTimeout(() => { mesh.visible = false; }, 9000);
};

// Blackout for teleports, and the optional comfort vignette. One shell round the head does both.
const shell = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, uniforms: { black: { value: 0 }, ring: { value: 0 } },
  vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying vec3 v;uniform float black,ring;void main(){float a=smoothstep(mix(1.6,.55,ring),mix(1.9,.95,ring),acos(clamp(-normalize(v).z,-1.,1.)));gl_FragColor=vec4(0.,0.,0.,max(black,a*step(.01,ring)));}',
})); shell.renderOrder = 100; shell.frustumCulled = false; shell.visible = false; camera.add(shell);
const fade = { v: 0, dir: 0, go: null, start(go) { if (this.go) this.go(); this.go = go; this.dir = 1; }, update(dt) {
  if (this.dir > 0) { this.v = Math.min(1, this.v + dt * 9); if (this.v >= 1) { const g = this.go; this.go = null; this.dir = -1; if (g) g(); } } else if (this.dir < 0) { this.v = Math.max(0, this.v - dt * 5); if (this.v <= 0) this.dir = 0; }
  const want = settings.get('vignette') ? Math.min(1, loco.velocity.length() / 6) : 0, u = shell.material.uniforms; u.ring.value += (want - u.ring.value) * Math.min(1, dt * 8); u.black.value = this.v; shell.visible = this.v > 0 || u.ring.value > 0.02;
} };

// ---------------------------------------------------------------- the landing tag
let where = params.get('room') ? 'private' : 'public', ready = false, xrOK = false, started = false, offered = false, offering = false;
const roomParam = cleanCode(params.get('room'));
// Nobody types a name to play: the first visit gets one, Gorilla Tag style, and keeps it. The computer's NAME tab changes it.
// (A web page can't read the Meta username; only the native Platform SDK of a store build can.)
if (!settings.get('name')) settings.set('name', autoName());
const showName = () => { $('youName').textContent = String(settings.get('name')).toUpperCase(); }; showName(); settings.on('name', showName);
$('code').value = roomParam || '';
const MIC = { asking: 'Allow the microphone so the room can hear you. You hear them either way.', on: 'Voice chat is on. Mute anyone from the computer.', denied: 'Mic blocked: you still hear everyone. Allow it in the site settings to talk.', 'listen-only': 'No microphone found: you still hear everyone.' };
const micHint = () => { const v = voice ? voice.state : 'off'; $('micHint').textContent = v === 'on' && !settings.get('mic') ? 'Voice chat is on. Your mic is off.' : MIC[v] || ''; }; settings.on('mic', micHint);
const HINT = { public: 'Whoever is on. Bots fill in for Tag, Infection and Rot.', private: 'Only apes with the code. No bots.', solo: 'Just you, and whatever lives in the maps.' };
const GHINT = { goo: 'Neon slime. Nothing comes off.', bloody: 'Blood, but everybody stays in one piece.', feral: 'Arms, ribs, everything.' };
function paint() {
  for (const b of $('where').children) b.setAttribute('aria-pressed', b.dataset.v === where); for (const b of $('gore').children) b.setAttribute('aria-pressed', b.dataset.v === settings.get('gore'));
  $('whereHint').textContent = HINT[where]; $('goreHint').textContent = GHINT[settings.get('gore')]; $('codeRow').hidden = where !== 'private'; if (where === 'private' && !$('code').value) $('code').value = randomCode();
}
$('where').onclick = (e) => { if (e.target.dataset.v) { where = e.target.dataset.v; paint(); } };
$('gore').onclick = (e) => { if (e.target.dataset.v) settings.set('gore', e.target.dataset.v); }; settings.on('gore', paint);
$('copy').onclick = async () => { const c = cleanCode($('code').value); if (!c) return say('Codes are 4 to 10 letters or numbers.', true); const u = location.origin + location.pathname + '?room=' + c; try { await navigator.clipboard.writeText(u); say('Copied. Send it to a friend: ' + u); } catch { say(u); } };
$('tag').onsubmit = (e) => e.preventDefault();
// Checks the tag, then heads for the chosen room. The game is playable offline while that happens.
function check() {
  if (where === 'private' && !cleanCode($('code').value)) { say("That code won't work. Use 4 to 10 letters or numbers.", true); $('code').focus(); return false; } return true;
}
function travel() {
  say(''); const c = cleanCode($('code').value), at = net.room; if (where === 'solo') { if (net.state !== 'offline') net.leave(); return; }
  if (net.state === 'online' && (where === 'public' ? !at.code : at.code === c)) return; if (where === 'public') net.joinPublic(); else net.joinPrivate(c);
}
paint();
if ($('keys') && !/>M</.test($('keys').innerHTML)) $('keys').insertAdjacentHTML('beforeend', ' &nbsp; <b>M</b> menu &nbsp; <b>R</b> throw fire (Fire Guy) &nbsp; hold a <b>MOUSE BUTTON</b> to grab (monster)');

// ---------------------------------------------------------------- game objects
let world, collider, game, net, terminal, menu, gore, xrInput, screenInput, input, audio, voice; const loco = new Locomotion(null);
let area = '', ambience = null, paused = false, recentre = false, snapReady = true, last = 0, simT = 0;
const tips = [new THREE.Vector3(), new THREE.Vector3()], fingertips = () => { const me = game.view.mine; if (!me || !me.ok) return null; me.ape.fingertip('left', tips[0]); me.ape.fingertip('right', tips[1]); return tips; }; // the index fingers press the computer's keys
const headOf = (id) => { const p = game.view.poseOf(id); return p ? p.head.pos : null; }; // where a player's voice comes from, ape or monster
const profile = () => ({ name: settings.get('name') || 'YOU', color: [settings.get('colorR'), settings.get('colorG'), settings.get('colorB')] });
// Sound must never stop the game: a failing audio call is logged once and skipped.
const NO_LOOP = { setGain() {}, setPos() {}, stop() {} };
function quietly(a) { const o = {}, said = new Set(); for (const k in a) o[k] = typeof a[k] !== 'function' ? a[k] : (...x) => { try { const r = a[k](...x); if (r && typeof r.catch === 'function') r.catch((e) => console.warn('sound', k, e)); return r; } catch (e) { if (!said.has(k)) { said.add(k); console.warn('sound', k, e); } return k === 'loop' ? NO_LOOP : undefined; } }; return o; }
function slap(surface, pos, gain, bone) { const t = bone ? 'bone' : surface ? surface.type : 'dirt'; audio.play('slap_' + (t === 'ice' ? 'concrete' : t), { pos, gain, rate: 0.9 + Math.random() * 0.22 }); }

async function boot() {
  if (typeof DecompressionStream === 'undefined') { $('vrText').textContent = 'BROWSER TOO OLD'; say('Update your browser, then reload. On Quest: Settings, System, Software update.', true); return; }
  const marks = { world: 0, ape: 0, monster: 0, gore: 0, net: 0 }, weight = { world: 0.46, ape: 0.26, monster: 0.14, gore: 0.1, net: 0.04 };
  const show = () => { let p = 0; for (const k in marks) p += marks[k] * weight[k]; $('bar').style.width = (p * 100).toFixed(0) + '%'; $('vrText').textContent = 'LOADING ' + Math.floor(p * 100) + '%'; };
  // Real bytes where the browser tells us, finished parts otherwise.
  const seen = watchDownloads((name, f) => { const k = /^world/.test(name) ? 'world' : /^(monster|choir|knuckle|tallow)/.test(name) ? 'monster' : /^gore/.test(name) ? 'gore' : 'ape'; marks[k] = Math.max(marks[k], Math.min(0.9, f * 0.9)); show(); });
  const part = (k, p) => p.then((v) => { marks[k] = 1; show(); return v; }); show();
  net = createNet({ getProfile: profile }); audio = quietly(createAudio()); const loud = () => audio.setVolume(settings.get('volume')); loud(); settings.on('volume', loud);
  voice = createVoice({ net, audio, settings });
  const [w] = await Promise.all([part('world', buildWorld(scene, renderer)), part('ape', loadApe()), part('monster', loadMonster()), part('gore', loadGore()), part('net', Promise.race([net.init(), new Promise((r) => setTimeout(r, 5000))]).catch(() => {}))]); seen();
  world = w; collider = loco.collider = new Collider(world.colliderGeometry, world.surfaceOf); gore = createGore(scene, world); xrInput = new XRInput();
  input = xrInput; loco.onTouch = (side, speed, surface, pos) => {
    const my = game.view.mine, bone = my && my.claw[side]; if (speed > 0.25) slap(surface, pos, Math.min(1, 0.12 + speed * 0.11), bone); input.pulse(side, Math.min(1, 0.12 + speed * 0.1), 14 + Math.min(50, speed * 7));
  };
  game = new Game({ world, collider, loco, audio, gore, hud, settings, scene, input, createApe, createMonsterBody, net, profile, slap, fade: (go) => fade.start(go) }); game.voice = voice;
  const handlers = { tipRadius: 0.012,
    startMode: (id) => { if (!game.start(id)) terminal.setStatus('HOST PICKS THE MODE'); }, joinPrivate: (c) => { c = cleanCode(c || randomCode()); if (c) { where = 'private'; $('code').value = c; paint(); net.joinPrivate(c); } else terminal.setStatus('4 TO 10 LETTERS OR NUMBERS'); },
    joinPublic: () => { where = 'public'; paint(); net.joinPublic(); }, leave: () => { where = 'solo'; paint(); net.leave(); }, sound: (name, pos) => audio.play(name, { pos }), kick: (id) => net.kick(id), isHost: () => net.isHost,
    mute: (id, on) => voice.mute(id, on), isMuted: (id) => voice.isMuted(id), talking: (id) => (id === net.myId ? voice.myLevel() : voice.level(id)) > 0.12, voiceState: () => voice.state,
    getStatus: () => ({ state: net.state, code: net.room ? net.room.code : null, private: !!(net.room && net.room.private), players: net.players(), isHost: net.isHost }),
  };
  terminal = createTerminal(world, settings, handlers); scene.add(terminal.group);
  menu = createMenu({ scene, settings, audio, getState: () => game.menuState(), onBecome: (kind) => { game.become(kind); menu.close(); }, onGorilla: () => { game.gorilla(); menu.close(); }, onStump: () => { game.stump(); menu.close(); } });
  if (menu.group && !menu.group.parent) scene.add(menu.group);
  net.on('status', (t) => { terminal.setStatus(t); say(t); if (started) hud.flash('', t, 2.5); }); net.on('kicked', (why) => { say(why, true); terminal.setStatus(why); hud.flash('OUT', why, 6); });
  for (const k of ['colorR', 'colorG', 'colorB', 'name']) settings.on(k, () => net.updateProfile());
  world.update(0.016, loco.head); applyRig(); expose();
  await renderer.compileAsync(scene, camera).catch(() => {});
  ready = true; $('bar').style.width = '0'; $('screen').disabled = false; await checkXR(); renderer.setAnimationLoop(frame);
  // Ask for the mic now, on the flat page, so the prompt never pops up inside the headset; then let the browser offer VR itself.
  const asked = voice.start(); micHint(); asked.then(micHint, micHint); Promise.race([asked, new Promise((r) => setTimeout(r, 5000))]).then(offer, offer);
}
// Follows fetch() bodies so the bar moves with the big files.
function watchDownloads(cb) {
  const real = window.fetch; window.fetch = async (...a) => {
    const r = await real(...a), u = String(a[0].url || a[0]); if (!/assets\//.test(u) || !r.ok || !r.body) return r;
    const total = +r.headers.get('content-length') || 0, name = u.split('/').pop(); if (total < 200000 || r.headers.get('content-encoding')) return r; let got = 0;
    return new Response(r.body.pipeThrough(new TransformStream({ transform(c, k) { got += c.length; cb(name, got / total); k.enqueue(c); } })), { headers: r.headers, status: r.status });
  }; return () => { window.fetch = real; };
}
async function checkXR() {
  let why = ''; if (!window.isSecureContext) why = 'VR needs an https:// link. Open the real one.'; else if (!navigator.xr) why = "This browser can't do VR. Open this page in the Meta Quest Browser on your headset.";
  else try { xrOK = await navigator.xr.isSessionSupported('immersive-vr'); if (!xrOK) why = 'No headset found. On Quest, open this page in the Meta Quest Browser.'; } catch { why = 'VR is blocked for this page. Check the site permissions.'; }
  $('vr').disabled = !xrOK; $('vrText').textContent = xrOK ? 'PLAY IN VR' : 'NO VR HERE'; if (why) say(why); else if (!$('note').textContent) say('Ready.');
}

// ---------------------------------------------------------------- sessions
const XR_INIT = { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking', 'bounded-floor'] };
// Both ways into the headset end here: the PLAY button, and the browser's own Enter VR that offerSession() puts up.
async function enter(session) {
  audio.unlock(); // the mic was asked for on the flat page (load, PLAY): never from inside the headset
  const wake = () => audio.unlock(); session.addEventListener('selectstart', wake); session.addEventListener('squeezestart', wake); // an offered session began without a click on the page: the first trigger wakes the sound
  session.addEventListener('end', () => { document.body.classList.remove('playing'); started = false; $('vr').disabled = false; $('vrText').textContent = 'BACK INTO VR'; say(net.room && net.room.code ? 'You left the headset view. Room ' + net.room.code + ' is still open here.' : 'You left the headset view.'); setTimeout(fit, 50); });
  session.addEventListener('visibilitychange', () => { paused = session.visibilityState !== 'visible'; if (!paused) recentre = true; });
  await renderer.xr.setSession(session); renderer.xr.getReferenceSpace().addEventListener('reset', () => { recentre = true; });
  try { if (session.supportedFrameRates && [...session.supportedFrameRates].includes(72)) await session.updateTargetFrameRate(72); } catch { /* the headset keeps its own rate */ }
  begin(xrInput);
}
$('vr').onclick = async () => {
  if (!ready || !xrOK || !check()) return; audio.unlock(); voice.start().then(micHint, micHint); micHint(); $('vr').disabled = true; // a mic prompt that was dismissed comes back here, still on the flat page
  try { await enter(await navigator.xr.requestSession('immersive-vr', XR_INIT)); } catch (e) { $('vr').disabled = false; say("Couldn't start VR: " + e.message + (offering ? ' Or use the Enter VR button the browser shows.' : ''), true); }
};
// Meta Quest Browser: offerSession() makes the browser itself show Enter VR as soon as the link has loaded. Once per page.
async function offer() {
  if (offered || !xrOK || !navigator.xr || typeof navigator.xr.offerSession !== 'function' || renderer.xr.isPresenting || started) return; offered = offering = true; let session;
  try { session = await navigator.xr.offerSession('immersive-vr', XR_INIT); } catch { return; /* declined or withdrawn: the PLAY button still works */ } finally { offering = false; }
  if (renderer.xr.isPresenting || started || !check()) { session.end().catch(() => {}); return; }
  $('vr').disabled = true; try { await enter(session); } catch (e) { $('vr').disabled = false; say("Couldn't start VR: " + e.message, true); }
}
$('screen').onclick = () => { if (!ready || !check()) return; audio.unlock(); voice.start().then(micHint, micHint); micHint(); begin(screenInput ||= new ScreenInput(canvas)); document.body.classList.add('screen'); canvas.focus(); };
addEventListener('keydown', (e) => { if (e.code === 'KeyQ' && document.body.classList.contains('screen') && started) { document.body.classList.remove('screen', 'playing'); started = false; if (document.pointerLockElement) document.exitPointerLock(); } });
function begin(which) { input = which; game.useInput(which); document.body.classList.add('playing'); started = true; paused = false; loco.ready = false; recentre = true; last = 0; travel(); }

// ---------------------------------------------------------------- one step of the game
function feed(dt, frame) {
  const ok = input.sample(frame, frame ? renderer.xr.getReferenceSpace() : null, dt); if (!ok) return false;
  loco.localHead.copy(input.head.pos); loco.localHeadRotation.copy(input.head.quat);
  for (const s of ['left', 'right']) { loco[s].local.copy(input[s].pos); loco[s].localRotation.copy(input[s].quat); }
  return true;
}
function turn(dt) {
  const mode = settings.get('turnMode'), x = input.turnAxis, sp = settings.get('turnSpeed');
  if (mode === 'SNAP') { if (snapReady && Math.abs(x) > 0.7) { snapReady = false; loco.turn(Math.sign(x) * [15, 20, 25, 30, 35, 45, 50, 60, 75, 90][sp]); } else if (Math.abs(x) < 0.35) snapReady = true; }
  else if (mode === 'SMOOTH' && Math.abs(x) > 0.15) loco.turn(x * (40 + sp * 24) * dt);
}
function step(dt, frame) {
  if (!paused && feed(dt, frame)) {
    if (recentre) { recentre = false; if (loco.ready) loco.recentre(); else loco.resetHistories(); }
    if (input.left.regained) loco.resetHand(loco.left); if (input.right.regained) loco.resetHand(loco.right);
    turn(dt); loco.step(dt);
  }
  if (!paused && input.menuPressed) menu.toggle(loco.head, loco.headRotation);
  game.view.mute = input.busy = menu.isOpen; // no punching people by accident while pressing buttons
  if (!paused || (net.state === 'online' && net.peers.size)) { game.update(Math.min(dt, 0.1)); const tip = fingertips(); terminal.update(dt, tip); menu.update(dt, tip, menu.isOpen ? pointer() : null); }
  simT = performance.now(); applyRig();
}
// The right hand's pointer in world space, only wanted while the menu is up.
const ray = { origin: new V3(), dir: new V3(), pressed: false };
function pointer() {
  const a = input.aim; if (!a.ok) return null;
  ray.origin.copy(a.pos).applyQuaternion(loco.rotation).add(loco.position); ray.dir.set(0, 0, -1).applyQuaternion(a.quat).applyQuaternion(loco.rotation); ray.pressed = a.pressed; return ray;
}
function applyRig() { rig.position.copy(loco.position); rig.quaternion.copy(loco.rotation); if (!renderer.xr.isPresenting) { camera.position.copy(loco.localHead); camera.quaternion.copy(loco.localHeadRotation); } rig.updateMatrixWorld(true); }
// Worn like a watch: face out of the back of the left hand, text running towards the fingers.
const FLAT = gripQuat(new THREE.Quaternion(), 'left', new V3(0, 0, -1), new V3(0, -1, 0)).invert();
const TIE = FLAT.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(0, 0, -1), new V3(-1, 0, 0), new V3(0, 1, 0)))), TIE_AT = new V3(0, 0.1, 0.13).applyQuaternion(FLAT);
function present(dt) {
  game.present(dt, loco.head); world.update(dt, loco.head); fade.update(dt); hud.update(dt);
  const w = hud.wrist.mesh, h = loco.left; w.visible = started;
  if (started && input === screenInput) { w.scale.setScalar(1.5); w.quaternion.copy(loco.headRotation); w.position.copy(_s.set(-0.52, 0.34, -0.55).applyQuaternion(loco.headRotation)).add(loco.head); } // no wrists on a laptop: pin it to the corner
  else if (started) { w.scale.setScalar(0.85); w.quaternion.copy(h.rotation).multiply(TIE); _s.copy(TIE_AT).applyQuaternion(h.rotation); w.position.copy(h.last).add(_s); }
  audio.setListener(camera); voice.update(camera, headOf);
  const a = world.areaAt(loco.head); if (started && a !== area) { area = a; if (ambience) ambience.stop(); ambience = audio.loop('ambience_' + a, { gain: 0.5 }); }
}
function frame(t, xrFrame) {
  const dt = last ? (t - last) / 1000 : 1 / 72; last = t; if (dt <= 0 || window.__gut.manual) return;
  if (started) { if (renderer.xr.isPresenting && !xrFrame) return; step(dt, xrFrame); present(Math.min(dt, 0.1)); renderer.render(scene, camera); } else voice.update(camera, headOf); // out of the game, the room's voices keep going
}
// A hosting tab that stops being drawn still owes its guests a running round.
setInterval(() => { if (!game || !net || window.__gut.manual || net.state !== 'online' || !net.isHost || !net.peers.size) return; let late = Math.min(1.1, (performance.now() - simT) / 1000); if (late < 0.4) return; for (; late > 0; late -= 1 / 30) game.update(1 / 30); simT = performance.now(); }, 200);

function expose() {
  Object.assign(window.__gut, { THREE, renderer, scene, camera, rig, loco, game, net, world, collider, hud, gore, terminal, menu, audio, voice, settings, input: () => input, begin, present,
    step(dt = 1 / 72, xrFrame = null) { step(dt, xrFrame); }, render() { renderer.render(scene, camera); } });
  Object.defineProperty(window.__gut, 'state', { get() { return { paused, started, area, S: game.view.S, sim: game.sim, pos: loco.head.toArray(), xr: renderer.xr.isPresenting }; } });
}
window.__gut = { manual: params.has('manual') };
boot().catch((e) => { console.error(e); $('vrText').textContent = "DIDN'T LOAD"; window.__oops('Could not load the game: ' + (e && e.message || e)); });
