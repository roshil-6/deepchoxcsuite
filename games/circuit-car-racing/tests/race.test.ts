import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type Rapier } from '@/sdk/physics';
import { createRng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { BotDriver } from '../ai';
import { assist } from '../play/assist';
import { type Controls } from '../logic';
import { Race, type RaceEvent } from '../play/race';
import { CIRCUITS, FRAMES, getCircuit } from '../play/track';

const DT = 1 / 60;
const idle: Controls = { steer: 0, throttle: 0, brake: 0 };
let R: Rapier;
beforeAll(async () => { R = await loadPhysics(); });

function botRace(id: string, difficulty: Difficulty) {
  const track = getCircuit(id);
  const race = new Race(R, track, { bots: 5, difficulty, seed: 5 });
  race.cars[0]!.bot = new BotDriver(track, difficulty, createRng(99));
  let resets = 0;
  let worst = 0;
  for (let i = 0; i < 60 * 260 && race.cars.some((c) => c.progress.finish === null); i++) {
    for (const e of race.step(DT, idle)) if (e.type === 'reset') resets++;
    for (const c of race.cars) worst = Math.max(worst, Math.abs(c.offset));
  }
  const out = {
    finishes: race.cars.map((c) => c.progress.finish ?? Infinity), resets, worst, wall: track.wall,
    best: Math.min(...race.cars.flatMap((c) => c.progress.lapTimes)),
  };
  race.free();
  return out;
}

describe('whole races', () => {
  for (const id of Object.keys(CIRCUITS))
    it(`${id}: every bot finishes, inside the walls, and harder bots are faster`, () => {
      const [easy, medium, hard] = (['easy', 'medium', 'hard'] as const).map((d) => botRace(id, d)) as [ReturnType<typeof botRace>, ReturnType<typeof botRace>, ReturnType<typeof botRace>];
      for (const r of [easy, medium, hard]) {
        expect(Math.max(...r.finishes)).toBeLessThan(260);
        expect(r.worst).toBeLessThan(r.wall + 0.3);
        expect(r.resets).toBeLessThanOrEqual(2);
      }
      const win = (r: typeof easy) => Math.min(...r.finishes);
      expect(win(medium)).toBeLessThan(win(easy) * 0.95);
      expect(win(hard)).toBeLessThan(win(medium) * 0.97);
    }, 30_000);
});

/** A plain keyboard player: full left, full right or nothing, and pedals flat or off. */
function keyboard(race: Race): Controls {
  const c = race.cars[0]!;
  const { track } = race;
  const reach = 7 + c.forward * 0.42;
  const s = c.s + reach / track.step;
  const aim = track.at(s, track.line[Math.floor(((s % FRAMES) + FRAMES) % FRAMES)]! * 0.7);
  const a = Math.atan2(aim.x - c.x, aim.z - c.z) - c.heading;
  const turn = -Math.atan2(Math.sin(a), Math.cos(a));
  const limit = track.limit[Math.floor((c.s + (4 + c.forward * 0.3) / track.step) % FRAMES)]! * 0.86;
  return { steer: Math.abs(turn) < 0.035 ? 0 : Math.sign(turn), throttle: c.forward < limit ? 1 : 0, brake: c.forward > limit + 2 ? 1 : 0 };
}

describe('a player', () => {
  it('can finish with on-off keys and beat the easy bots', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 5, difficulty: 'easy', seed: 11 });
    for (let i = 0; i < 60 * 260 && !race.over; i++) race.step(DT, keyboard(race));
    expect(race.over).toMatchObject({ outcome: 'win' });
    expect(race.cars[0]!.damage).toBeLessThan(0.5);
    race.free();
  });
  it('loses by not driving, 45 seconds after the winner', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 3, difficulty: 'hard', seed: 2 });
    for (let i = 0; i < 60 * 260 && !race.over; i++) race.step(DT, idle);
    expect(race.over).toEqual({ outcome: 'lose', time: null });
    const first = Math.min(...race.cars.map((c) => c.progress.finish ?? Infinity));
    expect(race.time - first).toBeCloseTo(45, 0);
    race.free();
  }, 20_000);
});

describe('starts, contact and resets', () => {
  const events = (race: Race, seconds: number, input: () => Controls & { reset?: boolean }) => {
    const out: RaceEvent[] = [];
    for (let i = 0; i < seconds * 60; i++) out.push(...race.step(DT, input()));
    return out;
  };
  it('lights five lamps, then goes, and holds the cars until then', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 1, difficulty: 'easy', seed: 1 });
    const go: Controls = { steer: 0, throttle: 1, brake: 0 };
    const seen = events(race, 3.9, () => go);
    expect(seen.filter((e) => e.type === 'light').map((e) => e.power)).toEqual([1, 2, 3, 4, 5]);
    expect(Math.abs(race.cars[0]!.forward)).toBeLessThan(0.1);
    expect(events(race, 2, () => go).filter((e) => e.type === 'go')).toHaveLength(1);
    expect(race.cars[0]!.forward).toBeGreaterThan(8);
    race.free();
  });
  it('damages a car that hits the wall and keeps it on the circuit', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 0, difficulty: 'easy', seed: 1, practice: true });
    const hits = events(race, 9, () => ({ steer: race.time > 4 ? 1 : 0, throttle: 1, brake: 0 })).filter((e) => e.type === 'hit');
    expect(Math.max(...hits.map((h) => h.power))).toBeGreaterThan(4);
    expect(race.cars[0]!.damage).toBeGreaterThan(0);
    expect(Math.abs(race.cars[0]!.offset)).toBeLessThan(race.track.wall);
    race.free();
  });
  it('resets to the centre line facing forward, with a time cost', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 0, difficulty: 'easy', seed: 1, practice: true });
    events(race, 4, () => ({ steer: 0.4, throttle: 1, brake: 0 }));
    const passed = race.cars[0]!.progress.passed;
    race.step(DT, { ...idle, reset: true });
    const c = race.cars[0]!;
    expect(Math.abs(c.offset)).toBeLessThan(0.3);
    expect(Math.cos(c.heading - race.track.at(c.s).heading)).toBeGreaterThan(0.99);
    expect(c.progress.passed).toBe(passed);
    events(race, 1, () => ({ steer: 0, throttle: 1, brake: 0 }));
    expect(Math.abs(c.forward)).toBeLessThan(0.1);
    events(race, 2, () => ({ steer: 0, throttle: 1, brake: 0 }));
    expect(c.forward).toBeGreaterThan(3);
    race.free();
  });
  it('pushes two cars apart instead of through each other', () => {
    const race = new Race(R, getCircuit('lakeside'), { bots: 1, difficulty: 'easy', seed: 1, practice: true });
    // The rival is parked in front, and the player drives straight into it.
    race.cars[1]!.bot!.drive = () => idle;
    let least = Infinity;
    for (let i = 0; i < 300; i++) {
      race.step(DT, { steer: 0, throttle: 1, brake: 0 });
      const [a, b] = race.cars as [Race['cars'][0], Race['cars'][0]];
      least = Math.min(least, Math.hypot(a.x - b.x, a.z - b.z));
    }
    expect(least).toBeGreaterThan(1.6);
    race.free();
  });
  it('replays exactly from the same seed', () => {
    const run = () => {
      const race = new Race(R, getCircuit('ridge'), { bots: 5, difficulty: 'medium', seed: 8 });
      for (let i = 0; i < 1500; i++) race.step(DT, keyboard(race));
      const out = race.cars.map((c) => [c.x, c.z, c.heading]);
      race.free();
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe('driving help', () => {
  const lap = async (id: string, help: { steer: boolean; brake: boolean }, steer: (t: number) => number = () => 0) => {
    const track = getCircuit(id);
    const race = new Race(await loadPhysics(), track, { bots: 0, difficulty: 'easy', seed: 5, laps: 1 });
    let hits = 0;
    let off = 0;
    for (let i = 0; i < 60 * 150 && race.cars[0]!.progress.finish === null; i++) {
      const c = race.cars[0]!;
      for (const e of race.step(1 / 60, assist(track, c, { steer: steer(race.time), throttle: 1, brake: 0 }, help))) if (e.type === 'hit') hits++;
      if (Math.abs(c.offset) > track.def.halfWidth + 1.5) off++;
    }
    const time = race.cars[0]!.progress.finish;
    race.free();
    return { time, hits, off };
  };
  for (const id of ['lakeside', 'harbour', 'ridge'])
    it(`${id}: holding only Go gets round cleanly with both helps on`, async () => {
      const r = await lap(id, { steer: true, brake: true });
      expect(r.time).not.toBeNull();
      expect(r.hits).toBe(0);
      expect(r.off).toBe(0);
    }, 60_000);
  it('survives a player who weaves', async () => {
    const r = await lap('lakeside', { steer: true, brake: true }, (t) => (t % 2 < 0.5 ? 0.6 : t % 2 > 1.4 ? -0.6 : 0));
    expect(r.time).not.toBeNull();
  }, 60_000);
  it('changes nothing when switched off', () => {
    const track = getCircuit('lakeside');
    const c = { ...track.at(200), forward: 60, side: 0, s: 200, offset: 3 };
    const want = { steer: 0.4, throttle: 1, brake: 0 };
    expect(assist(track, c, want, { steer: false, brake: false })).toEqual(want);
  });
  it('lifts and brakes only when a corner is near', () => {
    const track = getCircuit('lakeside');
    const slow = track.limit.indexOf(Math.min(...track.limit));
    const at = (s: number, forward: number) => assist(track, { ...track.at(s), forward, side: 0, s, offset: 0 }, { steer: 0, throttle: 1, brake: 0 }, { steer: false, brake: true });
    expect(at(slow, 60).brake).toBeGreaterThan(0.5);
    expect(at(slow, 60).throttle).toBe(0);
    expect(at(slow, 12).throttle).toBe(1);
  });
});
