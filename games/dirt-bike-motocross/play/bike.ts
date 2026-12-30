import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { trio, type Trio } from '@/render3d/nature';
import { MIRROR } from '@/render3d/pipeline';
import { clamp } from '@/sdk/math';
import { BIKE, RIDE, type Bike } from '../logic';
import { LOOKS } from '../art/looks';
import type { Track } from './track';

type G = THREE.BufferGeometry;
type Level = 0 | 1 | 2;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** White takes the rider's paint, pure magenta takes the trim. Everything else keeps its own colour. */
const PAINT = new THREE.Color(1, 1, 1);
const TRIM = new THREE.Color(1, 0, 1);
const STEEL = 0x9ba0ab;
const RUBBER = 0x141416;

const tube = (points: THREE.Vector3[], r: number, level: Level, closed = false) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.4), points.length * [9, 4, 2][level]!, r, [12, 7, 4][level]!, closed);
const box = (w: number, h: number, d: number, r: number, level: Level) => new RoundedBoxGeometry(w, h, d, [4, 2, 1][level]!, Math.min(r, w / 2.02, h / 2.02, d / 2.02));
/** A panel drawn from the side: points are (z, y). Extruded across x. */
function panel(points: [number, number][], width: number, level: Level, bevel = 0.012): G {
  const s = new THREE.Shape();
  const n = points.length;
  const mid = (i: number) => { const [a, b] = [points[i % n]!, points[(i + 1) % n]!]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const; };
  s.moveTo(...mid(0));
  for (let i = 1; i <= n; i++) s.quadraticCurveTo(...points[i % n]!, ...mid(i));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.002, width - bevel * 2), bevelSize: bevel, bevelThickness: bevel, bevelSegments: [4, 2, 1][level], curveSegments: [10, 4, 2][level] });
  // Shape x is the bike's z, and depth runs across the bike.
  return g.translate(0, 0, -Math.max(0.002, width - bevel * 2) / 2).applyMatrix4(new THREE.Matrix4().set(0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
}

function chassis(level: Level): G {
  const parts: G[] = [];
  const add = (g: G, colour: THREE.ColorRepresentation, rough: number, metal = 0) => parts.push(finish(g, colour, rough, metal));
  const seg = [28, 14, 7][level]!;
  // Frame: twin spars, down tube and cradle.
  for (const s of [1, -1]) {
    add(tube([v3(0.02 * s, 0.42, 0.4), v3(0.1 * s, 0.26, 0.2), v3(0.1 * s, 0.02, -0.08), v3(0.09 * s, -0.24, -0.12)], 0.024, level), 0xc3c8d2, 0.32, 0.9);
    add(tube([v3(0.02 * s, 0.34, 0.42), v3(0.06 * s, -0.05, 0.36), v3(0.07 * s, -0.28, 0.24), v3(0.07 * s, -0.3, -0.05), v3(0.09 * s, -0.22, -0.13)], 0.018, level), 0xc3c8d2, 0.32, 0.9);
    add(tube([v3(0.08 * s, 0.2, -0.02), v3(0.08 * s, 0.24, -0.3), v3(0.05 * s, 0.32, -0.62)], 0.012, level), STEEL, 0.4, 0.8);
  }
  add(at(new THREE.CylinderGeometry(0.035, 0.035, 0.2, seg), 0, 0.4, 0.42, 0.36), 0xc3c8d2, 0.32, 0.9);
  // Engine: cases, cylinder with fins, head, covers.
  add(at(box(0.22, 0.2, 0.34, 0.07, level), 0, -0.17, 0.1), 0x5d6068, 0.45, 0.75);
  add(at(box(0.15, 0.24, 0.15, 0.03, level), 0, 0.03, 0.2, 0.16), 0x7e828c, 0.42, 0.8);
  if (level < 2) for (let i = 0; i < (level ? 4 : 8); i++) add(at(box(0.185, 0.008, 0.185, 0.003, 2), 0, -0.05 + i * (level ? 0.05 : 0.024), 0.19 + i * 0.004, 0.16), 0x8d919b, 0.4, 0.85);
  add(at(box(0.17, 0.07, 0.17, 0.02, level), 0, 0.17, 0.225, 0.16), 0x2c2e35, 0.5, 0.4);
  for (const [s, r, z] of [[-1, 0.085, 0.02], [1, 0.07, 0.03]] as const) {
    add(at(new THREE.CylinderGeometry(r, r * 1.08, 0.035, seg), s * 0.122, -0.17, z, 0, 0, Math.PI / 2), TRIM, 0.35, 0.3);
    if (level === 0) for (let i = 0; i < 6; i++) add(at(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6), s * 0.143, -0.17 + Math.sin(i * 1.047) * r * 0.82, z + Math.cos(i * 1.047) * r * 0.82, 0, 0, Math.PI / 2), STEEL, 0.3, 0.9);
  }
  // Exhaust on the right side, header sweeping round to the silencer.
  add(tube([v3(0, 0.08, 0.28), v3(-0.03, 0.0, 0.38), v3(-0.1, -0.14, 0.33), v3(-0.135, -0.1, 0.12), v3(-0.13, 0.08, -0.12), v3(-0.14, 0.17, -0.34)], 0.021, level), 0xb99a72, 0.28, 0.95);
  add(at(new THREE.CapsuleGeometry(0.052, 0.3, [6, 3, 1][level]!, seg), -0.15, 0.22, -0.56, Math.PI / 2 - 0.18), 0xb8bcc6, 0.3, 0.9);
  add(at(new THREE.CylinderGeometry(0.024, 0.024, 0.03, seg), -0.15, 0.262, -0.775, Math.PI / 2 - 0.18), 0x0b0b0d, 0.8, 0.3);
  // Tank, shrouds, seat, side plates and fenders.
  add(panel([[0.34, 0.42], [0.18, 0.47], [-0.06, 0.38], [-0.04, 0.26], [0.2, 0.24], [0.36, 0.32]], 0.17, level, 0.045), PAINT, 0.3);
  for (const s of [1, -1]) {
    add(at(panel([[0.5, 0.36], [0.3, 0.44], [0.02, 0.36], [-0.1, 0.26], [0.1, 0.16], [0.24, 0.0], [0.36, 0.0], [0.47, 0.2]], 0.026, level, 0.011), s * 0.135, 0, 0, 0, s * -0.1), PAINT, 0.28);
    add(at(panel([[0.42, 0.3], [0.2, 0.33], [0.02, 0.27], [0.16, 0.21], [0.3, 0.15]], 0.01, level, 0.004), s * 0.153, 0, 0, 0, s * -0.1), TRIM, 0.3);
    add(at(panel([[-0.12, 0.28], [-0.5, 0.34], [-0.56, 0.26], [-0.36, 0.08], [-0.16, 0.1]], 0.02, level, 0.009), s * (s < 0 ? 0.1 : 0.11), 0, 0, 0, s * 0.05), TRIM, 0.34);
    if (level < 2) add(at(box(0.05, 0.24, 0.05, 0.012, level), s * 0.105, 0.16, 0.36, 0.2), 0x24262d, 0.6, 0.5);
  }
  add(panel([[0.14, 0.4], [-0.1, 0.42], [-0.4, 0.4], [-0.68, 0.46], [-0.7, 0.4], [-0.4, 0.29], [-0.1, 0.29], [0.12, 0.33]], 0.17, level, 0.04), 0x1c1d24, 0.78);
  add(panel([[-0.46, 0.34], [-0.7, 0.4], [-0.98, 0.5], [-1.02, 0.47], [-0.74, 0.32], [-0.5, 0.26]], 0.19, level, 0.02), PAINT, 0.3);
  add(panel([[1.1, 0.24], [0.94, 0.35], [0.7, 0.4], [0.46, 0.38], [0.44, 0.34], [0.7, 0.345], [0.92, 0.295]], 0.15, level, 0.012), PAINT, 0.3);
  // Bars, grips, plate, pegs, guard and shock.
  add(tube([v3(0.4, 0.62, 0.35), v3(0.24, 0.61, 0.4), v3(0.1, 0.54, 0.42), v3(-0.1, 0.54, 0.42), v3(-0.24, 0.61, 0.4), v3(-0.4, 0.62, 0.35)], 0.0125, level), 0x2a2c33, 0.35, 0.8);
  add(at(new THREE.CapsuleGeometry(0.026, 0.13, 3, seg), 0, 0.615, 0.41, 0, 0, Math.PI / 2), TRIM, 0.7);
  for (const s of [1, -1]) {
    add(at(new THREE.CapsuleGeometry(0.019, 0.1, 2, seg), s * 0.35, 0.622, 0.366, 0, s * 0.28, Math.PI / 2), RUBBER, 0.9);
    if (level < 2) {
      add(tube([v3(s * 0.25, 0.625, 0.41), v3(s * 0.32, 0.62, 0.44), v3(s * 0.4, 0.61, 0.415)], 0.007, level), STEEL, 0.35, 0.9);
      add(at(panel([[0.02, -0.05], [0.05, 0.0], [0.03, 0.07], [-0.02, 0.07], [-0.01, -0.04]], 0.16, level, 0.008), s * 0.34, 0.62, 0.42), PAINT, 0.35);
    }
    add(at(box(0.11, 0.02, 0.05, 0.006, level), s * 0.17, -0.27, -0.08), 0x6b6f79, 0.5, 0.8);
    add(at(new THREE.CylinderGeometry(0.027, 0.027, 0.42, seg), s * 0.1, 0.33, 0.475, -0.4), 0x2b2d36, 0.3, 0.8);
  }
  for (const y of [0.42, 0.24]) add(at(box(0.27, 0.035, 0.09, 0.012, level), 0, y, 0.475 + (0.42 - y) * 0.42, -0.4), TRIM, 0.35, 0.5);
  add(at(box(0.2, 0.22, 0.018, 0.02, level), 0, 0.5, 0.53, -0.32), 0xf2f2f5, 0.4);
  add(at(box(0.15, 0.03, 0.34, 0.012, level), 0, -0.3, 0.12), 0x2a2c33, 0.55, 0.5);
  if (level === 0) {
    const coil = Array.from({ length: 41 }, (_, i) => v3(Math.cos(i * 0.94) * 0.036, -0.08 + i * 0.0062, -0.2 - i * 0.001 + Math.sin(i * 0.94) * 0.036));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 150, 0.007, 7), 0xe5262f, 0.4, 0.4);
  }
  add(at(new THREE.CylinderGeometry(0.018, 0.022, 0.32, seg), 0, 0.03, -0.21), 0xd9b23c, 0.35, 0.8);
  return mergeGeometries(parts)!;
}

/** Axle to clamp, along +y. */
function forkLeg(level: Level): G {
  const seg = [18, 9, 5][level]!;
  const parts: G[] = [];
  for (const s of [1, -1]) {
    parts.push(finish(new THREE.CylinderGeometry(0.018, 0.018, 0.46, seg).translate(s * 0.1, 0.33, 0), 0xd8b65a, 0.18, 0.95));
    parts.push(finish(at(box(0.05, 0.2, 0.075, 0.02, level), s * 0.1, 0.06, 0.012), 0xc3c8d2, 0.35, 0.85));
    if (level < 2) parts.push(finish(at(box(0.02, 0.26, 0.07, 0.008, level), s * 0.128, 0.13, 0.03), PAINT, 0.35, 0));
  }
  parts.push(finish(new THREE.CylinderGeometry(0.014, 0.014, 0.24, seg).rotateZ(Math.PI / 2), STEEL, 0.3, 0.9));
  if (level < 2) parts.push(finish(at(box(0.035, 0.07, 0.05, 0.01, level), 0.075, 0.03, -0.1), 0x24262d, 0.5, 0.5));
  return mergeGeometries(parts)!;
}
/** Pivot to rear axle, along +y. Carries the chain. */
function swingarm(level: Level): G {
  const seg = [18, 9, 5][level]!;
  const parts: G[] = [];
  for (const s of [1, -1]) parts.push(finish(at(box(0.032, 0.62, 0.06, 0.012, level), s * 0.095, 0.28, 0), 0xc3c8d2, 0.32, 0.88));
  parts.push(finish(at(box(0.2, 0.08, 0.06, 0.02, level), 0, 0.1, 0), 0xc3c8d2, 0.32, 0.88));
  parts.push(finish(at(new THREE.CylinderGeometry(0.014, 0.014, 0.25, seg), 0, 0.575, 0, 0, 0, Math.PI / 2), STEEL, 0.3, 0.9));
  if (level < 2) for (const z of [0.052, -0.05]) parts.push(finish(at(box(0.012, 0.56, 0.014, 0.003, 2), 0.122, 0.3, z), 0x8a7440, 0.45, 0.8));
  parts.push(finish(at(new THREE.CylinderGeometry(0.088, 0.088, 0.008, [40, 18, 8][level]!), 0.122, 0.575, 0, 0, 0, Math.PI / 2), 0xb08d3c, 0.4, 0.85));
  return mergeGeometries(parts)!;
}
/** Knobbly tyre, rim, spokes, hub and disc, turning about x. */
function wheelGeometry(level: Level): G {
  const parts: G[] = [];
  const R = BIKE.wheel;
  const add = (g: G, colour: THREE.ColorRepresentation, rough: number, metal = 0) => parts.push(finish(g, colour, rough, metal));
  add(new THREE.TorusGeometry(R - 0.068, 0.052, [14, 8, 5][level], [56, 28, 14][level]).scale(1, 1, 1.05).rotateY(Math.PI / 2), RUBBER, 0.95);
  const knobs = [36, 22, 0][level]!;
  for (let i = 0; i < knobs; i++) for (const [x, r, tilt] of [[0, R - 0.011, 0], [0.036, R - 0.022, 0.55], [-0.036, R - 0.022, -0.55]] as const) {
    if (level === 1 && x) continue;
    const a = ((i + (x ? 0.5 : 0)) / knobs) * Math.PI * 2;
    add(new RoundedBoxGeometry(level ? 0.09 : 0.03, 0.022, 0.028, 1, 0.004).rotateZ(-tilt).translate(x, r, 0).rotateX(a), 0x1a1a1d, 0.92);
  }
  if (level === 2) add(new THREE.TorusGeometry(R - 0.03, 0.03, 4, 14).rotateY(Math.PI / 2), RUBBER, 0.95);
  add(new THREE.TorusGeometry(R - 0.115, 0.014, [10, 6, 4][level], [56, 28, 14][level]).scale(1, 1, 1.9).rotateY(Math.PI / 2), 0x22242c, 0.28, 0.85);
  const spokes = [28, 14, 7][level]!;
  for (let i = 0; i < spokes; i++) {
    const s = i % 2 ? 1 : -1;
    add(new THREE.CylinderGeometry(0.0028, 0.0028, R - 0.15, [6, 4, 3][level]!, 1).rotateZ(s * 0.13).translate(s * 0.014, (R - 0.09) / 2, 0).rotateX((i / spokes) * Math.PI * 2), 0xd4d7de, 0.25, 0.95);
  }
  add(new THREE.CylinderGeometry(0.034, 0.034, 0.13, [24, 12, 6][level]!).rotateZ(Math.PI / 2), TRIM, 0.32, 0.6);
  add(new THREE.RingGeometry(0.075, 0.12, [44, 22, 10][level]!, 1).rotateY(Math.PI / 2).translate(0.074, 0, 0), 0xc9ccd4, 0.25, 0.95);
  add(new THREE.RingGeometry(0.075, 0.12, [44, 22, 10][level]!, 1).rotateY(-Math.PI / 2).translate(0.071, 0, 0), 0xc9ccd4, 0.25, 0.95);
  return mergeGeometries(parts)!;
}

/** A tapered, rounded limb from the origin along +y. */
function limb(length: number, r0: number, r1: number, level: Level, squash = 1): G {
  const pts: THREE.Vector2[] = [];
  const n = [7, 4, 2][level]!;
  for (let i = 0; i <= n; i++) { const a = (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.sin(a) * r0, -Math.cos(a) * r0)); }
  for (let i = 1; i < 6; i++) { const k = i / 6; pts.push(new THREE.Vector2(r0 + (r1 - r0) * k + Math.sin(k * Math.PI) * r0 * 0.12, length * k)); }
  for (let i = 0; i <= n; i++) { const a = (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(0, Math.cos(a) * r1), length + Math.sin(a) * r1)); }
  return new THREE.LatheGeometry(pts, [18, 10, 6][level]).scale(1, 1, squash);
}
const TORSO = 0.46, UPPER = 0.28, FORE = 0.26, THIGH = 0.41, SHIN = 0.42;
const riderParts = {
  torso(level: Level): G {
    const parts = [
      finish(limb(TORSO, 0.135, 0.15, level, 0.74), PAINT, 0.82, 0),
      finish(at(limb(0.2, 0.142, 0.155, level, 0.78), 0, 0.23, 0.008), TRIM, 0.45, 0),
      finish(at(new THREE.CapsuleGeometry(0.075, 0.24, 3, [14, 8, 5][level]!), 0, TORSO - 0.015, 0, 0, 0, Math.PI / 2), PAINT, 0.82, 0),
      finish(at(limb(0.06, 0.142, 0.13, level, 0.8), 0, -0.03, 0), 0x1d1f28, 0.8, 0),
      finish(at(new THREE.CylinderGeometry(0.05, 0.06, 0.12, [14, 8, 5][level]!), 0, TORSO + 0.09, 0.01), 0x1d1f28, 0.85, 0),
    ];
    if (level < 2) parts.push(finish(at(box(0.17, 0.18, 0.035, 0.015, level), 0, 0.33, -0.118), 0xf2f2f5, 0.6, 0));
    return mergeGeometries(parts)!;
  },
  /** Neck at the origin, face along +z. */
  head(level: Level): G {
    const s = [32, 16, 8][level]!;
    const parts = [
      finish(new THREE.SphereGeometry(0.135, s, s * 0.7).scale(0.94, 1.02, 1.12).translate(0, 0.17, 0), PAINT, 0.22, 0),
      finish(at(new THREE.TorusGeometry(0.098, 0.034, [10, 6, 4][level], s, Math.PI).scale(1, 1.25, 0.9), 0, 0.09, 0.035, Math.PI / 2), PAINT, 0.24, 0),
      finish(new THREE.SphereGeometry(0.128, s, s * 0.6, Math.PI * 0.17, Math.PI * 0.66, Math.PI * 0.36, Math.PI * 0.2).rotateY(0).translate(0, 0.165, 0.026), 0x0c0d12, 0.08, 0.7),
      finish(at(new THREE.TorusGeometry(0.129, 0.011, 6, s, Math.PI * 2).scale(0.98, 1.1, 1), 0, 0.17, 0, Math.PI / 2 - 0.05), TRIM, 0.6, 0),
      finish(at(panel([[0.0, 0.0], [0.13, 0.035], [0.24, 0.02], [0.235, 0.008], [0.12, 0.015], [0.0, -0.025]], 0.19, level, 0.006), 0, 0.262, 0.055, 0.02), TRIM, 0.3, 0),
      finish(at(new THREE.CylinderGeometry(0.062, 0.07, 0.1, s), 0, 0.03, 0), 0x1d1f28, 0.85, 0),
    ];
    if (level < 2) for (const x of [1, -1]) parts.push(finish(at(panel([[0.02, 0.05], [-0.1, 0.07], [-0.12, 0.0], [0.0, -0.02]], 0.006, level, 0.003), x * 0.128, 0.19, 0.01), TRIM, 0.3, 0));
    return mergeGeometries(parts)!;
  },
  upper: (level: Level): G => mergeGeometries([finish(limb(UPPER, 0.06, 0.044, level), PAINT, 0.84, 0), finish(at(limb(0.05, 0.048, 0.046, level), 0, UPPER - 0.03, 0), 0x22242c, 0.7, 0)])!,
  fore(level: Level): G {
    const parts = [
      finish(limb(FORE - 0.02, 0.046, 0.032, level), PAINT, 0.84, 0),
      finish(at(box(0.075, 0.095, 0.05, 0.022, level), 0, FORE + 0.025, 0.004), TRIM, 0.8, 0),
    ];
    if (level === 0) for (let i = 0; i < 4; i++) parts.push(finish(at(new THREE.CapsuleGeometry(0.011, 0.04, 3, 8), -0.027 + i * 0.018, FORE + 0.075, 0.02, 0.9), 0x17181d, 0.85, 0));
    return mergeGeometries(parts)!;
  },
  thigh: (level: Level): G => mergeGeometries([finish(limb(THIGH, 0.088, 0.06, level), 0x23252e, 0.85, 0), finish(at(limb(0.2, 0.068, 0.06, level), 0.026, 0.1, 0), TRIM, 0.8, 0)])!,
  shin(level: Level): G {
    const parts = [
      finish(limb(0.1, 0.064, 0.058, level), 0x23252e, 0.85, 0),
      finish(at(box(0.09, 0.12, 0.05, 0.02, level), 0, 0.02, 0.05), 0x15161a, 0.5, 0),
      finish(at(limb(SHIN - 0.14, 0.06, 0.05, level, 1.12), 0, 0.12, 0), 0xe9e9ee, 0.5, 0),
      finish(at(box(0.09, 0.075, 0.27, 0.03, level), 0, SHIN + 0.035, 0.065), 0xe9e9ee, 0.5, 0),
      finish(at(box(0.094, 0.022, 0.275, 0.008, level), 0, SHIN + 0.075, 0.065), 0x15161a, 0.9, 0),
    ];
    if (level < 2) for (let i = 0; i < 3; i++) parts.push(finish(at(box(0.125, 0.022, 0.13, 0.008, level), 0, 0.17 + i * 0.075, 0), TRIM, 0.4, 0));
    return mergeGeometries(parts)!;
  },
};

const PARTS = {
  chassis: { make: chassis, each: 1 }, fork: { make: forkLeg, each: 1 }, arm: { make: swingarm, each: 1 }, wheel: { make: wheelGeometry, each: 2 },
  torso: { make: riderParts.torso, each: 1 }, head: { make: riderParts.head, each: 1 }, upper: { make: riderParts.upper, each: 2 },
  fore: { make: riderParts.fore, each: 2 }, thigh: { make: riderParts.thigh, each: 2 }, shin: { make: riderParts.shin, each: 2 },
};
type PartName = keyof typeof PARTS;
export type Shapes = Record<PartName, Trio>;
export const bikeShapes = (): Shapes => Object.fromEntries(Object.entries(PARTS).map(([k, p]) => [k, trio(p.make)])) as Shapes;

function paintMaterial(): THREE.MeshStandardMaterial {
  const m = finishMaterial('bike');
  const shell = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    shell(s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 trim;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = color.r > 0.99 && color.b > 0.99 ? (color.g > 0.99 ? instanceColor.rgb : trim) : color.rgb;');
  };
  return m;
}

const JOINTS = ['pelvis', 'neck', 'crown', 'elbowL', 'handL', 'elbowR', 'handR', 'kneeL', 'footL', 'kneeR', 'footR', 'shoulderL', 'shoulderR', 'hipL', 'hipR'] as const;
type Joint = (typeof JOINTS)[number];
export type Pose = Record<Joint, THREE.Vector3>;
const newPose = (): Pose => Object.fromEntries(JOINTS.map((j) => [j, v3(0, 0, 0)])) as Pose;

/** The middle joint of a two-part limb, bent towards `hint`. */
function bend(a: THREE.Vector3, b: THREE.Vector3, la: number, lb: number, hint: THREE.Vector3, out: THREE.Vector3): void {
  const d = b.clone().sub(a);
  const l = clamp(d.length(), 0.05, (la + lb) * 0.998);
  d.normalize();
  const along = (la * la - lb * lb + l * l) / (2 * l);
  const h = Math.sqrt(Math.max(0, la * la - along * along));
  const side = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
  out.copy(a).addScaledVector(d, along).addScaledVector(side, h);
}

/** Loose joints held together by rods, for a thrown rider. */
class Ragdoll {
  private readonly was = newPose();
  private rods: [Joint, Joint, number][] = [];
  live = false;
  private static readonly LINKS: [Joint, Joint][] = [
    ['pelvis', 'neck'], ['neck', 'crown'], ['pelvis', 'crown'], ['neck', 'shoulderL'], ['neck', 'shoulderR'], ['shoulderL', 'shoulderR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'hipR'],
    ['pelvis', 'shoulderL'], ['pelvis', 'shoulderR'], ['neck', 'hipL'], ['neck', 'hipR'], ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
    ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR'],
  ];
  begin(p: Pose, vx: number, vy: number, spin: number, dt: number): void {
    this.live = true;
    this.rods = Ragdoll.LINKS.map(([a, b]) => [a, b, p[a].distanceTo(p[b])]);
    for (const j of JOINTS) {
      const q = p[j];
      const k = q.y - p.pelvis.y;
      this.was[j].set(q.x - (vx - spin * k) * dt, q.y - (vy + spin * (q.x - p.pelvis.x)) * dt, q.z - (Math.random() - 0.4) * 1.2 * dt);
    }
  }
  step(p: Pose, track: Track, dt: number): void {
    const n = 3;
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const j of JOINTS) {
        const q = p[j];
        const w = this.was[j];
        const [dx, dy, dz] = [q.x - w.x, q.y - w.y, q.z - w.z];
        w.copy(q);
        const keep = 0.9985;
        q.set(q.x + dx * keep, q.y + dy * keep - 9.81 * h * h, q.z + dz * keep);
      }
      for (let k = 0; k < 6; k++) for (const [a, b, l] of this.rods) {
        const d = p[b].clone().sub(p[a]);
        d.multiplyScalar(((d.length() - l) / Math.max(1e-4, d.length())) * 0.5);
        p[a].add(d);
        p[b].sub(d);
      }
      for (const j of JOINTS) {
        const floor = track.height(p[j].x) + (j === 'crown' ? 0.12 : 0.09);
        if (p[j].y >= floor) continue;
        p[j].y = floor;
        this.was[j].x += (p[j].x - this.was[j].x) * 0.14;
        this.was[j].z += (p[j].z - this.was[j].z) * 0.2;
        this.was[j].y = floor;
      }
    }
  }
}

/** Every bike and rider on the course. Each kind of part is one instanced draw call per detail level. */
export class Fleet {
  readonly group = new THREE.Group();
  private readonly meshes: Record<PartName, THREE.InstancedMesh[]>;
  private readonly material = paintMaterial();
  readonly boxes: { now: THREE.Matrix4; before: THREE.Matrix4 }[] = [];
  readonly roots: THREE.Matrix4[] = [];
  private readonly poses: Pose[] = [];
  private readonly dolls: Ragdoll[] = [];
  private readonly shape: { squat: number; lean: number; tuck: number }[] = [];
  private readonly spin: [number, number][] = [];

  constructor(shapes: Shapes, count: number) {
    this.meshes = Object.fromEntries(Object.entries(shapes).map(([name, levels]) => [name, levels.map((source) => {
      const max = count * PARTS[name as PartName].each;
      const g = new THREE.BufferGeometry().copy(source);
      g.setAttribute('trim', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, this.material, max);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.layers.enable(MIRROR);
      m.count = 0;
      this.group.add(m);
      return m;
    })])) as unknown as Record<PartName, THREE.InstancedMesh[]>;
    for (let i = 0; i < count; i++) {
      this.boxes.push({ now: new THREE.Matrix4(), before: new THREE.Matrix4() });
      this.roots.push(new THREE.Matrix4());
      this.poses.push(newPose());
      this.dolls.push(new Ragdoll());
      this.shape.push({ squat: 0, lean: 0, tuck: 0 });
      this.spin.push([0, 0]);
    }
  }

  reset(): void { this.dolls.forEach((d) => { d.live = false; }); }
  begin(): void { for (const levels of Object.values(this.meshes)) for (const m of levels) m.count = 0; }
  /** Where a rider's hips are, for the camera while they tumble. */
  hips(i: number): THREE.Vector3 { return this.poses[i]!.pelvis; }

  put(i: number, b: Bike, at: { x: number; y: number; angle: number; z: number }, track: Track, level: Level, dt: number, jump: boolean): void {
    const root = this.roots[i]!;
    const shape = this.shape[i]!;
    const k = 1 - Math.exp(-14 * dt);
    const airborne = b.air > 0.1 && b.down <= 0;
    shape.lean += (b.lean - shape.lean) * k;
    shape.squat += ((airborne ? 0.35 : clamp((b.rear.squash + b.front.squash) / 2, 0, 1)) - shape.squat) * k;
    shape.tuck += ((airborne ? 0 : clamp(b.vx / 26, 0, 1)) - shape.tuck) * (1 - Math.exp(-3 * dt));
    root.makeRotationFromEuler(new THREE.Euler(-at.angle, Math.PI / 2, 0, 'YXZ')).setPosition(at.x, at.y, at.z);
    const place = root.clone().multiply(new THREE.Matrix4().makeTranslation(0, -RIDE, 0));
    const boxes = this.boxes[i]!;
    boxes.before.copy(jump ? place : boxes.now);
    boxes.now.copy(place);

    const world = (x: number, y: number, z: number) => v3(x, y, z).applyMatrix4(root);
    const side = v3(1, 0, 0).transformDirection(root);
    const front = v3(0, 0, 1).transformDirection(root);
    const up = v3(0, 1, 0).transformDirection(root);
    const color = LOOKS[i % LOOKS.length]!;
    const set = (name: PartName, m: THREE.Matrix4) => this.write(name, level, m, color);
    set('chassis', root);
    const axles = [b.rear, b.front].map((w, n) => world(0, BIKE.mount - BIKE.travel * (1 - Math.min(1, w.squash)), n ? BIKE.front : BIKE.rear));
    [b.rear, b.front].forEach((w, n) => {
      this.spin[i]![n]! += w.spin * dt;
      set('wheel', root.clone().multiply(new THREE.Matrix4().makeRotationX(this.spin[i]![n]!)).setPosition(axles[n]!));
    });
    set('fork', bone(axles[1]!, world(0, 0.42, 0.45), front));
    set('arm', bone(world(0, -0.18, -0.12), axles[0]!, up));

    const p = this.poses[i]!;
    const doll = this.dolls[i]!;
    if (b.down > 0) {
      if (!doll.live) doll.begin(p, b.vx * 1.05, Math.max(b.vy, 0) + 2.4, -2.5, 1 / 180);
      // Fixed small steps keep the joints steady at any frame rate.
      for (let t = Math.min(dt, 0.05); t > 1e-4; t -= 1 / 60) doll.step(p, track, 1 / 60);
    } else {
      doll.live = false;
      const { lean, squat, tuck } = shape;
      const pelvis = world(0, 0.6 - squat * 0.2 - tuck * 0.06 - Math.abs(lean) * 0.05, -0.27 + (lean > 0 ? lean * 0.16 : lean * 0.24) - tuck * 0.05);
      const pitch = 0.72 + tuck * 0.22 + squat * 0.18 + (lean > 0 ? lean * 0.12 : -lean * 0.02);
      const spine = front.clone().multiplyScalar(Math.sin(pitch)).addScaledVector(up, Math.cos(pitch));
      p.pelvis.copy(pelvis);
      p.neck.copy(pelvis).addScaledVector(spine, TORSO + 0.1);
      // Heads stay level: riders look where they are going, not where the bike points.
      const look = spine.clone().multiplyScalar(0.5).addScaledVector(up, 0.9).normalize();
      p.crown.copy(p.neck).addScaledVector(look, 0.2);
      for (const [s, L] of [[1, 'L'], [-1, 'R']] as const) {
        const [shoulder, hip, hand, foot] = [p[`shoulder${L}`], p[`hip${L}`], p[`hand${L}`], p[`foot${L}`]];
        shoulder.copy(pelvis).addScaledVector(spine, TORSO - 0.03).addScaledVector(side, s * 0.17);
        hip.copy(pelvis).addScaledVector(side, s * 0.09);
        hand.copy(world(s * 0.35, 0.64, 0.35));
        foot.copy(world(s * 0.185, -0.2, -0.1));
        bend(shoulder, hand, UPPER, FORE + 0.03, side.clone().multiplyScalar(s * 0.9).addScaledVector(up, 0.25).addScaledVector(front, -0.3), p[`elbow${L}`]);
        bend(hip, foot, THIGH, SHIN, front.clone().addScaledVector(side, s * 0.3).addScaledVector(up, 0.2), p[`knee${L}`]);
      }
    }
    const chest = p.neck.clone().sub(p.pelvis).normalize();
    const across = p.shoulderL.clone().sub(p.shoulderR).normalize();
    const face = across.clone().cross(chest).normalize();
    set('torso', bone(p.pelvis, p.neck, face));
    set('head', bone(p.neck, p.crown, face.clone().addScaledVector(front, b.down > 0 ? 0 : 0.8)));
    for (const L of ['L', 'R'] as const) {
      set('upper', bone(p[`shoulder${L}`], p[`elbow${L}`], face));
      set('fore', bone(p[`elbow${L}`], p[`hand${L}`], b.down > 0 ? face : up));
      set('thigh', bone(p[`hip${L}`], p[`knee${L}`], face));
      set('shin', bone(p[`knee${L}`], p[`foot${L}`], b.down > 0 ? face : front));
    }
  }

  private write(name: PartName, level: Level, m: THREE.Matrix4, look: (typeof LOOKS)[number]): void {
    const mesh = this.meshes[name][level]!;
    const n = mesh.count++;
    mesh.setMatrixAt(n, m);
    PAINTS.paint.set(look.paint).toArray(mesh.instanceColor!.array as Float32Array, n * 3);
    PAINTS.trim.set(look.trim).toArray((mesh.geometry.getAttribute('trim') as THREE.BufferAttribute).array as Float32Array, n * 3);
  }

  end(): void {
    for (const levels of Object.values(this.meshes)) for (const m of levels) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
      m.geometry.getAttribute('trim').needsUpdate = true;
    }
  }
}
const PAINTS = { paint: new THREE.Color(), trim: new THREE.Color() };

const scratch = { x: v3(0, 0, 0), y: v3(0, 0, 0), z: v3(0, 0, 0) };
/** Turns a part so its +y runs from `a` to `b` and its +z faces `front` as nearly as it can. */
function bone(a: THREE.Vector3, b: THREE.Vector3, front: THREE.Vector3): THREE.Matrix4 {
  const { x, y, z } = scratch;
  y.copy(b).sub(a).normalize();
  z.copy(front).addScaledVector(y, -front.dot(y));
  if (z.lengthSq() < 1e-5) z.set(y.y, -y.x, 0.01);
  z.normalize();
  x.crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(a);
}
