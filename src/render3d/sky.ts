import * as THREE from 'three';
import { MIRROR, type Pipeline } from './pipeline';

export interface SkyLook {
  zenith: number; horizon: number; ground: number; glow: number;
  /** 0 clear to 1 overcast. */
  clouds: number; cloudLit: number; cloudDark: number;
  stars: number; disc: number;
}
/** Sky dome with drifting fractal clouds, a sun or moon, and stars. */
export function createSky(look: SkyLook, sun: THREE.Vector3, time: { value: number }): THREE.Mesh {
  const c = (hex: number) => ({ value: new THREE.Color(hex) });
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: {
      zenith: c(look.zenith), horizon: c(look.horizon), ground: c(look.ground), glow: c(look.glow), lit: c(look.cloudLit), dark: c(look.cloudDark),
      cover: { value: look.clouds }, stars: { value: look.stars }, disc: { value: look.disc }, sun: { value: sun.clone().normalize() }, time,
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */ `
varying vec3 vDir;
uniform vec3 zenith, horizon, ground, glow, lit, dark, sun;
uniform float cover, stars, disc, time;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += noise(p) * a; p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  float s = max(dot(d, sun), 0.0);
  vec3 c = mix(horizon, zenith, pow(up, 0.42));
  c += glow * (pow(s, 5.0) * 0.28 + pow(s, 60.0) * 0.5) * (disc > 0.0 ? 1.0 : 0.25);
  vec2 cell = d.xz / (abs(d.y) + 0.35) * 130.0;
  vec2 q = fract(cell) - 0.5;
  float star = step(0.985, hash(floor(cell))) * smoothstep(0.22, 0.0, length(q)) * stars * smoothstep(0.04, 0.3, d.y);
  vec2 p = d.xz / (up + 0.14) * 0.9 + time * 0.004;
  float n = fbm(p * 1.3);
  float shape = smoothstep(1.0 - cover, 1.28 - cover * 0.9, n + 0.28) * smoothstep(0.0, 0.12, d.y);
  float shade = clamp((n - fbm(p * 1.3 + sun.xz * 0.22)) * 3.2 + 0.5, 0.0, 1.0);
  vec3 cloud = mix(dark, lit, shade) * (1.0 + glow * pow(s, 8.0) * 1.4);
  c = mix(c + star * 2.4, cloud, shape * 0.92);
  c += glow * smoothstep(0.99955, 0.9998, s) * disc * (1.0 - shape * 0.9);
  c = mix(c, ground, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(c, 1.0);
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m);
  sky.frustumCulled = false;
  sky.layers.enable(MIRROR);
  sky.renderOrder = 10; // after solid objects, so hidden sky costs nothing
  return sky;
}

/** Reads the mirror pass. Pair with `mirrorUniforms`. */
export const MIRROR_GLSL = /* glsl */ `
uniform sampler2D tMirror; uniform mat4 mirrorMatrix; uniform float mirrorOn; uniform float clock; uniform float rainy;
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** Rings from raindrops, as a small tilt of the surface. */
vec2 ripples(vec2 p) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = p * (2.2 + float(i)) + float(i) * 17.3, id = floor(q), f = fract(q) - 0.5;
    float t = fract(clock * 1.3 + hash21(id)), r = length(f);
    float w = sin((r - t * 0.5) * 42.0) * smoothstep(0.09, 0.0, abs(r - t * 0.5)) * (1.0 - t);
    sum += f / max(r, 0.01) * w;
  }
  return sum;
}
vec3 mirrorAt(vec3 world, vec2 tilt) {
  vec4 q = mirrorMatrix * vec4(world.x, 0.0, world.z, 1.0);
  vec2 uv = q.xy / q.w + tilt;
  return texture2D(tMirror, clamp(uv, 0.002, 0.998)).rgb;
}`;
export const mirrorUniforms = (p: Pipeline, on: { value: number }, rain: boolean) => ({
  tMirror: p.shared.mirror, mirrorMatrix: p.shared.mirrorMatrix, mirrorOn: on, clock: p.shared.time, rainy: { value: rain ? 1 : 0 },
});
