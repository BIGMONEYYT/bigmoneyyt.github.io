// BLOCKBOUND health (update 5): the player's 20 points (10 hearts), slow regen, being hurt (red flash round the view,
// knockback, haptics, hurt sound), being DEFEATED (the pack drops where you fell, back at the world's spawn after 3 s with
// full health) and the fighting numbers for hands and tools against night monsters. gameplay.js drives it; the pure parts
// (Health, heartStates, fistDamage, toolDamage, knockVector) are tested in node. Hearts are our own chunky ink-outlined
// heart drawn with curves on the paper HUD (no pixel-grid game heart).
// Update 6: hunger (Hunger: 20 points shown as 10 of our own round loaf icons, saturation, exhaustion from moving,
// swinging, digging and being hurt, health regen only at 18+, starving down to 1 heart, a queasy belly from raw chicken or
// rotten flesh), eating (EAT: hold food at your mouth 1.6 s).
import * as THREE from 'three';
import { ITEMS } from './items.js';

// regenEvery: seconds per point while healing; regenAfter: seconds without a hurt before healing starts;
// respawnAfter: seconds DEFEATED before you are back; knock: metres per second pushed away (x S), up: lift (x S).
export const HEALTH = { max: 20, regenEvery: 4, regenAfter: 8, respawnAfter: 3, knock: 3.2, up: 1.6, knockCap: 6, flash: 0.65 };
// Fighting: knuckles (or a tool's head) faster than minSpeed (x S) through a mob hit it; fullSpeed (x S) is a full-strength
// punch (bare hands 2 instead of 1); radius (x S) of the fist for the hit test; one hit per hand per cooldown seconds;
// laptop: a click hits a mob on the view ray within reach (x S).
export const FIGHT = { minSpeed: 2.5, fullSpeed: 5, radius: 0.15, cooldown: 0.35, reach: 4, teleport: 2 };
// damage by tool kind, tiers wood / stone / iron / glint
export const TOOL_DAMAGE = { blade: [4, 5, 6, 8], axe: [3, 4, 5, 7], pick: [2, 3, 3, 4], shovel: [2, 3, 3, 4], hoe: [1, 1, 1, 1] };

// Damage a swing deals: a tool by its kind and tier, a bare fist 1 (2 at full speed). S = player scale.
export function toolDamage(itemId) {
  const t = ITEMS[itemId]; if (!t || t.kind !== 'tool') return 0;
  const row = TOOL_DAMAGE[t.tool]; if (!row) return 0;
  return row[Math.max(0, Math.min(row.length - 1, (t.tier | 0) - 1))];
}
export function fistDamage(itemId, speed, S = 1) {
  if (!(speed >= FIGHT.minSpeed * S)) return 0;
  const t = toolDamage(itemId); if (t) return t;
  return speed >= FIGHT.fullSpeed * S ? 2 : 1;
}

// Which way a hurt pushes you: away from fromPos along the ground, a little up. Velocity change in m/s (x S).
export function knockVector(head, fromPos, S = 1, out = new THREE.Vector3()) {
  out.set(0, 0, 0); if (!head || !fromPos) return out;
  let dx = head.x - fromPos.x, dz = head.z - fromPos.z; const d = Math.hypot(dx, dz);
  if (!(d > 1e-4)) return out.set(0, HEALTH.up * S, 0);
  dx /= d; dz /= d; return out.set(dx * HEALTH.knock * S, HEALTH.up * S, dz * HEALTH.knock * S);
}

// The player's health. update(dt) returns 'regen' when a point comes back and 'respawn' when the DEFEATED wait is over.
export class Health {
  constructor(max = HEALTH.max) { this.max = max; this.hp = max; this.dead = false; this.sinceHurt = 99; this.regenT = 0; this.deadT = 0; this.onChange = new Set(); }
  _changed(what) { for (const fn of this.onChange) { try { fn(this, what); } catch (e) { console.warn('health listener', e); } } }
  get hearts() { return this.hp / 2; }
  // -> { dealt, died }. Nothing happens while defeated or for a non-positive / non-number amount.
  hurt(amount) {
    amount = +amount; if (this.dead || !(amount > 0)) return { dealt: 0, died: false };
    const before = this.hp; this.hp = Math.max(0, this.hp - amount); this.sinceHurt = 0; this.regenT = 0;
    const died = this.hp <= 0; if (died) { this.hp = 0; this.dead = true; this.deadT = 0; }
    this._changed(died ? 'died' : 'hurt');
    return { dealt: before - this.hp, died };
  }
  heal(n = 1) { if (this.dead || !(n > 0) || this.hp >= this.max) return 0; const b = this.hp; this.hp = Math.min(this.max, this.hp + n); this._changed('heal'); return this.hp - b; }
  revive() { this.dead = false; this.hp = this.max; this.deadT = 0; this.sinceHurt = 99; this.regenT = 0; this._changed('revive'); }
  // canRegen: false while hunger is under HUNGER.regenMin (no healing then).
  update(dt, canRegen = true) {
    if (!(dt > 0)) return null;
    if (this.dead) { this.deadT += dt; return this.deadT >= HEALTH.respawnAfter ? 'respawn' : null; }
    this.sinceHurt += dt;
    if (this.hp >= this.max || this.sinceHurt < HEALTH.regenAfter || !canRegen) { this.regenT = 0; return null; }
    this.regenT += dt; if (this.regenT < HEALTH.regenEvery) return null;
    this.regenT -= HEALTH.regenEvery; this.heal(1); return 'regen';
  }
  toJSON() { return { hp: this.hp, dead: this.dead }; }
  // A saved defeat (closed the game while DEFEATED) or junk comes back as full health.
  fromJSON(o) {
    const hp = o && typeof o.hp === 'number' && Number.isFinite(o.hp) ? o.hp : this.max;
    if (!o || o.dead || hp <= 0) { this.revive(); return 'revived'; }
    this.dead = false; this.hp = Math.max(1, Math.min(this.max, Math.round(hp * 2) / 2)); this._changed('load'); return 'ok';
  }
}

// 10 hearts: 2 full, 1 half, 0 empty.
export function heartStates(hp, max = HEALTH.max) {
  const n = Math.ceil(max / 2), out = new Array(n); const h = Math.max(0, Math.min(max, Math.round(hp)));
  for (let i = 0; i < n; i++) out[i] = h >= i * 2 + 2 ? 2 : h === i * 2 + 1 ? 1 : 0;
  return out;
}

// ------------------------------------------------------------------ drawing (canvas 2D)
const INK = '#1d1a16', RED = '#cf3f2e', DARK = '#8e2219', SHINE = '#ffd7b8';
// Our heart: a plump rounded shape with a soft dent, drawn with curves, thick ink rim, a cream shine on the upper left.
function heartPath(g, cx, cy, s) {
  const w = s * 0.5, top = cy - s * 0.3, bot = cy + s * 0.44;
  g.beginPath();
  g.moveTo(cx, top + s * 0.1);
  g.bezierCurveTo(cx - s * 0.1, top - s * 0.18, cx - w * 1.05, top - s * 0.12, cx - w, top + s * 0.18);
  g.bezierCurveTo(cx - w * 0.95, top + s * 0.44, cx - s * 0.2, bot - s * 0.18, cx, bot);
  g.bezierCurveTo(cx + s * 0.2, bot - s * 0.18, cx + w * 0.95, top + s * 0.44, cx + w, top + s * 0.18);
  g.bezierCurveTo(cx + w * 1.05, top - s * 0.12, cx + s * 0.1, top - s * 0.18, cx, top + s * 0.1);
  g.closePath();
}
// state 2 full, 1 half (left half filled), 0 empty. glow: a gold rim (just hurt / healed).
export function drawHeart(g, cx, cy, s, state, { glow = false } = {}) {
  g.save();
  heartPath(g, cx, cy, s); g.fillStyle = 'rgba(29,26,22,.55)'; g.fill();
  if (state > 0) {
    g.save(); heartPath(g, cx, cy, s); g.clip();
    if (state === 1) { g.beginPath(); g.rect(cx - s, cy - s, s, s * 2); g.clip(); }
    g.fillStyle = RED; g.fillRect(cx - s, cy - s, s * 2, s * 2);
    g.fillStyle = DARK; g.fillRect(cx - s, cy + s * 0.18, s * 2, s); // deeper bottom
    g.fillStyle = SHINE; g.globalAlpha = 0.85; g.beginPath(); g.ellipse ? g.ellipse(cx - s * 0.24, cy - s * 0.16, s * 0.11, s * 0.07, -0.6, 0, Math.PI * 2) : g.rect(cx - s * 0.32, cy - s * 0.2, s * 0.14, s * 0.08); g.fill();
    g.restore();
  }
  heartPath(g, cx, cy, s); g.lineWidth = Math.max(2, s * 0.11); g.lineJoin = 'round'; g.strokeStyle = glow ? '#e7b43c' : INK; g.stroke();
  g.restore();
}
// A row of hearts across a w x h strip at x, y.
export function drawHearts(g, x, y, w, h, hp, max = HEALTH.max, { glow = false, low = 0 } = {}) {
  const st = heartStates(hp, max), n = st.length, cell = Math.min(w / n, h * 1.1), s = cell * 0.86, x0 = x + (w - cell * n) / 2 + cell / 2;
  for (let i = 0; i < n; i++) { const wob = low && st[i] ? Math.sin(low * 9 + i * 1.7) * s * 0.05 : 0; drawHeart(g, x0 + i * cell, y + h / 2 + wob, s, st[i], { glow }); }
}

// ------------------------------------------------------------------ hunger (update 6)
// Standard rules, simplified: every `per` exhaustion takes 1 saturation, or 1 food point once saturation is gone. Healing
// happens only at regenMin+ and costs healCost exhaustion. At 0 food you lose 1 health every starveEvery seconds down to
// starveFloor (1 heart). Exhaustion: move per metre walked (metres / S: the player's own steps), sprint per metre when faster
// than sprintSpeed (m/s / S), swim per metre in water, swing per hit on a mob or animal, dig per block broken, hurt per hurt.
export const HUNGER = {
  max: 20, satStart: 5, per: 4, regenMin: 18, healCost: 6, starveEvery: 4, starveFloor: 2,
  move: 0.02, sprint: 0.06, sprintSpeed: 3.5, swim: 0.015, swing: 0.1, dig: 0.005, hurt: 0.1,
  queasyTime: 30, queasyRate: 0.1, teleport: 3,
};
// Eating: the food in the right hand held this close to the mouth (x S), for this long.
export const EAT = { time: 1.6, mouth: 0.25, below: 0.02, grace: 0.2, munchEvery: 0.22, crumbEvery: 0.12, laptopHold: true };
export class Hunger {
  constructor() { this.onChange = new Set(); this.reset(); }
  _changed(what) { for (const fn of this.onChange) { try { fn(this, what); } catch (e) { console.warn('hunger listener', e); } } }
  reset() { this.food = HUNGER.max; this.sat = HUNGER.satStart; this.exh = 0; this.starveT = 0; this.queasyT = 0; this._changed('reset'); }
  get max() { return HUNGER.max; }
  get queasy() { return this.queasyT > 0; }
  get canEat() { return this.food < HUNGER.max; }
  get canRegen() { return this.food >= HUNGER.regenMin; }
  // adds exhaustion; -> food points lost by it
  exhaust(x) {
    x = +x; if (!(x > 0) || !Number.isFinite(x)) return 0;
    this.exh += x; let lost = 0, changed = false;
    while (this.exh >= HUNGER.per) {
      this.exh -= HUNGER.per;
      if (this.sat > 0) { this.sat = Math.max(0, this.sat - 1); changed = true; } else if (this.food > 0) { this.food--; lost++; changed = true; }
    }
    if (lost) this._changed('drain'); else if (changed) this._changed('sat');
    return lost;
  }
  // eating: food points and saturation (saturation never above the food level). -> points gained
  eat(food, sat = 0, queasyChance = 0, rand = Math.random) {
    const before = this.food; this.food = Math.min(HUNGER.max, this.food + Math.max(0, food | 0));
    this.sat = Math.min(this.food, this.sat + Math.max(0, +sat || 0));
    if (queasyChance > 0 && rand() < queasyChance) this.queasyT = HUNGER.queasyTime;
    this._changed('eat'); return this.food - before;
  }
  cure() { if (this.queasyT > 0) { this.queasyT = 0; this._changed('cure'); } }
  // -> 'starve' when starving should cost a health point now
  update(dt) {
    if (!(dt > 0)) return null;
    if (this.queasyT > 0) { this.queasyT = Math.max(0, this.queasyT - dt); this.exhaust(HUNGER.queasyRate * dt); if (this.queasyT === 0) this._changed('cure'); }
    if (this.food > 0) { this.starveT = 0; return null; }
    this.starveT += dt; if (this.starveT < HUNGER.starveEvery) return null;
    this.starveT -= HUNGER.starveEvery; return 'starve';
  }
  toJSON() { return { food: this.food, sat: Math.round(this.sat * 100) / 100, exh: Math.round(this.exh * 1000) / 1000, queasy: Math.round(this.queasyT) }; }
  fromJSON(o) {
    if (!o || typeof o !== 'object') { this.reset(); return 'reset'; }
    const n = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    this.food = Math.round(n(o.food, 0, HUNGER.max, HUNGER.max)); this.sat = n(o.sat, 0, this.food, Math.min(this.food, HUNGER.satStart));
    this.exh = n(o.exh, 0, HUNGER.per, 0); this.queasyT = n(o.queasy, 0, HUNGER.queasyTime, 0); this.starveT = 0; this._changed('load'); return 'ok';
  }
}
// 10 food icons: 2 full, 1 half, 0 empty.
export const foodStates = (food, max = HUNGER.max) => heartStates(food, max);

// Our food icon: a plump round loaf with two cream score marks, ink rim; queasy turns it a sickly olive.
function loafPath(g, cx, cy, s) { g.beginPath(); if (g.ellipse) g.ellipse(cx, cy + s * 0.04, s * 0.46, s * 0.36, 0, 0, Math.PI * 2); else g.rect(cx - s * 0.46, cy - s * 0.32, s * 0.92, s * 0.72); g.closePath(); }
export function drawFood(g, cx, cy, s, state, { queasy = false, glow = false } = {}) {
  g.save();
  loafPath(g, cx, cy, s); g.fillStyle = 'rgba(29,26,22,.55)'; g.fill();
  if (state > 0) {
    g.save(); loafPath(g, cx, cy, s); g.clip();
    if (state === 1) { g.beginPath(); g.rect(cx - s, cy - s, s, s * 2); g.clip(); }
    g.fillStyle = queasy ? '#8f9a3a' : '#d9a04e'; g.fillRect(cx - s, cy - s, s * 2, s * 2);
    g.fillStyle = queasy ? '#5d6a22' : '#a8692c'; g.fillRect(cx - s, cy + s * 0.16, s * 2, s); // the baked underside
    g.strokeStyle = queasy ? '#d6dc9a' : '#f6dc9c'; g.lineWidth = Math.max(1.5, s * 0.08); g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - s * 0.2, cy - s * 0.16); g.lineTo(cx - s * 0.06, cy + s * 0.02); g.moveTo(cx + s * 0.06, cy - s * 0.2); g.lineTo(cx + s * 0.2, cy - s * 0.02); g.stroke();
    g.restore();
  }
  loafPath(g, cx, cy, s); g.lineWidth = Math.max(2, s * 0.11); g.strokeStyle = glow ? '#e7b43c' : '#1d1a16'; g.stroke();
  g.restore();
}
export function drawFoods(g, x, y, w, h, food, max = HUNGER.max, { queasy = false, glow = false, shake = 0 } = {}) {
  const st = foodStates(food, max), n = st.length, cell = Math.min(w / n, h * 1.1), s = cell * 0.86, x0 = x + (w - cell * n) / 2 + cell / 2;
  for (let i = 0; i < n; i++) { const wob = shake ? Math.sin(shake * 11 + i * 2.3) * s * 0.06 : 0; drawFood(g, x0 + i * cell, y + h / 2 + wob, s, st[i], { queasy, glow }); }
}

// ------------------------------------------------------------------ the red flash round the view
// A small sphere round the eyes (inside main's comfort shell), clear in the middle, warm red towards the edges.
// flash(k) starts a fade; setHold(k) keeps a steady tint (while DEFEATED). Alpha stays well under 0.6.
export function createHurtFx(camera) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { k: { value: 0 }, hold: { value: 0 } },
    vertexShader: 'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 v;uniform float k,hold;void main(){float a=acos(clamp(-normalize(v).z,-1.,1.));' +
      'float e=smoothstep(.45,1.25,a);float m=max(k,hold);vec3 c=mix(vec3(.62,.05,.03),vec3(.2,.02,.02),hold);gl_FragColor=vec4(c,e*m*.55);}',
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 12), mat); mesh.renderOrder = 101; mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'hurtFx';
  if (camera) camera.add(mesh);
  let k = 0, hold = 0, holdTo = 0;
  return {
    mesh,
    flash(amount = 1) { k = Math.max(k, Math.min(1, amount)); },
    setHold(v) { holdTo = Math.max(0, Math.min(1, v)); },
    get level() { return Math.max(k, hold); },
    update(dt) {
      k = Math.max(0, k - dt / HEALTH.flash); hold += (holdTo - hold) * Math.min(1, dt * 3);
      if (hold < 0.005 && holdTo === 0) hold = 0;
      mat.uniforms.k.value = k * k * (3 - 2 * k); mat.uniforms.hold.value = hold; mesh.visible = k > 0.003 || hold > 0.003;
    },
    dispose() { if (mesh.parent) mesh.parent.remove(mesh); mesh.geometry.dispose(); mat.dispose(); },
  };
}
