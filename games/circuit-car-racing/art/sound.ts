import { notes, type Cue, type SoundStyle } from '@/sdk/audio';
import type { EngineSound } from '@/sdk/engines';

/** A racing V8: eight even bangs, so it sings, and it revs far higher than anything else here. */
export const ENGINE: EngineSound = {
  fires: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i / 8, i % 4 === 0 ? 1 : 0.9] as const),
  cycle: [17, 74], ring: [0.05, 0.8], hiss: 0.1, uneven: 0.12,
  body: [{ hz: 620, db: 7, q: 1.2 }, { hz: 1900, db: 8, q: 1.4 }], open: [900, 4200, 3200], drive: 1.6, coast: 0.42,
};
const horn = { type: 'sawtooth', cutoff: 1900 } as const;
/** Race control beeps and a trackside brass band. */
export const STYLE: SoundStyle = {
  light: [{ from: 494, duration: 0.2, type: 'square', gain: 0.16, cutoff: 2400 }],
  go: [{ from: 988, duration: 0.6, type: 'square', gain: 0.2, cutoff: 3600 }],
  win: [...notes([392, 392, 392], 0.13, { ...horn, duration: 0.11, gain: 0.14 }), ...[523, 659, 784].map((from) => ({ ...horn, from, delay: 0.42, duration: 0.8, gain: 0.1 }))],
  lose: notes([349, 311, 262], 0.22, { ...horn, duration: 0.26, gain: 0.12 }),
  ui: [{ from: 1480, duration: 0.05, type: 'square', gain: 0.1, cutoff: 3000 }],
  hit: { crunch: 1500, thud: 120 },
};
export const LAP: Cue = notes([988, 1319], 0.09, { type: 'square', cutoff: 2800, duration: 0.12, gain: 0.08 });
