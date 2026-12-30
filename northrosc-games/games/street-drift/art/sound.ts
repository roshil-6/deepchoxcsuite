import type { Cue, SoundStyle } from '@/sdk/audio';
import type { EngineSound } from '@/sdk/engines';

/** A tuned straight six: a deep growl through a big pipe, a turbo whistle, and a sigh when the throttle shuts. */
export const ENGINE: EngineSound = {
  fires: [[0, 1], [0.167, 0.62], [0.333, 0.88], [0.5, 0.7], [0.667, 0.95], [0.833, 0.55]],
  cycle: [8, 47], ring: [0.13, 0.8], hiss: 0.14, uneven: 0.2,
  body: [{ hz: 125, db: 3, q: 1 }, { hz: 420, db: 9, q: 1.2 }, { hz: 1050, db: 11, q: 1.3 }], open: [420, 1700, 1700], drive: 3.4, coast: 0.45, turbo: true,
};
/** Two saws a hair apart: the neon-lit synth. */
const synth = (from: number, delay = 0, duration = 0.2, gain = 0.07, cutoff = 2600): Cue =>
  [0.996, 1.006].map((k) => ({ from: from * k, delay, duration, gain, cutoff, type: 'sawtooth' as const }));
const run = (pitches: readonly number[], step: number, duration: number, gain?: number) => pitches.flatMap((f, i) => synth(f, i * step, duration, gain));
export const STYLE: SoundStyle = {
  light: synth(110, 0, 0.24, 0.13, 900),
  go: [110, 220, 262, 330, 392].flatMap((f) => synth(f, 0, 0.9, 0.05)),
  win: [...run([440, 523, 659, 784, 880, 1047, 1319], 0.075, 0.14), ...[220, 440, 523, 659].flatMap((f) => synth(f, 0.55, 1, 0.045))],
  lose: run([330, 262, 220, 165], 0.13, 0.26),
  ui: [{ from: 1760, to: 2349, duration: 0.05, type: 'square', gain: 0.08 }],
  hit: { crunch: 2100, thud: 150 },
};
export const CLIP: Cue = run([880, 1319], 0.06, 0.16);
export const BANKED: Cue = run([523, 659, 784, 1047], 0.055, 0.15);
export const LOST: Cue = [{ from: 330, to: 55, duration: 0.55, type: 'sawtooth', gain: 0.13, cutoff: 1200 }];
export const END: Cue = [220, 330, 494].flatMap((f) => synth(f, 0, 0.8, 0.06));
const SCALE = [262, 311, 349, 392, 466, 523, 622, 698, 784];
/** Climbs a minor scale with the combo. */
export const combo = (level: number): Cue => synth(SCALE[Math.min(SCALE.length - 1, Math.max(0, Math.round(level)))]!, 0, 0.16, 0.08, 3400);
