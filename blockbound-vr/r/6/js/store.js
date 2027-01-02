// BLOCKBOUND world saves: only the cells players changed, per chunk, each with the time it was changed (so two copies of
// one world can be merged: newest edit per cell wins). IndexedDB database 'blockbound', one object store per save name
// ('w:' + saveName).
//   "cx,cz"   -> { v: 2, e: Uint16Array [index, id, index, id, ...], t: Float64Array [t, t, ...] }   (index = x + z*16 + y*256)
//                (r/1 and r/2 saved a bare Uint16Array [index, id, ...]: it still loads, its edits count as t = 0)
//   "d:cx,cz" -> { v: 2, m: { index: [t, obj | null] } }   block data (chest contents, furnace state); null = deleted
//                (a tombstone, kept so a merge knows the data was removed). r/2 saved { index: obj }: loads with t = 0.
//   "#meta"   -> small world facts (time of day)
// t is ms since 1970 as the editor's clock saw it, plus a small fraction that tells editors apart (see world.js stamp()).
// Without IndexedDB (node, some private tabs) everything stays in memory for the page's life (MEMORY below, shared per save
// name so a reopened store sees the same edits).
const MEMORY = new Map(); // saveName -> Map(key -> stored value)
const DB = 'blockbound';

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function openDB(version, store) {
  return new Promise((res, rej) => {
    const r = version ? indexedDB.open(DB, version) : indexedDB.open(DB);
    r.onupgradeneeded = () => { const db = r.result; if (store && !db.objectStoreNames.contains(store)) db.createObjectStore(store); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
  });
}
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const clone = (o) => (o === null || o === undefined ? o : JSON.parse(JSON.stringify(o)));
const tnum = (t) => (Number.isFinite(t) ? +t : 0);

export async function openStore(saveName = 'world', { memory = false } = {}) {
  const name = 'w:' + saveName;
  const edits = new Map(); // "cx,cz" -> Map(index -> id)
  const times = new Map(); // "cx,cz" -> Map(index -> t)
  const data = new Map(); // "cx,cz" -> Map(index -> plain object)      (live entries only)
  const dataT = new Map(); // "cx,cz" -> Map(index -> t)                 (live entries and tombstones)
  const dirty = new Set();
  let meta = {}, db = null, mode = 'memory', writing = null, closed = false;
  if (!memory && typeof indexedDB !== 'undefined') {
    try {
      db = await timeout(openDB(0, null), 3000);
      if (!db.objectStoreNames.contains(name)) { const v = db.version + 1; db.close(); db = await timeout(openDB(v, name), 3000); }
      db.onversionchange = () => { try { db.close(); } catch { /* gone */ } db = null; }; // another tab adds a save: reopen on next write
      const tx = db.transaction(name, 'readonly'), os = tx.objectStore(name);
      const [keys, vals] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
      keys.forEach((k, i) => load(k, vals[i]));
      mode = 'idb';
    } catch (e) { console.warn('BLOCKBOUND save: IndexedDB unavailable, keeping edits in memory', e && e.message); db = null; }
  }
  if (mode === 'memory') { const m = MEMORY.get(saveName); if (m) for (const [k, v] of m) load(k, v); }

  function sub(map, k) { let m = map.get(k); if (!m) map.set(k, m = new Map()); return m; }
  function load(k, v) {
    if (k === '#meta') { meta = { ...v }; return; }
    if (typeof k !== 'string') return;
    if (k.startsWith('d:')) {
      const ck = k.slice(2), m = new Map(), mt = new Map();
      if (v && v.v === 2 && v.m) { for (const i in v.m) { const [t, o] = v.m[i]; mt.set(+i, tnum(t)); if (o !== null && o !== undefined) m.set(+i, clone(o)); } }
      else if (v) for (const i in v) { m.set(+i, clone(v[i])); mt.set(+i, 0); } // r/2 save
      if (m.size) data.set(ck, m); if (mt.size) dataT.set(ck, mt);
      return;
    }
    const isNew = v && v.v === 2;
    const a = isNew ? (v.e instanceof Uint16Array ? v.e : new Uint16Array(v.e)) : v instanceof Uint16Array ? v : new Uint16Array(v);
    const ta = isNew && v.t ? v.t : null;
    const m = new Map(), mt = new Map();
    for (let i = 0, n = 0; i + 1 < a.length; i += 2, n++) { m.set(a[i], a[i + 1]); mt.set(a[i], ta ? tnum(ta[n]) : 0); }
    edits.set(k, m); times.set(k, mt);
  }
  // the value written for a key (null = delete the key)
  function value(k) {
    if (k === '#meta') return { ...meta };
    if (k.startsWith('d:')) {
      const ck = k.slice(2), mt = dataT.get(ck); if (!mt || !mt.size) return null;
      const m = data.get(ck), o = {};
      for (const [i, t] of mt) { const d = m && m.get(i); o[i] = [t, d === undefined ? null : clone(d)]; }
      return { v: 2, m: o };
    }
    const m = edits.get(k); if (!m || !m.size) return null;
    const mt = times.get(k), e = new Uint16Array(m.size * 2), t = new Float64Array(m.size); let i = 0, n = 0;
    for (const [idx, id] of m) { e[i++] = idx; e[i++] = id; t[n++] = (mt && mt.get(idx)) || 0; }
    return { v: 2, e, t };
  }

  async function reopen() { db = await timeout(openDB(0, null), 3000); if (!db.objectStoreNames.contains(name)) { const v = db.version + 1; db.close(); db = await timeout(openDB(v, name), 3000); } }
  async function flush() {
    if (writing) await writing; // one write at a time, in order
    if (!dirty.size || closed) return;
    const keys = [...dirty]; dirty.clear();
    if (mode === 'memory') { let m = MEMORY.get(saveName); if (!m) MEMORY.set(saveName, m = new Map()); for (const k of keys) { const v = value(k); if (v === null) m.delete(k); else m.set(k, v); } return; }
    writing = (async () => {
      try {
        if (!db) await reopen();
        const tx = db.transaction(name, 'readwrite'), os = tx.objectStore(name);
        for (const k of keys) { const v = value(k); if (v === null) os.delete(k); else os.put(v, k); }
        await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
      } catch (e) { for (const k of keys) dirty.add(k); console.warn('BLOCKBOUND save failed, will retry', e && e.message); }
    })();
    await writing; writing = null;
  }
  // last write, then let go of the database (world.dispose)
  async function close() { if (closed) return; try { await flush(); } finally { closed = true; if (db) { try { db.close(); } catch { /* gone */ } db = null; } } }

  return {
    get mode() { return mode; },
    // edits for one chunk (Map index -> id) or undefined
    get(cx, cz) { return edits.get(cx + ',' + cz); },
    // Map index -> t for one chunk's edits, or undefined
    times(cx, cz) { return times.get(cx + ',' + cz); },
    // t of one edited cell, or -1 when the cell was never edited (as generated)
    timeOf(cx, cz, index) { const mt = times.get(cx + ',' + cz); const t = mt && mt.get(index); return t === undefined ? -1 : t; },
    record(cx, cz, index, id, t = 0) { const k = cx + ',' + cz; sub(edits, k).set(index, id); sub(times, k).set(index, tnum(t)); dirty.add(k); },
    // block data per cell (index = x + z*16 + y*256 inside chunk cx,cz): a plain JSON-able object, or undefined
    getData(cx, cz, index) { const m = data.get(cx + ',' + cz); return m ? m.get(index) : undefined; },
    // t of a cell's data (or of its removal), -1 when it never had any
    dataTime(cx, cz, index) { const mt = dataT.get(cx + ',' + cz); const t = mt && mt.get(index); return t === undefined ? -1 : t; },
    setData(cx, cz, index, obj, t = 0) { const k = cx + ',' + cz; sub(data, k).set(index, obj); sub(dataT, k).set(index, tnum(t)); dirty.add('d:' + k); },
    // removes a cell's data, keeping a tombstone at time t; -> true if there was data
    // (keep = remember the removal even for a cell that never had data here: a merged removal from another copy)
    deleteData(cx, cz, index, t = 0, keep = false) {
      const k = cx + ',' + cz, m = data.get(k), had = !!(m && m.has(index));
      if (had) { m.delete(index); if (!m.size) data.delete(k); }
      const mt = dataT.get(k); if (!had && !keep && !(mt && mt.has(index))) return false; // nothing there and no history: nothing to remember
      sub(dataT, k).set(index, tnum(t)); dirty.add('d:' + k);
      return had;
    },
    // every stored cell with data: [cx, cz, index, obj] (stations find their furnaces with it)
    *allData() { for (const [k, m] of data) { const [cx, cz] = k.split(',').map(Number); for (const [i, v] of m) yield [cx, cz, i, v]; } },
    // one chunk's data entries including tombstones: [index, t, obj | null]
    *dataEntries(cx, cz) { const k = cx + ',' + cz, mt = dataT.get(k), m = data.get(k); if (mt) for (const [i, t] of mt) { const o = m && m.get(i); yield [i, t, o === undefined ? null : o]; } },
    // every chunk that has edits or data (tombstones too): [[cx, cz], ...]
    chunkKeys() { const s = new Set([...edits.keys(), ...dataT.keys()]); return [...s].map((k) => k.split(',').map(Number)); },
    get meta() { return meta; },
    setMeta(k, v) { meta[k] = v; dirty.add('#meta'); },
    get dirty() { return dirty.size; },
    chunkCount() { return edits.size; },
    editCount() { let n = 0; for (const m of edits.values()) n += m.size; return n; },
    flush, close,
  };
}
export function forgetMemory(saveName) { MEMORY.delete(saveName); }
// tests: put a raw stored value into a memory save (to check that old save formats still load)
export function _memoryPut(saveName, key, value) { let m = MEMORY.get(saveName); if (!m) MEMORY.set(saveName, m = new Map()); m.set(key, value); }
