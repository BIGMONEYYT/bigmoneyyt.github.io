// BLOCKBOUND stations: what is inside chests and furnaces, the furnace fire, and what spills out when one is broken.
// Pure game logic (no three, no DOM). The state lives in world.blockData, so it is saved with the world edits and removed
// by world.setBlock when the block is replaced by a different one.
//
//   const st = createStations(world)
//   st.at(x, y, z) -> state of the station block there (made on first use), or null when it isn't a station:
//       bench   { kind: 'bench' }                          no storage: the panel's 3x3 grid goes back to the player on close
//       chest   { kind: 'chest', slots: [27 x {id,count}|null] }
//       furnace { kind: 'furnace', input, fuel, output ({id,count}|null each), burn, burnMax, cook }
//               burn: seconds of fire left, burnMax: seconds the current fuel item gave (flame = burn / burnMax),
//               cook: seconds the current item has cooked (arrow = cook / COOK_SECONDS)
//   st.changed(x, y, z)  after a panel changed a chest's or furnace's state in place: saves it and tells the listeners
//   st.update(dt)        ticks the furnaces in loaded chunks; swaps Furnace <-> Lit Furnace (same facing) as the fire goes
//   st.broken(x, y, z)   -> [{id, count}, ...] to drop for a station that is broken (call it just before or just after
//                        setBlock; either order works). The state is gone afterwards.
//   st.onChange          Set of listeners (x, y, z, state) — an open panel redraws on it (fires every tick while a furnace
//                        burns, so throttle drawing if needed)
//   st.furnaces()        [[x, y, z, state], ...] known furnaces (debug/tests)
//   st.setAuthority(bool) shared worlds: only the host ticks furnaces (default true = solo). Without authority update()
//                        only forgets stale entries; the fire, cooking and the lit/unlit swap arrive from the host.
//   st.dispose()
// Changes from other players (world.onDataChange with meta.remote) update the known furnaces and fire onChange too, so an
// open chest or furnace panel redraws when a friend uses the same station (the state object keeps its reference).
// Furnace rules: an item cooks for COOK_SECONDS (10 s) while fuel burns; a new fuel item is taken only when the fire is out,
// the input can be smelted and the output has room (same item, under 64). Without fire a half-cooked item cools back.
import { BLOCKS, B, UNLOADED, withFacing } from './blocks.js';
import { smeltResult, fuelSeconds, COOK_SECONDS } from './recipes.js';

export const CHEST_SLOTS = 27;
const MAX_STACK = 64;
const STEP = 0.25, MAX_DT = 5, PENDING_SECONDS = 30;
const key = (x, y, z) => x + ',' + y + ',' + z;
const stack = (s) => (s && s.id > 0 && s.count > 0 ? { id: s.id | 0, count: s.count | 0 } : null);
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

function cleanChest(o) { const slots = new Array(CHEST_SLOTS).fill(null); if (o && Array.isArray(o.slots)) for (let i = 0; i < CHEST_SLOTS; i++) slots[i] = stack(o.slots[i]); return { kind: 'chest', slots }; }
function cleanFurnace(o) { o = o || {}; return { kind: 'furnace', input: stack(o.input), fuel: stack(o.fuel), output: stack(o.output), burn: num(o.burn), burnMax: num(o.burnMax), cook: num(o.cook) }; }
function contents(s) {
  if (!s) return [];
  if (s.kind === 'chest') return (s.slots || []).map(stack).filter(Boolean);
  if (s.kind === 'furnace') return [s.input, s.fuel, s.output].map(stack).filter(Boolean);
  return [];
}

// one furnace tick of dt seconds; returns true if anything changed
export function tickFurnace(f, dt) {
  let changed = false;
  dt = Math.min(Math.max(0, dt), MAX_DT);
  while (dt > 1e-9) {
    const h = Math.min(dt, STEP); dt -= h;
    const res = f.input ? smeltResult(f.input.id) : 0;
    const canCook = res > 0 && (!f.output || (f.output.id === res && f.output.count < MAX_STACK));
    if (f.burn <= 0 && canCook && f.fuel && fuelSeconds(f.fuel.id) > 0) {
      const s = fuelSeconds(f.fuel.id); f.burn = s; f.burnMax = s;
      if (--f.fuel.count <= 0) f.fuel = null;
      changed = true;
    }
    if (f.burn > 0) {
      const lit = Math.min(h, f.burn);
      f.burn = Math.max(0, f.burn - h); changed = true;
      if (canCook) {
        f.cook += lit;
        if (f.cook >= COOK_SECONDS - 1e-9) {
          f.cook = Math.max(0, f.cook - COOK_SECONDS);
          if (--f.input.count <= 0) f.input = null;
          if (f.output) f.output.count++; else f.output = { id: res, count: 1 };
        }
      } else if (f.cook > 0) f.cook = 0;
      if (f.burn <= 0) f.burnMax = 0;
    } else if (f.cook > 0) { f.cook = Math.max(0, f.cook - h * 2); changed = true; }
  }
  return changed;
}

export function createStations(world) {
  const bd = world.blockData;
  const furnaces = new Map(); // key -> { x, y, z, s }
  const pending = new Map(); // key -> { stacks, t } contents of stations broken before broken() was asked
  const onChange = new Set();
  let clock = 0, authority = true;

  const kindAt = (x, y, z) => { const b = BLOCKS[world.getBlock(x, y, z)]; return b && b.station ? b.station : null; };
  const notify = (x, y, z, s) => { for (const fn of onChange) { try { fn(x, y, z, s); } catch (e) { console.error('stations.onChange listener', e); } } };

  // furnaces saved earlier (the store holds every chunk's data, loaded or not)
  // (the cleanup keeps the data's time: loading a world is not a change that should win a merge)
  if (bd.all) for (const [x, y, z, o] of [...bd.all()]) if (o && o.kind === 'furnace') {
    const s = cleanFurnace(o), t = bd.time ? bd.time(x, y, z) : undefined;
    bd.set(x, y, z, s, { t: t >= 0 ? t : 0, quiet: true }); furnaces.set(key(x, y, z), { x, y, z, s });
  }

  function at(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const kind = kindAt(x, y, z); if (!kind) return null;
    if (kind === 'bench') return { kind: 'bench' };
    let s = bd.get(x, y, z);
    if (!s || s.kind !== kind) {
      s = kind === 'chest' ? cleanChest(s) : cleanFurnace(s);
      bd.set(x, y, z, s);
    }
    if (kind === 'furnace') { const k = key(x, y, z), e = furnaces.get(k); if (!e || e.s !== s) furnaces.set(k, { x, y, z, s }); }
    return s;
  }
  function changed(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const s = bd.get(x, y, z); if (!s) return;
    bd.set(x, y, z, s);
    if (s.kind === 'furnace') furnaces.set(key(x, y, z), { x, y, z, s });
    notify(x, y, z, s);
  }
  function broken(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const k = key(x, y, z), p = pending.get(k);
    if (p) { pending.delete(k); return p.stacks; }
    const s = bd.get(x, y, z) || (furnaces.get(k) || {}).s;
    furnaces.delete(k);
    if (!s) return [];
    bd.delete(x, y, z);
    return contents(s);
  }

  // A station replaced by another block: world.setBlock already dropped its data (and hands it to us as `cleared`).
  function onWorldChange(x, y, z, oldId, newId, cleared) {
    const ob = BLOCKS[oldId], nb = BLOCKS[newId];
    if (!ob || !ob.station || (nb && nb.base === ob.base)) return;
    const k = key(x, y, z), e = furnaces.get(k);
    furnaces.delete(k);
    const stacks = contents(cleared || (e && e.s));
    if (stacks.length) pending.set(k, { stacks, t: clock });
  }
  world.onChange.add(onWorldChange);

  // another player changed a chest or furnace (through sync): keep our furnace list right and let open panels redraw
  function onData(x, y, z, obj, meta) {
    if (!meta || !meta.remote) return;
    const k = key(x, y, z);
    if (obj && obj.kind === 'furnace') furnaces.set(k, { x, y, z, s: obj });
    else if (!obj) furnaces.delete(k);
    if (!obj || obj.kind === 'chest' || obj.kind === 'furnace') notify(x, y, z, obj || null);
  }
  if (world.onDataChange) world.onDataChange.add(onData);

  function update(dt) {
    dt = Math.min(Math.max(0, dt || 0), MAX_DT); clock += dt;
    if (authority) for (const [k, e] of furnaces) {
      const id = world.getBlock(e.x, e.y, e.z);
      if (id === UNLOADED) continue; // chunk not loaded: the fire waits
      const b = BLOCKS[id];
      if (!b || b.station !== 'furnace') { furnaces.delete(k); continue; }
      const s = bd.get(e.x, e.y, e.z);
      if (!s) { furnaces.delete(k); continue; }
      if (s !== e.s) e.s = s;
      if (!tickFurnace(s, dt)) { if (!!b.lit !== s.burn > 0) swap(e, b, s); continue; }
      bd.set(e.x, e.y, e.z, s);
      if (!!b.lit !== s.burn > 0) swap(e, b, s);
      notify(e.x, e.y, e.z, s);
    }
    for (const [k, p] of pending) if (clock - p.t > PENDING_SECONDS) pending.delete(k);
  }
  function swap(e, b, s) { world.setBlock(e.x, e.y, e.z, withFacing(s.burn > 0 ? B.FURNACE_LIT : B.FURNACE, b.facing || 0)); }

  return {
    at, changed, broken, update, onChange, CHEST_SLOTS,
    setAuthority(v) { authority = !!v; }, get authority() { return authority; },
    furnaces: () => [...furnaces.values()].map((e) => [e.x, e.y, e.z, e.s]),
    dispose() { world.onChange.delete(onWorldChange); if (world.onDataChange) world.onDataChange.delete(onData); onChange.clear(); furnaces.clear(); pending.clear(); },
  };
}
