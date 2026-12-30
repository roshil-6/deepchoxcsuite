import * as THREE from 'three';
import { ParticleSystem } from '@/sdk/particles';
import type { Pipeline } from './pipeline';

/** Hides a fragment behind the scene, fading as it gets close to a surface. */
const SOFT = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 resolution;
uniform vec2 nearFar;
float linearZ(float d) { return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x)); }
float soft(float mine, float range) { return clamp((linearZ(texture2D(tDepth, gl_FragCoord.xy / resolution).r) - mine) / range, 0.0, 1.0); }`;
const softUniforms = (p: Pipeline) => ({ tDepth: p.shared.depth, resolution: p.shared.resolution, nearFar: p.shared.nearFar, time: p.shared.time });

/** Draws a ParticleSystem as soft sprites. `glow` adds light instead of covering what is behind. */
export class ParticleCloud {
  readonly system: ParticleSystem;
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(pipeline: Pipeline, capacity: number, glow: boolean) {
    this.system = new ParticleSystem(capacity);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.system.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(this.system.colour, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.system.size, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: softUniforms(pipeline),
      defines: glow ? { GLOW: 1 } : {},
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
attribute vec4 tint; attribute float size;
uniform vec2 resolution;
varying vec4 vTint; varying float vZ; varying float vSeed;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vTint = tint; vZ = -p.z; vSeed = fract(position.x * 0.37 + position.z * 0.61);
  gl_Position = projectionMatrix * p;
  gl_PointSize = min(size * resolution.y * projectionMatrix[1][1] * 0.5 / max(0.4, vZ), resolution.y * 0.7);
}`,
      fragmentShader: SOFT + /* glsl */ `
varying vec4 vTint; varying float vZ; varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  #ifdef GLOW
    gl_FragColor = vec4(vTint.rgb * pow(1.0 - r, 2.0) * vTint.a * soft(vZ, 0.15), 1.0);
  #else
    float n = cloud(q * 2.2 + vSeed * 40.0) * 0.65 + cloud(q * 5.0 + vSeed * 90.0) * 0.35;
    float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9) * vTint.a * soft(vZ, 0.7) * smoothstep(0.6, 2.4, vZ);
    // Lit from above, darker underneath.
    gl_FragColor = vec4(vTint.rgb * (1.08 - 0.3 * q.y) * (0.8 + 0.4 * n), a);
  #endif
}`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    pipeline.fx.add(this.points);
  }
  update(dt: number): void {
    this.system.update(dt);
    const { geometry } = this.points;
    geometry.setDrawRange(0, this.system.count);
    this.points.visible = this.system.count > 0;
    for (const [name, n] of [['position', 3], ['tint', 4], ['size', 1]] as const) {
      const a = geometry.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.system.count * n);
      a.needsUpdate = true;
    }
  }
}

/** Falling rain in a box that follows each camera. Streaks lean with the car's speed. */
export function createRain(pipeline: Pipeline, count: number, colour: THREE.Color, /** Metres a second. Slow falls look like snow. */ fall = 13): THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const seed = new Float32Array(count * 2 * 4);
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    seed.set([...s, 0, ...s, 1] as number[], i * 8);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: { ...softUniforms(pipeline), colour: { value: colour }, velocity: { value: new THREE.Vector3() }, speed: { value: fall } },
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec4 seed; uniform float time, speed; uniform vec3 velocity; varying float vZ; varying float vA;
void main() {
  vec3 fall = vec3(1.6 + (15.0 - speed) * 0.12 * sin(seed.y * 40.0), -speed - seed.x * speed * 0.31, 0.9);
  vec3 box = vec3(34.0, 17.0, 34.0);
  vec3 p = seed.xyz * box + fall * time;
  p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
  p -= (fall - velocity) * (speed < 5.0 ? 0.005 : 0.022) * seed.w;
  vec4 v = viewMatrix * vec4(p, 1.0);
  vZ = -v.z; vA = (1.0 - seed.w) * smoothstep(0.5, 2.5, vZ) * smoothstep(18.0, 8.0, vZ);
  gl_Position = projectionMatrix * v;
}`,
    fragmentShader: SOFT + /* glsl */ `
uniform vec3 colour; varying float vZ; varying float vA;
void main() { gl_FragColor = vec4(colour * vA * soft(vZ, 0.3), 1.0); }`,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  pipeline.fx.add(lines);
  return lines;
}

/** Tyre marks: a ring of quads laid on the road. The oldest are reused. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly alpha: THREE.BufferAttribute;
  private next = 0;
  private readonly last = new Map<string, { l: THREE.Vector3; r: THREE.Vector3; a: number }>();
  constructor(private readonly capacity = 1400) {
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(capacity * 4), 1).setUsage(THREE.DynamicDrawUsage);
    const index = new Uint16Array(capacity * 6);
    for (let i = 0; i < capacity; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    g.setAttribute('position', this.position);
    g.setAttribute('alpha', this.alpha);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.012), vA * 0.62); }',
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }
  /** Continues the mark called `id`, or ends it when `strength` is zero. */
  add(id: string, left: THREE.Vector3, right: THREE.Vector3, strength: number): void {
    const was = this.last.get(id);
    if (strength <= 0.02) { this.last.delete(id); return; }
    if (was && was.l.distanceToSquared(left) < 0.09) return;
    if (was && was.l.distanceToSquared(left) < 9) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      [was.l, was.r, left, right].forEach((p, k) => this.position.setXYZ(i * 4 + k, p.x, p.y, p.z));
      [was.a, was.a, strength, strength].forEach((a, k) => this.alpha.setX(i * 4 + k, a));
      this.position.addUpdateRange(i * 12, 12);
      this.alpha.addUpdateRange(i * 4, 4);
      this.position.needsUpdate = this.alpha.needsUpdate = true;
    }
    this.last.set(id, { l: left.clone(), r: right.clone(), a: strength });
  }
  clear(): void {
    this.last.clear();
    (this.alpha.array as Float32Array).fill(0);
    this.alpha.clearUpdateRanges();
    this.alpha.needsUpdate = true;
  }
}
