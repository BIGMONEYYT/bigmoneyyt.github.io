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

export const AIR = 0, UNLOADED = 255;

export const B = {
  AIR: 0, STONE: 1, DIRT: 2, GRASS: 3, SAND: 4, GRAVEL: 5, SNOW_GRASS: 6, ICE: 7, WATER: 8,
  OAK_LOG: 9, OAK_LEAVES: 10, PLANKS: 11, COBBLE: 12, CORE: 13, COAL_ORE: 14, IRON_ORE: 15, GOLD_ORE: 16,
  GLINT_ORE: 17, CLAY: 18, CACTUS: 19, SANDSTONE: 20, GLASS: 21, PINE_LOG: 22, PINE_LEAVES: 23,
  TALL_GRASS: 24, BLOOM_RED: 25, BLOOM_GOLD: 26, SNOW: 27, MOSSY_COBBLE: 28, DEAD_BUSH: 29, BASALT: 30,
};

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
BLOCKS[B.COAL_ORE] = d({ name: 'Coal Ore', hardness: 9, tool: 'pick', needs: 1, tiles: all('coal_ore') }); // stage two: drops a coal item
BLOCKS[B.IRON_ORE] = d({ name: 'Iron Ore', hardness: 11, tool: 'pick', needs: 2, tiles: all('iron_ore') });
BLOCKS[B.GOLD_ORE] = d({ name: 'Gold Ore', hardness: 11, tool: 'pick', needs: 3, tiles: all('gold_ore') });
BLOCKS[B.GLINT_ORE] = d({ name: 'Glint Ore', hardness: 13, tool: 'pick', needs: 3, tiles: all('glint_ore') }); // the rare deep ore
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

for (let i = 0; i < BLOCKS.length; i++) { const b = BLOCKS[i]; if (!b) continue; b.id = i; if (b.drop === undefined) b.drop = i; }

// Fast lookup tables, indexed by id (0..255). UNLOADED counts as solid so nobody falls out of a chunk that hasn't arrived.
export const SOLID = new Uint8Array(256), OPAQUE = new Uint8Array(256), LIQUID = new Uint8Array(256), CROSS = new Uint8Array(256), ALPHA = new Uint8Array(256);
for (const b of BLOCKS) { if (!b) continue; SOLID[b.id] = b.solid ? 1 : 0; OPAQUE[b.id] = b.opaque ? 1 : 0; LIQUID[b.id] = b.liquid ? 1 : 0; CROSS[b.id] = b.cross ? 1 : 0; ALPHA[b.id] = b.alpha ? 1 : 0; }
SOLID[UNLOADED] = 1; OPAQUE[UNLOADED] = 1;

// Every tile name used above, in a fixed order (textures.js must paint each one).
export const TILE_NAMES = [...new Set(BLOCKS.filter((b) => b && b.tiles).flatMap((b) => [b.tiles.top, b.tiles.side, b.tiles.bottom]))];

// Places where a hand or held block may be put: empty, water, or a plant that the new block replaces.
export const replaceable = (id) => id === AIR || LIQUID[id] === 1 || CROSS[id] === 1;
