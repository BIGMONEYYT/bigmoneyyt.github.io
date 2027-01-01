// Reads headset, controllers and (for the laptop test mode) mouse and keyboard into one shape:
//   head, left, right: { pos, quat } in rig space; hands also carry fingers {index, grip, thumb} 0..1
import { Vector3, Quaternion, Euler } from 'three';
import { gripQuat } from './ape.js';

// The point that touches things is the controller itself: Gorilla Tag's prefab has its hand offsets at zero.
const LOST_AFTER = 0.25;

const makeHand = (side) => ({ side, pos: new Vector3(side === 'left' ? -0.25 : 0.25, 1.1, -0.3), quat: new Quaternion(),
  fingers: { index: 0.15, grip: 0.15, thumb: 0.15 }, connected: false, regained: false, trigger: 0, lost: 0, button: false }); // button: A (right) / X (left), held

// The left controller's MENU button (update 9: back to the Stump; main.js menuButton). Quest 3 reports it at 12, Quest 2 at 7
// of exactly 8. On any longer list 7 is a touch sensor, so it must not count. Y (5) does the same job in case a browser keeps MENU to itself.
export function menuDown(b) {
  const on = (i) => !!(b[i] && b[i].pressed);
  return (b.length >= 13 ? on(12) : b.length === 8 ? on(7) : false) || on(5);
}

class BaseInput {
  constructor() {
    this.head = { pos: new Vector3(0, 1.5, 0), quat: new Quaternion() };
    this.left = makeHand('left'); this.right = makeHand('right');
    this.turnAxis = 0; this.menuPressed = false; this._menuWas = true; // held since before the game started: not a press
    this.aim = { pos: new Vector3(), quat: new Quaternion(), pressed: false, ok: false }; // the right-hand laser for things pressed from afar, rig space
    this.aimLeft = { pos: new Vector3(), quat: new Quaternion(), ok: false }; // the left controller's pointing ray (Fire Guy throws along either)
  }
  _menu(down) { this.menuPressed = down && !this._menuWas; this._menuWas = down; }
  pulse() {}
}

export class XRInput extends BaseInput {
  constructor() {
    super();
    this.sources = { left: null, right: null }; this.session = null;
    this._nextPulse = { left: 0, right: 0 };
  }
  sample(frame, refSpace, dt) {
    const viewer = frame.getViewerPose(refSpace);
    if (viewer) { this.head.pos.copy(viewer.transform.position); this.head.quat.copy(viewer.transform.orientation); }
    this.sources.left = this.sources.right = null; this.turnAxis = 0; this.tracked = !!viewer;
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
    if (rp) { A.pos.copy(rp.transform.position); A.quat.copy(rp.transform.orientation); } A.pressed = !!(r && r.gamepad && r.gamepad.buttons[0] && r.gamepad.buttons[0].pressed);
    const lr = left && left.targetRaySpace && frame.getPose(left.targetRaySpace, refSpace), B = this.aimLeft; B.ok = !!lr; if (lr) { B.pos.copy(lr.transform.position); B.quat.copy(lr.transform.orientation); }
    const pad = this.sources.right && this.sources.right.gamepad;
    if (pad && pad.axes.length) this.turnAxis = pad.axes.length >= 4 ? pad.axes[2] : pad.axes[0];
    return !!viewer;
  }
  _hand(h, frame, refSpace, dt) {
    const src = this.sources[h.side], space = src && (src.gripSpace || src.targetRaySpace);
    const pose = space && frame.getPose(space, refSpace);
    h.regained = false;
    if (!pose) { // asleep, out of view or unpaired: leave the hand where it was
      h.lost += dt; if (h.lost > LOST_AFTER) h.connected = false; h.button = false;
      return;
    }
    if (!h.connected) h.regained = true;
    h.connected = true; h.lost = 0;
    h.quat.copy(pose.transform.orientation);
    h.pos.copy(pose.transform.position);
    const pad = src.gamepad, f = h.fingers, k = Math.min(1, dt * 18);
    let index = 0.2, grip = 0.2, thumb = 0.2;
    if (pad && !src.hand) {
      const b = pad.buttons, on = (i) => b[i] && (b[i].touched || b[i].pressed);
      index = Math.max(b[0] ? b[0].value : 0, on(0) ? 0.35 : 0.08);
      grip = b[1] ? Math.max(b[1].value, 0.12) : 0.12;
      thumb = b[3] && b[3].pressed ? 1 : on(3) || on(4) || on(5) || on(6) ? 0.75 : 0.1;
      h.trigger = b[0] ? b[0].value : 0;
      h.button = !!(b[4] && b[4].pressed); // xr-standard: 4 is A or X, 5 is B or Y (Y also opens the menu)
    } else h.button = false;
    f.index += (index - f.index) * k; f.grip += (grip - f.grip) * k; f.thumb += (thumb - f.thumb) * k;
  }
  pulse(side, strength, ms) {
    const src = this.sources[side], pad = src && src.gamepad;
    if (!pad) return;
    const now = performance.now();
    if (now < this._nextPulse[side] && strength < 0.8) return;
    this._nextPulse[side] = now + ms * 0.6;
    const a = (pad.hapticActuators && pad.hapticActuators[0]) || pad.vibrationActuator;
    try {
      if (a && a.pulse) a.pulse(Math.min(1, strength), ms);
      else if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength) });
    } catch { /* no rumble on this controller */ }
  }
}

// Keyboard and mouse pretending to be two arms. It drives the real hand physics; there is no walking cheat.
export class ScreenInput extends BaseInput {
  constructor(element) {
    super();
    this.element = element; this.keys = new Set(); this.yaw = 0; this.pitch = 0; this.buttons = [false, false];
    this.phase = 0; this.jump = 0; this.hit = 0; this.reach = [0, 0];
    this.left.connected = this.right.connected = true;
    this._rest = { left: gripQuat(new Quaternion(), 'left', new Vector3(0.12, -0.1, -1), new Vector3(0.2, -1, 0)), right: gripQuat(new Quaternion(), 'right', new Vector3(-0.12, -0.1, -1), new Vector3(-0.2, -1, 0)) };
    this._e = new Euler(0, 0, 0, 'YXZ'); this._yawQ = new Quaternion(); this._v = new Vector3();
    this._up = new Vector3(0, 1, 0);
    const on = (t, n, f) => { t.addEventListener(n, f); this._off.push(() => t.removeEventListener(n, f)); };
    this._off = [];
    on(window, 'keydown', (e) => { if (/^(Key[A-Z]|Space|Arrow)/.test(e.code) && document.pointerLockElement) e.preventDefault(); if (!e.repeat) { this.keys.add(e.code); if (e.code === 'Space' && this.jump <= 0) this.jump = 0.5; if (e.code === 'KeyF' && this.hit <= 0) this.hit = 0.42; } });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.buttons[0] = this.buttons[1] = false; });
    on(element, 'mousedown', (e) => { if (document.pointerLockElement !== element) { const p = element.requestPointerLock && element.requestPointerLock(); if (p && p.catch) p.catch(() => {}); return; } if (e.button === 0) this.buttons[0] = true; if (e.button === 2) this.buttons[1] = true; });
    on(window, 'mouseup', (e) => { if (e.button === 0) this.buttons[0] = false; if (e.button === 2) this.buttons[1] = false; });
    on(element, 'contextmenu', (e) => e.preventDefault());
    on(window, 'mousemove', (e) => { if (document.pointerLockElement !== element) return; this.yaw -= e.movementX * 0.0024; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * 0.0024)); });
  }
  dispose() { for (const f of this._off) f(); if (document.pointerLockElement === this.element) document.exitPointerLock(); }
  sample(_frame, _space, dt) {
    const k = this.keys, h = this.head;
    if (k.has('ArrowLeft')) this.yaw += dt * 2; if (k.has('ArrowRight')) this.yaw -= dt * 2;
    if (k.has('ArrowUp')) this.pitch = Math.min(1.35, this.pitch + dt * 1.5); if (k.has('ArrowDown')) this.pitch = Math.max(-1.35, this.pitch - dt * 1.5);
    h.quat.setFromEuler(this._e.set(this.pitch, this.yaw, 0)); this._yawQ.setFromAxisAngle(this._up, this.yaw);
    const mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), mz = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    const moving = mx || mz, climb = k.has('KeyE');
    this.phase += dt * (climb ? 1.7 : 2.1);
    if (this.jump > 0) this.jump -= dt; if (this.hit > 0) this.hit -= dt;
    this._menu(k.has('KeyM')); this.aim.ok = true; this.aim.pos.copy(h.pos); this.aim.quat.copy(h.quat); this.aim.pressed = this.buttons[0];
    for (let i = 0; i < 2; i++) {
      const hand = i ? this.right : this.left, s = i ? 1 : -1, v = this._v;
      let snap = 20;
      this.reach[i] += ((this.buttons[i] && !this.busy ? 1 : 0) - this.reach[i]) * Math.min(1, dt * 14);
      if (this.jump > 0) { // both hands wind up, then punch the ground
        const u = 1 - this.jump / 0.5;
        v.set(s * 0.26, u < 0.45 ? -0.1 : u < 0.8 ? -0.1 - (u - 0.45) * 2.6 : -0.25, -0.18 + (u > 0.45 && u < 0.8 ? -mz * (u - 0.45) * 0.9 : 0)); snap = 60;
      } else if (climb) { // hand over hand up whatever is ahead
        const u = (this.phase + i * 0.5) % 1;
        if (u < 0.55) v.set(s * 0.2, 0.55 - u * 1.8, -0.62); else { const w = (u - 0.55) / 0.45; v.set(s * 0.2, -0.44 + w * 0.99, -0.62 + 0.3 * Math.sin(w * Math.PI)); }
        snap = 60;
      } else if (moving) { // plant ahead, sweep back, lift, repeat
        const u = (this.phase + i * 0.5) % 1;
        if (u < 0.5) { const w = u * 2; v.set(s * 0.24 + mx * (0.42 - 0.95 * w), -0.5 - 0.09 * Math.sin(w * Math.PI), -0.02 + mz * (0.42 - 0.95 * w)); }
        else { const w = u * 2 - 1; v.set(s * 0.26 + mx * (-0.53 + 0.95 * w), -0.5 + 0.28 * Math.sin(w * Math.PI), -0.02 + mz * (-0.53 + 0.95 * w)); }
        snap = 60;
      } else v.set(s * 0.26, -0.32, -0.32);
      if (i && this.hit > 0) { const u = 1 - this.hit / 0.42; if (u < 0.45) v.set(0.4, 0.1, 0.1); else v.set(0.4 - (u - 0.45) * 1.1, 0.02, 0.1 - (u - 0.45) * 2.2); snap = 60; }
      v.applyQuaternion(this._yawQ);
      if (this.reach[i] > 0.02) { const f = this._f || (this._f = new Vector3()); f.set(s * 0.14, -0.05, -0.95).applyQuaternion(h.quat); v.lerp(f, this.reach[i]); }
      v.add(h.pos); hand.pos.lerp(v, Math.min(1, dt * snap));
      hand.quat.copy(this._yawQ).multiply(this._rest[hand.side]);
      const curl = this.buttons[i] ? 0.8 : 0.2; hand.fingers.index = hand.fingers.grip = hand.fingers.thumb = curl;
      hand.button = i === 1 && k.has('KeyR'); // R stands in for the right controller's A button
      hand.regained = false;
    }
    return true;
  }
}
