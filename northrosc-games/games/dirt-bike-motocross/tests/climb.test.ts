import { describe, expect, it } from 'vitest';
import { assist } from '../ai';
import { BURN, Climb, pickups } from '../play/climb';
import { IDLE, newBike, stepBike } from '../logic';
import { lookOf, stageDef, STAGES } from '../play/stages';
import { getTrack, type Track } from '../play/track';

const DT = 1 / 60;
const stages = Array.from({ length: STAGES }, (_, i) => i + 1);
/** Rides on from a restart place holding one steady throttle, with the help on. */
const clears = (t: Track, x: number, throttle: number): boolean => {
  const b = newBike(t, x);
  const end = Math.min(t.length, x + 90);
  for (let i = 0; i < 60 * 25 && b.x < end; i++) { stepBike(b, t, assist(b, t, { ...IDLE, throttle }, true), DT); if (b.crashes) return false; }
  return b.x >= end;
};

/** A careful rider: at every restart place, takes the most throttle that rides on cleanly. */
function careful(n: number): Climb {
  const t = getTrack('trail', n);
  const c = new Climb(t, { difficulty: 'easy', seed: 1 });
  const me = c.riders[0]!;
  let next = 0;
  let throttle = 1;
  const safe = (k: number) => {
    const b = structuredClone({ ...me, bot: null });
    const end = Math.min(t.length, b.x + 100);
    for (let i = 0; i < 60 * 25 && b.x < end; i++) { stepBike(b, t, assist(b, t, { ...IDLE, throttle: k }, true), DT); if (b.crashes > me.crashes) return false; }
    return b.x >= end;
  };
  while (!c.over && c.time < 240) {
    if (c.time >= 0 && me.x >= (t.safe[next] ?? Infinity)) { next++; throttle = [1, 0.85, 0.7, 0.55, 0.45].find(safe) ?? 1; }
    c.step(DT, assist(me, t, { ...IDLE, throttle }, true));
  }
  return c;
}

describe('stages', () => {
  it('can all be finished by a careful rider with help on, each one worth more than the last', () => {
    let points = 0;
    for (const n of stages) {
      const c = careful(n);
      if (process.env.SHOW) console.log(n, c.time.toFixed(0), c.fuel.toFixed(2), c.riders[0]!.crashes, c.points);
      expect(c.over?.outcome, `stage ${n}`).toBe('win');
      expect(c.points).toBeGreaterThan(points);
      ({ points } = c);
    }
  });
  it('get longer and steeper, through three kinds of country', () => {
    const [first, mid, last] = [1, 8, STAGES].map((n) => getTrack('trail', n));
    expect(first!.length).toBeLessThan(mid!.length);
    expect(mid!.length).toBeLessThan(last!.length);
    expect(first!.high / first!.length).toBeLessThan(last!.high / last!.length);
    expect(new Set(stages.map(lookOf)).size).toBe(3);
  });
  it('are the same every time, with ramps and obstacles on each, and no water', () => {
    for (const n of stages) {
      const t = getTrack('trail', n);
      expect(t.def).toEqual(stageDef(n));
      expect(t.lips.length).toBeGreaterThanOrEqual(3);
      expect(t.things.length).toBeGreaterThan(3);
      expect(t.low).toBeGreaterThan(-0.05);
    }
  });
  it('from every restart place some steady throttle rides on without a crash', () => {
    const stuck: string[] = [];
    for (const n of stages) {
      const t = getTrack('trail', n);
      for (const x of t.safe.filter((s) => s < t.length)) {
        const ways = [1, 0.85, 0.7, 0.55, 0.45].filter((k) => clears(t, x, k));
        if (process.env.SHOW) console.log(n, x, ways.join(' '), t.def.parts.length);
        if (!ways.length) stuck.push(`stage ${n} at ${x} m`);
      }
    }
    expect(stuck).toEqual([]);
  }, 60_000);
});

describe('riding', () => {
  const t = getTrack('trail', 1);
  const start = () => new Climb(t, { difficulty: 'easy', seed: 1 });
  it('is ridden alone', () => expect(start().riders).toHaveLength(1));
  it('burns fuel faster on the throttle, and none before the start', () => {
    const [idle, full] = [start(), start()];
    while (idle.time < 0) { idle.step(DT, IDLE); }
    expect(idle.fuel).toBeCloseTo(1, 2);
    for (let i = 0; i < 180; i++) idle.step(DT, IDLE);
    for (let i = 0; i < 300; i++) full.step(DT, { ...IDLE, throttle: 1 });
    expect(full.fuel).toBeLessThan(idle.fuel - 0.05);
    expect(full.fuel).toBeGreaterThan(1 - BURN.full * 5.1);
  });
  it('is lost when the tank is dry and the bike has stopped, not before', () => {
    const c = start();
    while (c.time < 3) c.step(DT, { ...IDLE, throttle: 1 });
    c.fuel = 0.0001;
    const seen = c.step(DT, { ...IDLE, throttle: 1 }).map((e) => e.type);
    expect(seen).toContain('empty');
    expect(c.over).toBeNull();
    c.items.length = 0;
    for (let i = 0; i < 60 * 40 && !c.over; i++) c.step(DT, { ...IDLE, throttle: 1, brake: 0.3 });
    expect(c.over).toEqual({ outcome: 'lose', time: null });
  });
  it('takes a can once, and it fills the tank', () => {
    const c = start();
    while (c.time < 0) c.step(DT, IDLE);
    const can = c.items.find((i) => i.kind === 'fuel')!;
    Object.assign(c.riders[0]!, newBike(t, can.x - 0.5));
    c.fuel = 0.2;
    expect(c.step(DT, IDLE)).toContainEqual({ type: 'pickup', item: can, rider: 0 });
    expect(c.fuel).toBeGreaterThan(0.99);
    expect(c.step(DT, IDLE).some((e) => e.type === 'pickup' && e.item === can)).toBe(false);
  });
  it('puts every can where a wheel can reach it', () => {
    for (const n of stages) {
      const s = getTrack('trail', n);
      const cans = pickups(s).filter((i) => i.kind === 'fuel');
      expect(cans.length).toBeGreaterThan(1);
      for (const c of cans) expect(s.ramps.some((r) => c.x > r.from && c.x < r.to + 20), `stage ${n}`).toBe(false);
    }
  });
});
