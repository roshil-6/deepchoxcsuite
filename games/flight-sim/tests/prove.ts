import { describe, expect, it } from 'vitest';
import type { Difficulty } from '@/sdk/types';
import { Pilot } from '../ai';
import type { Help } from '../play/assist';
import { Flight } from '../play/flight';
import { getMission } from '../play/missions';

const DT = 1 / 60;
const all: Help = { steady: true, landing: true };
/** Flies one route in one plane, in every weather, using only the stick and lever a player has. */
export function prove(id: string, plane: string): void {
  describe(`${id} in the ${plane}`, () => {
    it.each(['easy', 'medium', 'hard'] as Difficulty[])('can be flown from start to stop in %s weather', (difficulty) => {
      for (const seed of [1, 2, 3]) {
        const m = getMission(id);
        const f = new Flight(m, { difficulty, seed, plane });
        const pilot = new Pilot(m);
        while (!f.over && f.time < 500) f.step(DT, pilot.fly(f.plane, f.air.airspeed, f.grounded, f.touch !== null), all);
        if (process.env.SHOW) console.log(id, plane, difficulty, seed, f.over?.type, f.time.toFixed(0), f.results.join(), JSON.stringify(f.touch, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v)), f.over?.type === 'landed' ? f.over.landing.total : f.plane.pos.toArray().map(Math.round).join());
        expect(f.over?.type, `seed ${seed} at ${f.time.toFixed(0)} s, ${JSON.stringify(f.touch)}`).toBe('landed');
        expect(f.results.filter(Boolean).length, `rings, seed ${seed}: ${f.results.join()}`).toBeGreaterThanOrEqual(m.rings.length - 1);
        if (f.over?.type === 'landed') {
          expect(f.over.landing.total).toBeGreaterThan(230);
          expect(Math.abs(f.touch!.skew), `skew, seed ${seed}`).toBeLessThan(0.12);
          expect(f.over.total).toBe(f.over.rings + Math.round(f.over.landing.total / 2));
          expect(f.gear).toBe(1);
        }
      }
    }, 60_000);
  });
}
