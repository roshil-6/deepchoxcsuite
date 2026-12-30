import { describe, expect, it } from 'vitest';
import manifest from '../../games/flight-sim/manifest.json';
import { MISSIONS } from '../../games/flight-sim/play/missions';
import { PLANES } from '../../games/flight-sim/play/planes';
import type { GameManifest } from '@/sdk/types';
import { fillWords, levelsFor } from '@/sdk/store';

const m = manifest as unknown as GameManifest;
describe('choosing a vehicle', () => {
  it('lists every plane and every place that exists', () => {
    expect(m.vehicles!.list.map((v) => v.id).sort()).toEqual(Object.keys(PLANES).sort());
    expect(m.levels.map((l) => l.id).sort()).toEqual(Object.keys(MISSIONS).sort());
  });
  it('offers each plane at least three places, all with runways long enough for it', () => {
    for (const v of m.vehicles!.list) {
      const places = levelsFor(m, v.id);
      expect(places.length).toBeGreaterThanOrEqual(3);
      for (const l of places) expect(Boolean(MISSIONS[l.id]!.jets)).toBe(PLANES[v.id as keyof typeof PLANES].jet);
    }
  });
  it('fills the lift-off speed close to what the plane really needs', () => {
    for (const v of m.vehicles!.list) {
      const said = Number(fillWords(m, v.id, '{lift}'));
      expect(Math.abs(said - PLANES[v.id as keyof typeof PLANES].liftoff * 3.6)).toBeLessThan(6);
    }
    expect(fillWords(m, 'a380', 'At {lift} km/h, {other}')).toBe('At 280 km/h, {other}');
  });
  it('leaves games without vehicles alone', () => expect(levelsFor({ ...m, vehicles: undefined, levels: [{ id: 'x', name: 'X' }] }, '')).toHaveLength(1));
});
