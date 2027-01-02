// BLOCKBOUND block table. The one list every part of the game reads: world generation, meshing, collision, breaking,
// drops, sounds and saving. Ids are saved in world files, so never renumber: only add new ids at the end.
//
// Fields
//   name      shown on the hotbar
//   solid     hands, head and body collide with it
//   opaque    hides the faces of blocks next to it, blocks sky light
//   liquid    water: not solid, swimmable, drawn by the water mesh
//   cross     drawn as two crossed quads (plants), not solid, broken in one hit
//   alpha     drawn with cut-out transparency (leaves, glass); still a full cube
//   hardness  hits with a bare hand at full swing speed (0 = never breaks)
//   tool      'pick' | 'axe' | 'shovel' | null: the tool that speeds it up
//   needs     minimum tool tier to get a drop (0 hand, 1 wood, 2 stone, 3 iron). Below it the block breaks with no drop.
//   drop      block/item id it drops (default: itself); null for nothing
//   tiles     tile names for { top, side, bottom } (textures.js paints one 16x16 tile per name)
//   sound     dig/step sound family
//   slip      hand slip on the surface (locomotion surfaceOf().slip); undefined = normal grip
//   tint      optional biome-tinted top (grass, leaves)
//   glow      block light it gives off (0..15): torch 14, lit furnace 13 (mesher + world.blockLightAt, update 6)
//   station   'bench' | 'chest' | 'furnace': opened with the inventory button when a hand is on it or you look at it
//   facing    0..3 for blocks with a front (FACING): the `front` tile goes on that side, `side` on the other three
//   base      the id all facings of a block count as (drops, inventory, recipes)
//   drops     optional (rand) -> [{ id, count }]: a random drop (gravel -> flint, grass -> seeds, crops by stage);
//             when set it wins over `drop`, which stays the plain "usual" drop for old callers. Use blockDrops().
//   ground    needs a block under it (plants, crops, torches); `soil` = the only block it may stand on (crops: farmland)
//   crop      { kind: 'wheat' | 'carrots', stage, last }: grows into id + 1 on random ticks until stage === last
//   card      drawn as a flat card when held or dropped (torch), like a cross plant
//   torch     drawn by the mesher as a thin post with a flame (not a cube); glow = its block light

export const AIR = 0, UNLOADED = 255;

export const B = {
  AIR: 0, STONE: 1, DIRT: 2, GRASS: 3, SAND: 4, GRAVEL: 5, SNOW_GRASS: 6, ICE: 7, WATER: 8,
  OAK_LOG: 9, OAK_LEAVES: 10, PLANKS: 11, COBBLE: 12, CORE: 13, COAL_ORE: 14, IRON_ORE: 15, GOLD_ORE: 16,
  GLINT_ORE: 17, CLAY: 18, CACTUS: 19, SANDSTONE: 20, GLASS: 21, PINE_LOG: 22, PINE_LEAVES: 23,
  TALL_GRASS: 24, BLOOM_RED: 25, BLOOM_GOLD: 26, SNOW: 27, MOSSY_COBBLE: 28, DEAD_BUSH: 29, BASALT: 30,
  // update 2: stations. Chests and furnaces have a front; one id per facing (f 0..3, see FACING below).
  BENCH: 31, CHEST: 32, CHEST_E: 33, CHEST_S: 34, CHEST_W: 35,
  FURNACE: 36, FURNACE_E: 37, FURNACE_S: 38, FURNACE_W: 39, FURNACE_LIT: 40, FURNACE_LIT_E: 41, FURNACE_LIT_S: 42, FURNACE_LIT_W: 43,
  BED: 44, // update 5: tap it with the index trigger to make it your spawn point
  // update 6: wool, farming, torches (the lead reserved the ids; A fills in their looks and behaviour)
  WOOL: 45, FARMLAND: 46,
  WHEAT_0: 47, WHEAT_1: 48, WHEAT_2: 49, WHEAT_3: 50, WHEAT_4: 51, WHEAT_5: 52, WHEAT_6: 53, WHEAT_7: 54,
  CARROTS_0: 55, CARROTS_1: 56, CARROTS_2: 57, CARROTS_3: 58,
  TORCH: 59,
};
// The way a block's front faces, by `facing`: 0 = -Z (north), 1 = +X (east), 2 = +Z (south), 3 = -X (west).
export const FACING = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];

const d = (o) => Object.assign({ solid: true, opaque: true, liquid: false, cross: false, alpha: false, hardness: 2, tool: null, needs: 0, sound: 'stone' }, o);
const all = (t) => ({ top: t, side: t, bottom: t });

export const BLOCKS = [];
BLOCKS[B.AIR] = d({ name: 'Air', solid: false, opaque: false, hardness: 0, drop: null, tiles: null, sound: null });
BLOCKS[B.STONE] = d({ name: 'Stone', hardness: 7, tool: 'pick', needs: 1, drop: B.COBBLE, tiles: all('stone') });
BLOCKS[B.DIRT] = d({ name: 'Dirt', hardness: 2, tool: 'shovel', tiles: all('dirt'), sound: 'dirt' });
BLOCKS[B.GRASS] = d({ name: 'Grass', hardness: 2.4, tool: 'shovel', drop: B.DIRT, tiles: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, sound: 'grass', tint: 'grass' });
BLOCKS[B.SAND] = d({ name: 'Sand', hardness: 2, tool: 'shovel', tiles: all('sand'), sound: 'sand' });
BLOCKS[B.GRAVEL] = d({ name: 'Gravel', hardness: 2.4, tool: 'shovel', tiles: all('gravel'), sound: 'gravel' });
BLOCKS[B.SNOW_GRASS] = d({ name: 'Snowy Grass', hardness: 2.4, tool: 'shovel', drop: B.DIRT, tiles: { top: 'snow', side: 'snow_side', bottom: 'dirt' }, sound: 'snow' });
BLOCKS[B.ICE] = d({ name: 'Ice', hardness: 2.5, tool: 'pick', tiles: all('ice'), sound: 'glass', slip: 0.2, alpha: true, opaque: false });
BLOCKS[B.WATER] = d({ name: 'Water', solid: false, opaque: false, liquid: true, hardness: 0, drop: null, tiles: all('water'), sound: 'water' });
BLOCKS[B.OAK_LOG] = d({ name: 'Oak Log', hardness: 5, tool: 'axe', tiles: { top: 'oak_log_top', side: 'oak_log', bottom: 'oak_log_top' }, sound: 'wood' });
BLOCKS[B.OAK_LEAVES] = d({ name: 'Oak Leaves', hardness: 1, opaque: false, alpha: true, drop: null, tiles: all('oak_leaves'), sound: 'leaves', tint: 'leaves' });
BLOCKS[B.PLANKS] = d({ name: 'Planks', hardness: 4, tool: 'axe', tiles: all('planks'), sound: 'wood' });
BLOCKS[B.COBBLE] = d({ name: 'Cobblestone', hardness: 8, tool: 'pick', needs: 1, tiles: all('cobble') });
BLOCKS[B.CORE] = d({ name: 'Corerock', hardness: 0, drop: null, tiles: all('core') });
BLOCKS[B.COAL_ORE] = d({ name: 'Coal Ore', hardness: 9, tool: 'pick', needs: 1, drop: 273, tiles: all('coal_ore') }); // drops Coal (items.js I.COAL)
BLOCKS[B.IRON_ORE] = d({ name: 'Iron Ore', hardness: 11, tool: 'pick', needs: 2, tiles: all('iron_ore') });
BLOCKS[B.GOLD_ORE] = d({ name: 'Gold Ore', hardness: 11, tool: 'pick', needs: 3, tiles: all('gold_ore') });
BLOCKS[B.GLINT_ORE] = d({ name: 'Glint Ore', hardness: 13, tool: 'pick', needs: 3, drop: 277, tiles: all('glint_ore') }); // the rare deep ore, drops a Glint Gem
BLOCKS[B.CLAY] = d({ name: 'Clay', hardness: 2.2, tool: 'shovel', tiles: all('clay'), sound: 'dirt' });
BLOCKS[B.CACTUS] = d({ name: 'Cactus', hardness: 1.5, tiles: { top: 'cactus_top', side: 'cactus_side', bottom: 'cactus_top' }, sound: 'leaves' });
BLOCKS[B.SANDSTONE] = d({ name: 'Sandstone', hardness: 6, tool: 'pick', needs: 1, tiles: { top: 'sandstone_top', side: 'sandstone', bottom: 'sandstone_top' } });
BLOCKS[B.GLASS] = d({ name: 'Glass', hardness: 1.2, opaque: false, alpha: true, drop: null, tiles: all('glass'), sound: 'glass' });
BLOCKS[B.PINE_LOG] = d({ name: 'Pine Log', hardness: 5, tool: 'axe', tiles: { top: 'pine_log_top', side: 'pine_log', bottom: 'pine_log_top' }, sound: 'wood' });
BLOCKS[B.PINE_LEAVES] = d({ name: 'Pine Needles', hardness: 1, opaque: false, alpha: true, drop: null, tiles: all('pine_leaves'), sound: 'leaves' });
BLOCKS[B.TALL_GRASS] = d({ name: 'Tall Grass', solid: false, opaque: false, cross: true, hardness: 0.3, drop: null, tiles: all('tall_grass'), sound: 'grass', tint: 'grass' });
BLOCKS[B.BLOOM_RED] = d({ name: 'Ember Bloom', solid: false, opaque: false, cross: true, hardness: 0.3, tiles: all('bloom_red'), sound: 'grass' });
BLOCKS[B.BLOOM_GOLD] = d({ name: 'Sun Bloom', solid: false, opaque: false, cross: true, hardness: 0.3, tiles: all('bloom_gold'), sound: 'grass' });
BLOCKS[B.SNOW] = d({ name: 'Snow', hardness: 1.5, tool: 'shovel', tiles: all('snow'), sound: 'snow' });
BLOCKS[B.MOSSY_COBBLE] = d({ name: 'Mossy Cobblestone', hardness: 8, tool: 'pick', needs: 1, tiles: all('mossy_cobble') });
BLOCKS[B.DEAD_BUSH] = d({ name: 'Dry Bush', solid: false, opaque: false, cross: true, hardness: 0.3, drop: null, tiles: all('dead_bush'), sound: 'grass' });
BLOCKS[B.BASALT] = d({ name: 'Basalt', hardness: 9, tool: 'pick', needs: 1, tiles: { top: 'basalt_top', side: 'basalt', bottom: 'basalt_top' } });

// ---- update 6: wool, farming, torches
// item ids these blocks drop (items.js owns their looks; numbers mirrored here so this file stays free of three)
export const DROP_ITEM = { FLINT: 284, SEEDS: 286, WHEAT: 287, CARROT: 288 };
// binomial(n, p) count with the given random source
const binom = (rand, n, p) => { let k = 0; for (let i = 0; i < n; i++) if (rand() < p) k++; return k; };
const P_EXTRA = 4 / 7; // the standard crop bonus roll (0.5714)
BLOCKS[B.GRAVEL].drops = (rand) => [{ id: rand() < 0.1 ? DROP_ITEM.FLINT : B.GRAVEL, count: 1 }];
BLOCKS[B.TALL_GRASS].drops = (rand) => (rand() < 0.125 ? [{ id: DROP_ITEM.SEEDS, count: 1 }] : []);
BLOCKS[B.WOOL] = d({ name: 'Wool', hardness: 1.6, tiles: all('wool'), sound: 'snow' });
BLOCKS[B.FARMLAND] = d({ name: 'Farmland', hardness: 1.2, tool: 'shovel', drop: B.DIRT, tiles: { top: 'farmland', side: 'dirt', bottom: 'dirt' }, sound: 'dirt' });
for (let s = 0; s <= 7; s++) {
  const last = s === 7;
  BLOCKS[B.WHEAT_0 + s] = d({ name: 'Wheat', solid: false, opaque: false, cross: true, hardness: 0.3, ground: true, soil: B.FARMLAND,
    crop: { kind: 'wheat', stage: s, last: 7 }, drop: last ? DROP_ITEM.WHEAT : DROP_ITEM.SEEDS, tiles: all('wheat_' + s), sound: 'grass',
    drops: last ? (rand) => { const n = binom(rand, 3, P_EXTRA), o = [{ id: DROP_ITEM.WHEAT, count: 1 }]; if (n) o.push({ id: DROP_ITEM.SEEDS, count: n }); return o; }
      : () => [{ id: DROP_ITEM.SEEDS, count: 1 }] });
}
for (let s = 0; s <= 3; s++) {
  const last = s === 3;
  BLOCKS[B.CARROTS_0 + s] = d({ name: 'Carrots', solid: false, opaque: false, cross: true, hardness: 0.3, ground: true, soil: B.FARMLAND,
    crop: { kind: 'carrots', stage: s, last: 3 }, drop: DROP_ITEM.CARROT, tiles: all('carrots_' + s), sound: 'grass',
    drops: last ? (rand) => [{ id: DROP_ITEM.CARROT, count: 2 + binom(rand, 3, P_EXTRA) }] : () => [{ id: DROP_ITEM.CARROT, count: 1 }] });
}
BLOCKS[B.TORCH] = d({ name: 'Torch', solid: false, opaque: false, hardness: 0.2, ground: true, torch: true, card: true, glow: 14,
  tiles: { top: 'torch_top', side: 'torch', bottom: 'torch_top' }, sound: 'wood' });
// wild carrots are generated as CARROTS_3 on grass (no farmland under them); they still count as crops

BLOCKS[B.BED] = d({ name: 'Bed', hardness: 2.5, tool: 'axe', bed: true, tiles: { top: 'bed_top', side: 'bed_side', bottom: 'planks' }, sound: 'wood' });
BLOCKS[B.BENCH] = d({ name: 'Crafting Table', hardness: 4, tool: 'axe', station: 'bench', tiles: { top: 'bench_top', side: 'bench_side', bottom: 'planks' }, sound: 'wood' });
const FACE_SUFFIX = ['', '_E', '_S', '_W'];
for (let f = 0; f < 4; f++) {
  BLOCKS[B['CHEST' + FACE_SUFFIX[f]]] = d({ name: 'Chest', hardness: 4, tool: 'axe', station: 'chest', facing: f, base: B.CHEST, drop: B.CHEST, tiles: { top: 'chest_top', side: 'chest_side', bottom: 'chest_top', front: 'chest_front' }, sound: 'wood' });
  BLOCKS[B['FURNACE' + FACE_SUFFIX[f]]] = d({ name: 'Furnace', hardness: 9, tool: 'pick', needs: 1, station: 'furnace', facing: f, base: B.FURNACE, drop: B.FURNACE, tiles: { top: 'furnace_top', side: 'furnace_side', bottom: 'furnace_top', front: 'furnace_front' } });
  BLOCKS[B['FURNACE_LIT' + FACE_SUFFIX[f]]] = d({ name: 'Furnace', hardness: 9, tool: 'pick', needs: 1, station: 'furnace', facing: f, base: B.FURNACE, drop: B.FURNACE, lit: true, glow: 13, tiles: { top: 'furnace_top', side: 'furnace_side', bottom: 'furnace_top', front: 'furnace_front_lit' } });
}

for (let i = 0; i < BLOCKS.length; i++) { const b = BLOCKS[i]; if (!b) continue; b.id = i; if (b.drop === undefined) b.drop = i; if (b.base === undefined) b.base = i; }

// Fast lookup tables, indexed by id (0..255). UNLOADED counts as solid so nobody falls out of a chunk that hasn't arrived.
export const SOLID = new Uint8Array(256), OPAQUE = new Uint8Array(256), LIQUID = new Uint8Array(256), CROSS = new Uint8Array(256), ALPHA = new Uint8Array(256);
for (const b of BLOCKS) { if (!b) continue; SOLID[b.id] = b.solid ? 1 : 0; OPAQUE[b.id] = b.opaque ? 1 : 0; LIQUID[b.id] = b.liquid ? 1 : 0; CROSS[b.id] = b.cross ? 1 : 0; ALPHA[b.id] = b.alpha ? 1 : 0; }
SOLID[UNLOADED] = 1; OPAQUE[UNLOADED] = 1;
// update 6: GLOW = block light a block gives off (torch 14, lit furnace 13); GROUND = needs a block under it (pops with it);
// CROP = crop block; PICK = a ray or hand can aim at it (solid, plants, torches)
export const GLOW = new Uint8Array(256), GROUND = new Uint8Array(256), CROP = new Uint8Array(256), PICK = new Uint8Array(256), TORCH = new Uint8Array(256);
for (const b of BLOCKS) { if (!b) continue; GLOW[b.id] = b.glow | 0; GROUND[b.id] = b.cross || b.ground ? 1 : 0; CROP[b.id] = b.crop ? 1 : 0; TORCH[b.id] = b.torch ? 1 : 0; PICK[b.id] = b.solid || b.cross || b.torch ? 1 : 0; }
PICK[AIR] = 0; PICK[UNLOADED] = 0;

// Every tile name used above, in a fixed order (textures.js must paint each one).
// EXTRA_TILES: tiles the mesher uses for parts of blocks (torch stick and flame, wet farmland).
export const EXTRA_TILES = ['torch_stick', 'torch_flame', 'torch_fire', 'farmland_wet'];
export const TILE_NAMES = [...new Set([...BLOCKS.filter((b) => b && b.tiles).flatMap((b) => [b.tiles.top, b.tiles.side, b.tiles.bottom, b.tiles.front].filter(Boolean)), ...EXTRA_TILES])];

// The id of a facing block turned to face direction f (0..3); other blocks come back unchanged.
export const withFacing = (id, f) => { const b = BLOCKS[id]; if (!b || b.facing === undefined) return id; const base = b.base, lit = !!b.lit; for (const o of BLOCKS) if (o && o.base === base && o.facing === (f & 3) && !!o.lit === lit) return o.id; return id; };
// Facing that points a front at someone standing at (px, pz) looking at the block at (x, z).
export const facingToward = (x, z, px, pz) => { const dx = px - (x + 0.5), dz = pz - (z + 0.5); return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0); };

// Places where a hand or held block may be put: empty, water, or a plant that the new block replaces.
export const replaceable = (id) => id === AIR || LIQUID[id] === 1 || CROSS[id] === 1;

// ---------------------------------------------------------------- update 6: drops, farming, support
// What breaking block id gives with a tool of `tier` (0 hand .. 4 glint): [{ id, count }] (empty = nothing).
// Random drops (gravel flint 10 %, tall grass seeds 12.5 %, crops by stage) use rand (default Math.random).
export function blockDrops(id, tier = 9, rand = Math.random) {
  const b = BLOCKS[id]; if (!b || id === AIR || id === UNLOADED || b.liquid) return [];
  if (tier < (b.needs || 0)) return [];
  if (typeof b.drops === 'function') return b.drops(rand).filter((s) => s && s.count > 0);
  return b.drop != null ? [{ id: b.drop, count: 1 }] : [];
}
// Can block id stand on top of block `under`? Blocks without `ground` always can. Crops only on farmland, torches and
// plants on any solid block.
export function supportOK(id, under) {
  const b = BLOCKS[id]; if (!b || !GROUND[id]) return true;
  if (under === UNLOADED || !SOLID[under]) return false;
  return b.soil === undefined || b.soil === under;
}
// Hoe: grass or dirt with air above turns into farmland. tillAt(world, x, y, z) -> true when it did.
export const TILLABLE = new Set([B.GRASS, B.DIRT]);
export function canTill(world, x, y, z) { return TILLABLE.has(world.getBlock(x, y, z)) && world.getBlock(x, y + 1, z) === AIR; }
export function tillAt(world, x, y, z) { return canTill(world, x, y, z) && world.setBlock(x, y, z, B.FARMLAND) !== false; }
// Planting: seeds -> wheat, a carrot -> carrots, into an empty cell on top of farmland.
export const PLANT_OF = { [DROP_ITEM.SEEDS]: B.WHEAT_0, [DROP_ITEM.CARROT]: B.CARROTS_0 };
export function canPlant(world, x, y, z, itemId) { const p = PLANT_OF[itemId]; return !!p && world.getBlock(x, y, z) === AIR && world.getBlock(x, y - 1, z) === B.FARMLAND; }
export function plantAt(world, x, y, z, itemId) { if (!canPlant(world, x, y, z, itemId)) return 0; return world.setBlock(x, y, z, PLANT_OF[itemId]) !== false ? PLANT_OF[itemId] : 0; }
// Farmland is wet with water up to 4 blocks away sideways, on its level or one above (the standard rule).
export function farmlandWet(getBlock, x, y, z) {
  for (let dy = 0; dy <= 1; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (LIQUID[getBlock(x + dx, y + dy, z + dz)] === 1) return true;
  return false;
}
