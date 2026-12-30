import { describe, expect, it } from 'vitest';
import {
  addDamage, advance, carForces, CAR, GATES, impactDamage, LAPS, loopDelta, newProgress, order, ordinal, raceDistance, raceOver, repair,
  slipstream, steerLimit, surfaceGrip, tyreCurve, verdict, type Conditions, type Controls, type Motion,
} from './logic';
import { Circuit, CIRCUITS, FRAMES, getCircuit } from './play/track';

const DT = 1 / 60;
const dry: Conditions = { grip: 1, draft: 0, damage: 0, slope: 0, grass: false };
/** Integrates the pure forces on open tarmac, with no physics engine. */
function drive(controls: Controls, k: Partial<Conditions>, seconds: number, from: Motion = { forward: 0, side: 0, yaw: 0 }) {
  const m = { ...from };
  let distance = 0;
  let peakSide = 0;
  for (let t = 0; t < seconds; t += DT) {
    const f = carForces(m, controls, { ...dry, ...k }, DT);
    const { forward, side } = m;
    m.forward += (f.forward / CAR.mass + side * m.yaw) * DT;
    m.side += (f.side / CAR.mass - forward * m.yaw) * DT;
    m.yaw += (f.moment / CAR.inertia) * DT;
    distance += m.forward * DT;
    peakSide = Math.max(peakSide, Math.abs(f.side / CAR.mass));
  }
  return { ...m, distance, peakSide };
}
const go: Controls = { steer: 0, throttle: 1, brake: 0 };
const stop: Controls = { steer: 0, throttle: 0, brake: 1 };

describe('tyres and grip', () => {
  it('peaks near eight degrees and fades beyond it', () => {
    const peak = tyreCurve(0.15);
    expect(peak).toBeGreaterThan(0.97);
    expect(tyreCurve(0.05)).toBeLessThan(peak * 0.75);
    expect(tyreCurve(0.8)).toBeLessThan(peak * 0.95);
    expect(tyreCurve(-0.1)).toBeCloseTo(-tyreCurve(0.1));
  });
  it('orders surfaces and water by grip', () => {
    expect(surfaceGrip('road', 0)).toBe(1);
    expect(surfaceGrip('kerb', 0)).toBeLessThan(1);
    expect(surfaceGrip('grass', 0)).toBeLessThan(surfaceGrip('road', 1));
    expect(surfaceGrip('road', 1)).toBeCloseTo(0.7);
  });
  it('turns harder on dry road than wet or grass, and turns the way it is steered', () => {
    const turn = (grip: number, steer = 1) => drive({ steer, throttle: 0.3, brake: 0 }, { grip }, 1.2, { forward: 28, side: 0, yaw: 0 });
    expect(turn(1).yaw).toBeGreaterThan(0.2);
    expect(turn(1, -1).yaw).toBeCloseTo(-turn(1).yaw, 5);
    expect(turn(1).peakSide).toBeGreaterThan(turn(0.7).peakSide * 1.2);
    expect(turn(0.7).peakSide).toBeGreaterThan(turn(0.5).peakSide * 1.1);
  });
  it('allows less steering angle as speed rises', () => {
    expect(steerLimit(5, 1)).toBeGreaterThan(steerLimit(20, 1));
    expect(steerLimit(20, 1)).toBeGreaterThan(steerLimit(60, 1));
  });
  it('catches its own slide and never spins up energy', () => {
    const m = drive({ steer: 0, throttle: 0, brake: 0 }, {}, 3, { forward: 30, side: 6, yaw: 2 });
    expect(Math.abs(m.yaw)).toBeLessThan(0.15);
    expect(Math.hypot(m.forward, m.side)).toBeLessThan(31);
  });
  it('stays still when parked', () => {
    const m = drive({ steer: 1, throttle: 0, brake: 0 }, {}, 2);
    expect(Math.abs(m.forward) + Math.abs(m.side) + Math.abs(m.yaw)).toBeLessThan(0.01);
  });
});

describe('speed and braking', () => {
  it('stops shorter on dry road than wet, and never brakes past zero', () => {
    const from = { forward: 40, side: 0, yaw: 0 };
    const a = drive({ ...stop, throttle: 0.0001 }, {}, 6, from);
    const b = drive({ ...stop, throttle: 0.0001 }, { grip: 0.7 }, 6, from);
    expect(a.distance).toBeGreaterThan(35);
    expect(a.distance).toBeLessThan(75);
    expect(b.distance).toBeGreaterThan(a.distance * 1.2);
    expect(Math.abs(a.forward)).toBeLessThan(1);
  });
  it('reaches a top speed, higher in a slipstream and lower when damaged or uphill', () => {
    const top = (k: Partial<Conditions>) => drive(go, k, 60).forward;
    expect(top({})).toBeGreaterThan(55);
    expect(top({})).toBeLessThan(75);
    expect(top({ draft: 1 })).toBeGreaterThan(top({}) * 1.12);
    expect(top({ damage: 1 })).toBeLessThan(top({}) * 0.92);
    expect(top({ slope: 0.08 })).toBeLessThan(top({}));
  });
  it('reverses when braking from rest, so no wall is a dead end', () => {
    const m = drive(stop, {}, 3);
    expect(m.forward).toBeLessThan(-2);
    expect(m.forward).toBeGreaterThan(-12);
  });
});

describe('slipstream', () => {
  const at = (z: number, x = 0, heading = 0, speed = 40) => ({ x, z, heading, speed });
  it('is strongest close behind and gone when far, beside, ahead, slow or facing away', () => {
    const near = slipstream(at(0), at(7));
    expect(near).toBeGreaterThan(0.8);
    expect(slipstream(at(0), at(20))).toBeLessThan(near);
    expect(slipstream(at(0), at(40))).toBe(0);
    expect(slipstream(at(0), at(9, 3))).toBe(0);
    expect(slipstream(at(7), at(0))).toBe(0);
    expect(slipstream(at(0, 0, 0, 8), at(7, 0, 0, 8))).toBe(0);
    expect(slipstream(at(0, 0, Math.PI), at(7))).toBe(0);
  });
});

describe('damage', () => {
  it('ignores light contact, grows with impact and stops at full', () => {
    expect(impactDamage(3)).toBe(0);
    expect(impactDamage(12)).toBeGreaterThan(impactDamage(6));
    expect(addDamage(0.95, 30)).toBe(1);
  });
  it('repairs only after a clean lap, never below zero', () => {
    expect(repair(0.6, true)).toBeCloseTo(0.35);
    expect(repair(0.6, false)).toBe(0.6);
    expect(repair(0.1, true)).toBe(0);
  });
  it('leaves a wrecked car able to finish', () => {
    expect(drive(go, { damage: 1 }, 10).forward).toBeGreaterThan(25);
  });
});

describe('checkpoints and laps', () => {
  const N = 800;
  const gate = N / GATES;
  /** Moves in small steps along the given positions. */
  const walk = (stops: number[], laps = LAPS) => {
    const p = newProgress();
    let s = stops[0]!;
    let t = 0;
    const done: number[] = [];
    for (const to of stops.slice(1)) {
      const dir = Math.sign(to - s);
      while (s !== to) {
        const next = dir > 0 ? Math.min(to, s + 5) : Math.max(to, s - 5);
        t += DT;
        if (advance(p, ((s % N) + N) % N, ((next % N) + N) % N, N, t, DT, laps)) done.push(t);
        s = next;
      }
    }
    return { p, done };
  };
  it('counts three laps from a grid behind the line', () => {
    const { p, done } = walk([-20, N * 3 + 20]);
    expect(done).toHaveLength(3);
    expect(p.lap).toBe(3);
    expect(p.finish).not.toBeNull();
    expect(p.lapTimes.reduce((a, b) => a + b, 0)).toBeCloseTo(p.finish!, 6);
  });
  it('gives nothing for shuttling over the line or driving backwards', () => {
    expect(walk([-20, 20, -20, 20, -20, 20]).p.lap).toBe(0);
    const back = walk([-20, -N * 2]).p;
    expect([back.lap, back.passed]).toEqual([-1, 0]);
  });
  it('requires a missed gate before any later one counts', () => {
    const p = newProgress();
    advance(p, N - 5, 5, N, 1, DT);
    // Jumps past gate 1 in one bound larger than half a lap, as a cut would.
    advance(p, gate * 1.5, gate * 2.5, N, 2, DT);
    expect(p.next).toBe(1);
  });
  it('times a crossing inside the step', () => {
    const p = newProgress();
    advance(p, N - 5, 5, N, 1, DT, 1);
    for (let g = 1; g < GATES; g++) advance(p, gate * g - 1, gate * g + 1, N, g, DT, 1);
    advance(p, N - 1, 3, N, 20, 0.1, 1);
    expect(p.finish).toBeCloseTo(20 - 0.1 * 0.75, 6);
  });
  it('measures the short way round a loop', () => {
    expect(loopDelta(790, 10, N)).toBe(20);
    expect(loopDelta(10, 790, N)).toBe(-20);
  });
  it('orders cars by distance, then by finish time', () => {
    const ahead = { ...newProgress(), next: 3, passed: 3 };
    const behind = { ...newProgress(), next: 2, passed: 2 };
    expect(raceDistance(ahead, 2.1 * gate, N)).toBeGreaterThan(raceDistance(behind, 1.9 * gate, N));
    expect(order([{ finish: null, distance: 9 }, { finish: 70, distance: 24 }, { finish: 69, distance: 24 }, { finish: null, distance: 11 }])).toEqual([2, 1, 3, 0]);
  });
});

describe('results', () => {
  it('decides win, lose and draw alone', () => {
    expect(verdict([60, 61])).toEqual({ outcome: 'win', time: 60000 });
    expect(verdict([62, 61])).toEqual({ outcome: 'lose', time: 62000 });
    expect(verdict([null, 61])).toEqual({ outcome: 'lose', time: null });
    expect(verdict([60.0001, 60.0002])).toEqual({ outcome: 'draw', time: 60000 });
    expect(verdict([62, 61, 61]).outcome).toBe('lose');
  });
  it('closes the race when the player is home or time runs out', () => {
    expect(raceOver([50, null], 50)).toBe(true);
    expect(raceOver([null, 50], 94)).toBe(false);
    expect(raceOver([null, 50], 96)).toBe(true);
    expect(raceOver([null, null], 9999)).toBe(false);
  });
  it('writes places', () => expect([1, 2, 3, 4, 11, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '22nd']));
});

describe('circuits', () => {
  for (const id of Object.keys(CIRCUITS)) {
    const t = getCircuit(id);
    it(`${id} is drivable: no overlap, no impossible corner, level grid`, () => {
      expect(t.length).toBeGreaterThan(1200);
      for (let i = 0; i < FRAMES; i++) {
        expect(Math.abs(t.bend[i]!)).toBeLessThan(1 / 20);
        expect(Math.abs(t.slope(i))).toBeLessThan(0.14);
        for (let j = i + 60; j < Math.min(FRAMES, i + FRAMES - 60); j += 5)
          expect(Math.hypot(t.x[i]! - t.x[j]!, t.z[i]! - t.z[j]!)).toBeGreaterThan(t.wall * 2 + 8);
      }
      for (let i = -30; i < 20; i++) expect(Math.abs(t.at(i).y)).toBeLessThan(0.3);
    });
    it(`${id} converts positions both ways, across the start line too`, () => {
      for (const s of [0.4, 200, 511.7, FRAMES - 0.5]) for (const off of [-9, 0, 5]) {
        const p = t.at(s, off);
        const q = t.locate(p.x, p.z, s);
        expect(Math.abs(loopDelta(q.s, s, FRAMES))).toBeLessThan(0.5);
        expect(q.offset).toBeCloseTo(off, 0);
      }
    });
    it(`${id} keeps the racing line on the road`, () => {
      for (const o of t.line) expect(Math.abs(o)).toBeLessThan(t.def.halfWidth - CAR.halfWidth);
      expect(Math.min(...t.limit)).toBeGreaterThan(10);
    });
  }
  it('is the same every time for a seed', () => {
    expect(new Circuit(CIRCUITS.ridge!).x).toEqual(getCircuit('ridge').x);
  });
});
