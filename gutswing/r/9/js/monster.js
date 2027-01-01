// GUTSWING - the three monsters. Same pose-driven body, reach and hands as an ape (see createBody in ape.js), different flesh.
import { loadCharacter, prep, createBody, waxPalette } from './ape.js';
import { MONSTERS } from './monster-list.js';
export { MONSTERS };

const FILE = { choirmaw: 'choir', knucklewright: 'knuckle', tallow: 'tallow' }, A = {};
let loading = null;
export function loadMonster() { return loading ||= Promise.all(Object.entries(FILE).map(([id, f]) => loadCharacter(f).then(a => { A[id] = prep(a); }))); }

const color = id => MONSTERS.find(m => m.id === id).color;
const DEF = {
  // BONE GUY: long neck, spider elbows, fingers that never quite lie flat. The rib doors breathe, and rattle and the jaw chatters when it changes course
  choirmaw: { mats: [{ glow: 2.0, rim: 1.7, fog: .74 }], elbow: 'high', pitch: .16, curl: { i: [1.05, 1.25, .75], m: [1.10, 1.25, .75], r: [1.12, 1.25, .75], t: [.55, .70, .70] }, breath: [.018, 1.5], flex: .09, flexRate: 1.5, rattle: .10 },
  // KNUCKLE GUY: so heavy that nothing sways; one finger that still points. Slow deep heaves lift the back plates; a full grip squeezes the boulder fists and they shake
  knucklewright: { mats: [{ glow: 1.7, rim: 1.35, fog: .78 }], pitch: .05, sway: .45, elbowClear: .10, curl: { i: [1.15, 1.45, .8] }, breath: [.026, 1.05], flex: .30, flexRate: 1.05, clench: 1 },
  // FIRE GUY: lit from inside by its own wick, and now by both hands (monsterfx.js draws the flames and calls setHandFire). Fingers flinch in the heat
  tallow: { mats: [{ glow: 1.35, rim: 1.0, fog: .74, wax: true, palette: waxPalette }], pitch: .09, sway: .8, elbowClear: .165, flame: [0, .225, .020], breath: [.011, 2.7], twitch: .09, handFire: true }
};
for (const id in DEF) Object.assign(DEF[id], { name: id, assets: () => [A[id]], color: color(id), fixed: true, lod: 1.9 });

/** Everything createApe() returns, plus setMouth(0..1). local: true hides the head and shows chest and arms. */
export function createMonsterBody(kind, { local = false } = {}) {
  const d = DEF[kind]; if (!d) throw new Error('unknown monster ' + kind); if (!A[kind]) throw new Error('await loadMonster() first');
  return createBody(d, { local });
}
