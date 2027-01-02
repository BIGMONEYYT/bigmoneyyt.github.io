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
//   glow      light level it gives off (0..15), used once block light exists (stage two torches)
//   station   'bench' | 'chest' | 'furnace': opened with the inventory button when a hand is on it or you look at it
//   facing    0..3 for blocks with a front (FACING): the `front` tile goes on that side, `side` on the other three
//   base      the id all facings of a block count as (drops, inventory, recipes)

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
BLOCKS[B.COBBLE] = d({ name: 'Cobble', hardness: 8, tool: 'pick', needs: 1, tiles: all('cobble') });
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
BLOCKS[B.MOSSY_COBBLE] = d({ name: 'Mossy Cobble', hardness: 8, tool: 'pick', needs: 1, tiles: all('mossy_cobble') });
BLOCKS[B.DEAD_BUSH] = d({ name: 'Dry Bush', solid: false, opaque: false, cross: true, hardness: 0.3, drop: null, tiles: all('dead_bush'), sound: 'grass' });
BLOCKS[B.BASALT] = d({ name: 'Basalt', hardness: 9, tool: 'pick', needs: 1, tiles: { top: 'basalt_top', side: 'basalt', bottom: 'basalt_top' } });

BLOCKS[B.BED] = d({ name: 'Bed', hardness: 2.5, tool: 'axe', bed: true, tiles: { top: 'bed_top', side: 'bed_side', bottom: 'planks' }, sound: 'wood' });
BLOCKS[B.BENCH] = d({ name: 'Crafting Bench', hardness: 4, tool: 'axe', station: 'bench', tiles: { top: 'bench_top', side: 'bench_side', bottom: 'planks' }, sound: 'wood' });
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

// Every tile name used above, in a fixed order (textures.js must paint each one).
export const TILE_NAMES = [...new Set(BLOCKS.filter((b) => b && b.tiles).flatMap((b) => [b.tiles.top, b.tiles.side, b.tiles.bottom, b.tiles.front].filter(Boolean)))];

// The id of a facing block turned to face direction f (0..3); other blocks come back unchanged.
export const withFacing = (id, f) => { const b = BLOCKS[id]; if (!b || b.facing === undefined) return id; const base = b.base, lit = !!b.lit; for (const o of BLOCKS) if (o && o.base === base && o.facing === (f & 3) && !!o.lit === lit) return o.id; return id; };
// Facing that points a front at someone standing at (px, pz) looking at the block at (x, z).
export const facingToward = (x, z, px, pz) => { const dx = px - (x + 0.5), dz = pz - (z + 0.5); return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0); };

// Places where a hand or held block may be put: empty, water, or a plant that the new block replaces.
export const replaceable = (id) => id === AIR || LIQUID[id] === 1 || CROSS[id] === 1;
