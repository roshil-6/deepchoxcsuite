import { lerp } from '@/sdk/math';
import { createRng } from '@/sdk/rng';
import type { Look, Part, TrackDef } from './track';

export const STAGES = 15;
/** Five stages of each kind of country on the way up. */
const LOOKS: Look[] = ['foothills', 'canyon', 'snow'];
export const lookOf = (stage: number): Look => LOOKS[Math.min(LOOKS.length - 1, Math.floor((stage - 1) / 5))]!;

/** Builds a stage of Summit Trail. Every stage is always the same, and each one is longer, steeper and rougher than the last. */
export function stageDef(stage: number): TrackDef {
  const n = Math.max(1, Math.min(STAGES, Math.round(stage)));
  const hard = (n - 1) / (STAGES - 1);
  const rng = createRng(500 + n * 17);
  const flat = (length: number): Part => ({ kind: 'flat', length });
  const vary = (easy: number, tough: number, spread = 0.08) => lerp(easy, tough, hard) * rng.range(1 - spread, 1 + spread);

  const up = (): Part => { const length = vary(24, 40); return { kind: 'climb', length, rise: length * vary(0.26, 0.68) }; };
  const down = (): Part => { const length = vary(24, 34); return { kind: 'climb', length, rise: -length * vary(0.18, 0.45) }; };
  const ramps: (() => Part)[] = [
    () => ({ kind: 'table', lip: vary(0.34, 0.54), run: vary(9, 11), top: vary(13, 24) }),
    () => ({ kind: 'gap', lip: vary(0.38, 0.47), run: 11, gap: vary(14, 25) }),
    () => ({ kind: 'step', lip: vary(0.41, 0.46), run: 11, gap: 11, plateau: 18 }),
  ];
  const rough: (() => Part)[] = [
    () => ({ kind: 'logs', count: Math.round(vary(2, 5)), size: vary(0.2, 0.52), every: vary(6.5, 4.6) }),
    () => ({ kind: 'rocks', count: Math.round(vary(3, 7)), size: vary(0.2, 0.62), every: vary(4.2, 3.4) }),
    () => ({ kind: 'steps', count: Math.round(vary(3, 7)), size: vary(0.2, 0.5), every: vary(3.4, 2.2) }),
    () => ({ kind: 'whoops', count: Math.round(vary(4, 7)), size: vary(0.3, 0.6), every: 6 }),
  ];
  const parts: Part[] = [flat(28)];
  const rest = () => flat(rng.range(15, 18));
  const turns = 3 + Math.round(hard * 4);
  const [r, o] = [rng.shuffle([...ramps]), rng.shuffle([...rough])];
  for (let i = 0; i < turns; i++) {
    parts.push(up(), rest(), o[i % o.length]!(), rest(), r[i % r.length]!(), rest());
    if (i % 2) parts.push(down(), rest());
    if (hard > 0.3 && i % 2 === 0) parts.push(r[(i + 1) % r.length]!(), rest());
  }
  parts.push(up(), flat(62));
  return { id: 'trail', look: lookOf(n), stage: n, seed: 300 + n * 7, parts };
}
