import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type Rapier } from '@/sdk/physics';
import { createRng } from '@/sdk/rng';
import { assist, BotDrifter } from './ai';
import { bank, CAR, carForces, clip, drop, driftRate, multiplier, newCombo, SCORE, slipAngle, stepCombo, verdict, type Controls } from './logic';
import { Round, type RoundEvent } from './play/round';
import { COURSES, FRAMES, getCourse, type Course } from './play/track';

const DT = 1 / 60;
const IDLE: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const slide = (c = newCombo(), seconds = 1, angle = 40, speed = 18) => { const out = []; for (let i = 0; i < seconds * 60; i++) out.push(...stepCombo(c, angle, speed, true, DT)); return { c, out }; };

describe('scoring', () => {
  it('pays more for angle and speed, and nothing below the limits or in a spin', () => {
    expect(driftRate(SCORE.least - 1, 20)).toBe(0);
    expect(driftRate(40, SCORE.slow - 1)).toBe(0);
    expect(driftRate(SCORE.spin + 1, 20)).toBe(0);
    expect(driftRate(40, 18)).toBeGreaterThan(driftRate(20, 18));
    expect(driftRate(40, 18)).toBeGreaterThan(driftRate(40, 10));
    expect(driftRate(-40, 18)).toBe(driftRate(40, 18));
  });
  it('builds a multiplier with time and stops at the top one', () => {
    expect(multiplier(slide(newCombo(), 1).c)).toBe(1);
    expect(multiplier(slide(newCombo(), 4).c)).toBe(2);
    expect(multiplier(slide(newCombo(), 60).c)).toBe(SCORE.most);
  });
  it('adds heat for swapping sides', () => {
    const { c } = slide();
    const { heat } = c;
    const { out } = slide(c, DT, -40);
    expect(out.some((e) => e.type === 'switch')).toBe(true);
    expect(c.heat).toBeGreaterThan(heat + 0.4);
  });
  it('banks after driving straight, and not a moment before', () => {
    const { c } = slide();
    const open = Math.round(c.open);
    slide(c, SCORE.hold - 0.1, 0);
    expect(c.banked).toBe(0);
    expect(slide(c, 0.2, 0).out).toEqual([{ type: 'banked', points: open }]);
    expect(c.banked).toBe(open);
    expect(c.open).toBe(0);
    expect(multiplier(c)).toBe(1);
  });
  it('loses only the open combo', () => {
    const { c } = slide();
    bank(c);
    const { banked } = c;
    slide(c);
    expect(c.open).toBeGreaterThan(100);
    drop(c);
    expect(c).toMatchObject({ banked, open: 0, lost: 1 });
  });
  it('loses the combo in a spin, and pays nothing on the pavement', () => {
    const { c } = slide();
    expect(stepCombo(c, 140, 10, true, DT)[0]!.type).toBe('lost');
    const d = newCombo();
    stepCombo(d, 40, 18, false, DT);
    expect(d.open).toBe(0);
  });
  it('pays a clip only while sliding, times the multiplier', () => {
    expect(clip(newCombo())).toEqual([]);
    const { c } = slide(newCombo(), 4);
    expect(clip(c)).toEqual([{ type: 'clip', points: SCORE.clip * 2 }]);
  });
  it('decides rounds', () => {
    expect(verdict([500, 400, 300])).toEqual({ outcome: 'win', score: 500 });
    expect(verdict([300, 400])).toEqual({ outcome: 'lose', score: 300 });
    expect(verdict([300, 400, 400]).outcome).toBe('lose');
    expect(verdict([400, 400])).toEqual({ outcome: 'draw', score: 400 });
  });
});

describe('car', () => {
  const at = (forward: number, side: number) => ({ forward, side, yaw: 0 });
  it('measures the slide from the path to the nose', () => {
    expect(slipAngle(at(20, 0))).toBeCloseTo(0);
    expect(Math.abs(slipAngle(at(10, 10)))).toBeCloseTo(45);
  });
  it('is pulled into the corner in a slide, harder with the stick held in', () => {
    // Nose left of the path, so the corner is to the left.
    const pull = (steer: number) => carForces(at(14, 9), { ...IDLE, steer, throttle: 1 }, 1, 0, DT).side;
    expect(pull(-1)).toBeLessThan(pull(0));
    expect(pull(0)).toBeLessThan(pull(1));
  });
  it('never pulls more than the tyres hold', () => {
    for (const grip of [1, 0.8]) for (const steer of [-1, 0, 1]) for (const [f, s] of [[20, 0], [16, 8], [8, 14], [4, -3]] as const) {
      const r = carForces(at(f, s), { steer, throttle: 1, brake: 0, handbrake: false }, grip, 0, DT);
      expect(Math.hypot(r.forward, r.side) / CAR.mass).toBeLessThan(CAR.grip * grip * 9.81 * 1.35);
    }
  });
});

describe('courses', () => {
  for (const id of Object.keys(COURSES)) {
    const c = getCourse(id);
    it(`${id}: corners are wide enough and the loop never meets itself`, () => {
      expect(Math.max(...Array.from(c.bend, Math.abs))).toBeLessThan(1 / 18);
      let gap = Infinity;
      for (let i = 0; i < FRAMES; i += 6) for (let j = i + 90; j < FRAMES && j - i < FRAMES - 90; j += 6) gap = Math.min(gap, Math.hypot(c.x[i]! - c.x[j]!, c.z[i]! - c.z[j]!));
      expect(gap).toBeGreaterThan(c.wall * 2 + 8);
    });
    it(`${id}: clip zones sit on both sides, inside the corners`, () => {
      expect(c.zones.length).toBeGreaterThanOrEqual(6);
      expect(new Set(c.zones.map((z) => z.side)).size).toBe(2);
      for (const z of c.zones) {
        expect(Math.sign(c.bend[z.s]!)).toBe(z.side);
        expect(c.zoneAt(z.s, z.side * (c.def.halfWidth - 1))).toBe(c.zones.indexOf(z));
        expect(c.zoneAt(z.s, 0)).toBe(-1);
      }
    });
  }
});

describe('rounds', () => {
  let R: Rapier;
  beforeAll(async () => { R = await loadPhysics(); });
  const scores = (course: Course, difficulty: 'easy' | 'medium' | 'hard', seed: number) => {
    const r = new Round(R, course, { bots: 3, difficulty, seed });
    while (!r.over) r.step(DT, { ...IDLE, brake: 1 });
    const out = r.cars.slice(1).map((c) => c.combo.banked);
    r.free();
    return out;
  };
  const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

  for (const id of Object.keys(COURSES))
    it(`${id}: harder bots score clearly more`, () => {
      const [e, m, h] = (['easy', 'medium', 'hard'] as const).map((d) => mean([1, 2].flatMap((seed) => scores(getCourse(id), d, seed))));
      expect(e).toBeGreaterThan(500);
      expect(m).toBeGreaterThan(e! * 1.5);
      expect(h).toBeGreaterThan(m! * 1.2);
    }, 30_000);

  it('is the same round for the same seed', () => {
    expect(scores(getCourse('neon'), 'medium', 5)).toEqual(scores(getCourse('neon'), 'medium', 5));
  }, 20_000);

  /** Drives like a person: Go held, stick pushed towards the bend ahead. */
  const human = (course: Course, on: boolean) => {
    const r = new Round(R, course, { bots: 0, difficulty: 'easy', seed: 1 });
    const events: RoundEvent[] = [];
    while (!r.over) {
      const c = r.cars[0]!;
      const b = course.bendAt(c.s, 12);
      const want = { ...IDLE, throttle: 1, steer: Math.abs(b) > 0.012 ? Math.sign(b) : 0 };
      events.push(...r.step(DT, on ? assist(course, c, want, { drift: true, speed: true }) : want));
    }
    const [c] = r.cars;
    r.free();
    return { c: c!, events };
  };
  for (const id of Object.keys(COURSES))
    it(`${id}: with help on, simple steering beats the easy bots`, () => {
      const { c } = human(getCourse(id), true);
      expect(c.combo.banked).toBeGreaterThan(mean(scores(getCourse(id), 'easy', 1)));
      expect(c.combo.longest).toBeGreaterThan(1.5);
    }, 20_000);

  it('a wall takes the open combo and leaves the banked points', () => {
    const { events, c } = human(getCourse('neon'), false);
    const i = events.findIndex((e) => e.type === 'lost');
    expect(i).toBeGreaterThan(-1);
    expect(events.slice(Math.max(0, i - 3), i).some((e) => e.type === 'hit')).toBe(true);
    expect(c.combo.lost).toBeGreaterThan(0);
  }, 20_000);

  it('a reset loses the combo and puts the car back on the road', () => {
    const course = getCourse('neon');
    const r = new Round(R, course, { bots: 0, difficulty: 'easy', seed: 1, practice: true });
    const c = r.cars[0]!;
    c.bot = new BotDrifter(course, 'hard', createRng(3));
    while (c.combo.open < 300) r.step(DT, IDLE);
    c.bot = null;
    const events = r.step(DT, { ...IDLE, reset: true });
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['lost', 'reset']));
    expect(Math.abs(c.offset)).toBeLessThan(0.1);
    expect(c.forward).toBeCloseTo(0);
    r.free();
  });

  it('banks the open combo when the clock stops', () => {
    const course = getCourse('maple');
    const r = new Round(R, course, { bots: 0, difficulty: 'easy', seed: 1, seconds: 30 });
    const c = r.cars[0]!;
    while (r.time < 29.9) r.step(DT, IDLE);
    c.combo.open = 1234;
    c.combo.idle = 0;
    while (!r.over) r.step(DT, IDLE);
    expect(r.over.score).toBe(1234);
    r.free();
  });
});
