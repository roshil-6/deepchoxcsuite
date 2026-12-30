import { describe, expect, it } from 'vitest';
import { getMission, MISSIONS } from '../play/missions';
import { prove } from './prove';

describe.each(Object.keys(MISSIONS))('mission %s', (id) => {
  it('has clear air around the whole route and flat runways', () => {
    const m = getMission(id);
    const left = (i: number) => (m.route.length - i) * m.spacing;
    const clear = m.route.map((p, i) => (i * m.spacing > (m.def.jets ? 5200 : 1500) && left(i) > 1700 * m.scale ? p.y - Math.max(0, m.height(p.x, p.z)) : Infinity));
    expect(Math.min(...clear)).toBeGreaterThan(m.def.jets ? 80 : 35);
    for (const r of m.strips) for (let a = 10; a < r.length; a += 50) for (const o of [1 - r.halfWidth, 0, r.halfWidth - 1]) {
      const d = a - r.length / 2;
      const x = r.x + Math.sin(r.heading) * d - Math.cos(r.heading) * o;
      const z = r.z + Math.cos(r.heading) * d + Math.sin(r.heading) * o;
      if (Math.abs(m.height(x, z) - r.y) > 5e-4 || m.stripAt(x, z) !== r) expect.fail(`runway is not flat at ${a}, ${o}`);
    }
  }, 30_000);
});
for (const m of Object.values(MISSIONS)) if (!m.jets) prove(m.id, 'light');
