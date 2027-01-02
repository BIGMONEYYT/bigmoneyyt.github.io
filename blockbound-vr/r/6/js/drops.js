// BLOCKBOUND drops: the little spinning items a broken block leaves. Simple voxel physics (fall, land on tops, slide to a
// stop, pushed out of a block placed on them), bobbing, merging, magnet pickup by the head and hands, grab with the grip.
// Cubes and plant cards are drawn as two InstancedMeshes (2 draw calls however many drops), tools as their own meshes.
import * as THREE from 'three';
import { SOLID, CROSS, BLOCKS } from './blocks.js';
import { itemInfo, maxStack, makeItemMesh, isTool, isBlockItem, itemBase, isFlat } from './items.js';

export const DROP = { half: 0.125, gravity: 20, maxFall: 40, life: 300, pickupDelay: 0.35, cap: 120, magnet: 1.0, mergeDist: 0.7, catchDist: 0.22, claimWait: 2.5 };

// ------------------------------------------------------------------ physics (pure, tested in node)
const EPS = 1e-4;
function solid(getBlock, x, y, z) { return SOLID[getBlock(Math.floor(x), Math.floor(y), Math.floor(z))] === 1; }
// does the box (centre p, half h) overlap any solid cell?
function overlaps(getBlock, px, py, pz, h) {
  const x0 = Math.floor(px - h + EPS), x1 = Math.floor(px + h - EPS), y0 = Math.floor(py - h + EPS), y1 = Math.floor(py + h - EPS), z0 = Math.floor(pz - h + EPS), z1 = Math.floor(pz + h - EPS);
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (SOLID[getBlock(x, y, z)] === 1) return true;
  return false;
}
// If a block now fills the space the drop is in, move it out: up out of a filled centre cell, away from side walls.
export function unstick(b, getBlock, h = DROP.half) {
  const p = b.p; let moved = false;
  for (let k = 0; k < 6 && solid(getBlock, p.x, p.y, p.z); k++) { p.y = Math.floor(p.y) + 1 + h + EPS; b.v.y = Math.max(0, b.v.y); moved = true; }
  if (!overlaps(getBlock, p.x, p.y, p.z, h)) return moved;
  const cx = Math.floor(p.x), cy = Math.floor(p.y), cz = Math.floor(p.z);
  if (p.x - h < cx && SOLID[getBlock(cx - 1, cy, cz)]) { p.x = cx + h + EPS; moved = true; }
  if (p.x + h > cx + 1 && SOLID[getBlock(cx + 1, cy, cz)]) { p.x = cx + 1 - h - EPS; moved = true; }
  if (p.z - h < cz && SOLID[getBlock(cx, cy, cz - 1)]) { p.z = cz + h + EPS; moved = true; }
  if (p.z + h > cz + 1 && SOLID[getBlock(cx, cy, cz + 1)]) { p.z = cz + 1 - h - EPS; moved = true; }
  if (p.y + h > cy + 1 && SOLID[getBlock(cx, cy + 1, cz)]) { p.y = cy + 1 - h - EPS; moved = true; }
  if (p.y - h < cy && SOLID[getBlock(cx, cy - 1, cz)]) { p.y = cy + h + EPS; moved = true; }
  return moved;
}
function moveAxis(b, getBlock, axis, d, h) {
  if (d === 0) return false;
  const p = b.p; p[axis] += d;
  if (!overlaps(getBlock, p.x, p.y, p.z, h)) return false;
  if (d > 0) p[axis] = Math.floor(p[axis] + h - EPS) - h - EPS; else p[axis] = Math.floor(p[axis] - h + EPS) + 1 + h + EPS;
  b.v[axis] = 0;
  return true;
}
// One physics step. Sub-steps keep each move under 0.2 m so a drop never skips a whole block at any speed.
export function stepBody(b, dt, getBlock, h = DROP.half) {
  unstick(b, getBlock, h);
  const v = b.v, inWater = b.inWater = BLOCKS[getBlock(Math.floor(b.p.x), Math.floor(b.p.y), Math.floor(b.p.z))]?.liquid || false;
  const speed = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z), DROP.gravity * dt), n = Math.min(12, Math.max(1, Math.ceil(speed * dt / 0.2))), s = dt / n;
  for (let i = 0; i < n; i++) {
    if (inWater) { v.y += (1.5 - v.y) * Math.min(1, s * 3); v.x *= 1 - Math.min(1, s * 3); v.z *= 1 - Math.min(1, s * 3); } // drifts up slowly
    else { v.y -= DROP.gravity * s; if (v.y < -DROP.maxFall) v.y = -DROP.maxFall; }
    const wasDown = v.y <= 0;
    const hitY = moveAxis(b, getBlock, 'y', v.y * s, h);
    b.ground = hitY && wasDown;
    moveAxis(b, getBlock, 'x', v.x * s, h); moveAxis(b, getBlock, 'z', v.z * s, h);
    if (b.ground) { const f = Math.exp(-10 * s); v.x *= f; v.z *= f; }
  }
  return b;
}

// ------------------------------------------------------------------ drops + drawing
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const FACE_TOP = 0, FACE_SIDE = 1, FACE_BOT = 2;
function faceGeometry(geo, kinds) { const a = new Float32Array(geo.attributes.position.count); for (let i = 0; i < a.length; i++) a[i] = kinds(i); geo.setAttribute('aFace', new THREE.BufferAttribute(a, 1)); return geo; }
function atlasMaterial(atlas, cross) {
  const tex = atlas && atlas.texture || null;
  const m = new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff, side: cross ? THREE.DoubleSide : THREE.FrontSide, alphaTest: cross ? 0.5 : 0 });
  if (tex) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFace;\nattribute vec4 aTop;\nattribute vec4 aSide;\nattribute vec4 aBot;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n  { vec4 rr = aFace < 0.5 ? aTop : (aFace < 1.5 ? aSide : aBot); vMapUv = mix(rr.xy, rr.zw, uv); }');
    };
    m.customProgramCacheKey = () => 'blockbound-drop-' + (cross ? 'x' : 'c');
  }
  return m;
}

export function createDrops({ scene = null, world, inventory, audio = null, atlas = null, getBlock = null } = {}) {
  const get = getBlock || ((x, y, z) => world.getBlock(x, y, z));
  atlas = atlas || (world && world.atlas) || null;
  const CAP = DROP.cap, drops = [], pool = [];
  const uvCache = new Map();
  const rectsFor = (id) => {
    let r = uvCache.get(id); if (r) return r; r = new Float32Array(12).fill(0); const b = BLOCKS[id];
    if (b && b.tiles && atlas && atlas.uv) { ['top', 'side', 'bottom'].forEach((k, i) => { let u = null; try { u = atlas.uv(b.tiles[k]); } catch { /* missing tile */ } if (u) r.set(u, i * 4); }); }
    uvCache.set(id, r); return r;
  };

  // instanced cubes and plant cards
  const cubeGeo = faceGeometry(new THREE.BoxGeometry(DROP.half * 2, DROP.half * 2, DROP.half * 2), (i) => (i >= 8 && i < 12 ? FACE_TOP : i >= 12 && i < 16 ? FACE_BOT : FACE_SIDE));
  const crossGeo = faceGeometry(new THREE.PlaneGeometry(0.34, 0.34), () => FACE_SIDE);
  const mk = (geo, cross) => {
    const uv = [new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)];
    for (const a of uv) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTop', uv[0]); geo.setAttribute('aSide', uv[1]); geo.setAttribute('aBot', uv[2]);
    const mesh = new THREE.InstancedMesh(geo, atlasMaterial(atlas, cross), CAP); mesh.count = 0; mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.name = cross ? 'dropCards' : 'dropCubes'; if (scene) scene.add(mesh);
    return { mesh, uv };
  };
  const cubes = mk(cubeGeo, false), cards = mk(crossGeo, true);
  const toolRoot = new THREE.Group(); toolRoot.name = 'dropTools'; if (scene) scene.add(toolRoot);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _pos = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color(), _d = new THREE.Vector3();
  let time = 0, mergeT = 0, lightT = 0;

  function alloc() { return pool.pop() || { id: 0, count: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), ground: false, inWater: false, age: 0, delay: 0, fly: false, spin: 0, light: 1, mesh: null, netId: null, claimT: 0 }; }
  function free(i) {
    const d = drops[i]; drops[i] = drops[drops.length - 1]; drops.pop();
    if (d.mesh) { toolRoot.remove(d.mesh); d.mesh = null; }
    d.netId = null; d.claimT = 0; pool.push(d);
  }

  // Adds a drop (or tops up a resting one of the same item close by). Returns the drop or null.
  // netId: a drop shared with other players (netdrops.js). Shared drops never merge, so every copy keeps the same count.
  function spawn(id, count, pos, vel = null, delay = DROP.pickupDelay, netId = null) {
    id = itemBase(id); if (!itemInfo(id) || count <= 0) return null;
    if (netId != null && findNet(netId)) return null; // already here
    if (!isTool(id) && netId == null) { // merge straight into a neighbour with room
      for (const o of drops) if (o.id === id && !o.fly && o.netId == null && o.count + count <= maxStack(id) && o.p.distanceToSquared(pos) < 1) { o.count += count; o.age = Math.min(o.age, 1); return o; }
    }
    if (drops.length >= CAP) { let old = 0; for (let i = 1; i < drops.length; i++) if (drops[i].age > drops[old].age) old = i; free(old); }
    const d = alloc(); d.id = id; d.count = count; d.p.copy(pos); if (vel) d.v.copy(vel); else d.v.set((Math.random() - 0.5) * 1.6, 2 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6);
    d.ground = false; d.age = 0; d.delay = delay; d.fly = false; d.spin = Math.random() * 6.28; d.light = 1; d.netId = netId; d.claimT = 0;
    if (!isBlockItem(id)) { d.mesh = makeItemMesh(id, atlas); d.mesh.scale.setScalar(isTool(id) ? 0.75 : 1); d.mesh.userData.flat = isTool(id); toolRoot.add(d.mesh); } // tools and materials: their own voxel meshes
    drops.push(d); return d;
  }

  function merge() {
    const r2 = DROP.mergeDist * DROP.mergeDist;
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i]; if (a.fly || isTool(a.id) || a.netId != null) continue; const max = maxStack(a.id);
      for (let j = drops.length - 1; j > i; j--) {
        const b = drops[j]; if (b.id !== a.id || b.fly || b.netId != null || a.count >= max) continue;
        if (a.p.distanceToSquared(b.p) > r2) continue;
        const k = Math.min(b.count, max - a.count); a.count += k; b.count -= k; a.age = Math.min(a.age, b.age);
        if (b.count <= 0) free(j);
      }
    }
  }

  // targets: [{ p: Vector3, r: radius }] — head and hands. A drop inside a target's radius that fits flies in and is added.
  function update(dt, targets = null) {
    time += dt; mergeT += dt; lightT += dt;
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]; d.age += dt; d.spin += dt * 1.7; if (d.delay > 0) d.delay -= dt;
      if (d.age > DROP.life) { free(i); continue; }
      if (d.claimT > 0) { if (time - d.claimT < DROP.claimWait) continue; d.claimT = 0; } // asked the host for it: hover until it answers
      // magnet
      let tgt = null, best = 1e9;
      if (targets && d.delay <= 0) for (const t of targets) { if (!t || !t.p) continue; const q = d.p.distanceToSquared(t.p), r = t.r || DROP.magnet; if (q < r * r && q < best) { best = q; tgt = t; } }
      if (tgt && inventory && inventory.canAdd(d.id) <= 0) api.fullNear = true;
      if (tgt && (!inventory || inventory.canAdd(d.id) > 0)) {
        d.fly = true; const dist = Math.sqrt(best), S = api.scale > 0 ? api.scale : 1, r = tgt.r || DROP.magnet;
        if (dist < DROP.catchDist * S) {
          // a shared drop is only ours once the host says so (first claim wins); api.net.want() -> true: take it now
          if (d.netId != null && api.net && !api.net.want(d)) { d.claimT = time || 1e-6; d.fly = false; continue; }
          const left = inventory ? inventory.add(d.id, d.count) : 0;
          if (left < d.count && audio) audio.play('pop', { pos: tgt.p, gain: 0.55, rate: 0.9 + Math.random() * 0.3 });
          if (d.netId != null) { const id = d.id; free(i); if (left > 0 && api.net && api.net.leftover) api.net.leftover(id, left, tgt.p); continue; }
          if (left <= 0) { free(i); continue; }
          d.count = left; d.fly = false; d.delay = 1;
          continue;
        }
        _d.subVectors(tgt.p, d.p).multiplyScalar(1 / dist); const sp = (3 + Math.max(0, 1 - dist / r) * 9 * (r / S)) * S; // 3..12 m/s at S = 1
        d.p.addScaledVector(_d, Math.min(dist, sp * dt)); d.v.set(0, 0, 0);
        continue;
      }
      d.fly = false;
      stepBody(d, dt, get);
      if (d.p.y < -20) free(i);
    }
    if (mergeT > 0.5) { mergeT = 0; merge(); }
    if (lightT > 0.5) { lightT = 0; lightAll(); }
    draw();
  }
  function lightAll() {
    if (!world || typeof world.surfaceY !== 'function') return;
    for (const d of drops) { let s = -1; try { s = world.surfaceY(Math.floor(d.p.x), Math.floor(d.p.z)); } catch { /* unknown */ } d.light = s >= 0 && s > Math.floor(d.p.y) ? 0.42 : 1; }
  }
  function draw() {
    let nc = 0, nx = 0;
    for (const d of drops) {
      const bob = d.ground ? 0.05 + Math.sin(time * 2.6 + d.spin) * 0.04 : 0;
      _pos.set(d.p.x, d.p.y + bob, d.p.z); _q.setFromAxisAngle(_up, d.spin);
      if (d.mesh) { // tools lie flat and turn slowly; materials stand up and spin
        d.mesh.position.copy(_pos);
        if (d.mesh.userData.flat) { d.mesh.position.y += 0.02 - DROP.half; d.mesh.quaternion.copy(_q).multiply(FLAT); } else { d.mesh.quaternion.copy(_q); d.mesh.scale.setScalar(d.count > 1 ? 1.12 : 1); }
        continue;
      }
      const cross = isFlat(d.id), tgt = cross ? cards : cubes, k = cross ? nx++ : nc++;
      // a stack of several shows as a slightly bigger item
      _s.setScalar(d.count > 1 ? (d.count > 16 ? 1.18 : 1.08) : 1); _m.compose(_pos, _q, _s); tgt.mesh.setMatrixAt(k, _m);
      _col.setScalar(d.light); tgt.mesh.setColorAt(k, _col);
      const r = rectsFor(d.id); tgt.uv[0].array.set(r.subarray(0, 4), k * 4); tgt.uv[1].array.set(r.subarray(4, 8), k * 4); tgt.uv[2].array.set(r.subarray(8, 12), k * 4);
    }
    flush(cubes, nc); flush(cards, nx);
  }
  function flush(t, n) {
    t.mesh.count = n; if (!n) return;
    t.mesh.instanceMatrix.needsUpdate = true; if (t.mesh.instanceColor) t.mesh.instanceColor.needsUpdate = true;
    t.uv[0].needsUpdate = t.uv[1].needsUpdate = t.uv[2].needsUpdate = true;
  }
  function clear() { while (drops.length) free(drops.length - 1); draw(); }
  function dispose() {
    clear(); if (scene) { scene.remove(cubes.mesh); scene.remove(cards.mesh); scene.remove(toolRoot); }
    cubeGeo.dispose(); crossGeo.dispose(); cubes.mesh.material.dispose(); cards.mesh.material.dispose(); cubes.mesh.dispose(); cards.mesh.dispose();
  }
  function findNet(n) { if (n == null) return null; for (const d of drops) if (d.netId === n) return d; return null; }
  // Removes a shared drop (someone took it). Returns { id, count } of what was here, or null.
  function removeNet(n) { for (let i = 0; i < drops.length; i++) if (drops[i].netId === n) { const d = drops[i], r = { id: d.id, count: d.count }; free(i); return r; } return null; }
  // net: { want(drop) -> bool, leftover(id, n, pos) } set by netdrops.js
  const api = { spawn, update, clear, dispose, drops, findNet, removeNet, net: null, fullNear: false, scale: 1, get count() { return drops.length; }, meshes: { cubes: cubes.mesh, cards: cards.mesh, tools: toolRoot } };
  return api;
}
