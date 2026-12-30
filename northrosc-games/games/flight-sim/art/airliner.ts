import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { patch } from '@/render3d/patch';
import { MIRROR } from '@/render3d/pipeline';
import { clamp, lerp, smoothstep } from '@/sdk/math';
import { foil, hinged, lamp, skin, stand, type End, type Flap, type PlaneModel, type Pose, type Shape } from './aircraft';
import type { PlaneId } from '../play/planes';

/** The three airliners, built from their real proportions in metres. Paint and names are Northrosc's own. */
type Level = 0 | 1 | 2;
export type JetId = Exclude<PlaneId, 'light'>;
type V3 = [number, number, number];
const WHITE = 0xf3f4f6;
const METAL = 0xb9bec9;
const WING = 0xc4c9d2;

interface Look {
  nose: number; tail: number;
  /** Body: half width, top, bottom, and height of the nose tip and tail cone. */
  wide: number; top: number; bottom: number; noseY: number; tailY: number; tailW: number;
  /** Length over which the width, top and bottom close at the nose, and all of them at the tail. */
  close: [number, number, number]; taper: number;
  /** The 747's upper deck: height, half width, and where it starts to sink and ends. */
  hump?: { top: number; wide: number; from: number; to: number };
  wing: [End, End, End];
  tailplane: [End, End];
  /** Fin sections: `x` is the height above the body axis. */
  fin: [End, End];
  engines: { x: number; y: number; z: number; r: number; length: number; blades: number }[];
  gear: { nose: V3; mains: { at: V3; rows: number }[] };
  tip: 'fence' | 'rake' | 'winglet';
  /** Window rows: height, front and back. Doors as positions along the body. */
  rows: V3[]; doors: number[];
  /** Cockpit glass: bottom, top, and the point its panes turn around. */
  glass: V3;
  title: { y: number; h: number; z: number; text: string };
  paint: { tail: number; band: number; belly: number; line: number };
}

export const LOOKS: Record<JetId, Look> = {
  a380: {
    nose: 34, tail: -38.7, wide: 3.57, top: 4.2, bottom: -4.2, noseY: -1.45, tailY: 1.9, tailW: 0.3, close: [9.5, 12, 8.5], taper: 27,
    wing: [{ x: 2.6, y: -2.7, z: 11.9, chord: 17.6, thick: 0.13 }, { x: 14.6, y: -0.95, z: 3.6, chord: 10.7, thick: 0.115 }, { x: 39.2, y: 2.7, z: -13.6, chord: 3.9, thick: 0.1 }],
    tailplane: [{ x: 0.6, y: 1.5, z: -25.2, chord: 10.4, thick: 0.1 }, { x: 15.2, y: 3, z: -35.6, chord: 4.1, thick: 0.09 }],
    fin: [{ x: 3.4, y: 0, z: -20.6, chord: 13.4, thick: 0.1 }, { x: 17.6, y: 0, z: -33.6, chord: 5.4, thick: 0.09 }],
    engines: [14.9, 25.7].flatMap((x, i) => [1, -1].map((s) => ({ x: x * s, y: [-3.35, -1.95][i]!, z: [8.4, 0.9][i]!, r: 1.72, length: 5.9, blades: 24 }))),
    gear: { nose: [0, -3.6, 28.5], mains: [{ at: [6.2, -1.9, -2.2], rows: 2 }, { at: [-6.2, -1.9, -2.2], rows: 2 }, { at: [2.6, -3.7, -5], rows: 3 }, { at: [-2.6, -3.7, -5], rows: 3 }] },
    tip: 'fence', rows: [[-0.95, 25.5, -26], [1.95, 24, -24]], doors: [24.6, 13, 1.5, -11, -22], glass: [0.15, 1.12, 28.2],
    title: { y: 0.55, h: 1.75, z: 20, text: 'NORTHROSC' }, paint: { tail: 0x1b2466, band: 0xff4d2e, belly: 0xdfe3ea, line: -2.6 },
  },
  b777: {
    nose: 33, tail: -40.9, wide: 3.1, top: 3.1, bottom: -3.1, noseY: -0.95, tailY: 1.6, tailW: 0.12, close: [9, 10.5, 8], taper: 25,
    wing: [{ x: 2.1, y: -1.9, z: 9, chord: 14.6, thick: 0.13 }, { x: 10, y: -0.85, z: 3.7, chord: 8.7, thick: 0.115 }, { x: 29.6, y: 1.7, z: -9.4, chord: 2.7, thick: 0.1 }],
    tailplane: [{ x: 0.4, y: 1.1, z: -28.6, chord: 7.6, thick: 0.1 }, { x: 10.8, y: 2, z: -36, chord: 2.8, thick: 0.09 }],
    fin: [{ x: 2.5, y: 0, z: -25, chord: 11, thick: 0.1 }, { x: 12.9, y: 0, z: -35.6, chord: 4.2, thick: 0.09 }],
    engines: [1, -1].map((s) => ({ x: 9.6 * s, y: -2.75, z: 10.4, r: 1.92, length: 7.1, blades: 22 })),
    gear: { nose: [0, -2.6, 27], mains: [{ at: [5.5, -1.5, -3.2], rows: 3 }, { at: [-5.5, -1.5, -3.2], rows: 3 }] },
    tip: 'rake', rows: [[0.62, 25.5, -28.5]], doors: [26, 13.5, -1, -15, -27.5], glass: [0.62, 1.5, 27.4],
    title: { y: 1.78, h: 1.15, z: 21, text: 'NORTHROSC' }, paint: { tail: 0x0b7a75, band: 0xffc22e, belly: 0xd5dae2, line: -1.5 },
  },
  b747: {
    nose: 31, tail: -39.7, wide: 3.25, top: 3.25, bottom: -3.25, noseY: -0.75, tailY: 1.7, tailW: 0.3, close: [9.5, 8.6, 8], taper: 26,
    hump: { top: 4.6, wide: 2.35, from: 9, to: -1.5 },
    wing: [{ x: 2.2, y: -2.1, z: 11.3, chord: 15.4, thick: 0.13 }, { x: 12, y: -0.95, z: 2.8, chord: 9.3, thick: 0.115 }, { x: 31, y: 1.5, z: -13.9, chord: 4, thick: 0.1 }],
    tailplane: [{ x: 0.5, y: 1.1, z: -26, chord: 9, thick: 0.1 }, { x: 11.1, y: 2.3, z: -34.8, chord: 3, thick: 0.09 }],
    fin: [{ x: 2.6, y: 0, z: -22, chord: 13, thick: 0.1 }, { x: 14, y: 0, z: -34.4, chord: 4.4, thick: 0.09 }],
    engines: [11.7, 20.8].flatMap((x, i) => [1, -1].map((s) => ({ x: x * s, y: [-2.85, -1.7][i]!, z: [7.4, -0.6][i]!, r: 1.36, length: 5.6, blades: 26 }))),
    gear: { nose: [0, -2.7, 23.5], mains: [{ at: [5.5, -1.6, -1.8], rows: 2 }, { at: [-5.5, -1.6, -1.8], rows: 2 }, { at: [1.9, -2.8, -4.8], rows: 2 }, { at: [-1.9, -2.8, -4.8], rows: 2 }] },
    tip: 'winglet', rows: [[0.4, 25.5, -27], [3.05, 20.5, 5.5]], doors: [23.5, 14, 2, -11, -24.5], glass: [3.02, 3.78, 20.4],
    title: { y: 1.72, h: 1.35, z: 17, text: 'NORTHROSC' }, paint: { tail: 0x6d28d9, band: 0x22d3ee, belly: 0xc3c9d4, line: -1.2 },
  },
};

const round = (v: number, e = 0.5) => (1 - (1 - clamp(v, 0, 1)) ** 2) ** e;
/** Top, bottom and half width of the body at one station. */
function section(k: Look, z: number): { top: number; bottom: number; wide: number; main: number } {
  const [w, t, b] = k.close.map((l, i) => round((k.nose - z) / l, i ? 0.56 : 0.5)) as V3;
  const v = clamp((z - k.tail) / k.taper, 0, 1);
  const raise = 1 - (1 - v) ** 1.75;
  const deck = k.hump ? lerp(k.top, k.hump.top, smoothstep(k.hump.to, k.hump.from, z)) : k.top;
  const high = lerp(k.tailY + 0.65, deck, 1 - (1 - v) ** 2.4);
  const main = lerp(k.tailY + 0.65, k.top, 1 - (1 - v) ** 2.4);
  return {
    top: lerp(k.noseY, high, t), main: lerp(k.noseY, main, t),
    bottom: lerp(k.noseY, lerp(k.tailY - 0.65, k.bottom, raise), b),
    wide: lerp(k.tailW, k.wide, 1 - (1 - v) ** 1.9) * w,
  };
}
function bodyShape(k: Look): Shape {
  return (z, a) => {
    const s = section(k, z);
    const mid = (s.main + s.bottom) / 2;
    const half = Math.max(1e-3, (s.main - s.bottom) / 2);
    if (!k.hump || s.top - s.main < 0.02) return [Math.cos(a) * s.wide, mid + Math.sin(a) * half];
    const y = (s.top + s.bottom) / 2 + (Math.sin(a) * (s.top - s.bottom)) / 2;
    const round2 = (v: number) => Math.sqrt(Math.max(0, 1 - v * v));
    const lower = s.wide * round2((y - mid) / half);
    const low2 = s.main - 2.4 * (s.wide / k.wide);
    const upper = k.hump.wide * (s.wide / k.wide) * round2((y - (s.top + low2) / 2) / ((s.top - low2) / 2));
    return [Math.sign(Math.cos(a)) * Math.max(lower, upper), y];
  };
}
/** Keeps the place on the plane that each point came from, so paint stays put on moving parts. */
function spotted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.setAttribute('spot', g.getAttribute('position').clone());
}
const body = (g: THREE.BufferGeometry) => spotted(finish(g, WHITE, 0.24, 0.05));

const wingAt = (k: Look, x: number): End => {
  const [a, b, c] = k.wing;
  const [p, q] = x < b.x ? [a, b] : [b, c];
  const t = (x - p.x) / (q.x - p.x);
  return { x, y: lerp(p.y, q.y, t), z: lerp(p.z, q.z, t), chord: lerp(p.chord, q.chord, t), thick: lerp(p.thick, q.thick, t) };
};
const mirror = (e: End): End => ({ ...e, x: -e.x });
const rib = (t: number) => 5 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
/** A point on the wing: `t` runs from the front edge to the back edge. */
const onWing = (e: End, t: number, under = false): THREE.Vector3 => new THREE.Vector3(e.x, e.y + rib(t) * e.chord * e.thick * (under ? -0.62 : 1), e.z - t * e.chord);

function wingFlap(k: Look, x0: number, x1: number, side: 1 | -1, seg: number): Flap {
  const f = (e: End) => (side > 0 ? e : mirror(e));
  const [r, t] = [wingAt(k, x0), wingAt(k, x1)];
  const g = finish(foil(f(r), f(t), 0.7, 1, 3, seg), WING, 0.36, 0.25);
  const edge = (e: End) => new THREE.Vector3(e.x * side, e.y - e.chord * e.thick * 0.12, e.z - e.chord * 0.72);
  return side > 0 ? hinged(g, edge(t), edge(r)) : hinged(g, edge(r), edge(t));
}
/** A lift-dumping panel lying flush on top of the wing. */
function panel(k: Look, x0: number, x1: number, side: 1 | -1): Flap {
  const p = ([[x0, 0.58], [x1, 0.58], [x1, 0.72], [x0, 0.72]] as const).map(([x, t]) => { const v = onWing(wingAt(k, x), t); v.x *= side; v.y += 0.025; return v; });
  const low = p.map((v) => v.clone().setY(v.y - 0.05));
  const all = [...p, ...low];
  const g = new THREE.BufferGeometry();
  const faces = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  const pos: number[] = [];
  for (const [a, b, c, d] of faces as [number, number, number, number][]) for (const i of side > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) pos.push(...all[i]!.toArray());
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const h = finish(g, 0xb4bac5, 0.4, 0.25);
  return side > 0 ? hinged(h, p[1]!.clone(), p[0]!.clone()) : hinged(h, p[0]!.clone(), p[1]!.clone());
}

/** Spinning round shape along z from [z, radius] pairs. */
const turned = (points: [number, number][], seg: number) => new THREE.LatheGeometry(points.map(([z, r]) => new THREE.Vector2(Math.max(r, 1e-3), z)), seg).rotateX(Math.PI / 2);

function engine(e: Look['engines'][number], k: Look, l: Level): THREE.BufferGeometry[] {
  const seg = [48, 24, 12][l]!;
  const { r, length: n } = e;
  const out: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, hex: number, rough: number, metal: number) => out.push(finish(g.translate(e.x, e.y, e.z), hex, rough, metal));
  // Cowling, polished lip, inner duct, exhaust.
  put(turned([[-n, r * 0.72], [-n * 0.8, r * 0.88], [-n * 0.5, r * 1.03], [-n * 0.22, r * 1.06], [-n * 0.05, r * 0.99]], seg), k.paint.tail, 0.25, 0.15);
  put(turned([[-n * 0.05, r * 0.99], [-0.02, r * 0.95], [0.05, r * 0.9], [-0.02, r * 0.85], [-n * 0.07, r * 0.82]], seg), 0xd9dde4, 0.16, 0.95);
  put(turned([[-n * 0.07, r * 0.82], [-n * 0.2, r * 0.8]], seg), 0x596070, 0.5, 0.4);
  put(turned([[-n * 1.22, r * 0.33], [-n, r * 0.5], [-n * 0.86, r * 0.56]], seg), 0x7d736b, 0.35, 0.9);
  put(turned([[-n * 1.4, 0.01], [-n * 1.2, r * 0.18], [-n * 1.05, r * 0.27]], seg), 0x4d4844, 0.4, 0.9);
  // The dark gap between cowling and core.
  put(turned([[-n * 0.94, r * 0.74], [-n * 0.94, r * 0.45]], seg), 0x0c0d10, 0.9, 0);
  // Pylon up to the wing.
  const w = wingAt(k, Math.abs(e.x));
  const top = onWing(w, 0.12, true);
  const py = (y: number, z: number, chord: number) => ({ x: y, y: 0, z, chord, thick: 0.09 });
  const h = top.y + 0.35 - (e.y + r * 0.9);
  out.push(finish(stand(foil(py(0, -n * 0.18, n * 0.95), py(h, w.z - e.z + 0.6, w.chord * 0.62), 0, 1, 2, l ? 4 : 10)).translate(e.x, e.y + r * 0.9, e.z), WHITE, 0.3, 0.1));
  return out;
}
/** Fan blades and spinner of one engine, about its own centre. */
function fan(r: number, blades: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < blades; i++) {
    const g = new THREE.BoxGeometry(0.03, r * 0.62, r * 0.3, 1, 4, 1);
    const p = g.getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v) + r * 0.49;
      const a = lerp(0.35, 1.05, y / (r * 0.8));
      const [x, z] = [p.getX(v), p.getZ(v)];
      p.setXYZ(v, x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a));
    }
    g.computeVertexNormals();
    parts.push(finish(g.rotateZ((i / blades) * Math.PI * 2), 0x3b3f49, 0.3, 0.85));
  }
  parts.push(finish(turned([[-0.05, r * 0.26], [r * 0.2, r * 0.2], [r * 0.42, 0.001]], 28), 0x23262e, 0.35, 0.4));
  // The white swirl that shows ground crew the engine is turning.
  const swirl = Array.from({ length: 14 }, (_, i) => { const t = i / 13; const q = r * lerp(0.05, 0.2, t); return new THREE.Vector3(Math.cos(t * 5) * q, Math.sin(t * 5) * q, r * lerp(0.4, 0.21, t)); });
  parts.push(finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(swirl), 40, r * 0.018, 6), 0xffffff, 0.5, 0));
  return mergeGeometries(parts)!;
}

/** One leg with its wheels, hanging from its own hinge. */
function leg(drop: number, rows: number, radius: number, l: Level): THREE.BufferGeometry {
  const seg = [28, 14, 8][l]!;
  const parts: THREE.BufferGeometry[] = [];
  const axle = -drop + radius;
  parts.push(finish(new THREE.CylinderGeometry(0.24, 0.24, drop * 0.55, seg).translate(0, -drop * 0.2, 0), 0xe5e8ee, 0.35, 0.3));
  parts.push(finish(new THREE.CylinderGeometry(0.15, 0.15, drop * 0.6, seg).translate(0, axle + drop * 0.28, 0), METAL, 0.12, 1));
  if (l < 2) parts.push(finish(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, axle + 0.9, 0), new THREE.Vector3(0, -0.1, rows > 1 ? 1.7 : -1.5)), 1, 0.09, 8), 0xe5e8ee, 0.35, 0.3));
  const wide = rows > 1 ? 0.72 : 0.45;
  if (rows > 1) parts.push(finish(new THREE.CylinderGeometry(0.17, 0.17, (rows - 1) * radius * 2.3, 10).rotateX(Math.PI / 2).translate(0, axle, 0), 0xe5e8ee, 0.4, 0.3));
  for (let i = 0; i < rows; i++) {
    const z = (i - (rows - 1) / 2) * radius * 2.3;
    parts.push(finish(new THREE.CylinderGeometry(0.1, 0.1, wide * 2, 8).rotateZ(Math.PI / 2).translate(0, axle, z), METAL, 0.3, 0.8));
    for (const s of [1, -1]) {
      parts.push(finish(turned([[-0.23, radius * 0.5], [-0.25, radius * 0.8], [-0.17, radius * 0.97], [0, radius], [0.17, radius * 0.97], [0.25, radius * 0.8], [0.23, radius * 0.5]], seg).rotateY(Math.PI / 2).translate(s * wide, axle, z), 0x15161a, 0.9, 0));
      parts.push(finish(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.36, seg).rotateZ(Math.PI / 2).translate(s * wide, axle, z), 0xaeb4c0, 0.35, 0.8));
    }
  }
  return mergeGeometries(parts)!;
}

/** Everything that never moves, apart from the painted body. */
function frame(k: Look, l: Level): THREE.BufferGeometry {
  const [spans, seg] = ([[14, 14], [6, 8], [2, 4]] as const)[l]!;
  const parts: THREE.BufferGeometry[] = [];
  const grey = (g: THREE.BufferGeometry, hex = WING, rough = 0.34, metal = 0.25) => parts.push(finish(g, hex, rough, metal));
  const [root, kink, tip] = k.wing;
  const last = wingAt(k, lerp(kink.x, tip.x, 0.9));
  for (const s of [1, -1] as const) {
    const f = (e: End) => (s > 0 ? e : mirror(e));
    grey(foil(f(root), f(kink), 0, 0.76, spans, seg));
    grey(foil(f(kink), f(last), 0, 0.76, spans, seg));
    const end = k.tip === 'rake' ? { x: 32.4, y: tip.y + 0.35, z: tip.z - 3.1, chord: 0.9, thick: 0.09 } : tip;
    grey(foil(f(last), f(tip), 0, 1, 3, seg, false));
    if (k.tip === 'rake') grey(foil(f(tip), f(end), 0, 1, 6, seg, true), k.paint.tail);
    else {
      const plate = (height: number, lean: number, chord: number) => {
        const g = foil({ x: 0, y: 0, z: 0, chord, thick: 0.09 }, { x: height, y: 0, z: -height * 0.9, chord: chord * 0.42, thick: 0.08 }, 0, 1, 6, seg, true);
        g.applyMatrix4(new THREE.Matrix4().makeRotationZ(lean));
        if (s < 0) { g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } g.computeVertexNormals(); }
        grey(g.translate(tip.x * s, tip.y + 0.05, tip.z - 0.25), k.paint.tail);
      };
      if (k.tip === 'fence') { plate(1.35, Math.PI / 2, 3); plate(1.2, -Math.PI / 2, 3); }
      else plate(2.1, 1.22, 3.4);
    }
    // Fairing where the wing meets the belly, and the covers of the flap tracks.
    const [a, b] = k.tailplane;
    parts.push(finish(foil(f(a), f(b), 0, 0.68, Math.max(2, spans >> 1), seg, false), WHITE, 0.28, 0.08));
    if (l < 2) for (const q of [0.62, 1.15, 1.6, 2.05]) {
      const x = q < 1 ? lerp(root.x, kink.x, q) : lerp(kink.x, tip.x, (q - 1) * 0.62);
      const w = wingAt(k, x);
      const long = w.chord * 0.3 + 1.2;
      const pod: Shape = (z, t) => { const h = Math.sqrt(Math.max(0, 1 - (z / long) ** 2)); return [Math.cos(t) * 0.26 * h, Math.sin(t) * 0.42 * h]; };
      const g = skin(-long, long, l ? 8 : 16, l ? 8 : 14, pod);
      grey(g.translate(x * s, onWing(w, 0.8, true).y - 0.3, w.z - w.chord * 0.86), 0xb4bac5);
    }
  }
  const fair: Shape = (z, a) => { const h = round((k.wing[0].z + 3 - z) / 9) * round((z - (k.wing[0].z - k.wing[0].chord - 5)) / 9); return [Math.cos(a) * (k.wide + 0.55) * h, k.bottom * 0.62 + Math.sin(a) * (Math.abs(k.bottom) * 0.5) * h]; };
  parts.push(finish(skin(root.z - root.chord - 5, root.z + 3, [36, 18, 8][l]!, [30, 16, 10][l]!, fair), k.paint.belly, 0.3, 0.08));
  for (const e of k.engines) parts.push(...engine(e, k, l));
  if (l === 0) for (const z of [root.z + 2, -12]) parts.push(finish(at(new THREE.BoxGeometry(0.05, 0.6, 0.5), 0, section(k, z).top + 0.25, z, -0.3), WHITE, 0.4, 0.1));
  return mergeGeometries(parts)!;
}
/** Painted parts that never move: body and front of the fin. */
function shell(k: Look, l: Level): THREE.BufferGeometry {
  const [stations, ring, spans, seg] = ([[110, 56, 12, 12], [44, 28, 5, 7], [20, 14, 2, 4]] as const)[l]!;
  const [a, b] = k.fin;
  return mergeGeometries([body(skin(k.tail, k.nose, stations, ring, bodyShape(k))), body(stand(foil(a, b, 0, 0.7, spans, seg, false)))])!;
}

function titleTexture(k: Look, name: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.font = '800 200px "Unbounded Variable", system-ui, sans-serif';
  g.fillText(k.title.text, 20, 136, 1450);
  g.font = '600 92px "Figtree Variable", system-ui, sans-serif';
  g.fillText(name, 1540, 176, 490);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
const NAMES: Record<JetId, string> = { a380: 'A380', b777: '777', b747: '747' };
/** Paint, windows, doors and lettering, drawn from the position on the body so every edge stays sharp. */
function bodyMaterial(id: JetId, night: { value: number }): THREE.MeshStandardMaterial {
  const k = LOOKS[id];
  const col = (hex: number) => ({ value: new THREE.Color(hex) });
  const rows = [0, 1].map((i) => new THREE.Vector3(...(k.rows[i] ?? [99, 1, 0])));
  const text = titleTexture(k, NAMES[id]);
  const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.1 }), {
    key: 'airliner',
    uniforms: {
      rows: { value: rows }, doors: { value: k.doors }, pane: { value: new THREE.Vector3(...k.glass) }, tone: col(k.paint.tail), band: col(k.paint.band), under: col(k.paint.belly),
      line: { value: k.paint.line }, wrap: { value: k.fin[0].z + 1.5 }, night, tTitle: { value: text }, title: { value: new THREE.Vector4(k.title.z, k.title.y, k.title.h * 8, k.title.h) },
      noseZ: { value: k.nose },
    },
    vertexHead: 'attribute vec2 finish; attribute vec3 spot; varying vec2 vFinish; varying vec3 vSpot;',
    vertex: { begin_vertex: 'vFinish = finish; vSpot = spot;' },
    fragmentHead: /* glsl */ `
varying vec2 vFinish; varying vec3 vSpot;
uniform vec3 rows[2]; uniform float doors[5]; uniform vec3 pane, tone, band, under; uniform float line, wrap, night, noseZ; uniform sampler2D tTitle; uniform vec4 title;
float glassy; vec3 cabin;
float below(float v, float aa) { return smoothstep(aa, -aa, v); }
float hs(float n) { return fract(sin(n * 91.7) * 4375.5); }`,
    fragment: {
      color_fragment: /* glsl */ `
float z = vSpot.z, y = vSpot.y;
float ay = fwidth(y) + 1e-3, az = fwidth(z) + 1e-3, soft = max(ay, az);
vec3 c = diffuseColor.rgb;
c = mix(c, under, below(y - line - 0.4 * smoothstep(-12.0, -34.0, z) * 6.0, ay));
// The tail colour sweeps down round the back of the body.
float s = z - wrap + y * 0.75;
c = mix(c, band, below(s - 1.7, soft) * below(-(s - 0.5), soft));
c = mix(c, tone, below(s, soft));
// Skin panels.
float seam = min(abs(fract(z / 5.3) - 0.5) * 5.3, 9.0);
c *= 1.0 - 0.13 * smoothstep(0.03 + az, 0.03, seam) * smoothstep(0.12, 0.03, soft);
glassy = 0.0; cabin = vec3(0.0);
for (int i = 0; i < 2; i++) {
  float dy = y - rows[i].x, on = step(rows[i].z, z) * step(z, rows[i].y);
  float cell = floor(z / 0.56);
  // A few blinds are down.
  float open = step(0.16, hs(cell + float(i) * 37.0 + step(0.0, vSpot.x) * 11.0));
  float d = length(max(abs(vec2((fract(z / 0.56) - 0.5) * 0.56, dy)) - vec2(0.045, 0.11), 0.0)) - 0.085;
  float w = mix(1.0 - smoothstep(-soft, soft, d), 0.36 * below(abs(dy) - 0.19, ay), smoothstep(0.12, 0.34, az)) * on;
  glassy = max(glassy, w * mix(0.25, 1.0, open));
  for (int j = 0; j < 5; j++) {
    vec2 e = abs(vec2(z - doors[j], dy + 0.12)) - vec2(0.42, 0.86);
    float o = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.14;
    float inside = below(o, soft) * on;
    glassy *= 1.0 - inside * step(0.2, abs(z - doors[j]) + abs(dy - 0.1));
    c = mix(c, vec3(0.42, 0.45, 0.5), below(abs(o) - 0.035, soft) * on * smoothstep(0.3, 0.05, soft));
  }
}
cabin = vec3(1.0, 0.8, 0.52) * glassy * night;
// Lettering reads forwards on both sides.
float u = vSpot.x > 0.0 ? (title.x - z) / title.z : (z - title.x + title.z) / title.z;
float v = (y - title.y) / title.w + 0.5;
if (u > 0.0 && u < 1.0 && v > 0.0 && v < 1.0) c = mix(c, tone, texture2D(tTitle, vec2(u, v)).a);
// Cockpit glass: a band that wraps the nose, split into panes.
float turn = abs(atan(vSpot.x, z - pane.z));
float low = pane.x + 0.12 * smoothstep(0.55, 1.35, turn), high = pane.y - 0.22 * smoothstep(0.75, 1.3, turn);
float g = below(low - y, ay) * below(y - high, ay) * step(turn, 1.3) * step(noseZ - 11.5, z);
float at = fwidth(turn) + 1e-3;
for (int i = 0; i < 4; i++) g *= smoothstep(0.016, 0.016 + at, abs(turn - (i == 0 ? 0.0 : i == 1 ? 0.47 : i == 2 ? 0.88 : 1.3)));
glassy = max(glassy, g);
diffuseColor.rgb = mix(c, vec3(0.018, 0.024, 0.036), glassy);`,
      roughnessmap_fragment: 'roughnessFactor = mix(vFinish.x, 0.07, glassy);',
      metalnessmap_fragment: 'metalnessFactor = vFinish.y;',
      emissivemap_fragment: 'totalEmissiveRadiance += cabin * 1.6;',
    },
  });
  m.addEventListener('dispose', () => text.dispose());
  return m;
}

const GEAR_R = 0.68;
const legs = (k: Look, stance: number) => [{ at: k.gear.nose, rows: 1 }, ...k.gear.mains].map((g) => ({ ...g, drop: stance + g.at[1] }));
/** Whole aircraft for the stands: the painted shell, and everything else in one piece. */
export function parkedJet(id: JetId, stance: number): { shell(l: Level): THREE.BufferGeometry; rest(l: Level): THREE.BufferGeometry; paint(night: { value: number }): THREE.Material } {
  const k = LOOKS[id];
  return {
    shell: (l) => {
      const [a, b] = k.fin;
      return mergeGeometries([shell(k, l), body(stand(foil(a, b, 0.68, 1, [8, 4, 2][l]!, [7, 5, 3][l]!)))])!;
    },
    rest: (l) => {
      const parts = [frame(k, l)];
      const [root, kink, tip] = k.wing;
      for (const s of [1, -1] as const) {
        for (const [a, b] of [[root.x, kink.x], [kink.x, lerp(kink.x, tip.x, 0.9)]] as const) { const f = wingFlap(k, a, b, s, [7, 5, 3][l]!); parts.push(f.geometry.translate(f.hinge.x, f.hinge.y, f.hinge.z)); }
        const f = (e: End) => (s > 0 ? e : mirror(e));
        parts.push(finish(foil(f(k.tailplane[0]), f(k.tailplane[1]), 0.66, 1, 2, [7, 5, 3][l]!), WHITE, 0.28, 0.08));
      }
      if (l < 2) for (const e of k.engines) parts.push(fan(e.r, l ? 10 : e.blades).translate(e.x, e.y, e.z - e.length * 0.17));
      for (const g of legs(k, stance)) parts.push(leg(g.drop, g.rows, GEAR_R, Math.max(1, l) as Level).translate(...g.at));
      return mergeGeometries(parts)!;
    },
    paint: (night) => bodyMaterial(id, night),
  };
}

type Kind = 'flap' | 'left' | 'right' | 'elevator' | 'rudder' | 'spoiler';
/** The player's airliner: moving surfaces, turning fans, folding wheels and lamps. */
export class Airliner implements PlaneModel {
  readonly root = new THREE.Group();
  readonly now = new THREE.Matrix4();
  readonly before = new THREE.Matrix4();
  private readonly moving: { node: THREE.Object3D; home: THREE.Vector3; axis: THREE.Vector3; kind: Kind }[] = [];
  private readonly fans: THREE.Object3D[] = [];
  private readonly wheels: { node: THREE.Object3D; nose: boolean; side: number }[] = [];
  private readonly doors: THREE.Object3D[] = [];
  private readonly lod = new THREE.LOD();
  private readonly near = [0, 260, 700];
  private readonly night = { value: 0 };
  private readonly lamps;
  private readonly drop: THREE.Matrix4;

  constructor(id: JetId, stance: number) {
    const k = LOOKS[id];
    this.drop = new THREE.Matrix4().makeTranslation(0, -stance, 0);
    const plain = finishMaterial('airliner-frame');
    const paint = bodyMaterial(id, this.night);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.root) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.enable(MIRROR);
      parent.add(mesh);
      return mesh;
    };
    ([0, 1, 2] as const).forEach((l) => {
      const holder = new THREE.Group();
      add(shell(k, l), paint, holder);
      add(frame(k, l), plain, holder);
      this.lod.addLevel(holder, this.near[l]!);
    });
    this.root.add(this.lod);
    const hinge = (f: Flap, kind: Kind, m: THREE.Material = plain) => {
      const node = new THREE.Group();
      node.position.copy(f.hinge);
      add(f.geometry, m, node);
      this.root.add(node);
      this.moving.push({ node, home: f.hinge.clone(), axis: f.axis, kind });
    };
    const [root, kink, tip] = k.wing;
    const out = lerp(kink.x, tip.x, 0.6);
    for (const s of [1, -1] as const) {
      hinge(wingFlap(k, root.x, kink.x - 0.08, s, 10), 'flap');
      hinge(wingFlap(k, kink.x, out - 0.08, s, 10), 'flap');
      hinge(wingFlap(k, out, lerp(kink.x, tip.x, 0.9), s, 10), s > 0 ? 'left' : 'right');
      for (let i = 0; i < 5; i++) { const w = (out - kink.x) / 5; hinge(panel(k, kink.x + w * i + 0.06, kink.x + w * (i + 1) - 0.06, s), 'spoiler'); }
      hinge(panel(k, lerp(root.x, kink.x, 0.55), kink.x - 0.3, s), 'spoiler');
      const f = (e: End) => (s > 0 ? e : mirror(e));
      const [a, b] = k.tailplane;
      const edge = (e: End) => new THREE.Vector3(e.x * s, e.y, e.z - e.chord * 0.67);
      const g = finish(foil(f(a), f(b), 0.66, 1, 5, 8), WHITE, 0.28, 0.08);
      hinge(s > 0 ? hinged(g, edge(b), edge(a)) : hinged(g, edge(a), edge(b)), 'elevator');
    }
    const [a, b] = k.fin;
    const post = (e: End) => new THREE.Vector3(0, e.x, e.z - e.chord * 0.7);
    hinge(hinged(body(stand(foil(a, b, 0.68, 1, 8, 8))), post(a), post(b)), 'rudder', paint);

    for (const e of k.engines) {
      const f = add(fan(e.r, e.blades), plain);
      f.position.set(e.x, e.y, e.z - e.length * 0.17);
      this.fans.push(f);
    }
    for (const g of legs(k, stance)) {
      const node = new THREE.Group();
      node.position.set(...g.at);
      add(leg(g.drop, g.rows, GEAR_R, 0), plain, node);
      this.root.add(node);
      const nose = g.rows === 1;
      this.wheels.push({ node, nose, side: Math.sign(g.at[0]) });
      // Doors stand open beside the leg while the wheels are down.
      for (const s of [1, -1]) {
        const long = nose ? 3 : g.rows * 1.6;
        const door = add(finish(at(new THREE.BoxGeometry(0.06, 1.2, long, 1, 1, 4), 0, -0.6, 0), k.paint.belly, 0.3, 0.1), plain);
        door.position.set(g.at[0] + s * (nose ? 0.75 : 1.15), g.at[1] + (nose ? 0.25 : -0.1), g.at[2]);
        this.doors.push(door);
      }
    }
    this.lamps = { red: lamp(0xff1420), green: lamp(0x12ff50), white: lamp(0xffffff), beacon: lamp(0xff2010), landing: lamp(0xfff0d0) };
    const bulb = (m: THREE.Material, x: number, y: number, z: number, r = 0.2) => { add(new THREE.SphereGeometry(r, 16, 12).translate(x, y, z), m).castShadow = false; };
    bulb(this.lamps.red, tip.x + 0.05, tip.y + 0.1, tip.z - 0.3);
    bulb(this.lamps.green, -tip.x - 0.05, tip.y + 0.1, tip.z - 0.3);
    bulb(this.lamps.white, 0, k.tailY, k.tail, 0.18);
    for (const s of [1, -1]) bulb(this.lamps.white, s * tip.x, tip.y + 0.1, tip.z - tip.chord, 0.16);
    bulb(this.lamps.beacon, 0, section(k, 2).top + 0.12, 2, 0.22);
    bulb(this.lamps.beacon, 0, k.bottom - 0.75, 1, 0.22);
    for (const s of [1, -1]) { const p = onWing(wingAt(k, root.x + 1.8), 0.015); bulb(this.lamps.landing, p.x * s, p.y, p.z + 0.05, 0.22); }
  }

  pose(x: Pose): void {
    const angle: Record<Kind, number> = { flap: -x.flaps * 0.6, left: -x.roll * 0.36, right: x.roll * 0.36, elevator: x.pitch * 0.36, rudder: x.yaw * 0.42, spoiler: 0 };
    for (const m of this.moving) {
      if (m.kind === 'spoiler') m.node.quaternion.setFromAxisAngle(m.axis, -x.spoilers * 0.85);
      else m.node.quaternion.setFromAxisAngle(m.axis, angle[m.kind] * (m.kind === 'rudder' ? 1 : -1));
      // Airliner flaps also slide back as they drop.
      if (m.kind === 'flap') m.node.position.set(m.home.x, m.home.y - x.flaps * 0.22, m.home.z - x.flaps * 0.95);
    }
    for (const f of this.fans) f.rotation.z -= (4 + x.engine * 55) * x.dt;
    const fold = 1 - smoothstep(0, 1, x.gear);
    for (const w of this.wheels) {
      w.node.visible = x.gear > 0.02;
      if (w.nose) w.node.rotation.set(-fold * 1.55, 0, 0);
      else w.node.rotation.set(0, 0, -w.side * fold * 1.5);
    }
    for (const d of this.doors) d.visible = x.gear > 0.02;
    this.night.value = x.night;
    const glow = 3 + x.night * 9;
    this.lamps.red.emissiveIntensity = this.lamps.green.emissiveIntensity = glow;
    this.lamps.white.emissiveIntensity = x.time % 1.3 < 0.07 ? 45 : glow * 0.4;
    this.lamps.beacon.emissiveIntensity = x.time % 1.1 < 0.14 ? 26 : 0.3;
    this.lamps.landing.emissiveIntensity = (x.night * 24 + 4) * x.gear;
    this.root.updateMatrixWorld();
    this.before.copy(this.now);
    this.now.multiplyMatrices(this.root.matrixWorld, this.drop);
  }
  cut(): void { this.before.copy(this.now); }
  finest(on: boolean): void { this.lod.levels.forEach((l, i) => { l.distance = on ? (i ? 1e6 : 0) : this.near[i]!; }); }
}
