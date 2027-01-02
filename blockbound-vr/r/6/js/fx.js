// BLOCKBOUND dig effects: our own 10-stage crack overlay, block-coloured dig particles, the ghost cube for placing and
// the laptop's target outline. One InstancedMesh for all particles; nothing is allocated per frame.
import * as THREE from 'three';
import { SOLID } from './blocks.js';
import { rng } from './audio.js';

export const CRACK_STAGES = 10;

// The crack picture: ink fissures that grow from a few seeds, revealed a little more per stage, with a pale chip
// beside some strokes so it reads on dark blocks too. Returns per-stage pixel lists (pure; painted onto a canvas below).
export function crackPixels(seed = 17) {
  const R = rng(seed), seen = new Set(), order = [];
  const heads = [[8, 8], [4 + (R() * 3 | 0), 11], [11, 4 + (R() * 3 | 0)]];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  let guard = 0;
  while (order.length < 96 && guard++ < 4000) {
    const h = heads[(R() * heads.length) | 0], d = dirs[(R() * dirs.length) | 0];
    const x = h[0] + d[0], y = h[1] + d[1]; if (x < 0 || y < 0 || x > 15 || y > 15) continue;
    const k = x + y * 16; h[0] = x; h[1] = y; if (seen.has(k)) continue; seen.add(k); order.push([x, y]);
    if (R() < 0.08 && heads.length < 7) heads.push([x, y]);
  }
  const stages = [];
  for (let s = 0; s < CRACK_STAGES; s++) stages.push(order.slice(0, Math.round(order.length * Math.pow((s + 1) / CRACK_STAGES, 1.3))));
  return stages;
}
function crackTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 16 * CRACK_STAGES; c.height = 16; const g = c.getContext('2d'); if (!g) return null;
  crackPixels().forEach((px, s) => {
    for (const [x, y] of px) { g.fillStyle = 'rgba(29,26,22,0.86)'; g.fillRect(s * 16 + x, y, 1, 1); }
    for (let i = 0; i < px.length; i += 3) { const [x, y] = px[i]; if (y < 15) { g.fillStyle = 'rgba(239,227,198,0.32)'; g.fillRect(s * 16 + x, y + 1, 1, 1); } }
  });
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / CRACK_STAGES, 1); return t;
}

export function createFx({ scene = null, world }) {
  const root = new THREE.Group(); root.name = 'digFx'; if (scene) scene.add(root);
  // --- crack overlays (two, one per hand's latest block)
  const base = crackTexture(), cracks = [];
  for (let i = 0; i < 2; i++) {
    const tex = base ? base.clone() : null; if (tex) { tex.needsUpdate = true; tex.repeat.set(1 / CRACK_STAGES, 1); }
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.004, 1.004, 1.004), new THREE.MeshBasicMaterial({ map: tex, color: tex ? 0xffffff : 0x1d1a16, transparent: true, opacity: tex ? 1 : 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true }));
    m.visible = false; m.renderOrder = 2; m.name = 'crack'; root.add(m); cracks.push(m);
  }
  function showCracks(list) { // list: [{ x, y, z, stage }] newest first
    for (let i = 0; i < cracks.length; i++) {
      const e = list[i], m = cracks[i]; if (!e) { m.visible = false; continue; }
      m.visible = true; m.position.set(e.x + 0.5, e.y + 0.5, e.z + 0.5); if (m.material.map) m.material.map.offset.x = Math.min(CRACK_STAGES - 1, e.stage) / CRACK_STAGES;
    }
  }
  // --- particles
  const PN = 96, pg = new THREE.BoxGeometry(1, 1, 1), pm = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const pmesh = new THREE.InstancedMesh(pg, pm, PN); pmesh.count = 0; pmesh.frustumCulled = false; pmesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); pmesh.setColorAt(0, new THREE.Color()); root.add(pmesh);
  const parts = Array.from({ length: PN }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.05, c: new THREE.Color() }));
  let pn = 0; const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
  function burst(pos, normal, colour, n = 5, speed = 1.6) {
    for (let i = 0; i < n; i++) {
      const q = pn < PN ? parts[pn++] : parts[(Math.random() * PN) | 0];
      q.p.set(pos.x + (Math.random() - 0.5) * 0.3, pos.y + (Math.random() - 0.5) * 0.3, pos.z + (Math.random() - 0.5) * 0.3);
      if (normal) q.p.addScaledVector(normal, 0.06);
      q.v.set((Math.random() - 0.5) * speed, Math.random() * speed * 0.9 + 0.6, (Math.random() - 0.5) * speed); if (normal) q.v.addScaledVector(normal, speed * 0.6);
      q.life = q.max = 0.45 + Math.random() * 0.5; q.size = 0.035 + Math.random() * 0.045;
      q.c.copy(colour).multiplyScalar(0.75 + Math.random() * 0.4);
    }
  }
  function updateParticles(dt) {
    for (let i = pn - 1; i >= 0; i--) {
      const q = parts[i]; q.life -= dt;
      if (q.life <= 0) { pn--; const t = parts[i]; parts[i] = parts[pn]; parts[pn] = t; continue; }
      q.v.y -= 14 * dt; q.p.addScaledVector(q.v, dt);
      if (world && SOLID[world.getBlock(Math.floor(q.p.x), Math.floor(q.p.y - q.size / 2), Math.floor(q.p.z))] && q.v.y < 0) { q.p.y = Math.floor(q.p.y - q.size / 2) + 1 + q.size / 2; q.v.y *= -0.25; q.v.x *= 0.5; q.v.z *= 0.5; }
    }
    for (let i = 0; i < pn; i++) { const q = parts[i], k = Math.min(1, q.life / q.max * 2.5); _s.setScalar(q.size * k); _m.compose(q.p, _q, _s); pmesh.setMatrixAt(i, _m); pmesh.setColorAt(i, q.c); }
    pmesh.count = pn; if (pn) { pmesh.instanceMatrix.needsUpdate = true; if (pmesh.instanceColor) pmesh.instanceColor.needsUpdate = true; }
  }
  // --- ghost cube (where a held block would go) and the laptop's target outline
  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
  const ghost = new THREE.Group(); ghost.visible = false; root.add(ghost);
  ghost.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xe7b43c, transparent: true, opacity: 0.95, depthWrite: false })));
  const ghostFill = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.98, 0.98), new THREE.MeshBasicMaterial({ color: 0xefe3c6, transparent: true, opacity: 0.16, depthWrite: false })); ghost.add(ghostFill);
  const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x1d1a16, transparent: true, opacity: 0.7, depthWrite: false })); outline.scale.setScalar(1.006); outline.visible = false; root.add(outline);
  let ghostT = 0;
  return {
    root, burst, showCracks,
    showGhost(x, y, z) { ghost.visible = true; ghost.position.set(x + 0.5, y + 0.5, z + 0.5); },
    hideGhost() { ghost.visible = false; },
    showOutline(x, y, z) { outline.visible = true; outline.position.set(x + 0.5, y + 0.5, z + 0.5); },
    hideOutline() { outline.visible = false; },
    update(dt) { updateParticles(dt); ghostT += dt; ghostFill.material.opacity = 0.12 + 0.07 * Math.sin(ghostT * 5); _v.set(0, 0, 0); },
    get particles() { return pn; },
    dispose() {
      if (scene) scene.remove(root);
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
      if (base) base.dispose(); root.clear();
    },
  };
}
