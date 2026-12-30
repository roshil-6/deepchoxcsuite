import type { Cue, SoundStyle } from '@/sdk/audio';
import type { EngineSound } from '@/sdk/engines';

/** The light plane's flat four: slow and lumpy, with the propeller beating the air. */
const PROPELLER: EngineSound = {
  fires: [[0, 1], [0.21, 0.72], [0.5, 0.95], [0.77, 0.66]],
  cycle: [7, 24], ring: [0.16, 0.7], hiss: 0.38, uneven: 0.22,
  body: [{ hz: 95, db: 8, q: 0.9 }, { hz: 260, db: 6, q: 1.4 }], open: [420, 500, 700], drive: 1.8, coast: 0.5,
};
/** A turbofan has no bangs. Its fan blades pass one by one, each a little different, which is the buzz of a jet at full power. */
function fan(blades: number, cycle: EngineSound['cycle'], buzz: number, hz: number, beat: number, bright = 1): EngineSound {
  return {
    fires: Array.from({ length: blades }, (_, i) => [i / blades, 1 - buzz * (0.5 + 0.5 * Math.sin(i * 2.4))] as const),
    cycle, ring: [0.6 / blades, 0.35 + 0.55 * bright], hiss: 0.12, uneven: 0.06,
    body: [{ hz, db: 8, q: 1.6 }], open: [900 * bright, 1800 * bright, 1500 * bright], drive: 1.2, coast: 0.55, beat,
  };
}
/** The A380 is the smooth, deep one, the 777 has two huge buzzing fans, and the 747 is older and higher with four out of step. */
const ENGINES: Record<string, EngineSound> = {
  light: PROPELLER,
  a380: fan(18, [9, 25], 0.12, 260, 0.004, 0.2),
  b777: fan(22, [13, 38], 0.75, 560, 0.009),
  b747: fan(38, [14, 40], 0.3, 950, 0.021),
};
export const engineOf = (plane: string): EngineSound => ENGINES[plane] ?? PROPELLER;
/** Roar pitch and whine pitch of each jet, against the 777. */
export const JET: Record<string, { roar: number; whine: number }> = { a380: { roar: 0.72, whine: 0.7 }, b777: { roar: 1, whine: 1 }, b747: { roar: 1.35, whine: 1.45 } };

/** Cabin chimes: soft bells with a long tail. */
const bell = (from: number, delay = 0, gain = 0.13, duration = 0.9): Cue => [
  { from, delay, duration, gain, type: 'sine' }, { from: from * 2.76, delay, duration: duration * 0.35, gain: gain * 0.22, type: 'sine' },
];
export const STYLE: SoundStyle = {
  light: bell(587), go: bell(880),
  win: [...bell(440, 0, 0.12, 1.4), ...bell(554, 0.22, 0.12, 1.3), ...bell(659, 0.44, 0.12, 1.2), ...bell(880, 0.66, 0.14, 1.8)],
  lose: [...bell(440, 0, 0.13, 1), ...bell(330, 0.35, 0.13, 1.5)],
  ui: bell(740, 0, 0.08, 0.35),
  hit: { crunch: 600, thud: 70 },
};
export const RING: Cue = [...bell(784), ...bell(1175, 0.09)];
export const CENTRE: Cue = [...RING, ...bell(1568, 0.18, 0.12, 1.3)];
export const MISS: Cue = bell(277, 0, 0.16, 0.7);
export const AIRBORNE: Cue = [...bell(659, 0, 0.1), ...bell(523, 0.28, 0.1, 1.2)];
export const STOPPED: Cue = bell(523, 0, 0.13, 1.4);
