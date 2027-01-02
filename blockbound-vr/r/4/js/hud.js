// BLOCKBOUND HUD: warm paper-and-ink boards painted on canvases. VR: a 3x3 hotbar on the inside of the left wrist (turn
// the wrist to read it) and a name pop-up over it. Laptop: a 9-slot strip at the bottom of the view and a crosshair.
// The pack, bench, chest and furnace boards are panels.js (they share the paper, slot and icon drawing below).
// Boards are only repainted when the inventory or the selection changes. Sized by loco.scale (the player is S times big).
import * as THREE from 'three';
import { HOTBAR } from './inventory.js';
import { drawItemIcon, itemInfo } from './items.js';

export const INK = '#1d1a16', PAPER = '#efe3c6', MOSS = '#5f8f3a', EMBER = '#d2572b', SKY = '#7fb6e6', GOLD = '#e7b43c';
export const FONT = '"Trebuchet MS",Verdana,sans-serif';
export const HAS_DOM = typeof document !== 'undefined' && typeof document.createElement === 'function';

export function board(w, h, metres, { depthTest = false, order = 95 } = {}) {
  let c = null, g = null, tex = null;
  if (HAS_DOM) { c = document.createElement('canvas'); c.width = w; c.height = h; g = c.getContext('2d'); tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; }
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w), mat); mesh.renderOrder = order; mesh.frustumCulled = false; mesh.visible = false;
  return { c, g, tex, mesh, w, h, W: metres, H: metres * h / w };
}
export function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
export function paper(g, x, y, w, h, r) {
  rr(g, x, y, w, h, r); g.fillStyle = PAPER; g.fill(); g.lineWidth = Math.max(4, r * 0.22); g.strokeStyle = INK; g.stroke();
  // speckles: the board is paper, not plastic
  let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.save(); rr(g, x, y, w, h, r); g.clip(); g.fillStyle = 'rgba(122,82,45,.08)';
  for (let i = 0; i < (w * h) / 900; i++) g.fillRect(x + rand() * w, y + rand() * h, 2 + rand() * 3, 2 + rand() * 2);
  g.restore();
}
export function slot(g, x, y, s, stack, { selected = false, hover = false, label = '', atlas = null } = {}) {
  const r = s * 0.24;
  if (selected) { rr(g, x - s * 0.07, y - s * 0.07, s * 1.14, s * 1.14, r * 1.25); g.fillStyle = GOLD; g.fill(); g.lineWidth = s * 0.045; g.strokeStyle = INK; g.stroke(); }
  rr(g, x, y, s, s, r); g.fillStyle = selected ? '#f7ecd2' : '#e4d2a9'; g.fill();
  g.save(); rr(g, x, y, s, s, r); g.clip(); g.fillStyle = 'rgba(122,82,45,.18)'; g.fillRect(x, y + s * 0.82, s, s * 0.18); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x, y, s, s * 0.1); g.restore();
  rr(g, x, y, s, s, r); g.lineWidth = s * 0.055; g.strokeStyle = hover ? SKY : INK; g.stroke();
  if (hover) { rr(g, x + s * 0.06, y + s * 0.06, s * 0.88, s * 0.88, r * 0.8); g.lineWidth = s * 0.03; g.strokeStyle = SKY; g.stroke(); }
  if (label) { g.font = `800 ${Math.round(s * 0.2)}px ${FONT}`; g.fillStyle = MOSS; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(label, x + s * 0.1, y + s * 0.07); }
  if (stack) {
    drawItemIcon(g, stack.id, x + s * 0.14, y + s * 0.14, s * 0.72, atlas);
    if (stack.count > 1) { g.font = `900 ${Math.round(s * 0.32)}px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.lineWidth = s * 0.07; g.strokeStyle = PAPER; g.strokeText(String(stack.count), x + s * 0.93, y + s * 0.98); g.fillStyle = INK; g.fillText(String(stack.count), x + s * 0.93, y + s * 0.98); }
  }
}

export function createHud({ camera, scene, inventory, loco, atlas = null, audio = null }) {
  const root = new THREE.Group(); root.name = 'hud'; if (scene) scene.add(root);
  const wrist = board(384, 384, 0.105), pop = board(512, 96, 0.16), strip = board(1120, 150, 0.5), popScreen = board(512, 96, 0.26);
  root.add(wrist.mesh);
  wrist.mesh.add(pop.mesh); pop.mesh.position.set(0, 0.078, 0.001);
  // the world line ('CODE K7QP · 3 players') under the wrist hotbar, and at the top of the laptop view
  const tag = board(512, 72, 0.105), tagScreen = board(512, 72, 0.2);
  wrist.mesh.add(tag.mesh); tag.mesh.position.set(0, -0.0675, 0.001);
  const cross = new THREE.Mesh(new THREE.RingGeometry(0.0032, 0.0052, 20), new THREE.MeshBasicMaterial({ color: 0xefe3c6, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  cross.renderOrder = 97; cross.position.set(0, 0, -0.5); cross.visible = false;
  if (camera) { camera.add(strip.mesh); camera.add(popScreen.mesh); camera.add(cross); camera.add(tagScreen.mesh); }
  strip.mesh.position.set(0, -0.335, -0.5); popScreen.mesh.position.set(0, -0.27, -0.5); tagScreen.mesh.position.set(0, 0.33, -0.5);
  let status = '';

  let dirty = true, popT = 0, screen = false, hideCross = false;
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _n = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
  const PANEL_Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)));
  const PANEL_Q_BACK = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
  const WRIST_OFF = new THREE.Vector3(0.045, -0.005, 0.105);
  if (inventory && inventory.onChange) inventory.onChange.add(() => { dirty = true; });
  const scaleOf = () => (loco && loco.scale > 0 ? loco.scale : 1);

  function drawWrist() {
    const g = wrist.g; if (!g) return; g.clearRect(0, 0, 384, 384); paper(g, 6, 6, 372, 372, 46);
    const s = 106, gap = 14, x0 = (384 - (3 * s + 2 * gap)) / 2;
    for (let i = 0; i < HOTBAR; i++) { const c = i % 3, r = (i / 3) | 0; slot(g, x0 + c * (s + gap), x0 + r * (s + gap), s, inventory.get(i), { selected: i === inventory.selected, label: String(i + 1), atlas }); }
    wrist.tex.needsUpdate = true;
  }
  function drawStrip() {
    const g = strip.g; if (!g) return; g.clearRect(0, 0, 1120, 150); paper(g, 6, 8, 1108, 136, 40);
    const s = 104, gap = 14, x0 = (1120 - (9 * s + 8 * gap)) / 2;
    for (let i = 0; i < HOTBAR; i++) slot(g, x0 + i * (s + gap), 24, s, inventory.get(i), { selected: i === inventory.selected, label: String(i + 1), atlas });
    strip.tex.needsUpdate = true;
  }
  function drawPop(b, text) {
    const g = b.g; if (!g) return; g.clearRect(0, 0, 512, 96); const w = Math.min(500, 60 + text.length * 26);
    rr(g, (512 - w) / 2, 8, w, 80, 38); g.fillStyle = 'rgba(29,26,22,.9)'; g.fill(); g.lineWidth = 5; g.strokeStyle = GOLD; g.stroke();
    g.font = `800 44px ${FONT}`; g.fillStyle = PAPER; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50); b.tex.needsUpdate = true;
  }

  function placeWrist() {
    const L = loco && loco.left; if (!L) { wrist.mesh.visible = false; return; }
    const rot = L.rotation || _q.copy(loco.rotation || _q.identity()), at = L.last || L.position || _d.set(0, 0, 0), S = scaleOf();
    // the board sits on whichever side of the wrist is turned towards the eyes (inside first), and hides otherwise
    _n.set(1, 0, 0).applyQuaternion(rot); _v.subVectors(loco.head, at).normalize(); const k = _n.dot(_v), inside = k >= 0;
    wrist.mesh.quaternion.copy(rot).multiply(inside ? PANEL_Q : PANEL_Q_BACK);
    _o.copy(WRIST_OFF).multiplyScalar(S); if (!inside) _o.x = -_o.x; wrist.mesh.position.copy(_o).applyQuaternion(rot).add(at);
    wrist.mesh.scale.setScalar(S);
    wrist.mesh.visible = Math.abs(k) > 0.25;
  }

  function drawTag(b, text) {
    const g = b.g; if (!g) return; g.clearRect(0, 0, 512, 72); if (!text) { b.tex.needsUpdate = true; return; }
    g.font = `800 34px ${FONT}`; const tw = g.measureText ? g.measureText(text).width : text.length * 19, w = Math.min(500, tw + 56);
    if (tw > 444) g.font = `800 ${Math.max(16, Math.floor(34 * 444 / tw))}px ${FONT}`;
    rr(g, (512 - w) / 2, 6, w, 60, 28); g.fillStyle = 'rgba(29,26,22,.86)'; g.fill(); g.lineWidth = 4; g.strokeStyle = MOSS; g.stroke();
    g.fillStyle = PAPER; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 38); b.tex.needsUpdate = true;
  }
  // The world line: 'CODE K7QP · 3 players' in a code world, '' (hidden) in your own.
  function setStatus(text) { text = text ? String(text) : ''; if (text === status) return; status = text; drawTag(tag, text); drawTag(tagScreen, text); }
  function dispose() {
    if (scene) scene.remove(root); root.remove(wrist.mesh);
    if (camera) { camera.remove(strip.mesh); camera.remove(popScreen.mesh); camera.remove(cross); camera.remove(tagScreen.mesh); }
    for (const b of [wrist, pop, strip, popScreen, tag, tagScreen]) { b.mesh.geometry.dispose(); b.mesh.material.dispose(); if (b.tex) b.tex.dispose(); }
    cross.geometry.dispose(); cross.material.dispose();
  }

  function showName(text) { if (!text) return; drawPop(pop, text); drawPop(popScreen, text); popT = 1.6; }

  return {
    root, showName, setStatus, dispose,
    get status() { return status; },
    markDirty() { dirty = true; },
    set crosshairHidden(v) { hideCross = !!v; },
    boards: { wrist, strip, pop, popScreen, cross, tag, tagScreen },
    update(dt, isScreen) {
      if (isScreen !== screen) { screen = isScreen; dirty = true; }
      if (dirty) { dirty = false; drawWrist(); drawStrip(); }
      strip.mesh.visible = screen; cross.visible = screen && !hideCross; tag.mesh.visible = !!status; tagScreen.mesh.visible = screen && !!status;
      if (screen) wrist.mesh.visible = false; else placeWrist();
      if (popT > 0) { popT -= dt; pop.mesh.visible = !screen && popT > 0; popScreen.mesh.visible = screen && popT > 0; const a = Math.min(1, popT * 3); pop.mesh.material.opacity = a; popScreen.mesh.material.opacity = a; }
      else { pop.mesh.visible = false; popScreen.mesh.visible = false; }
      return null;
    },
  };
}
