// BLOCKBOUND player settings. Storage can be missing or full (private tabs), so it is only a convenience.
const KEY = 'blockbound.settings.v1';
const DEFAULTS = {
  turnMode: 'SNAP',      // SNAP | SMOOTH | OFF (right stick)
  turnSpeed: 5,          // 0..9
  volume: 7,             // 0..10
  viewDistance: 5,       // chunks in each direction (Quest 3: 5, laptop can go higher)
  shadows: true,         // sun shadows near the player
  vignette: false,       // comfort only
  playerScale: 1.8,      // how much bigger than real life the player is: 1.8 makes a crouched ape about 2 blocks tall
  seed: 0,               // world seed, 0 = pick one on first start and keep it
  world: 'world1',       // save slot name of your own world
  colour: '#7a4a2a',     // the player's body, arms and hands (hex); others see it in friends' worlds
  name: '',              // player name others see (auto 'APE####' on first start)
  mic: true,             // send my voice in friends' worlds
  voiceVol: 8,           // 0..10, how loud other players are
};
const values = { ...DEFAULTS };
const listeners = new Map();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) values[k] = saved[k];
} catch { /* defaults are fine */ }

export const settings = {
  get(k) { return values[k]; },
  set(k, v) {
    if (values[k] === v) return;
    values[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* not persisted */ }
    const set = listeners.get(k); if (set) for (const fn of set) fn(v, k);
  },
  on(k, fn) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); return () => listeners.get(k).delete(fn); },
};
export default settings;
