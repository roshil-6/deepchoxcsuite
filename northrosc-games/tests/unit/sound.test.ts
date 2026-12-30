import { describe, expect, it } from 'vitest';
import { engineLoop, type EngineSound } from '@/sdk/engines';
import * as race from '../../games/circuit-car-racing/art/sound';
import * as bike from '../../games/dirt-bike-motocross/art/sound';
import * as flight from '../../games/flight-sim/art/sound';
import * as drift from '../../games/street-drift/art/sound';

const RATE = 16000;
const engines: Record<string, EngineSound> = {
  race: race.ENGINE, bike: bike.ENGINE, drift: drift.ENGINE,
  prop: flight.engineOf('light'), a380: flight.engineOf('a380'), b777: flight.engineOf('b777'), b747: flight.engineOf('b747'),
};
/** Share of the sound at each harmonic of the cycle. This is the engine's character, whatever its pitch. */
function character(e: EngineSound): number[] {
  const { wave } = engineLoop(e, RATE);
  const power = Array.from({ length: 48 }, (_, h) => {
    let [re, im] = [0, 0];
    const w = (Math.PI * 2 * (h + 1) * 16) / wave.length;
    wave.forEach((v, i) => { re += v * Math.cos(w * i); im += v * Math.sin(w * i); });
    return re * re + im * im;
  });
  const all = power.reduce((a, b) => a + b, 0);
  return power.map((p) => p / all);
}

describe('every game sounds like itself', () => {
  it('has engines that differ in character, not only in pitch', () => {
    const list = Object.entries(engines).map(([name, e]) => [name, character(e)] as const);
    list.forEach(([a, x], i) => list.slice(i + 1).forEach(([b, y]) => {
      const apart = x.reduce((s, v, k) => s + Math.abs(v - y[k]!), 0) / 2;
      expect(apart, `${a} and ${b}`).toBeGreaterThan(0.3);
    }));
  });
  it('loops cleanly at one loudness', () => {
    for (const [name, e] of Object.entries(engines)) {
      const { wave } = engineLoop(e, RATE);
      expect(wave.every(Number.isFinite), name).toBe(true);
      expect(Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length), name).toBeCloseTo(0.3, 2);
      // The join is no bigger a step than the wave makes anyway.
      const steps = wave.map((v, i) => Math.abs(v - wave[(i + 1) % wave.length]!));
      expect(steps[steps.length - 1]!, name).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)));
    }
  });
  it('shares no countdown, tune or menu sound between games', () => {
    const styles = [race.STYLE, bike.STYLE, flight.STYLE, drift.STYLE];
    for (const cue of ['light', 'go', 'win', 'lose', 'ui', 'hit'] as const)
      expect(new Set(styles.map((s) => JSON.stringify(s[cue]))).size, cue).toBe(styles.length);
  });
});
