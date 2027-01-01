// GUTSWING world: The Stump, Gutterwood, Ward Nine. Geometry, lighting and nav are baked offline (gutswing-tools/world).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MeshoptDecoder } from './world-meshopt.js';

const V3 = THREE.Vector3;
const url = p => new URL('../assets/' + p, import.meta.url).href;
const getJSON = p => fetch(url(p)).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); });
const getBin = p => fetch(url(p)).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.arrayBuffer(); });

async function loadBitmap(p) {
  const im = new Image(); im.src = url(p); await im.decode(); return im;
}
const LAYERS = 10, TS = 512;
async function loadDetail() {
  const im = await loadBitmap('world-detail.webp');
  const c = document.createElement('canvas'); c.width = TS; c.height = TS;
  const g = c.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(TS * TS * 4 * LAYERS);
  for (let i = 0; i < LAYERS; i++) { g.drawImage(im, 0, i * TS, TS, TS, 0, 0, TS, TS); data.set(g.getImageData(0, 0, TS, TS).data, i * TS * TS * 4); }
  const t = new THREE.DataArrayTexture(data, TS, TS, LAYERS);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// texture layers: 0 bark 1 dirt 2 rock 3 bone 4 tile 5 plaster 6 rust 7 wood 8 cloth 9 meat
const DET = [2, 2, 2, 3, 2, 2, 2, 3, 8, 9]; // close-up grain layer for each material
const SETS = [
  { layers: [0, 1, 2, 3], lo: [[.060, .045, .038], [.030, .022, .017], [.045, .050, .052], [.20, .14, .085]], hi: [[.36, .285, .225], [.40, .285, .17], [.47, .47, .43], [.95, .84, .64]], spec: [.25, .2, .3, .35] },
  { layers: [4, 5, 2, 6], lo: [[.035, .040, .032], [.065, .062, .045], [.028, .032, .028], [.11, .035, .018]], hi: [[.62, .68, .55], [.50, .53, .41], [.33, .34, .29], [.50, .50, .44]], spec: [.9, .2, .5, .6] },
  { layers: [7, 6, 8, 9], lo: [[.035, .020, .014], [.13, .045, .022], [.13, .095, .065], [.15, .008, .010]], hi: [[.60, .40, .235], [.86, .84, .78], [.86, .80, .66], [.95, .34, .26]], spec: [.25, .7, .08, 1.] },
];
const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec4 aN; attribute vec4 aW; attribute vec4 aL; attribute vec4 aD; attribute vec4 aT;
varying vec3 vP, vN, vL, vD, vT; varying vec4 vW; varying vec2 vG; flat varying int vA;
void main(){
  vA = int(aN.w*2.4+.5); vec4 wp = modelMatrix * vec4(position,1.); vP = wp.xyz; vN = aN.xyz; vW = aW; vL = aL.rgb*aL.rgb*4.; vG = vec2(aL.a, aT.a); vD = aD.xyz; vT = aT.rgb*1.5;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
precision mediump sampler2DArray;
#define CUT .045
uniform sampler2DArray tDetail; uniform vec4 uLayer; uniform vec3 uLo[4]; uniform vec3 uHi[4]; uniform vec4 uSpec; uniform vec4 uDet; uniform float uGain;
varying vec3 vP, vN, vL, vD, vT; varying vec4 vW; varying vec2 vG; flat varying int vA;
void main(){
  vec3 N = normalize(vN), P = vP * .78125;
  float dist = distance(cameraPosition,vP);
  // ragged material borders: pick one layer per pixel from noise-perturbed weights. Most pixels have one clear winner and skip the noise.
  mediump vec4 w = vW; mediump float top = max(max(w.x,w.y),max(w.z,w.w));
  if(top<.80){ vec3 q = vP*vec3(5.1,4.3,5.7); float n1 = sin(q.x+1.7*sin(q.y*.9+q.z*.6))*sin(q.z*1.1+1.3*sin(q.x*.8+q.y)), n2 = sin(q.y*2.9+q.x*2.1+2.*n1)*sin(q.z*3.3-q.x*1.9);
    w += step(.02,vW)*vec4(n1*.18+n2*.08, -n1*.18-n2*.05, n2*.13, -n2*.12+n1*.05); }
  int id = 0; mediump float m = w.x; if(w.y>m){m=w.y;id=1;} if(w.z>m){m=w.z;id=2;} if(w.w>m){id=3;}
  float layer = uLayer[id];
  // second best weight: a thin grubby line where two materials meet, so the seam reads as dirt and not as a cut-out
  mediump float seam = 1.; if(top<.80){ mediump vec4 o = w; o[id] = 0.; seam = mix(.42,1.,smoothstep(0.,.16,m-max(max(o.x,o.y),max(o.z,o.w)))); }
  // a projection that adds less than a few percent is never sampled: usually 1 read instead of 3 (weights fade to 0 at the cut, so no seam)
  mediump vec3 b = abs(N); b *= b; b *= b; b /= b.x+b.y+b.z; b = max(b-CUT,0.); b /= b.x+b.y+b.z;
  // grain follows the limb: vA 0 = vertical, 1 = along x, 2 = along z
  vec2 ux = vA==2 ? P.yz : P.zy, uy = vA==1 ? P.zx : P.xz, uz = vA==1 ? P.yx : P.xy;
  mediump vec3 bump = vec3(0.); mediump float lum = 0.;
  if(b.x>0.){ mediump vec3 a = texture(tDetail, vec3(ux, layer)).rgb; mediump vec2 t=(a.xy*2.-1.)*vec2(1.,-1.); if(vA==2) t=t.yx; bump += b.x*vec3(0.,t.y,t.x); lum += a.z*b.x; }
  if(b.y>0.){ mediump vec3 a = texture(tDetail, vec3(uy, layer)).rgb; mediump vec2 t=(a.xy*2.-1.)*vec2(1.,-1.); if(vA==1) t=t.yx; bump += b.y*vec3(t.x,0.,t.y); lum += a.z*b.y; }
  if(b.z>0.){ mediump vec3 a = texture(tDetail, vec3(uz, layer)).rgb; mediump vec2 t=(a.xy*2.-1.)*vec2(1.,-1.); if(vA==1) t=t.yx; bump += b.z*vec3(t.x,t.y,0.); lum += a.z*b.z; }
  mediump vec3 n = normalize(N + bump);
  if(dist<5.){ vec2 uv = b.y>.5 ? uy : b.x>b.z ? ux : uz; mediump float l2 = texture(tDetail, vec3(uv*4.7, uDet[id])).b; lum += (l2-(uDet[id]>2.5?.72:.42))*.42*(1.-smoothstep(1.,5.,dist)); }
  vec3 alb = mix(uLo[id], uHi[id], lum) * vT * seam;
  // sun and lamps come baked as one colour + one direction
  vec3 D = normalize(vD+vec3(1e-4)); mediump float dn = dot(n,D), d0 = dot(N,D);
  float relief = clamp(1. + 1.15*(dn-d0), .25, 2.);
  vec3 col = alb*vL*relief*uGain;
  if(dist<18.){ vec3 H = normalize((cameraPosition-vP)/dist + D); float g = vG.x; col += vL*(pow(max(dot(n,H),0.), 10.+g*60.) * (g*1.5+.08) * uSpec[id] * smoothstep(-.1,.3,dn) * .55 * smoothstep(18.,12.,dist)); }
  col = mix(col, vT*vL*(.82+.18*lum), step(.5,vG.y));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
// Look per area. Fog/hemi/directional are blended as the player walks, so characters always sit in the baked light.
const LOOK = {
  lobby:  { fog: 0x120e0c, d: .020, sky: 0xb9a68c, gnd: 0x3a2a22, hi: 1.05, sun: 0xffb673, si: 1.1, dir: [.3, 1, .4] },
  forest: { fog: 0x20252d, d: .029, sky: 0x8fa9bd, gnd: 0x2e2a2b, hi: 1.0, sun: 0xa8cce6, si: 1.15, dir: [.52, .70, .38] },
  ward:   { fog: 0x0b130d, d: .034, sky: 0xa3bd98, gnd: 0x252c22, hi: .95, sun: 0xc6f0b4, si: 1.0, dir: [-.2, 1, .1] },
  room:   { fog: 0x150b09, d: .016, sky: 0xe0c2a6, gnd: 0x3c1c16, hi: 1.0, sun: 0xffc9a0, si: 1.2, dir: [.25, 1, .55] }, // the monster room (monsterroom.js): a lamp-lit meat locker
};

export async function buildWorld(scene, renderer) {
  const [J, bin, detail] = await Promise.all([getJSON('world.json'), getBin('world.bin'), loadDetail(), MeshoptDecoder.ready]);
  const U8 = new Uint8Array(bin);
  if (renderer) detail.anisotropy = Math.min(2, renderer.capabilities.getMaxAnisotropy());
  const root = new THREE.Group(); root.name = 'world'; scene.add(root);
  const mats = SETS.map(s => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, fog: true, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uLayer: { value: new THREE.Vector4(...s.layers) }, uLo: { value: s.lo.map(c => new V3(...c)) }, uHi: { value: s.hi.map(c => new V3(...c)) }, uDet: { value: new THREE.Vector4(...s.layers.map(l => DET[l])) }, uSpec: { value: new THREE.Vector4(...s.spec) }, uGain: { value: 1.55 } }]) });
    m.uniforms.tDetail = { value: detail }; return m;
  });
  const cells = [];
  for (const c of J.chunks) {
    const vb = new Uint8Array(c.nv * 28); MeshoptDecoder.decodeVertexBuffer(vb, c.nv, 28, U8.subarray(c.v[0], c.v[0] + c.v[1]));
    const ib = new Uint8Array(c.ni * 2); MeshoptDecoder.decodeIndexBuffer(ib, c.ni, 2, U8.subarray(c.i[0], c.i[0] + c.i[1]));
    const g = new THREE.BufferGeometry();
    const b16 = new THREE.InterleavedBuffer(new Int16Array(vb.buffer), 14), b8 = new THREE.InterleavedBuffer(new Int8Array(vb.buffer), 28), bu = new THREE.InterleavedBuffer(vb, 28);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(b16, 3, 0, true));
    g.setAttribute('aN', new THREE.InterleavedBufferAttribute(b8, 4, 8, true));
    g.setAttribute('aW', new THREE.InterleavedBufferAttribute(bu, 4, 12, true));
    g.setAttribute('aL', new THREE.InterleavedBufferAttribute(bu, 4, 16, true));
    g.setAttribute('aD', new THREE.InterleavedBufferAttribute(b8, 4, 20, true));
    g.setAttribute('aT', new THREE.InterleavedBufferAttribute(bu, 4, 24, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(ib.buffer), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, mats[c.s]); m.position.set(...c.C); m.scale.setScalar(32.767); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.name = c.a + c.c + c.s;
    root.add(m); cells.push({ m, a: c.a, b: c.a === 'ward' && J.pvs ? 1 << J.pvs.cells.indexOf(c.c) : 0 });
  }
  // ---- collision
  const C = J.col, cv = new Uint8Array(C.nv * 12); MeshoptDecoder.decodeVertexBuffer(cv, C.nv, 12, U8.subarray(C.v[0], C.v[0] + C.v[1]));
  const ci = new Uint8Array(C.ni * 4); MeshoptDecoder.decodeIndexSequence(ci, C.ni, 4, U8.subarray(C.i[0], C.i[0] + C.i[1]));
  const cp = new Float32Array(C.nv * 3), cq = new Int32Array(cv.buffer); for (let i = 0; i < cp.length; i++) cp[i] = cq[i] / 2000;
  const colliderGeometry = new THREE.BufferGeometry(); colliderGeometry.setAttribute('position', new THREE.BufferAttribute(cp, 3)); colliderGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(ci.buffer), 1));
  const vType = new Uint8Array(C.nv); { let a = 0; for (const r of C.ranges) { vType.fill(r[0], a, r[3]); a = r[3]; } }
  const SLIP = { meat: .32, ice: 1 }; // everything else has the normal Gorilla Tag grip
  const SURF = C.types.map(t => ({ type: t, slip: SLIP[t] ?? null }));
  let bvh = new MeshBVH(colliderGeometry, { maxLeafTris: 8 }); colliderGeometry.boundsTree = bvh;
  let cIdx = colliderGeometry.index.array, vTypes = vType;
  const surfaceOf = f => SURF[vTypes[cIdx[f * 3]]] || SURF[1];
  const _ray = new THREE.Ray(), HIT = { point: new V3(), normal: new V3(), distance: 0, faceIndex: 0 };
  function raycast(o, d, max = 100) {
    _ray.origin.copy(o); _ray.direction.copy(d).normalize();
    const h = bvh.raycastFirst(_ray, THREE.DoubleSide, 0, max); if (!h) return null;
    HIT.point.copy(h.point); HIT.normal.copy(h.face.normal); if (HIT.normal.dot(_ray.direction) > 0) HIT.normal.negate(); HIT.distance = h.distance; HIT.faceIndex = h.faceIndex; return HIT;
  }
  root.userData.raycast = raycast;
  // Rooms added by addRoom() (the monster room) count as the Stump for every rule: safe, no monsters, no bombs.
  const rooms = [], inRoom = p => { for (let i = 0; i < rooms.length; i++) if (rooms[i].containsPoint(p)) return true; return false; };
  // Areas added by addArea() (the Be the Monster maps, btmmaps.js): their own place for every rule, never safe, never the Stump.
  const areas = [], areaOf = p => { for (let i = 0; i < areas.length; i++) if (areas[i].box.containsPoint(p)) return areas[i].id; return null; };
  const areaAt = p => areaOf(p) || (inRoom(p) ? 'lobby' : p.x > 20.8 && p.z > -20 ? 'ward' : p.z < -22.5 ? 'forest' : 'lobby');

  // ---- scene mood
  const fog = scene.fog = new THREE.FogExp2(LOOK.lobby.fog, LOOK.lobby.d); scene.background = new THREE.Color(LOOK.lobby.fog);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1), sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(hemi, sun, sun.target);
  const LK = { ...LOOK }, T = {}, addLook = (k, l) => { LK[k] = l; T[k] = { fog: new THREE.Color(l.fog), sky: new THREE.Color(l.sky), gnd: new THREE.Color(l.gnd), sun: new THREE.Color(l.sun), dir: new V3(...l.dir).normalize() }; };
  for (const k in LOOK) addLook(k, LOOK[k]);
  const extras = await buildExtras(root, J, T);
  let first = true, wasZone = ''; const sunDir = new V3(0, 1, 0); let btm = null;
  const vis = { lobby: 1, tunnelF: 1, tunnelW: 1, forest: 1, ward: 1 };
  function update(dt, p) {
    const ar = areaOf(p), here = !ar && inRoom(p), a = ar || (here ? 'room' : areaAt(p)), l = LK[a], t = T[a], zone = ar || (here ? 'room' : 'world');
    const k = zone !== wasZone || first ? 1 : 1 - Math.exp(-dt * 2.2); first = false; wasZone = zone; // a room's or a hunt map's light comes on at once (you arrive through a blackout)
    fog.color.lerp(t.fog, k); fog.density += (l.d - fog.density) * k; scene.background.copy(fog.color);
    hemi.color.lerp(t.sky, k); hemi.groundColor.lerp(t.gnd, k); hemi.intensity += (l.hi - hemi.intensity) * k; sun.color.lerp(t.sun, k); sun.intensity += (l.si - sun.intensity) * k; sunDir.lerp(t.dir, k); sun.position.copy(p).addScaledVector(sunDir, 10); sun.target.position.copy(p); sun.target.updateMatrixWorld();
    // the tunnels bend twice: neither end can see the other (checked by validate.mjs)
    const inLobby = p.z > -8.6 && p.x < 8.6, inF = p.z <= -8.6 && p.x < 20, inW = p.x >= 8.6 && p.z > -20;
    const forest = p.z < -12.5 && !inW, ward = inW && p.x > 13.5;
    vis.forest = forest; vis.ward = ward; vis.lobby = inLobby || (inF && p.z > -19) || (inW && p.x < 17.5); vis.tunnelF = inLobby || inF; vis.tunnelW = inLobby || inW;
    if (here || ar) vis.forest = vis.ward = vis.lobby = vis.tunnelF = vis.tunnelW = false; // nothing of the maps can be seen from inside a room or a hunt map
    let mask = -1; if (ward && J.pvs) { const x = Math.min(20, Math.max(0, (p.x - 22) / 2 | 0)), z = Math.min(14, Math.max(0, (p.z + 15) / 2 | 0)); mask = J.pvs.mask[(p.y > 4 ? 315 : 0) + z * 21 + x]; }
    for (let i = 0; i < cells.length; i++) { const c = cells[i]; c.m.visible = !!vis[c.a] && (!c.b || (mask & c.b) !== 0); }
    extras.update(dt, p, vis, fog);
    if (btm) btm.update(dt, p); // shows the hunt map you're in, only that one
  }
  const v = a => new V3(...a);
  // no monster ever spawns in, enters or is allowed to hunt in here: the Stump and both its tunnels, right up to their mouths
  const isSafe = p => !areaOf(p) && (inRoom(p) || (!(p.x > 23.6 && p.z > -20) && !(p.z < -27.5)));
  const nav = J.nav ? { nodes: J.nav.p.map((p, i) => ({ p: v(p), n: v(J.nav.n[i]), area: J.nav.a[i] })), links: J.nav.l } : { nodes: [], links: [] };
  const sp = J.spawn || { lobby: { pos: [0, .05, 3.2], yaw: 0 }, forest: [{ pos: [0, .1, -32], yaw: 0 }], ward: [{ pos: [30, .1, 0], yaw: -Math.PI / 2 }] };
  const S = s => ({ pos: v(s.pos), yaw: s.yaw });
  // monsters start on open floor, far from the tunnel mouth and from each other
  const up = new V3(0, 1, 0), o = new V3(), farSpots = (area, mouth, count, ok) => {
    const c = nav.nodes.filter(k => { if (k.area !== area || k.n.y < .8 || k.p.distanceTo(mouth) < 14 || !ok(k.p)) return false; o.copy(k.p); o.y += .3; if (raycast(o, up, 1.6)) return false; for (let i = 0; i < 8; i++) { rdir.set(Math.cos(i * .785), 0, Math.sin(i * .785)); o.copy(k.p); o.y += .6; if (raycast(o, rdir, .75)) return false; } return true; }), out = [];
    while (out.length < count && c.length) { let b = 0, bd = -1; c.forEach((k, i) => { let d = k.p.distanceTo(mouth) * .8; for (const q of out) d = Math.min(d, k.p.distanceTo(q)); if (d > bd) { bd = d; b = i; } }); out.push(c.splice(b, 1)[0].p.clone()); } return out;
  }, rdir = new V3();
  const monsterSpawns = { forest: farSpots('forest', new V3(-.3, 0, -28), 10, p => p.y < 1.6), ward: farSpots('ward', new V3(24, 0, 0), 10, p => p.x > 25) };
  // A room somewhere the maps aren't (monsterroom.js): its box joins areaAt/isSafe/update, its solid parts join the collider.
  // Call before the Collider is built. parts: BufferGeometry[] in world space, userData.surface a collider type name ('metal'...).
  function addRoom(room) {
    if (room.box) rooms.push(room.box.clone());
    mergeParts(room.colliderParts);
  }
  // The Be the Monster maps (btmmaps.js createBtmMaps): like addRoom, before the Collider is built. Each map's box becomes an area
  // (areaAt -> its id, never safe, its own look), its parts join the collider, its spawns join spawn/monsterSpawns under its id,
  // and world.update() runs btm.update() (only the map you're in is drawn; everything else is hidden while you're in one).
  function addArea(b) {
    btm = api.btm = b; for (const m of b.list || Object.values(b.maps)) { areas.push({ id: m.id, box: m.box.clone() }); api.spawn[m.id] = m.spawns; api.monsterSpawns[m.id] = m.monsterSpawns.map(s => s.pos); }
    for (const k in b.looks || {}) addLook(k, b.looks[k]);
    mergeParts(b.parts); api.areaIds = areas.map(a => a.id);
  }
  function mergeParts(list) {
    const parts = (list || []).filter(g => g && g.attributes && g.attributes.position); if (!parts.length) return;
    const base = api.colliderGeometry.attributes.position.array, old = api.colliderGeometry.index.array; let nv = base.length / 3, ni = old.length;
    for (const g of parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(nv * 3), I = new Uint32Array(ni), Ty = new Uint8Array(nv); P.set(base); I.set(old); Ty.set(vTypes);
    let v = base.length / 3, i = old.length;
    for (const g of parts) {
      const a = g.attributes.position, t = Math.max(0, C.types.indexOf(g.userData.surface || 'concrete')), v0 = v;
      for (let k = 0; k < a.count; k++, v++) { P[v * 3] = a.getX(k); P[v * 3 + 1] = a.getY(k); P[v * 3 + 2] = a.getZ(k); Ty[v] = t; }
      if (g.index) for (let k = 0; k < g.index.count; k++) I[i++] = v0 + g.index.getX(k); else for (let k = 0; k < a.count; k++) I[i++] = v0 + k;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setIndex(new THREE.BufferAttribute(I, 1));
    bvh = new MeshBVH(geo, { maxLeafTris: 8 }); geo.boundsTree = bvh; cIdx = geo.index.array; vTypes = Ty; api.colliderGeometry = geo; api.bvh = bvh; // the BVH reorders faces, never vertices
  }
  // The baked light (what the world shader multiplies its colours by) averaged over the Stump's surface near p, for props that must sit in it.
  function lightAt(p, r = 1.2) {
    const out = new THREE.Color(0, 0, 0), q = new V3(); let n = 0;
    for (const c of cells) { const g = c.m.geometry; if (c.a !== areaAt(p) && !(c.a.startsWith('tunnel'))) continue; if (!g.boundingSphere) continue; q.copy(g.boundingSphere.center).applyMatrix4(c.m.matrixWorld); if (q.distanceTo(p) > g.boundingSphere.radius * 32.767 + r) continue;
      const P = g.attributes.position, L = g.attributes.aL; for (let k = 0; k < P.count; k++) { q.fromBufferAttribute(P, k).applyMatrix4(c.m.matrixWorld); if (q.distanceToSquared(p) > r * r) continue; const x = L.getX(k), y = L.getY(k), z = L.getZ(k); out.r += x * x * 4; out.g += y * y * 4; out.b += z * z * 4; n++; } }
    return n ? out.multiplyScalar(1.55 / n) : out.setRGB(.6, .5, .42);
  }
  const api = { group: root, colliderGeometry, bvh, surfaceOf, addRoom, addArea, areaIds: [], ambienceOf: a => (btm && btm.amb && btm.amb[a]) || a, inRoom, lightAt, spawn: { lobby: S(sp.lobby), forest: sp.forest.map(S), ward: sp.ward.map(S) }, nav, areaAt, isSafe, monsterSpawns,
    generators: extras.generators, exits: extras.exits, terminalPos: v(J.terminal?.pos || [-2.1, 0, 1.5]), terminalYaw: J.terminal?.yaw ?? 1, killY: -8, update, raycast, lights: { hemi, sun } };
  return api;
}

async function buildExtras(root, J, T) {
  const up = [];
  const img = await loadBitmap('world-decals.webp'), dt = new THREE.Texture(img); dt.colorSpace = THREE.SRGBColorSpace; dt.flipY = false; dt.anisotropy = 4; dt.needsUpdate = true;
  // ---- decals: one mesh per area, lit by the light baked at that spot
  const D = J.decals || [], groups = { lobby: [], ward: [] };
  for (const d of D) (d.p[0] > 23 ? groups.ward : groups.lobby).push(d);
  const dmat = new THREE.MeshBasicMaterial({ map: dt, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const N = new V3(), U = new V3(), R = new V3(), P = new V3();
  for (const k in groups) {
    const a = groups[k]; if (!a.length) continue; const pos = [], uv = [], col = [], idx = [];
    a.forEach((d, i) => { N.set(...d.n); U.set(...d.u); R.crossVectors(U, N).normalize(); P.set(...d.p).addScaledVector(N, .008);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(P.x + R.x * x * d.w / 2 + U.x * y * d.h / 2, P.y + R.y * x * d.w / 2 + U.y * y * d.h / 2, P.z + R.z * x * d.w / 2 + U.z * y * d.h / 2); uv.push(d.uv[0] + (x + 1) / 2 * d.uv[2], d.uv[1] + (1 - y) / 2 * d.uv[3]); col.push(...d.l.map(q => Math.min(1.6, q * 1.5 + .02))); }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, dmat); m.renderOrder = 1; root.add(m); up.push((dt, p, v) => { m.visible = !!v[k]; });
  }
  // ---- light glow cards (instanced, additive, fade when very near)
  const GL = J.glows || [];
  const fogU = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const time = { value: 0 };
  const mkGlow = (list, key) => {
    if (!list.length) return; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(q => [q[0], q[1], q[2], q[6]])), 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(q => [q[3], q[4], q[5], q[7]])), 4));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uT: time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec4 iP,iC; uniform float uT; varying vec2 vU; varying vec3 vC; void main(){ vU=position.xy; vec4 c=viewMatrix*vec4(iP.xyz,1.); float d=-c.z; float f=1.; if(iC.w>0.){ float t=uT+iC.w*7.; f=.82+.18*sin(t*3.1+sin(t*7.3)*1.7); f*=mix(1.,.35,step(.965,fract(sin(floor(t*9.)*12.9898)*43758.5))); } vC=iC.rgb*f*smoothstep(.25,max(1.3,iP.w*.9),d)*exp(-d*.032); c.xy+=position.xy*iP.w; c.xyz*=1.-min(.3,iP.w*.3)/max(d,.5); gl_Position=projectionMatrix*c; }',
      fragmentShader: 'varying vec2 vU; varying vec3 vC; void main(){ float r=length(vU); float a=pow(max(0.,1.-r),2.6)*.42+pow(max(0.,1.-r*3.),2.)*.25; gl_FragColor=vec4(vC*a,1.); }' }));
    m.frustumCulled = false; m.renderOrder = 5; root.add(m); up.push((dt, p, v) => { m.visible = !!v[key]; });
  };
  mkGlow(GL.filter(q => q[0] > 23.5 && q[2] > -20), 'ward'); // a little low mist in the gutter and the hollows (same draw as the lamps)
  const mist = []; for (let i = 0; i < 11; i++) { const z = -33 - i * 5.6; mist.push([9 * Math.sin((z + 62) * .085) + 7, .15, z, .030, .040, .050, 4.6 + (i % 3), -1]); }
  mkGlow(GL.filter(q => q[2] < -24).concat(mist), 'forest'); mkGlow(GL.filter(q => q[2] >= -24 && q[0] <= 23.5), 'lobby');
  // ---- dusk sky over Gutterwood: gradient, torn cloud, cold moon, far dead treeline
  {
    const g = new THREE.SphereGeometry(1, 32, 16); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uT: time },
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position*50.,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 vD; uniform float uT;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return n(p)*.5+n(p*2.1+3.)*.27+n(p*4.3+9.)*.15+n(p*8.7)*.08; }
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); float w=smoothstep(-.4,1.,-d.x*.95+d.z*.1);
 vec3 hor=mix(vec3(.075,.085,.105),vec3(.50,.185,.075),w), mid=mix(vec3(.045,.060,.085),vec3(.17,.085,.085),w), top=vec3(.012,.022,.040);
 vec3 c=mix(hor,mid,smoothstep(0.,.28,y)); c=mix(c,top,smoothstep(.2,.95,y));
 vec2 q=d.xz/(y+.22); float cl=fb(q*vec2(.9,1.5)+uT*.004); float s=smoothstep(.42,.74,cl); c=mix(c,mix(hor*1.35,vec3(.035,.045,.062),smoothstep(.0,.6,y)),s*.75);
 vec3 M=normalize(vec3(.52,.70,.38)); float md=dot(d,M); float disc=smoothstep(.9966,.9972,md); float cr=fb(d.xy*46.); c+=disc*vec3(.52,.55,.50)*(.35+1.05*smoothstep(.3,.7,cr))*(1.-s*.6); c+=vec3(.22,.30,.36)*pow(max(md,0.),90.)*.7+vec3(.06,.09,.12)*pow(max(md,0.),10.);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}` }));
    m.frustumCulled = false; m.renderOrder = -5; root.add(m); up.push((dt, p, v) => { m.visible = !!v.forest; });
  }
  // ---- cold light falling through the hole in the Stump's crown
  {
    const g = new THREE.CylinderGeometry(1.35, 3.0, 14.4, 28, 1, true); g.translate(0, 7.6, 0);
    const shaft = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: time },
      vertexShader: 'varying vec2 vU; varying vec3 vN,vV; void main(){ vU=uv; vec4 p=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-p.xyz; gl_Position=projectionMatrix*p; }',
      fragmentShader: 'varying vec2 vU; varying vec3 vN,vV; uniform float uT; void main(){ float e=abs(dot(normalize(vN),normalize(vV))); float s=.7+.3*sin(vU.x*50.3+sin(vU.x*22.+uT*.2)*2.); gl_FragColor=vec4(vec3(.20,.31,.40)*pow(e,2.2)*s*pow(vU.y,1.3)*.36*smoothstep(.3,1.6,length(vV)),1.); }' }));
    shaft.renderOrder = 4; root.add(shaft);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(3.2, 20), new THREE.MeshBasicMaterial({ color: 0x6f93aa, fog: false })); cap.rotation.x = Math.PI / 2; cap.position.y = 15.3; root.add(cap);
    up.push((dt, p, v) => { shaft.visible = cap.visible = !!v.lobby; });
  }
  // ---- generators: five lamps, cranked flywheel
  const G = J.generators || [], n = G.length, mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(1, 1, 1), Y = new V3(0, 1, 0);
  const lampM = new THREE.InstancedMesh(new THREE.SphereGeometry(.036, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), Math.max(1, n * 5));
  const wheelG = wheelGeometry(), steel = new THREE.MeshStandardMaterial({ color: 0x9a8a5c, roughness: .55, metalness: .5 });
  const wheel = new THREE.InstancedMesh(wheelG, steel, Math.max(1, n)); const crank = new THREE.InstancedMesh(crankGeometry(), steel, Math.max(1, n));
  root.add(lampM, wheel, crank); lampM.frustumCulled = wheel.frustumCulled = crank.frustumCulled = false; up.push((dt, p, v) => { lampM.visible = wheel.visible = crank.visible = !!v.ward; });
  const off = new THREE.Color(.10, .03, .02), amber = new THREE.Color(1.0, .55, .10), green = new THREE.Color(.35, 1.0, .35), cc = new THREE.Color(), Z = new V3(0, 0, 1), q2 = new THREE.Quaternion();
  const generators = G.map((d, i) => {
    const st = { p: 0, on: false, a: 0, ca: 0, sp: 0 }; const pos = new V3(...d.pos), wp = new V3(...d.wheel), cp = new V3(...d.crank), yq = new THREE.Quaternion().setFromAxisAngle(Y, d.yaw);
    const paint = () => { for (let k = 0; k < 5; k++) { const t = Math.min(1, Math.max(0, st.p * 5 - k)); lampM.setColorAt(i * 5 + k, st.on ? cc.copy(green) : cc.copy(off).lerp(amber, t)); } lampM.instanceColor.needsUpdate = true; };
    d.lights.forEach((l, k) => lampM.setMatrixAt(i * 5 + k, mt.makeTranslation(l[0], l[1], l[2]))); paint();
    const spin = () => { q2.setFromAxisAngle(X1, st.a); q.copy(yq).multiply(q2); wheel.setMatrixAt(i, mt.compose(wp, q, sc)); q2.setFromAxisAngle(Z, st.ca); q.copy(yq).multiply(q2); crank.setMatrixAt(i, mt.compose(cp, q, sc)); wheel.instanceMatrix.needsUpdate = crank.instanceMatrix.needsUpdate = true; };
    spin(); let last = 0;
    up.push((dt, p, v) => { if (st.on) st.sp += (14 - st.sp) * Math.min(1, dt); else { if (st.p > last) st.sp = Math.min(7, st.sp + dt * 22); last = st.p; st.sp *= Math.exp(-dt * 1.6); } if (st.sp > .02 && v.ward) { st.a += st.sp * dt; if (!st.on) st.ca -= st.sp * dt; spin(); } });
    return { pos, setProgress(x) { x = Math.min(1, Math.max(0, x)); if (Math.abs(x - st.p) < .002 && x !== 1 && x !== 0) return; st.p = x; paint(); }, setOn(b) { if (st.on === !!b) return; st.on = !!b; if (!b) st.sp = 0; paint(); }, get on() { return st.on; }, object: lampM };
  });
  // ---- shutters. The shutter plane is a permanent collider; opening reveals a wall of light.
  const exits = (J.exits || []).map(e => {
    const grp = new THREE.Group(); grp.position.set(...e.c); grp.rotation.y = Math.atan2(e.n[0], e.n[2]); root.add(grp);
    const sh = new THREE.Mesh(shutterGeometry(e.w, e.h), new THREE.MeshStandardMaterial({ color: 0x747c6e, roughness: .6, metalness: .45 })); sh.position.z = .035;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(e.w, e.h), new THREE.ShaderMaterial({ uniforms: { uT: time, uA: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vU; uniform float uT,uA; void main(){ float r=.8+.2*sin(vU.x*26.+sin(uT+vU.x*9.)*1.5); vec3 c=mix(vec3(1.,.80,.46),vec3(1.,.96,.84),vU.y*.6+r*.3); gl_FragColor=vec4(c*uA,1.); }' })); glow.position.z = -.005;
    grp.add(sh, glow); const st = { t: 0, k: 0 };
    up.push((dt, p, v) => { grp.visible = !!v.ward; glow.visible = st.k > .001; if (st.k !== st.t) { st.k += Math.sign(st.t - st.k) * Math.min(Math.abs(st.t - st.k), dt * .45); const y = Math.max(.04, 1 - st.k * .96); sh.scale.y = y; sh.position.y = (1 - y) * e.h / 2; glow.material.uniforms.uA.value = Math.min(1, st.k * 2); } });
    return { pos: new V3(...e.pos), setOpen(b) { st.t = b ? 1 : 0; }, get open() { return st.t === 1; }, object: grp };
  });
  return { generators, exits, update(dt, p, v) { time.value = (time.value + dt) % 1000; for (let i = 0; i < up.length; i++) up[i](dt, p, v); } };
}
const X1 = new V3(1, 0, 0);
function merge(parts) { // small helper: merge non-indexed copies
  const pos = [], nor = []; for (const g0 of parts) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
function wheelGeometry() { const a = [new THREE.TorusGeometry(.33, .045, 8, 24).rotateY(Math.PI / 2), new THREE.CylinderGeometry(.075, .075, .12, 12).rotateZ(Math.PI / 2)]; for (let i = 0; i < 5; i++) a.push(new THREE.CylinderGeometry(.018, .026, .3, 6).translate(0, .17, 0).rotateX(i * 1.2566)); return merge(a); }
function crankGeometry() { return merge([new THREE.CylinderGeometry(.045, .05, .10, 12).rotateX(Math.PI / 2), new THREE.CapsuleGeometry(.024, .20, 4, 8).translate(0, .10, .045), new THREE.CapsuleGeometry(.032, .13, 5, 10).rotateX(Math.PI / 2).translate(0, .21, .13)]); }
function shutterGeometry(w, h) {
  const n = 18, pos = [], nor = [], idx = [], prof = [[0, 0, -.6], [.25, .030, .3], [.5, .036, 1], [.8, .024, 1], [1, 0, .6]];
  for (let s = 0; s < n; s++) for (const [t, z, k] of prof) for (const x of [-1, 1]) { pos.push(x * w / 2, -h / 2 + (s + t) * h / n, z); const l = Math.hypot(k - .4, 1); nor.push(0, (k - .5) / l, 1 / l); }
  const c = prof.length; for (let s = 0; s < n; s++) for (let i = 0; i < c - 1; i++) { const a = (s * c + i) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
