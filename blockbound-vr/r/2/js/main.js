// BLOCKBOUND VR: boot, landing page, frame loop.
import * as THREE from 'three';
import { settings } from './settings.js';
import { createWorld } from './world.js';
import { VoxelCollider } from './voxelcollider.js';
import { Locomotion } from './locomotion.js';
import { XRInput, ScreenInput } from './xrinput.js';
import { createHands } from './hands.js';
import { createAudio } from './audio.js';
import { createGameplay } from './gameplay.js';

const $ = (id) => document.getElementById(id), V3 = THREE.Vector3;
const params = new URLSearchParams(location.search);
const say = (t, bad) => { $('note').textContent = t; $('note').classList.toggle('bad', !!bad); };

// ---------------------------------------------------------------- renderer
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFramebufferScaleFactor(1.0); renderer.xr.setFoveation(0.75);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(80, 1, 0.05, 400);
rig.add(camera); scene.add(rig);
const fit = () => { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', fit); fit();

// Comfort vignette and the underwater tint: one shell round the head does both.
const shell = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, uniforms: { ring: { value: 0 }, water: { value: 0 } },
  vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying vec3 v;uniform float ring,water;void main(){float a=smoothstep(mix(1.6,.55,ring),mix(1.9,.95,ring),acos(clamp(-normalize(v).z,-1.,1.)))*step(.01,ring);' +
    'vec3 c=mix(vec3(0.),vec3(.05,.22,.38),water);gl_FragColor=vec4(c,max(a,water*.42));}',
})); shell.renderOrder = 100; shell.frustumCulled = false; shell.visible = false; camera.add(shell);

// A small board in front of the eyes for loading and errors inside the headset.
function board(w, h, metres) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  mesh.renderOrder = 99; return { c, g, tex, mesh };
}
const notice = board(1024, 256, 1.0); notice.mesh.position.set(0, -0.05, -1.2); notice.mesh.visible = false; camera.add(notice.mesh);
function showNotice(text, seconds = 4, bad = false) {
  const { g, tex, mesh } = notice; g.clearRect(0, 0, 1024, 256); g.fillStyle = bad ? 'rgba(125,20,10,.92)' : 'rgba(29,26,22,.88)';
  g.beginPath(); g.roundRect(8, 8, 1008, 240, 36); g.fill(); g.fillStyle = '#efe3c6'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 64px "Trebuchet MS",Verdana,sans-serif'; const lines = String(text).split('\n');
  lines.forEach((l, i) => g.fillText(l.slice(0, 40), 512, 128 + (i - (lines.length - 1) / 2) * 76)); tex.needsUpdate = true;
  mesh.visible = true; clearTimeout(mesh.t); if (seconds > 0) mesh.t = setTimeout(() => { mesh.visible = false; }, seconds * 1000);
}
window.__oopsVR = (m) => showNotice('SOMETHING BROKE\n' + String(m).slice(0, 40), 9, true);

// ---------------------------------------------------------------- game objects
let world, collider, hands, audio, gameplay, xrInput, screenInput, input; const loco = new Locomotion(null);
let ready = false, xrOK = false, started = false, entering = false, offered = false, paused = false, recentre = false, snapReady = true, last = 0, spawned = false;

async function boot() {
  const bar = (p, text) => { $('bar').style.width = (p * 100).toFixed(0) + '%'; $('vrText').textContent = text || 'LOADING ' + Math.floor(p * 100) + '%'; };
  bar(0.02);
  let seed = settings.get('seed'); if (!seed) { seed = (Math.random() * 0x7fffffff) | 0 || 1; settings.set('seed', seed); }
  if (params.get('seed')) seed = (parseInt(params.get('seed'), 10) | 0) || seed;
  audio = quietly(createAudio());
  world = await createWorld({ scene, renderer, camera, seed, saveName: settings.get('world') + ':' + seed, settings, onProgress: (p) => bar(0.05 + p * 0.5) });
  collider = new VoxelCollider(world); loco.collider = collider; applyScale();
  xrInput = new XRInput(); input = xrInput;
  hands = createHands({ scene, loco, input: inputProxy });
  gameplay = createGameplay({ scene, camera, world, loco, hands, input: inputProxy, audio, settings });
  loco.onTouch = (...a) => gameplay.onTouch(...a);
  // Start where the player left off, otherwise on dry land near the middle of the world.
  const saved = gameplay.load();
  const start = saved && saved.head ? saved.head : world.spawnPoint();
  startAt = { head: start.clone(), yaw: saved ? saved.yaw || 0 : 0 };
  bar(0.6, 'BUILDING THE WORLD');
  await world.ready(Math.floor(start.x), Math.floor(start.z), 2);
  world.update(0, start); // begin streaming the rest while the page waits
  placePlayer();
  expose();
  bar(1, ''); ready = true; $('bar').style.width = '0';
  await checkXR();
  document.body.classList.add('ready');
  renderer.setAnimationLoop(frame);
  offer();
}
let startAt = null;
// Puts the head at the saved/spawn spot. A saved spot inside a block (the world changed) moves up until it is clear.
function placePlayer() {
  const h = startAt.head.clone();
  for (let i = 0; i < 64; i++) {
    const a = world.getBlock(Math.floor(h.x), Math.floor(h.y), Math.floor(h.z)), b = world.getBlock(Math.floor(h.x), Math.floor(h.y - 1), Math.floor(h.z));
    if (!isSolid(a) && !isSolid(b)) break; h.y += 1;
  }
  loco.localHead.set(0, 1.2 * scale(), 0); loco.teleport(h, startAt.yaw); spawned = true;
}
const isSolid = (id) => collider.solid ? collider.solid(id) : id !== 0 && id !== 8;

// The input object gameplay reads: always the live one (VR or laptop).
const inputProxy = new Proxy({}, { get(_, k) { const v = input[k]; return typeof v === 'function' ? v.bind(input) : v; } });

// Sound must never stop the game: a failing audio call is logged once and skipped.
const NO_LOOP = { setGain() {}, setPos() {}, stop() {} };
function quietly(a) { const o = {}, said = new Set(); for (const k in a) o[k] = typeof a[k] !== 'function' ? a[k] : (...x) => { try { const r = a[k](...x); if (r && typeof r.catch === 'function') r.catch((e) => console.warn('sound', k, e)); return r; } catch (e) { if (!said.has(k)) { said.add(k); console.warn('sound', k, e); } return k === 'loop' ? NO_LOOP : undefined; } }; return o; }

async function checkXR() {
  let why = '';
  if (!navigator.xr) why = 'This browser has no VR. Open the link in the Meta Quest Browser.';
  else { try { xrOK = await navigator.xr.isSessionSupported('immersive-vr'); } catch { xrOK = false; } if (!xrOK) why = 'VR isn\'t available here. Open the link in the Meta Quest Browser.'; }
  $('vr').disabled = !xrOK; $('vrText').textContent = xrOK ? 'PLAY IN VR' : 'NO VR HERE'; if (why) say(why + ' (Or press S to try it on this screen.)'); else say('');
}

// ---------------------------------------------------------------- sessions
const XR_INIT = { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking', 'bounded-floor'] };
async function enter(session) {
  audio.unlock(); const wake = () => audio.unlock(); session.addEventListener('selectstart', wake); session.addEventListener('squeezestart', wake);
  session.addEventListener('end', () => { gameplay.save(); world.save(); document.body.classList.remove('playing'); started = false; entering = false; $('vr').disabled = false; $('vrText').textContent = 'BACK INTO VR'; say('You left the headset view. Your world is saved.'); setTimeout(fit, 50); });
  session.addEventListener('visibilitychange', () => { paused = session.visibilityState !== 'visible'; if (!paused) recentre = true; else { gameplay.save(); world.save(); } });
  await renderer.xr.setSession(session); renderer.xr.getReferenceSpace().addEventListener('reset', () => { recentre = true; });
  try { if (session.supportedFrameRates && [...session.supportedFrameRates].includes(72)) await session.updateTargetFrameRate(72); } catch { /* keep the headset's rate */ }
  begin(xrInput);
}
async function play() {
  if (!ready || started || entering) return; if (params.has('screen')) { screenTest(); return; } if (!xrOK) return;
  audio.unlock(); entering = true; $('vr').disabled = true;
  try { await enter(await navigator.xr.requestSession('immersive-vr', XR_INIT)); } catch (e) { $('vr').disabled = false; say("Couldn't start VR: " + e.message, true); } finally { entering = false; }
}
$('page').addEventListener('click', play);
// Meta Quest Browser: offerSession() makes the browser show its own Enter VR as soon as the page has loaded.
async function offer() {
  if (offered || !xrOK || typeof navigator.xr.offerSession !== 'function' || renderer.xr.isPresenting || started) return; offered = true; let session;
  try { session = await navigator.xr.offerSession('immersive-vr', XR_INIT); } catch { return; }
  if (renderer.xr.isPresenting || started || entering) { session.end().catch(() => {}); return; }
  entering = true; $('vr').disabled = true; try { await enter(session); } catch (e) { $('vr').disabled = false; say("Couldn't start VR: " + e.message, true); } finally { entering = false; }
}
function screenTest() { if (!ready || started) return; audio.unlock(); begin(screenInput ||= new ScreenInput(canvas)); document.body.classList.add('screen'); canvas.focus(); }
addEventListener('keydown', (e) => {
  if (e.code === 'KeyQ' && document.body.classList.contains('screen') && started) { document.body.classList.remove('screen', 'playing'); started = false; gameplay.save(); world.save(); if (document.pointerLockElement) document.exitPointerLock(); }
  else if (e.code === 'KeyS' && !started && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) screenTest();
});
function begin(which) { input = which; camera.rotation.set(0, 0, 0); document.body.classList.add('playing'); started = true; paused = false; recentre = true; last = 0; }
addEventListener('pagehide', () => { try { gameplay.save(); world.save(); } catch { /* best effort */ } });
document.addEventListener('visibilitychange', () => { if (document.hidden && gameplay) { gameplay.save(); world.save(); } });

// ---------------------------------------------------------------- one step of the game
function feed(dt, frame) {
  const ok = input.sample(frame, frame ? renderer.xr.getReferenceSpace() : null, dt); if (!ok) return false;
  // The player is S times their real size (settings.playerScale): every tracked position grows by S around the floor origin.
  const S = scale();
  loco.localHead.copy(input.head.pos).multiplyScalar(S); loco.localHeadRotation.copy(input.head.quat);
  for (const s of ['left', 'right']) { loco[s].local.copy(input[s].pos).multiplyScalar(S); loco[s].localRotation.copy(input[s].quat); }
  if (input.setSwimming) input.setSwimming(!!loco.inWater); // the laptop's fake arms do strokes in water
  return true;
}
function turn(dt) {
  const mode = settings.get('turnMode'), x = input.turnAxis || 0, sp = settings.get('turnSpeed');
  if (mode === 'SNAP') { if (snapReady && Math.abs(x) > 0.7) { snapReady = false; loco.turn(Math.sign(x) * [15, 20, 25, 30, 35, 45, 50, 60, 75, 90][sp]); } else if (Math.abs(x) < 0.35) snapReady = true; }
  else if (mode === 'SMOOTH' && Math.abs(x) > 0.15) loco.turn(x * (40 + sp * 24) * dt);
}
// While the chunk under the player hasn't arrived (fast travel to new ground), hold them still instead of letting them
// fall: UNLOADED is solid for collision, but it is better not to stand on a ghost floor.
function groundReady() { return world.isLoaded(Math.floor(loco.head.x), Math.floor(loco.head.z)); }
function step(dt, frame) {
  if (!paused && feed(dt, frame)) {
    if (recentre) { recentre = false; if (loco.ready) loco.recentre(); else loco.resetHistories(); }
    if (input.left.regained) loco.resetHand(loco.left); if (input.right.regained) loco.resetHand(loco.right);
    turn(dt);
    if (groundReady()) loco.step(dt); else { loco.velocity.set(0, 0, 0); loco.recentre(); }
  }
  applyRig();
}
function applyRig() {
  rig.position.copy(loco.position); rig.quaternion.copy(loco.rotation); rig.scale.setScalar(scale()); // in the headset the camera's own pose is in real metres: the rig's scale makes it S times bigger
  if (!renderer.xr.isPresenting) { camera.position.copy(loco.localHead).multiplyScalar(1 / scale()); camera.quaternion.copy(loco.localHeadRotation); }
  rig.updateMatrixWorld(true);
}
function scale() { const s = +settings.get('playerScale'); return s >= 0.5 && s <= 3 ? s : 1.8; }
function applyScale() { if (loco.setScale) loco.setScale(scale()); }
settings.on('playerScale', () => { applyScale(); if (loco.ready) loco.recentre(); });
function present(dt) {
  world.update(dt, loco.head); hands.update(dt); gameplay.update(dt);
  const u = shell.material.uniforms, want = settings.get('vignette') ? Math.min(1, loco.velocity.length() / 6) : 0;
  u.ring.value += (want - u.ring.value) * Math.min(1, dt * 8); u.water.value = world.underwater(loco.head) ? 1 : 0; shell.visible = u.ring.value > 0.02 || u.water.value > 0;
  audio.setListener(camera);
}
let fpsT = 0, fpsN = 0; window.__fps = 0;
function frame(t, xrFrame) {
  const dt = last ? (t - last) / 1000 : 1 / 72; last = t; if (dt <= 0 || window.__dig.manual) return;
  fpsN++; fpsT += dt; if (fpsT > 1) { window.__fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
  if (started) {
    if (renderer.xr.isPresenting && !xrFrame) return;
    try { step(dt, xrFrame); present(Math.min(dt, 0.1)); } catch (e) { console.error(e); if (!frame.said) { frame.said = true; window.__oops && window.__oops(String(e && e.stack || e)); window.__oopsVR(e && e.message || e); } }
  } else if (spawned) { world.update(Math.min(dt, 0.1), loco.head); rig.position.copy(loco.head); rig.scale.setScalar(1); camera.position.set(0, 0, 0); camera.rotation.set(-0.12, (t / 1000) * 0.03, 0); } // the landing page shows the world slowly turning behind it
  renderer.render(scene, camera);
}

function expose() {
  Object.assign(window.__dig, { THREE, renderer, scene, camera, rig, loco, world, collider, hands, audio, gameplay, settings, input: () => input, begin, screenTest,
    step(dt = 1 / 72, xrFrame = null) { step(dt, xrFrame); present(dt); }, render() { renderer.render(scene, camera); } });
  Object.defineProperty(window.__dig, 'state', { get() { return { started, paused, pos: loco.head.toArray(), xr: renderer.xr.isPresenting, fps: window.__fps, stats: world.stats }; } });
}
window.__dig = { manual: params.has('manual') };
boot().catch((e) => { console.error(e); $('vrText').textContent = "DIDN'T LOAD"; window.__oops && window.__oops('Could not load the game: ' + (e && e.stack || e)); });
