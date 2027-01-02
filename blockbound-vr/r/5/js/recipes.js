// BLOCKBOUND recipes: crafting (2x2 pocket grid and the 3x3 Crafting Bench) and furnace smelting + fuel. Pure data and
// matching (no three, no DOM), so node tests and any module can use it.
//
//   matchRecipe(grid, w) -> { id, count } | null
//       grid: w*w cells, row by row from the top-left (w = 2 or 3). A cell is an item id (0 = empty) or a stack
//       { id, count } | null. Shaped recipes match anywhere in the grid and mirrored left/right; shapeless ones by contents.
//       Blocks with facings count as their `base` (a chest of any facing is a Chest). Logs = Oak Log or Pine Log.
//   craft(grid, w) -> { id, count, consume: [cell indices] } | null
//       One of each used input is consumed. With a grid of stacks the counts are taken off in place (cells that reach 0
//       become null); with a grid of ids nothing is changed and `consume` says which cells lose one item each.
//   SMELT { inputId: outputId }, FUEL { id: seconds }, smeltResult(id) -> id | 0, isFuel(id), fuelSeconds(id), COOK_SECONDS
//   RECIPES: the list (for a recipe book later).
import { BLOCKS, B } from './blocks.js';

// Non-block items (items.js owns their looks and names; numbering mirrored here so this file stays free of three).
export const ITEM = { STICK: 272, COAL: 273, CHARCOAL: 274, IRON_INGOT: 275, GOLD_INGOT: 276, GLINT_GEM: 277 };
const TOOL_KINDS = ['pick', 'axe', 'shovel', 'blade'], TIERS = ['wood', 'stone', 'iron', 'glint'];
export const toolId = (kind, tier) => 256 + TOOL_KINDS.indexOf(kind) * 4 + TIERS.indexOf(tier); // = items.js I.<TIER>_<KIND>

const base = (id) => { const b = BLOCKS[id]; return b && b.base !== undefined ? b.base : id; };
const cellId = (c) => (typeof c === 'number' ? c : c && c.count > 0 ? c.id | 0 : 0);

// Ingredient groups (any member fits; members may be mixed in one recipe).
const G = {
  log: [B.OAK_LOG, B.PINE_LOG],
  planks: [B.PLANKS],
  flower: [B.BLOOM_RED, B.BLOOM_GOLD],
  stick: [ITEM.STICK],
  sand: [B.SAND],
  furnaceStone: [B.COBBLE, B.MOSSY_COBBLE, B.BASALT],
  stoneTool: [B.COBBLE, B.BASALT],
  iron: [ITEM.IRON_INGOT],
  glint: [ITEM.GLINT_GEM],
};

export const RECIPES = [];
// shaped: rows of equal length, '.' = must be empty, letters -> groups in `key`
function shaped(name, rows, key, id, count = 1) { RECIPES.push({ name, shaped: true, rows, key, w: rows[0].length, h: rows.length, id, count }); }
function shapeless(name, items, id, count = 1) { RECIPES.push({ name, shaped: false, items, id, count }); }

shapeless('planks', ['log'], B.PLANKS, 4);
shaped('sticks', ['P', 'P'], { P: 'planks' }, ITEM.STICK, 4);
shaped('crafting bench', ['PP', 'PP'], { P: 'planks' }, B.BENCH, 1);
shaped('bed', ['FFF', 'PPP'], { F: 'flower', P: 'planks' }, B.BED, 1); // a wooden frame with a mattress stuffed with blooms
shaped('sandstone', ['SS', 'SS'], { S: 'sand' }, B.SANDSTONE, 1);
shaped('chest', ['PPP', 'P.P', 'PPP'], { P: 'planks' }, B.CHEST, 1);
shaped('furnace', ['CCC', 'C.C', 'CCC'], { C: 'furnaceStone' }, B.FURNACE, 1);
for (const [tier, mat] of [['wood', 'planks'], ['stone', 'stoneTool'], ['iron', 'iron'], ['glint', 'glint']]) {
  const key = { M: mat, S: 'stick' };
  shaped(tier + ' pick', ['MMM', '.S.', '.S.'], key, toolId('pick', tier));
  shaped(tier + ' axe', ['MM', 'MS', '.S'], key, toolId('axe', tier));
  shaped(tier + ' shovel', ['M', 'S', 'S'], key, toolId('shovel', tier));
  shaped(tier + ' blade', ['M', 'M', 'S'], key, toolId('blade', tier));
}
// group name -> Set of ids, resolved once
for (const r of RECIPES) {
  if (r.shaped) { r.sets = {}; for (const k in r.key) r.sets[k] = new Set(G[r.key[k]]); }
  else r.sets = r.items.map((g) => new Set(G[g]));
}

// trimmed bounding box of the non-empty cells
function bounds(ids, w) {
  let x0 = w, y0 = w, x1 = -1, y1 = -1;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (ids[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0, y0, W: x1 - x0 + 1, H: y1 - y0 + 1 };
}
function fitsShaped(r, ids, w, bb, mirror) {
  if (bb.W !== r.w || bb.H !== r.h) return false;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const ch = r.rows[y][mirror ? r.w - 1 - x : x], id = ids[(bb.y0 + y) * w + bb.x0 + x];
    if (ch === '.') { if (id) return false; } else if (!id || !r.sets[ch].has(id)) return false;
  }
  return true;
}
function fitsShapeless(r, ids) {
  const used = ids.filter(Boolean); if (used.length !== r.sets.length) return false;
  const left = r.sets.slice();
  for (const id of used) { const k = left.findIndex((s) => s.has(id)); if (k < 0) return false; left.splice(k, 1); }
  return true;
}
function find(grid, w) {
  if (!grid || (w !== 2 && w !== 3) || grid.length < w * w) return null;
  const ids = new Array(w * w); for (let i = 0; i < w * w; i++) ids[i] = base(cellId(grid[i]));
  const bb = bounds(ids, w); if (!bb) return null;
  for (const r of RECIPES) {
    if (r.shaped ? fitsShaped(r, ids, w, bb, false) || fitsShaped(r, ids, w, bb, true) : fitsShapeless(r, ids)) return { r, ids };
  }
  return null;
}

export function matchRecipe(grid, w) { const m = find(grid, w); return m ? { id: m.r.id, count: m.r.count } : null; }

export function craft(grid, w) {
  const m = find(grid, w); if (!m) return null;
  const consume = []; for (let i = 0; i < w * w; i++) if (m.ids[i]) consume.push(i);
  for (const i of consume) { const c = grid[i]; if (c && typeof c === 'object') { c.count--; if (c.count <= 0) grid[i] = null; } }
  return { id: m.r.id, count: m.r.count, consume };
}

// ---------------------------------------------------------------- furnace
export const COOK_SECONDS = 10;
export const SMELT = {
  [B.IRON_ORE]: ITEM.IRON_INGOT, [B.GOLD_ORE]: ITEM.GOLD_INGOT, [B.SAND]: B.GLASS, [B.COBBLE]: B.STONE,
  [B.OAK_LOG]: ITEM.CHARCOAL, [B.PINE_LOG]: ITEM.CHARCOAL,
  // Clay: nothing yet (a brick item may come later).
};
export const FUEL = {
  [ITEM.COAL]: 80, [ITEM.CHARCOAL]: 80, [B.OAK_LOG]: 15, [B.PINE_LOG]: 15, [B.PLANKS]: 15, [B.BENCH]: 15, [B.CHEST]: 15,
  [ITEM.STICK]: 5,
};
for (const k of TOOL_KINDS) FUEL[toolId(k, 'wood')] = 10;

export const smeltResult = (id) => SMELT[base(id | 0)] || 0;
export const fuelSeconds = (id) => FUEL[base(id | 0)] || 0;
export const isFuel = (id) => fuelSeconds(id) > 0;
