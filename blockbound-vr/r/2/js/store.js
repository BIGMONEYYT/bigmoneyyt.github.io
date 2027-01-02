// BLOCKBOUND world saves: only the cells players changed, per chunk. IndexedDB database 'blockbound', one object store per
// save name ('w:' + saveName), key "cx,cz" -> Uint16Array [index, id, index, id, ...] (index = x + z*16 + y*256).
// A '#meta' key keeps small world facts (time of day). Block data (chest contents, furnace state) lives under
// 'd:cx,cz' -> { index: plain object } next to the edits, and only for cells that have some. Without IndexedDB (node, some private tabs) it keeps everything in
// memory for the page's life (MEMORY below, shared per save name so a reopened store sees the same edits).
const MEMORY = new Map(); // saveName -> Map(key -> Uint16Array | object)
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

export async function openStore(saveName = 'world', { memory = false } = {}) {
  const name = 'w:' + saveName;
  const edits = new Map(); // "cx,cz" -> Map(index -> id)
  const dirty = new Set();
  const data = new Map(); // "cx,cz" -> Map(index -> plain object)
  let meta = {}, db = null, mode = 'memory', writing = null;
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

  function load(k, v) {
    if (k === '#meta') { meta = { ...v }; return; }
    if (typeof k === 'string' && k.startsWith('d:')) { const m = new Map(); for (const i in v) m.set(+i, JSON.parse(JSON.stringify(v[i]))); if (m.size) data.set(k.slice(2), m); return; }
    const a = v instanceof Uint16Array ? v : new Uint16Array(v), m = new Map();
    for (let i = 0; i + 1 < a.length; i += 2) m.set(a[i], a[i + 1]);
    edits.set(k, m);
  }
  // the value written for a key (null = delete the key)
  function value(k) {
    if (k === '#meta') return { ...meta };
    if (k.startsWith('d:')) { const m = data.get(k.slice(2)); if (!m || !m.size) return null; const o = {}; for (const [i, v] of m) o[i] = JSON.parse(JSON.stringify(v)); return o; }
    return pack(edits.get(k));
  }
  function pack(m) { const a = new Uint16Array(m.size * 2); let i = 0; for (const [k, v] of m) { a[i++] = k; a[i++] = v; } return a; }

  async function reopen() { db = await timeout(openDB(0, null), 3000); if (!db.objectStoreNames.contains(name)) { const v = db.version + 1; db.close(); db = await timeout(openDB(v, name), 3000); } }
  async function flush() {
    if (writing) await writing; // one write at a time, in order
    if (!dirty.size) return;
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
  return {
    mode,
    // edits for one chunk (Map index -> id) or undefined
    get(cx, cz) { return edits.get(cx + ',' + cz); },
    record(cx, cz, index, id) { const k = cx + ',' + cz; let m = edits.get(k); if (!m) edits.set(k, m = new Map()); m.set(index, id); dirty.add(k); },
    // block data per cell (index = x + z*16 + y*256 inside chunk cx,cz): a plain JSON-able object, or undefined
    getData(cx, cz, index) { const m = data.get(cx + ',' + cz); return m ? m.get(index) : undefined; },
    setData(cx, cz, index, obj) { const k = cx + ',' + cz; let m = data.get(k); if (!m) data.set(k, m = new Map()); m.set(index, obj); dirty.add('d:' + k); },
    deleteData(cx, cz, index) { const k = cx + ',' + cz, m = data.get(k); if (!m || !m.has(index)) return false; m.delete(index); if (!m.size) data.delete(k); dirty.add('d:' + k); return true; },
    // every stored cell: [cx, cz, index, obj] (stations find their furnaces with it)
    *allData() { for (const [k, m] of data) { const [cx, cz] = k.split(',').map(Number); for (const [i, v] of m) yield [cx, cz, i, v]; } },
    get meta() { return meta; },
    setMeta(k, v) { meta[k] = v; dirty.add('#meta'); },
    get dirty() { return dirty.size; },
    chunkCount() { return edits.size; },
    flush,
  };
}
export function forgetMemory(saveName) { MEMORY.delete(saveName); }
