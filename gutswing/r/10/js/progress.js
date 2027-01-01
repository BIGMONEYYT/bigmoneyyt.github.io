// Be the Monster levels: XP from rounds, levels from XP, monsters from levels. Kept on this headset only.
// Everything that can be tuned is in LEVELS. Saved as the total XP, so changing the table later moves everybody's
// level along with it and nobody loses what they earned.
const KEY = 'gutswing.progress.v1', MAX_LEVEL = 99, MAX_GIFT = 500;

export const LEVELS = {
  xpPerLevel: (lvl) => 100 + 25 * (lvl - 1),           // XP from level lvl to lvl + 1
  unlock: { choirmaw: 1, knucklewright: 3, tallow: 6 }, // level each monster needs (Bone Guy, Knuckle Guy, Fire Guy)
  // XP a Be the Monster round pays (update 10 modes): the monster side (monsters, or the IMPOSTER) monsterWin / monsterTry,
  // apes apesWin (+ survive if they lived), catch per ape caught, infected for an INFECTION ape that rose and won with the monsters.
  xp: { survive: 60, apesWin: 25, monsterWin: 100, monsterTry: 20, catch: 10, infected: 20 },
};

let total = 0; const fns = new Set();
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (Number.isFinite(s.xp) && s.xp > 0) total = Math.floor(s.xp); } catch { /* a fresh start is fine */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, xp: total })); } catch { /* not kept, still counted this session */ } };

// Level and XP into it, worked out from the total.
function where(xp) {
  let lvl = 1, left = xp;
  while (lvl < MAX_LEVEL) { const need = Math.max(1, Math.round(LEVELS.xpPerLevel(lvl))); if (left < need) return { lvl, have: left, need }; left -= need; lvl++; }
  return { lvl: MAX_LEVEL, have: 0, need: 0 };
}
const needs = (id) => { const n = LEVELS.unlock[id]; return Number.isFinite(n) ? Math.max(1, n) : 1; };
const tell = (why) => { for (const fn of fns) { try { fn(api, why); } catch (e) { console.warn('progress', e); } } };

const api = {
  level: () => where(total).lvl,
  xp: () => total,
  toNext: () => { const w = where(total); return { have: w.have, need: w.need }; }, // need 0 = top level
  needs,
  isUnlocked: (id) => where(total).lvl >= needs(id),
  unlocked: () => Object.keys(LEVELS.unlock).filter((id) => api.isUnlocked(id)),
  // -> { levelUp, level, unlocked: [monster ids that this XP opened] }
  add(xp, why = '') {
    xp = Math.floor(Math.max(0, Math.min(MAX_GIFT, +xp || 0))); const was = where(total).lvl; if (!xp) return { levelUp: false, level: was, unlocked: [] };
    total += xp; save(); const now = where(total).lvl, unlocked = Object.keys(LEVELS.unlock).filter((id) => needs(id) > was && needs(id) <= now);
    tell(why); return { levelUp: now > was, level: now, unlocked };
  },
  on(fn) { fns.add(fn); return () => fns.delete(fn); },
  reset() { total = 0; save(); tell('reset'); }, // for tests and a future settings button
};
export const progress = api;
export default progress;
