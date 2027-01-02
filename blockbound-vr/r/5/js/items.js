// BLOCKBOUND items: what every id in an inventory is, how big its stack gets, how tools change digging, and how each item
// looks in the hand, on the ground and on the HUD. Block items share their block id (1..254); other items start at 256.
// Tools (256..271) are made by crafting (recipes.js); materials (272..277) come from ores, furnaces and the bench;
// 278..280 (Bone, Arrow, Rotten Scrap) are what night monsters leave behind (update 5).
import * as THREE from 'three';
import { BLOCKS, CROSS, LIQUID } from './blocks.js';

export const FIRST_ITEM = 256;

// Tool tiers: tier is compared with a block's `needs`, speed multiplies a swing on blocks of the tool's kind.
export const TIERS = [
  { key: 'wood', name: 'Wood', tier: 1, speed: 2, uses: 60, m: '#b98a52', d: '#7a522d', l: '#dcb277' },
  { key: 'stone', name: 'Stone', tier: 2, speed: 3, uses: 130, m: '#8e8b84', d: '#5a5853', l: '#b8b3aa' },
  { key: 'iron', name: 'Iron', tier: 3, speed: 4.5, uses: 250, m: '#d5d2ca', d: '#8f8b82', l: '#f6f3ec' },
  { key: 'glint', name: 'Glint', tier: 4, speed: 6.5, uses: 1500, m: '#3fc7c0', d: '#1d7a82', l: '#aef5e8' },
];
export const TOOL_KINDS = ['pick', 'axe', 'shovel', 'blade'];
const KIND_NAME = { pick: 'Pick', axe: 'Axe', shovel: 'Shovel', blade: 'Blade' };

// Pixel art for tools, drawn with the handle in column 5 going down. h handle, k handle end, b twine binding,
// m tier colour, d tier shade, l tier shine. The grip row is where the fist closes; head is the striking point.
export const TOOL_ART = {
  pick: { grip: 11, head: [2, 0], rows: [
    '...mmmmm...',
    '.lmmmbmmmd.',
    'mm...h...dd',
    'm....h....d',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....k.....'] },
  axe: { grip: 11, head: [2, 0], rows: [
    '.lmmmb.....',
    'mmmmmhm....',
    'mmmmmh.....',
    'dmmmmh.....',
    '..ddmh.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....k.....'] },
  shovel: { grip: 11, head: [0, 5], rows: [
    '....lmm....',
    '...lmmmd...',
    '...mmmmd...',
    '...mmmmd...',
    '....mmd....',
    '.....b.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '....kkk....'] },
  blade: { grip: 11, head: [0, 5], rows: [
    '.....l.....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '....lmd....',
    '..bbbbbbb..',
    '.....h.....',
    '.....h.....',
    '.....h.....',
    '.....k.....'] },
};
const ART_COLOURS = { h: '#8a5a32', k: '#553620', b: '#e2cf9c' };
export const VOXEL = 0.026; // metres per art pixel in the hand

export const ITEMS = [];
export const I = {};
{
  let id = FIRST_ITEM;
  for (const kind of TOOL_KINDS) for (const t of TIERS) {
    const key = (t.key + '_' + kind).toUpperCase();
    I[key] = id;
    ITEMS[id] = { id, key, name: t.name + ' ' + KIND_NAME[kind], kind: 'tool', tool: kind, tier: t.tier, speed: t.speed, uses: t.uses, max: 1, colours: t };
    id++;
  }
}

// Materials (update 2): crafting parts and what ores and furnaces give. Pixel art is our own, 12 x 12, drawn as icons
// and extruded one voxel thick for the hand and the ground. Letters map to each material's own colours.
export const MATERIAL_ART = {
  stick: { rows: [
    '..........kk',
    '.........khk',
    '........hhk.',
    '.......hhd..',
    '......hhd...',
    '.....hhd.n..',
    '....hhd.nn..',
    '...hhd......',
    '..hhd.......',
    '.hhd........',
    'khd.........',
    'kk..........'], colours: { h: '#a8743f', d: '#6e4725', k: '#553620', n: '#6f9a3e' } },
  coal: { rows: [
    '............',
    '....aaab....',
    '..aaabbbb...',
    '.aabbsbbbb..',
    '.abbbbbbbcb.',
    'abbsbbbbbcc.',
    'abbbbbcbbbc.',
    '.bbbbbbbbcc.',
    '.bcbbbsbbc..',
    '..ccbbbbcc..',
    '...cccccc...',
    '............'], colours: { a: '#55514a', b: '#2d2b27', c: '#171512', s: '#9a948a' } },
  charcoal: { rows: [
    '............',
    '...aaaaaa...',
    '..abbbbbba..',
    '.abgbbbgbbc.',
    '.abgbbbgbbc.',
    '.abbgbbbgbc.',
    '.abbgbbbgbc.',
    '.abgbbbgbbc.',
    '.abgbbbbgbc.',
    '..cbbbbbbc..',
    '...cccccc...',
    '............'], colours: { a: '#6b5442', b: '#3e2f24', g: '#241a13', c: '#1a130e' } },
  bar: { rows: [
    '............',
    '............',
    '............',
    '...aaaaaaa..',
    '..abbbbbbbb.',
    '.abbbnbbbbbc',
    '.abbbbbnbbbc',
    'abbbbbbbbbbc',
    'abbbbbbbbbc.',
    '.cccccccccc.',
    '............',
    '............'] },
  gem: { rows: [
    '....aaaa....',
    '...abbbbl...',
    '..abbllbbl..',
    '.abbblbbbbd.',
    'abbbbbbbbbdd',
    'abbbbbbbbddd',
    '.mbbbbbbddd.',
    '..mbbbbddd..',
    '...mbbddd...',
    '....mddd....',
    '.....dd.....',
    '............'], colours: { a: '#dffcf5', l: '#aef5e8', b: '#3fc7c0', m: '#2aa39c', d: '#1d7a82' } },
  // update 5: what night monsters leave behind (our own art)
  bone: { rows: [
    '............',
    '............',
    '.kk......kk.',
    'kabk....kabk',
    'kabbkkkkkbbk',
    '.kaaaaaaabk.',
    '.kbbbbbbbck.',
    'kbbckkkkkcck',
    'kbck....kcck',
    '.kk......kk.',
    '............',
    '............'], colours: { a: '#fffaf0', b: '#e6dbbd', c: '#b3a27a', k: '#5e5038' } },
  arrow: { rows: [
    '........llhm',
    '.........hhm',
    '.........shm',
    '........sd.m',
    '.......sd...',
    '......sd....',
    '.....sd.....',
    '.ff.sd......',
    'ff.sd.......',
    'f.sdgg......',
    '.kdgg.......',
    'k.g.........'], colours: { l: '#c9d3dc', h: '#6f7f8e', m: '#3e4a57', s: '#c79a5e', d: '#8a5f32', f: '#d2572b', g: '#9c3a1c', k: '#553620' } },
  scrap: { rows: [
    '............',
    '....kkk.....',
    '..kkpbbkkk..',
    '.kpppbgbbbk.',
    '.kpbbggbsbbk',
    'kpbbsbbbbgbk',
    'kbbgbbpbbbck',
    '.kbbbbbsbcck',
    '.kcbgbbbcck.',
    '..kccbcckk..',
    '...kk.kk....',
    '............'], colours: { p: '#c0928a', b: '#93705f', g: '#7f8f47', s: '#4a3428', c: '#64493a', k: '#3a2a20' } },
};
export const MATERIALS = [
  { id: 272, key: 'STICK', name: 'Stick', art: 'stick' },
  { id: 273, key: 'COAL', name: 'Coal', art: 'coal' },
  { id: 274, key: 'CHARCOAL', name: 'Charcoal', art: 'charcoal' },
  { id: 275, key: 'IRON_INGOT', name: 'Iron Bar', art: 'bar', colours: { a: '#f6f3ec', b: '#cfcbc2', c: '#86827a', n: '#a7a39a' } },
  { id: 276, key: 'GOLD_INGOT', name: 'Gold Bar', art: 'bar', colours: { a: '#fff0a8', b: '#e7b43c', c: '#a0701b', n: '#c99528' } },
  { id: 277, key: 'GLINT_GEM', name: 'Glint Gem', art: 'gem' },
  { id: 278, key: 'BONE', name: 'Bone', art: 'bone' },
  { id: 279, key: 'ARROW', name: 'Arrow', art: 'arrow' },
  { id: 280, key: 'ROT_SCRAP', name: 'Rotten Scrap', art: 'scrap', food: true }, // eaten in a later update
];
for (const m of MATERIALS) {
  const art = MATERIAL_ART[m.art];
  I[m.key] = m.id;
  ITEMS[m.id] = { id: m.id, key: m.key, name: m.name, kind: 'material', max: 64, tool: null, tier: 0, speed: 1, rows: art.rows, colours: m.colours || art.colours, food: !!m.food };
}
export const MAT_VOXEL = 0.0125; // metres per art pixel for a material in the hand or on the ground

const blockInfo = [];
for (const b of BLOCKS) if (b) blockInfo[b.id] = { id: b.id, name: b.name, kind: 'block', block: b, max: 64, tool: null, tier: 0, speed: 1, cross: !!b.cross };

// The id an item is kept as: blocks with facings (chest, furnace, lit furnace) all count as their base block.
export function itemBase(id) { if (id > 0 && id < FIRST_ITEM) { const b = BLOCKS[id]; if (b && b.base !== undefined && b.base !== id) return b.base; } return id; }

// Everything the game needs to know about an id, or null for an id that isn't an item (air, water, unknown).
// A facing variant (Chest facing east) answers with its base block's info.
export function itemInfo(id) {
  if (id >= FIRST_ITEM) return ITEMS[id] || null;
  const b = blockInfo[itemBase(id)];
  if (!b || id === 0 || LIQUID[id] || !b.block.tiles) return null;
  return b;
}
export const isMaterial = (id) => !!(ITEMS[id] && ITEMS[id].kind === 'material');
export const maxStack = (id) => { const i = itemInfo(id); return i ? i.max : 64; };
export const isBlockItem = (id) => id > 0 && id < FIRST_ITEM && !!itemInfo(id);
export const isTool = (id) => !!(ITEMS[id] && ITEMS[id].kind === 'tool');

// How a held item digs a block: mult multiplies the swing, tier decides whether the block drops (vs blocks.needs).
const NO_TOOL = { mult: 1, tier: 0 }, _power = { mult: 1, tier: 0 };
export function toolPower(itemId, blockId) {
  const t = ITEMS[itemId], b = BLOCKS[blockId];
  if (!t || t.kind !== 'tool' || !b) return NO_TOOL;
  if (b.tool && b.tool === t.tool) { _power.mult = t.speed; _power.tier = t.tier; return _power; }
  if (t.tool === 'blade' && (b.sound === 'leaves')) { _power.mult = 1.5; _power.tier = 0; return _power; }
  return NO_TOOL;
}

// ------------------------------------------------------------------ meshes
const _cache = new Map();
let _blockMat = null, _crossMat = null, _toolMat = null, _matTex = null;
function mats(atlas) {
  const tex = atlas && atlas.texture || null;
  if (_matTex !== tex || !_blockMat) {
    _matTex = tex;
    _blockMat = new THREE.MeshLambertMaterial({ map: tex, color: tex ? 0xffffff : 0xb08a5a });
    _crossMat = new THREE.MeshLambertMaterial({ map: tex, color: tex ? 0xffffff : 0x5f8f3a, side: THREE.DoubleSide, alphaTest: 0.5, transparent: false });
    _cache.clear();
  }
  if (!_toolMat) _toolMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return { block: _blockMat, cross: _crossMat, tool: _toolMat };
}
const tileUV = (atlas, name) => { try { return atlas && atlas.uv && atlas.uv(name); } catch { return null; } };

// A cube whose faces use the block's atlas tiles (BoxGeometry face order: +x -x +y -y +z -z).
export function blockGeometry(id, atlas, size = 1) {
  const g = new THREE.BoxGeometry(size, size, size), b = BLOCKS[id], uv = g.attributes.uv;
  if (!b || !b.tiles) return g;
  for (let f = 0; f < 6; f++) {
    const r = tileUV(atlas, f === 2 ? b.tiles.top : f === 3 ? b.tiles.bottom : f === 4 && b.tiles.front ? b.tiles.front : b.tiles.side); if (!r) continue;
    for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1]));
  }
  uv.needsUpdate = true; return g;
}
export function crossGeometry(id, atlas, size = 1) {
  const g = new THREE.PlaneGeometry(size, size), b = BLOCKS[id], uv = g.attributes.uv, r = b && b.tiles && tileUV(atlas, b.tiles.side);
  if (r) { for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1])); uv.needsUpdate = true; }
  return g;
}

// Tool art extruded into chunky voxels: x is the thickness, y runs up the handle, z points where the head strikes.
function voxelBuilder() {
  const pos = [], nor = [], col = [], idx = [], c = new THREE.Color();
  const box = (x0, y0, z0, x1, y1, z1, hex) => {
    c.set(hex); c.convertSRGBToLinear();
    const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let f = 0; f < 6; f++) {
      const n = F[f], base = pos.length / 3, shade = f === 2 ? 1 : f === 3 ? 0.62 : f < 2 ? 0.86 : 0.78;
      const corners = [];
      for (let k = 0; k < 4; k++) {
        const a = k & 1, bq = k >> 1; let x, y, z;
        if (n[0]) { x = n[0] > 0 ? x1 : x0; y = a ? y1 : y0; z = bq ? z1 : z0; }
        else if (n[1]) { y = n[1] > 0 ? y1 : y0; x = a ? x1 : x0; z = bq ? z1 : z0; }
        else { z = n[2] > 0 ? z1 : z0; x = a ? x1 : x0; y = bq ? y1 : y0; }
        corners.push(x, y, z);
      }
      pos.push(...corners); for (let k = 0; k < 4; k++) { nor.push(n[0], n[1], n[2]); col.push(c.r * shade, c.g * shade, c.b * shade); }
      // pick the winding that faces outwards
      const ax = corners[3] - corners[0], ay = corners[4] - corners[1], az = corners[5] - corners[2], bx = corners[6] - corners[0], by = corners[7] - corners[1], bz = corners[8] - corners[2];
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
      if (cx * n[0] + cy * n[1] + cz * n[2] > 0) idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      else idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };
  const done = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere();
    return g;
  };
  return { box, done };
}
export function toolGeometry(id) {
  const t = ITEMS[id]; if (!t || t.kind !== 'tool') return new THREE.BoxGeometry(0.05, 0.3, 0.05);
  const art = TOOL_ART[t.tool], { box, done } = voxelBuilder();
  const V = VOXEL, colours = t.colours;
  art.rows.forEach((row, r) => {
    // merge runs of the same colour along the row into one box
    let s = 0;
    while (s < row.length) {
      const ch = row[s]; if (ch === '.') { s++; continue; }
      let e = s; while (e + 1 < row.length && row[e + 1] === ch) e++;
      const hex = ART_COLOURS[ch] || colours[ch] || colours.m, thick = ch === 'h' || ch === 'k' ? 0.8 : ch === 'b' ? 1.25 : 1;
      const y0 = (art.grip - r - 0.5) * V, zA = (5 - s + 0.5) * V, zB = (5 - e - 0.5) * V;
      box(-V * thick / 2, y0, zB, V * thick / 2, y0 + V, zA, hex);
      s = e + 1;
    }
  });
  return done();
}
// A material's art as a one-voxel-thick sprite centred on its origin: x is the thickness, y up, z across.
export function materialGeometry(id) {
  const t = ITEMS[id]; if (!t || t.kind !== 'material') return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const { box, done } = voxelBuilder(), V = MAT_VOXEL, n = t.rows.length, w = t.rows[0].length;
  t.rows.forEach((row, r) => {
    let s = 0;
    while (s < row.length) {
      const ch = row[s]; if (ch === '.') { s++; continue; }
      let e = s; while (e + 1 < row.length && row[e + 1] === ch) e++;
      const y0 = (n / 2 - r - 1) * V, z0 = (s - w / 2) * V, z1 = (e + 1 - w / 2) * V;
      box(-V / 2, y0, z0, V / 2, y0 + V, z1, t.colours[ch] || '#808080');
      s = e + 1;
    }
  });
  return done();
}
// Where the tool's striking point is, in the hand anchor's space (for the swing sweep).
export function toolHeadOffset(id, out = new THREE.Vector3()) {
  const t = ITEMS[id]; if (!t) return out.set(0, 0.3, 0);
  const a = TOOL_ART[t.tool]; return out.set(0, (a.grip - a.head[0]) * VOXEL, (5 - a.head[1]) * VOXEL);
}

// A new mesh for an item (geometry and material are shared and cached; don't dispose them).
// Block cubes are 1 unit: scale them where they are used. Tools are at hand size.
export function makeItemMesh(id, atlas) {
  const m = mats(atlas);
  let g = _cache.get(id);
  if (!g) {
    if (ITEMS[id]) g = ITEMS[id].kind === 'material' ? materialGeometry(id) : toolGeometry(id);
    else if (CROSS[id]) g = crossGeometry(id, atlas, 1);
    else g = blockGeometry(id, atlas, 1);
    _cache.set(id, g);
  }
  const mesh = new THREE.Mesh(g, ITEMS[id] ? m.tool : CROSS[id] ? m.cross : m.block);
  mesh.userData.itemId = id; mesh.castShadow = false; mesh.receiveShadow = false;
  return mesh;
}

// ------------------------------------------------------------------ HUD icons (canvas 2D)
// Something canvas drawImage() accepts for the atlas. world.atlas.texture may be a DataTexture (raw RGBA rows, bottom row
// first): that is copied once into a canvas, top row first, so both kinds read the same way (flip = true).
const _drawable = new WeakMap();
function atlasSource(tex) {
  const img = tex && tex.image; if (!img || !img.width || !img.height) return null;
  let s = _drawable.get(tex); if (s !== undefined) return s;
  s = null;
  try {
    if (typeof img.getContext === 'function' || 'naturalWidth' in img || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap)) s = { src: img, flip: tex.flipY !== false };
    else if (img.data && typeof document !== 'undefined') {
      const W = img.width, H = img.height, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), id = g.createImageData(W, H), row = W * 4;
      for (let y = 0; y < H; y++) { const from = (tex.flipY ? y : H - 1 - y) * row; id.data.set(img.data.subarray(from, from + row), y * row); }
      g.putImageData(id, 0, 0); s = { src: c, flip: true };
    }
  } catch { s = null; }
  _drawable.set(tex, s); return s;
}
function tileRect(atlas, name) {
  const a = atlas && atlas.texture && atlasSource(atlas.texture), r = tileUV(atlas, name);
  if (!a || !r) return null;
  const img = a.src, W = atlas.texture.image.width, H = atlas.texture.image.height, flip = a.flip;
  const sx = r[0] * W, sw = (r[2] - r[0]) * W, sh = Math.abs(r[3] - r[1]) * H, sy = flip ? (1 - Math.max(r[1], r[3])) * H : Math.min(r[1], r[3]) * H;
  return { img, sx, sy, sw, sh };
}
const FAMILY_COLOUR = { stone: '#8d8a84', dirt: '#7a5536', grass: '#5f8f3a', sand: '#dcc98f', gravel: '#8a847c', wood: '#9c7244', leaves: '#4f7d33', snow: '#eef3f5', glass: '#bfe3ee', water: '#3f7fc0' };
export function fallbackColour(id) { const b = BLOCKS[id]; return (b && FAMILY_COLOUR[b.sound]) || '#a08060'; }

// Draws an item into a square (x, y, size) of a 2D canvas context: isometric cube for blocks, flat for plants, art for tools.
export function drawItemIcon(g, id, x, y, size, atlas) {
  const info = itemInfo(id); if (!info) return;
  g.save();
  g.imageSmoothingEnabled = false;
  if (info.kind === 'material') {
    const n = info.rows.length, px = size * 0.9 / n, ox = x + (size - px * n) / 2, oy = y + (size - px * n) / 2;
    info.rows.forEach((row, r) => { for (let i = 0; i < row.length; i++) { const ch = row[i]; if (ch === '.') continue; g.fillStyle = info.colours[ch] || '#808080'; g.fillRect(ox + i * px, oy + r * px, px + 0.5, px + 0.5); } });
  } else if (info.kind === 'tool') {
    const art = TOOL_ART[info.tool], px = size / 15, c = info.colours;
    g.translate(x + size / 2, y + size / 2); g.rotate(Math.PI / 4);
    art.rows.forEach((row, r) => { for (let i = 0; i < row.length; i++) { const ch = row[i]; if (ch === '.') continue; g.fillStyle = ART_COLOURS[ch] || c[ch] || c.m; g.fillRect((i - 5.5) * px, (r - 7) * px, px + 0.5, px + 0.5); } });
  } else if (info.cross) {
    const t = tileRect(atlas, info.block.tiles.side);
    if (t) g.drawImage(t.img, t.sx, t.sy, t.sw, t.sh, x + size * 0.1, y + size * 0.1, size * 0.8, size * 0.8);
    else { g.fillStyle = fallbackColour(id); g.fillRect(x + size * 0.4, y + size * 0.25, size * 0.2, size * 0.6); }
  } else {
    const b = info.block, s = size * 0.86, cx = x + size / 2, cy = y + size / 2 + s * 0.04, k = 0.433 * s;
    const face = (name, ox, oy, ux, uy, vx, vy, dark) => {
      const t = tileRect(atlas, name);
      const path = () => { g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + ux, oy + uy); g.lineTo(ox + ux + vx, oy + uy + vy); g.lineTo(ox + vx, oy + vy); g.closePath(); };
      g.save(); path();
      if (t) { g.clip(); g.transform(ux / t.sw, uy / t.sw, vx / t.sh, vy / t.sh, ox, oy); g.drawImage(t.img, t.sx, t.sy, t.sw, t.sh, 0, 0, t.sw, t.sh); }
      else { g.fillStyle = fallbackColour(id); g.fill(); }
      g.restore();
      if (dark) { g.save(); path(); g.fillStyle = 'rgba(29,26,22,' + dark + ')'; g.fill(); g.restore(); }
    };
    face(b.tiles.top, cx, cy - s / 2, k, s / 4, -k, s / 4, 0);
    face(b.tiles.front || b.tiles.side, cx - k, cy - s / 4, k, s / 4, 0, s / 2, 0.22);
    face(b.tiles.side, cx, cy, k, -s / 4, 0, s / 2, 0.4);
    g.strokeStyle = 'rgba(29,26,22,.55)'; g.lineWidth = Math.max(1, size / 40); g.beginPath();
    g.moveTo(cx, cy - s / 2); g.lineTo(cx + k, cy - s / 4); g.lineTo(cx + k, cy + s / 4); g.lineTo(cx, cy + s / 2); g.lineTo(cx - k, cy + s / 4); g.lineTo(cx - k, cy - s / 4); g.closePath(); g.stroke();
  }
  g.restore();
}
// The average colour of a block's side tile (for dig particles), cached. Falls back to a colour per sound family.
const _avg = new Map();
export function blockColour(id, atlas, out = new THREE.Color()) {
  let hex = _avg.get(id);
  if (hex === undefined) {
    hex = fallbackColour(id);
    try {
      const b = BLOCKS[id], t = b && b.tiles && tileRect(atlas, b.tiles.side);
      if (t && typeof document !== 'undefined') {
        const c = document.createElement('canvas'); c.width = c.height = 4; const g = c.getContext('2d');
        g.drawImage(t.img, t.sx, t.sy, t.sw, t.sh, 0, 0, 4, 4); const d = g.getImageData(0, 0, 4, 4).data; let r = 0, gg = 0, bb = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
        if (n) hex = '#' + [r, gg, bb].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('');
      }
    } catch { /* keep the family colour */ }
    _avg.set(id, hex);
  }
  return out.set(hex);
}
