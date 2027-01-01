// Persistent player settings. Storage can be missing or full (private tabs), so it is only a convenience.
const KEY = 'gutswing.settings.v1';
const DEFAULTS = {
  name: '',              // typed headset username
  mode: 'CASUAL',
  turnMode: 'SNAP',      // SNAP | SMOOTH | OFF
  turnSpeed: 5,          // 0..9
  gore: 'feral',         // goo | bloody | feral
  colorR: 6, colorG: 2, colorB: 1, // 0..9 each
  volume: 6,             // 0..10, how loud it feels; audio.js turns it into gain
  vignette: false,       // comfort only, off by default
  mic: true,             // voice chat: send my microphone (others are always heard unless muted)
  voiceVol: 8,           // 0..10, how loud other players' voices are
  pickMonster: 'choirmaw', // the monster last chosen in the Be the Monster room
  pickMap: '',           // the map last chosen there: 'forest' | 'ward' ('' = the monster's home)
};
const values = { ...DEFAULTS };
const listeners = new Map();

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) {
    if (typeof saved[k] === typeof DEFAULTS[k]) values[k] = saved[k];
  }
  values.volume = Math.max(0, Math.min(10, Math.round(values.volume)));
} catch { /* defaults are fine */ }

export const settings = {
  get(k) { return values[k]; },
  set(k, v) {
    if (values[k] === v) return;
    values[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* not persisted */ }
    const set = listeners.get(k);
    if (set) for (const fn of set) fn(v, k);
  },
  on(k, fn) {
    if (!listeners.has(k)) listeners.set(k, new Set());
    listeners.get(k).add(fn);
    return () => listeners.get(k).delete(fn);
  },
  colorHex() {
    const c = (n) => Math.round((Math.max(0, Math.min(9, n)) / 9) * 255);
    return (c(values.colorR) << 16) | (c(values.colorG) << 8) | c(values.colorB);
  },
};
export default settings;
