// BLOCKBOUND sound: every sound is synthesised here in plain JavaScript at the device's own sample rate (Quest runs 48 kHz),
// into buffers that a small pool of 3D panners plays. No sound files. The AudioContext is made at once (it starts
// suspended, which browsers allow) so the buffers are ready long before the player presses PLAY; unlock() resumes it.
import { settings } from './settings.js';

export const FAMILIES = ['stone', 'dirt', 'grass', 'sand', 'gravel', 'wood', 'leaves', 'snow', 'glass', 'water'];

// ------------------------------------------------------------------ tiny DSP, all on Float32Arrays
export function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function coefs(type, f, q, sr, c) {
  f = Math.max(20, Math.min(f, sr * 0.45)); const w = 2 * Math.PI * f / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2; const a0 = 1 + al;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; } else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  c[0] = b0 / a0; c[1] = b1 / a0; c[2] = b2 / a0; c[3] = 2 * cs / a0; c[4] = -(1 - al) / a0; return c; // y = b.x - a1.y1 - a2.y2
}
const _c = new Float64Array(5);
// Filtered noise with an attack/decay envelope. tint 0 white, 1 pink-ish, 2 brown. f2 sweeps the filter.
function burst(d, sr, R, t0, { f = 1000, f2 = 0, q = 1, type = 'bp', a = 0.002, dur = 0.1, g = 1, tint = 0 }) {
  const i0 = Math.floor(t0 * sr), n = Math.min(d.length - i0, Math.ceil((a + dur) * sr)); if (n <= 0) return;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, l = 0, p0 = 0, p1 = 0, p2 = 0; const tau = dur / 6.9, ratio = f2 ? f2 / f : 1;
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) coefs(type, ratio === 1 ? f : f * Math.pow(ratio, i / n), q, sr, _c);
    let w = R() * 2 - 1;
    if (tint === 2) { l = (l + 0.02 * w) / 1.02; w = l * 3.5; } else if (tint === 1) { p0 = 0.997 * p0 + 0.029 * w; p1 = 0.963 * p1 + 0.096 * w; p2 = 0.57 * p2 + 0.4 * w; w = (p0 + p1 + p2 + w * 0.1) * 0.9; }
    const y = _c[0] * w + _c[1] * x1 + _c[2] * x2 + _c[3] * y1 + _c[4] * y2; x2 = x1; x1 = w; y2 = y1; y1 = y;
    const t = i / sr, e = t < a ? t / a : Math.exp(-(t - a) / tau);
    d[i0 + i] += y * e * g;
  }
}
// A sine whose pitch glides f0 -> f1, decaying: body thumps, blips, chirps.
function tone(d, sr, t0, { f0 = 200, f1 = 0, dur = 0.1, a = 0.002, g = 1, glide = 0.6 }) {
  const i0 = Math.floor(t0 * sr), n = Math.min(d.length - i0, Math.ceil((a + dur) * sr)); if (n <= 0) return;
  f1 = f1 || f0; let ph = 0; const tau = dur / 6.9, gl = Math.max(1e-3, dur * Math.abs(glide)), lin = glide < 0;
  // glide > 0: falls from f0 towards f1 quickly (a thump); glide < 0: a straight sweep over the whole sound (a chirp)
  for (let i = 0; i < n; i++) { const t = i / sr, f = lin ? f0 + (f1 - f0) * Math.min(1, t / (a + dur)) : f1 + (f0 - f1) * Math.exp(-t / gl * 3); ph += 2 * Math.PI * f / sr; const e = t < a ? t / a : Math.exp(-(t - a) / tau); d[i0 + i] += Math.sin(ph) * e * g; }
}
const modes = (d, sr, t0, list, g = 1) => { for (const [f, dur, amp] of list) tone(d, sr, t0, { f0: f * 1.01, f1: f, dur, g: amp * g, glide: 0.2 }); };
const grains = (d, sr, R, t0, dur, n, g, lo, hi, type = 'bp', q = 4) => { for (let i = 0; i < n; i++) burst(d, sr, R, t0 + Math.pow(R(), 1.3) * dur, { f: lo + R() * (hi - lo), q, type, dur: 0.004 + R() * 0.02, g: g * (0.35 + R() * 0.65) }); };
const bubbles = (d, sr, R, t0, dur, n, g, lo = 400, hi = 1500) => { for (let i = 0; i < n; i++) { const f = lo + R() * (hi - lo); tone(d, sr, t0 + Math.pow(R(), 1.5) * dur, { f0: f, f1: f * (1.5 + R()), dur: 0.02 + R() * 0.04, g: g * (0.3 + R() * 0.7), glide: -1 }); } };

// The sound of each material when struck (k = strength 0..1). Slaps, digs, breaks and places are built from this.
function surface(d, sr, R, t, fam, k) {
  switch (fam) {
    case 'stone': tone(d, sr, t, { f0: 170, f1: 82, dur: 0.07, g: 0.7 * k }); burst(d, sr, R, t, { f: 2600, q: 0.8, dur: 0.028, g: 0.55 * k }); modes(d, sr, t, [[910 + R() * 120, 0.05, 0.22], [1690 + R() * 150, 0.03, 0.13]], k); grains(d, sr, R, t + 0.005, 0.05, 4, 0.18 * k, 2500, 5500); break;
    case 'dirt': tone(d, sr, t, { f0: 105, f1: 52, dur: 0.11, g: 0.95 * k }); burst(d, sr, R, t, { f: 520, type: 'lp', q: 0.7, dur: 0.08, g: 0.9 * k, tint: 2 }); grains(d, sr, R, t + 0.01, 0.08, 6, 0.1 * k, 1500, 3500); break;
    case 'grass': tone(d, sr, t, { f0: 110, f1: 55, dur: 0.1, g: 0.7 * k }); burst(d, sr, R, t, { f: 600, type: 'lp', dur: 0.07, g: 0.6 * k, tint: 2 }); burst(d, sr, R, t + 0.004, { f: 3800, type: 'hp', q: 0.6, a: 0.01, dur: 0.13, g: 0.18 * k }); grains(d, sr, R, t, 0.12, 12, 0.12 * k, 2500, 6500); break;
    case 'sand': tone(d, sr, t, { f0: 90, f1: 50, dur: 0.08, g: 0.45 * k }); burst(d, sr, R, t, { f: 3600, q: 0.6, a: 0.012, dur: 0.13, g: 0.4 * k }); grains(d, sr, R, t, 0.14, 16, 0.12 * k, 3000, 7000); break;
    case 'gravel': tone(d, sr, t, { f0: 120, f1: 60, dur: 0.07, g: 0.6 * k }); grains(d, sr, R, t, 0.13, 16, 0.42 * k, 1100, 3400, 'bp', 5); burst(d, sr, R, t, { f: 900, q: 0.8, dur: 0.05, g: 0.3 * k, tint: 1 }); break;
    case 'wood': { const m = 0.92 + R() * 0.16; tone(d, sr, t, { f0: 190, f1: 100, dur: 0.1, g: 0.55 * k }); modes(d, sr, t, [[240 * m, 0.14, 0.55], [517 * m, 0.09, 0.34], [884 * m, 0.055, 0.2], [1410 * m, 0.03, 0.1]], k); burst(d, sr, R, t, { f: 1700, q: 1.5, dur: 0.03, g: 0.2 * k }); break; }
    case 'leaves': burst(d, sr, R, t, { f: 2600, type: 'hp', q: 0.6, a: 0.015, dur: 0.2, g: 0.32 * k }); grains(d, sr, R, t, 0.22, 22, 0.22 * k, 1800, 6500, 'bp', 3); tone(d, sr, t, { f0: 130, f1: 70, dur: 0.06, g: 0.25 * k }); break;
    case 'snow': burst(d, sr, R, t, { f: 1300, type: 'lp', q: 0.7, a: 0.012, dur: 0.12, g: 0.7 * k, tint: 1 }); grains(d, sr, R, t + 0.01, 0.11, 10, 0.2 * k, 700, 2200, 'lp', 1); tone(d, sr, t, { f0: 85, f1: 48, dur: 0.08, g: 0.45 * k }); break;
    case 'glass': { const m = 0.95 + R() * 0.1; burst(d, sr, R, t, { f: 5200, q: 1.2, dur: 0.012, g: 0.6 * k }); modes(d, sr, t, [[2210 * m, 0.26, 0.3], [3390 * m, 0.19, 0.22], [5060 * m, 0.13, 0.13], [7120 * m, 0.07, 0.07]], k); tone(d, sr, t, { f0: 220, f1: 150, dur: 0.05, g: 0.3 * k }); break; }
    case 'water': burst(d, sr, R, t, { f: 1600, f2: 380, q: 0.9, a: 0.004, dur: 0.24, g: 0.75 * k }); burst(d, sr, R, t, { f: 400, type: 'lp', dur: 0.12, g: 0.6 * k, tint: 2 }); bubbles(d, sr, R, t + 0.03, 0.3, 12, 0.13 * k); break;
    default: tone(d, sr, t, { f0: 140, f1: 70, dur: 0.08, g: 0.7 * k }); burst(d, sr, R, t, { f: 1200, dur: 0.05, g: 0.4 * k });
  }
}
// a hand entering water, gently: low-passed brown noise swell, a deep body 'plop', nothing above ~1.2 kHz
function softWater(d, sr, R, t, k) {
  burst(d, sr, R, t, { f: 1500, f2: 600, type: 'lp', q: 0.8, a: 0.01, dur: 0.2, g: 0.6 * k, tint: 1 });
  burst(d, sr, R, t, { f: 600, f2: 300, type: 'lp', q: 0.6, a: 0.012, dur: 0.22, g: 0.7 * k, tint: 2 });
  tone(d, sr, t + 0.004, { f0: 230, f1: 130, dur: 0.08, a: 0.006, g: 0.25 * k });
}
// a palm meeting something: a soft leather pat under the surface's own sound
const pat = (d, sr, R, t, g) => { burst(d, sr, R, t, { f: 1150, q: 0.7, a: 0.003, dur: 0.035, g: g * 0.6 }); burst(d, sr, R, t, { f: 420, q: 1.1, dur: 0.06, g: g * 0.8, tint: 1 }); };

// name -> [seconds, variants, builder(d, sr, R)]
export const DEF = {
  pop: [0.16, 3, (d, sr, R) => { const f = 480 + R() * 80; tone(d, sr, 0, { f0: f, f1: f * 2.3, dur: 0.08, a: 0.004, g: 0.8, glide: -1 }); burst(d, sr, R, 0, { f: 2400, q: 1.5, dur: 0.02, g: 0.25 }); tone(d, sr, 0.045, { f0: f * 2.6, dur: 0.06, g: 0.25 }); }],
  click: [0.08, 3, (d, sr, R) => { burst(d, sr, R, 0, { f: 3200 + R() * 400, q: 2, dur: 0.008, g: 0.7 }); modes(d, sr, 0, [[760, 0.025, 0.4], [1620, 0.015, 0.25]]); tone(d, sr, 0.003, { f0: 240, f1: 170, dur: 0.03, g: 0.4 }); }],
  open: [0.35, 1, (d, sr, R) => { burst(d, sr, R, 0, { f: 700, f2: 1500, q: 0.8, a: 0.03, dur: 0.18, g: 0.5, tint: 1 }); tone(d, sr, 0.02, { f0: 180, f1: 120, dur: 0.12, g: 0.5 }); grains(d, sr, R, 0.02, 0.2, 8, 0.15, 1500, 4000); }],
  close: [0.3, 1, (d, sr, R) => { burst(d, sr, R, 0, { f: 1500, f2: 600, q: 0.8, a: 0.01, dur: 0.14, g: 0.5, tint: 1 }); tone(d, sr, 0.08, { f0: 150, f1: 90, dur: 0.1, g: 0.7 }); }],
  // water (update 2): soft and low. A hand going in is a muffled plop with a couple of deep bubbles; a stroke is a slow,
  // low-passed swish that rises and falls (no bright noise burst, no crackle). Peaks are set low in PEAK below.
  splash: [0.5, 3, (d, sr, R) => { softWater(d, sr, R, 0, 1); bubbles(d, sr, R, 0.06, 0.25, 4, 0.05, 220, 520); }],
  stroke: [0.55, 3, (d, sr, R) => { burst(d, sr, R, 0, { f: 900, f2: 1300, type: 'lp', q: 0.8, a: 0.14, dur: 0.36, g: 1, tint: 1 }); burst(d, sr, R, 0.03, { f: 400, type: 'lp', q: 0.6, a: 0.12, dur: 0.32, g: 0.4, tint: 2 }); }],
};
for (const fam of FAMILIES) {
  DEF['slap_' + fam] = fam === 'water' ? [0.4, 3, (d, sr, R) => { softWater(d, sr, R, 0, 0.8); }] : [0.3, 3, (d, sr, R) => { pat(d, sr, R, 0, 0.7); surface(d, sr, R, 0.002, fam, 0.5); }];
  DEF['dig_' + fam] = [0.35, 3, (d, sr, R) => { surface(d, sr, R, 0, fam, 1); tone(d, sr, 0, { f0: 140, f1: 60, dur: 0.09, g: 0.5 }); }];
  DEF['break_' + fam] = [0.6, 2, (d, sr, R) => { surface(d, sr, R, 0, fam, 1); for (let i = 0; i < 4; i++) surface(d, sr, R, 0.05 + i * 0.06 + R() * 0.03, fam, 0.55 - i * 0.1); grains(d, sr, R, 0.06, 0.4, 14, 0.12, 600, 3000); tone(d, sr, 0, { f0: 120, f1: 45, dur: 0.2, g: 0.6 }); }];
  DEF['place_' + fam] = [0.3, 2, (d, sr, R) => { tone(d, sr, 0, { f0: 150, f1: 70, dur: 0.1, g: 0.8 }); surface(d, sr, R, 0.003, fam, 0.75); }];
}
// ------------------------------------------------------------------ update 5: night monsters, fighting, getting hurt
// A throaty voice: a soft buzz (a smoothed band-limited saw, pitch f0 -> f1 with a slow wobble and a little jitter) through
// vowel formants that glide from `vowel` to `vowel2`, plus breath. growl adds a half-pitch rumble (a wet, tired throat).
function voice(d, sr, R, t0, { f0 = 100, f1 = 80, dur = 1, a = 0.08, g = 1, vib = 4, vibD = 0.03, jitter = 0.01, growl = 0, breath = 0.15, vowel = [[500, 5, 1], [900, 6, 0.5]], vowel2 = null, tail = 0.35 }) {
  const i0 = Math.floor(t0 * sr), n = Math.min(d.length - i0, Math.ceil(dur * sr)); if (n <= 0) return;
  const src = new Float32Array(n); let ph = 0, jit = 0, half = false, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, u = t / dur; if ((i & 127) === 0) jit = (R() * 2 - 1) * jitter;
    const f = (f0 + (f1 - f0) * u) * (1 + vibD * Math.sin(2 * Math.PI * vib * t) + jit), dt = f / sr;
    ph += dt; if (ph >= 1) { ph -= 1; half = !half; } // a band-limited saw (polyBLEP): cheap, soft-edged harmonics
    let s = 2 * ph - 1; if (ph < dt) { const x = ph / dt; s -= x + x - x * x - 1; } else if (ph > 1 - dt) { const x = (ph - 1) / dt; s -= x * x + x + x + 1; }
    lp += (s - lp) * 0.35; s = lp * 1.2;
    if (growl) s *= 1 + growl * Math.sin(Math.PI * (ph + (half ? 1 : 0)));
    const env = Math.min(1, t / a) * Math.min(1, (dur - t) / (dur * tail));
    src[i] = (s * 0.5 + breath * (R() * 2 - 1)) * env * env;
  }
  const c = new Float64Array(5), to = vowel2 || vowel;
  for (let j = 0; j < vowel.length; j++) {
    const [fa, q, amp] = vowel[j], fb = (to[j] || vowel[j])[0]; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 63) === 0) coefs('bp', fa + (fb - fa) * (i / n), q, sr, c);
      const w = src[i], y = c[0] * w + c[1] * x1 + c[2] * x2 + c[3] * y1 + c[4] * y2; x2 = x1; x1 = w; y2 = y1; y1 = y;
      d[i0 + i] += y * amp * g;
    }
  }
}
// a hollow bone knock: short high modes and a dry tick (skeletons)
const clack = (d, sr, R, t, g = 1) => { const m = 0.9 + R() * 0.25; burst(d, sr, R, t, { f: 3400 * m, q: 1.6, dur: 0.007, g: 0.5 * g }); modes(d, sr, t, [[1250 * m, 0.035, 0.45], [2380 * m, 0.022, 0.3], [3650 * m, 0.012, 0.16]], g); tone(d, sr, t, { f0: 420 * m, f1: 300 * m, dur: 0.02, g: 0.2 * g }); };
// a soft body blow: a low thump and a muffled slap
const thump = (d, sr, R, t, g = 1) => { tone(d, sr, t, { f0: 135, f1: 58, dur: 0.1, g: 1 * g }); burst(d, sr, R, t, { f: 650, type: 'lp', q: 0.7, dur: 0.07, g: 0.8 * g, tint: 2 }); burst(d, sr, R, t, { f: 1100, q: 0.8, a: 0.002, dur: 0.03, g: 0.35 * g }); };
Object.assign(DEF, {
  zombie_groan: [1.5, 3, (d, sr, R) => { const p = 0.85 + R() * 0.3; voice(d, sr, R, 0, { f0: 92 * p, f1: 74 * p, dur: 1.35, a: 0.25, vib: 2.6 + R(), vibD: 0.05, jitter: 0.02, growl: 0.45, breath: 0.22, vowel: [[430, 5, 1], [820, 6, 0.55], [2300, 8, 0.08]], vowel2: [[560, 5, 1], [980, 6, 0.5], [2400, 8, 0.06]], tail: 0.5 }); }],
  zombie_hurt: [0.5, 3, (d, sr, R) => { const p = 0.9 + R() * 0.2; voice(d, sr, R, 0.01, { f0: 150 * p, f1: 96 * p, dur: 0.42, a: 0.02, vib: 7, vibD: 0.04, growl: 0.5, breath: 0.3, vowel: [[620, 4, 1], [1150, 5, 0.5]], tail: 0.6 }); thump(d, sr, R, 0, 0.5); }],
  zombie_die: [1.4, 2, (d, sr, R) => { voice(d, sr, R, 0, { f0: 118, f1: 52, dur: 1.15, a: 0.04, vib: 3, vibD: 0.05, growl: 0.55, breath: 0.25, vowel: [[650, 4, 1], [1100, 5, 0.5]], vowel2: [[380, 5, 1], [700, 6, 0.4]], tail: 0.55 }); thump(d, sr, R, 1.0, 0.7); grains(d, sr, R, 1.0, 0.25, 8, 0.08, 800, 2400); }],
  skeleton_rattle: [0.7, 3, (d, sr, R) => { let t = 0.01; for (let i = 0; i < 7; i++) { clack(d, sr, R, t, 0.5 + R() * 0.5); t += 0.035 + R() * 0.06; } }],
  skeleton_hurt: [0.5, 3, (d, sr, R) => { burst(d, sr, R, 0, { f: 4200, q: 1, dur: 0.012, g: 0.6 }); clack(d, sr, R, 0.002, 1); for (let i = 0; i < 4; i++) clack(d, sr, R, 0.05 + i * 0.045 + R() * 0.02, 0.7 - i * 0.12); tone(d, sr, 0.01, { f0: 520, f1: 380, dur: 0.12, g: 0.25, glide: -1 }); }],
  skeleton_die: [1.4, 2, (d, sr, R) => {
    for (const [t0, g0] of [[0, 1], [0.06, 0.8], [0.13, 0.7], [0.21, 0.6]]) { let t = t0, gap = 0.2 + R() * 0.06, g = g0; while (t < 1.25 && g > 0.06) { clack(d, sr, R, t, g); t += gap; gap *= 0.72; g *= 0.8; } }
    tone(d, sr, 0.3, { f0: 200, f1: 110, dur: 0.09, g: 0.5 }); }], // the skull lands
  bow_shoot: [0.5, 3, (d, sr, R) => { const p = 0.95 + R() * 0.1; tone(d, sr, 0, { f0: 236 * p, f1: 200 * p, dur: 0.26, a: 0.001, g: 0.55 }); tone(d, sr, 0, { f0: 470 * p, f1: 400 * p, dur: 0.12, a: 0.001, g: 0.18 }); burst(d, sr, R, 0.005, { f: 700, f2: 2600, q: 1.2, a: 0.012, dur: 0.2, g: 0.45, tint: 1 }); }],
  arrow_hit: [0.45, 3, (d, sr, R) => {
    tone(d, sr, 0, { f0: 280, f1: 125, dur: 0.06, g: 0.8 }); burst(d, sr, R, 0, { f: 950, type: 'lp', dur: 0.04, g: 0.6, tint: 1 }); burst(d, sr, R, 0, { f: 3000, q: 1.5, dur: 0.008, g: 0.35 });
    const i0 = Math.floor(0.01 * sr), n = Math.min(d.length - i0, Math.floor(0.3 * sr)), f = 310 + R() * 40, w = 24 + R() * 6; // the shaft quivering
    for (let i = 0; i < n; i++) { const t = i / sr; d[i0 + i] += Math.sin(2 * Math.PI * f * t) * (0.5 + 0.5 * Math.sin(2 * Math.PI * w * t)) * Math.exp(-t * 13) * 0.22; } }],
  mob_burn: [0.9, 2, (d, sr, R) => { burst(d, sr, R, 0, { f: 3200, type: 'hp', q: 0.6, a: 0.06, dur: 0.75, g: 0.22 }); grains(d, sr, R, 0.02, 0.8, 26, 0.3, 1400, 5200, 'bp', 3); burst(d, sr, R, 0, { f: 320, type: 'lp', a: 0.08, dur: 0.5, g: 0.35, tint: 2 }); }],
  player_hurt: [0.4, 3, (d, sr, R) => { const p = 0.92 + R() * 0.16; voice(d, sr, R, 0.005, { f0: 155 * p, f1: 112 * p, dur: 0.26, a: 0.012, vib: 6, vibD: 0.02, breath: 0.35, vowel: [[660, 4, 1], [1120, 5, 0.45]], tail: 0.6 }); thump(d, sr, R, 0, 0.55); }],
  player_die: [1.3, 1, (d, sr, R) => { voice(d, sr, R, 0, { f0: 165, f1: 82, dur: 0.95, a: 0.03, vib: 4.5, vibD: 0.03, breath: 0.3, vowel: [[640, 4, 1], [1100, 5, 0.45]], vowel2: [[390, 5, 1], [760, 6, 0.4]], tail: 0.5 }); thump(d, sr, R, 0.78, 0.8); grains(d, sr, R, 0.78, 0.3, 10, 0.08, 700, 2500); }],
  punch_mob: [0.3, 3, (d, sr, R) => { thump(d, sr, R, 0, 1); pat(d, sr, R, 0.001, 0.5); }],
});
export const MOB_SOUNDS = ['zombie_groan', 'zombie_hurt', 'zombie_die', 'skeleton_rattle', 'skeleton_hurt', 'skeleton_die', 'bow_shoot', 'arrow_hit', 'mob_burn', 'player_hurt', 'player_die', 'punch_mob'];

// ------------------------------------------------------------------ update 6: farm animals, eating, farming
// Our own voices built from the same throat as the monsters (voice()), pitched up and shaped into gentle calls.
const trem = (d, sr, t0, dur, rate, depth) => { const i0 = Math.floor(t0 * sr), n = Math.min(d.length - i0, Math.ceil(dur * sr)); for (let i = 0; i < n; i++) d[i0 + i] *= 1 - depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * rate * i / sr)); };
const bleat = (d, sr, R, t, { f = 300, dur = 0.8, rate = 7, g = 1, harsh = 0 }) => {
  voice(d, sr, R, t, { f0: f * 1.06, f1: f * 0.9, dur, a: 0.04, vib: rate, vibD: 0.07, jitter: 0.015, growl: harsh, breath: 0.12, vowel: [[720, 5, 1], [1750, 7, 0.55], [2600, 9, 0.18]], vowel2: [[620, 5, 1], [1500, 7, 0.5], [2500, 9, 0.15]], tail: 0.45, g });
  trem(d, sr, t, dur, rate, 0.45);
};
const cluck = (d, sr, R, t, f = 640, g = 1) => { tone(d, sr, t, { f0: f * 1.35, f1: f, dur: 0.05, a: 0.003, g: 0.7 * g, glide: 0.4 }); burst(d, sr, R, t, { f: f * 2.2, q: 3, dur: 0.035, g: 0.35 * g }); tone(d, sr, t + 0.004, { f0: f * 2.7, f1: f * 2, dur: 0.03, g: 0.2 * g }); };
const grunt = (d, sr, R, t, f = 150, dur = 0.16, g = 1) => voice(d, sr, R, t, { f0: f * 1.15, f1: f * 0.9, dur, a: 0.012, vib: 0, vibD: 0, jitter: 0.03, growl: 0.55, breath: 0.2, vowel: [[620, 4, 1], [1250, 3, 0.7], [2500, 6, 0.25]], tail: 0.5, g });
const snip = (d, sr, R, t, g = 1) => { const m = 0.95 + R() * 0.1; burst(d, sr, R, t, { f: 6200 * m, q: 1.4, dur: 0.01, g: 0.6 * g }); modes(d, sr, t, [[3100 * m, 0.05, 0.3], [4700 * m, 0.035, 0.2], [6900 * m, 0.02, 0.12]], g); burst(d, sr, R, t + 0.01, { f: 2400, type: 'hp', q: 0.7, a: 0.004, dur: 0.05, g: 0.25 * g }); };
const chew = (d, sr, R, t, g = 1) => { burst(d, sr, R, t, { f: 900 + R() * 500, type: 'lp', q: 0.8, a: 0.004, dur: 0.06, g: 0.7 * g, tint: 1 }); grains(d, sr, R, t, 0.07, 7, 0.32 * g, 1500, 4200, 'bp', 3); tone(d, sr, t, { f0: 120, f1: 70, dur: 0.05, g: 0.35 * g }); };
Object.assign(DEF, {
  sheep_say: [1.0, 3, (d, sr, R) => { bleat(d, sr, R, 0.01, { f: 290 + R() * 50, dur: 0.75 + R() * 0.15, rate: 6.5 + R() * 1.5 }); }],
  sheep_hurt: [0.45, 3, (d, sr, R) => { bleat(d, sr, R, 0.005, { f: 380 + R() * 40, dur: 0.32, rate: 9 }); thump(d, sr, R, 0, 0.35); }],
  goat_say: [0.8, 3, (d, sr, R) => { bleat(d, sr, R, 0.01, { f: 360 + R() * 70, dur: 0.5 + R() * 0.15, rate: 9 + R() * 2, harsh: 0.25 }); }],
  goat_hurt: [0.45, 3, (d, sr, R) => { bleat(d, sr, R, 0.005, { f: 470, dur: 0.28, rate: 11, harsh: 0.3 }); thump(d, sr, R, 0, 0.35); }],
  cow_say: [1.7, 3, (d, sr, R) => { const p = 0.9 + R() * 0.2; voice(d, sr, R, 0.02, { f0: 118 * p, f1: 92 * p, dur: 1.45, a: 0.18, vib: 3, vibD: 0.025, jitter: 0.01, growl: 0.15, breath: 0.08, vowel: [[330, 5, 1], [760, 6, 0.35], [2300, 9, 0.05]], vowel2: [[560, 5, 1], [1050, 6, 0.45], [2400, 9, 0.06]], tail: 0.4 }); }],
  cow_hurt: [0.6, 3, (d, sr, R) => { const p = 0.95 + R() * 0.1; voice(d, sr, R, 0.005, { f0: 170 * p, f1: 120 * p, dur: 0.45, a: 0.02, vib: 5, vibD: 0.04, growl: 0.25, breath: 0.15, vowel: [[600, 5, 1], [1100, 6, 0.45]], tail: 0.5 }); thump(d, sr, R, 0, 0.5); }],
  pig_say: [0.6, 3, (d, sr, R) => { const p = 0.9 + R() * 0.2, n = 2 + (R() * 2 | 0); for (let i = 0; i < n; i++) grunt(d, sr, R, 0.01 + i * (0.15 + R() * 0.05), 150 * p * (1 + (R() - 0.5) * 0.15), 0.12 + R() * 0.05, 1 - i * 0.15); }],
  pig_hurt: [0.5, 3, (d, sr, R) => { voice(d, sr, R, 0.005, { f0: 520, f1: 360, dur: 0.38, a: 0.01, vib: 8, vibD: 0.05, growl: 0.35, breath: 0.2, vowel: [[900, 4, 1], [1900, 4, 0.6]], tail: 0.5 }); thump(d, sr, R, 0, 0.4); }],
  chicken_say: [0.7, 3, (d, sr, R) => { let t = 0.01; const f = 600 + R() * 120, n = 3 + (R() * 3 | 0); for (let i = 0; i < n; i++) { cluck(d, sr, R, t, f * (1 + (R() - 0.5) * 0.12), 0.85 - i * 0.08); t += 0.07 + R() * 0.06; } }],
  chicken_hurt: [0.45, 3, (d, sr, R) => { tone(d, sr, 0.005, { f0: 1300, f1: 900, dur: 0.16, a: 0.004, g: 0.5, glide: -1 }); cluck(d, sr, R, 0.02, 820, 1); cluck(d, sr, R, 0.1, 760, 0.7); burst(d, sr, R, 0.02, { f: 3000, type: 'hp', a: 0.01, dur: 0.2, g: 0.15 }); }],
  rabbit_say: [0.35, 3, (d, sr, R) => { burst(d, sr, R, 0, { f: 2600, type: 'hp', q: 0.8, a: 0.01, dur: 0.05, g: 0.2 }); burst(d, sr, R, 0.09, { f: 2400, type: 'hp', q: 0.8, a: 0.01, dur: 0.05, g: 0.16 }); tone(d, sr, 0.17, { f0: 1500 + R() * 300, f1: 1900, dur: 0.06, a: 0.006, g: 0.22, glide: -1 }); }],
  rabbit_hurt: [0.35, 3, (d, sr, R) => { tone(d, sr, 0.005, { f0: 1900, f1: 1300, dur: 0.14, a: 0.004, g: 0.45, glide: -1 }); thump(d, sr, R, 0, 0.25); }],
  animal_die: [0.6, 2, (d, sr, R) => { thump(d, sr, R, 0.02, 0.8); burst(d, sr, R, 0.02, { f: 900, f2: 300, type: 'lp', a: 0.02, dur: 0.35, g: 0.5, tint: 1 }); grains(d, sr, R, 0.05, 0.3, 10, 0.08, 900, 2600); }],
  eat_munch: [0.3, 4, (d, sr, R) => { chew(d, sr, R, 0.005, 1); if (R() < 0.6) chew(d, sr, R, 0.11 + R() * 0.05, 0.6); }],
  burp: [0.5, 2, (d, sr, R) => { voice(d, sr, R, 0.01, { f0: 96, f1: 78, dur: 0.36, a: 0.02, vib: 14, vibD: 0.06, jitter: 0.04, growl: 0.7, breath: 0.15, vowel: [[420, 4, 1], [800, 5, 0.4]], tail: 0.6 }); }],
  drink_gulp: [0.5, 3, (d, sr, R) => { for (let i = 0; i < 2; i++) { const t = 0.01 + i * 0.19; tone(d, sr, t, { f0: 180, f1: 320, dur: 0.07, a: 0.008, g: 0.55, glide: -1 }); burst(d, sr, R, t, { f: 500, type: 'lp', a: 0.01, dur: 0.08, g: 0.45, tint: 2 }); bubbles(d, sr, R, t + 0.04, 0.08, 2, 0.08, 250, 500); } }],
  shear: [0.4, 3, (d, sr, R) => { snip(d, sr, R, 0.005, 1); snip(d, sr, R, 0.13 + R() * 0.04, 0.8); burst(d, sr, R, 0.02, { f: 2600, type: 'hp', q: 0.6, a: 0.02, dur: 0.25, g: 0.18 }); }],
  milk: [0.8, 2, (d, sr, R) => { burst(d, sr, R, 0, { f: 700, f2: 1400, type: 'lp', q: 0.8, a: 0.05, dur: 0.6, g: 0.6, tint: 1 }); bubbles(d, sr, R, 0.05, 0.6, 12, 0.1, 300, 900); tone(d, sr, 0, { f0: 300, f1: 180, dur: 0.08, g: 0.3 }); }],
  egg_pop: [0.3, 2, (d, sr, R) => { tone(d, sr, 0, { f0: 260, f1: 520, dur: 0.09, a: 0.005, g: 0.7, glide: -1 }); burst(d, sr, R, 0, { f: 700, type: 'lp', dur: 0.05, g: 0.4, tint: 2 }); }],
  egg_splat: [0.35, 3, (d, sr, R) => { burst(d, sr, R, 0, { f: 3600, q: 1.2, dur: 0.01, g: 0.5 }); modes(d, sr, 0, [[1800, 0.02, 0.2], [2900, 0.015, 0.12]]); burst(d, sr, R, 0.01, { f: 1200, f2: 400, type: 'lp', q: 0.7, a: 0.005, dur: 0.12, g: 0.7, tint: 1 }); bubbles(d, sr, R, 0.02, 0.1, 4, 0.06, 500, 1200); }],
  hoe_till: [0.45, 3, (d, sr, R) => { surface(d, sr, R, 0, 'dirt', 1); burst(d, sr, R, 0.02, { f: 1400, f2: 700, q: 0.9, a: 0.02, dur: 0.22, g: 0.45, tint: 1 }); grains(d, sr, R, 0.03, 0.25, 14, 0.15, 1200, 3600); }],
  plant: [0.3, 3, (d, sr, R) => { surface(d, sr, R, 0, 'grass', 0.6); tone(d, sr, 0, { f0: 120, f1: 60, dur: 0.07, g: 0.35 }); }],
});
export const ANIMAL_SOUNDS = ['sheep_say', 'sheep_hurt', 'goat_say', 'goat_hurt', 'cow_say', 'cow_hurt', 'pig_say', 'pig_hurt', 'chicken_say', 'chicken_hurt', 'rabbit_say', 'rabbit_hurt', 'animal_die'];
export const FARM_SOUNDS = ['eat_munch', 'burp', 'drink_gulp', 'shear', 'milk', 'egg_pop', 'egg_splat', 'hoe_till', 'plant'];
// seamless loops: name -> [seconds, builder(d, sr, R, len)]; the tail past len is cross-faded over the head
export const LOOPS = {
  wind: [7, (d, sr, R) => {
    const n = d.length; let x1 = 0, x2 = 0, y1 = 0, y2 = 0, p0 = 0, p1 = 0, p2 = 0; const c = new Float64Array(5), ph = R() * 6;
    for (let i = 0; i < n; i++) {
      const t = i / sr; if ((i & 63) === 0) coefs('bp', 420 + 260 * Math.sin(t * 0.9 + ph) + 160 * Math.sin(t * 2.3), 0.9, sr, c);
      const w = R() * 2 - 1; p0 = 0.997 * p0 + 0.029 * w; p1 = 0.963 * p1 + 0.096 * w; p2 = 0.57 * p2 + 0.4 * w; const s = p0 + p1 + p2;
      const y = c[0] * s + c[1] * x1 + c[2] * x2 + c[3] * y1 + c[4] * y2; x2 = x1; x1 = s; y2 = y1; y1 = y;
      d[i] = y * (0.55 + 0.3 * Math.sin(t * 1.3 + ph) + 0.15 * Math.sin(t * 3.7));
    } }],
  birds: [10, (d, sr, R) => {
    let t = 0.2 + R(); const T = d.length / sr - 0.6;
    while (t < T) { // a bird calls a few notes, then rests
      const base = 2300 + R() * 2200, notes = 2 + (R() * 4 | 0), kind = R();
      for (let k = 0; k < notes; k++) { const f = base * (0.85 + R() * 0.35); tone(d, sr, t, kind < 0.5 ? { f0: f, f1: f * 1.35, dur: 0.07, a: 0.01, g: 0.35, glide: -1 } : { f0: f * 1.3, f1: f * 0.8, dur: 0.09, a: 0.008, g: 0.3, glide: 0.5 }); t += 0.09 + R() * 0.07; }
      t += 0.7 + R() * 1.8;
    } }],
  crickets: [5, (d, sr, R) => {
    for (const [f, rate, gap, g] of [[4550, 38, 0.62, 0.3], [4980, 44, 0.9, 0.2], [4200, 31, 1.3, 0.14]]) {
      let t = R() * gap; const T = d.length / sr - 0.3;
      while (t < T) { const pulses = 4 + (R() * 3 | 0); for (let k = 0; k < pulses; k++) tone(d, sr, t + k / rate, { f0: f, dur: 0.012, a: 0.002, g }); t += gap * (0.85 + R() * 0.3); }
    } }],
  waves: [11, (d, sr, R) => {
    const n = d.length; let l = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0; const c = new Float64Array(5), swell = [R() * 6, 4.6 + R()];
    for (let i = 0; i < n; i++) {
      const t = i / sr, u = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / swell[1] + swell[0]), crest = Math.pow(u, 3);
      if ((i & 63) === 0) coefs('lp', 380 + 1800 * crest, 0.7, sr, c);
      const w = R() * 2 - 1; l = (l + 0.02 * w) / 1.02; const s = l * 3 + w * 0.15 * crest;
      const y = c[0] * s + c[1] * x1 + c[2] * x2 + c[3] * y1 + c[4] * y2; x2 = x1; x1 = s; y2 = y1; y1 = y;
      d[i] = y * (0.25 + 0.75 * u);
    } }],
  drips: [7, (d, sr, R) => {
    let t = 0.3 + R() * 0.5; const T = d.length / sr - 0.5;
    while (t < T) { const f = 900 + R() * 1100, g = 0.2 + R() * 0.4; for (let e = 0; e < 4; e++) tone(d, sr, t + e * 0.11, { f0: f, f1: f * 1.7, dur: 0.045, a: 0.001, g: g * Math.pow(0.42, e), glide: -1 }); t += 0.5 + R() * 1.4; }
    burst(d, sr, R, 0, { f: 300, type: 'lp', a: 1, dur: d.length / sr, g: 0.02, tint: 2 }); }],
  underwater: [5, (d, sr, R) => { const n = d.length; let l = 0; for (let i = 0; i < n; i++) { const w = R() * 2 - 1; l = (l + 0.015 * w) / 1.015; d[i] = l * 4 * (0.8 + 0.2 * Math.sin(i / sr * 1.7)); } bubbles(d, sr, R, 0.2, n / sr - 0.5, 10, 0.05, 200, 600); }],
};
export const SOUND_NAMES = [...Object.keys(DEF), ...Object.keys(LOOPS)];
const PEAK = { click: 0.45, pop: 0.6, splash: 0.34, stroke: 0.26, slap_water: 0.3,
  zombie_groan: 0.4, zombie_hurt: 0.42, zombie_die: 0.44, skeleton_rattle: 0.36, skeleton_hurt: 0.4, skeleton_die: 0.4, bow_shoot: 0.38, arrow_hit: 0.4, mob_burn: 0.28, player_hurt: 0.5, player_die: 0.5, punch_mob: 0.55,
  sheep_say: 0.32, sheep_hurt: 0.36, goat_say: 0.32, goat_hurt: 0.36, cow_say: 0.36, cow_hurt: 0.38, pig_say: 0.34, pig_hurt: 0.36, chicken_say: 0.3, chicken_hurt: 0.34, rabbit_say: 0.22, rabbit_hurt: 0.3, animal_die: 0.4,
  eat_munch: 0.42, burp: 0.38, drink_gulp: 0.4, shear: 0.38, milk: 0.36, egg_pop: 0.4, egg_splat: 0.4, hoe_till: 0.5, plant: 0.45 };

// Renders one sound's variants (or a loop) at sample rate sr. Pure: node tests call it directly.
export function render(name, sr, seed = 1) {
  const R = rng(seed * 9973 + name.length * 131 + name.charCodeAt(0));
  if (LOOPS[name]) {
    const [sec, fn] = LOOPS[name], L = Math.round(sec * sr), X = Math.round(0.6 * sr), d = new Float32Array(L + X); fn(d, sr, R, L);
    const out = new Float32Array(L); out.set(d.subarray(0, L));
    for (let i = 0; i < X; i++) { const a = i / X; out[i] = d[i] * Math.sqrt(a) + d[L + i] * Math.sqrt(1 - a); }
    return [normalise(out, 0.5)];
  }
  const def = DEF[name]; if (!def) return [];
  const [sec, variants, fn] = def, out = [];
  for (let v = 0; v < variants; v++) { const d = new Float32Array(Math.ceil(sec * sr)); fn(d, sr, R); const f = Math.min(d.length >> 2, Math.round(0.01 * sr)); for (let j = 0; j < f; j++) d[d.length - 1 - j] *= j / f; out.push(normalise(d, PEAK[name] || 0.7)); }
  return out;
}
function normalise(d, peak) { let p = 0; for (let i = 0; i < d.length; i++) { if (d[i] !== d[i]) d[i] = 0; const a = Math.abs(d[i]); if (a > p) p = a; } const g = p > 0 ? peak / p : 0; for (let i = 0; i < d.length; i++) d[i] *= g; return d; }
export const volumeGain = (v) => { v = Math.max(0, Math.min(10, +v || 0)); return v <= 0 ? 0 : Math.pow(v / 10, 1.7) * 1.3; };

// first-heard sounds first, long loops last
const ORDER = [...FAMILIES.map((f) => 'slap_' + f), 'click', 'pop', ...FAMILIES.map((f) => 'dig_' + f), ...FAMILIES.map((f) => 'break_' + f), ...FAMILIES.map((f) => 'place_' + f), 'splash', 'stroke', 'open', 'close', 'punch_mob', 'player_hurt', 'zombie_groan', 'zombie_hurt', 'skeleton_rattle', 'skeleton_hurt', 'arrow_hit', 'bow_shoot', 'zombie_die', 'skeleton_die', 'mob_burn', 'player_die', 'eat_munch', 'shear', 'hoe_till', 'plant', 'sheep_say', 'cow_say', 'pig_say', 'chicken_say', 'goat_say', 'rabbit_say', 'sheep_hurt', 'cow_hurt', 'pig_hurt', 'chicken_hurt', 'goat_hurt', 'rabbit_hurt', 'animal_die', 'burp', 'drink_gulp', 'milk', 'egg_pop', 'egg_splat', 'wind', 'birds', 'crickets', 'waves', 'drips', 'underwater'];

export function createAudio() {
  let ctx = null, out = null, dry = null, vol = volumeGain(settings.get('volume') ?? 7), cam = null, turn = 0, queueT = 0;
  const bufs = new Map(), lastPlay = new Map(), pool = [], loops = new Set(), queue = ORDER.slice();
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  try { if (AC) ctx = new AC({ latencyHint: 'interactive' }); } catch { ctx = null; }
  if (ctx) {
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    out = ctx.createGain(); out.gain.value = vol; dry = ctx.createGain(); dry.connect(comp); comp.connect(out); out.connect(ctx.destination);
    for (let i = 0; i < 14; i++) {
      const p = ctx.createPanner(); p.panningModel = i < 6 ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 1.2; p.maxDistance = 50; p.rolloffFactor = 1.2;
      const g = ctx.createGain(); g.connect(p); p.connect(dry); pool.push({ p, g, src: null, until: 0 });
    }
    // render the rest a sound at a time, so loading never stalls a frame for long
    const next = () => { if (!queue.length) return; const n = queue.shift(); if (!bufs.has(n)) buffers(n); queueT = setTimeout(next, 25); };
    queueT = setTimeout(next, 50);
  }
  try { settings.on && settings.on('volume', (v) => setVolume(v)); } catch { /* fine */ }

  function buffers(name) {
    let b = bufs.get(name); if (b) return b;
    const sr = ctx.sampleRate; b = render(name, sr, 7).map((d) => { const a = ctx.createBuffer(1, d.length, sr); a.copyToChannel ? a.copyToChannel(d, 0) : a.getChannelData(0).set(d); return a; });
    bufs.set(name, b); return b;
  }
  const place = (p, v) => { if (p.positionX) { p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; } else p.setPosition(v.x, v.y, v.z); };

  function play(name, o = {}) {
    if (!ctx || ctx.state !== 'running' || (!DEF[name] && !LOOPS[name])) return;
    const gain = o.gain ?? 1; if (gain < 0.01) return;
    const t = ctx.currentTime, lp = lastPlay.get(name); if (lp !== undefined && t - lp < 0.015) return; lastPlay.set(name, t);
    const b = buffers(name); if (!b.length) return;
    const s = ctx.createBufferSource(); s.buffer = b[(turn++ + (Math.random() * b.length | 0)) % b.length];
    s.playbackRate.value = (o.rate ?? 1) * (0.95 + Math.random() * 0.1); const g = Math.min(2, gain) * (0.92 + Math.random() * 0.1);
    if (o.pos) {
      let v = null; for (const q of pool) if (q.until <= t) { v = q; break; }
      if (!v) { v = pool[0]; for (const q of pool) if (q.until < v.until) v = q; }
      if (v.src) { try { v.src.stop(); } catch { /* ended */ } v.src.disconnect(); }
      place(v.p, o.pos); v.g.gain.value = g; s.connect(v.g); v.src = s; v.until = t + s.buffer.duration / s.playbackRate.value; s.start();
    } else { const q = ctx.createGain(); q.gain.value = g; s.connect(q); q.connect(dry); s.onended = () => q.disconnect(); s.start(); }
  }
  function loop(name, o = {}) {
    let gain = o.gain ?? 1, s = null, g = null, p = null, dead = false; const pos = o.pos ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null;
    const start = () => {
      if (dead || s || !ctx || !LOOPS[name]) return; const b = buffers(name); if (!b.length) return;
      s = ctx.createBufferSource(); s.buffer = b[0]; s.loop = true; g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(gain, ctx.currentTime, 0.4); s.connect(g);
      if (pos) { p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 2; p.rolloffFactor = 1.2; place(p, pos); g.connect(p); p.connect(dry); } else g.connect(dry);
      s.start(0, Math.random() * b[0].duration);
    };
    const h = {
      _start: start,
      setGain(v) { v = Math.max(0, v); if (Math.abs(v - gain) < 0.003) return; gain = v; if (g) g.gain.setTargetAtTime(v, ctx.currentTime, 0.6); },
      setPos(v) { if (!pos) return; pos.x = v.x; pos.y = v.y; pos.z = v.z; if (p) place(p, pos); },
      stop() { if (dead) return; dead = true; loops.delete(h); if (s) { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.2); try { s.stop(t + 1); } catch { /* */ } s.onended = () => { g.disconnect(); if (p) p.disconnect(); }; } },
    };
    loops.add(h); if (ctx && ctx.state === 'running') start(); return h;
  }
  function setVolume(v) { vol = volumeGain(v); if (out) out.gain.setTargetAtTime(vol, ctx.currentTime, 0.05); }
  function setListener(camera) {
    cam = camera; if (!ctx || !cam || !cam.matrixWorld) return; const e = cam.matrixWorld.elements, l = ctx.listener; if (!(e[12] === e[12])) return;
    if (l.positionX) { l.positionX.value = e[12]; l.positionY.value = e[13]; l.positionZ.value = e[14]; l.forwardX.value = -e[8]; l.forwardY.value = -e[9]; l.forwardZ.value = -e[10]; l.upX.value = e[4]; l.upY.value = e[5]; l.upZ.value = e[6]; }
    else if (l.setPosition) { l.setPosition(e[12], e[13], e[14]); l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
  }
  function unlock() {
    if (!ctx) return Promise.resolve();
    const go = () => { for (const h of loops) h._start(); };
    if (ctx.state === 'running') { go(); return Promise.resolve(); }
    return ctx.resume().then(go).catch(() => {});
  }
  // Voice chat (net/voice.js) plays through this: one gain node into the master volume, after the effects compressor so
  // a loud dig never ducks a friend's voice. Made on first ask; null without WebAudio.
  let voice = null;
  function voiceBus() {
    if (!ctx) return null;
    if (!voice) { voice = ctx.createGain(); voice.gain.value = 1; voice.connect(out); }
    return voice;
  }
  return {
    unlock, play, loop, setVolume, setListener, voiceBus,
    has(name) { return !!(DEF[name] || LOOPS[name]); },
    context() { return ctx; },
    ready() { return !queue.length; },
    suspend() { if (ctx) ctx.suspend(); }, resume() { if (ctx) ctx.resume(); },
  };
}
