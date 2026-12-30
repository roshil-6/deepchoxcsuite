import { FRAMES, Loop, wrapFrame as wrap, type LoopDef } from '@/sdk/circuit';
import { smoothstep } from '@/sdk/math';
import { createNoise2, fbm, type Noise2 } from '@/sdk/noise';
import { CAR, G, surfaceGrip, type Surface } from '../logic';

export { FRAMES };
export interface CircuitDef extends LoopDef {
  /** Depth of water over the whole circuit, 0..1. */
  rain: number;
  /** Share of the road with standing water. */
  puddles: number;
}

export const CIRCUITS: Record<string, CircuitDef> = {
  lakeside: { id: 'lakeside', seed: 41, radius: 172, wobble: 62, stretch: 1.25, points: 13, rise: 5, halfWidth: 6.5, rain: 0, puddles: 0.1 },
  harbour: { id: 'harbour', seed: 12, radius: 160, wobble: 66, stretch: 1.4, points: 14, rise: 0, halfWidth: 6.5, rain: 0, puddles: 0.24 },
  ridge: { id: 'ridge', seed: 77, radius: 185, wobble: 70, stretch: 1.15, points: 14, rise: 11, halfWidth: 6.8, rain: 0.55, puddles: 0.34 },
};

export const KERB = 1.1;
export const RUNOFF = 5.5;

/** A seeded circuit with everything the rules, bots and renderer need to know about it. */
export class Circuit extends Loop {
  private readonly puddle: Noise2;

  constructor(override readonly def: CircuitDef) {
    super(def, def.halfWidth + KERB + RUNOFF);
    this.puddle = createNoise2(def.seed + 9);
    const grip = CAR.grip * (1 - 0.3 * def.rain);
    this.findLine(def.halfWidth - CAR.halfWidth - 0.7, (k) => {
      // Downforce adds grip with speed: m v^2 k = grip (m g + d v^2).
      const free = k - (grip * CAR.downforce) / CAR.mass;
      return free <= 1e-4 ? 85 : Math.min(85, Math.sqrt((grip * G) / free));
    }, grip * G * 0.8);
  }

  surface(offset: number): Surface {
    const d = Math.abs(offset);
    return d <= this.def.halfWidth ? 'road' : d <= this.def.halfWidth + KERB ? 'kerb' : 'grass';
  }
  /** Standing water, 0..1. The road shader draws exactly this function. */
  wet(s: number, offset: number): number {
    const p = this.at(s, offset);
    const level = this.y[Math.floor(wrap(s))]! < 0.05 ? 1 : 0; // water collects on the level parts
    const n = fbm(this.puddle, p.x * 0.055, p.z * 0.055, 2) * 0.5 + 0.5;
    const edge = 1 - this.def.puddles;
    return Math.max(this.def.rain, level * smoothstep(edge - 0.12, edge + 0.06, n));
  }
  grip(s: number, offset: number): number {
    return surfaceGrip(this.surface(offset), this.wet(s, offset));
  }
}

const cache = new Map<string, Circuit>();
/** Building a circuit takes a moment, so each one is made once. */
export function getCircuit(id: string): Circuit {
  const def = CIRCUITS[id] ?? CIRCUITS.lakeside!;
  let c = cache.get(def.id);
  if (!c) cache.set(def.id, (c = new Circuit(def)));
  return c;
}
