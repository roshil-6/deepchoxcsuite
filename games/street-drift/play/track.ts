import { FRAMES, Loop, loopDelta, wrapFrame as wrap, type LoopDef } from '@/sdk/circuit';
import { smoothstep } from '@/sdk/math';
import { createNoise2, fbm, type Noise2 } from '@/sdk/noise';
import { CAR, G } from '../logic';

export { FRAMES };
export interface CourseDef extends LoopDef {
  /** Water over the whole road, 0..1, and the share of it with standing water. */
  damp: number;
  puddles: number;
}
export const COURSES: Record<string, CourseDef> = {
  neon: { id: 'neon', seed: 74, smooth: 420, radius: 112, wobble: 58, stretch: 1.35, points: 13, rise: 0, halfWidth: 7, damp: 0.22, puddles: 0.4 },
  maple: { id: 'maple', seed: 18, smooth: 420, radius: 128, wobble: 78, stretch: 1.2, points: 14, rise: 12, halfWidth: 6.8, damp: 0, puddles: 0.06 },
  lagoon: { id: 'lagoon', seed: 26, smooth: 420, radius: 118, wobble: 56, stretch: 1.4, points: 13, rise: 0, halfWidth: 7.2, damp: 0, puddles: 0.12 },
};
/** Pavement between the road and the wall. */
export const PAVE = 2.7;
/** Half the length of a clip zone along the road, and its width out from the edge, in metres. */
export const ZONE = { half: 6, wide: 3 } as const;

export interface Zone { s: number; /** -1 left edge, 1 right edge. */ side: number }

/** A closed street with everything the rules, bots and renderer need to know about it. */
export class Course extends Loop {
  readonly zones: Zone[] = [];
  private readonly puddle: Noise2;

  constructor(override readonly def: CourseDef) {
    super(def, def.halfWidth + PAVE);
    this.puddle = createNoise2(def.seed + 9);
    const grip = CAR.grip * (1 - 0.18 * def.damp);
    // A sliding car carries a little less speed than its tyres could at best.
    this.findLine(def.halfWidth - 2.3, (k) => Math.min(44, Math.sqrt((grip * 0.74 * G) / Math.max(k, 1e-4))), grip * G * 0.55);
    // One zone on the inside of every real corner.
    let from = -1;
    for (let i = 0; i <= FRAMES; i++) {
      const tight = i < FRAMES && Math.abs(this.bend[i]!) > 0.017;
      if (tight && from < 0) from = i;
      if (tight || from < 0) continue;
      let peak = from;
      for (let k = from; k < i; k++) if (Math.abs(this.bend[k]!) > Math.abs(this.bend[peak]!)) peak = k;
      if ((i - from) * this.step > 9 && peak * this.step > 40) this.zones.push({ s: peak, side: Math.sign(this.bend[peak]!) });
      from = -1;
    }
  }

  /** The clip zone at a place on the road, or -1. */
  zoneAt(s: number, offset: number): number {
    return this.zones.findIndex((z) => {
      const in01 = z.side * offset;
      return Math.abs(loopDelta(z.s, s, FRAMES)) * this.step < ZONE.half && in01 > this.def.halfWidth - ZONE.wide && in01 < this.def.halfWidth + 0.6;
    });
  }
  /** Standing water, 0..1. The road shader draws exactly this function. */
  wet(s: number, offset: number): number {
    const p = this.at(s, offset);
    const level = this.y[Math.floor(wrap(s))]! < 0.05 ? 1 : 0;
    const n = fbm(this.puddle, p.x * 0.06, p.z * 0.06, 2) * 0.5 + 0.5;
    const edge = 1 - this.def.puddles;
    return Math.max(this.def.damp, level * smoothstep(edge - 0.14, edge + 0.06, n));
  }
  grip(s: number, offset: number): number {
    return (Math.abs(offset) > this.def.halfWidth ? 0.94 : 1) * (1 - 0.18 * this.wet(s, offset));
  }
}

const cache = new Map<string, Course>();
export function getCourse(id: string): Course {
  const def = COURSES[id] ?? COURSES.neon!;
  let c = cache.get(def.id);
  if (!c) cache.set(def.id, (c = new Course(def)));
  return c;
}
