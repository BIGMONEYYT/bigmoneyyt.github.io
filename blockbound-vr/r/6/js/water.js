// BLOCKBOUND water surface material: flat mesh (surface 2/16 below the block top), the waves live in the fragment shader:
// a few travelling sine ripples bend the normal, fresnel mixes in the sky colour, a tight highlight glints toward the sun.
// Vertex attribute aLight = sqrt(sky light) from the mesher, so water in caves stays dark; aBlk = sqrt(block light)
// (torches, update 6): the water takes whichever is brighter, daylight or warm firelight.
import * as THREE from 'three';

const VERT = `#include <common>
#include <fog_pars_vertex>
attribute float aLight; attribute float aBlk;
varying vec3 vW; varying vec3 vN; varying float vL; varying float vB;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz; vN = normal; vL = aLight * aLight; vB = aBlk * aBlk;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `#include <common>
#include <fog_pars_fragment>
uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uDeep; uniform vec3 uAmbient;
varying vec3 vW; varying vec3 vN; varying float vL; varying float vB;
vec2 ripple(vec2 p, vec2 d, float f, float s, float a){ return d * (cos(dot(p, d) * f + uTime * s) * f * a); }
void main(){
  vec3 n = normalize(vN);
  float dist = distance(cameraPosition, vW);
  if (n.y > 0.5) {
    vec2 p = vW.xz, g = vec2(0.0);
    float near = 1.0 - smoothstep(20.0, 60.0, dist);
    g += ripple(p, vec2(0.8, 0.6), 0.55, 1.1, 0.08);
    g += ripple(p, vec2(-0.55, 0.835), 1.3, 1.7, 0.045);
    g += ripple(p, vec2(0.196, -0.98), 2.7, 2.4, 0.022 * near);
    g += ripple(p, vec2(-0.93, -0.37), 4.9, 3.3, 0.012 * near);
    g += ripple(p, vec2(0.6, -0.8), 8.3, 4.1, 0.006 * near);
    n = normalize(vec3(-g.x, 1.0, -g.y));
  }
  vec3 V = normalize(cameraPosition - vW);
  float below = step(dot(V, vN), 0.0);
  if (below > 0.5) n = -n;
  float ndv = clamp(dot(n, V), 0.0, 1.0);
  float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uHorizon, uZenith, clamp(R.y * 1.6, 0.0, 1.0));
  float sunUp = smoothstep(-0.05, 0.1, uSunDir.y);
  vec3 body = uDeep * (uAmbient + uSunCol * max(uSunDir.y, 0.0) * 0.35);
  vec3 col = mix(body, sky, fres * (1.0 - below * 0.7)) * vL;
  float glint = pow(max(dot(R, uSunDir), 0.0), 220.0) * 4.0 + pow(max(dot(R, uSunDir), 0.0), 24.0) * 0.12;
  col += uSunCol * glint * vL * sunUp * (1.0 - below);
  col = max(col, (uDeep * 1.8 + vec3(0.08, 0.1, 0.12)) * vec3(1.0, 0.8, 0.56) * vB);
  float alpha = mix(0.68, 0.94, fres) + glint * 0.2;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWaterMaterial() {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
      uZenith: { value: new THREE.Color(0.3, 0.5, 0.9) }, uHorizon: { value: new THREE.Color(0.6, 0.75, 0.9) },
      uDeep: { value: new THREE.Color('#1d5a78') }, uAmbient: { value: new THREE.Color(0.6, 0.65, 0.75) },
    }]),
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide, fog: true,
  });
  m.name = 'water';
  return m;
}
