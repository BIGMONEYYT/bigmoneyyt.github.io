// GUTS-OS: the stump computer. Chunky beige CRT, real-size keys pushed by fingertips, screen redrawn only when something changes.
import * as THREE from 'three';
import { cleanName, autoName } from './net.js';
const V3 = THREE.Vector3;
const TABS = ['MODE', 'COLOR', 'TURN', 'GORE', 'SOUND', 'ROOM', 'NAME', 'PLAYERS', 'HELP'], NT = TABS.length;
const MODES = [['CASUAL', 'NO RULES. MONSTERS IN THE MAPS.'], ['TAG', 'ONE IS IT. DO NOT BE IT.'], ['INFECTION', 'IT SPREADS UNTIL ONE IS LEFT.'], ['ROT', 'FIX 3 GENERATORS. ESCAPE.']];
const GORES = [['GOO', 'NEON SLIME. NO BODY PARTS.'], ['BLOODY', 'BLOOD. EVERYONE STAYS IN ONE PIECE.'], ['FERAL', 'EVERYTHING COMES OFF.']];
const TURNS = [['SNAP', 'TURN IN STEPS'], ['SMOOTH', 'TURN STEADILY'], ['OFF', 'TURN WITH YOUR BODY']];
const SOUNDS = [['VOLUME', 'volume'], ['VOICES', 'voiceVol'], ['MIC', 'mic']]; // the SOUND tab's lines and their settings
const PITCH = .052, KD = .020, CAP = .0445, TP = .0605, TW = .056, NAME_MAX = 12; // TP/TW: tab key pitch and width, 9 across the deck

const smooth = t => t * t * (3 - 2 * t);
// rounded box with real bevels, vertex-coloured; warp(p) sculpts it
function rbox(out, w, h, d, r, col, { seg = 2, bev = 3, at = [0, 0, 0], rx = 0, warp, skip = '' } = {}) {
  const H = [w / 2, h / 2, d / 2], c = Math.cos(rx), s = Math.sin(rx);
  const line = q => { const I = H[q] - r, a = []; for (let i = 0; i < bev; i++) a.push(-H[q] + r * i / bev); for (let i = 0; i <= seg; i++) a.push(-I + 2 * I * i / seg); for (let i = 1; i <= bev; i++) a.push(I + r * i / bev); return a; };
  const L = [line(0), line(1), line(2)];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    if (skip.includes((sg < 0 ? '-' : '+') + 'xyz'[ax])) continue;
    const u = (ax + 1) % 3, v = (ax + 2) % 3, A = L[u], B = L[v], base = out.p.length / 3;
    for (const b of B) for (const a of A) {
      const p = [0, 0, 0]; p[ax] = sg * H[ax]; p[u] = a; p[v] = b;
      const q = p.map((x, i) => Math.max(-H[i] + r, Math.min(H[i] - r, x))); let n = p.map((x, i) => x - q[i]); const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
      let P = q.map((x, i) => x + n[i] * r); if (warp) P = warp(P);
      const y = P[1] * c - P[2] * s, z = P[1] * s + P[2] * c; out.p.push(P[0] + at[0], y + at[1], z + at[2]); out.n.push(n[0], n[1] * c - n[2] * s, n[1] * s + n[2] * c);
      out.c.push(...(typeof col === 'function' ? col(P, n) : col));
    }
    for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < A.length - 1; i++) { const a = base + j * A.length + i, b = a + 1, e = a + A.length, f = e + 1; if (sg > 0) out.i.push(a, b, f, a, f, e); else out.i.push(a, f, b, a, e, f); }
  }
}
const mk = () => ({ p: [], n: [], c: [], i: [] });
const finish = o => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); if (o.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); if (o.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); g.setIndex(o.i); return g; };
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const vn = (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = smooth(x - X), g = smooth(y - Y), h = smooth(z - Z); let r = 0; for (let k = 0; k < 8; k++) { const a = k & 1, b = k >> 1 & 1, c = k >> 2 & 1; r += hash(X + a, Y + b, Z + c) * (a ? f : 1 - f) * (b ? g : 1 - g) * (c ? h : 1 - h); } return r; };

export function createTerminal(world, settings, handlers = {}) {
  const group = new THREE.Group(); group.name = 'GUTS-OS';
  if (world && world.terminalPos) group.position.copy(world.terminalPos);
  if (world && world.terminalYaw !== undefined) group.rotation.y = world.terminalYaw;
  // ---- shell: sculpted plastic, yellowed on top, grubby low down
  const beige = (k = 1) => (p, n) => { const g = vn(p[0] * 16, p[1] * 16, p[2] * 16), f = vn(p[0] * 60, p[1] * 60, p[2] * 60); const dirt = Math.max(0, .55 - g) * 1.1 + (n[1] < -.3 ? .35 : 0) + (f > .82 ? .16 : 0); const e = k * (1 - dirt * .55) * (.90 + .1 * n[1]); return [.80 * e, .75 * e, .60 * e * (1 - dirt * .22)]; };
  const B = mk(), X = .285, Yt = .535, gw = .415, gh = .312, gy = .325, fd = .075;
  rbox(B, .57, .49, .30, .045, beige(.92), { seg: 5, bev: 4, at: [0, .29, -.155], warp: p => { const t = smooth(Math.min(1, Math.max(0, (.10 - p[2]) / .26))); return [p[0] * (1 - .26 * t), p[1] * (1 - .24 * t) - .02 * t, p[2]]; } });
  rbox(B, .30, .27, .10, .04, beige(.7), { seg: 2, bev: 3, at: [0, .27, -.335] });
  for (const s of [-1, 1]) rbox(B, X - gw / 2, .50, fd, .016, beige(), { seg: 3, bev: 3, at: [s * (gw / 2 + (X - gw / 2) / 2), .29, .025] });
  rbox(B, gw + .02, Yt + .005 - (gy + gh / 2), fd - .002, .014, beige(), { seg: 3, bev: 3, at: [0, (Yt + .005 + gy + gh / 2) / 2, .024] });
  rbox(B, gw + .02, (gy - gh / 2) - .04, fd - .002, .014, beige(), { seg: 3, bev: 3, at: [0, (gy - gh / 2 + .04) / 2, .024] });
  { // dark mask sloping in to the glass
    const o = [[-gw / 2 - .004, gy - gh / 2 - .004], [gw / 2 + .004, gy - gh / 2 - .004], [gw / 2 + .004, gy + gh / 2 + .004], [-gw / 2 - .004, gy + gh / 2 + .004]], ins = .022, inn = ([x, y]) => [x - Math.sign(x) * ins, y - Math.sign(y - gy) * ins, .016];
    for (let i = 0; i < 4; i++) { const a = o[i], c = o[(i + 1) % 4], q = [[...a, .054], [...c, .054], inn(c), inn(a)], n = [[0, .8, .6], [-.8, 0, .6], [0, -.8, .6], [.8, 0, .6]][i], k = B.p.length / 3; q.forEach((v, j) => { B.p.push(...v); B.n.push(...n); B.c.push(...(j < 2 ? [.115, .105, .085] : [.022, .024, .020])); }); B.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  }
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) rbox(B, .008, .012, .15, .003, [.05, .045, .035], { seg: 1, bev: 1, at: [s * .264, .19 + i * .030, -.075] });
  rbox(B, .13, .024, .006, .003, [.055, .060, .045], { seg: 1, bev: 1, at: [-.13, .140, .063] });
  for (const x of [.13, .175]) { const M = 14, k = B.p.length / 3; for (const [r, z, nz] of [[.014, .058, 0], [.013, .076, .5], [.0001, .078, 1]]) for (let i = 0; i <= M; i++) { const a = i / M * Math.PI * 2, rib = 1 + (i % 2) * .05, q = Math.sqrt(1 - nz * nz); B.p.push(x + Math.cos(a) * r * rib, .140 + Math.sin(a) * r * rib, z); B.n.push(Math.cos(a) * q, Math.sin(a) * q, nz); B.c.push(.10, .09, .07); } for (let j = 0; j < 2; j++) for (let i = 0; i < M; i++) { const a = k + j * (M + 1) + i; B.i.push(a, a + 1, a + M + 2, a, a + M + 2, a + M + 1); } }
  // keyboard deck
  const TILT = .32, DW = .60, DZ = .325, deckAt = [0, .083, .228];
  rbox(B, DW, .052, DZ, .017, (p, n) => Math.abs(p[0]) < .278 && p[2] > -.150 && p[2] < .148 && n[1] > .9 ? [.075, .068, .052] : beige()(p, n), { seg: 16, bev: 3, at: deckAt, rx: TILT });
  group.add(new THREE.Mesh(finish(B), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: 0 })));
  // ---- glass
  const CW = 768, CH = 576, cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  { const o = mk(); o.u = []; const nx = 14, ny = 11, w = gw - .034, h = gh - .034;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny, x = u * 2 - 1, y = v * 2 - 1, l = Math.hypot(x * .1, y * .1, 1); o.p.push(x * w / 2, gy + y * h / 2, .030 - .016 * (x * x * .55 + y * y * .45)); o.n.push(x * .1 / l, y * .1 / l, 1 / l); o.u.push(u, v); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; o.i.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); }
    group.add(new THREE.Mesh(finish(o), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }))); }
  // ---- keys. Deck frame: origin = deck centre, +y out of the keys.
  const deck = new THREE.Group(); deck.position.set(...deckAt); deck.rotation.x = TILT; group.add(deck); const topY = .026;
  const keys = [], add = (id, label, x, z, w = CAP, tint = 0) => keys.push({ id, label, x, z, w, tint, d: 0, want: 0, auto: 0, down: false, cool: 0 });
  const rowZ = r => -.117 + r * .0535;
  TABS.forEach((t, i) => add('TAB' + i, t, (i - (NT - 1) / 2) * TP, rowZ(0), TW, 1));
  const row = (s, r) => [...s].forEach((c, i) => add(c, c, (i - 4.5) * PITCH, rowZ(r)));
  row('1234567890', 1); row('QWERTYUIOP', 2); row('ASDFGHJKL', 3); add('BACK', 'DEL', 4.5 * PITCH, rowZ(3), CAP, 2); row('ZXCVBNM', 4); add('UP', '\u25B2', 2.5 * PITCH, rowZ(4), CAP, 2); add('DOWN', '\u25BC', 3.5 * PITCH, rowZ(4), CAP, 2); add('ENTER', 'OK', 4.5 * PITCH, rowZ(4), CAP, 3);
  const N = keys.length, K = mk();
  rbox(K, 1, KD, CAP, .006, [1, 1, 1], { seg: 3, bev: 3, skip: '-y', warp: p => { const t = (p[1] + KD / 2) / KD; return [Math.sign(p[0]) * (Math.abs(p[0]) - t * .07), p[1] - (t > .8 ? .0016 * Math.max(0, 1 - (p[2] / .018) ** 2) : 0), p[2] * (1 - t * .13)]; } });
  const caps = new THREE.InstancedMesh(finish(K), new THREE.MeshStandardMaterial({ roughness: .5 }), N); caps.frustumCulled = false; deck.add(caps);
  const TINT = [[.82, .77, .64], [.13, .20, .14], [.30, .28, .24], [.60, .09, .05]], col = new THREE.Color();
  keys.forEach((k, i) => { const t = TINT[k.tint], w = .92 + hash(i, 3, 7) * .14; caps.setColorAt(i, col.setRGB(t[0] * w, t[1] * w, t[2] * w)); });
  // legends: one atlas, one instanced quad
  const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 512; const lg = lc.getContext('2d'); lg.textAlign = 'center'; lg.textBaseline = 'middle'; const uvOff = new Float32Array(N * 4);
  const TS = Math.floor(1024 / NT); // tab legends share the atlas's top row
  keys.forEach((k, i) => { const wide = i < NT, cx = wide ? i * TS : ((i - NT) % 12) * 85, cy = wide ? 0 : 96 + (((i - NT) / 12) | 0) * 85, w = wide ? TS - 2 : 84, h = wide ? 92 : 84; lg.fillStyle = k.tint === 0 ? '#241d13' : '#fff6dc';
    const face = (z) => { lg.font = `900 ${z}px "Arial Black", Impact, Arial, sans-serif`; }; let z = wide || k.label.length > 1 ? 40 : 60; face(z); const lw = lg.measureText(k.label).width; if (lw > w - 10) face(z = Math.max(30, Math.floor(z * (w - 10) / lw))); // long tab names get a smaller face, not a squashed one
    lg.fillText(k.label, cx + w / 2, cy + h / 2 + 3, w - 4); uvOff.set([cx / 1024, 1 - (cy + h) / 512, w / 1024, h / 512], i * 4); });
  const ltex = new THREE.CanvasTexture(lc); ltex.colorSpace = THREE.SRGBColorSpace; ltex.anisotropy = 8;
  const qg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); qg.setAttribute('uo', new THREE.InstancedBufferAttribute(uvOff, 4));
  const lm = new THREE.MeshStandardMaterial({ map: ltex, transparent: true, depthWrite: false, roughness: .6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  lm.onBeforeCompile = s => { s.vertexShader = 'attribute vec4 uo;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = uv * uo.zw + uo.xy;'); };
  const legends = new THREE.InstancedMesh(qg, lm, N); legends.frustumCulled = false; deck.add(legends);
  const m4 = new THREE.Matrix4(), seat = i => { const k = keys[i], y = topY + .006 - k.d; m4.makeScale(k.w, 1, 1).setPosition(k.x, y + KD / 2, k.z); caps.setMatrixAt(i, m4); m4.makeScale(k.w * .84, 1, .037).setPosition(k.x, y + KD - .0004, k.z); legends.setMatrixAt(i, m4); };
  for (let i = 0; i < N; i++) seat(i);

  // ---- state + screen
  let tab = 0, code = '', draft = null, fresh = false, selCol = 0, selSnd = 0, selPl = 0, roomSel = 0, kickArm = null, modeCur = -1, status = '', statusT = 0, dirty = true, lastSig = '', poll = 0;
  const st0 = { state: 'offline', code: null, private: false, players: [], isHost: true };
  const getStatus = () => (handlers.getStatus && handlers.getStatus()) || st0, isHost = () => handlers.isHost ? !!handlers.isHost() : getStatus().isHost !== false;
  const G1 = '#8dffa0', G2 = '#4fc668', G3 = '#256b38', HOT = '#eaffd2', RED = '#ff9a5c', INK = '#04140a', L = 44, R = CW - 44;
  const F = s => { g.font = `700 ${s}px "DejaVu Sans Mono", "Roboto Mono", Menlo, Consolas, monospace`; };
  const txt = (t, x, y, c = G1, s = 30, al = 'left') => { F(s); g.textAlign = al; g.fillStyle = c; g.fillText(t, x, y); };
  const bar = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const list = (items, sel, y0, dim) => items.forEach(([n, d], i) => { const y = y0 + i * 72, on = i === sel; if (on) bar(L - 10, y - 32, R - L + 20, 64, dim ? G3 : G2); const c = on && !dim ? INK : G1; txt((i + 1) + '  ' + n, L + 4, y - 9, c, 34); txt(d, L + 70, y + 19, on ? c : G2, 20); });
  // little speaker: waves while they talk, a cross when muted (or, for you, mic off)
  const speaker = (x, y, c, waves, cross) => { g.fillStyle = g.strokeStyle = c; g.fillRect(x - 14, y - 6, 8, 12); g.beginPath(); g.moveTo(x - 7, y - 6); g.lineTo(x + 2, y - 14); g.lineTo(x + 2, y + 14); g.lineTo(x - 7, y + 6); g.closePath(); g.fill(); g.lineWidth = 3; g.lineCap = 'round';
    if (cross) { g.beginPath(); g.moveTo(x + 9, y - 7); g.lineTo(x + 22, y + 7); g.moveTo(x + 22, y - 7); g.lineTo(x + 9, y + 7); g.stroke(); } else if (waves) for (const r of [8, 15]) { g.beginPath(); g.arc(x + 3, y, r, -.75, .75); g.stroke(); } };
  const VOICE = { on: 'VOICE ON.  YOUR MIC IS LIVE', asking: 'ALLOW THE MICROPHONE TO TALK', denied: 'MIC BLOCKED.  YOU STILL HEAR EVERYONE', 'listen-only': 'NO MIC FOUND.  YOU STILL HEAR EVERYONE' };
  const idx = (a, v) => Math.max(0, a.findIndex(q => q[0] === String(v).toUpperCase()));
  function draw() {
    dirty = false; const S = getStatus(), host = isHost(); g.textBaseline = 'middle';
    const bg = g.createRadialGradient(CW / 2, CH / 2, 60, CW / 2, CH / 2, 520); bg.addColorStop(0, '#0b2615'); bg.addColorStop(1, '#030a06'); g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    txt('GUTS-OS', L, 42, HOT, 34); txt(S.state === 'connecting' ? 'CONNECTING' : S.state !== 'online' ? 'OFFLINE' : S.private ? 'ROOM ' + S.code : 'PUBLIC', R, 42, G2, 24, 'right'); bar(L, 66, R - L, 3, G3);
    F(20); let x = L, ts = 20, sum = 0; for (const t of TABS) sum += g.measureText(t).width + 23; if (sum > R - L) ts = Math.floor(20 * (R - L - NT * 23) / (sum - NT * 23)); // eight tabs: shrink rather than spill
    TABS.forEach((t, i) => { F(ts); const w = g.measureText(t).width + 16; if (i === tab) bar(x, 76, w, 30, G1); txt(t, x + 8, 92, i === tab ? INK : G2, ts); x += w + 7; }); bar(L, 112, R - L, 2, G3);
    const T = TABS[tab]; let foot = '';
    if (T === 'MODE') { list(MODES, idx(MODES, settings.get('mode')), 170, !host); foot = host ? 'PRESS 1 TO 4, OR ARROWS THEN OK' : 'HOST PICKS THE MODE'; }
    else if (T === 'COLOR') {
      const c = ['R', 'G', 'B'].map(k => settings.get('color' + k) | 0);
      c.forEach((v, i) => { const y = 176 + i * 78, on = i === selCol; if (on) bar(L - 10, y - 34, 470, 68, G3); txt(['RED', 'GREEN', 'BLUE'][i], L + 4, y, on ? HOT : G1, 34); for (let q = 0; q < 9; q++) bar(L + 150 + q * 26, y - 15, 20, 30, q < v ? (on ? G1 : G2) : '#0d3319'); txt(String(v), L + 420, y, on ? HOT : G1, 40); });
      const e = (a, b, p, q, s = 0, f = 7) => { g.beginPath(); g.ellipse(a, b, p, q, 0, s, f); g.fill(); }; g.fillStyle = `rgb(${c.map(v => Math.round(v / 9 * 255))})`; e(620, 226, 66, 60); e(620, 330, 84, 62, Math.PI, Math.PI * 2); g.fillStyle = '#0a0806'; e(596, 214, 11, 14); e(644, 214, 11, 14); e(620, 254, 30, 9); txt('THIS IS YOU', 620, 364, G2, 20, 'center'); foot = 'ARROWS PICK A LINE.  0 TO 9 SETS IT';
    } else if (T === 'TURN') { list(TURNS, idx(TURNS, settings.get('turnMode')), 170); const v = settings.get('turnSpeed') | 0; txt('SPEED', L + 4, 408, G1, 32); for (let q = 0; q < 9; q++) bar(L + 150 + q * 34, 392, 26, 32, q < v ? G1 : '#0d3319'); txt(String(v), L + 480, 408, HOT, 40); foot = '1 TO 3 = STYLE.  ARROWS = SPEED'; }
    else if (T === 'GORE') { list(GORES, idx(GORES, settings.get('gore')), 180); foot = 'ONLY CHANGES WHAT YOU SEE'; }
    else if (T === 'SOUND') {
      SOUNDS.forEach(([n, k], i) => { const y = 176 + i * 78, on = i === selSnd; if (on) bar(L - 10, y - 34, R - L + 20, 68, G3); txt(n, L + 4, y, on ? HOT : G1, 34);
        if (k === 'mic') { const m = !!settings.get('mic'); txt(m ? 'ON' : 'OFF', L + 190, y, m ? (on ? HOT : G1) : RED, 40); speaker(L + 330, y, m ? G1 : RED, m, !m); }
        else { const v = Math.max(0, Math.min(10, settings.get(k) | 0)); for (let q = 0; q < 10; q++) bar(L + 190 + q * 30, y - 15, 22, 30, q < v ? (on ? G1 : G2) : '#0d3319'); txt(String(v), R - 14, y, on ? HOT : G1, 40, 'right'); } });
      const v = handlers.voiceState ? handlers.voiceState() : 'off'; if (VOICE[v]) txt(v === 'on' && !settings.get('mic') ? 'VOICE ON.  YOUR MIC IS OFF' : VOICE[v], L + 4, 420, v === 'on' ? G2 : RED, 20);
      foot = SOUNDS[selSnd][1] === 'mic' ? 'OK TURNS YOUR MIC ' + (settings.get('mic') ? 'OFF' : 'ON') : 'ARROWS PICK.  1-9 SET IT, 0 = 10.  DEL = LESS';
    }
    else if (T === 'ROOM') {
      const inRoom = S.state === 'online'; txt(inRoom && !code ? 'YOU ARE IN' : 'PRIVATE CODE', L + 4, 146, G2, 24);
      if (inRoom && !code) txt(S.private ? S.code : 'A PUBLIC ROOM', L + 4, 200, HOT, S.private ? 58 : 44);
      else { bar(L - 6, 166, R - L + 12, 70, '#0d3319'); txt(code || 'TYPE IT HERE', L + 12, 202, code ? HOT : G2, code ? 54 : 34); if (code && code.length < 10) { F(54); bar(L + 16 + g.measureText(code).width, 222, 30, 6, G1); } }
      ['JOIN CODE', 'RANDOM PRIVATE ROOM', 'PUBLIC ROOM', 'LEAVE ROOM'].forEach((o, i) => { const y = 276 + i * 48, on = i === roomSel; if (on) bar(L - 10, y - 22, R - L + 20, 44, G2); txt(o, L + 4, y, on ? INK : G1, 30); }); foot = 'PRIVATE ROOMS HAVE NO BOTS.  4-10 LETTERS';
    } else if (T === 'NAME') {
      const cur = String(settings.get('name') || ''), d = draft === null ? cur : draft, edit = draft !== null && draft !== cur; txt(edit ? 'NEW NAME' : 'YOUR NAME', L + 4, 146, G2, 24); if (edit) txt('NOW ' + cur.toUpperCase(), R - 4, 146, G2, 22, 'right');
      bar(L - 6, 166, R - L + 12, 70, '#0d3319'); F(54); const w = g.measureText(d.toUpperCase()).width;
      if (!d) txt('TYPE IT HERE', L + 12, 202, G2, 34); else { if (fresh) bar(L + 6, 176, w + 12, 52, G2); txt(d.toUpperCase(), L + 12, 202, fresh ? INK : HOT, 54); } // fresh: shown selected, the first key replaces it
      if (d && !fresh && d.length < NAME_MAX) bar(L + 16 + w, 222, 30, 6, G1);
      [['A-Z 0-9', 'TYPE'], ['\u25B2', 'SPACE'], ['\u25BC', 'NEW RANDOM NAME'], ['DEL', 'RUB OUT'], ['OK', 'SAVE IT']].forEach(([k, t], i) => { const y = 272 + i * 37; txt(k, L + 4, y, HOT, 26); txt(t, L + 160, y, G1, 26); });
      txt('META USERNAMES COME WITH THE STORE VERSION.', L + 4, 460, G2, 18); foot = edit ? 'OK SAVES IT.  EVERYONE SEES IT OVER YOUR HEAD' : 'EVERYONE SEES THIS OVER YOUR HEAD';
    } else if (T === 'PLAYERS') {
      const P = S.players || []; if (!P.length) txt('JUST YOU IN HERE.', L + 4, 180, G1, 34); selPl = Math.min(selPl, Math.max(0, P.length - 1)); const top = Math.max(0, Math.min(selPl - 3, P.length - 7));
      P.slice(top, top + 7).forEach((p, j) => { const on = j + top === selPl, y = 146 + j * 47; if (on) bar(L - 10, y - 21, R - L + 20, 43, G2); txt(String(p.name || 'APE').toUpperCase().slice(0, 16), L + 4, y, on ? INK : G1, 30); txt(p.isHost ? '(HOST)' : p.isMe ? '(YOU)' : '', 470, y, on ? INK : HOT, 22, 'center');
        const off = p.isMe ? !settings.get('mic') : !!(handlers.isMuted && handlers.isMuted(p.id)), talk = !!(handlers.talking && handlers.talking(p.id)); if (off || talk) speaker(392, y, on ? INK : off ? RED : HOT, talk, off); txt('#' + (p.shortId || '????'), R - 4, y, on ? INK : G2, 26, 'right'); });
      const v = handlers.voiceState ? handlers.voiceState() : 'off', me = P[selPl] && P[selPl].isMe; if (VOICE[v]) txt(v === 'on' && !settings.get('mic') ? 'VOICE ON.  YOUR MIC IS OFF' : VOICE[v], L + 4, 466, v === 'on' ? G2 : RED, 20);
      foot = kickArm ? 'PRESS OK AGAIN TO KICK' : me ? 'OK TURNS YOUR MIC ' + (settings.get('mic') ? 'OFF' : 'ON') : host ? 'ARROWS PICK.  OK = MUTE.  K = KICK' : 'ARROWS PICK.  OK = MUTE THEM';
    } else { ['PUSH OFF THE GROUND WITH YOUR HANDS.', 'PALMS DOWN, SHOVE BACK, LET GO.', 'PUSH OFF WALLS AND TREES TO CLIMB.', 'BE THE MONSTER: WALK THROUGH ITS DOOR.', 'LEFT MENU BUTTON: BACK TO THE STUMP.', 'HIT HARD ENOUGH AND ARMS COME OFF.', 'ROT: CRANK 3 GENERATORS, THEN GET OUT.', 'MONSTERS HUNT OUTSIDE. BOMBS STOP THEM.'].forEach((t, i) => txt(t, L + 4, 146 + i * 41, i % 2 ? G2 : G1, 27)); foot = 'NOTHING GETS INTO THE STUMP'; }
    bar(L, CH - 98, R - L, 2, G3); txt(foot, L, CH - 74, G2, 22); if (status) txt(String(status).toUpperCase().slice(0, 46), L, CH - 44, RED, 24);
    g.fillStyle = 'rgba(0,0,0,.17)'; for (let y = 0; y < CH; y += 4) g.fillRect(0, y, CW, 1.4);
    const vg = g.createRadialGradient(CW / 2, CH / 2, 300, CW / 2, CH / 2, 520); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.72)'); g.fillStyle = vg; g.fillRect(0, 0, CW, CH);
    const gl = g.createLinearGradient(0, 0, 300, 420); gl.addColorStop(0, 'rgba(200,255,220,.075)'); gl.addColorStop(.6, 'rgba(200,255,220,0)'); g.fillStyle = gl; g.fillRect(0, 0, CW, CH); tex.needsUpdate = true;
  }
  const say = (t, sec = 5) => { status = t || ''; statusT = sec; dirty = true; }, call = (n, ...a) => { if (handlers[n]) handlers[n](...a); };
  const setMode = i => { if (!isHost()) return say('HOST PICKS THE MODE'); settings.set('mode', MODES[i][0]); say(MODES[i][0] + ' STARTING'); call('startMode', MODES[i][0]); };
  const pickRoom = () => {
    if (roomSel === 0) { if (code.length < 4) return say('4 TO 10 LETTERS OR NUMBERS'); const c = code; code = ''; say('JOINING ' + c); call('joinPrivate', c); }
    else if (roomSel === 1) { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += A[Math.random() * A.length | 0]; code = ''; say('YOUR ROOM IS ' + c, 12); call('joinPrivate', c); }
    else if (roomSel === 2) { code = ''; say('FINDING A PUBLIC ROOM'); call('joinPublic'); } else { code = ''; say('LEFT THE ROOM'); call('leave'); }
  };
  // NAME tab. The name shows selected at first, so the first letter starts a new one; arrows are SPACE and NEW RANDOM NAME.
  function typeName(key, num, d) {
    const cur = String(settings.get('name') || ''); let n = draft === null ? cur : draft;
    if (key === 'ENTER') {
      const t = n.replace(/ +/g, ' ').trim(); if (!t) return say('TYPE A NAME FIRST');
      const c = cleanName(t); if (c !== t.replace(/[^\w .-]/g, '').slice(0, 20)) return say('PICK ANOTHER NAME'); // cleanName swaps a rude one for APE123
      draft = null; fresh = true; if (c === cur) return say('THAT IS ALREADY YOU'); settings.set('name', c); return say('YOU ARE NOW ' + c.toUpperCase(), 6);
    }
    if (d > 0) { n = autoName(); fresh = false; } // a new random name, saved only by OK
    else if (key === 'BACK') { n = fresh ? '' : n.slice(0, -1); fresh = false; }
    else if (d < 0 || num >= 0 || /^[A-Z]$/.test(key)) {
      const c = d < 0 ? ' ' : key; if (c === ' ' && (fresh || !n || n.endsWith(' '))) return; // no leading or double spaces
      if (fresh) { n = ''; fresh = false; } if (n.length >= NAME_MAX) return say(NAME_MAX + ' IS THE LIMIT'); n += c;
    } else return;
    draft = n;
  }
  function press(key) {
    key = String(key).toUpperCase(); dirty = true; if (key === 'OK') key = 'ENTER'; if (key === 'DEL' || key === 'BACKSPACE') key = 'BACK'; if (key !== 'ENTER') kickArm = null;
    const tb = /^TAB\d$/.test(key) ? +key[3] : key.length > 1 ? TABS.indexOf(key) : -1; if (tb >= 0 && tb < TABS.length) { tab = tb; status = ''; modeCur = -1; draft = null; fresh = TABS[tb] === 'NAME'; return; }
    const T = TABS[tab], num = /^[0-9]$/.test(key) ? +key : -1, d = key === 'UP' ? -1 : key === 'DOWN' ? 1 : 0;
    if (T === 'MODE') {
      if (num >= 1 && num <= 4) setMode(num - 1);
      else if (d) { if (!isHost()) return say('HOST PICKS THE MODE'); modeCur = ((modeCur < 0 ? idx(MODES, settings.get('mode')) : modeCur) + d + 4) % 4; settings.set('mode', MODES[modeCur][0]); say('PRESS OK TO START ' + MODES[modeCur][0]); }
      else if (key === 'ENTER') setMode(idx(MODES, settings.get('mode')));
    } else if (T === 'COLOR') { if (num >= 0) { settings.set('color' + 'RGB'[selCol], num); selCol = (selCol + 1) % 3; } else if (d) selCol = (selCol + d + 3) % 3; else if (key.length === 1 && 'RGB'.includes(key)) selCol = 'RGB'.indexOf(key); }
    else if (T === 'TURN') { if (num >= 1 && num <= 3) settings.set('turnMode', TURNS[num - 1][0]); else if (d) settings.set('turnSpeed', Math.max(1, Math.min(9, (settings.get('turnSpeed') | 0) - d))); }
    else if (T === 'GORE') { const i = num >= 1 && num <= 3 ? num - 1 : d ? (idx(GORES, settings.get('gore')) + d + 3) % 3 : -1; if (i >= 0) settings.set('gore', GORES[i][0].toLowerCase()); }
    else if (T === 'SOUND') {
      const k = SOUNDS[selSnd][1], lvl = (n) => { n = Math.max(0, Math.min(10, n)); settings.set(k, n); say(SOUNDS[selSnd][0] + ' ' + n, 3); };
      if (d) selSnd = (selSnd + d + SOUNDS.length) % SOUNDS.length;
      else if (key === 'M' || (k === 'mic' && key === 'ENTER')) { settings.set('mic', !settings.get('mic')); say(settings.get('mic') ? 'YOUR MIC IS ON' : 'YOUR MIC IS OFF'); }
      else if (k !== 'mic') { if (num >= 0) lvl(num || 10); else if (key === 'BACK') lvl((settings.get(k) | 0) - 1); else if (key === 'ENTER') lvl((settings.get(k) | 0) + 1); }
    }
    else if (T === 'ROOM') { if (d) roomSel = (roomSel + d + 4) % 4; else if (key === 'ENTER') pickRoom(); else if (key === 'BACK') code = code.slice(0, -1); else if (/^[A-Z0-9]$/.test(key)) { if (code.length < 10) { code += key; roomSel = 0; } else say('10 IS THE LIMIT'); } }
    else if (T === 'NAME') typeName(key, num, d);
    else if (T === 'PLAYERS') {
      const P = getStatus().players || [], p = P[selPl], who = p && String(p.name).toUpperCase(); if (d && P.length) selPl = (selPl + d + P.length) % P.length;
      else if (key === 'K' && p) { if (!isHost()) say('ONLY THE HOST CAN KICK'); else if (p.isMe) say('YOU CANNOT KICK YOURSELF'); else { kickArm = p.id; say('OK KICKS ' + who); } }
      else if (key === 'ENTER' && p) {
        if (kickArm === p.id) { kickArm = null; call('kick', p.id); say('KICKED ' + who); }
        else if (p.isMe) { settings.set('mic', !settings.get('mic')); say(settings.get('mic') ? 'YOUR MIC IS ON' : 'YOUR MIC IS OFF'); }
        else if (handlers.mute) { const m = !(handlers.isMuted && handlers.isMuted(p.id)); call('mute', p.id, m); say((m ? 'MUTED ' : 'UNMUTED ') + who); }
      }
    }
  }
  // ---- fingertip physics: 14 mm travel, fires at 9 mm, re-arms at 3 mm; one key per hand until that finger lifts clear
  const TRAVEL = .014, FIRE = .009, REARM = .003, TIP = handlers.tipRadius ?? .040, // hand positions are palm centres unless told otherwise
    hands = [{ key: -1, armed: false, t: 0 }, { key: -1, armed: false, t: 0 }], tip = new V3(), tmp = new V3(), inv = new THREE.Matrix4(), top0 = topY + .006 + KD;
  const locate = () => { group.updateWorldMatrix(true, true); inv.copy(deck.matrixWorld).invert(); };
  const hitAt = (x, z, m = 0) => { for (let i = 0; i < N; i++) { const k = keys[i]; if (Math.abs(x - k.x) < k.w / 2 + m && Math.abs(z - k.z) < CAP / 2 + m) return i; } return -1; };
  const fire = i => { const k = keys[i]; k.cool = .16; if (handlers.sound) handlers.sound('key', deck.localToWorld(tmp.set(k.x, top0, k.z))); press(k.id); };
  function update(dt, handPos) {
    if (statusT > 0 && (statusT -= dt) <= 0) { status = ''; dirty = true; }
    for (let i = 0; i < N; i++) { const k = keys[i]; k.want = 0; if (k.cool > 0) k.cool -= dt; }
    if (handPos) for (let h = 0; h < 2; h++) {
      const H = hands[h], p = handPos[h]; if (H.t > 0) H.t -= dt; if (!p) { H.key = -1; H.armed = false; continue; }
      tip.copy(p).applyMatrix4(inv); const depth = top0 - (tip.y - TIP);
      if (!(Math.abs(tip.x) < .33 && Math.abs(tip.z) < .20 && depth < .11 && depth > -.6)) { H.key = -1; H.armed = false; continue; }
      if (depth < -.004) { H.armed = true; H.key = -1; continue; } // clear of the caps: ready for a new press
      if (H.key < 0 && H.armed && depth > 0) { H.key = hitAt(tip.x, tip.z); if (H.key >= 0) H.armed = false; }
      if (H.key >= 0) { const k = keys[H.key]; if (Math.abs(tip.x - k.x) > k.w / 2 + .014 || Math.abs(tip.z - k.z) > CAP / 2 + .014) { H.key = -1; continue; } k.want = Math.max(k.want, Math.min(TRAVEL, Math.max(0, depth))); if (!k.down && k.want > FIRE && k.cool <= 0 && H.t <= 0) { k.down = true; H.t = .07; fire(H.key); if (handlers.haptic) handlers.haptic(h); } }
    }
    let any = false; for (let i = 0; i < N; i++) { const k = keys[i], want = Math.max(k.want, k.auto > 0 ? TRAVEL : 0); if (k.auto > 0) k.auto -= dt; if (k.down && want < REARM) k.down = false; if (Math.abs(k.d - want) > .0001) { k.d += (want - k.d) * Math.min(1, dt * (want > k.d ? 90 : 26)); if (Math.abs(k.d - want) < .0002) k.d = want; seat(i); any = true; } }
    if (any) caps.instanceMatrix.needsUpdate = legends.instanceMatrix.needsUpdate = true;
    if ((poll -= dt) <= 0) { const S = getStatus(), pl = TABS[tab] === 'PLAYERS'; poll = pl ? .2 : .5; let s = S.state + S.code + S.private + S.isHost; const P = S.players || []; for (let i = 0; i < P.length; i++) s += P[i].id + P[i].name + P[i].isHost + (pl && handlers.talking && handlers.talking(P[i].id) ? '!' : '') + (pl && handlers.isMuted && handlers.isMuted(P[i].id) ? 'm' : ''); if ((pl || TABS[tab] === 'SOUND') && handlers.voiceState) s += handlers.voiceState(); if (s !== lastSig) { lastSig = s; dirty = true; } }
    if (dirty) draw();
  }
  if (settings.on) for (const k of ['mode', 'turnMode', 'turnSpeed', 'gore', 'colorR', 'colorG', 'colorB', 'name', 'mic', 'volume', 'voiceVol']) settings.on(k, () => { dirty = true; });
  // desktop: click a key with a world-space ray
  const ro = new V3(), rd = new V3();
  function pointer(origin, dir, pressIt = true) { locate(); ro.copy(origin).applyMatrix4(inv); rd.copy(dir).transformDirection(inv); if (rd.y > -.02) return null; const t = (top0 - ro.y) / rd.y; if (t < 0 || t > 3) return null; const i = hitAt(ro.x + rd.x * t, ro.z + rd.z * t, .002); if (i < 0) return null; if (pressIt && keys[i].cool <= 0) { keys[i].auto = .09; fire(i); } return keys[i].id; }
  locate(); draw();
  return { group, update, press, setStatus: t => say(t), pointer, keyWorld: (id, out = new V3()) => { const k = keys.find(q => q.id === id); return deck.localToWorld(out.set(k.x, top0, k.z)); }, normal: (out = new V3()) => out.set(0, 1, 0).transformDirection(deck.matrixWorld), get tab() { return TABS[tab]; }, get code() { return code; }, get status() { return status; }, dispose() { tex.dispose(); ltex.dispose(); } };
}
