// BLOCKBOUND inventory: slots 0..8 are the hotbar, 9..35 the backpack. Every change goes through add/remove/set/click so
// crafting, chests and multiplayer (later stages) can watch onChange and send the same small steps.
import { maxStack, itemInfo, itemBase } from './items.js';

export const HOTBAR = 9;

export class Inventory {
  constructor(size = 36) {
    this.size = size;
    this.slots = new Array(size).fill(null); // { id, count } | null
    this.selected = 0;                       // hotbar slot 0..8
    this.cursor = null;                      // stack picked up in the backpack panel, { id, count } | null
    this.onChange = new Set();               // fn(inventory, what) — what: 'slots' | 'selected'
  }
  _changed(what = 'slots') { for (const fn of this.onChange) { try { fn(this, what); } catch (e) { console.warn('inventory listener', e); } } }

  get(i) { return this.slots[i] || null; }
  selectedStack() { return this.slots[this.selected] || null; }
  selectedId() { const s = this.slots[this.selected]; return s ? s.id : 0; }
  setSelected(i) { i = ((i % HOTBAR) + HOTBAR) % HOTBAR; if (i === this.selected) return false; this.selected = i; this._changed('selected'); return true; }
  cycle(d) { return this.setSelected(this.selected + d); }

  // How many of id would fit right now.
  canAdd(id) {
    id = itemBase(id); if (!itemInfo(id)) return 0; const max = maxStack(id); let n = 0;
    for (const s of this.slots) n += s ? (s.id === id ? Math.max(0, max - s.count) : 0) : max;
    return n;
  }
  count(id) { id = itemBase(id); let n = 0; for (const s of this.slots) if (s && s.id === id) n += s.count; return n; }

  // Adds n of id: tops up existing stacks (hotbar first), then fills empty slots (hotbar first). Returns the leftover.
  add(id, n = 1) {
    id = itemBase(id); n = Math.floor(n); if (n <= 0 || !itemInfo(id)) return Math.max(0, n);
    const max = maxStack(id), start = n;
    for (let i = 0; i < this.size && n > 0; i++) { const s = this.slots[i]; if (s && s.id === id && s.count < max) { const k = Math.min(n, max - s.count); s.count += k; n -= k; } }
    for (let i = 0; i < this.size && n > 0; i++) if (!this.slots[i]) { const k = Math.min(n, max); this.slots[i] = { id, count: k }; n -= k; }
    if (n !== start) this._changed();
    return n;
  }
  // Takes up to n from a slot. Returns how many were taken.
  remove(slot, n = 1) {
    const s = this.slots[slot]; if (!s || n <= 0) return 0;
    const k = Math.min(n, s.count); s.count -= k; if (s.count <= 0) this.slots[slot] = null;
    this._changed(); return k;
  }
  // Takes up to n of an id from anywhere (backpack first, so the hotbar keeps its stacks). Returns how many were taken.
  removeId(id, n = 1) {
    id = itemBase(id); let left = n;
    for (let i = this.size - 1; i >= 0 && left > 0; i--) { const s = this.slots[i]; if (s && s.id === id) { const k = Math.min(left, s.count); s.count -= k; left -= k; if (!s.count) this.slots[i] = null; } }
    if (left !== n) this._changed(); return n - left;
  }
  set(slot, stack) { const id = stack ? itemBase(stack.id) : 0; this.slots[slot] = stack && stack.count > 0 && itemInfo(id) ? { id, count: Math.min(stack.count, maxStack(id)) } : null; this._changed(); }
  touch(what = 'slots') { this._changed(what); } // panels change slots and the cursor in place, then call this
  swap(a, b) { if (a === b) return; const t = this.slots[a]; this.slots[a] = this.slots[b]; this.slots[b] = t; this._changed(); }

  // The backpack panel's one action: poke a slot with the cursor empty to pick its stack up; with a stack on the cursor,
  // poke an empty slot to put it down, the same item to top it up, another item to swap.
  click(slot) {
    const s = this.slots[slot], c = this.cursor;
    if (!c) { if (!s) return false; this.cursor = s; this.slots[slot] = null; }
    else if (!s) { this.slots[slot] = c; this.cursor = null; }
    else if (s.id === c.id) { const max = maxStack(s.id), k = Math.min(c.count, max - s.count); if (k <= 0) { this.slots[slot] = c; this.cursor = s; } else { s.count += k; c.count -= k; if (!c.count) this.cursor = null; } }
    else { this.slots[slot] = c; this.cursor = s; }
    this._changed(); return true;
  }
  // Puts the cursor stack back into the slots; returns what didn't fit ({ id, count } or null) for the caller to drop.
  returnCursor() {
    const c = this.cursor; if (!c) return null; this.cursor = null;
    const left = this.add(c.id, c.count); this._changed();
    return left > 0 ? { id: c.id, count: left } : null;
  }
  isFull(id) { return this.canAdd(id) <= 0; }
  clear() { this.slots.fill(null); this.cursor = null; this._changed(); }

  // extra: stacks that are the player's but not in a slot right now (a crafting grid that is open) are saved as if returned.
  toJSON(extra = null) {
    const slots = this.slots.map((s) => s ? [s.id, s.count] : 0), more = (extra || []).filter((s) => s && s.count > 0);
    if (this.cursor) more.unshift(this.cursor);
    if (more.length) { // stacks on the cursor or in a grid are saved back in the slots (or kept as cursor if there is no room)
      const copy = new Inventory(this.size); copy.slots = this.slots.map((s) => s && { id: s.id, count: s.count }); let lost = null;
      for (const m of more) { const left = copy.add(m.id, m.count); if (left && !lost) lost = [m.id, left]; }
      return { slots: copy.slots.map((s) => s ? [s.id, s.count] : 0), selected: this.selected, cursor: lost || 0 };
    }
    return { slots, selected: this.selected, cursor: 0 };
  }
  fromJSON(o) {
    this.slots.fill(null); this.cursor = null;
    if (o && Array.isArray(o.slots)) o.slots.forEach((s, i) => { if (i < this.size && Array.isArray(s) && itemInfo(s[0]) && s[1] > 0) this.slots[i] = { id: itemBase(s[0] | 0), count: Math.min(s[1] | 0, maxStack(s[0])) }; });
    if (o && Array.isArray(o.cursor) && itemInfo(o.cursor[0]) && o.cursor[1] > 0) this.cursor = { id: itemBase(o.cursor[0]), count: o.cursor[1] | 0 };
    if (o && Number.isInteger(o.selected)) this.selected = Math.max(0, Math.min(HOTBAR - 1, o.selected));
    this._changed(); this._changed('selected'); return this;
  }
}
