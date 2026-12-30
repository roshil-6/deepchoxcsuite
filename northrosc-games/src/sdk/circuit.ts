import * as THREE from 'three';
import { clamp, lerp } from './math';
import { createRng } from './rng';

export interface LoopDef {
  id: string;
  seed: number;
  radius: number;
  wobble: number;
  stretch: number;
  points: number;
  /** Hill height. Part of every loop stays level for the grid and reflections. */
  rise: number;
  /** Rounds of smoothing. More gives wider corners. */
  smooth?: number;
  halfWidth: number;
}
export const FRAMES = 960;

export interface Spot {
  /** Position round the lap in frames, and metres right of the centre line. */
  s: number;
  offset: number;
}
type Flat = { x: number; z: number };

export const wrapFrame = (i: number) => ((i % FRAMES) + FRAMES) % FRAMES;
const wrap = wrapFrame;

/** Signed shortest way round a loop of length `n`. */
export function loopDelta(from: number, to: number, n: number): number {
  const d = (((to - from) % n) + n) % n;
  return d > n / 2 ? d - n : d;
}

/** A seeded closed road: where it goes, how it bends and the best way round it. `wall` is half the distance from wall to wall. */
export class Loop {
  readonly x = new Float64Array(FRAMES);
  readonly y = new Float64Array(FRAMES);
  readonly z = new Float64Array(FRAMES);
  readonly heading = new Float64Array(FRAMES);
  /** Signed curvature in 1/m, positive to the right. */
  readonly bend = new Float64Array(FRAMES);
  readonly length: number;
  /** Metres between frames. */
  readonly step: number;
  /** Best line as an offset from the centre, and the fastest speed it allows. */
  readonly line = new Float64Array(FRAMES);
  readonly limit = new Float64Array(FRAMES);

  constructor(readonly def: LoopDef, readonly wall: number) {
    const rng = createRng(def.seed);
    const ctrl = Array.from({ length: def.points }, (_, i) => {
      const a = (i / def.points) * Math.PI * 2;
      const r = def.radius + rng.range(-def.wobble, def.wobble);
      // Hills sit on the far side only, so the grid and the water stay level.
      const hill = i >= 5 && i <= def.points - 5 ? rng.range(0.45, 1) * def.rise : 0;
      return new THREE.Vector3(Math.cos(a) * r * def.stretch, hill, Math.sin(a) * r);
    });
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
    curve.arcLengthDivisions = FRAMES * 3;
    const pts = Array.from({ length: FRAMES }, (_, i) => curve.getPointAt(i / FRAMES));
    // Rounds off the tightest kinks that a random layout can produce.
    for (let pass = 0; pass < (def.smooth ?? 260); pass++) {
      const px = pts.map((p) => p.x);
      const pz = pts.map((p) => p.z);
      const py = pts.map((p) => p.y);
      pts.forEach((p, i) => {
        const a = wrap(i - 1);
        const b = wrap(i + 1);
        p.x = (px[a]! + px[i]! * 2 + px[b]!) / 4;
        p.z = (pz[a]! + pz[i]! * 2 + pz[b]!) / 4;
        p.y = (py[a]! + py[i]! * 2 + py[b]!) / 4;
      });
    }
    // The straightest stretch on the level side becomes the start line.
    const turn = (i: number) => {
      const a = pts[wrap(i - 4)]!;
      const b = pts[wrap(i)]!;
      const c = pts[wrap(i + 4)]!;
      const t = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
      return Math.atan2(Math.sin(t), Math.cos(t));
    };
    let start = 0;
    let best = Infinity;
    for (let i = 0; i < FRAMES; i += 4) {
      let cost = 0;
      for (let k = -52; k <= 28; k += 4) cost += Math.abs(turn(i + k)) + Math.abs(pts[wrap(i + k)]!.y) * 0.2;
      if (cost < best) { best = cost; start = i; }
    }
    let length = 0;
    for (let i = 0; i < FRAMES; i++) {
      const p = pts[wrap(i + start)]!;
      const q = pts[wrap(i + start + 1)]!;
      this.x[i] = p.x;
      this.y[i] = Math.abs(p.y) < 0.02 ? 0 : p.y;
      this.z[i] = p.z;
      this.heading[i] = Math.atan2(q.x - p.x, q.z - p.z);
      length += Math.hypot(q.x - p.x, q.z - p.z);
    }
    this.length = length;
    this.step = length / FRAMES;
    for (let i = 0; i < FRAMES; i++) {
      const d = this.heading[wrap(i + 3)]! - this.heading[wrap(i - 3)]!;
      this.bend[i] = -Math.atan2(Math.sin(d), Math.cos(d)) / (6 * this.step);
    }
  }

  /** World position at a lap position and sideways offset. */
  at(s: number, offset = 0): { x: number; y: number; z: number; heading: number } {
    const i = Math.floor(wrap(s));
    const j = wrap(i + 1);
    const k = wrap(s) - i;
    const d = this.heading[j]! - this.heading[i]!;
    const heading = this.heading[i]! + Math.atan2(Math.sin(d), Math.cos(d)) * k;
    return {
      x: lerp(this.x[i]!, this.x[j]!, k) - Math.cos(heading) * offset,
      y: lerp(this.y[i]!, this.y[j]!, k),
      z: lerp(this.z[i]!, this.z[j]!, k) + Math.sin(heading) * offset,
      heading,
    };
  }

  /** Nearest lap position. A hint keeps the search local, so nearby stretches are never confused. */
  locate(x: number, z: number, hint?: number): Spot {
    let best = Infinity;
    let at = 0;
    const from = hint === undefined ? 0 : Math.round(hint) - 14;
    const to = hint === undefined ? FRAMES : from + 29;
    for (let i = from; i < to; i++) {
      const k = wrap(i);
      const d = (this.x[k]! - x) ** 2 + (this.z[k]! - z) ** 2;
      if (d < best) { best = d; at = k; }
    }
    const h = this.heading[at]!;
    const dx = x - this.x[at]!;
    const dz = z - this.z[at]!;
    const along = dx * Math.sin(h) + dz * Math.cos(h);
    return { s: wrap(at + clamp(along / this.step, -0.999, 0.999)), offset: -dx * Math.cos(h) + dz * Math.sin(h) };
  }

  slope(s: number): number {
    const i = Math.floor(wrap(s));
    return (this.y[wrap(i + 2)]! - this.y[wrap(i - 2)]!) / (4 * this.step);
  }
  /** Right-hand curvature `ahead` metres down the road. */
  bendAt(s: number, ahead = 0): number {
    return this.bend[Math.floor(wrap(s + ahead / this.step))]!;
  }

  /**
   * Finds the widest line inside `room` metres either side of the centre, and the fastest speed along it.
   * `fastest` turns curvature into a cornering speed, `braking` is how hard the car can slow in m/s2.
   */
  protected findLine(room: number, fastest: (curve: number) => number, braking: number): void {
    const { line } = this;
    // Repeatedly straightening the path inside the road gives an out-in-out line.
    for (let pass = 0; pass < 160; pass++) {
      const gap = pass < 110 ? 12 : 5;
      for (let i = 0; i < FRAMES; i++) {
        const a = this.at(i - gap, line[wrap(i - gap)]!);
        const b = this.at(i + gap, line[wrap(i + gap)]!);
        const h = this.heading[i]!;
        const want = -((a.x + b.x) / 2 - this.x[i]!) * Math.cos(h) + ((a.z + b.z) / 2 - this.z[i]!) * Math.sin(h);
        line[i] = clamp(lerp(line[i]!, want, 0.5), -room, room);
      }
    }
    for (let i = 0; i < FRAMES; i++) {
      const on = (k: number): Flat => this.at(i + k, line[wrap(i + k)]!);
      const [a, b, c] = [on(-6), on(0), on(6)];
      const t = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
      const k = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) / Math.hypot(c.x - b.x, c.z - b.z);
      this.limit[i] = fastest(k);
    }
    // Work backwards twice round the lap so every braking zone is long enough.
    for (let i = FRAMES * 2; i > 0; i--) {
      const here = wrap(i - 1);
      const next = this.limit[wrap(i)]!;
      this.limit[here] = Math.min(this.limit[here]!, Math.sqrt(next * next + 2 * braking * this.step));
    }
  }
}

