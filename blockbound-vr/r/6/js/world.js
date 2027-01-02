// BLOCKBOUND world: chunk streaming around the player, the worker pool, block edits and saving, raycasts, and the look of the
// world (terrain materials, sun + moon with a following shadow map, hemisphere light, fog, sky, clouds, water).
// world.blockData get/set/delete(x, y, z): plain objects per cell (chest contents, furnace state), saved with the edits and
// cleared by setBlock when the cell gets a block of another `base`; onChange listeners then get that data as a 6th argument.
// Update 3 (shared code worlds): every edit and every block data change carries a time t (ms, the editor's clock, plus a
// fraction 1..1023/1024 from the editor's id so two players never tie). The newest t per cell wins when copies meet:
//   world.setBlock(x, y, z, id, { remote, t, bulk })   remote edits are applied only when newer than what the cell has (also
//       into chunks that aren't loaded: they are kept in the store and appear when the chunk loads), and never echoed.
//       bulk (sync merges): the chunk re-meshes ~250 ms after the last cell instead of at once.
//       Local edits get a fresh t that is always newer than the cell's current one (clock skew can't lose your edit).
//   world.onChange listeners: (x, y, z, oldId, newId, cleared, meta { remote, t })
//   world.blockData.set(x, y, z, obj, { remote, t, force }) / delete(x, y, z, { remote, t }) / time(x, y, z)
//   world.onDataChange listeners: (x, y, z, obj | undefined, meta { remote, t }) for blockData set/delete calls (not for
//       data cleared by setBlock: every copy clears that itself). A remote set of a cell that already holds an object
//       rewrites that object in place, so panels and stations keep their reference.
//   world.setEditor(id) picks the tie-break fraction (sync calls it with net.me.id); world.stamp(after) -> a new local t.
// seedFromCode(code) -> the seed of a code world (stable 32-bit hash, never 0).
// world.dispose() frees workers, meshes, materials, textures, the shadow map, sky objects and listeners, and closes the
// store after a last save (returns that promise), so main can switch worlds in place many times.
// timeOfDay: 0 = sunrise, 0.25 = noon, 0.5 = sunset, 0.75 = midnight. A full day is 20 minutes (12.5 min day, 7.5 min night).
// Update 6:
//   world.blockLightAt(x, y, z) -> 0..14 block light (torches 14, lit furnaces 13, -1 per step through non-opaque cells;
//       the same numbers the mesher draws). Placing or breaking a light re-meshes every chunk its light reaches at once.
//   Crops grow on random ticks in loaded chunks: each crop moves up a stage on average every CROP_TUNE.wetSeconds (45 s) on wet
//       farmland, CROP_TUNE.drySeconds (60 s) on dry, if it sees the sky (or a neighbour column does) or block light >= 9.
//       Growth goes through setBlock, so friends see it; only one player grows them: world.setGrowAuthority(bool)
//       (sync.js: the host, or offline). world.tickCrops(seconds) runs the ticks (update() calls it; tests call it).
//   world.farmlandWet(x, y, z): water within 4 blocks sideways on its level or one above.
//   world.raycast also hits torches (blocks.js PICK).
import * as THREE from 'three';
import { B, BLOCKS, AIR, UNLOADED, SOLID, CROSS, LIQUID, OPAQUE, GLOW, CROP, PICK, supportOK, farmlandWet as wetAt } from './blocks.js';
import { createGenerator, CS, CH, CV, SEA } from './worldgen.js';
import { meshChunk } from './mesher.js';
import { createTextures } from './textures.js';
import { createSky } from './sky.js';
import { createWaterMaterial } from './water.js';
import { openStore } from './store.js';

const V3 = THREE.Vector3;
const KEY = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);
const DAY_SECONDS = 750, NIGHT_SECONDS = 450;
const SHADOW_BOX = 40;
export const CROP_TUNE = { wetSeconds: 45, drySeconds: 60, tick: 1, light: 9 };
export const BLOCK_LIGHT_GAIN = 1.0;
const LEAFY = (id) => id === B.OAK_LEAVES || id === B.PINE_LEAVES;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const tnum = (t) => (Number.isFinite(+t) ? +t : 0);
const clone = (o) => (o === null || o === undefined ? o : JSON.parse(JSON.stringify(o)));

// FNV-1a over the text, then a final avalanche; never 0 (0 means "pick a seed" in settings)
export function hash32(text) {
  let h = 0x811c9dc5; text = String(text);
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return h >>> 0;
}
export function seedFromCode(code) { const h = hash32('blockbound-code:' + String(code || '').trim().toUpperCase()); return h || 0x9e3779b9; }
// the tie-break fraction of an editor: 1..1023 / 1024 (exact in a double next to a ms timestamp)
export function editorFraction(id) { return id === undefined || id === null || id === '' ? 0 : (1 + (hash32('ed:' + id) % 1023)) / 1024; }
// is edit (t, id) newer than what a cell has (tOld, idOld)? Equal times (old saves, t = 0) fall back to the bigger id.
export function newerEdit(t, id, tOld, idOld) { return t > tOld || (t === tOld && idOld !== undefined && id > idOld); }

// ---------------------------------------------------------------- worker pool (inline fallback when there is no Worker)
function createPool(seed, size = 2) {
  const queue = [], inflight = new Map(); let nextId = 1, dead = false;
  const workers = [];
  if (typeof Worker !== 'undefined') {
    for (let i = 0; i < size; i++) {
      try {
        const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        const slot = { w, busy: 0, dead: false };
        w.onmessage = (e) => { const d = e.data, job = inflight.get(d.id); if (!job) return; inflight.delete(d.id); slot.busy--; d.error ? job.reject(new Error(d.error)) : job.resolve(d); pump(); };
        w.onerror = (e) => { console.error('BLOCKBOUND worker failed', e.message || e); slot.dead = true; for (const [id, j] of inflight) if (j.slot === slot) { inflight.delete(id); queue.unshift(j); } pump(); e.preventDefault && e.preventDefault(); };
        workers.push(slot);
      } catch (e) { console.warn('BLOCKBOUND: no module workers, building chunks on the main thread', e.message); break; }
    }
  }
  let gen = null, inlineBusy = false;
  function runInline(job) { // node tests / old browsers: same pure functions, one job per macrotask
    inlineBusy = true;
    setTimeout(() => {
      if (dead) { inlineBusy = false; return; }
      try {
        const m = job.msg; let d;
        if (m.type === 'gen') { if (!gen) gen = createGenerator(seed); const r = gen.generate(m.cx, m.cz); d = { id: job.id, vox: r.vox, tint: r.tint }; }
        else d = { id: job.id, mesh: meshChunk(m.chunks, m.tint, m.cx, m.cz, m.lit || null) };
        job.resolve(d);
      } catch (e) { job.reject(e); }
      inlineBusy = false; pump();
    }, 0);
  }
  function pump() {
    while (queue.length && !dead) {
      const live = workers.filter((s) => !s.dead);
      if (!live.length) { if (inlineBusy) return; runInline(queue.shift()); return; }
      let best = null; for (const s of live) if (s.busy < 2 && (!best || s.busy < best.busy)) best = s;
      if (!best) return;
      const job = queue.shift(); job.slot = best; best.busy++; inflight.set(job.id, job);
      best.w.postMessage(job.msg, job.transfer || []);
    }
  }
  function run(msg, { priority = false, transfer } = {}) {
    if (dead) return new Promise(() => {}); // a disposed world: the job never finishes (nothing waits on it any more)
    return new Promise((resolve, reject) => { const job = { id: nextId++, msg, resolve, reject, transfer }; msg.id = job.id; if (priority) queue.unshift(job); else queue.push(job); pump(); });
  }
  return { run, pending: () => queue.length + inflight.size + (inlineBusy ? 1 : 0), queued: () => queue.length, free: () => { const live = workers.filter((s) => !s.dead); return live.length ? live.reduce((n, s) => n + Math.max(0, 2 - s.busy), 0) - queue.length : inlineBusy || queue.length ? 0 : 1; }, workers: workers.length, get alive() { return dead ? 0 : workers.filter((s) => !s.dead).length; },
    terminate() { dead = true; queue.length = 0; inflight.clear(); for (const s of workers) { s.w.onmessage = s.w.onerror = null; s.w.terminate(); s.dead = true; } gen = null; } };
}

// ---------------------------------------------------------------- terrain materials (Lambert + array texture)
const blockGain = { value: BLOCK_LIGHT_GAIN };
function terrainMaterial(tex, time, kind) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: kind === 'plants' ? THREE.DoubleSide : THREE.FrontSide, alphaTest: kind === 'opaque' ? 0 : 0.5 });
  m.name = 'terrain-' + kind;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tTiles = { value: tex }; sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aTile;\nattribute vec3 aBlk;\nvarying vec3 vTile;\nvarying vec3 vBlk;\nuniform float uTime;' + (kind === 'plants' ? '' : '\nvarying float vGlow;'))
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = aTile.xyz;\nvBlk = aBlk * aBlk;' + (kind === 'plants' ? '' : '\nvGlow = aTile.w / 255.0;'))
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= vColor.rgb;')
      .replace('#include <begin_vertex>', kind === 'plants'
        ? '#include <begin_vertex>\n{ float sw = aTile.w / 255.0; vec4 wq = modelMatrix * vec4(position, 1.0); transformed.x += sw * 1.1 * sin(uTime * 1.7 + wq.x * 0.55 + wq.z * 0.3); transformed.z += sw * 0.8 * cos(uTime * 1.3 + wq.z * 0.5 - wq.x * 0.2); }'
        : '#include <begin_vertex>');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray tTiles;\nvarying vec3 vTile;\nvarying vec3 vBlk;\nuniform float uBlockGain;')
      .replace('#include <map_fragment>', 'vec4 bbTex = texture(tTiles, vTile);\ndiffuseColor *= bbTex;')
      // block light (torches, lit furnaces): whichever is brighter, the daylight-lit colour or the firelight
      .replace('#include <opaque_fragment>', 'outgoingLight = max(outgoingLight, bbTex.rgb * vBlk * uBlockGain);\n#include <opaque_fragment>');
    sh.uniforms.uBlockGain = blockGain;
    // glowing faces (lit furnace mouth, tile.w = 255): the warm texels shine on their own, even in a black cave
    if (kind !== 'plants') sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vGlow > 0.5) { vec4 gt = texture(tTiles, vTile); float warm = clamp((gt.r - gt.b) * 2.5 - 0.15, 0.0, 1.0); totalEmissiveRadiance += gt.rgb * warm * (1.5 + 0.25 * sin(uGlowTime * 7.0 + vTile.x * 3.0)); }')
      .replace('uniform sampler2DArray tTiles;', 'uniform sampler2DArray tTiles;\nuniform float uGlowTime;');
    if (kind !== 'plants') sh.uniforms.uGlowTime = time;
    // plants: both sides are lit like the ground under them (their normal points up), so the back face isn't dark
    if (kind === 'plants') sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'blockbound-terrain-' + kind;
  return m;
}
function depthMaterial(tex) { // shadow caster for cut-out blocks and plants: holes in leaves let light through
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tTiles = { value: tex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTile;\nvarying vec3 vTile;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = aTile.xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray tTiles;\nvarying vec3 vTile;').replace('#include <map_fragment>', 'diffuseColor.a = texture(tTiles, vTile).a;');
  };
  m.customProgramCacheKey = () => 'blockbound-depth-cutout';
  return m;
}

// ---------------------------------------------------------------- the world
export async function createWorld({ scene, renderer = null, camera = null, seed = 1, saveName = 'world', settings = null, onProgress = null, store: storeIn = null, workers = 2, clock = () => Date.now(), rand = Math.random } = {}) {
  const prog = (p) => { try { onProgress && onProgress(p); } catch { /* ui only */ } };
  const setting = (k, d) => { try { const v = settings && settings.get(k); return v === undefined || v === null ? d : v; } catch { return d; } };
  seed = seed >>> 0 || 1;
  const gen = createGenerator(seed);
  const maxAniso = renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
  const tx = createTextures(THREE, { anisotropy: Math.min(4, maxAniso) });
  prog(0.3);
  const store = storeIn || await openStore(saveName);
  prog(0.6);
  const pool = createPool(seed, workers);
  prog(0.9);

  // ---- scene pieces
  const root = new THREE.Group(); root.name = 'terrain'; if (scene) scene.add(root);
  const time = { value: 0 };
  const mats = { opaque: terrainMaterial(tx.array, time, 'opaque'), cutout: terrainMaterial(tx.array, time, 'cutout'), plants: terrainMaterial(tx.array, time, 'plants'), water: createWaterMaterial() };
  const cutDepth = depthMaterial(tx.array);
  const blockMaterial = new THREE.MeshLambertMaterial({ map: tx.atlas.texture }); blockMaterial.name = 'block-item';
  const sky = createSky(scene, { seed });
  const sun = new THREE.DirectionalLight(0xffffff, 2), hemi = new THREE.HemisphereLight(0xa8c8f4, 0x72604a, 1.1);
  sun.name = 'sun'; hemi.name = 'sky-light';
  const sm = sun.shadow; sm.mapSize.set(1024, 1024); sm.camera.left = sm.camera.bottom = -SHADOW_BOX / 2; sm.camera.right = sm.camera.top = SHADOW_BOX / 2;
  sm.camera.near = 1; sm.camera.far = 180; sm.bias = -0.0006; sm.normalBias = 0.045; sm.camera.updateProjectionMatrix();
  sun.castShadow = !!setting('shadows', true);
  if (scene) { scene.add(sun, sun.target, hemi); scene.fog = new THREE.Fog(0xa9cff2, 40, 70); scene.background = new THREE.Color(0xa9cff2); }
  const fog = scene ? scene.fog : new THREE.Fog(0xa9cff2, 40, 70);
  const unsub = [];
  if (settings && settings.on) {
    unsub.push(settings.on('shadows', (v) => { sun.castShadow = !!v; }));
    unsub.push(settings.on('viewDistance', () => { lastPC = null; }));
  }

  // ---- chunk table
  const chunks = new Map();
  let lastChunk = null;
  const chunkAt = (cx, cz) => { const c = lastChunk; if (c && c.cx === cx && c.cz === cz) return c; const d = chunks.get(KEY(cx, cz)); if (d) lastChunk = d; return d; };
  function getBlock(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0) return B.CORE; if (y >= CH) return AIR;
    const c = chunkAt(x >> 4, z >> 4); if (!c || !c.vox) return UNLOADED;
    return c.vox[(x & 15) + ((z & 15) << 4) + (y << 8)];
  }
  const onChange = new Set();
  const stats = { chunks: 0, triangles: 0, pending: 0, meshed: 0 };
  const PLANT_R2 = 3.5 * 3.5; // grass and blooms are only drawn this many chunks out (they are lost in the fog beyond)
  const plantsVisible = (c) => !lastPC || (c.cx - lastPC[0]) ** 2 + (c.cz - lastPC[1]) ** 2 <= PLANT_R2;
  let sharedIndex = null;
  function indexFor(quads) {
    if (!sharedIndex || sharedIndex.quads < quads) {
      let n = 16384; while (n < quads) n *= 2;
      const a = new Uint32Array(n * 6); for (let q = 0; q < n; q++) { const o = q * 6, v = q * 4; a[o] = v; a[o + 1] = v + 1; a[o + 2] = v + 2; a[o + 3] = v; a[o + 4] = v + 2; a[o + 5] = v + 3; }
      sharedIndex = new THREE.BufferAttribute(a, 1); sharedIndex.quads = n;
    }
    return sharedIndex;
  }
  function makeMesh(part, kind, c, minY, maxY) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(part.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(part.nrm, 3, true));
    if (kind === 'water') { g.setAttribute('aLight', new THREE.BufferAttribute(part.light, 1, true)); g.setAttribute('aBlk', new THREE.BufferAttribute(part.blk, 1, true)); }
    else { g.setAttribute('aTile', new THREE.BufferAttribute(part.tile, 4)); g.setAttribute('color', new THREE.BufferAttribute(part.col, 3, true)); g.setAttribute('aBlk', new THREE.BufferAttribute(part.blk, 3, true)); }
    g.setIndex(indexFor(part.quads)); g.setDrawRange(0, part.quads * 6);
    g.boundingBox = new THREE.Box3(new V3(0, minY * 16 - 2, 0), new V3(256, maxY * 16 + 2, 256));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mats[kind]);
    m.name = kind + ' ' + c.cx + ',' + c.cz; m.position.set(c.cx * CS, 0, c.cz * CS); m.scale.setScalar(1 / 16);
    m.castShadow = kind === 'opaque' || kind === 'cutout' || kind === 'plants'; m.receiveShadow = kind !== 'water';
    if (kind === 'cutout' || kind === 'plants') m.customDepthMaterial = cutDepth;
    if (kind === 'water') m.renderOrder = 1;
    if (kind === 'plants') m.visible = plantsVisible(c);
    m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(true); m.matrixWorldAutoUpdate = false; // the terrain root never moves
    m.userData.kind = kind; m.userData.quads = part.quads;
    return m;
  }
  let disposing = false;
  function disposeMeshes(c) { // the shared index buffer stays alive until the world goes (then the renderer frees it too)
    for (const m of c.meshes) { root.remove(m); if (!disposing) m.geometry.index = null; m.geometry.dispose(); }
    c.meshes = []; stats.triangles -= c.tris; c.tris = 0;
  }
  function applyMesh(c, r, ver) {
    if (chunks.get(c.k) !== c || ver < c.shownVer) return;
    disposeMeshes(c);
    for (const kind of ['opaque', 'cutout', 'plants', 'water']) { const p = r.parts[kind]; if (p) { const m = makeMesh(p, kind, c, r.minY, r.maxY); c.meshes.push(m); root.add(m); } }
    c.tris = r.tris; stats.triangles += r.tris; c.shownVer = ver; if (c.meshedOnce !== true) { c.meshedOnce = true; stats.meshed++; }
  }

  function newChunk(cx, cz) { const c = { cx, cz, k: KEY(cx, cz), vox: null, tint: null, gen: 0, ver: 0, reqVer: -1, shownVer: -1, meshing: 0, meshes: [], tris: 0, meshedOnce: false, lazyAt: 0, lights: null, crops: null }; chunks.set(c.k, c); return c; }
  // light sources and crops of a chunk, by cell index (kept up to date by setBlock)
  function indexChunk(c) {
    const v = c.vox; let lights = null, crops = null;
    for (let i = 0; i < v.length; i++) { const id = v[i]; if (id === 0) continue; if (GLOW[id]) (lights || (lights = new Set())).add(i); if (CROP[id]) (crops || (crops = new Set())).add(i); }
    c.lights = lights; c.crops = crops;
  }
  function track(c, i, old, id) {
    if (GLOW[old] && !GLOW[id] && c.lights) c.lights.delete(i); if (GLOW[id]) (c.lights || (c.lights = new Set())).add(i);
    if (CROP[old] && !CROP[id] && c.crops) c.crops.delete(i); if (CROP[id]) (c.crops || (c.crops = new Set())).add(i);
  }
  function requestGen(c) {
    c.gen = 1;
    pool.run({ type: 'gen', seed, cx: c.cx, cz: c.cz }).then((d) => {
      if (chunks.get(c.k) !== c) return;
      c.vox = d.vox; c.tint = d.tint; c.gen = 2; stats.chunks++;
      const ed = store.get(c.cx, c.cz); if (ed) for (const [i, id] of ed) c.vox[i] = id;
      indexChunk(c);
      if (lastChunk === c) lastChunk = null;
    }).catch((e) => { console.error('BLOCKBOUND chunk generation failed', c.cx, c.cz, e); c.gen = 0; });
  }
  function neighboursReady(c) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const n = chunks.get(KEY(c.cx + dx, c.cz + dz)); if (!n || n.gen !== 2) return false; }
    return true;
  }
  function requestMesh(c, priority) {
    const ver = c.ver; c.reqVer = ver; c.meshing++;
    const list = [], lit = []; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const n = chunks.get(KEY(c.cx + dx, c.cz + dz)); list.push(n.vox); lit.push(n.lights && n.lights.size ? 1 : 0); }
    pool.run({ type: 'mesh', cx: c.cx, cz: c.cz, chunks: list, tint: c.tint, lit }, { priority }).then((d) => {
      c.meshing--;
      if (priority) applyMesh(c, d.mesh, ver); else results.push({ c, r: d.mesh, ver });
    }).catch((e) => { c.meshing--; console.error('BLOCKBOUND meshing failed', c.cx, c.cz, e); });
  }
  const results = [];
  function unload(c) {
    disposeMeshes(c); chunks.delete(c.k); if (lastChunk === c) lastChunk = null; if (c.vox) stats.chunks--; if (c.meshedOnce) stats.meshed--;
    c.vox = null; c.gen = 0;
  }

  // ---- edits
  const dirtyNow = new Set(), dirtyLazy = new Set(); let flushQueued = false;
  function markDirty(cx, cz, lazy) { const c = chunks.get(KEY(cx, cz)); if (!c || c.gen !== 2) return; c.ver++; if (lazy) { c.lazyAt = now() + 250; dirtyLazy.add(c); } else dirtyNow.add(c); }
  function flushEdits() {
    flushQueued = false;
    for (const c of dirtyNow) { dirtyLazy.delete(c); if (chunks.get(c.k) === c && neighboursReady(c)) requestMesh(c, true); }
    dirtyNow.clear();
  }
  // ---- edit times
  let editorFrac = 0;
  function stamp(after = -1) { // a new local t, strictly newer than `after`
    let ms = Math.floor(tnum(clock())); const a = Math.floor(tnum(after));
    if (ms <= a) ms = a + 1;
    return ms + editorFrac;
  }
  function fire(x, y, z, old, id, cleared, meta) { for (const fn of onChange) { try { fn(x, y, z, old, id, cleared, meta); } catch (e) { console.error('world.onChange listener', e); } } }
  function setBlock(x, y, z, id, meta) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); id = id | 0;
    if (disposed || y < 0 || y >= CH || id < 0 || id > 255 || id === UNLOADED) return false;
    const remote = !!(meta && meta.remote);
    const cx = x >> 4, cz = z >> 4, c = chunkAt(cx, cz);
    const lx = x & 15, lz = z & 15, i = lx + (lz << 4) + (y << 8), tOld = store.timeOf(cx, cz, i);
    if (!c || !c.vox) { // not loaded (or still generating): a remote edit waits in the store and appears when the chunk loads
      if (!remote) return false;
      const t = tnum(meta.t), ed = store.get(cx, cz), idOld = ed ? ed.get(i) : undefined;
      if (!newerEdit(t, id, tOld, idOld)) return false;
      store.record(cx, cz, i, id, t);
      const b = BLOCKS[id];
      if (!(b && b.station) && store.getData(cx, cz, i) !== undefined && store.dataTime(cx, cz, i) <= t) store.deleteData(cx, cz, i, t);
      return true;
    }
    const old = c.vox[i];
    let t;
    if (remote) {
      t = tnum(meta.t);
      if (!newerEdit(t, id, tOld, old)) return false;
      if (old === id) { store.record(cx, cz, i, id, t); return false; } // same block, newer time: only the time changes
    } else {
      if (old === id) return false;
      t = stamp(Math.max(tOld, store.dataTime(cx, cz, i)));
    }
    c.vox[i] = id; store.record(cx, cz, i, id, t); track(c, i, old, id);
    // block data belongs to the block: a different block (other `base`) clears it. A furnace lighting up keeps it.
    // A remote edit keeps data that is newer than itself (the data arrived first).
    let cleared;
    if (baseOf(old) !== baseOf(id)) {
      const d = store.getData(cx, cz, i);
      if (d !== undefined && (!remote || store.dataTime(cx, cz, i) <= t)) { cleared = d; store.deleteData(cx, cz, i, t); }
    }
    const e0 = lx === 0 ? -1 : lx === 15 ? 1 : 0, f0 = lz === 0 ? -1 : lz === 15 ? 1 : 0;
    const soon = !(remote && meta.bulk); // a merge brings many cells over several frames: re-mesh once they settle
    markDirty(cx, cz, !soon);
    if (e0) markDirty(cx + e0, cz, !soon); if (f0) markDirty(cx, cz + f0, !soon); if (e0 && f0) markDirty(cx + e0, cz + f0, !soon);
    if (GLOW[old] !== GLOW[id]) { // a torch or a furnace fire: its light reaches 13 blocks, into the neighbours it reaches (now)
      const R = Math.max(GLOW[old], GLOW[id]);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || ((!dx || dx === e0) && (!dz || dz === f0))) continue;
        if ((dx < 0 && lx >= R) || (dx > 0 && 15 - lx >= R) || (dz < 0 && lz >= R) || (dz > 0 && 15 - lz >= R)) continue;
        markDirty(cx + dx, cz + dz, !soon);
      }
    }
    if (LIQUID[old] !== LIQUID[id]) { // farmland up to 4 blocks away turns wet or dry
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || ((!dx || dx === e0) && (!dz || dz === f0))) continue;
        if ((dx < 0 && lx > 3) || (dx > 0 && lx < 12) || (dz < 0 && lz > 3) || (dz > 0 && lz < 12)) continue;
        markDirty(cx + dx, cz + dz, true);
      }
    }
    if (OPAQUE[old] !== OPAQUE[id] || LEAFY(old) !== LEAFY(id)) { // sky light can change up to 14 blocks away, into the other neighbours
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || ((!dx || dx === e0) && (!dz || dz === f0))) continue; // the chunk itself and the ones re-meshed now
        if ((dx < 0 && lx > 13) || (dx > 0 && lx < 2) || (dz < 0 && lz > 13) || (dz > 0 && lz < 2)) continue;
        markDirty(cx + dx, cz + dz, true);
      }
    }
    if (!flushQueued) { flushQueued = true; (typeof queueMicrotask === 'function' ? queueMicrotask : (f) => Promise.resolve().then(f))(flushEdits); }
    fire(x, y, z, old, id, cleared, { remote, t });
    return true;
  }

  // ---- block data (chest contents, furnace state): plain JSON-able objects per cell, saved with the edits
  const baseOf = (id) => { const b = BLOCKS[id]; return b ? b.base : id; };
  const cell = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return y < 0 || y >= CH ? null : [x >> 4, z >> 4, (x & 15) + ((z & 15) << 4) + (y << 8)]; };
  const onDataChange = new Set();
  function fireData(x, y, z, obj, meta) { for (const fn of onDataChange) { try { fn(x, y, z, obj, meta); } catch (e) { console.error('world.onDataChange listener', e); } } }
  // a remote object for a cell: rewrite the object the cell already holds (same reference for panels and stations)
  function adopt(cur, obj) {
    const o = clone(obj);
    if (!cur || typeof cur !== 'object' || Array.isArray(cur) || !o || typeof o !== 'object' || Array.isArray(o)) return o;
    for (const k of Object.keys(cur)) delete cur[k];
    return Object.assign(cur, o);
  }
  const blockData = {
    get(x, y, z) { const c = cell(x, y, z); return c ? store.getData(c[0], c[1], c[2]) : undefined; },
    // store obj (again) for the cell; call it after changing an object you got from get() so the change is saved (and sent).
    // meta.remote: from another player, applied only if newer than the cell's data (or always with meta.force: the host's
    // word). meta.t: keep this time (remote, or a local rewrite that must not look like a new change, e.g. a cleanup).
    set(x, y, z, obj, meta) {
      const c = cell(x, y, z); if (!c) return false;
      if (obj === undefined || obj === null) return blockData.delete(x, y, z, meta);
      const remote = !!(meta && meta.remote), tOld = store.dataTime(c[0], c[1], c[2]);
      let t;
      if (remote) {
        t = tnum(meta.t);
        const cur = store.getData(c[0], c[1], c[2]); // equal times (old saves): a removal wins, else the bigger JSON
        if (!meta.force && !(t > tOld || (t === tOld && cur !== undefined && JSON.stringify(obj) > JSON.stringify(cur)))) return false;
        obj = adopt(store.getData(c[0], c[1], c[2]), obj);
      } else t = meta && Number.isFinite(meta.t) ? meta.t : stamp(tOld);
      store.setData(c[0], c[1], c[2], obj, t);
      if (!(meta && meta.quiet)) fireData(Math.floor(x), Math.floor(y), Math.floor(z), obj, { remote, t });
      return true;
    },
    delete(x, y, z, meta) {
      const c = cell(x, y, z); if (!c) return false;
      const remote = !!(meta && meta.remote), tOld = store.dataTime(c[0], c[1], c[2]);
      let t;
      if (remote) { t = tnum(meta.t); if (!meta.force && !(t > tOld || (t === tOld && store.getData(c[0], c[1], c[2]) !== undefined))) return false; }
      else t = meta && Number.isFinite(meta.t) ? meta.t : stamp(tOld);
      const had = store.deleteData(c[0], c[1], c[2], t, remote);
      if (!had && !remote) return false;
      if (!(meta && meta.quiet)) fireData(Math.floor(x), Math.floor(y), Math.floor(z), undefined, { remote, t });
      return remote || had;
    },
    // t of the cell's data (or of its removal); -1 = never had any
    time(x, y, z) { const c = cell(x, y, z); return c ? store.dataTime(c[0], c[1], c[2]) : -1; },
    // every cell with data: yields [x, y, z, obj]
    *all() { for (const [cx, cz, i, v] of store.allData()) yield [cx * CS + (i & 15), i >> 8, cz * CS + ((i >> 4) & 15), v]; },
  };

  // ---- streaming
  let lastPC = null, wanted = [], focus = null, updatedAt = 0, pumpTimer = null, lastUnloadScan = 0;
  const waiters = [];
  function viewR() { return Math.max(2, Math.min(12, setting('viewDistance', 5) | 0)); }
  function rescan(pcx, pcz) {
    const R = viewR(), G = R + 1.5;
    wanted = [];
    for (let dz = -Math.ceil(G); dz <= Math.ceil(G); dz++) for (let dx = -Math.ceil(G); dx <= Math.ceil(G); dx++) {
      const d2 = dx * dx + dz * dz; if (d2 > G * G) continue;
      wanted.push({ cx: pcx + dx, cz: pcz + dz, d2, mesh: d2 <= (R + 0.5) * (R + 0.5) });
    }
    wanted.sort((a, b) => a.d2 - b.d2);
    const U = (R + 2.5) * (R + 2.5);
    for (const c of [...chunks.values()]) {
      const dx = c.cx - pcx, dz = c.cz - pcz; if (dx * dx + dz * dz > U && !waiterNeeds(c)) { unload(c); continue; }
      for (const m of c.meshes) if (m.userData.kind === 'plants') m.visible = plantsVisible(c);
    }
    updateFog();
  }
  function waiterNeeds(c) { for (const w of waiters) if (Math.abs(c.cx - w.cx) <= w.r + 1 && Math.abs(c.cz - w.cz) <= w.r + 1) return true; return false; }
  function stream(head) {
    const pcx = Math.floor(head.x / CS), pcz = Math.floor(head.z / CS);
    if (!lastPC || lastPC[0] !== pcx || lastPC[1] !== pcz) { lastPC = [pcx, pcz]; rescan(pcx, pcz); }
    const t0 = now();
    // finished meshes: a few per frame (GPU uploads happen at render time)
    let applied = 0; while (results.length && applied < 3 && now() - t0 < 2.5) { const { c, r, ver } = results.shift(); applyMesh(c, r, ver); applied++; }
    // waiters' chunks first, then everything nearest first
    let free = pool.free();
    const jobs = (list) => {
      for (const wv of list) {
        if (free <= 0) return;
        let c = chunks.get(KEY(wv.cx, wv.cz));
        if (!c) c = newChunk(wv.cx, wv.cz);
        if (c.gen === 0) { requestGen(c); free--; continue; }
        if (wv.mesh && c.gen === 2 && c.ver > c.reqVer && !c.meshing && neighboursReady(c)) { requestMesh(c, false); free--; }
      }
    };
    for (const w of waiters) jobs(w.list);
    jobs(wanted);
    // chunks whose light changed because of a nearby edit
    const tn = now(); for (const c of dirtyLazy) if (tn >= c.lazyAt && !c.meshing && free-- > 0) { dirtyLazy.delete(c); if (chunks.get(c.k) === c && neighboursReady(c) && c.meshedOnce) requestMesh(c, false); }
    checkWaiters();
    stats.pending = pool.pending() + results.length;
  }
  function checkWaiters() {
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i]; let ok = true;
      for (const e of w.list) if (e.mesh) { const c = chunks.get(KEY(e.cx, e.cz)); if (!c || !c.meshedOnce) { ok = false; break; } }
      if (ok) { waiters.splice(i, 1); w.resolve(); }
    }
    if (!waiters.length && pumpTimer) { clearTimeout(pumpTimer); pumpTimer = null; }
  }
  function ready(x, z, radius = 2) {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS), r = Math.max(0, radius | 0), list = [];
    for (let dz = -r - 1; dz <= r + 1; dz++) for (let dx = -r - 1; dx <= r + 1; dx++) list.push({ cx: cx + dx, cz: cz + dz, d2: dx * dx + dz * dz, mesh: Math.abs(dx) <= r && Math.abs(dz) <= r });
    list.sort((a, b) => a.d2 - b.d2);
    if (disposed) return Promise.resolve();
    return new Promise((resolve) => {
      waiters.push({ cx, cz, r, list, resolve });
      if (!focus) focus = new V3(x + 0.5, 64, z + 0.5);
      checkWaiters(); if (waiters.length) startPump();
    });
  }
  function startPump() { // keeps chunks coming while main isn't calling update() yet (loading screen)
    if (pumpTimer) return;
    const tick = () => { pumpTimer = null; if (!waiters.length) return; if (now() - updatedAt > 100) stream(focus || new V3()); if (waiters.length) pumpTimer = setTimeout(tick, 8); };
    pumpTimer = setTimeout(tick, 0);
  }

  // ---- light, sky, fog, day cycle
  let timeOfDay = typeof store.meta.tod === 'number' ? store.meta.tod : 0.06, saveTodAt = 0, underwaterNow = false;
  const sunDir = new V3(1, 0, 0), tmp = new V3(), right = new V3(), upv = new V3(), YUP = new V3(0, 1, 0);
  const waterFog = new THREE.Color('#1c4d66');
  function updateFog() {
    const R = viewR(), far = Math.max(24, (R - 0.5) * CS - 2);
    if (underwaterNow) { fog.near = 0.5; fog.far = 20; } else { fog.near = far * 0.5; fog.far = far; }
  }
  function lighting(dt, head) {
    const st = sky.update(dt, head, timeOfDay);
    sunDir.copy(st.sunDir);
    const useMoon = st.moonI > st.sunI, dir = useMoon ? st.moonDir : st.sunDir;
    sun.intensity = useMoon ? st.moonI : st.sunI;
    if (useMoon) sun.color.setRGB(0.62, 0.7, 1.0); else sun.color.copy(st.sunCol);
    hemi.color.copy(st.hemiSky); hemi.groundColor.copy(st.hemiGround); hemi.intensity = st.hemiI;
    // shadow box centred on the head, snapped to whole shadow texels so edges don't crawl as you move
    const texel = SHADOW_BOX / sm.mapSize.x;
    right.crossVectors(YUP, dir); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize(); upv.crossVectors(dir, right).normalize();
    const a = Math.round(head.dot(right) / texel) * texel, b = Math.round(head.dot(upv) / texel) * texel, c = head.dot(dir);
    tmp.copy(right).multiplyScalar(a).addScaledVector(upv, b).addScaledVector(dir, c);
    sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(dir, 90); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    // fog = sky horizon; under water a short blue haze
    underwaterNow = underwater(head);
    if (underwaterNow) fog.color.copy(waterFog).multiplyScalar(0.35 + 0.65 * Math.max(0.15, Math.min(1, st.sunI / 2 + st.hemiI / 2)));
    else fog.color.copy(st.fog);
    if (scene && scene.background && scene.background.isColor) scene.background.copy(fog.color);
    updateFog();
    const wu = mats.water.uniforms;
    wu.uTime.value = time.value; wu.uSunDir.value.copy(dir); wu.uSunCol.value.copy(useMoon ? sun.color : st.sunCol).multiplyScalar(useMoon ? st.moonI : 1);
    wu.uZenith.value.copy(st.zenith); wu.uHorizon.value.copy(st.horizon); wu.uAmbient.value.copy(st.hemiSky).multiplyScalar(st.hemiI * 0.7);
  }
  // Under the DRAWN surface (water tops sit 2/16 below the block top), so a floating head with its eyes above it isn't tinted.
  function underwater(p) { const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z); if (LIQUID[getBlock(x, y, z)] !== 1) return false; return LIQUID[getBlock(x, y + 1, z)] === 1 || p.y < y + 1 - 0.125; }

  // ---- update
  function update(dt, headPos) {
    if (disposed) return;
    dt = Math.min(Math.max(dt || 0, 0), 0.25); updatedAt = now();
    const head = headPos || focus || new V3(); if (!focus) focus = new V3(); focus.copy(head);
    time.value += dt;
    timeOfDay = (timeOfDay + dt * (timeOfDay < 0.5 ? 0.5 / DAY_SECONDS : 0.5 / NIGHT_SECONDS)) % 1;
    if (time.value > saveTodAt) { saveTodAt = time.value + 20; store.setMeta('tod', timeOfDay); }
    stream(head);
    lighting(dt, head);
    tickCrops(dt);
  }

  // ---- block light (main thread: mobs, tests). Same flood as the mesher, run backwards from the cell.
  const LR = 14, LD = 2 * LR + 1, LVIS = new Int32Array(LD * LD * LD), LQ = new Int32Array(LD * LD * LD); let lgen = 0;
  function lightsNear(x, y, z) { // any light source within 13 steps (manhattan) of the cell?
    for (let cz = (z - 13) >> 4; cz <= (z + 13) >> 4; cz++) for (let cx = (x - 13) >> 4; cx <= (x + 13) >> 4; cx++) {
      const c = chunkAt(cx, cz); if (!c || !c.lights || !c.lights.size) continue;
      for (const i of c.lights) { const sx = cx * CS + (i & 15), sz = cz * CS + ((i >> 4) & 15), sy = i >> 8; if (Math.abs(sx - x) + Math.abs(sy - y) + Math.abs(sz - z) < GLOW[c.vox[i]]) return true; }
    }
    return false;
  }
  function blockLightAt(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 0 || y >= CH) return 0;
    const here = getBlock(x, y, z); if (here === UNLOADED) return 0;
    if (GLOW[here]) return GLOW[here];
    if (OPAQUE[here] || !lightsNear(x, y, z)) return 0;
    // breadth-first from the cell through non-opaque cells; a light source s steps away gives GLOW - s
    if (++lgen > 0x3fffffff) { lgen = 1; LVIS.fill(0); }
    const idx = (dx, dy, dz) => (dx + LR) + (dy + LR) * LD + (dz + LR) * LD * LD;
    let head = 0, tail = 0, best = 0; LQ[tail++] = idx(0, 0, 0); LVIS[idx(0, 0, 0)] = lgen;
    let ringEnd = tail, dist = 0;
    while (head < tail) {
      if (head === ringEnd) { dist++; ringEnd = tail; if (14 - dist <= best) break; }
      const q = LQ[head++], dx = (q % LD) - LR, dy = (((q / LD) | 0) % LD) - LR, dz = ((q / (LD * LD)) | 0) - LR;
      for (let k = 0; k < 6; k++) {
        const nx = dx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = dy + (k === 2 ? 1 : k === 3 ? -1 : 0), nz = dz + (k === 4 ? 1 : k === 5 ? -1 : 0);
        if (nx < -LR || nx > LR || ny < -LR || ny > LR || nz < -LR || nz > LR) continue;
        const j = idx(nx, ny, nz); if (LVIS[j] === lgen) continue; LVIS[j] = lgen;
        const wy = y + ny; if (wy < 0 || wy >= CH) continue;
        const id = getBlock(x + nx, wy, z + nz); if (id === UNLOADED) continue;
        if (GLOW[id]) { const l = GLOW[id] - (dist + 1); if (l > best) best = l; }
        if (!OPAQUE[id]) LQ[tail++] = j;
      }
    }
    return best;
  }

  // ---- crops: random ticks in loaded chunks (only with grow authority: offline, or the host of a code world)
  let growAuthority = true, cropClock = 0;
  const seesSky = (x, y, z) => { for (let yy = y + 1; yy < CH; yy++) { const id = getBlock(x, yy, z); if (OPAQUE[id] || id === UNLOADED) return false; } return true; };
  function cropLit(x, y, z) {
    if (seesSky(x, y, z) || seesSky(x + 1, y, z) || seesSky(x - 1, y, z) || seesSky(x, y, z + 1) || seesSky(x, y, z - 1)) return true;
    return blockLightAt(x, y, z) >= CROP_TUNE.light;
  }
  function tickCrops(dt) {
    if (!growAuthority || disposed) return 0;
    cropClock += Math.max(0, dt || 0); let grown = 0;
    const T = CROP_TUNE.tick, pWet = T / CROP_TUNE.wetSeconds, dryK = CROP_TUNE.wetSeconds / CROP_TUNE.drySeconds;
    while (cropClock >= T) {
      cropClock -= T;
      for (const c of chunks.values()) {
        if (!c.crops || !c.crops.size || !c.vox) continue;
        for (const i of [...c.crops]) {
          const id = c.vox[i], b = BLOCKS[id]; if (!b || !b.crop || b.crop.stage >= b.crop.last) continue;
          if (rand() >= pWet) continue;
          const x = c.cx * CS + (i & 15), z = c.cz * CS + ((i >> 4) & 15), y = i >> 8;
          if (!supportOK(id, getBlock(x, y - 1, z))) continue; // wild plants on grass don't grow
          if (!wetAt(getBlock, x, y - 1, z) && rand() >= dryK) continue;
          if (!cropLit(x, y, z)) continue;
          if (setBlock(x, y, z, id + 1)) grown++;
        }
      }
    }
    return grown;
  }

  // ---- queries
  function isLoaded(x, z) { const c = chunkAt(Math.floor(x) >> 4, Math.floor(z) >> 4); return !!(c && c.vox); }
  function surfaceY(x, z) { x = Math.floor(x); z = Math.floor(z); if (!isLoaded(x, z)) return -1; for (let y = CH - 1; y >= 0; y--) { const id = getBlock(x, y, z); if (SOLID[id] && id !== UNLOADED) return y; } return -1; }
  function raycast(origin, dir, maxDist = 8, { liquids = false } = {}) {
    let dx = dir.x, dy = dir.y, dz = dir.z; const len = Math.hypot(dx, dy, dz); if (!(len > 0)) return null; dx /= len; dy /= len; dz /= len;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sy = dy > 0 ? 1 : dy < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tdx = sx ? Math.abs(1 / dx) : Infinity, tdy = sy ? Math.abs(1 / dy) : Infinity, tdz = sz ? Math.abs(1 / dz) : Infinity;
    let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity, tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity, tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
    let t = 0, nx = 0, ny = 0, nz = 0;
    for (let steps = 0; steps < 1024; steps++) {
      const id = getBlock(x, y, z);
      if (id === UNLOADED) return null;
      if (id !== AIR && (PICK[id] || (liquids && LIQUID[id]))) return { x, y, z, id, nx, ny, nz, point: new V3(ox + dx * t, oy + dy * t, oz + dz * t), distance: t };
      if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
      if (t > maxDist) return null;
      if (y < -1 || y > CH + 1) return null;
    }
    return null;
  }
  function spawnPoint() { const [x, h, z] = gen.findSpawn(); return new V3(x + 0.5, h + 1 + 1.2, z + 0.5); }

  // ---- saving
  let saving = null;
  async function save() { store.setMeta('tod', timeOfDay); saving = store.flush(); try { await saving; } finally { saving = null; } }
  const autosave = setInterval(() => { if (store.dirty && !saving) save().catch(() => {}); }, 5000);
  if (autosave && autosave.unref) autosave.unref();

  let disposed = null;
  function dispose() {
    if (disposed) return disposed;
    clearInterval(autosave); if (pumpTimer) clearTimeout(pumpTimer); pumpTimer = null; pool.terminate();
    for (const u of unsub) { try { u && u(); } catch { /* gone */ } } unsub.length = 0;
    disposing = true; for (const c of [...chunks.values()]) unload(c); chunks.clear(); lastChunk = null; results.length = 0; dirtyNow.clear(); dirtyLazy.clear();
    for (const w of waiters.splice(0)) w.resolve(); // nobody waits on a world that is gone
    if (scene) { scene.remove(root, sun, sun.target, hemi, sky.dome, sky.clouds); if (scene.fog === fog) scene.fog = null; }
    for (const m of Object.values(mats)) m.dispose();
    cutDepth.dispose(); blockMaterial.dispose();
    tx.array.dispose(); tx.atlas.texture.dispose();
    sky.dome.geometry.dispose(); sky.dome.material.dispose(); sky.clouds.geometry.dispose(); sky.clouds.material.dispose();
    if (sun.dispose) sun.dispose(); else if (sun.shadow && sun.shadow.map) sun.shadow.map.dispose();
    if (hemi.dispose) hemi.dispose();
    onChange.clear(); onDataChange.clear();
    store.setMeta('tod', timeOfDay);
    disposed = (store.close ? store.close() : store.flush()).catch((e) => console.warn('BLOCKBOUND last save failed', e && e.message));
    return disposed;
  }

  lighting(0, new V3(0, 64, 0));
  prog(1);
  const world = {
    getBlock, setBlock, onChange, onDataChange, blockData, stamp, isLoaded, raycast, update, ready, spawnPoint, surfaceY,
    isWater: (x, y, z) => LIQUID[getBlock(x, y, z)] === 1,
    underwater, saveName, biomeAt: (x, z) => gen.biomeAt(x, z), save, stats, sunDir,
    atlas: tx.atlas, blockMaterial, terrainMaterials: mats, textures: tx, sun, hemi, sky, root, gen, store, seed, SEA, dispose,
    get timeOfDay() { return timeOfDay; }, set timeOfDay(v) { timeOfDay = ((Number(v) % 1) + 1) % 1; },
    get chunkCount() { return chunks.size; },
    blockLightAt, tickCrops, farmlandWet: (x, y, z) => wetAt(getBlock, Math.floor(x), Math.floor(y), Math.floor(z)),
    setGrowAuthority(v) { growAuthority = !!v; }, get growAuthority() { return growAuthority; },
    get disposed() { return !!disposed; },
    setEditor(id) { editorFrac = editorFraction(id); }, get editorFraction() { return editorFrac; },
    pool: { get workers() { return pool.workers; }, get alive() { return pool.alive; }, pending: () => pool.pending() },
    _chunks: chunks,
  };
  return world;
}
