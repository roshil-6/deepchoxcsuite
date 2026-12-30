import { describe, expect, it } from 'vitest';
import { assist, balance } from './ai';
import { boostFor, engine, gradeLanding, IDLE, newBike, stepBike, wrap, type Bike, type BikeEvent, type Controls } from './logic';
import { Race } from './play/race';
import { fly, getTrack, TRACKS, WATER, type Track } from './play/track';

const DT = 1 / 60;
const mesa = getTrack('mesa');
const GO: Controls = { ...IDLE, throttle: 1 };
const run = (b: Bike, t: Track, seconds: number, f: Controls | ((b: Bike) => Controls)): BikeEvent[] => {
  const all: BikeEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) all.push(...stepBike(b, t, typeof f === 'function' ? f(b) : f, DT));
  return all;
};
/** Drops a bike on level ground at a chosen angle and speed. */
const drop = (angle: number, height: number, vx = 10) => {
  const b = newBike(mesa, 15);
  Object.assign(b, { y: b.y + height, vx, angle, air: 0.5, from: angle });
  return b;
};

describe('courses', () => {
  for (const def of TRACKS) {
    const t = getTrack(def.id);
    it(`${def.id}: starts and ends level, with a kind speed for every jump`, () => {
      expect(t.height(0)).toBeCloseTo(0, 2);
      expect(t.height(t.length)).toBeCloseTo(0, 1);
      expect(t.lips.length).toBeGreaterThanOrEqual(5);
      for (const l of t.lips) {
        expect(l.best).toBeGreaterThan(12);
        expect(l.best).toBeGreaterThanOrEqual(l.least);
        expect(fly(t, l.x, l.y + 0.75, l.best * Math.cos(Math.atan(l.slope)), l.best * Math.sin(Math.atan(l.slope))).impact).toBeLessThan(6.5);
      }
      expect(t.wet.length).toBeGreaterThan(0);
    });
    it(`${def.id}: holding Go with balance help always reaches the end`, () => {
      const b = newBike(t, 0);
      let time = 0;
      while (b.x < t.length && time < 120) { stepBike(b, t, assist(b, t, GO, true), DT); time += DT; }
      expect(time).toBeLessThan(65);
      expect(b.crashes).toBe(0);
    });
    it(`${def.id}: a fallen rider can clear the next jump from every restart place`, () => {
      for (const x of t.safe) {
        const b = newBike(t, x);
        let time = 0;
        while (b.x < Math.min(t.length, x + 120) && time < 30) { stepBike(b, t, assist(b, t, GO, true), DT); time += DT; }
        expect(b.crashes, `from ${x} m`).toBe(0);
        expect(time, `from ${x} m`).toBeLessThan(25);
      }
      for (let x = 0; x < t.length; x += 1) {
        expect(t.restart(x)).toBeLessThanOrEqual(x);
        expect(t.isWater(t.restart(x))).toBe(false);
      }
    });
  }
});

describe('bike', () => {
  it('sits still on its springs, part way through their travel', () => {
    const b = newBike(mesa, 15);
    run(b, mesa, 3, { ...IDLE, brake: 1 });
    expect(Math.hypot(b.vx, b.vy)).toBeLessThan(0.02);
    expect(Math.abs(b.angle)).toBeLessThan(0.06);
    for (const w of [b.rear, b.front]) { expect(w.squash).toBeGreaterThan(0.15); expect(w.squash).toBeLessThan(0.6); }
  });
  it('squashes more the harder it lands, and brakes to a stop', () => {
    const most = (h: number) => { const b = drop(0, h, 0); let k = 0; for (let i = 0; i < 90; i++) { stepBike(b, mesa, IDLE, DT); k = Math.max(k, b.front.squash); } return k; };
    expect(most(1.5)).toBeGreaterThan(most(0.3) + 0.1);
    const b = drop(0, 0.05, 15);
    run(b, mesa, 3.5, { ...IDLE, brake: 1 });
    expect(Math.abs(b.vx)).toBeLessThan(0.3);
  });
  it('turns in the air the way the rider leans, and not without', () => {
    const turn = (lean: number) => { const b = drop(0, 12); run(b, mesa, 0.5, { ...IDLE, lean }); return b.angle; };
    expect(turn(-1)).toBeGreaterThan(0.6);
    expect(turn(1)).toBeLessThan(-0.6);
    expect(Math.abs(turn(0))).toBeLessThan(0.05);
  });
  it('is quicker with boost, until the tank is empty', () => {
    const speed = (boost: boolean) => { const b = newBike(mesa, 0); b.boost = 1; run(b, mesa, 2, { ...GO, boost }); return b; };
    expect(speed(true).x).toBeGreaterThan(speed(false).x + 1);
    expect(speed(true).boost).toBeLessThan(0.05);
  });
  it('gives the same ride for the same input', () => {
    const ride = () => { const b = newBike(mesa, 0); run(b, mesa, 12, (q) => assist(q, mesa, GO, true)); return [b.x, b.y, b.angle]; };
    expect(ride()).toEqual(ride());
  });
});

describe('landings', () => {
  it('grades tilt and impact', () => {
    expect(gradeLanding(0.1, 3)).toBe('clean');
    expect(gradeLanding(0.4, 3)).toBe('fair');
    expect(gradeLanding(-0.8, 3)).toBe('rough');
    expect(gradeLanding(0.1, 12)).toBe('rough');
    expect(gradeLanding(1.3, 3)).toBe('crash');
    expect(gradeLanding(0, 18)).toBe('crash');
  });
  it('pays boost for clean landings and flips, never for rough ones', () => {
    expect(boostFor('clean', 0, 1)).toBeGreaterThan(0.1);
    expect(boostFor('fair', 1, 1)).toBeCloseTo(0.4);
    expect(boostFor('rough', 2, 1)).toBe(0);
  });
  it('crashes upside down, then puts the rider back upright', () => {
    const b = drop(Math.PI * 0.8, 2);
    const seen = run(b, mesa, 3.2, IDLE).map((e) => e.type);
    expect(seen).toContain('crash');
    expect(seen).toContain('restart');
    expect(b.crashes).toBe(1);
    expect(Math.abs(wrap(b.angle))).toBeLessThan(0.1);
  });
  it('never throws a crashed bike back up into the air', () => {
    for (const angle of [1.4, 2, 3.1, -1.5]) {
      const b = drop(angle, 1.2, 18);
      stepBike(b, mesa, IDLE, DT);
      let top = 0;
      for (let i = 0; i < 95; i++) { stepBike(b, mesa, IDLE, DT); if (b.down > 0 && i > 20) top = Math.max(top, b.y - mesa.height(b.x)); }
      expect(top, `from ${angle}`).toBeLessThan(2);
    }
  });
  it('balance help stops a wheelie from looping over, and full control does not', () => {
    const ride = (help: boolean) => { const b = newBike(mesa, 0); run(b, mesa, 2.5, (q) => assist(q, mesa, { ...GO, lean: -1 }, help)); return b.crashes; };
    expect(ride(true)).toBe(0);
    expect(ride(false)).toBeGreaterThan(0);
  });
  it('keeps wheel slip between 0 and 1, even when a wheel barely touches', () => {
    const b = newBike(mesa, 0);
    run(b, mesa, 20, (q) => {
      for (const w of [q.rear, q.front]) { expect(w.slip).toBeGreaterThanOrEqual(0); expect(w.slip).toBeLessThanOrEqual(1); }
      return assist(q, mesa, GO, true);
    });
  });
  it('counts a backflip only when it is landed', () => {
    const b = drop(0, 8, 14);
    const events = run(b, mesa, 1.7, (q) => (q.angle < 4.6 && q.air > 0 ? { ...IDLE, lean: -1 } : { ...IDLE, lean: balance(q, mesa) }));
    const land = events.find((e) => e.type === 'land');
    expect(land).toMatchObject({ flips: 1 });
    expect(b.flips).toBe(1);
    expect(b.crashes).toBe(0);
  });
  it('sinks in deep water but rides through puddles', () => {
    const t = getTrack('pinewater');
    const wet = t.wet.find((w) => t.height((w.from + w.to) / 2) < WATER - 0.8)!;
    const b = newBike(t, (wet.from + wet.to) / 2);
    expect(run(b, t, 1, IDLE)[0]).toMatchObject({ type: 'crash', splash: true });
    const p = newBike(t, 30);
    expect(run(p, t, 5, GO).some((e) => e.type === 'crash')).toBe(false);
  });
  it('shifts up through five gears', () => {
    expect(engine(0).gear).toBe(1);
    expect(engine(26).gear).toBe(5);
    expect(engine(12.9).revs).toBeGreaterThan(engine(13.1).revs);
  });
});

describe('race', () => {
  const bots = (difficulty: 'easy' | 'medium' | 'hard', id: string) => {
    let sum = 0;
    let n = 0;
    for (const seed of [3, 8]) {
      const r = new Race(getTrack(id), { bots: 5, difficulty, seed });
      for (let i = 0; i < 60 * 110 && r.riders.some((q) => !q.human && q.finish === null); i++) r.step(DT, IDLE);
      for (const q of r.riders.slice(1)) { expect(q.finish).not.toBeNull(); sum += q.finish!; n++; }
    }
    return sum / n;
  };
  for (const def of TRACKS) it(`${def.id}: harder bots are faster, on the same bike`, () => {
    const [easy, medium, hard] = [bots('easy', def.id), bots('medium', def.id), bots('hard', def.id)];
    if (process.env.SHOW) console.log(def.id, easy, medium, hard);
    expect(easy).toBeGreaterThan(medium + 1);
    expect(medium).toBeGreaterThan(hard + 1);
  });
  it('holds everyone until the gate drops', () => {
    const r = new Race(mesa, { bots: 5, difficulty: 'hard', seed: 1 });
    const seen: string[] = [];
    while (r.time < 0) for (const e of r.step(DT, GO)) seen.push(e.type);
    expect(r.riders.every((q) => Math.abs(q.x - r.riders[0]!.x) < 0.1)).toBe(true);
    expect(seen.filter((s) => s === 'light')).toHaveLength(3);
    expect(seen.at(-1)).toBe('go');
  });
  it('is won by arriving first, and drawn by a dead heat', () => {
    const play = (throttle: number) => {
      const r = new Race(mesa, { bots: 1, difficulty: 'easy', seed: 1 });
      // The rival rides like the player, with its own right hand.
      r.riders[1]!.bot!.drive = (_, q) => assist(q, mesa, { ...GO, throttle }, true);
      for (let i = 0; i < 60 * 150 && !r.over; i++) r.step(DT, assist(r.riders[0]!, mesa, GO, true));
      return r.over;
    };
    expect(play(0.5)).toMatchObject({ outcome: 'win' });
    expect(play(1)).toMatchObject({ outcome: 'draw' });
  });
  it('closes 45 seconds after the first finisher when a player never arrives', () => {
    const r = new Race(mesa, { bots: 5, difficulty: 'hard', seed: 2 });
    for (let i = 0; i < 60 * 140 && !r.over; i++) r.step(DT, IDLE);
    expect(r.over).toMatchObject({ outcome: 'lose', time: null });
  });
  it('practice has no clock and starts again at the end', () => {
    const r = new Race(mesa, { bots: 0, difficulty: 'easy', seed: 2, practice: true });
    for (let i = 0; i < 60 * 70; i++) r.step(DT, assist(r.riders[0]!, mesa, GO, true));
    expect(r.over).toBeNull();
    expect(r.riders[0]!.finish).toBeNull();
  });
});
