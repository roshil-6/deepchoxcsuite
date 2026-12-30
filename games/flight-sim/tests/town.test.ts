import { describe, expect, it } from 'vitest';
import { getMission, MISSIONS, Mission } from '../play/missions';
import { PLANES } from '../play/planes';
import { sightObstacles } from '../art/sights';
import { planTown } from '../art/town';

const span = Math.max(...Object.values(PLANES).map((p) => p.span));
describe.each(Object.values(MISSIONS).filter((m) => m.jets).map((m) => m.id))('%s', (id) => {
  const mission = getMission(id);
  const town = planTown(mission);
  const solid = [...town.map((t) => ({ x: t.x, z: t.z, y: t.y, r: Math.max(t.wide, t.deep) * 0.7, h: t.tall })), ...sightObstacles(mission)];

  it('has a clear route past every tower and landmark', () => {
    for (const p of mission.route) for (const o of solid) {
      const side = Math.hypot(p.x - o.x, p.z - o.z) - o.r;
      if (side < span + 90) expect(p.y - o.y - o.h, `(${Math.round(p.x)}, ${Math.round(p.y)}, ${Math.round(p.z)})`).toBeGreaterThan(60);
    }
  }, 30_000);
  it('keeps the runways and stands free, and builds the whole town on land', () => {
    if (mission.def.city) expect(town.length).toBeGreaterThan(mission.def.city.count * 0.7);
    for (const t of town) {
      expect(t.y).toBeGreaterThan(3);
      for (const r of mission.strips) {
        const { along, offset } = Mission.on(r, t.x, t.z);
        if (along > -300 && along < r.length + 300) expect(Math.abs(offset)).toBeGreaterThan(230);
      }
    }
  });
});
