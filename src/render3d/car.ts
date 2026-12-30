import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, finish } from './finish';
import { patch } from './patch';
import { MIRROR } from './pipeline';
import { clamp, lerp, smoothstep } from '@/sdk/math';

export const WHEEL = { radius: 0.345, x: 0.8, y: 0.345 };
/** Axles ahead of and behind the centre of mass. Every game's car rules use the same two distances. */
const AXLES = [1.32, -1.28];
const ARCH = 0.41;

/** Paint, second colour and race number. */
export interface CarLook { paint: number; stripe: number; number: number }
/** The outline of a car, as curves along its length. */
export interface CarStyle {
  width: Curve; top: Curve; sill: Curve; roof: Curve;
  /** Where the cabin starts and ends. */
  cabin: [number, number];
  /** Lower is boxier. */
  round: number;
  /** Height of the rear wing, and of the line between windows and roof. */
  wing: number; roofLine: number;
  /** Racing stripes and numbers, or a two-tone street livery with round tail lamps. */
  livery: 'race' | 'street';
}
type Curve = (z: number) => number;

/** Interpolates a smooth curve through [z, value] pairs. */
function curve(points: [number, number][]): (z: number) => number {
  return (z) => {
    let i = 0;
    while (i < points.length - 2 && z > points[i + 1]![0]) i++;
    const [a, b] = [points[i]!, points[i + 1]!];
    return lerp(a[1], b[1], smoothstep(a[0], b[0], z));
  };
}
export const RACER: CarStyle = {
  width: curve([[-2.26, 0.8], [-1.9, 0.9], [-1.28, 0.95], [-0.4, 0.9], [0.5, 0.89], [1.32, 0.94], [1.9, 0.86], [2.3, 0.62]]),
  top: curve([[-2.26, 0.86], [-1.5, 0.92], [-0.6, 0.87], [0.7, 0.84], [1.5, 0.71], [2.0, 0.58], [2.3, 0.44]]),
  sill: curve([[-2.26, 0.36], [-1.8, 0.2], [1.9, 0.17], [2.3, 0.22]]),
  roof: curve([[-1.75, 0.0], [-0.95, 0.33], [-0.35, 0.42], [0.1, 0.415], [0.55, 0.25], [1.12, 0.0]]),
  cabin: [-1.75, 1.12], round: 0.44, wing: 1.2, roofLine: 1.21, livery: 'race',
};
/** A boxy two-door coupe with a tall wing. */
export const COUPE: CarStyle = {
  width: curve([[-2.26, 0.86], [-1.9, 0.92], [-1.28, 0.97], [-0.5, 0.89], [0.5, 0.88], [1.32, 0.96], [1.95, 0.9], [2.3, 0.78]]),
  top: curve([[-2.26, 0.93], [-1.75, 0.99], [-0.9, 0.95], [0.6, 0.91], [1.4, 0.83], [2.05, 0.75], [2.3, 0.6]]),
  sill: curve([[-2.26, 0.32], [-1.8, 0.19], [1.9, 0.16], [2.3, 0.18]]),
  roof: curve([[-1.72, 0.0], [-1.15, 0.31], [-0.6, 0.43], [0.05, 0.43], [0.42, 0.31], [0.98, 0.0]]),
  cabin: [-1.72, 0.98], round: 0.34, wing: 1.36, roofLine: 1.29, livery: 'street',
};

/** A closed shell from a grid of cross sections. `part` 0 is bodywork and 1 is the cabin. */
function loft({ width, top, sill, roof, cabin, round }: CarStyle, stations: number, ring: number, part: 0 | 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const parts: number[] = [];
  const index: number[] = [];
  const [z0, z1] = part ? cabin : [-2.26, 2.3];
  for (let i = 0; i <= stations; i++) {
    // Stations bunch up at the ends, where the shape turns fastest.
    const u = 0.5 - 0.5 * Math.cos((i / stations) * Math.PI);
    const z = lerp(z0, z1, u);
    const cap = part ? 1 : Math.sqrt(Math.max(0, 1 - Math.max(0, Math.abs((z - 0.02) / 2.28) * 8 - 7) ** 2));
    for (let j = 0; j <= ring; j++) {
      const v = j / ring;
      const a = v * Math.PI;
      const c = Math.cos(a);
      const s = Math.sin(a);
      let x: number;
      let y: number;
      if (part) {
        const h = roof(z);
        const e = 0.62;
        y = top(z) - 0.06 + (h + 0.05) * Math.abs(s) ** e;
        x = Math.sign(c) * Math.abs(c) ** e * lerp(0.77, 0.7, u) * (1 - 0.26 * Math.abs(s) ** 1.5);
        if (i === 0 || i === stations) y = top(z) - 0.08;
      } else {
        const w = width(z) * lerp(0.86, 1, cap);
        const low = sill(z);
        const high = top(z);
        const e = round;
        x = Math.sign(c) * Math.abs(c) ** e * w;
        const k = Math.abs(s) ** e;
        const middle = (low + high) / 2;
        y = lerp(middle, low + (high - low) * k, cap);
        // Raised wings over the wheels, and a waist line between them.
        const out = smoothstep(0.5, 0.86, Math.abs(x) / w);
        for (const axle of AXLES) y += 0.085 * Math.exp(-(((z - axle) / 0.44) ** 2)) * out * k;
        x *= 1 - 0.045 * smoothstep(0.35, 0.6, k) * smoothstep(1, 0.75, k) * Math.exp(-((z / 0.8) ** 2));
        if (i === 0 || i === stations) { x = 0; y = middle; }
      }
      pos.push(x, y, z);
      uv.push(u, v);
      parts.push(part);
      if (i < stations && j < ring) {
        const p = i * (ring + 1) + j;
        const q = p + ring + 1;
        index.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('part', new THREE.Float32BufferAttribute(parts, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function details({ width, wing }: CarStyle, level: 0 | 1 | 2): THREE.BufferGeometry {
  const seg = [20, 10, 5][level]!;
  const box = (w: number, h: number, d: number, r = 0.02) => new RoundedBoxGeometry(w, h, d, [2, 1, 1][level]!, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  const carbon = (g: THREE.BufferGeometry) => finish(g, 0x0d0e12, 0.42, 0.3);
  const parts: THREE.BufferGeometry[] = [
    carbon(at(box(1.5, 0.05, 0.5, 0.02), 0, 0.15, 2.02)), // splitter
    carbon(at(box(1.5, 0.12, 3.7, 0.03), 0, 0.2, -0.05)), // floor
    carbon(at(box(0.1, 0.09, 1.7, 0.03), 0.89, 0.18, 0.02)),
    carbon(at(box(0.1, 0.09, 1.7, 0.03), -0.89, 0.18, 0.02)),
    carbon(at(box(1.3, 0.2, 0.3, 0.04), 0, 0.27, -2.12, 0.35)), // diffuser
    carbon(at(box(1.62, 0.035, 0.34, 0.016), 0, wing, -2.06, -0.14)), // wing
    carbon(at(box(0.03, 0.24, 0.44, 0.012), 0.82, wing - 0.06, -2.06)),
    carbon(at(box(0.03, 0.24, 0.44, 0.012), -0.82, wing - 0.06, -2.06)),
    carbon(at(box(0.04, wing - 0.86, 0.16, 0.012), 0.42, (wing + 0.86) / 2, -2.02, 0.2)),
    carbon(at(box(0.04, wing - 0.86, 0.16, 0.012), -0.42, (wing + 0.86) / 2, -2.02, 0.2)),
  ];
  for (const side of [1, -1]) {
    const mirror = new THREE.SphereGeometry(0.1, seg, Math.max(4, seg / 2)).scale(1.15, 0.7, 0.75);
    parts.push(carbon(at(mirror, side * 0.93, 0.97, 0.62)));
    parts.push(carbon(at(box(0.16, 0.025, 0.05, 0.01), side * 0.84, 0.92, 0.62)));
    parts.push(finish(at(new THREE.CylinderGeometry(0.055, 0.062, 0.2, seg, 1, true), side * 0.34, 0.36, -2.2, Math.PI / 2), 0xb9bcc4, 0.22, 1));
    parts.push(finish(at(new THREE.CylinderGeometry(0.05, 0.05, 0.16, seg), side * 0.34, 0.36, -2.18, Math.PI / 2), 0x050505, 0.95, 0));
    for (const axle of AXLES) {
      // Dark liner behind each cut-out, and a rolled lip around it.
      parts.push(finish(at(new THREE.CylinderGeometry(ARCH + 0.01, ARCH + 0.01, 0.42, seg * 2, 1, false), side * 0.62, WHEEL.y + 0.01, axle, 0, 0, Math.PI / 2), 0x030304, 0.97, 0));
      if (level < 2) {
        const lip = new THREE.TorusGeometry(ARCH + 0.004, 0.014, level ? 5 : 8, seg * 2, Math.PI * 1.14);
        parts.push(carbon(at(lip, side * (width(axle) - 0.022), WHEEL.y + 0.01, axle, 0, Math.PI / 2, 0)));
      }
    }
  }
  if (level === 0) for (let i = -2; i <= 2; i++) parts.push(carbon(at(box(0.018, 0.17, 0.4, 0.006), i * 0.24, 0.23, -2.14, 0.3)));
  return mergeGeometries(parts)!;
}

function wheel(level: 0 | 1 | 2): THREE.BufferGeometry {
  const seg = [44, 22, 12][level]!;
  const R = WHEEL.radius;
  const profile = [[0.235, -0.13], [0.3, -0.145], [0.33, -0.135], [R, -0.105], [R, 0.105], [0.33, 0.135], [0.3, 0.145], [0.235, 0.13]].map(([r, y]) => new THREE.Vector2(r, y));
  const tyre = new THREE.LatheGeometry(level === 0 ? new THREE.SplineCurve(profile).getPoints(22) : profile, seg);
  const parts = [
    finish(tyre, 0x111114, 0.88, 0),
    finish(new THREE.CylinderGeometry(0.238, 0.238, 0.23, seg, 1, true), 0x33353c, 0.4, 0.9),
    finish(at(new THREE.CylinderGeometry(0.18, 0.18, 0.03, seg), 0, 0.03, 0), 0x8d9097, 0.35, 1), // brake disc
    finish(at(new THREE.CylinderGeometry(0.236, 0.236, 0.02, seg), 0, -0.07, 0), 0x08080a, 0.9, 0),
    finish(at(new THREE.CylinderGeometry(0.045, 0.055, 0.05, Math.max(6, seg / 3)), 0, 0.105, 0), 0xf43f8e, 0.3, 0.6),
  ];
  const spokes = level === 2 ? 5 : 10;
  for (let i = 0; i < spokes; i++) {
    const a = (Math.floor(i / 2) / 5) * Math.PI * 2 + (level === 2 ? (i % 2) * 0.6 : i % 2 ? 0.17 : -0.17);
    const spoke = new RoundedBoxGeometry(0.036, 0.03, 0.22, level ? 1 : 2, 0.011);
    at(spoke, 0, 0.092, 0.135, 0.1);
    parts.push(finish(spoke.rotateY(a), 0xaeb3bd, 0.24, 0.95));
  }
  const lip = new THREE.TorusGeometry(0.236, 0.012, level ? 5 : 8, seg);
  parts.push(finish(at(lip, 0, 0.112, 0, Math.PI / 2), 0xd4d7de, 0.2, 0.95));
  // The axle runs along x, outer face toward +x.
  return mergeGeometries(parts)!.rotateZ(-Math.PI / 2);
}

function numberTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(64, 64, 62, 0, 7);
  g.fill();
  g.fillStyle = '#0b0a1f';
  g.font = '800 78px "Bricolage Grotesque Variable", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Everything a car is made of except its wheels, which are instanced across the grid. */
export class CarModel {
  readonly root = new THREE.Group();
  /** Leans and dives on its springs while the wheels stay down. */
  readonly body = new THREE.Group();
  readonly now = new THREE.Matrix4();
  readonly before = new THREE.Matrix4();
  private readonly uniforms;
  private readonly lods: THREE.LOD;

  constructor(look: CarLook, detailMaterial: THREE.Material, geometries: { shell: THREE.BufferGeometry[]; detail: THREE.BufferGeometry[] }, style: CarStyle = RACER) {
    this.uniforms = {
      stripe: { value: new THREE.Color(look.stripe) }, tNumber: { value: numberTexture(look.number) },
      brakeGlow: { value: 0 }, headGlow: { value: 0 }, damage: { value: 0 },
    };
    const street = style.livery === 'street';
    const paint = patch(new THREE.MeshPhysicalMaterial({ color: look.paint, roughness: 0.34, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.05 }), {
      key: `car-shell-${style.livery}`,
      uniforms: this.uniforms,
      vertexHead: 'attribute float part; varying float vPart; varying vec3 vLocal; varying vec2 vGrid;',
      vertex: { begin_vertex: 'vPart = part; vLocal = position; vGrid = uv;' },
      fragmentHead: /* glsl */ `
varying float vPart; varying vec3 vLocal; varying vec2 vGrid;
uniform vec3 stripe; uniform sampler2D tNumber; uniform float brakeGlow; uniform float headGlow; uniform float damage;
vec3 carGlow; float glassy; float dull;
float box2(vec2 p, vec2 c, vec2 h, float r) { vec2 d = abs(p - c) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float ink(float d) { return 1.0 - smoothstep(0.0, 0.004 + fwidth(d), d); }
float grime(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }`,
      fragment: {
        color_fragment: /* glsl */ `
carGlow = vec3(0.0); glassy = 0.0; dull = 0.0;
vec3 L = vLocal; float ax = abs(L.x);
if (vPart < 0.5) {
  for (int i = 0; i < 2; i++) {
    vec2 w = vec2(i == 0 ? ${AXLES[0]!.toFixed(3)} : ${AXLES[1]!.toFixed(3)}, ${(WHEEL.y + 0.01).toFixed(3)});
    if (ax > 0.5 && distance(L.zy, w) < ${ARCH.toFixed(3)}) discard;
  }
  float upper = smoothstep(0.5, 0.52, L.y);
${street ? `
  // Second colour below a rising slash, with a thin pin line above it.
  float slash = L.y - 0.5 - 0.13 * L.z - 0.05 * sin(L.z * 2.6) + 0.62 * smoothstep(1.55, 2.2, L.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ink(slash));
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ink(abs(slash - 0.07) - 0.012));
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ink(abs(L.x - 0.1 * L.z + 0.1) - 0.12) * upper * step(0.72, L.y) * step(ax, 0.8));` : `
  // Twin stripes over the top, a flash along the doors.
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ink(abs(ax - 0.2) - 0.085) * upper);
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ink(abs(L.y - 0.36 - 0.09 * L.z) - 0.035) * step(0.8, ax) * step(abs(L.z), 0.86));
  vec2 plate = vec2(L.x > 0.0 ? -L.z - 0.12 : L.z + 0.12, L.y - 0.63) / 0.34 + 0.5;
  if (ax > 0.72 && plate == clamp(plate, 0.0, 1.0)) { vec4 t = texture2D(tNumber, plate); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a); }`}
  // Shut lines: doors, bonnet, boot.
  float seam = min(abs(box2(L.zy, vec2(-0.12, 0.62), vec2(0.6, 0.3), 0.08)) + step(ax, 0.7), abs(box2(L.xz, vec2(0.0, 1.42), vec2(0.62, 0.5), 0.12)) + step(L.y, 0.6));
  seam = min(seam, abs(box2(L.xz, vec2(0.0, -1.98), vec2(0.66, 0.2), 0.05)) + step(L.y, 0.7));
  diffuseColor.rgb *= 1.0 - 0.8 * ink(seam - 0.003);
  // Lamps are part of the skin, so they can never flicker against it.
  vec2 face = vec2(ax, L.y);
  float front = step(1.62, L.z), back = step(L.z, -2.0);
${street ? `
  // Wide lamps either side of a slim grille, over a deep intake.
  float nose = step(2.08, L.z);
  float lens = ink(box2(face, vec2(0.56, 0.49), vec2(0.16, 0.05), 0.02)) * nose;
  float strip = ink(abs(box2(face, vec2(0.56, 0.49), vec2(0.143, 0.034), 0.012)) - 0.006) * lens;
  float eye = ink(min(length(face - vec2(0.62, 0.49)), length(face - vec2(0.51, 0.49))) - 0.026) * lens;
  float grille = ink(min(box2(face, vec2(0.0, 0.49), vec2(0.37, 0.035), 0.02), box2(face, vec2(0.0, 0.31), vec2(0.54, 0.075), 0.03))) * nose;` : `
  float lens = ink(box2(vec2(ax, L.z), vec2(0.62, 1.93), vec2(0.13, 0.13), 0.06)) * front * step(0.42, L.y);
  float strip = ink(abs(box2(vec2(ax, L.z), vec2(0.62, 1.93), vec2(0.105, 0.105), 0.05)) - 0.012) * lens;
  float eye = ink(length(vec2(ax - 0.62, L.z - 1.93)) - 0.05) * lens;
  float grille = ink(box2(face, vec2(0.0, 0.33), vec2(0.5, 0.075), 0.05)) * front;`}
  float tail = ${street ? 'ink(min(abs(length(face - vec2(0.66, 0.7)) - 0.07), abs(length(face - vec2(0.44, 0.7)) - 0.07)) - 0.017)' : 'ink(box2(face, vec2(0.0, 0.69), vec2(0.76, 0.024), 0.02))'} * back;
  float corner = ${street ? 'ink(min(length(face - vec2(0.66, 0.7)), length(face - vec2(0.44, 0.7))) - 0.04)' : 'ink(box2(face, vec2(0.62, 0.69), vec2(0.13, 0.045), 0.03))'} * back;
  float panel = ink(box2(face, vec2(0.0, 0.5), vec2(0.56, 0.1), 0.05)) * back;
  dull = max(grille * (0.75 + 0.25 * step(0.5, fract(L.x * 26.0)) * step(0.5, fract(L.y * 26.0))), panel);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), max(max(lens, dull), max(tail, corner)));
  glassy = max(lens, max(tail, corner));
  carGlow += vec3(1.0, 0.95, 0.86) * (strip * (0.6 + 2.6 * headGlow) + eye * (0.3 + 16.0 * headGlow));
  carGlow += vec3(1.0, 0.03, 0.02) * (tail * (0.7 + 1.5 * headGlow + 8.0 * brakeGlow) + corner * (0.35 + 1.0 * headGlow + 15.0 * brakeGlow));
} else {
  float side = abs(vGrid.y - 0.5) * 2.0;
  float roofed = smoothstep(${(style.roofLine - 0.005).toFixed(3)}, ${(style.roofLine + 0.005).toFixed(3)}, L.y);
  float screen = ink(box2(vec2(L.x / (0.7 - 0.2 * (L.y - 0.8)), L.z), vec2(0.0, 0.62), vec2(0.8, 0.44), 0.1));
  float rear = ink(box2(vec2(L.x, L.z), vec2(0.0, -1.1), vec2(0.44, 0.34), 0.1));
  float door = ink(box2(L.zy, vec2(-0.2, 1.0), vec2(0.62, 0.16), 0.09)) * step(0.52, ax) * step(0.012, abs(L.z + 0.32));
  glassy = max(max(screen * step(L.z, 1.0), rear) * step(ax, 0.6), door) * (1.0 - roofed);
  diffuseColor.rgb = mix(diffuseColor.rgb, stripe, ${street ? 'roofed' : 'ink(abs(ax - 0.2) - 0.085) * roofed'});
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.01, 0.016), glassy);
}
// Knocks scrape the paint, worst low down and at the ends.
float scrape = step(1.0 - damage * 0.5, grime(vec2(L.z * 9.0 + L.y * 40.0, L.y * 50.0)) * (0.55 + 0.45 * smoothstep(0.6, 2.2, abs(L.z))));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.1, 0.1), scrape * (1.0 - glassy) * 0.85);
dull = max(dull, scrape);`,
        roughnessmap_fragment: 'roughnessFactor = mix(mix(roughnessFactor, 0.06, glassy), 0.8, dull);',
        metalnessmap_fragment: 'metalnessFactor *= (1.0 - glassy) * (1.0 - dull);',
        emissivemap_fragment: 'totalEmissiveRadiance += carGlow;',
      },
    });
    this.lods = new THREE.LOD();
    [0, 13, 42].forEach((distance, i) => {
      const g = new THREE.Group();
      for (const [geo, mat] of [[geometries.shell[i]!, paint], [geometries.detail[i]!, detailMaterial]] as const) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        m.layers.enable(MIRROR);
        g.add(m);
      }
      this.lods.addLevel(g, distance, 0.08);
    });
    this.lods.layers.enable(MIRROR);
    this.body.add(this.lods);
    this.root.add(this.body);
  }
  set(brake: number, lights: number, damage: number): void {
    this.uniforms.brakeGlow.value = brake;
    this.uniforms.headGlow.value = lights;
    this.uniforms.damage.value = clamp(damage, 0, 1);
  }
  finest(on: boolean): void {
    this.lods.levels.forEach((l, i) => { l.distance = on ? (i ? 1e6 + i : 0) : [0, 13, 42][i]!; });
  }
  disposeExtras(): void { this.uniforms.tNumber.value.dispose(); }
}

export function carGeometries(style: CarStyle = RACER) {
  const shell = ([[96, 48], [40, 24], [18, 12]] as const).map(([a, b]) => {
    const body = loft(style, a, b, 0);
    const cabin = loft(style, Math.round(a * 0.6), Math.round(b * 0.8), 1);
    return mergeGeometries([body, cabin])!;
  });
  return { shell, detail: ([0, 1, 2] as const).map((l) => details(style, l)), wheel: ([0, 1, 2] as const).map(wheel) as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] };
}
