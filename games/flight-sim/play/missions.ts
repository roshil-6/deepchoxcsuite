import { CatmullRomCurve3, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import type { Ground } from '../logic';

export interface Runway {
  x: number; z: number; y: number; heading: number; length: number; halfWidth: number;
  /** Metres from the start of the runway to the best place to touch down. */
  aim: number;
  /** Level ground on each side of the centre line. */
  flat: number;
}
/** A town of towers: middle, radius, tallest building and how many. */
export interface City { x: number; z: number; r: number; tall: number; count: number }
/** Landmarks drawn by `sights.ts`. */
export type Sight =
  | { kind: 'bridge'; from: [number, number]; to: [number, number] }
  | { kind: 'spire'; x: number; z: number; h: number }
  | { kind: 'turbines'; x: number; z: number; heading: number; count: number }
  | { kind: 'wheel'; x: number; z: number; heading: number };
type Land = 'islands' | 'alps' | 'coast' | 'harbour' | 'gulf' | 'fjord';
export interface Ring { x: number; y: number; z: number; heading: number; climb: number }
interface MissionDef {
  /** Also names the look in `themes.ts`. */
  id: string;
  land: Land;
  /** Set for the wide maps with long runways that jets need. */
  jets?: boolean;
  city?: City;
  sights?: Sight[];
  seed: number;
  from: Runway | null;
  to: Runway;
  /** Turning points between take-off and the final approach: x, height, z. */
  via: [number, number, number][];
  /** Where the flight begins when it starts in the air. */
  air?: { x: number; y: number; z: number; speed: number };
}
const strip = (x: number, z: number, y: number, heading: number, length = 900): Runway => ({ x, z, y, heading, length, halfWidth: 15, aim: 150, flat: 75 });
/** An airliner runway: 3 km long, 60 m wide, with room for terminals beside it. */
const long = (x: number, z: number, y: number, heading: number): Runway => ({ x, z, y, heading, length: 3000, halfWidth: 30, aim: 400, flat: 560 });
const HARBOUR: City = { x: 300, z: -300, r: 2500, tall: 330, count: 620 };
const GULF: City = { x: 700, z: 900, r: 2300, tall: 420, count: 420 };
const BRIDGE: Sight = { kind: 'bridge', from: [2500, 900], to: [4750, 2350] };

export const MISSIONS: Record<string, MissionDef> = {
  islands: {
    id: 'islands', land: 'islands', seed: 11, from: strip(-3700, 2650, 7, 2.2), to: strip(3700, -1500, 9, 1.2),
    via: [[-2560, 105, 1800], [-1500, 185, 1420], [-560, 215, 620], [-40, 190, -520], [420, 160, -1560], [1010, 130, -2300]],
  },
  alps: {
    id: 'alps', land: 'alps', seed: 23, from: strip(-3900, -2700, 60, 0.9), to: strip(3300, 2650, 330, 1.15, 760),
    via: [[-2850, 165, -1920], [-1950, 225, -1050], [-1500, 235, 60], [-620, 260, 900], [400, 320, 1080], [1010, 395, 1450]],
  },
  storm: {
    id: 'storm', land: 'coast', seed: 37, from: null, to: strip(2700, -900, 6, 1.75), air: { x: -4700, y: 430, z: 2100, speed: 55 },
    via: [[-3750, 390, 1650], [-2850, 340, 900], [-2150, 290, 60], [-1250, 240, -420], [-240, 190, -520]],
  },
  harbour: {
    id: 'harbour', land: 'harbour', jets: true, seed: 51, from: long(-8300, 4300, 8, 1.75), to: long(7700, -5300, 9, 2.6),
    via: [[-4100, 330, 3650], [-1500, 470, 3350], [1100, 520, 3300], [3300, 480, 1900]],
    city: HARBOUR, sights: [BRIDGE, { kind: 'wheel', x: 250, z: 2050, heading: 0.1 }],
  },
  harbournight: {
    id: 'harbournight', land: 'harbour', jets: true, seed: 51, from: null, to: long(-8300, 4300, 8, -1.2), air: { x: 10900, y: 900, z: 4300, speed: 112 },
    via: [[7900, 800, 3500], [5200, 690, 2700], [2500, 580, 2400], [-300, 470, 2500], [-2700, 350, 2350]],
    city: HARBOUR, sights: [BRIDGE, { kind: 'wheel', x: 250, z: 2050, heading: 0.1 }],
  },
  gulf: {
    id: 'gulf', land: 'gulf', jets: true, seed: 67, from: long(-8300, -300, 9, 1.35), to: long(8300, -6200, 60, 2.9),
    via: [[-4200, 350, 1200], [-1500, 500, 2900], [1600, 580, 3400], [4600, 560, 2500], [6500, 450, 300]],
    city: GULF, sights: [{ kind: 'spire', x: 700, z: 900, h: 640 }],
  },
  canyon: {
    id: 'canyon', land: 'gulf', jets: true, seed: 67, from: long(8300, -6200, 60, -1.85), to: long(-6900, -900, 9, 0.05),
    via: [[4000, 380, -7450], [1200, 500, -7500], [-1700, 540, -8500], [-4000, 500, -8900], [-6100, 420, -8250], [-7250, 310, -6300]],
    city: GULF, sights: [{ kind: 'spire', x: 700, z: 900, h: 640 }],
  },
  fjord: {
    id: 'fjord', land: 'fjord', jets: true, seed: 83, from: long(-8600, -5600, 9, 0.75), to: long(8300, 7100, 30, 0.85),
    via: [[-5400, 360, -2300], [-3200, 500, -300], [-600, 590, 900], [2000, 590, 1300], [3800, 500, 2700]],
    sights: [{ kind: 'turbines', x: -2100, z: 700, heading: 0.9, count: 9 }],
  },
  aurora: {
    id: 'aurora', land: 'fjord', jets: true, seed: 97, from: null, to: long(-7000, -7300, 12, -2.1), air: { x: 10600, y: 980, z: -4900, speed: 112 },
    via: [[7600, 870, -4700], [4800, 760, -3900], [2000, 640, -3400], [-700, 500, -3700]],
    city: { x: -7400, z: -6500, r: 850, tall: 42, count: 150 },
    sights: [{ kind: 'turbines', x: 1200, z: -3700, heading: 1.5, count: 7 }],
  },
};

/** Slope of the final approach. */
export const GLIDE = 0.0612;
export const CELLS = 1024;
const COARSE = 160;

/** Height map, runways, rings and route of one mission. The mesh and the wheels read the same numbers. */
export class Mission implements Ground {
  readonly route: Vector3[] = [];
  readonly spacing: number;
  readonly rings: Ring[] = [];
  readonly map = new Float32Array((CELLS + 1) ** 2);
  readonly strips: Runway[];
  readonly to: Runway;
  readonly from: Runway | null;
  /** Width of the square map, and of one cell of its height map, in metres. */
  readonly size: number;
  readonly cell: number;
  /** How much larger rings and distances are than for the light plane. */
  readonly scale: number;
  readonly ceiling: number;
  /** Position along the route where the last approach begins. */
  readonly final: number;

  constructor(readonly def: MissionDef) {
    this.size = def.jets ? 25_600 : 12_800;
    this.cell = this.size / CELLS;
    this.scale = def.jets ? 1.75 : 1;
    this.ceiling = def.jets ? 2800 : 1900;
    this.to = def.to;
    this.from = def.from;
    this.strips = [def.to, ...(def.from ? [def.from] : [])];
    const { to, from, air } = def;
    const out = (r: Runway, along: number, up: number) => new Vector3(r.x + Math.sin(r.heading) * along, r.y + up, r.z + Math.cos(r.heading) * along);
    const threshold = to.aim - to.length / 2;
    const glide = (d: number) => out(to, threshold - d, d * GLIDE);
    const [far, mid, near] = def.jets ? [3300, 1900, 700] : [1500, 850, 300];
    const points = [
      ...(from ? [out(from, -from.length / 2 + 30, 1), out(from, 0, 3), out(from, from.length / 2 + (def.jets ? 0 : 120), def.jets ? 55 : 42)] : [new Vector3(air!.x, air!.y, air!.z)]),
      ...def.via.map((v) => new Vector3(...v)), glide(far), glide(mid), glide(near), glide(0),
    ];
    const curve = new CatmullRomCurve3(points, false, 'centripetal');
    curve.arcLengthDivisions = 1200;
    const count = Math.round(curve.getLength() / 25);
    this.spacing = curve.getLength() / count;
    for (let i = 0; i <= count; i++) this.route.push(curve.getPointAt(i / count));
    this.final = Math.round((curve.getLength() - far) / this.spacing);
    if (def.jets) this.soften(from ? 3600 : 0);
    const closest = (p: Vector3) => this.route.reduce((best, q, i) => (q.distanceToSquared(p) < this.route[best]!.distanceToSquared(p) ? i : best), 0);
    for (const p of [...def.via.map((v) => new Vector3(...v)), glide(far), glide(mid)]) {
      const i = closest(p);
      const a = this.route[Math.max(0, i - 2)]!;
      const b = this.route[Math.min(count, i + 2)]!;
      const on = def.jets ? this.route[i]! : p;
      this.rings.push({ x: on.x, y: on.y, z: on.z, heading: Math.atan2(b.x - a.x, b.z - a.z), climb: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) });
    }
    this.final = closest(glide(far));
    this.shape();
  }

  /** Rounds the corners off, because a heavy jet needs over two kilometres to turn. The runway ends stay put. */
  private soften(start: number): void {
    const { route, spacing, final } = this;
    const reach = Math.round(1100 / spacing);
    for (let pass = 0; pass < 3; pass++) {
      const old = route.map((p) => p.clone());
      for (let i = 1; i < final; i++) {
        // Less and less rounding towards both ends.
        const w = Math.min(reach, Math.floor(Math.max(0, i - start / spacing)), final - i);
        if (w < 1) continue;
        const sum = new Vector3();
        for (let k = -w; k <= w; k++) sum.add(old[i + k]!);
        route[i]!.copy(sum.divideScalar(2 * w + 1));
      }
    }
  }

  /** Position on a runway: metres along it from its start, and to the right of its centre line. */
  static on(r: Runway, x: number, z: number): { along: number; offset: number } {
    const dx = x - r.x;
    const dz = z - r.z;
    return { along: dx * Math.sin(r.heading) + dz * Math.cos(r.heading) + r.length / 2, offset: -dx * Math.cos(r.heading) + dz * Math.sin(r.heading) };
  }
  stripAt(x: number, z: number): Runway | null {
    for (const r of this.strips) {
      const { along, offset } = Mission.on(r, x, z);
      if (along >= 0 && along <= r.length && Math.abs(offset) <= r.halfWidth) return r;
    }
    return null;
  }
  runway(x: number, z: number): boolean { return this.stripAt(x, z) !== null; }

  height(x: number, z: number): number {
    const u = clamp((x + this.size / 2) / this.cell, 0, CELLS - 1e-6);
    const v = clamp((z + this.size / 2) / this.cell, 0, CELLS - 1e-6);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const k = j * (CELLS + 1) + i;
    const m = this.map;
    return lerp(lerp(m[k]!, m[k + 1]!, u - i), lerp(m[k + CELLS + 1]!, m[k + CELLS + 2]!, u - i), v - j);
  }
  slope(x: number, z: number): number {
    return Math.hypot(this.height(x + 8, z) - this.height(x - 8, z), this.height(x, z + 8) - this.height(x, z - 8)) / 16;
  }

  private shape(): void {
    const { def, size: SIZE, cell: CELL } = this;
    // Jets are bigger and turn wider, so they get more room.
    const [clear, wide] = def.jets ? [120, 260] : [55, 90];
    // Distance to the route and the route's height, on a coarse grid that is blended afterwards.
    const near = new Float32Array((COARSE + 1) ** 2);
    const alt = new Float32Array((COARSE + 1) ** 2);
    const part = new Float32Array((COARSE + 1) ** 2);
    for (let j = 0; j <= COARSE; j++) for (let i = 0; i <= COARSE; i++) {
      const x = (i / COARSE - 0.5) * SIZE;
      const z = (j / COARSE - 0.5) * SIZE;
      let best = Infinity;
      let sum = 0;
      let high = 0;
      let at = 0;
      for (let r = 0; r < this.route.length; r += 3) {
        const p = this.route[r]!;
        const d = Math.hypot(p.x - x, p.z - z);
        best = Math.min(best, d);
        // Weighted towards the closest stretch, so there is no seam where two are equally near.
        const w = 1 / (d + 60) ** 5;
        sum += w; high += w * p.y; at += w * r;
      }
      const k = j * (COARSE + 1) + i;
      near[k] = best; alt[k] = high / sum; part[k] = at / sum / this.route.length;
    }
    const n1 = createNoise2(def.seed);
    const n2 = createNoise2(def.seed + 7);
    const coarse = (m: Float32Array, u: number, v: number) => {
      const i = Math.min(COARSE - 1, Math.floor(u));
      const j = Math.min(COARSE - 1, Math.floor(v));
      const k = j * (COARSE + 1) + i;
      return lerp(lerp(m[k]!, m[k + 1]!, u - i), lerp(m[k + COARSE + 1]!, m[k + COARSE + 2]!, u - i), v - j);
    };
    for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
      const x = i * CELL - SIZE / 2;
      const z = j * CELL - SIZE / 2;
      const u = (i / CELLS) * COARSE;
      const v = (j / CELLS) * COARSE;
      const d = coarse(near, u, v);
      const a = coarse(alt, u, v);
      const t = coarse(part, u, v);
      let h: number;
      switch (def.land) {
        case 'islands': h = islands(x, z, n1, n2); break;
        case 'alps': h = alps(x, z, d, t, n1, n2); break;
        case 'coast': h = coast(x, z, n1, n2); break;
        case 'harbour': h = harbour(x, z, n1, n2); break;
        case 'gulf': h = gulf(x, z, n1, n2); break;
        case 'fjord': h = fjord(x, z, d, n1, n2);
      }
      // Keep a clear corridor under the route.
      // Close to a runway the route is low, so the ground may come up to runway level.
      const field = t > 0.85 ? this.to : t < 0.12 ? this.from : null;
      const room = field ? clamp((a - field.y) * 0.75, 3, clear) : clear;
      const cap = a - room + Math.max(0, d - wide) * 0.75;
      if (h > cap - 30) h = lerp(h, Math.min(h, cap), smoothstep(cap - 30, cap + 30, h));
      // The world ends in open water on every side.
      const edge = Math.max(Math.abs(x), Math.abs(z));
      h = lerp(h, -30, smoothstep(SIZE / 2 - 900, SIZE / 2 - 60, edge));
      for (const r of this.strips) {
        const { along, offset } = Mission.on(r, x, z);
        const out = Math.hypot(Math.max(0, Math.abs(offset) - r.flat), Math.max(0, Math.abs(along - r.length / 2) - r.length / 2 - 90));
        const soft = def.jets ? 900 : 320;
        if (out < soft) h = lerp(r.y, h, smoothstep(15, soft, out));
      }
      this.map[j * (CELLS + 1) + i] = h;
    }
  }
}
type N = (x: number, y: number) => number;
/** Sharp mountain crests: noise folded at zero, squared, and weighted by the layer below. */
function ridges(n: N, x: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.55;
  let keep = 1;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    const r = (1 - Math.min(1, Math.abs(n(x * f, z * f)) * 1.25)) ** 2 * keep;
    sum += r * amp;
    keep = clamp(r * 1.6, 0, 1);
    amp *= 0.5;
    f *= 2.07;
  }
  return sum;
}
const ISLES = [
  [-3700, 2650, 1500, 60], [3750, -1500, 1500, 90], [-1050, 260, 1050, 390], [500, 520, 820, 300], [-900, -1500, 900, 210], [1500, -3700, 1250, 460],
  [-3500, -1300, 1300, 420], [1900, 2500, 1500, 520], [4700, 1300, 900, 240], [-1300, 4300, 1200, 330], [-4900, -4300, 1100, 280], [4700, -4700, 1000, 300],
] as const;
function islands(x: number, z: number, n1: N, n2: N): number {
  const wx = x + fbm(n2, x * 0.0011, z * 0.0011, 3) * 420;
  const wz = z + fbm(n2, x * 0.0011 + 40, z * 0.0011, 3) * 420;
  let h = -45;
  for (const [ix, iz, r, top] of ISLES) {
    const k = 1 - Math.hypot(wx - ix, wz - iz) / r;
    if (k > -0.6) h = Math.max(h, -45 + smoothstep(-0.6, 0.3, k) * 58 + smoothstep(0.12, 1, k) * top * (0.35 + 1.25 * ridges(n1, x * 0.0016, z * 0.0016, 5)));
  }
  return h + fbm(n1, x * 0.008, z * 0.008, 4) * 7;
}
function alps(x: number, z: number, d: number, t: number, n1: N, n2: N): number {
  const floor = t < 0.42 ? lerp(56, -16, smoothstep(0.17, 0.36, t)) : lerp(-16, 322, smoothstep(0.47, 0.82, t));
  const wide = 260 + 130 * fbm(n2, x * 0.0009, z * 0.0009, 2);
  const rise = smoothstep(wide, wide + 1500, d);
  const wall = ridges(n1, x * 0.00062, z * 0.00062, 7) * 1500 + 160;
  return floor + fbm(n1, x * 0.006, z * 0.006, 4) * (5 + 26 * smoothstep(wide * 0.5, wide * 1.6, d)) + rise * wall + smoothstep(wide * 0.8, wide * 2.2, d) * 90;
}
function coast(x: number, z: number, n1: N, n2: N): number {
  const shore = x - 1350 - fbm(n2, z * 0.0011, 3, 4) * 760 + Math.sin(z * 0.0009) * 260;
  const land = smoothstep(-160, 170, shore);
  let h = -42 + land * 50 + smoothstep(1500, 4300, shore) * 430 * (0.3 + ridges(n1, x * 0.001, z * 0.001, 5)) + land * fbm(n1, x * 0.003, z * 0.003, 3) * 5;
  for (const [ix, iz, r, top] of [[-3200, -1500, 900, 170], [-1300, 1500, 700, 120], [-4300, 4100, 1100, 210], [-600, -3600, 1000, 200]] as const) {
    const k = 1 - Math.hypot(x - ix + fbm(n2, x * 0.002, z * 0.002, 3) * 260, z - iz) / r;
    if (k > -0.4) h = Math.max(h, -42 + smoothstep(-0.4, 0.3, k) * 52 + smoothstep(0.1, 1, k) * top * (0.4 + ridges(n1, x * 0.002, z * 0.002, 5)));
  }
  return h;
}

const BAY = [
  // The city, the hills behind it, both airports, then the islands of the bay.
  [300, -300, 4300, 9], [-1200, -6800, 4700, 620], [3900, -9300, 4200, 480], [-8300, 4300, 4600, 14], [7700, -5300, 4700, 16], [6600, 4300, 3300, 420],
  [-3900, 8600, 3000, 520], [1700, 7600, 1900, 260], [-7400, -3300, 2300, 330], [9800, 9300, 2600, 380], [-10200, -9800, 2300, 300], [-3300, 1300, 700, 60],
] as const;
function harbour(x: number, z: number, n1: N, n2: N): number {
  const wx = x + fbm(n2, x * 0.0005, z * 0.0005, 4) * 1100;
  const wz = z + fbm(n2, x * 0.0005 + 40, z * 0.0005, 4) * 1100;
  let h = -50;
  for (const [ix, iz, r, top] of BAY) {
    const k = 1 - Math.hypot(wx - ix, wz - iz) / r;
    if (k > -0.4) h = Math.max(h, -50 + smoothstep(-0.4, 0.22, k) * 58 + smoothstep(0.1, 0.9, k) * top * (0.3 + 1.2 * ridges(n1, x * 0.0006, z * 0.0006, 5)));
  }
  return h + fbm(n1, x * 0.004, z * 0.004, 4) * smoothstep(4, 60, h) * 26;
}
/** Desert meeting the sea: flat coast, long dunes, then flat-topped hills cut by dry valleys. */
function gulf(x: number, z: number, n1: N, n2: N): number {
  const shore = 3000 + fbm(n2, x * 0.0003, 5, 4) * 1700 - z;
  const land = smoothstep(-500, 260, shore);
  const inland = smoothstep(1800, 5200, shore);
  const bend = fbm(n2, x * 0.0004, z * 0.0004, 3) * 900;
  // Dunes lean: a long windward slope, then a short steep one.
  const wave = (((x * 0.86 + z * 0.5 + bend) / 620) % 1 + 1) % 1;
  const dune = (wave < 0.72 ? smoothstep(0, 0.72, wave) : smoothstep(1, 0.72, wave)) * (22 + 44 * clamp(n2(x * 0.0006, z * 0.0006) + 0.5, 0, 1));
  const rock = fbm(n1, x * 0.00042, z * 0.00042, 5);
  const step = (v: number) => smoothstep(0.02, 0.07, v) * 190 + smoothstep(0.14, 0.18, v) * 150 + smoothstep(0.27, 0.31, v) * 130;
  const mesa = step(rock + 0.04 * n1(x * 0.0022, z * 0.0022)) * smoothstep(4200, 7600, shore);
  return -48 + land * 56 + inland * (18 + dune * (1 - smoothstep(20, 160, mesa))) + mesa + land * fbm(n1, x * 0.003, z * 0.003, 4) * (3 + mesa * 0.12);
}
/** Deep water between steep snowy walls. The route follows the water. */
function fjord(x: number, z: number, d: number, n1: N, n2: N): number {
  const wide = 700 + 520 * fbm(n2, x * 0.0004, z * 0.0004, 3);
  const rise = smoothstep(wide, wide + 2100, d);
  // Side arms run off into the mountains.
  const arm = smoothstep(0.24, 0.03, Math.abs(n2(x * 0.00021 + 9, z * 0.00021)));
  const wall = ridges(n1, x * 0.00034, z * 0.00034, 6) * 2100 + 260;
  return -38 + smoothstep(wide * 0.75, wide * 1.35, d) * 62 * (1 - arm) + rise * wall * (1 - 0.94 * arm) + fbm(n1, x * 0.003, z * 0.003, 4) * (6 + 60 * rise);
}

const cache = new Map<string, Mission>();
export function getMission(id: string): Mission {
  const def = MISSIONS[id] ?? MISSIONS.islands!;
  let m = cache.get(def.id);
  // One height map is four megabytes, so only the latest is kept.
  if (!m) { cache.clear(); cache.set(def.id, (m = new Mission(def))); }
  return m;
}
