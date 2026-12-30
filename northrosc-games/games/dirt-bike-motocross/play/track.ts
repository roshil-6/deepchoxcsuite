import { clamp, lerp, smoothstep } from '@/sdk/math';
import { stageDef } from './stages';

/** Metres between height samples along the course. */
export const STEP = 0.25;
/** Half the width of the ridden dirt. */
export const HALF = 4.4;
/** Height of every sheet of water. */
export const WATER = -0.14;
const LEAD = 60;

export type Part =
  | { kind: 'flat'; length: number }
  /** Ramp, flat top, ramp down. */
  | { kind: 'table'; lip: number; run: number; top: number; down?: number }
  /** Ramp, open gap, landing ramp. `wet` digs the gap below the water line. */
  | { kind: 'gap'; lip: number; run: number; gap: number; down?: number; wet?: boolean }
  | { kind: 'whoops'; count: number; size: number; every: number }
  /** A smooth hill with no lip. */
  | { kind: 'hill'; height: number; length: number }
  /** Jump up on to higher ground, then ride down off it. */
  | { kind: 'step'; lip: number; run: number; gap: number; plateau: number; down?: number }
  | { kind: 'puddle'; length: number }
  /** A steady slope to higher ground, or lower when `rise` is negative. */
  | { kind: 'climb'; rise: number; length: number }
  /** Things lying across the trail. */
  | { kind: 'logs' | 'rocks'; count: number; size: number; every: number }
  | { kind: 'steps'; count: number; size: number; every: number };

export type Look = 'mesa' | 'pinewater' | 'arena' | 'foothills' | 'canyon' | 'snow';
export interface TrackDef { id: string; look: Look; seed: number; parts: Part[]; /** Which stage of Summit Trail this is, from 1. */ stage?: number }
/** Something to draw on the ground at `x`. The ground itself already has its shape. */
export interface Thing { kind: 'log' | 'rock' | 'step'; x: number; size: number }
export interface Lip {
  x: number; y: number; slope: number;
  /** Speed that lands on the down slope, in metres per second. */
  best: number;
  /** Least speed that crosses, or 0 where rolling over is fine. */
  least: number;
}

const flat = (length: number): Part => ({ kind: 'flat', length });
export const TRACKS: TrackDef[] = [
  { id: 'mesa', look: 'mesa', seed: 41, parts: [
    flat(42), { kind: 'hill', height: 1.5, length: 26 }, flat(14), { kind: 'table', lip: 0.33, run: 11, top: 16 }, flat(24),
    { kind: 'whoops', count: 5, size: 0.42, every: 7 }, flat(20), { kind: 'gap', lip: 0.39, run: 11, gap: 21 }, flat(32),
    { kind: 'step', lip: 0.43, run: 12, gap: 12, plateau: 26 }, flat(28), { kind: 'hill', height: 3.2, length: 48 }, flat(10),
    { kind: 'table', lip: 0.43, run: 12, top: 24 }, flat(30), { kind: 'gap', lip: 0.39, run: 11, gap: 17, wet: true }, flat(26),
    { kind: 'whoops', count: 7, size: 0.36, every: 6 }, flat(26), { kind: 'table', lip: 0.48, run: 12, top: 28 }, flat(34),
    { kind: 'hill', height: 2.2, length: 34 }, flat(12), { kind: 'gap', lip: 0.45, run: 12, gap: 30 }, flat(46),
  ] },
  { id: 'pinewater', look: 'pinewater', seed: 57, parts: [
    flat(40), { kind: 'puddle', length: 9 }, flat(14), { kind: 'table', lip: 0.35, run: 10, top: 14 }, flat(18), { kind: 'hill', height: 2.6, length: 36 }, flat(16),
    { kind: 'gap', lip: 0.39, run: 11, gap: 15, wet: true }, flat(22), { kind: 'puddle', length: 12 }, flat(8), { kind: 'whoops', count: 6, size: 0.4, every: 6.5 }, flat(22),
    { kind: 'step', lip: 0.45, run: 12, gap: 13, plateau: 20 }, flat(26), { kind: 'gap', lip: 0.43, run: 12, gap: 21, wet: true }, flat(28),
    { kind: 'hill', height: 4, length: 58 }, flat(12), { kind: 'puddle', length: 10 }, flat(12), { kind: 'table', lip: 0.43, run: 11, top: 23 }, flat(24),
    { kind: 'hill', height: 1.4, length: 20 }, { kind: 'hill', height: 1.4, length: 20 }, flat(26), { kind: 'gap', lip: 0.47, run: 12, gap: 21, wet: true }, flat(48),
  ] },
  { id: 'arena', look: 'arena', seed: 73, parts: [
    flat(34), { kind: 'table', lip: 0.47, run: 9, top: 16 }, flat(16), { kind: 'whoops', count: 9, size: 0.42, every: 5.5 }, flat(18),
    { kind: 'gap', lip: 0.47, run: 10, gap: 18 }, flat(20), { kind: 'step', lip: 0.48, run: 10, gap: 11, plateau: 16 }, flat(18),
    { kind: 'puddle', length: 8 }, flat(18), { kind: 'gap', lip: 0.48, run: 11, gap: 24 }, flat(24), { kind: 'hill', height: 1.3, length: 14 }, { kind: 'hill', height: 1.3, length: 14 }, { kind: 'hill', height: 1.3, length: 14 }, flat(16),
    { kind: 'table', lip: 0.53, run: 10, top: 23 }, flat(22), { kind: 'whoops', count: 8, size: 0.46, every: 6 }, flat(18),
    { kind: 'gap', lip: 0.48, run: 11, gap: 18, wet: true }, flat(24), { kind: 'gap', lip: 0.53, run: 12, gap: 29 }, flat(44),
  ] },
];

/** The course seen from the side: ground height for every distance from the start line. */
export class Track {
  readonly length: number;
  readonly lips: Lip[] = [];
  /** Places to put a fallen rider back, each with room to build speed. */
  readonly safe: number[] = [0];
  readonly wet: { from: number; to: number }[] = [];
  readonly things: Thing[] = [];
  /** Take-off ramps, from the foot to the lip. */
  readonly ramps: { from: number; to: number }[] = [];
  readonly low: number;
  readonly high: number;
  private readonly y: Float32Array;
  /** The same ground without the logs and rocks lying on it. */
  private readonly bare: Float32Array;
  private readonly base: Float32Array;

  constructor(readonly def: TrackDef) {
    // Every part is a list of slopes. The ground is their sum, so it is always smooth except at a lip.
    const slopes: number[] = [];
    const lying = new Set<number>();
    let height = 0;
    const lay = (length: number, slope: (k: number) => number) => {
      const n = Math.max(1, Math.round(length / STEP));
      for (let i = 0; i < n; i++) { const s = slope((i + 0.5) / n); slopes.push(s); height += s * STEP; }
    };
    const here = () => slopes.length * STEP;
    const kick = (lip: number, run: number, gapEnd: number, level = false) => {
      const foot = here();
      lay(run, (k) => lip * smoothstep(0, 0.85, k));
      this.ramps.push({ from: foot, to: here() });
      this.lips.push({ x: here(), y: height, slope: lip, best: level ? -1 : 0, least: gapEnd });
    };
    /** Rolls over a crest, down a straight ramp, and out at `floor`. */
    const descend = (slope: number, floor: number) => {
      const crest = 2;
      const run = Math.max(2, (height - floor - (slope * crest) / 2 - slope * 4) / slope);
      lay(crest, (k) => -slope * k);
      lay(run, () => -slope);
      const left = height - floor;
      const n = Math.max(1, Math.round((left * 2) / slope / STEP));
      const sum = Array.from({ length: n }, (_, i) => 1 - (i + 0.5) / n).reduce((a, b) => a + b, 0) * STEP;
      lay(n * STEP, (k) => (-left / sum) * (1 - k));
    };
    for (const p of def.parts) {
      const from = here();
      const floor = height;
      switch (p.kind) {
        case 'flat': lay(p.length, () => 0); if (p.length >= 14) this.safe.push(from + 3); break;
        case 'hill': lay(p.length, (k) => ((p.height * Math.PI) / p.length) * Math.sin(k * Math.PI * 2)); break;
        case 'puddle': { const s = (0.42 * Math.PI) / p.length; lay(p.length, (k) => -s * Math.sin(k * Math.PI * 2)); this.wet.push({ from, to: from + p.length }); break; }
        case 'whoops': lay(p.count * p.every, (k) => ((p.size * Math.PI) / p.every) * Math.sin(k * p.count * Math.PI * 2)); break;
        case 'climb': {
          // The slope eases in and out over a few metres.
          const ease = Math.min(0.4, 5 / p.length);
          lay(p.length, (k) => (p.rise / (p.length * (1 - ease))) * Math.min(1, k / ease, (1 - k) / ease));
          break;
        }
        case 'logs':
        case 'rocks':
          for (let i = 0; i < p.count; i++) {
            const size = p.kind === 'logs' ? p.size : p.size * (0.7 + 0.3 * Math.abs(Math.sin(i * 2.4 + p.count)));
            const width = p.kind === 'logs' ? 1.5 : 2.25;
            this.things.push({ kind: p.kind === 'logs' ? 'log' : 'rock', x: here() + width / 2, size });
            const first = slopes.length;
            lay(width, (k) => ((size * Math.PI) / width) * Math.sin(k * Math.PI * 2));
            for (let q = first; q < slopes.length; q++) lying.add(q);
            lay(p.every - width, () => 0);
          }
          break;
        case 'steps':
          for (let i = 0; i < p.count; i++) {
            this.things.push({ kind: 'step', x: here() + 0.75, size: p.size });
            lay(0.75, (k) => (p.size / 0.75) * (Math.PI / 2) * Math.sin(k * Math.PI));
            lay(p.every - 0.75, () => 0);
          }
          break;
        case 'table': kick(p.lip, p.run, 0); lay(p.top, () => 0); descend(p.down ?? 0.42, floor); break;
        case 'gap': {
          kick(p.lip, p.run, p.wet ? 1 : 0);
          const top = height;
          const depth = p.wet ? floor - 1.3 : floor;
          const drop = (top - depth) / 1.1;
          lay(drop, () => -1.1);
          const middle = Math.max(1, p.gap - drop - (top - depth) * 1.6);
          lay(middle, () => 0);
          // The far face can be climbed, so falling short in a dry gap only costs time.
          const rise = top - 0.5 - height;
          lay(rise * 1.6, (k) => 0.625 * (k < 0.15 ? k / 0.15 : k > 0.85 ? (1 - k) / 0.15 : 1) * (1 / 0.85));
          if (p.wet) this.wet.push({ from: here() - rise * 1.6 - middle - drop, to: here() });
          descend(p.down ?? 0.42, floor);
          break;
        }
        case 'step': {
          kick(p.lip, p.run, 0, true);
          const top = height;
          lay(1.6, () => -0.7);
          lay(p.gap, () => 0);
          const rise = top + 0.2 - height;
          lay(rise * 2, () => 0.5);
          lay(p.plateau, () => 0);
          descend(p.down ?? 0.4, floor);
          break;
        }
      }
    }
    this.length = Math.floor(here() - 34);
    const pad = Math.round(LEAD / STEP);
    const n = slopes.length + pad * 2;
    this.y = new Float32Array(n + 1);
    this.bare = new Float32Array(n + 1);
    let h = 0;
    let b = 0;
    for (let i = 0; i <= n; i++) { this.y[i] = h; this.bare[i] = b; const s = (slopes[i - pad] ?? 0) * STEP; h += s; if (!lying.has(i - pad)) b += s; }
    this.low = Math.min(...this.y);
    this.high = Math.max(...this.y);
    // The land beside the track follows a smoothed copy of it.
    this.base = Float32Array.from(this.y);
    for (let pass = 0; pass < 3; pass++) {
      const from = Float32Array.from(this.base);
      const w = 28;
      let sum = from[0]! * (w * 2 + 1);
      for (let i = 0; i <= n; i++) {
        sum += Math.max(0, from[Math.min(n, i + w)]!) - Math.max(0, from[Math.max(0, i - w - 1)]!);
        this.base[i] = sum / (w * 2 + 1);
      }
    }
    for (const l of this.lips) {
      // Lips next to water must be crossed, and the least speed is measured, not guessed.
      const needs = l.least > 0;
      const level = l.best < 0; // lands on higher, flat ground
      l.least = 0;
      let kindest = Infinity;
      l.best = 14;
      for (let v = 6; v <= 23; v += 0.5) {
        const f = fly(this, l.x, l.y + 0.75, v * Math.cos(Math.atan(l.slope)), v * Math.sin(Math.atan(l.slope)));
        const short = f.y - 0.75 < l.y - 1 && f.slope > -0.1;
        if (needs && l.least === 0 && !short) l.least = v;
        if (short || (!level && f.slope > -0.2) || (level && f.x < l.x + 10)) continue;
        if (f.impact < kindest - 0.25) { kindest = f.impact; l.best = v; }
      }
    }
  }

  private sample(a: Float32Array, x: number): number {
    const q = clamp((x + LEAD) / STEP, 0, a.length - 1.001);
    const i = Math.floor(q);
    return lerp(a[i]!, a[i + 1]!, q - i);
  }
  height(x: number): number { return this.sample(this.y, x); }
  /** Height of the soil itself, for drawing. */
  soil(x: number): number { return this.sample(this.bare, x); }
  /** Height of the land around the track. */
  land(x: number): number { return this.sample(this.base, x); }
  slope(x: number, reach = 0.3): number { return (this.height(x + reach) - this.height(x - reach)) / (reach * 2); }
  isWater(x: number): boolean { return this.height(x) < WATER; }
  /** Last safe place before `x`. After falling at a jump, that is before its run-up. */
  restart(x: number): number {
    const lip = [...this.lips].reverse().find((l) => l.x - 14 < x && x < l.x + 60);
    const limit = lip && x < lip.x + 34 ? lip.x - 24 : x;
    return [...this.safe].reverse().find((s) => s <= limit) ?? 0;
  }
}

export interface Flight { x: number; y: number; time: number; slope: number; /** Speed into the ground, straight across the slope. */ impact: number }
export const GRAVITY = 9.81;
/** Where a rider in the air comes down, ignoring drag. */
export function fly(track: Track, x: number, y: number, vx: number, vy: number): Flight {
  const dt = 0.04;
  let t = 0;
  while (t < 5) {
    t += dt;
    x += vx * dt;
    vy -= GRAVITY * dt;
    y += vy * dt;
    if (y - 0.72 <= track.height(x)) break;
  }
  const slope = track.slope(x, 0.6);
  return { x, y, time: t, slope, impact: (vx * slope - vy) / Math.hypot(1, slope) };
}


const cache = new Map<string, Track>();
/** `stage` picks a stage of Summit Trail, and is ignored by the race courses. */
export function getTrack(id: string, stage = 1): Track {
  const def = id === 'trail' ? stageDef(stage) : TRACKS.find((t) => t.id === id) ?? TRACKS[0]!;
  const key = `${def.id}${def.stage ?? ''}`;
  let t = cache.get(key);
  if (!t) cache.set(key, (t = new Track(def)));
  return t;
}
