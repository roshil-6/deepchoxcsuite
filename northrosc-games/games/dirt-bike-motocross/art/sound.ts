import { notes, type Cue, type SoundStyle } from '@/sdk/audio';
import type { EngineSound } from '@/sdk/engines';

/** A big single: one bang a cycle, far enough apart to hear each one. */
export const ENGINE: EngineSound = {
  fires: [[0, 1], [0.52, 0.12]],
  cycle: [15, 88], ring: [0.2, 1.5], hiss: 0.3, uneven: 0.35,
  body: [{ hz: 170, db: 8, q: 1.1 }, { hz: 980, db: 10, q: 2.2 }], open: [700, 1500, 2300], drive: 3, coast: 0.36,
};
const guitar = { type: 'sawtooth', cutoff: 1500 } as const;
const chord = (root: number, delay: number, duration: number): Cue => [1, 1.5, 2].map((k) => ({ ...guitar, from: root * k, delay, duration, gain: 0.1 }));
/** Wood, steel and a garage guitar. */
export const STYLE: SoundStyle = {
  light: [{ from: 230, to: 120, duration: 0.07, type: 'square', gain: 0.2, cutoff: 900 }],
  // The start gate drops: steel over a thud.
  go: [{ from: 95, to: 40, duration: 0.3, type: 'sine', gain: 0.4 }, ...[1130, 1720, 2610].map((from, i) => ({ from, duration: 0.45 - i * 0.1, type: 'sine' as const, gain: 0.07 }))],
  win: [...chord(110, 0, 0.16), ...chord(110, 0.2, 0.1), ...chord(131, 0.34, 0.16), ...chord(147, 0.54, 0.9)],
  lose: [...chord(110, 0, 0.3), ...chord(82, 0.34, 0.8)],
  ui: [{ from: 190, to: 110, duration: 0.09, type: 'triangle', gain: 0.25 }],
  hit: { crunch: 420, thud: 85 },
};
export const CLEAN: Cue = [{ ...guitar, from: 220, to: 330, duration: 0.16, gain: 0.12 }];
export const FLIP: Cue = [...chord(147, 0, 0.12), ...chord(196, 0.13, 0.3)];
export const FUEL: Cue = notes([150, 200, 270], 0.09, { type: 'sine', duration: 0.12, gain: 0.3 });
export const COIN: Cue = notes([1660, 2217], 0.05, { type: 'sine', duration: 0.12, gain: 0.07 });
export const FINISH: Cue = chord(196, 0, 0.5);
export const EMPTY: Cue = notes([120, 95, 70, 50], 0.17, { ...guitar, duration: 0.09, gain: 0.16 });
