// GUTSWING audio: everything is synthesised once into buffers (OfflineAudioContext), then played through a small pool of HRTF panners.
const SR = 44100;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---- noise sources, shared per context
function noise(ctx, sec, tint = 0) { // tint 0 white, 1 pink-ish, 2 brown
  const n = Math.ceil(sec * SR), b = ctx.createBuffer(1, n, SR), d = b.getChannelData(0); let l = 0, p0 = 0, p1 = 0, p2 = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (tint === 2) { l = (l + .02 * w) / 1.02; d[i] = l * 3.5; } else if (tint === 1) { p0 = .997 * p0 + .029 * w; p1 = .963 * p1 + .096 * w; p2 = .57 * p2 + .4 * w; d[i] = (p0 + p1 + p2 + w * .1) * .9; } else d[i] = w; }
  const s = ctx.createBufferSource(); s.buffer = b; return s;
}
const env = (ctx, t, a, peak, d, end = .0001) => { const g = ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(end, .0001), t + a + d); g.gain.setValueAtTime(0, t + a + d + .003); return g; };
const filt = (ctx, type, f, q = 1, gain = 0) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = gain; return n; };
const chain = (...a) => { for (let i = 0; i < a.length - 1; i++) a[i].connect(a[i + 1]); return a[a.length - 1]; };
const shaper = (ctx, k) => { const s = ctx.createWaveShaper(), c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); } s.curve = c; return s; };
// filtered noise burst
function burst(c, o, t, { f = 1000, q = 1, type = 'bandpass', a = .001, d = .08, g = 1, tint = 0, f2 }) { const s = noise(c, a + d + .02, tint), b = filt(c, type, f, q); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + a + d); b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + a + d); chain(s, b, env(c, t, a, g, d), o); s.start(t); }
// decaying resonant modes, struck by noise + sine partials: gives material its "body"
function modes(c, o, t, list, g = 1, drop = 0) { for (const [f, d, a] of list) { const s = c.createOscillator(); s.frequency.setValueAtTime(f * (1 + drop), t); s.frequency.exponentialRampToValueAtTime(f, t + Math.min(.05, d * .5)); chain(s, env(c, t, .0015, a * g, d), o); s.start(t); s.stop(t + d + .02); } }
function thud(c, o, t, f0, f1, d, g) { const s = c.createOscillator(); s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + d * .6); chain(s, env(c, t, .002, g, d), o); s.start(t); s.stop(t + d + .03); }
// wet: many tiny bubbles (rising sines) + squelchy moving band
function wet(c, o, t, dur, n, g, lo = 250, hi = 1500) { for (let i = 0; i < n; i++) { const tt = t + Math.pow(Math.random(), 1.6) * dur, f = rnd(lo, hi), d = rnd(.012, .05), s = c.createOscillator(); s.frequency.setValueAtTime(f, tt); s.frequency.exponentialRampToValueAtTime(f * rnd(1.4, 2.6), tt + d); chain(s, env(c, tt, .002, g * rnd(.2, 1), d), o); s.start(tt); s.stop(tt + d + .02); } }
function squelch(c, o, t, d, g, f0 = 700, f1 = 260) { const s = noise(c, d + .05, 1), a = filt(c, 'bandpass', f0, 5), b = filt(c, 'lowpass', 2600, .7), am = c.createGain(); am.gain.setValueAtTime(1, t); for (let x = 0; x < d; x += rnd(.012, .03)) am.gain.linearRampToValueAtTime(rnd(.15, 1), t + x + .01); a.frequency.setValueAtTime(f0, t); a.frequency.exponentialRampToValueAtTime(f1, t + d); chain(s, a, b, am, env(c, t, .006, g * 3, d), o); s.start(t); }
// snap: dry fibre/bone crackle = dense decaying impulses through resonances
function crackle(c, o, t, dur, n, g, lo = 900, hi = 4200) { for (let i = 0; i < n; i++) { const tt = t + Math.pow(Math.random(), 1.4) * dur; burst(c, o, tt, { f: rnd(lo, hi), q: rnd(3, 9), d: rnd(.006, .028), g: g * rnd(.3, 1) }); } }
// throat: glottal saws + formants + growl AM, used for the scream
function throat(c, o, t, d, pts, forms, g, growl = 34, rough = .6) {
  const mixr = c.createGain(); mixr.gain.value = .33; for (const det of [0, 13, -19, 1207]) { const s = c.createOscillator(); s.type = 'sawtooth'; s.detune.value = det; pts.forEach(([x, f], i) => i ? s.frequency.exponentialRampToValueAtTime(f, t + x * d) : s.frequency.setValueAtTime(f, t)); const lf = c.createOscillator(), lg = c.createGain(); lf.frequency.value = growl * (1 + det * .0004); lg.gain.value = 26 * rough; chain(lf, lg, s.frequency); lf.start(t); lf.stop(t + d); chain(s, mixr); s.start(t); s.stop(t + d + .02); }
  const nz = noise(c, d + .02, 0), ng = c.createGain(); ng.gain.value = .5; chain(nz, ng, mixr); nz.start(t);
  const am = c.createGain(); am.gain.value = 1 - rough * .4; const l = c.createOscillator(), lg = c.createGain(); l.type = 'square'; l.frequency.setValueAtTime(growl * .7, t); l.frequency.linearRampToValueAtTime(growl * 1.35, t + d); lg.gain.value = rough * .4; chain(l, lg, am.gain); l.start(t); l.stop(t + d);
  const e = c.createGain(); e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(g, t + d * .10); e.gain.setValueAtTime(g, t + d * .62); e.gain.exponentialRampToValueAtTime(.0001, t + d);
  const drive = shaper(c, 3.2); chain(mixr, am); for (const [f0, f1, q, a] of forms) { const b = filt(c, 'bandpass', f0, q), bg = c.createGain(); b.frequency.setValueAtTime(f0, t); b.frequency.linearRampToValueAtTime(f1, t + d * .45); b.frequency.linearRampToValueAtTime(f0 * .8, t + d); bg.gain.value = a; chain(am, b, bg, drive); } chain(drive, e, o);
}
const slapSkin = (c, o, t, g = .5) => { burst(c, o, t, { f: 1500, q: .8, d: .035, g }); burst(c, o, t, { f: 420, q: 1.1, d: .06, g: g * .9, tint: 1 }); };

// name: [seconds, variants, builder(ctx, out, t)], levels are normalised after rendering
const DEF = {
  slap_bark: [.32, 3, (c, o, t) => { slapSkin(c, o, t, .45); thud(c, o, t, 170, 82, .13, .8); modes(c, o, t, [[208, .10, .4], [391, .07, .25], [640, .04, .14]]); crackle(c, o, t + .006, .09, 9, .22, 1100, 3600); burst(c, o, t + .012, { f: 2600, q: .6, d: .1, g: .10, f2: 900 }); }],
  slap_concrete: [.24, 3, (c, o, t) => { slapSkin(c, o, t, .6); burst(c, o, t, { f: 3200, q: .7, d: .018, g: .5 }); thud(c, o, t, 130, 66, .08, .75); burst(c, o, t + .008, { f: 5200, q: .5, d: .07, g: .06, type: 'highpass' }); }],
  slap_metal: [.9, 3, (c, o, t) => { const k = rnd(.92, 1.1); slapSkin(c, o, t, .35); thud(c, o, t, 160, 88, .11, .6); modes(c, o, t, [[182 * k, .62, .34], [297 * k, .50, .26], [463 * k, .42, .20], [711 * k, .30, .15], [1163 * k, .22, .10], [1790 * k, .14, .07], [2633 * k, .08, .05]], 1, .012); burst(c, o, t, { f: 3800, q: 1.5, d: .03, g: .2 }); }],
  slap_meat: [.42, 3, (c, o, t) => { thud(c, o, t, 120, 52, .12, .9); burst(c, o, t, { f: 620, q: .9, d: .06, g: .7, tint: 1 }); squelch(c, o, t + .012, .2, .5, 900, 300); wet(c, o, t + .02, .22, 9, .14); }],
  slap_dirt: [.3, 3, (c, o, t) => { thud(c, o, t, 105, 54, .12, .95); burst(c, o, t, { f: 300, q: .7, d: .07, g: .7, tint: 1 }); burst(c, o, t + .01, { f: 2100, q: .5, d: .13, g: .13, f2: 700 }); crackle(c, o, t + .01, .11, 6, .07, 1800, 5200); }],
  slap_wood: [.4, 3, (c, o, t) => { const k = rnd(.92, 1.1); slapSkin(c, o, t, .4); thud(c, o, t, 190, 104, .1, .6); modes(c, o, t, [[236 * k, .15, .55], [512 * k, .10, .35], [874 * k, .06, .2], [1390 * k, .035, .12]]); burst(c, o, t + .02, { f: 1700, q: 2, d: .05, g: .07 }); }],
  slap_bone: [.35, 3, (c, o, t) => { const k = rnd(.93, 1.09); slapSkin(c, o, t, .3); thud(c, o, t, 210, 130, .06, .4); modes(c, o, t, [[588 * k, .11, .5], [1120 * k, .08, .36], [1735 * k, .055, .22], [2890 * k, .03, .12]]); }],
  hit: [.45, 3, (c, o, t) => { thud(c, o, t, 190, 44, .2, 1.1); burst(c, o, t, { f: 900, q: .7, d: .05, g: .8 }); burst(c, o, t, { f: 240, q: .8, d: .12, g: .9, tint: 1 }); crackle(c, o, t + .01, .06, 5, .25, 700, 2200); squelch(c, o, t + .03, .16, .35, 700, 240); }],
  crack: [.5, 3, (c, o, t) => { modes(c, o, t, [[720, .05, .5], [1480, .035, .4], [2350, .022, .3]]); burst(c, o, t, { f: 2700, q: .8, d: .016, g: 1 }); crackle(c, o, t + .015, .16, 16, .55, 900, 3800); thud(c, o, t, 150, 70, .1, .55); crackle(c, o, t + .16, .2, 6, .22, 700, 2400); squelch(c, o, t + .06, .16, .16); }],
  tear: [.95, 3, (c, o, t) => { let x = 0; while (x < .6) { crackle(c, o, t + x, .03, 3, .28 + x * .25, 700, 3000); x += rnd(.022, .06); } squelch(c, o, t, .7, .55, 420, 1300); squelch(c, o, t + .25, .5, .4, 1000, 260); wet(c, o, t + .1, .7, 24, .12); thud(c, o, t + .6, 130, 48, .16, .8); burst(c, o, t + .6, { f: 800, q: .7, d: .06, g: .6 }); }],
  splat: [.7, 4, (c, o, t) => { thud(c, o, t, 110, 42, .13, .9); burst(c, o, t, { f: 1100, q: .5, d: .07, g: .6, f2: 400 }); squelch(c, o, t + .01, .3, .7, 1200, 260); wet(c, o, t + .05, .5, 22, .16, 300, 1900); }],
  burst: [1.7, 2, (c, o, t) => { thud(c, o, t, 170, 28, .45, 1.3); burst(c, o, t, { f: 700, q: .4, d: .16, g: 1.1, f2: 160, tint: 1 }); burst(c, o, t, { f: 3000, q: .5, d: .04, g: .7 }); crackle(c, o, t + .01, .22, 26, .5, 600, 3400); squelch(c, o, t + .04, .5, 1, 1500, 200); squelch(c, o, t + .32, .5, .5, 700, 220); wet(c, o, t + .12, 1.2, 60, .16, 220, 1700); for (let i = 0; i < 7; i++) { const x = t + rnd(.35, 1.25); thud(c, o, x, rnd(90, 150), 45, .08, rnd(.2, .5)); burst(c, o, x, { f: rnd(400, 900), q: .7, d: .05, g: rnd(.12, .3) }); } }],
  scream: [2.9, 2, (c, o, t) => { throat(c, o, t, 2.7, [[0, 105], [.12, 330], [.35, 465], [.62, 405], [1, 88]], [[520, 1150, 4, 1.4], [1350, 2350, 5, 1.1], [2900, 3700, 6, .7]], .75, 41, .75); throat(c, o, t + .08, 2.5, [[0, 61], [.2, 118], [.6, 96], [1, 43]], [[260, 430, 3, 1.3], [760, 1050, 4, .8]], .65, 27, .9); throat(c, o, t + .22, 1.9, [[0, 480], [.2, 1130], [.55, 890], [1, 300]], [[2300, 3100, 5, .8], [4100, 4700, 6, .5]], .22, 63, .8); squelch(c, o, t + 2.2, .5, .25, 800, 250); burst(c, o, t + .1, { f: 1500, q: .4, a: .3, d: 2.1, g: .10 }); }],
  ribs_creak: [1.6, 2, (c, o, t) => { let x = 0; while (x < 1.15) { const p = x / 1.15; crackle(c, o, t + x, .012, 2, .22 + .3 * p, 480 + 500 * p, 1300 + 1100 * p); x += rnd(.03, .11) * (1.2 - p * .8); } modes(c, o, t + 1.2, [[410, .16, .5], [930, .09, .35], [1710, .05, .2]]); crackle(c, o, t + 1.2, .15, 9, .4); squelch(c, o, t + .5, .9, .22, 300, 620); }],
  hum: [3.4, 2, (c, o, t) => { // the Choirmaw's lure: too many throats on one note
    for (const [f, a, dt] of [[98, .3, 0], [98.9, .28, .1], [147, .2, .3], [146.1, .18, .2], [233, .10, .6], [246.6, .07, .9]]) { const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f; const v = c.createOscillator(), vg = c.createGain(); v.frequency.value = rnd(3.6, 5.4); vg.gain.value = f * .009; chain(v, vg, s.frequency); const b = filt(c, 'bandpass', 420, 3), b2 = filt(c, 'lowpass', 1100, .7), e = c.createGain(); e.gain.setValueAtTime(.0001, t); e.gain.linearRampToValueAtTime(a * 2, t + .7 + dt); e.gain.setValueAtTime(a * 2, t + 2.3); e.gain.linearRampToValueAtTime(.0001, t + 3.3); b.frequency.setValueAtTime(330, t); b.frequency.linearRampToValueAtTime(610, t + 1.7); b.frequency.linearRampToValueAtTime(300, t + 3.3); chain(s, b, b2, e, o); s.start(t); s.stop(t + 3.35); v.start(t); v.stop(t + 3.35); } burst(c, o, t, { f: 700, q: .6, a: .9, d: 2.2, g: .03 }); }],
  tag: [.75, 2, (c, o, t) => { thud(c, o, t, 210, 58, .18, 1); slapSkin(c, o, t, .7); modes(c, o, t + .01, [[311, .30, .3], [466, .26, .22], [622, .2, .14]], 1, .06); squelch(c, o, t + .04, .25, .4, 1000, 300); wet(c, o, t + .06, .4, 10, .1); }],
  round_start: [2.6, 1, (c, o, t) => { // bone horn
    for (const [f, a] of [[87.3, .5], [88.1, .4], [130.8, .3], [174.8, .16]]) { const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f * .86, t); s.frequency.exponentialRampToValueAtTime(f, t + .28); s.frequency.setValueAtTime(f, t + 1.6); s.frequency.exponentialRampToValueAtTime(f * .93, t + 2.4); const b = filt(c, 'lowpass', 300, 2.5), e = c.createGain(); b.frequency.setValueAtTime(220, t); b.frequency.linearRampToValueAtTime(1150, t + .6); b.frequency.linearRampToValueAtTime(260, t + 2.4); e.gain.setValueAtTime(.0001, t); e.gain.linearRampToValueAtTime(a, t + .16); e.gain.setValueAtTime(a, t + 1.5); e.gain.exponentialRampToValueAtTime(.0001, t + 2.5); chain(s, b, e, o); s.start(t); s.stop(t + 2.55); } for (const x of [0, .42, .84]) { thud(c, o, t + x, 120, 46, .3, .8); burst(c, o, t + x, { f: 260, q: .8, d: .1, g: .5, tint: 1 }); } burst(c, o, t, { f: 900, q: .5, a: .2, d: 1.8, g: .05 }); }],
  round_end: [2.4, 1, (c, o, t) => { [[196, 0], [155.6, .34], [116.5, .68]].forEach(([f, x]) => { modes(c, o, t + x, [[f, 1.1, .5], [f * 2.76, .5, .22], [f * 5.4, .24, .1], [f * .5, 1.2, .35]], 1, .01); burst(c, o, t + x, { f: 1400, q: .7, d: .03, g: .4 }); }); thud(c, o, t + .68, 95, 36, .7, .9); }],
  key: [.11, 4, (c, o, t) => { const k = rnd(.94, 1.07); burst(c, o, t, { f: 3400 * k, q: 1.6, d: .008, g: .7 }); modes(c, o, t, [[640 * k, .022, .35], [1490 * k, .014, .25]]); thud(c, o, t + .004, 230, 150, .03, .5); burst(c, o, t + .045, { f: 2500 * k, q: 2, d: .007, g: .22 }); }],
  gen_on: [2.8, 1, (c, o, t) => { modes(c, o, t, [[210, .16, .5], [470, .1, .3]]); burst(c, o, t, { f: 2200, q: 1, d: .03, g: .6 }); let x = .2, st = .19; while (x < 2.2) { thud(c, o, t + x, 105 + x * 12, 46, .1, .7); burst(c, o, t + x, { f: 380, q: .8, d: .06, g: .4, tint: 1 }); x += st; st = Math.max(.045, st * .87); } modes(c, o, t + 1.3, [[120, 1.3, .3], [240.8, 1.2, .16], [361, 1, .08]]); }],
};
// seamless loops: [seconds, builder]; the tail is cross-faded over the head
const LOOPS = {
  generator: [2.4, (c, o, t, d) => { for (let x = 0; x < d; x += .06) { thud(c, o, t + x, 118, 58, .055, .5 + .12 * Math.sin(x * 21)); burst(c, o, t + x, { f: 320, q: .8, d: .035, g: .25, tint: 1 }); } const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.value = 50; const b = filt(c, 'lowpass', 340, 1), g = c.createGain(); g.gain.value = .16; chain(s, b, g, o); s.start(t); s.stop(t + d); }],
  ambience_lobby: [14, (c, o, t, d) => { const w = noise(c, d, 2), l = filt(c, 'lowpass', 260, .6), g = c.createGain(); g.gain.value = .55; chain(w, l, g, o); w.start(t); for (let i = 0; i < 5; i++) { const x = t + rnd(.5, d - 2), f = rnd(120, 230); const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f, x); s.frequency.linearRampToValueAtTime(f * rnd(.8, 1.2), x + 1); const b = filt(c, 'bandpass', rnd(300, 700), 9); chain(s, b, env(c, x, .4, .10, .8), o); s.start(x); s.stop(x + 1.3); } for (let i = 0; i < 6; i++) modes(c, o, t + rnd(.2, d - 1), [[rnd(900, 1700), .09, .035], [rnd(2000, 2900), .05, .018]]); for (let i = 0; i < 22; i++) burst(c, o, t + rnd(.2, d - .3), { f: rnd(1600, 4200), q: 4, d: .012, g: rnd(.02, .06) }); }],
  ambience_forest: [18, (c, o, t, d) => { for (const [f, q, g, r] of [[210, .5, .55, .11], [620, 1.6, .16, .17], [1500, 3, .035, .08]]) { const w = noise(c, d, 1), b = filt(c, 'bandpass', f, q), a = c.createGain(); a.gain.setValueAtTime(g * .6, t); for (let x = 0; x < d; x += 1.1) a.gain.linearRampToValueAtTime(g * rnd(.3, 1.1), t + x + 1.1); b.frequency.setValueAtTime(f, t); for (let x = 0; x < d; x += 1.7) b.frequency.linearRampToValueAtTime(f * rnd(.75, 1.35), t + x + 1.7); chain(w, b, a, o); w.start(t); } for (let i = 0; i < 4; i++) { const x = t + rnd(1, d - 2); crackle(c, o, x, .5, 6, .05, 500, 1400); } for (let i = 0; i < 2; i++) { const x = t + rnd(2, d - 3), f = rnd(330, 420); const s = c.createOscillator(); s.type = 'triangle'; s.frequency.setValueAtTime(f, x); s.frequency.linearRampToValueAtTime(f * 1.12, x + .25); s.frequency.linearRampToValueAtTime(f * .7, x + 1.2); chain(s, filt(c, 'bandpass', 480, 3), env(c, x, .2, .09, 1.1), o); s.start(x); s.stop(x + 1.5); } }],
  ambience_ward: [16, (c, o, t, d) => { for (const [f, g] of [[60, .16], [120, .13], [180.3, .05], [360.4, .025]]) { const s = c.createOscillator(); s.type = f < 100 ? 'triangle' : 'sawtooth'; s.frequency.value = f; const b = filt(c, 'lowpass', 520, .7), a = c.createGain(); a.gain.setValueAtTime(g, t); for (let x = 0; x < d; x += .9) a.gain.linearRampToValueAtTime(g * rnd(.65, 1.1), t + x + .9); chain(s, b, a, o); s.start(t); s.stop(t + d); } const w = noise(c, d, 2), g = c.createGain(); g.gain.value = .35; chain(w, filt(c, 'lowpass', 190, .7), g, o); w.start(t); for (let i = 0; i < 7; i++) { const x = t + rnd(.3, d - 1), f = rnd(900, 1500), s = c.createOscillator(); s.frequency.setValueAtTime(f, x); s.frequency.exponentialRampToValueAtTime(f * 1.7, x + .05); chain(s, env(c, x, .002, .08, .06), o); s.start(x); s.stop(x + .1); burst(c, o, x + .02, { f: 2600, q: 4, d: .08, g: .02 }); } modes(c, o, t + rnd(4, 10), [[143, 1.6, .06], [231, 1.3, .045], [388, .9, .03]]); for (let i = 0; i < 3; i++) { const x = t + rnd(1, d - 1); for (let k = 0; k < 5; k++) burst(c, o, x + k * rnd(.03, .07), { f: 3600, q: 3, d: .012, g: .04 }); } }],
};
const PEAK = { key: .4, hum: .42, ribs_creak: .5, scream: .92, burst: .92, hit: .8, crack: .7, tear: .75, splat: .7, gen_on: .7, round_start: .75, round_end: .65, tag: .75, slap_metal: .55 };
const OAC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;

export async function renderSound(name) { // -> Float32Array[], peak-normalised, faded ends, no DC
  const L = LOOPS[name], out = [], [sec, v, fn] = L ? [L[0], 1, L[1]] : DEF[name]; const X = L ? .8 : 0;
  for (let i = 0; i < v; i++) {
    const n = Math.ceil((sec + X) * SR), c = new OAC(1, n, SR), hp = filt(c, 'highpass', 28, .7); hp.connect(c.destination); fn(c, hp, L ? 0 : .002, sec + X); let d = (await c.startRendering()).getChannelData(0);
    if (L) { const m = Math.ceil(sec * SR), k = n - m, r = new Float32Array(m); r.set(d.subarray(0, m)); for (let j = 0; j < k; j++) { const a = j / k; r[j] = d[j] * Math.sin(a * Math.PI / 2) + d[m + j] * Math.cos(a * Math.PI / 2); } d = r; }
    let p = 0; for (let j = 0; j < d.length; j++) { if (d[j] !== d[j]) d[j] = 0; p = Math.max(p, Math.abs(d[j])); }
    const g = (L ? .5 : PEAK[name] || .62) / (p || 1), f = L ? 0 : Math.min(400, d.length >> 2); for (let j = 0; j < d.length; j++) d[j] *= g; for (let j = 0; j < f; j++) d[d.length - 1 - j] *= j / f;
    out.push(d);
  }
  return out;
}
export const SOUND_NAMES = [...Object.keys(DEF), ...Object.keys(LOOPS)];

export function createAudio() {
  let ctx = null, master, dry, roomBus, cam = null, heart = 0, nextBeat = 0, beatTimer = 0; const bufs = {}, pend = {}; const pool = [], wantLoops = new Set(); let turn = 0, lastPlay = {};
  const POOL = 14;
  // first-touch sounds first, long ambiences last
  const ORDER = ['key', 'slap_bark', 'slap_dirt', 'slap_wood', 'slap_concrete', 'slap_bone', 'slap_metal', 'slap_meat', 'hit', 'tag', 'splat', 'crack', 'ambience_lobby', 'round_start', 'tear', 'burst', 'scream', 'ribs_creak', 'hum', 'ambience_forest', 'ambience_ward', 'gen_on', 'generator', 'round_end'];
  const get = name => bufs[name] ? Promise.resolve(bufs[name]) : (pend[name] ||= renderSound(name).then(a => (bufs[name] = a.map(d => { const b = new AudioBuffer({ length: d.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(d, 0); return b; }))));
  async function renderAll() { for (const n of ORDER) { await get(n).catch(() => {}); await new Promise(r => setTimeout(r, 12)); } }
  let started = null; const ready = () => (started ||= OAC ? renderAll() : Promise.resolve());
  function impulse() { const n = SR * 1.1 | 0, b = ctx.createBuffer(2, n, SR); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const e = Math.exp(-i / SR * 5.2); l += ((Math.random() * 2 - 1) - l) * (.55 * e + .08); d[i] = l * e * .5; } } return b; }
  function init() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return; ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = .85; const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 8; comp.attack.value = .002; comp.release.value = .16;
    // final safety: soft ceiling, so stacked bursts + scream can never clip in a headset
    const lim = ctx.createWaveShaper(), c = new Float32Array(2048); for (let i = 0; i < 2048; i++) { const x = i / 1023.5 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < .7 ? a : .7 + .22 * Math.tanh((a - .7) / .22)); } lim.curve = c;
    chain(master, comp, lim, ctx.destination); dry = ctx.createGain(); dry.connect(master); roomBus = ctx.createGain(); roomBus.gain.value = .22; const rv = ctx.createConvolver(); rv.buffer = impulse(); chain(roomBus, rv, master);
    for (let i = 0; i < POOL; i++) { const p = ctx.createPanner(); p.panningModel = i < 8 ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 1.4; p.maxDistance = 60; p.rolloffFactor = 1.15; const g = ctx.createGain(); g.connect(p); p.connect(dry); p.connect(roomBus); pool.push({ p, g, src: null, until: 0, pri: 0 }); }
  }
  const setPos = (p, v) => { if (p.positionX) { const t = ctx.currentTime; p.positionX.setTargetAtTime(v.x, t, .012); p.positionY.setTargetAtTime(v.y, t, .012); p.positionZ.setTargetAtTime(v.z, t, .012); } else p.setPosition(v.x, v.y, v.z); };
  const snapPos = (p, v) => { if (p.positionX) { p.positionX.cancelScheduledValues(0); p.positionY.cancelScheduledValues(0); p.positionZ.cancelScheduledValues(0); p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; } else p.setPosition(v.x, v.y, v.z); };
  function play(name, o = {}) {
    if (!ctx || ctx.state !== 'running') return; const b = bufs[name]; if (!b) { get(name); return; } const t = ctx.currentTime; const gain = o.gain ?? 1; if (gain < .01) return;
    const lp = lastPlay[name]; if (lp !== undefined && t - lp < .018) return; lastPlay[name] = t;
    const s = ctx.createBufferSource(); s.buffer = b[(turn++ * 7 + (Math.random() * b.length | 0)) % b.length]; const vary = name === 'key' ? .03 : /round|gen_on|hum/.test(name) ? 0 : .09; s.playbackRate.value = (o.rate ?? 1) * (1 + rnd(-vary, vary)); const g = gain * (1 + rnd(-.12, .06));
    if (o.pos) {
      const pri = /scream|burst|hum|tag/.test(name) ? 2 : 1; let v = null; for (const q of pool) if (q.until <= t && !(v && q !== v && pool.indexOf(v) < 8)) { v = q; break; } if (!v) { let e = 1e9; for (const q of pool) if (q.pri <= pri && q.until < e) { e = q.until; v = q; } } if (!v) return;
      if (v.src) { try { v.src.stop(); } catch { /* ended */ } v.src.disconnect(); } snapPos(v.p, o.pos); v.p.refDistance = /scream|hum/.test(name) ? 5 : /burst|round/.test(name) ? 3 : 1.4; v.g.gain.cancelScheduledValues(0); v.g.gain.value = g; s.connect(v.g); v.src = s; v.pri = pri; v.until = t + s.buffer.duration / s.playbackRate.value; s.start();
    } else { const q = ctx.createGain(); q.gain.value = g; s.connect(q); q.connect(dry); s.onended = () => q.disconnect(); s.start(); }
  }
  function loop(name, o = {}) {
    let g = null, p = null, s = null, gain = o.gain ?? 1, dead = false, pos = o.pos || null; const obj = o.object; const tmp = { x: 0, y: 0, z: 0 };
    const objPos = () => { const e = obj.matrixWorld.elements; tmp.x = e[12]; tmp.y = e[13]; tmp.z = e[14]; return tmp; };
    const h = { name, _start() { if (dead || s || !ctx) return; get(name).then(b => { if (dead || s) return; s = ctx.createBufferSource(); s.buffer = b[0]; s.loop = true; g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(gain, ctx.currentTime, .5); s.connect(g); if (pos || obj) { p = ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = 1.6; p.rolloffFactor = 1.4; p.maxDistance = 40; snapPos(p, pos || objPos()); g.connect(p); p.connect(dry); } else g.connect(dry); s.start(0, Math.random() * b[0].duration); }); },
      _tick() { if (obj && p) setPos(p, objPos()); }, setGain(v) { if (Math.abs(v - gain) < .002) return; gain = v; if (g) g.gain.setTargetAtTime(v, ctx.currentTime, .25); }, setPos(v) { pos = pos || { x: 0, y: 0, z: 0 }; pos.x = v.x; pos.y = v.y; pos.z = v.z; if (p) setPos(p, pos); },
      stop() { if (dead) return; dead = true; wantLoops.delete(h); if (s) { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, .15); s.stop(t + .9); s.onended = () => { g.disconnect(); p && p.disconnect(); }; } } };
    wantLoops.add(h); h._start(); return h;
  }
  function beat() { if (!ctx || heart <= .02 || ctx.state !== 'running') return; const t = ctx.currentTime; if (nextBeat < t) nextBeat = t + .05; while (nextBeat < t + .3) { const g = heart * .75; thud(ctx, dry, nextBeat, 74, 40, .13, g); thud(ctx, dry, nextBeat + .21 - heart * .05, 62, 36, .11, g * .65); nextBeat += 1.08 - heart * .60; } }
  const m = [0, 0, 0, 0, 0, 0];
  function tickListener() {
    if (!ctx) return; for (const h of wantLoops) h._tick(); if (!cam) return; const e = cam.matrixWorld.elements, l = ctx.listener, t = ctx.currentTime; m[0] = -e[8]; m[1] = -e[9]; m[2] = -e[10]; m[3] = e[4]; m[4] = e[5]; m[5] = e[6];
    if (!(e[12] === e[12])) return; if (l.positionX) { l.positionX.setTargetAtTime(e[12], t, .01); l.positionY.setTargetAtTime(e[13], t, .01); l.positionZ.setTargetAtTime(e[14], t, .01); l.forwardX.setTargetAtTime(m[0], t, .01); l.forwardY.setTargetAtTime(m[1], t, .01); l.forwardZ.setTargetAtTime(m[2], t, .01); l.upX.setTargetAtTime(m[3], t, .01); l.upY.setTargetAtTime(m[4], t, .01); l.upZ.setTargetAtTime(m[5], t, .01); } else { l.setPosition(e[12], e[13], e[14]); l.setOrientation(...m); }
  }
  ready();
  return {
    unlock() { if (!ctx) { init(); if (!ctx) return Promise.resolve(); beatTimer = setInterval(() => { beat(); }, 100); setInterval(tickListener, 25); for (const h of wantLoops) h._start(); } return ctx.state === 'running' ? Promise.resolve() : ctx.resume().catch(() => {}); },
    setListener(c) { cam = c; }, play, loop, setHeartbeat(v) { heart = Math.max(0, Math.min(1, v || 0)); }, ready, setVolume(v) { if (master) master.gain.setTargetAtTime(v, ctx.currentTime, .05); }, suspend() { ctx && ctx.suspend(); }, resume() { ctx && ctx.resume(); }, get context() { return ctx; },
  };
}
