// BLOCKBOUND HUD: warm paper-and-ink boards painted on canvases. VR: a 3x3 hotbar on the inside of the left wrist (turn
// the wrist to read it) and a backpack board that floats in front of you, poked with the right knuckles or pointed at
// with the right controller. Laptop: a 9-slot strip at the bottom of the view, a crosshair, and the same backpack board.
// Boards are only repainted when the inventory, the selection or the hovered slot changes.
import * as THREE from 'three';
import { HOTBAR } from './inventory.js';
import { drawItemIcon, itemInfo } from './items.js';

export const INK = '#1d1a16', PAPER = '#efe3c6', MOSS = '#5f8f3a', EMBER = '#d2572b', SKY = '#7fb6e6', GOLD = '#e7b43c';
const FONT = '"Trebuchet MS",Verdana,sans-serif';
const HAS_DOM = typeof document !== 'undefined' && typeof document.createElement === 'function';

function board(w, h, metres, { depthTest = false, order = 95 } = {}) {
  let c = null, g = null, tex = null;
  if (HAS_DOM) { c = document.createElement('canvas'); c.width = w; c.height = h; g = c.getContext('2d'); tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; }
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * h / w), mat); mesh.renderOrder = order; mesh.frustumCulled = false; mesh.visible = false;
  return { c, g, tex, mesh, w, h, W: metres, H: metres * h / w };
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function paper(g, x, y, w, h, r) {
  rr(g, x, y, w, h, r); g.fillStyle = PAPER; g.fill(); g.lineWidth = Math.max(4, r * 0.22); g.strokeStyle = INK; g.stroke();
  // speckles: the board is paper, not plastic
  let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.save(); rr(g, x, y, w, h, r); g.clip(); g.fillStyle = 'rgba(122,82,45,.08)';
  for (let i = 0; i < (w * h) / 900; i++) g.fillRect(x + rand() * w, y + rand() * h, 2 + rand() * 3, 2 + rand() * 2);
  g.restore();
}
function slot(g, x, y, s, stack, { selected = false, hover = false, label = '', atlas = null } = {}) {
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

// Slot rectangles of the backpack board (canvas pixels). Exported for tests.
export const PACK = { w: 1024, h: 640, s: 100, gap: 10 };
export function packLayout() {
  const out = [], { s, gap } = PACK, x0 = (PACK.w - (9 * s + 8 * gap)) / 2;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) out.push({ slot: HOTBAR + r * 9 + c, x: x0 + c * (s + gap), y: 92 + r * (s + gap), w: s, h: s });
  for (let c = 0; c < 9; c++) out.push({ slot: c, x: x0 + c * (s + gap), y: 448, w: s, h: s });
  return out;
}
export function packSlotAt(px, py) { for (const r of packLayout()) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return r.slot; return -1; }

export function createHud({ camera, scene, inventory, loco, atlas = null, audio = null }) {
  const root = new THREE.Group(); root.name = 'hud'; if (scene) scene.add(root);
  const wrist = board(384, 384, 0.105), pop = board(512, 96, 0.16), strip = board(1120, 150, 0.5), popScreen = board(512, 96, 0.26), pack = board(PACK.w, PACK.h, 0.72);
  root.add(wrist.mesh); root.add(pack.mesh);
  wrist.mesh.add(pop.mesh); pop.mesh.position.set(0, 0.078, 0.001);
  const cross = new THREE.Mesh(new THREE.RingGeometry(0.0032, 0.0052, 20), new THREE.MeshBasicMaterial({ color: 0xefe3c6, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  cross.renderOrder = 97; cross.position.set(0, 0, -0.5); cross.visible = false;
  if (camera) { camera.add(strip.mesh); camera.add(popScreen.mesh); camera.add(cross); }
  strip.mesh.position.set(0, -0.335, -0.5); popScreen.mesh.position.set(0, -0.27, -0.5);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xd2572b, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  dot.renderOrder = 96; dot.visible = false; pack.mesh.add(dot);

  let dirty = true, hover = -1, drawnHover = -2, popT = 0, screen = false, packOpen = false, armed = true;
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _n = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();
  const PANEL_Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)));
  const PANEL_Q_BACK = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
  const WRIST_OFF = new THREE.Vector3(0.045, -0.005, 0.105);
  if (inventory && inventory.onChange) inventory.onChange.add(() => { dirty = true; });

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
  function drawPack() {
    const g = pack.g; if (!g) return; g.clearRect(0, 0, PACK.w, PACK.h); paper(g, 6, 6, PACK.w - 12, PACK.h - 12, 44);
    g.font = `900 46px ${FONT}`; g.fillStyle = EMBER; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('PACK', 40, 50);
    g.font = `700 24px ${FONT}`; g.fillStyle = INK; g.textAlign = 'right'; g.fillText(screen ? 'click a slot to pick up / put down · Tab closes' : 'poke a slot to pick up / put down · B closes', PACK.w - 40, 50);
    g.strokeStyle = 'rgba(29,26,22,.35)'; g.lineWidth = 4; g.setLineDash([14, 10]); g.beginPath(); g.moveTo(40, 428); g.lineTo(PACK.w - 40, 428); g.stroke(); g.setLineDash([]);
    for (const r of packLayout()) slot(g, r.x, r.y, r.w, inventory.get(r.slot), { hover: r.slot === hover, selected: r.slot === inventory.selected, label: r.slot < HOTBAR ? String(r.slot + 1) : '', atlas });
    const c = inventory.cursor;
    if (c) { // the stack you are carrying, drawn over the hovered slot (or in the corner)
      const r = packLayout().find((q) => q.slot === hover), x = r ? r.x + 38 : PACK.w - 150, y = r ? r.y - 34 : 566;
      g.save(); g.shadowColor = 'rgba(29,26,22,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 6; slot(g, x, y, 86, c, { atlas }); g.restore();
    }
    const info = hover >= 0 && inventory.get(hover) && itemInfo(inventory.get(hover).id);
    g.font = `800 30px ${FONT}`; g.fillStyle = INK; g.textAlign = 'left'; g.fillText(info ? info.name : c ? (itemInfo(c.id) || {}).name || '' : '', 40, 592);
    pack.tex.needsUpdate = true;
  }
  function drawPop(b, text) {
    const g = b.g; if (!g) return; g.clearRect(0, 0, 512, 96); const w = Math.min(500, 60 + text.length * 26);
    rr(g, (512 - w) / 2, 8, w, 80, 38); g.fillStyle = 'rgba(29,26,22,.9)'; g.fill(); g.lineWidth = 5; g.strokeStyle = GOLD; g.stroke();
    g.font = `800 44px ${FONT}`; g.fillStyle = PAPER; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50); b.tex.needsUpdate = true;
  }

  function placeWrist() {
    const L = loco && loco.left; if (!L) { wrist.mesh.visible = false; return; }
    const rot = L.rotation || _q.copy(loco.rotation || _q.identity()), at = L.last || L.position || _d.set(0, 0, 0);
    // the board sits on whichever side of the wrist is turned towards the eyes (inside first), and hides otherwise
    _n.set(1, 0, 0).applyQuaternion(rot); _v.subVectors(loco.head, at).normalize(); const k = _n.dot(_v), inside = k >= 0;
    wrist.mesh.quaternion.copy(rot).multiply(inside ? PANEL_Q : PANEL_Q_BACK);
    _o.copy(WRIST_OFF); if (!inside) _o.x = -_o.x; wrist.mesh.position.copy(_o).applyQuaternion(rot).add(at);
    wrist.mesh.visible = Math.abs(k) > 0.25;
  }

  function showName(text) { if (!text) return; drawPop(pop, text); drawPop(popScreen, text); popT = 1.6; }

  // Backpack board: opens in front of the head (yaw only), a little low, tilted up to the eyes.
  function openBackpack() {
    if (packOpen) return; packOpen = true; armed = false; hover = -1; dirty = true;
    const head = loco.head; _d.set(0, 0, -1).applyQuaternion(loco.headRotation); _d.y = 0; if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1); _d.normalize();
    pack.mesh.position.copy(head).addScaledVector(_d, screen ? 0.62 : 0.5); pack.mesh.position.y -= screen ? 0.08 : 0.22;
    pack.mesh.lookAt(head); pack.mesh.visible = true; if (audio) audio.play('open', { gain: 0.6 });
  }
  function closeBackpack() {
    if (!packOpen) return null; packOpen = false; pack.mesh.visible = false; dot.visible = false; hover = -1;
    if (audio) audio.play('close', { gain: 0.6 });
    return inventory.returnCursor();
  }
  // Pointer on the pack board: tip (world, poke) or ray (world origin + dir, click). Returns the slot clicked or -1.
  function pointPack(tip, rayO, rayD, click) {
    pack.mesh.updateMatrixWorld(true); _inv.copy(pack.mesh.matrixWorld).invert();
    let slotHit = -1, lx = 0, ly = 0, have = false, pressed = false;
    if (tip) {
      _v.copy(tip).applyMatrix4(_inv);
      const inside = Math.abs(_v.x) < pack.W / 2 && Math.abs(_v.y) < pack.H / 2;
      if (inside && _v.z < 0.12 && _v.z > -0.1) { lx = _v.x; ly = _v.y; have = true; }
      if (_v.z > 0.03 || !inside) armed = true;
      if (armed && inside && _v.z < 0.008 && _v.z > -0.1) { pressed = true; armed = false; }
    }
    if (!have && rayO && rayD) {
      _o.copy(rayO).applyMatrix4(_inv); _d.copy(rayD).transformDirection(_inv);
      if (_d.z < -1e-4 && _o.z > 0) { const t = -_o.z / _d.z; lx = _o.x + _d.x * t; ly = _o.y + _d.y * t; have = Math.abs(lx) < pack.W / 2 && Math.abs(ly) < pack.H / 2; if (have && click) pressed = true; }
    }
    if (have) { slotHit = packSlotAt((lx / pack.W + 0.5) * PACK.w, (0.5 - ly / pack.H) * PACK.h); dot.visible = true; dot.position.set(lx, ly, 0.003); } else dot.visible = false;
    if (slotHit !== hover) { hover = slotHit; }
    if (pressed && slotHit >= 0) { inventory.click(slotHit); if (audio) audio.play('click', { gain: 0.5 }); return slotHit; }
    return -1;
  }

  return {
    root, showName, openBackpack, closeBackpack, pointPack,
    get backpackOpen() { return packOpen; },
    get hover() { return hover; },
    markDirty() { dirty = true; },
    boards: { wrist, strip, pack, pop, popScreen, cross },
    update(dt, isScreen) {
      if (isScreen !== screen) { screen = isScreen; dirty = true; }
      if (dirty) { dirty = false; drawWrist(); drawStrip(); if (packOpen) drawPack(); drawnHover = hover; }
      else if (packOpen && hover !== drawnHover) { drawPack(); drawnHover = hover; }
      strip.mesh.visible = screen; cross.visible = screen && !packOpen;
      if (screen) wrist.mesh.visible = false; else placeWrist();
      if (popT > 0) { popT -= dt; pop.mesh.visible = !screen && popT > 0; popScreen.mesh.visible = screen && popT > 0; const a = Math.min(1, popT * 3); pop.mesh.material.opacity = a; popScreen.mesh.material.opacity = a; }
      else { pop.mesh.visible = false; popScreen.mesh.visible = false; }
      if (packOpen && loco.head.distanceTo(pack.mesh.position) > 2.2) return closeBackpack();
      return null;
    },
  };
}
