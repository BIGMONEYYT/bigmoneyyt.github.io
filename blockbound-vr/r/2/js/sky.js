// BLOCKBOUND sky: gradient dome with sun, moon and stars, a drifting layer of chunky clouds, and the day/night colours.
// timeOfDay convention (world.timeOfDay): 0 = sunrise (sun on the +x horizon), 0.25 = noon, 0.5 = sunset, 0.75 = midnight.
import * as THREE from 'three';

const C = (h) => new THREE.Color(h);
// keys by sun elevation (sunDir.y): night, deep dusk, dusk, golden hour, morning, day
const E = [-0.35, -0.12, -0.02, 0.07, 0.22, 0.5];
const K = {
  zenith: ['#060b1a', '#111a3a', '#2c3870', '#4d72b2', '#4a86d0', '#3c7bd6'].map(C),
  horizon: ['#101a33', '#2b3458', '#b06a62', '#f0ae78', '#b8d2ec', '#a9cff2'].map(C),
  sun: ['#000000', '#000000', '#ff6a30', '#ffae70', '#ffe3c2', '#fff3e2'].map(C),
  hemiSky: ['#3c4f8a', '#44527f', '#7a7496', '#aab4d2', '#a9c6ee', '#a8c8f4'].map(C),
  hemiGround: ['#1c1b22', '#241f24', '#4d3b33', '#6b5240', '#6e5a44', '#72604a'].map(C),
  cloud: ['#283049', '#3c3f5a', '#c08a86', '#f4c49c', '#f3efe8', '#f7f4ee'].map(C),
};
const NUM = { sunI: [0, 0, 0.12, 1.3, 2.5, 3.0], hemiI: [0.62, 0.62, 0.72, 0.95, 1.1, 1.15], moonI: [0.5, 0.32, 0.05, 0, 0, 0] };
function keyAt(e) { let i = 0; while (i < E.length - 2 && e > E[i + 1]) i++; let t = (e - E[i]) / (E[i + 1] - E[i]); t = Math.max(0, Math.min(1, t)); return [i, t * t * (3 - 2 * t)]; }

const SKY_VERT = `varying vec3 vDir;
void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = `uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunCol; uniform vec3 uSunDir; uniform vec3 uMoonDir;
uniform float uNight; uniform float uTime;
varying vec3 vDir;
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, uGround, smoothstep(0.0, -0.3, h));
  float sd = dot(d, uSunDir);
  col += uSunCol * (pow(max(sd, 0.0), 10.0) * 0.28 + pow(max(sd, 0.0), 120.0) * 0.6) * smoothstep(-0.3, 0.0, h);
  col = mix(col, uSunCol * 3.5 + vec3(0.3), smoothstep(0.99905, 0.99935, sd));
  if (uNight > 0.01) {
    float md = dot(d, uMoonDir);
    float moon = smoothstep(0.99935, 0.9996, md);
    float spots = hash3(floor(d * 700.0));
    col += vec3(0.05, 0.07, 0.12) * pow(max(md, 0.0), 60.0) * uNight;
    col = mix(col, vec3(0.82, 0.86, 0.95) * (0.82 + 0.18 * spots), moon * uNight);
    vec3 q = floor(d * 240.0);
    float s = hash3(q);
    float star = step(0.9972, s) * (0.55 + 0.45 * sin(uTime * (1.5 + s * 3.0) + s * 90.0));
    col += vec3(0.9, 0.92, 1.0) * star * uNight * smoothstep(0.02, 0.25, h) * (1.0 - moon);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;
const CLOUD_VERT = `varying vec3 vW; varying vec3 vN;
void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const CLOUD_FRAG = `uniform vec3 uCol; uniform vec3 uHorizon; uniform vec3 uSunDir;
varying vec3 vW; varying vec3 vN;
void main(){
  float d = length(vW.xz - cameraPosition.xz);
  float a = 0.9 * (1.0 - smoothstep(150.0, 232.0, d));
  if (a < 0.01) discard;
  vec3 n = normalize(vN);
  float sh = 0.74 + 0.26 * max(n.y, 0.0) - 0.14 * max(-n.y, 0.0) + 0.1 * max(dot(n, uSunDir), 0.0);
  vec3 c = mix(uCol * sh, uHorizon, smoothstep(50.0, 230.0, d) * 0.75);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

// A tileable field of flat box clouds (period SPAN metres), faces between neighbouring cloud cells left out.
function cloudGeometry(seed = 7) {
  const N = 40, CELL = 12, TH = 4, lat = 10, g = new Float32Array(lat * lat);
  let a = seed | 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const g2 = Float32Array.from({ length: 400 }, rnd);
  const sample = (G, p, x, z) => { const f = x / (N / p), h = z / (N / p), i = Math.floor(f), j = Math.floor(h), tx = f - i, tz = h - j, at = (u, v) => G[((v % p) + p) % p * p + ((u % p) + p) % p]; const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz); return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sz) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sz; };
  const on = new Uint8Array(N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) on[x + z * N] = sample(g, lat, x, z) * 0.75 + sample(g2, 20, x, z) * 0.25 > 0.6 ? 1 : 0;
  const at = (x, z) => on[((x % N) + N) % N + (((z % N) + N) % N) * N];
  const P = [], Nn = [];
  const quad = (a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) { P.push(...v); Nn.push(...n); } };
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!at(x, z)) continue;
    const X = x * CELL, Z = z * CELL, X1 = X + CELL, Z1 = Z + CELL;
    quad([X, TH, Z], [X, TH, Z1], [X1, TH, Z1], [X1, TH, Z], [0, 1, 0]);
    quad([X, 0, Z], [X1, 0, Z], [X1, 0, Z1], [X, 0, Z1], [0, -1, 0]);
    if (!at(x + 1, z)) quad([X1, 0, Z1], [X1, 0, Z], [X1, TH, Z], [X1, TH, Z1], [1, 0, 0]);
    if (!at(x - 1, z)) quad([X, 0, Z], [X, 0, Z1], [X, TH, Z1], [X, TH, Z], [-1, 0, 0]);
    if (!at(x, z + 1)) quad([X, 0, Z1], [X1, 0, Z1], [X1, TH, Z1], [X, TH, Z1], [0, 0, 1]);
    if (!at(x, z - 1)) quad([X1, 0, Z], [X, 0, Z], [X, TH, Z], [X1, TH, Z], [0, 0, -1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  geo.computeBoundingSphere();
  return { geo, span: N * CELL };
}

export function createSky(scene, { seed = 7 } = {}) {
  const uniforms = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uNight: { value: 0 }, uTime: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(360, 32, 16), new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false }));
  dome.name = 'sky'; dome.renderOrder = -1000; dome.frustumCulled = false;
  const cu = { uCol: { value: new THREE.Color(1, 1, 1) }, uHorizon: uniforms.uHorizon, uSunDir: uniforms.uSunDir };
  const cg = cloudGeometry(seed);
  const clouds = new THREE.Mesh(cg.geo, new THREE.ShaderMaterial({ uniforms: cu, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  clouds.name = 'clouds'; clouds.frustumCulled = false; clouds.renderOrder = 5;
  if (scene) scene.add(dome, clouds);
  const state = {
    sunDir: new THREE.Vector3(1, 0, 0), moonDir: new THREE.Vector3(-1, 0, 0), zenith: uniforms.uZenith.value, horizon: uniforms.uHorizon.value,
    sunCol: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), fog: new THREE.Color(),
    sunI: 0, moonI: 0, hemiI: 1, night: 0, elevation: 0,
  };
  let drift = 0, time = 0;
  const mixK = (list, i, t, out) => out.copy(list[i]).lerp(list[i + 1], t);
  const mixN = (list, i, t) => list[i] + (list[i + 1] - list[i]) * t;
  function update(dt, camPos, tod) {
    time += dt; drift += dt * 1.3;
    const a = tod * Math.PI * 2;
    state.sunDir.set(Math.cos(a), Math.sin(a), 0.3).normalize();
    state.moonDir.set(-Math.cos(a), -Math.sin(a), 0.3).normalize();
    const e = state.elevation = state.sunDir.y, [i, t] = keyAt(e);
    mixK(K.zenith, i, t, state.zenith); mixK(K.horizon, i, t, state.horizon);
    mixK(K.sun, i, t, state.sunCol); mixK(K.hemiSky, i, t, state.hemiSky); mixK(K.hemiGround, i, t, state.hemiGround); mixK(K.cloud, i, t, cu.uCol.value);
    state.sunI = mixN(NUM.sunI, i, t); state.hemiI = mixN(NUM.hemiI, i, t); state.moonI = mixN(NUM.moonI, i, t);
    state.night = Math.max(0, Math.min(1, (0.04 - e) / 0.2));
    state.fog.copy(state.horizon); // distant terrain melts into the dome's horizon
    uniforms.uGround.value.copy(state.horizon).multiplyScalar(0.86);
    uniforms.uSunCol.value.copy(state.sunCol).multiplyScalar(e > -0.05 ? 1 : 0);
    uniforms.uSunDir.value.copy(state.sunDir); uniforms.uMoonDir.value.copy(state.moonDir); uniforms.uNight.value = state.night; uniforms.uTime.value = time;
    if (camPos) {
      dome.position.copy(camPos);
      const span = cg.span, kx = Math.round((camPos.x - drift) / span), kz = Math.round(camPos.z / span);
      clouds.position.set(drift + kx * span - span / 2, 108, kz * span - span / 2);
    }
    return state;
  }
  return { dome, clouds, state, update, uniforms };
}
