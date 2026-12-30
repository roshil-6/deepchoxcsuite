import { createRng } from './rng';

/** What makes one engine sound unlike another: how it fires, what the exhaust rings at, and how open it is. */
export interface EngineSound {
  /** Bangs in one cycle: when (0..1) and how strong. Even bangs sing, uneven ones grumble, a lone one thumps. */
  fires: readonly (readonly [at: number, strength: number])[];
  /** Cycles a second at idle and flat out. */
  cycle: readonly [idle: number, flat: number];
  /** How long each bang rings, as a share of the cycle, and how many waves it holds. */
  ring: readonly [length: number, waves: number];
  /** Share of hiss in each bang, and how much one cycle differs from the next. */
  hiss: number;
  uneven: number;
  /** Fixed notes of the pipe or casing, which stay put while the revs climb. */
  body: readonly { hz: number; db: number; q: number }[];
  /** Brightness: closed throttle, added by revs, added by load. */
  open: readonly [shut: number, revs: number, load: number];
  drive: number;
  /** Loudness off the throttle, 0..1. */
  coast: number;
  /** A turbo that whistles as it builds and sighs when the throttle shuts. */
  turbo?: boolean;
  /** Several engines slightly out of step, as a share of pitch. */
  beat?: number;
}

const CYCLES = 16;
/** One seamless loop of sixteen cycles, at the middle of the engine's range. Loudness is evened out. */
export function engineLoop(e: EngineSound, sampleRate: number): { wave: Float32Array<ArrayBuffer>; hz: number } {
  const rng = createRng(77);
  const wanted = Math.sqrt(e.cycle[0] * e.cycle[1]);
  const size = Math.round((CYCLES * sampleRate) / wanted);
  const cycle = size / CYCLES;
  const wave = new Float32Array(size);
  const span = Math.max(8, Math.round(cycle * e.ring[0] * 4));
  for (let c = 0; c < CYCLES; c++) for (const [at, strength] of e.fires) {
    const start = Math.round((c + at + (rng.next() - 0.5) * e.uneven * 0.04) * cycle);
    const loud = strength * (1 + (rng.next() - 0.5) * e.uneven);
    for (let i = 0; i < span; i++) {
      const k = i / (span / 4);
      const bang = Math.exp(-k * 1.6) * (Math.sin(Math.PI * 2 * k * e.ring[1]) * (1 - e.hiss) + (rng.next() * 2 - 1) * e.hiss);
      const n = (((start + i) % size) + size) % size;
      wave[n] = wave[n]! + bang * loud;
    }
  }
  const mean = wave.reduce((a, b) => a + b, 0) / size;
  const power = Math.sqrt(wave.reduce((a, b) => a + (b - mean) ** 2, 0) / size) || 1;
  for (let i = 0; i < size; i++) wave[i] = ((wave[i]! - mean) / power) * 0.3;
  return { wave, hz: 1 / (cycle / sampleRate) };
}
