import { describe, expect, it } from 'vitest';
import { Flight } from '../play/flight';
import { getMission } from '../play/missions';
import { PLANES } from '../play/planes';

/** A person who never touches the flaps: full power, then pull at the speed the tutorial names. */
describe.each(['a380', 'b777', 'b747'] as const)('%s by hand', (plane) => {
  it('leaves the runway soon after its lift-off speed and folds its wheels', () => {
    const m = getMission('harbour');
    const f = new Flight(m, { difficulty: 'easy', seed: 1, plane });
    const up = PLANES[plane].liftoff;
    let pulled = 0;
    let airborne = 0;
    while (!f.over && f.time < 60 && f.gear > 0) {
      const pull = f.air.airspeed > up;
      if (pull && !pulled) pulled = f.time;
      f.step(1 / 60, { x: 0, y: pull ? 0.8 : 0, yaw: 0, throttle: 1, brake: 0, flaps: 0 }, { steady: true, landing: true });
      if (!airborne && !f.grounded && f.plane.pos.y > m.from!.y + PLANES[plane].stance + 5) airborne = f.time;
    }
    const roll = Math.hypot(f.plane.pos.x - m.from!.x, f.plane.pos.z - m.from!.z);
    if (process.env.SHOW) console.log(plane, pulled.toFixed(1), airborne.toFixed(1), f.time.toFixed(1), roll.toFixed(0));
    expect(f.over).toBeNull();
    expect(pulled).toBeLessThan(28);
    expect(airborne - pulled).toBeLessThan(8);
    expect(f.gear).toBe(0);
  });

  it('keeps folding its wheels when the nose drops for a moment after take-off', () => {
    const m = getMission('harbour');
    const f = new Flight(m, { difficulty: 'easy', seed: 1, plane });
    let released = false;
    let turned = 0;
    let before = 1;
    while (!f.over && f.time < 60) {
      released ||= f.plane.pos.y > m.from!.y + 60;
      f.step(1 / 60, { x: 0, y: !released && f.air.airspeed > PLANES[plane].liftoff ? 1 : 0, yaw: 0, throttle: 1, brake: 0, flaps: 0.5 }, { steady: true, landing: true });
      if (f.gear > before) turned++;
      before = f.gear;
    }
    expect(released).toBe(true);
    expect(turned).toBe(0);
    expect(f.gear).toBe(0);
  });
});
