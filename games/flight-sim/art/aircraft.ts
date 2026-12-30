import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { patch } from '@/render3d/patch';
import { MIRROR } from '@/render3d/pipeline';
import { clamp, lerp, smoothstep } from '@/sdk/math';

type Level = 0 | 1 | 2;
const WHITE = 0xf2f0ea;
const CORAL = 0xff4d2e;
const NAVY = 0x14204f;
const DARK = 0x15171d;

/** Smooth curve through [z, value] pairs. */
function curve(points: [number, number][]): (z: number) => number {
  return (z) => {
    let i = 0;
    while (i < points.length - 2 && z > points[i + 1]![0]) i++;
    const [a, b] = [points[i]!, points[i + 1]!];
    return lerp(a[1], b[1], smoothstep(a[0], b[0], z));
  };
}
const halfWidth = curve([[-4.3, 0.05], [-3.2, 0.2], [-1.6, 0.46], [-0.3, 0.6], [1, 0.58], [1.9, 0.5], [2.4, 0.3]]);
const roof = curve([[-4.3, 0.36], [-3, 0.34], [-1.4, 0.36], [0.4, 0.4], [1.1, 0.34], [1.9, 0.22], [2.4, 0.08]]);
const belly = curve([[-4.3, 0.16], [-3, -0.1], [-1.4, -0.46], [0.4, -0.6], [1.5, -0.58], [2, -0.48], [2.4, -0.3]]);
const glassTop = curve([[-1.75, -0.02], [-1, 0.34], [-0.3, 0.52], [0.25, 0.52], [0.7, 0.34], [1.3, -0.02]]);

export type Shape = (z: number, a: number) => [number, number];
/** Closed skin from cross sections. `a` runs once round the section. */
export function skin(z0: number, z1: number, stations: number, ring: number, shape: Shape): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= stations; i++) {
    const z = lerp(z0, z1, 0.5 - 0.5 * Math.cos((i / stations) * Math.PI));
    for (let j = 0; j < ring; j++) {
      const [x, y] = shape(z, (j / ring) * Math.PI * 2);
      pos.push(x, y, z);
      if (i < stations) {
        const p = i * ring + j;
        const q = i * ring + ((j + 1) % ring);
        index.push(p, q, p + ring, p + ring, q, q + ring);
      }
    }
  }
  // Both ends close to a point.
  for (const [row, z] of [[0, z0], [stations, z1]] as const) {
    const n = pos.length / 3;
    let y = 0;
    for (let j = 0; j < ring; j++) y += pos[(row * ring + j) * 3 + 1]! / ring;
    pos.push(0, y, z);
    for (let j = 0; j < ring; j++) {
      const p = row * ring + j;
      const q = row * ring + ((j + 1) % ring);
      index.push(...(row ? [p, q, n] : [q, p, n]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const power = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
const fuselage: Shape = (z, a) => {
  const [hi, lo] = [roof(z), belly(z)];
  return [power(Math.cos(a), 0.8) * halfWidth(z), (hi + lo) / 2 + power(Math.sin(a), 0.8) * ((hi - lo) / 2)];
};
const canopy: Shape = (z, a) => {
  const base = roof(z) - 0.14;
  const h = Math.max(0.02, glassTop(z) + 0.14);
  const s = Math.sin(a);
  return [power(Math.cos(a), 0.75) * halfWidth(z) * 0.86 * (1 - 0.28 * Math.max(0, s)), base + (s > 0 ? s ** 0.8 * h : s * 0.03)];
};

export interface End { x: number; y: number; z: number; chord: number; thick: number }
/** Wing section between two ends, using chord from `from` to `to` (0 is the front edge). */
export function foil(root: End, tip: End, from: number, to: number, spans: number, seg: number, round = false): THREE.BufferGeometry {
  const height = (t: number) => 5 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
  const outline: [number, number][] = [];
  for (let i = 0; i <= seg; i++) { const t = lerp(to, from, 0.5 - 0.5 * Math.cos((i / seg) * Math.PI)); outline.push([t, height(t)]); }
  for (let i = 1; i <= seg; i++) { const t = lerp(from, to, 0.5 - 0.5 * Math.cos((i / seg) * Math.PI)); outline.push([t, -height(t) * 0.62]); }
  const n = outline.length;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= spans; i++) {
    const k = i / spans;
    // The last part of a rounded tip shrinks to an edge.
    const edge = round ? Math.sqrt(Math.max(0.0001, 1 - smoothstep(0.75, 1, k) ** 2)) : 1;
    const u = round ? k ** 0.8 : k;
    const chord = lerp(root.chord, tip.chord, u);
    for (const [t, h] of outline) {
      const c = round ? 0.4 + (t - 0.4) * lerp(0.55, 1, edge) : t;
      pos.push(lerp(root.x, tip.x, u), lerp(root.y, tip.y, u) + h * chord * lerp(root.thick, tip.thick, u) * edge, lerp(root.z, tip.z, u) - c * chord);
    }
    if (i < spans) for (let j = 0; j < n; j++) {
      // Cut edges stay open: the matching part covers them, and a cap would show as a dark line.
      if ((j === seg && from > 0) || (j === n - 1 && to < 1)) continue;
      const p = i * n + j;
      const q = i * n + ((j + 1) % n);
      index.push(p, q, p + n, p + n, q, q + n);
    }
  }
  for (const row of [0, spans]) for (let j = 1; j < n - 1; j++) {
    const o = row * n;
    index.push(...(row ? [o, o + j, o + j + 1] : [o, o + j + 1, o + j]));
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  if (tip.x < root.x) { const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } }
  g.computeVertexNormals();
  return g;
}

const ROOT: End = { x: 0.42, y: -0.36, z: 1.0, chord: 1.72, thick: 0.15 };
const TIP: End = { x: 5.05, y: 0.12, z: 0.78, chord: 1.12, thick: 0.12 };
const wingAt = (x: number): End => {
  const k = (x - ROOT.x) / (TIP.x - ROOT.x);
  return { x, y: lerp(ROOT.y, TIP.y, k), z: lerp(ROOT.z, TIP.z, k), chord: lerp(ROOT.chord, TIP.chord, k), thick: lerp(ROOT.thick, TIP.thick, k) };
};
const mirror = (e: End): End => ({ ...e, x: -e.x });

/** One moving surface: its shape about its own hinge, and where the hinge sits. */
export interface Flap { geometry: THREE.BufferGeometry; hinge: THREE.Vector3; axis: THREE.Vector3 }
export function hinged(g: THREE.BufferGeometry, a: THREE.Vector3, b: THREE.Vector3): Flap {
  const hinge = a.clone().add(b).multiplyScalar(0.5);
  return { geometry: g.translate(-hinge.x, -hinge.y, -hinge.z), hinge, axis: b.clone().sub(a).normalize() };
}
function wingFlap(x0: number, x1: number, colour: number, side: 1 | -1, seg: number): Flap {
  const f = (e: End) => (side > 0 ? e : mirror(e));
  const [r, t] = [wingAt(x0), wingAt(x1)];
  // Starts inside the wing, so no gap shows at any angle.
  const g = finish(foil(f(r), f(t), 0.7, 1, 3, seg), colour, 0.28, 0.1);
  const edge = (e: End) => new THREE.Vector3(e.x * side, e.y, e.z - e.chord * 0.735);
  // Every hinge runs from the plane's left to its right, so one sign means one direction.
  return side > 0 ? hinged(g, edge(t), edge(r)) : hinged(g, edge(r), edge(t));
}
const upright = (e: End): End => e;
/** Turns a flat surface into a vertical one, for the fin. */
export const stand = (g: THREE.BufferGeometry) => g.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));

/** Where the coral stripe starts, at each point along the body. */
const stripe = (z: number) => -0.2 + smoothstep(-0.6, -4, z) * 0.4 + smoothstep(0.6, 2.4, z) * 0.02;
/** The body, with rows of points laid exactly along the paint lines so the edges stay clean. */
function fuselageSkin(stations: number, ring: number): THREE.BufferGeometry {
  const n = Math.max(4, ring >> 2);
  const tones = [new THREE.Color(WHITE), new THREE.Color(CORAL), new THREE.Color(NAVY)];
  const dark = new THREE.Color(DARK);
  const pos: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  const twins: [number, number][] = [];
  const row = 2 * (2 * (n + 1) + 3);
  for (let i = 0; i <= stations; i++) {
    const z = lerp(-4.3, 2.4, 0.5 - 0.5 * Math.cos((i / stations) * Math.PI));
    const [hi, lo] = [roof(z), belly(z)];
    const angle = (y: number) => { const s = clamp((y - (hi + lo) / 2) / ((hi - lo) / 2), -1, 1); return Math.asin(Math.sign(s) * Math.abs(s) ** 1.25); };
    const cuts = [Math.PI / 2, angle(stripe(z) + 0.13), angle(stripe(z)), -Math.PI / 2];
    for (const side of [1, -1]) {
      for (let band = 0; band < 3; band++) {
        const count = band === 1 ? 2 : n;
        const base = pos.length / 3;
        if (band) twins.push([base - 1, base]);
        for (let k = 0; k <= count; k++) {
          const [x, y] = fuselage(z, lerp(cuts[band]!, cuts[band + 1]!, k / count));
          pos.push(x * side, y, z);
          const c = band === 0 && y > 0.2 && Math.abs(x) < 0.34 && z > 1.1 ? dark : tones[band]!;
          colour.push(c.r, c.g, c.b);
          if (i < stations && k < count) {
            const [p, q] = [base + k, base + k + 1];
            index.push(...(side > 0 ? [p, p + row, q, q, p + row, q + row] : [p, q, p + row, p + row, q, q + row]));
          }
        }
      }
    }
    // The two halves meet along the top and the bottom.
    const start = i * row;
    twins.push([start, start + row / 2], [start + row / 2 - 1, start + row - 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.getAttribute('normal');
  for (const [a, b] of twins) {
    const v = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)).normalize();
    normal.setXYZ(a, v.x, v.y, v.z);
    normal.setXYZ(b, v.x, v.y, v.z);
  }
  const body = finish(g, WHITE, 0.24, 0.12);
  // `finish` may split shared points, so colours follow the original order through the index.
  const c = body.getAttribute('color');
  if (c.count === colour.length / 3) for (let i = 0; i < c.count; i++) c.setXYZ(i, colour[i * 3]!, colour[i * 3 + 1]!, colour[i * 3 + 2]!);
  else index.forEach((from, i) => c.setXYZ(i, colour[from * 3]!, colour[from * 3 + 1]!, colour[from * 3 + 2]!));
  return body;
}

function airframe(level: Level): THREE.BufferGeometry {
  const [stations, ring, span, seg] = ([[46, 40, 18, 16], [22, 20, 6, 8], [10, 10, 2, 4]] as const)[level]!;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(fuselageSkin(stations, ring));
  const paint = (g: THREE.BufferGeometry, hex = WHITE) => parts.push(finish(g, hex, 0.28, 0.1));
  for (const side of [1, -1] as const) {
    const f = (e: End) => (side > 0 ? e : mirror(e));
    paint(foil(f(ROOT), f(wingAt(4.6)), 0, 0.76, span, seg));
    paint(foil(f(wingAt(4.6)), f({ ...TIP, x: 5.35, y: 0.2, chord: 0.92 }), 0, 1, Math.max(2, span >> 1), seg, true), CORAL);
    // Tailplane.
    paint(foil(f({ x: 0.08, y: 0.24, z: -3.1, chord: 1, thick: 0.1 }), f({ x: 1.85, y: 0.27, z: -3.35, chord: 0.66, thick: 0.09 }), 0, 0.62, Math.max(2, span >> 1), seg, true), side ? WHITE : WHITE);
  }
  const fin = foil(upright({ x: 0.28, y: 0, z: -2.75, chord: 1.4, thick: 0.1 }), upright({ x: 1.55, y: 0, z: -3.55, chord: 0.72, thick: 0.09 }), 0, 0.66, Math.max(2, span >> 1), seg, true);
  paint(stand(fin), CORAL);
  const dark = (g: THREE.BufferGeometry, rough = 0.45, metal = 0.4, hex = DARK) => parts.push(finish(g, hex, rough, metal));
  const box = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, level ? 1 : 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  // Air intakes, exhaust, legs and wheels.
  for (const s of [1, -1]) {
    dark(at(box(0.2, 0.13, 0.06), s * 0.22, 0.0, 2.3, 0.35), 0.9, 0);
    const leg = new THREE.Vector3(s * 0.62, -0.42, -0.25);
    const foot = new THREE.Vector3(s * 1.35, -0.8, -0.35);
    dark(new THREE.TubeGeometry(new THREE.LineCurve3(leg, foot), 1, 0.055, level ? 5 : 12), 0.35, 0.6, 0xd9dbe2);
    wheel(s * 1.35, -0.35);
  }
  dark(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, -0.45, 1.65), new THREE.Vector3(0, -0.82, 1.55)), 1, 0.05, level ? 5 : 12), 0.35, 0.6, 0xd9dbe2);
  wheel(0, 1.55);
  dark(at(new THREE.CylinderGeometry(0.05, 0.05, 0.34, level ? 6 : 16), 0.24, -0.6, 1.55, 1.1), 0.5, 0.9, 0x6b6460);
  if (level === 0) {
    // Panel lines, antennas, steps and lamp glass.
    dark(at(box(0.02, 0.32, 0.12, 0.009), 0, 0.49, -1.75, -0.4), 0.4, 0.2, WHITE);
    for (const s of [1, -1]) dark(at(box(0.3, 0.02, 0.34, 0.009), s * 0.62, -0.215, -0.42), 0.95, 0, 0x2a2c33);
    dark(at(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8), -3.4, -0.17, 0.85, Math.PI / 2), 0.3, 0.9, 0xb8bcc6);
  }
  return mergeGeometries(parts)!;

  function wheel(x: number, z: number): void {
    const n = ([24, 12, 6] as const)[level];
    dark(at(new THREE.TorusGeometry(0.17, 0.085, ([12, 7, 4] as const)[level], n), x, -0.8, z, 0, Math.PI / 2), 0.92, 0, 0x16161a);
    dark(at(new THREE.CylinderGeometry(0.11, 0.11, 0.12, n), x, -0.8, z, 0, 0, Math.PI / 2), 0.3, 0.9, 0xc9ccd6);
    // Streamlined cover over each wheel.
    const cover: Shape = (q, a) => {
      const k = Math.sqrt(Math.max(0, 1 - ((q + 0.1) / 0.56) ** 2));
      return [Math.cos(a) * 0.135 * k, Math.max(-0.02, Math.sin(a) * 0.23 * k + 0.05)];
    };
    parts.push(finish(skin(-0.65, 0.45, ([18, 9, 5] as const)[level], ([18, 10, 6] as const)[level], cover).translate(x, -0.76, z), CORAL, 0.28, 0.1));
  }
}

function spinner(level: Level): THREE.BufferGeometry {
  const cone: Shape = (z, a) => { const k = Math.sqrt(Math.max(0, 1 - ((z + 0.05) / 0.45) ** 2)) * 0.2; return [Math.cos(a) * k, Math.sin(a) * k]; };
  return finish(skin(-0.05, 0.4, level ? 8 : 20, level ? 12 : 30, cone), CORAL, 0.2, 0.3);
}
function propeller(level: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = foil({ x: 0.12, y: 0, z: 0.07, chord: 0.14, thick: 0.2 }, { x: 0.98, y: 0, z: 0.05, chord: 0.1, thick: 0.1 }, 0, 1, level ? 4 : 12, level ? 4 : 8, true);
    const q = g.getAttribute('position');
    for (let v = 0; v < q.count; v++) {
      // Blades twist from root to tip.
      const a = lerp(0.95, 0.3, clamp(q.getX(v), 0, 1));
      const [y, z] = [q.getY(v), q.getZ(v)];
      q.setXYZ(v, q.getX(v), y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a));
    }
    g.computeVertexNormals();
    parts.push(finish(g.applyMatrix4(new THREE.Matrix4().makeRotationZ((i * Math.PI * 2) / 3)), 0x1b1d24, 0.4, 0.3));
  }
  return mergeGeometries(parts)!;
}

/** Whole aircraft in one mesh, for the ones parked beside the hangars. */
export function parkedGeometry(level: Level): THREE.BufferGeometry {
  const parts = [airframe(level), propeller(level).translate(0, -0.1, 2.38), spinner(level).translate(0, -0.1, 2.38), finish(skin(-1.75, 1.3, [24, 12, 6][level]!, [20, 12, 6][level]!, canopy), 0x0a1420, 0.06, 0.3)];
  for (const s of [1, -1] as const) for (const [a, b] of [[0.62, 2.75], [2.8, 4.6]] as const) {
    const f = wingFlap(a, b, WHITE, s, [8, 5, 3][level]!);
    parts.push(f.geometry.translate(f.hinge.x, f.hinge.y, f.hinge.z));
  }
  return mergeGeometries(parts)!;
}

export const lamp = (hex: number) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: hex, emissiveIntensity: 0, roughness: 0.3 });

/** How the surfaces, engines and wheels stand right now. */
export interface Pose {
  pitch: number; roll: number; yaw: number; flaps: number; spoilers: number; gear: number; engine: number; time: number; night: number; dt: number; cockpit: boolean;
}
export interface PlaneModel {
  readonly root: THREE.Group;
  /** Pose of the motion blur box, which stands on its own origin below the wheels. */
  readonly now: THREE.Matrix4;
  readonly before: THREE.Matrix4;
  pose(x: Pose): void;
  cut(): void;
  finest(on: boolean): void;
}

/** The light aircraft, with working surfaces, propeller and lamps. */
export class AircraftModel implements PlaneModel {
  readonly root = new THREE.Group();
  /** Pose of the motion blur box, which stands on its own origin below the wheels. */
  readonly now = new THREE.Matrix4();
  readonly before = new THREE.Matrix4();
  private readonly moving: { node: THREE.Object3D; axis: THREE.Vector3; kind: 'flap' | 'left' | 'right' | 'elevator' | 'rudder' }[] = [];
  private readonly prop = new THREE.Group();
  private readonly blades: THREE.Mesh;
  private readonly disc: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly glass: THREE.Mesh;
  private readonly lamps;
  private readonly lod = new THREE.LOD();
  private readonly drop = new THREE.Matrix4().makeTranslation(0, -1.15, 0);

  constructor() {
    const material = finishMaterial('aircraft');
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.root) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.enable(MIRROR);
      parent.add(mesh);
      return mesh;
    };
    ([0, 1, 2] as const).forEach((l) => {
      const holder = new THREE.Group();
      add(airframe(l), material, holder);
      this.lod.addLevel(holder, [0, 30, 80][l]!);
    });
    this.root.add(this.lod);
    this.glass = add(skin(-1.75, 1.3, 40, 36, canopy), new THREE.MeshPhysicalMaterial({ color: 0x07131f, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }));
    // Frame round the glass.
    const hoop = (z: number) => {
      const pts = Array.from({ length: 21 }, (_, i) => { const [x, y] = canopy(z, (i / 20) * Math.PI); return new THREE.Vector3(x * 1.012, y + 0.008, z); });
      return finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.022, 8), WHITE, 0.3, 0.1);
    };
    add(mergeGeometries([hoop(0.62), hoop(-0.55)])!, material, this.glass);
    for (const s of [1, -1] as const) {
      this.hinge(wingFlap(0.62, 2.75, WHITE, s, 10), material, 'flap', add);
      this.hinge(wingFlap(2.8, 4.6, WHITE, s, 10), material, s > 0 ? 'left' : 'right', add);
      const f = (e: End) => (s > 0 ? e : mirror(e));
      const [r, t] = [{ x: 0.08, y: 0.24, z: -3.1, chord: 1, thick: 0.1 }, { x: 1.7, y: 0.268, z: -3.33, chord: 0.68, thick: 0.09 }];
      const edge = (e: End) => new THREE.Vector3(e.x * s, e.y, e.z - e.chord * 0.63);
      const g = finish(foil(f(r), f(t), 0.63, 1, 4, 8), CORAL, 0.28, 0.1);
      this.hinge(s > 0 ? hinged(g, edge(t), edge(r)) : hinged(g, edge(r), edge(t)), material, 'elevator', add);
    }
    const [fr, ft] = [{ x: 0.3, y: 0, z: -2.77, chord: 1.39, thick: 0.1 }, { x: 1.42, y: 0, z: -3.47, chord: 0.78, thick: 0.09 }];
    const rudder = stand(finish(foil(fr, ft, 0.67, 1, 4, 8), WHITE, 0.28, 0.1));
    const post = (e: End) => new THREE.Vector3(0, e.x, e.z - e.chord * 0.67);
    this.hinge(hinged(rudder, post(fr), post(ft)), material, 'rudder', add);

    this.prop.position.set(0, -0.1, 2.38);
    this.blades = add(propeller(0), material, this.prop);
    add(spinner(0), material, this.prop);
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { spin: { value: 0 }, seen: { value: 0 } },
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 p; uniform float spin, seen;
void main() { float r = length(p), a = atan(p.y, p.x);
  float streak = 0.55 + 0.45 * cos(a * 3.0 + spin);
  float tip = smoothstep(0.9, 0.94, r) * smoothstep(1.0, 0.97, r);
  gl_FragColor = vec4(mix(vec3(0.03), vec3(0.55, 0.5, 0.45), tip * 0.5), seen * smoothstep(1.0, 0.97, r) * smoothstep(0.1, 0.3, r) * (0.07 + 0.13 * streak + 0.05 * tip)); }`,
    }));
    this.disc.position.z = 0.03;
    this.prop.add(this.disc);
    this.root.add(this.prop);

    this.lamps = { red: lamp(0xff1420), green: lamp(0x12ff50), white: lamp(0xffffff), beacon: lamp(0xff2010), landing: lamp(0xfff0d0) };
    const bulb = (m: THREE.Material, x: number, y: number, z: number, r = 0.055) => add(new THREE.SphereGeometry(r, 16, 12).translate(x, y, z), m).castShadow = false;
    bulb(this.lamps.red, 5.36, 0.2, 0.42); // left wing tip
    bulb(this.lamps.green, -5.36, 0.2, 0.42);
    bulb(this.lamps.white, 0, 0.3, -4.3);
    bulb(this.lamps.beacon, 0, 1.6, -3.95, 0.06);
    bulb(this.lamps.landing, 3.2, -0.06, 0.92, 0.05);
    bulb(this.lamps.landing, -3.2, -0.06, 0.92, 0.05);
  }

  private hinge(f: Flap, m: THREE.Material, kind: 'flap' | 'left' | 'right' | 'elevator' | 'rudder', add: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => THREE.Mesh): void {
    const node = new THREE.Group();
    node.position.copy(f.hinge);
    add(f.geometry, m, node);
    this.root.add(node);
    this.moving.push({ node, axis: f.axis, kind });
  }

  pose(x: Pose): void {
    // Hinge lines point to the plane's right, so a positive turn moves the back edge down.
    const angle = { flap: -x.flaps * 0.62, left: -x.roll * 0.36, right: x.roll * 0.36, elevator: x.pitch * 0.42, rudder: x.yaw * 0.45 };
    for (const m of this.moving) m.node.quaternion.setFromAxisAngle(m.axis, angle[m.kind] * (m.kind === 'rudder' ? 1 : -1));
    const speed = 5 + x.engine * 38;
    this.blades.rotation.z -= speed * x.dt;
    this.disc.material.uniforms.spin!.value = x.time * 9;
    this.disc.material.uniforms.seen!.value = smoothstep(0.02, 0.25, x.engine) * 0.9;
    // Past idle the eye sees a disc, not blades.
    this.blades.visible = x.engine < 0.22;
    this.glass.visible = !x.cockpit;
    const glow = 3 + x.night * 9;
    this.lamps.red.emissiveIntensity = this.lamps.green.emissiveIntensity = glow;
    this.lamps.white.emissiveIntensity = x.time % 1.3 < 0.07 ? 40 : glow * 0.4;
    this.lamps.beacon.emissiveIntensity = x.time % 1.1 < 0.14 ? 26 : 0.3;
    this.lamps.landing.emissiveIntensity = x.night * 22 + 1;
    this.root.updateMatrixWorld();
    this.before.copy(this.now);
    this.now.multiplyMatrices(this.root.matrixWorld, this.drop);
  }
  cut(): void { this.before.copy(this.now); }
  finest(on: boolean): void { this.lod.levels.forEach((l, i) => { l.distance = on ? (i ? 1e6 : 0) : [0, 30, 80][i]!; }); }
}

/** What the instruments show. Angles in radians. */
export interface Readings {
  speed: number; height: number; climb: number; pitch: number; bank: number; heading: number; engine: number; stickX: number; stickY: number; stall: number;
  flaps: number; gear: number; slowest: number;
  /** Next ring or runway: heading to it, and how far. */
  goal: { heading: number; distance: number };
}
/** The view from the seat: panel with live dials, coaming, windscreen frame and stick. */
export class Cockpit {
  readonly root = new THREE.Group();
  readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly stick: THREE.Object3D;
  private wait = 0;

  constructor() {
    // Drawn in a thin slice right behind the lens, so nothing outside can poke through it.
    const near = <T extends THREE.Material>(m: T, key: string): T => patch(m, { key, vertex: { project_vertex: 'gl_Position.z = gl_Position.w * (-0.99999 + 0.0002 * clamp(-mvPosition.z, 0.0, 4.0));' } });
    const paint = finishMaterial('cockpit');
    const base = paint.onBeforeCompile;
    paint.onBeforeCompile = (s, r) => { base(s, r); s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z = gl_Position.w * (-0.99999 + 0.0002 * clamp(-mvPosition.z, 0.0, 4.0));'); };
    this.canvas.width = 1200;
    this.canvas.height = 400;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = near(new THREE.MeshStandardMaterial({ map: this.texture, emissiveMap: this.texture, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.55 }), 'panel');
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, hex: number, rough = 0.85, metal = 0.05) => parts.push(finish(g, hex, rough, metal));
    // Everything is placed relative to the pilot's eye, looking along +z.
    add(at(new RoundedBoxGeometry(1.5, 0.6, 0.06, 2, 0.03), 0, -0.63, 0.8, 0.14), 0x20232c);
    // Dark hood over the dials. It also hides where the lens cuts into the real nose.
    const brow = new THREE.Shape();
    brow.moveTo(-0.76, -0.02);
    brow.lineTo(-0.76, 0);
    brow.bezierCurveTo(-0.5, 0.02, -0.42, 0.125, 0, 0.125);
    brow.bezierCurveTo(0.42, 0.125, 0.5, 0.02, 0.76, 0);
    brow.lineTo(0.76, -0.02);
    add(new THREE.ExtrudeGeometry(brow, { depth: 0.16, bevelEnabled: false, curveSegments: 40 }).translate(0, -0.33, 0.7), 0x14161c, 0.95);
    for (const s of [1, -1]) {
      add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(s * 0.62, -0.4, 0.86), new THREE.Vector3(s * 0.66, 0.2, 0.66), new THREE.Vector3(s * 0.3, 0.56, 0.16)), 24, 0.024, 10), WHITE, 0.4);
      add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(s * 0.68, -0.34, 0.95), new THREE.Vector3(s * 0.7, -0.34, -0.5)), 2, 0.05, 12), 0x2a2e3a);
    }
    add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.32, 0.56, 0.16), new THREE.Vector3(0, 0.66, 0.16), new THREE.Vector3(-0.32, 0.56, 0.16)), 16, 0.024, 10), WHITE, 0.4);
    this.root.add(new THREE.Mesh(mergeGeometries(parts)!, paint));
    const dials = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.44).rotateY(Math.PI), face);
    dials.position.set(0, -0.53, 0.755);
    dials.rotation.x = 0.14;
    this.root.add(dials);
    const grip = new THREE.Mesh(mergeGeometries([
      finish(new THREE.CapsuleGeometry(0.028, 0.12, 4, 16).translate(0, 0.32, 0), 0x101114, 0.7, 0),
      finish(new THREE.CylinderGeometry(0.013, 0.016, 0.34, 12).translate(0, 0.1, 0), 0x9a9eaa, 0.3, 0.9),
      finish(new THREE.SphereGeometry(0.012, 12, 8).translate(0, 0.41, -0.015), CORAL, 0.4, 0),
    ])!, paint);
    this.stick = grip;
    grip.position.set(0, -0.9, 0.5);
    this.root.add(grip);
    this.root.traverse((o) => { o.frustumCulled = false; o.renderOrder = -5; (o as THREE.Mesh).receiveShadow = false; });
  }

  update(dt: number, s: Readings): void {
    this.stick.rotation.set(-s.stickY * 0.25, 0, s.stickX * 0.3);
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1 / 15;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#1d2029';
    g.fillRect(0, 0, 1200, 400);
    const dial = (i: number, name: string, draw: () => void) => {
      const [x, y, r] = [104 + i * 198.4, 196, 92];
      g.save();
      g.translate(x, y);
      g.fillStyle = '#07080c'; g.beginPath(); g.arc(0, 0, r + 5, 0, 7); g.fill();
      g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip();
      draw();
      g.restore();
      g.strokeStyle = '#5b606e'; g.lineWidth = 6; g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.stroke();
      g.fillStyle = '#cfd4e2'; g.font = '600 24px "Figtree Variable", system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(name, x, 336);
    };
    const scale = (count: number, label: (k: number) => string, from = -2.36, sweep = 4.72) => {
      g.strokeStyle = g.fillStyle = '#f4f1ff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 21px "Figtree Variable", system-ui, sans-serif';
      for (let k = 0; k <= count; k++) {
        const a = from + (sweep * k) / count;
        g.lineWidth = 4; g.beginPath(); g.moveTo(Math.sin(a) * 88, -Math.cos(a) * 88); g.lineTo(Math.sin(a) * 74, -Math.cos(a) * 74); g.stroke();
        g.fillText(label(k), Math.sin(a) * 57, -Math.cos(a) * 57);
      }
      g.textBaseline = 'alphabetic';
    };
    const needle = (k: number, colour = '#ffffff', length = 72, from = -2.36, sweep = 4.72) => {
      const a = from + sweep * k;
      g.strokeStyle = colour; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(-Math.sin(a) * 16, Math.cos(a) * 16); g.lineTo(Math.sin(a) * length, -Math.cos(a) * length); g.stroke();
      g.fillStyle = '#30343f'; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill();
    };
    dial(0, 'SPEED km/h', () => {
      g.lineWidth = 9;
      for (const [a, b, c] of [[95, 230, '#37d67a'], [230, 300, '#ffc22e'], [300, 330, '#ff4040']] as const) { g.strokeStyle = c; g.beginPath(); g.arc(0, 0, 86, -2.36 + (a / 350) * 4.72 - Math.PI / 2, -2.36 + (b / 350) * 4.72 - Math.PI / 2); g.stroke(); }
      scale(7, (k) => String(k * 50)); needle(clamp(s.speed / 350, 0, 1));
    });
    dial(1, 'HORIZON', () => {
      g.save(); g.rotate(-s.bank); g.translate(0, s.pitch * 170);
      g.fillStyle = '#2f8fe0'; g.fillRect(-200, -400, 400, 400); g.fillStyle = '#8a5a34'; g.fillRect(-200, 0, 400, 400);
      g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(-200, 0); g.lineTo(200, 0);
      for (let k = -3; k <= 3; k++) if (k) { g.moveTo(-22, k * 29); g.lineTo(22, k * 29); }
      g.stroke(); g.restore();
      g.strokeStyle = '#ffc22e'; g.lineWidth = 7; g.beginPath(); g.moveTo(-58, 0); g.lineTo(-22, 0); g.lineTo(0, 14); g.lineTo(22, 0); g.lineTo(58, 0); g.stroke();
    });
    dial(2, 'HEIGHT m', () => {
      scale(10, (k) => (k === 10 ? '' : String(k * 10)), 0, Math.PI * 2);
      needle((s.height % 100) / 100, '#ffffff', 74, 0, Math.PI * 2);
      g.fillStyle = '#000'; g.fillRect(-36, 20, 72, 30); g.fillStyle = '#a3e635'; g.font = '700 26px "Figtree Variable", system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(String(Math.max(0, Math.round(s.height))), 0, 44);
    });
    dial(3, 'CLIMB m/s', () => { scale(6, (k) => String((k - 3) * 5)); needle(clamp(0.5 + s.climb / 30, 0, 1)); });
    dial(4, 'COMPASS', () => {
      g.save(); g.rotate(-s.heading); g.fillStyle = '#f4f1ff'; g.textAlign = 'center'; g.font = '700 26px "Figtree Variable", system-ui, sans-serif';
      for (let k = 0; k < 24; k++) { g.save(); g.rotate((k * Math.PI) / 12); g.fillRect(-2, -88, 4, k % 2 ? 8 : 14); if (k % 6 === 0) g.fillText('NESW'[k / 6]!, 0, -48); g.restore(); }
      g.restore(); g.fillStyle = '#ffc22e'; g.beginPath(); g.moveTo(0, -84); g.lineTo(-10, -62); g.lineTo(10, -62); g.fill(); g.fillRect(-3, -40, 6, 70); g.fillRect(-28, -10, 56, 6);
    });
    dial(5, 'POWER %', () => { scale(5, (k) => String(k * 20)); needle(s.engine, '#ff7a45'); });
    g.fillStyle = s.stall > 0.05 ? '#ff2626' : '#3a1416';
    g.fillRect(548, 34, 104, 34);
    g.fillStyle = '#fff'; g.font = '800 23px "Figtree Variable", system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('STALL', 600, 59);
    this.texture.needsUpdate = true;
  }
}
