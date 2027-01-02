// Reads the headset and controllers (XRInput) or mouse and keyboard (ScreenInput, the laptop test) into one shape.
//
//   input.head                     { pos: Vector3, quat: Quaternion }            rig space (the XR reference space)
//   input.left / input.right       per hand, rig space:
//     pos, quat                    the controller grip pose (the point that touches things)
//     trigger, grip                0..1 analog
//     stick {x, y}                 thumbstick, -1..1 (xr-standard: pushing forward is y = -1)
//     a, b                         held: A/X (button 4) and B/Y (button 5)
//     triggerDown, triggerUp, gripDown, gripUp, aDown, bDown   true for the one frame it was pressed / released
//     stickFlick                   -1 / +1 for the one frame the stick was flicked left / right past 0.7 (else 0)
//     connected, regained          tracked now; tracking came back this frame (call loco.resetHand)
//     fingers {index, grip, thumb} 0..1 curl for the hand model (smoothed): index follows the trigger, grip the grip,
//                                  thumb bends when A/B or the stick is touched (0.8) or pressed (1), less on the thumb rest
//     touch {trigger, a, b, stick, rest}  xr-standard touch sensors (true while the finger is on it, pressed included)
//     stickPressed                 the thumbstick is clicked in
//   input.turnAxis                 right stick x (snap/smooth turn). The left stick never moves or turns the player.
//   input.menuPressed              one frame: the left MENU button only (Y opens the backpack since update 2); laptop M
//   input.aim {pos, quat, ok}      pointing ray, rig space, -Z forward: right controller ray in VR, the head on the laptop
//   input.aimLeft {pos, quat, ok}  left controller ray (VR only)
//   input.hotbarDelta              laptop: mouse wheel steps this frame (+1 = next slot). Always 0 in VR (use stickFlick / A).
//   input.hotbarSet                laptop: 0..8 for the frame a number key 1-9 went down, else -1. Always -1 in VR.
//   input.screen                   true for ScreenInput
//   input.pulse(side, strength 0..1, ms)   haptics (no-op on the laptop)
//   input.sample(frame, refSpace, dt) -> true when the head pose is valid
//
// Grip space (WebXR): origin in the middle of the fist, -Z out of the thumb end of the fist (along the controller
// handle), -Y the way straight fingers point, +X the back of the right hand / the palm of the left hand.
import { Vector3, Quaternion, Euler, Matrix4 } from 'three';
import { tuneQuat } from './hands.js';

const LOST_AFTER = 0.25;
const ON = 0.55, OFF = 0.35; // analog press / release (hysteresis)

const makeHand = (side) => ({
  side, pos: new Vector3(side === 'left' ? -0.25 : 0.25, 1.1, -0.3), quat: new Quaternion(),
  trigger: 0, grip: 0, stick: { x: 0, y: 0 }, a: false, b: false,
  triggerDown: false, triggerUp: false, gripDown: false, gripUp: false, aDown: false, bDown: false, stickFlick: 0,
  connected: false, regained: false, fingers: { index: 0.15, grip: 0.15, thumb: 0.15 }, lost: 0,
  touch: { trigger: false, a: false, b: false, stick: false, rest: false }, stickPressed: false,
  _t: false, _g: false, _a: false, _b: false, _f: 0,
});
// Edge flags from this frame's raw values.
function edges(h, trigger, grip, a, b, sx) {
  const t = h._t ? trigger > OFF : trigger > ON, g = h._g ? grip > OFF : grip > ON;
  h.triggerDown = t && !h._t; h.triggerUp = !t && h._t; h.gripDown = g && !h._g; h.gripUp = !g && h._g;
  h.aDown = a && !h._a; h.bDown = b && !h._b; h._t = t; h._g = g; h._a = h.a = a; h._b = h.b = b;
  h.trigger = trigger; h.grip = grip;
  const f = sx > 0.7 ? 1 : sx < -0.7 ? -1 : Math.abs(sx) < 0.35 ? 0 : h._f; h.stickFlick = f !== 0 && f !== h._f ? f : 0; h._f = f;
}

// The left controller's MENU button. Quest 3 reports it at 12, Quest 2 at 7 of exactly 8. On any longer list 7 is a
// touch sensor, so it must not count. Y (5) is NOT the menu (update 3): it opens the backpack / the station.
export function menuDown(b) {
  const on = (i) => !!(b[i] && b[i].pressed);
  return b.length >= 13 ? on(12) : b.length === 8 ? on(7) : false;
}

// Grip-space quaternion that makes the drawn hand (hands.js, tune included) point its fingers along `fingers` with the
// palm facing `palm` (both rig space). For the laptop's pretend arms.
const _X = new Vector3(), _Y = new Vector3(), _Z = new Vector3(), _M = new Matrix4(), _tq = new Quaternion();
export function gripQuat(out, side, fingers, palm) {
  const s = side === 'left' ? -1 : 1;
  _Y.copy(fingers).normalize().negate();                                  // fingers = -Y
  _X.copy(palm).multiplyScalar(-s); _X.addScaledVector(_Y, -_X.dot(_Y)).normalize(); // back of the hand = +X (right)
  _Z.crossVectors(_X, _Y);
  out.setFromRotationMatrix(_M.makeBasis(_X, _Y, _Z));
  return out.multiply(tuneQuat(side, _tq).invert());                       // so the tuned drawn hand lands there
}

class BaseInput {
  constructor() {
    this.head = { pos: new Vector3(0, 1.5, 0), quat: new Quaternion() };
    this.left = makeHand('left'); this.right = makeHand('right');
    this.turnAxis = 0; this.menuPressed = false; this._menuWas = true; // held since before the game started: not a press
    this.aim = { pos: new Vector3(), quat: new Quaternion(), ok: false, pressed: false };
    this.aimLeft = { pos: new Vector3(), quat: new Quaternion(), ok: false };
    this.hotbarDelta = 0; this.hotbarSet = -1; this.screen = false; this.tracked = false;
  }
  _menu(down) { this.menuPressed = down && !this._menuWas; this._menuWas = down; }
  pulse() {}
  setSwimming() {}
}

export class XRInput extends BaseInput {
  constructor() {
    super();
    this.sources = { left: null, right: null };
    this._nextPulse = { left: 0, right: 0 };
  }
  sample(frame, refSpace, dt) {
    const viewer = frame.getViewerPose(refSpace);
    if (viewer) { this.head.pos.copy(viewer.transform.position); this.head.quat.copy(viewer.transform.orientation); }
    this.sources.left = this.sources.right = null; this.turnAxis = 0; this.tracked = !!viewer; this.hotbarDelta = 0; this.hotbarSet = -1;
    for (const src of frame.session.inputSources) {
      if (src.handedness !== 'left' && src.handedness !== 'right') continue;
      // With controllers in hand Quest may list tracked hands as well; the controller wins.
      const had = this.sources[src.handedness];
      if (had && had.gamepad && !had.hand) continue;
      this.sources[src.handedness] = src;
    }
    this._hand(this.left, frame, refSpace, dt); this._hand(this.right, frame, refSpace, dt);
    const left = this.sources.left, lp = left && !left.hand && left.gamepad; this._menu(!!lp && menuDown(lp.buttons));
    const r = this.sources.right, rp = r && r.targetRaySpace && frame.getPose(r.targetRaySpace, refSpace), A = this.aim; A.ok = !!rp;
    if (rp) { A.pos.copy(rp.transform.position); A.quat.copy(rp.transform.orientation); } A.pressed = this.right.trigger > ON;
    const lr = left && left.targetRaySpace && frame.getPose(left.targetRaySpace, refSpace), B = this.aimLeft; B.ok = !!lr;
    if (lr) { B.pos.copy(lr.transform.position); B.quat.copy(lr.transform.orientation); }
    this.turnAxis = this.right.stick.x;
    return !!viewer;
  }
  _hand(h, frame, refSpace, dt) {
    const src = this.sources[h.side], space = src && (src.gripSpace || src.targetRaySpace);
    const pose = space && frame.getPose(space, refSpace);
    h.regained = false;
    if (!pose) { // asleep, out of view or unpaired: leave the hand where it was, let go of everything
      h.lost += dt; if (h.lost > LOST_AFTER) h.connected = false;
      h.stick.x = h.stick.y = 0; edges(h, 0, 0, false, false, 0);
      const t = h.touch; t.trigger = t.a = t.b = t.stick = t.rest = false; h.stickPressed = false;
      return;
    }
    if (!h.connected) h.regained = true;
    h.connected = true; h.lost = 0;
    h.quat.copy(pose.transform.orientation);
    h.pos.copy(pose.transform.position);
    const pad = src.gamepad, f = h.fingers, k = Math.min(1, dt * 18);
    let index = 0.2, grip = 0.2, thumb = 0.2, tv = 0, gv = 0, a = false, b = false, sx = 0, sy = 0;
    const tc = h.touch; tc.trigger = tc.a = tc.b = tc.stick = tc.rest = false; h.stickPressed = false;
    if (pad && !src.hand) {
      const bt = pad.buttons, on = (i) => !!(bt[i] && (bt[i].touched || bt[i].pressed)), down = (i) => !!(bt[i] && bt[i].pressed);
      tv = bt[0] ? bt[0].value : 0; gv = bt[1] ? bt[1].value : 0;
      a = !!(bt[4] && bt[4].pressed); b = !!(bt[5] && bt[5].pressed); // xr-standard: 4 is A or X, 5 is B or Y
      const ax = pad.axes; if (ax.length >= 4) { sx = ax[2]; sy = ax[3]; } else if (ax.length >= 2) { sx = ax[0]; sy = ax[1]; }
      index = Math.max(tv, on(0) ? 0.35 : 0.08);
      grip = Math.max(gv, 0.12);
      // xr-standard: 3 thumbstick, 4 A/X, 5 B/Y, 6 thumb rest (a touch sensor on Quest)
      tc.trigger = on(0); tc.stick = on(3); tc.a = on(4); tc.b = on(5); tc.rest = on(6); h.stickPressed = down(3);
      thumb = down(3) || down(4) || down(5) ? 1 : tc.stick || tc.a || tc.b ? 0.8 : tc.rest ? 0.45 : 0.1;
    } else if (src.hand) { // hand tracking: pinch is the trigger, a fist is the grip
      const pinch = this._joints(src.hand, frame, refSpace, 'thumb-tip', 'index-finger-tip'), fist = this._joints(src.hand, frame, refSpace, 'wrist', 'middle-finger-tip');
      if (pinch > 0) tv = clamp01((0.045 - pinch) / 0.03);
      if (fist > 0) gv = clamp01((0.16 - fist) / 0.07);
      index = Math.max(0.1, tv); grip = Math.max(0.1, gv); thumb = Math.max(tv, gv * 0.8);
    }
    h.stick.x = Math.abs(sx) < 0.08 ? 0 : sx; h.stick.y = Math.abs(sy) < 0.08 ? 0 : sy;
    edges(h, tv, gv, a, b, h.stick.x);
    f.index += (index - f.index) * k; f.grip += (grip - f.grip) * k; f.thumb += (thumb - f.thumb) * k;
  }
  _joints(hand, frame, refSpace, a, b) { // distance between two tracked joints, or -1
    try {
      const ja = hand.get(a), jb = hand.get(b), pa = ja && frame.getJointPose(ja, refSpace), pb = jb && frame.getJointPose(jb, refSpace);
      if (!pa || !pb) return -1; const p = pa.transform.position, q = pb.transform.position;
      return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    } catch { return -1; }
  }
  pulse(side, strength, ms) {
    const src = this.sources[side], pad = src && src.gamepad;
    if (!pad) return;
    const now = performance.now();
    if (now < this._nextPulse[side] && strength < 0.8) return;
    this._nextPulse[side] = now + ms * 0.6;
    const act = (pad.hapticActuators && pad.hapticActuators[0]) || pad.vibrationActuator;
    try {
      if (act && act.pulse) act.pulse(Math.min(1, strength), ms);
      else if (act && act.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength) });
    } catch { /* no rumble on this controller */ }
  }
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// Keyboard and mouse pretending to be two arms. It drives the real hand physics; there is no walking cheat.
//   W A S D   swing the arms to run that way (in water: swim strokes that way, along where you look)
//   Space     both hands slam down (a jump; in water a push up)      E   climb hand over hand up what is in front
//   C         in water: both hands scoop up, palms up (swim down)
//   F         punch with the right hand      mouse left = right trigger (hit)      mouse right = right grip (place)
//   wheel, 1-9  hotbar      R = A (right)      Tab = B (right: backpack)      M = menu      arrows = look without a mouse
export class ScreenInput extends BaseInput {
  constructor(element) {
    super();
    this.screen = true; this.swimming = false;
    this.element = element; this.keys = new Set(); this.yaw = 0; this.pitch = 0; this.buttons = [false, false];
    this.phase = 0; this.jump = 0; this.hit = 0; this.reach = [0, 0]; this.punch = 0; this._wheel = 0; this._num = -1;
    this.left.connected = this.right.connected = true;
    this._rest = { left: gripQuat(new Quaternion(), 'left', new Vector3(0.12, -0.1, -1), new Vector3(0.2, -1, 0)), right: gripQuat(new Quaternion(), 'right', new Vector3(-0.12, -0.1, -1), new Vector3(-0.2, -1, 0)) };
    this._e = new Euler(0, 0, 0, 'YXZ'); this._yawQ = new Quaternion(); this._v = new Vector3(); this._f = new Vector3();
    this._up = new Vector3(0, 1, 0); this._sq = new Quaternion(); this._fd = new Vector3(); this._pn = new Vector3(); this._hq = new Quaternion();
    this._off = [];
    const on = (t, n, f, o) => { t.addEventListener(n, f, o); this._off.push(() => t.removeEventListener(n, f, o)); };
    const locked = () => document.pointerLockElement === element;
    on(window, 'keydown', (e) => {
      if ((/^(Key[A-Z]|Space|Arrow|Digit)/.test(e.code) && locked()) || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && this.jump <= 0) this.jump = 0.5;
      if (e.code === 'KeyF' && this.hit <= 0) this.hit = 0.42;
      const d = /^Digit([1-9])$/.exec(e.code); if (d) this._num = +d[1] - 1;
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.buttons[0] = this.buttons[1] = false; });
    on(element, 'mousedown', (e) => {
      if (!locked()) { const p = element.requestPointerLock && element.requestPointerLock(); if (p && p.catch) p.catch(() => {}); return; }
      if (e.button === 0) this.buttons[0] = true; if (e.button === 2) this.buttons[1] = true;
    });
    on(window, 'mouseup', (e) => { if (e.button === 0) this.buttons[0] = false; if (e.button === 2) this.buttons[1] = false; });
    on(element, 'contextmenu', (e) => e.preventDefault());
    on(element, 'wheel', (e) => { e.preventDefault(); this._wheel += e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0; }, { passive: false });
    on(window, 'mousemove', (e) => { if (!locked()) return; this.yaw -= e.movementX * 0.0024; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * 0.0024)); });
  }
  dispose() { for (const f of this._off) f(); if (document.pointerLockElement === this.element) document.exitPointerLock(); }
  // hands.js tells the pretend arms when the body is in water, so W A S D swim instead of run.
  setSwimming(b) { this.swimming = !!b; }
  sample(_frame, _space, dt) {
    const k = this.keys, h = this.head;
    if (k.has('ArrowLeft')) this.yaw += dt * 2; if (k.has('ArrowRight')) this.yaw -= dt * 2;
    if (k.has('ArrowUp')) this.pitch = Math.min(1.35, this.pitch + dt * 1.5); if (k.has('ArrowDown')) this.pitch = Math.max(-1.35, this.pitch - dt * 1.5);
    h.quat.setFromEuler(this._e.set(this.pitch, this.yaw, 0)); this._yawQ.setFromAxisAngle(this._up, this.yaw);
    const mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), mz = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    const moving = mx || mz, climb = k.has('KeyE'), sink = this.swimming && k.has('KeyC') && !climb, swim = this.swimming && moving && !climb && !sink;
    this.phase += dt * (climb ? 1.7 : swim ? 1.25 : sink ? 1.9 : 2.1);
    if (this.jump > 0) this.jump -= dt; if (this.hit > 0) this.hit -= dt;
    this.punch = this.buttons[0] ? (this.punch + dt * 2.6) % 1 : 0;
    this._menu(k.has('KeyM')); this.aim.ok = true; this.aim.pos.copy(h.pos); this.aim.quat.copy(h.quat); this.aim.pressed = this.buttons[0];
    this.hotbarDelta = this._wheel; this._wheel = 0; this.hotbarSet = this._num; this._num = -1;
    if (swim) this._sq.setFromAxisAngle(this._up, Math.atan2(-mx, -mz)).premultiply(this._hq.copy(h.quat));
    for (let i = 0; i < 2; i++) {
      const hand = i ? this.right : this.left, s = i ? 1 : -1, v = this._v;
      let snap = 20, own = false;
      this.reach[i] += ((i === 1 && this.buttons[1] ? 1 : 0) - this.reach[i]) * Math.min(1, dt * 14);
      if (this.jump > 0) { // both hands wind up, then punch the ground
        const u = 1 - this.jump / 0.5;
        v.set(s * 0.26, u < 0.45 ? -0.1 : u < 0.8 ? -0.1 - (u - 0.45) * 2.6 : -0.25, -0.18 + (u > 0.45 && u < 0.8 ? -mz * (u - 0.45) * 0.9 : 0)); snap = 60;
      } else if (climb) { // hand over hand up whatever is ahead
        const u = (this.phase + i * 0.5) % 1;
        if (u < 0.55) v.set(s * 0.2, 0.55 - u * 1.8, -0.62); else { const w = (u - 0.55) / 0.45; v.set(s * 0.2, -0.44 + w * 0.99, -0.62 + 0.3 * Math.sin(w * Math.PI)); }
        snap = 60;
      } else if (swim) { // breaststroke: both hands together, a fast flat-palmed sweep out and back, then a slow feathered return
        own = true; this._swimPose(hand, s, this.phase % 1, v); snap = 60;
      } else if (sink) { // scoop: palms up, a fast pull up from the hips to the chest, then a slow edge-first return
        own = true; const u = this.phase % 1, f = this._fd, p = this._pn;
        if (u < 0.35) { const w = u / 0.35; v.set(s * 0.3, -0.75 + 0.6 * w, -0.2); f.set(s * 0.3, 0, -1); p.set(0, 1, 0); }
        else { const w = (u - 0.35) / 0.65; v.set(s * 0.3, -0.15 - 0.6 * w, -0.2); f.set(s * 0.3, 0, -1); p.set(-s, 0, 0); }
        v.applyQuaternion(this._yawQ); f.applyQuaternion(this._yawQ); p.applyQuaternion(this._yawQ); gripQuat(hand.quat, hand.side, f, p); snap = 60;
      } else if (moving) { // plant ahead, sweep back, lift, repeat
        const u = (this.phase + i * 0.5) % 1;
        if (u < 0.5) { const w = u * 2; v.set(s * 0.24 + mx * (0.42 - 0.95 * w), -0.5 - 0.09 * Math.sin(w * Math.PI), -0.02 + mz * (0.42 - 0.95 * w)); }
        else { const w = u * 2 - 1; v.set(s * 0.26 + mx * (-0.53 + 0.95 * w), -0.5 + 0.28 * Math.sin(w * Math.PI), -0.02 + mz * (-0.53 + 0.95 * w)); }
        snap = 60;
      } else v.set(s * 0.26, -0.32, -0.32);
      if (i && this.hit > 0) { const u = 1 - this.hit / 0.42; if (u < 0.45) v.set(0.4, 0.1, 0.1); else v.set(0.4 - (u - 0.45) * 1.1, 0.02, 0.1 - (u - 0.45) * 2.2); snap = 60; own = false; }
      if (!own) v.applyQuaternion(this._yawQ);
      if (i && this.buttons[0] && this.hit <= 0) { // held trigger: a short chopping swing in front of the face
        const w = Math.sin(this.punch * Math.PI * 2), f = this._f.set(0.16, -0.12 + 0.12 * w, -0.42 - 0.1 * w).applyQuaternion(h.quat);
        v.copy(f); snap = 40;
      }
      if (this.reach[i] > 0.02) { const f = this._f.set(s * 0.14, -0.05, -0.62).applyQuaternion(h.quat); v.lerp(f, this.reach[i]); }
      v.add(h.pos); hand.pos.lerp(v, Math.min(1, dt * snap));
      if (!own) hand.quat.copy(this._yawQ).multiply(this._rest[hand.side]);
      // buttons: right trigger = mouse left, right grip = mouse right, A = R, B = Tab
      const right = i === 1, tv = right && this.buttons[0] ? 1 : 0, gv = right && this.buttons[1] ? 1 : 0;
      edges(hand, tv, gv, right && k.has('KeyR'), right && k.has('Tab'), 0);
      const face = right && (k.has('KeyR') || k.has('Tab'));
      hand.fingers.index = tv ? 0.95 : gv ? 0.9 : 0.2; hand.fingers.grip = gv || tv ? 0.95 : 0.2; hand.fingers.thumb = face ? 1 : gv || tv ? 0.8 : 0.2;
      hand.touch.trigger = !!tv; hand.touch.a = right && k.has('KeyR'); hand.touch.b = right && k.has('Tab');
      hand.regained = false;
    }
    return true;
  }
  // Rig-space target position (into v, head-relative) and quaternion of one breaststroke hand at cycle point u.
  _swimPose(hand, s, u, v) {
    const f = this._fd, p = this._pn;
    if (u < 0.38) { // power: out and back, palm facing back
      const w = u / 0.38, e = w * w * (3 - 2 * w);
      v.set(s * (0.1 + 0.42 * e), -0.2 - 0.08 * Math.sin(e * Math.PI), -0.55 + 0.5 * e);
      f.set(s * 0.6, -0.3, -0.75); p.set(s * 0.25, 0, 1);
    } else { // recovery: hands in under the chest and forward, slicing edge-first
      const w = (u - 0.38) / 0.62, e = w * w * (3 - 2 * w);
      v.set(s * (0.52 - 0.42 * e), -0.28 + 0.08 * e, -0.05 - 0.5 * e);
      f.set(0, -0.15, -1); p.set(-s, 0, 0);
    }
    v.applyQuaternion(this._sq); f.applyQuaternion(this._sq); p.applyQuaternion(this._sq);
    gripQuat(hand.quat, hand.side, f, p);
  }
}
