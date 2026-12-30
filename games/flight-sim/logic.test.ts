import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { handle, type Help, type Stick } from './play/assist';
import { Flight, WEATHER } from './play/flight';
import { attitude, dragCurve, fly, G, landingGrade, landingScore, liftCurve, ringScore, stallSpeed, type Airframe, type Controls } from './logic';
import { getMission, Mission, MISSIONS } from './play/missions';
import { LIGHT } from './play/planes';

const DT = 1 / 60;
const air = { height: () => -1000, runway: () => false };
const calm = new Vector3();
const neutral: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.5, brake: 0, flaps: 0 };
const plane = (speed = 55, y = 500): Airframe => ({
  spec: LIGHT, spoilers: 0, pos: new Vector3(0, y, 0), vel: new Vector3(0, 0, speed), q: new Quaternion(), rate: { pitch: 0, yaw: 0, roll: 0 }, engine: 0.5, flaps: 0, trim: 0.03,
});
const run = (p: Airframe, c: Controls | ((p: Airframe, t: number) => Controls), seconds: number) => {
  let last = fly(p, typeof c === 'function' ? c(p, 0) : c, calm, 0, air, DT);
  for (let t = DT; t < seconds; t += DT) last = fly(p, typeof c === 'function' ? c(p, t) : c, calm, 0, air, DT);
  return last;
};

describe('the four forces', () => {
  it('lift grows with angle, then collapses past the stall', () => {
    expect(liftCurve(0.2, 0).cl).toBeGreaterThan(liftCurve(0.1, 0).cl);
    expect(liftCurve(0.45, 0).cl).toBeLessThan(liftCurve(LIGHT.stallAngle, 0).cl * 0.65);
    expect(liftCurve(0.45, 0).stall).toBe(1);
    expect(liftCurve(0.1, 0).stall).toBe(0);
  });
  it('flaps add lift and drag, and lower the stall speed', () => {
    expect(liftCurve(0.1, 1).cl).toBeGreaterThan(liftCurve(0.1, 0).cl);
    expect(dragCurve(0.5, 0.1, 1, 0)).toBeGreaterThan(dragCurve(0.5, 0.1, 0, 0));
    expect(stallSpeed(1)).toBeLessThan(stallSpeed(0));
    expect(stallSpeed(0) * 3.6).toBeGreaterThan(80);
    expect(stallSpeed(0) * 3.6).toBeLessThan(110);
  });
  it('a tight turn raises the stall speed', () => expect(stallSpeed(0, 2)).toBeCloseTo(stallSpeed(0) * Math.SQRT2, 5));
  it('drag at speed is less than full thrust, and above top speed it is more', () => {
    const p = plane(60);
    p.engine = 1;
    const a = fly(p, { ...neutral, throttle: 1 }, calm, 0, air, DT).air;
    expect(a.thrust).toBeGreaterThan(a.drag);
    const q = plane(100);
    q.engine = 1;
    const b = fly(q, { ...neutral, throttle: 1 }, calm, 0, air, DT).air;
    expect(b.drag).toBeGreaterThan(b.thrust);
  });
  it('without an engine it glides down and never gains energy', () => {
    const p = plane(50);
    p.engine = 0;
    const energy = () => p.pos.y * G + p.vel.lengthSq() / 2;
    const start = energy();
    run(p, { ...neutral, throttle: 0 }, 20);
    expect(p.pos.y).toBeLessThan(500);
    expect(p.pos.y).toBeGreaterThan(250);
    expect(energy()).toBeLessThan(start);
  });
  it('banking turns the plane towards the low wing', () => {
    const p = plane();
    run(p, (q) => ({ ...neutral, throttle: 0.7, roll: Math.max(-1, Math.min(1, (0.6 - attitude(q).bank) * 2)), pitch: 0.12 }), 6);
    expect(attitude(p).bank).toBeGreaterThan(0.4);
    expect(p.vel.x).toBeLessThan(-10); // right of +z is -x
  });
  it('holding the nose up at idle ends in a stall, and letting go recovers', () => {
    const p = plane(40, 1500);
    p.engine = 0;
    let stalled = 0;
    for (let i = 0; i < 60 * 14; i++) stalled = Math.max(stalled, fly(p, { ...neutral, throttle: 0, pitch: 1 }, calm, 0, air, DT).air.stall);
    expect(stalled).toBeGreaterThan(0.5);
    p.trim = 0.03;
    const after = run(p, (q) => ({ ...neutral, throttle: 1, pitch: -0.1, roll: Math.max(-1, Math.min(1, -attitude(q).bank * 2)) }), 10);
    expect(after.air.stall).toBeLessThan(0.05);
  });
  it('stays finite under wild inputs', () => {
    const p = plane();
    run(p, (_, t) => ({ pitch: Math.sin(t * 7), roll: Math.cos(t * 5), yaw: Math.sin(t * 3), throttle: 1, brake: 1, flaps: t % 2 > 1 ? 1 : 0 }), 30);
    for (const v of [...p.pos.toArray(), ...p.vel.toArray(), ...p.q.toArray()]) expect(Number.isFinite(v)).toBe(true);
    expect(p.vel.length()).toBeLessThan(160);
  });
});

describe('steady flying', () => {
  const hands: Stick = { x: 0, y: 0, yaw: 0, throttle: 0.6, brake: 0, flaps: 0 };
  it('levels out from a steep bank when the stick is released', () => {
    const p = plane();
    p.q.setFromAxisAngle(new Vector3(0, 0, 1), 1);
    const mem = { climb: 0 };
    let speed = 55;
    let alpha = 0;
    for (let i = 0; i < 60 * 12; i++) ({ airspeed: speed, alpha } = fly(p, handle(p, hands, { steady: true, landing: false }, mem, MISSIONS.islands!.to, false, speed, alpha, DT), calm, 0, air, DT).air);
    expect(Math.abs(attitude(p).bank)).toBeLessThan(0.05);
    expect(Math.abs(attitude(p).climb)).toBeLessThan(0.03);
  });
  it('will not let a full pull at idle stall the wing', () => {
    const p = plane(45, 1500);
    const mem = { climb: 0 };
    let speed = 45;
    let alpha = 0;
    let worst = 0;
    for (let i = 0; i < 60 * 25; i++) {
      const s = fly(p, handle(p, { ...hands, y: 1, throttle: 0 }, { steady: true, landing: false }, mem, MISSIONS.islands!.to, false, speed, alpha, DT), calm, 0, air, DT);
      speed = s.air.airspeed;
      alpha = s.air.alpha;
      worst = Math.max(worst, s.air.stall);
    }
    expect(worst).toBeLessThan(0.35);
  });
  it('passes the stick straight through when switched off', () => {
    const c = handle(plane(), { ...hands, x: 0.3, y: -0.2 }, { steady: false, landing: false }, { climb: 0 }, MISSIONS.islands!.to, false, 55, 0, DT);
    expect([c.roll, c.pitch]).toEqual([0.3, -0.2]);
  });
});

describe('scoring', () => {
  const field = { halfWidth: 15, aim: 150 };
  const best = { sink: 0.5, offset: 0, along: 150, skew: 0, bounces: 0 };
  it('gives 500 for a perfect landing and less for each fault', () => {
    expect(landingScore(best, field).total).toBe(500);
    for (const worse of [{ sink: 3 }, { offset: 9 }, { along: 420 }, { skew: 0.2 }, { bounces: 1 }]) expect(landingScore({ ...best, ...worse }, field).total).toBeLessThan(500);
    expect(landingScore({ sink: 9, offset: 40, along: 5000, skew: 2, bounces: 9 }, field).total).toBe(0);
  });
  it('names the landing', () => expect([500, 400, 300, 50].map(landingGrade)).toEqual(['Perfect landing', 'Smooth landing', 'Safe landing', 'Rough landing']));
  it('rings pay most in the middle and nothing outside', () => {
    expect(ringScore(0, 8) * 8).toBeGreaterThanOrEqual(500);
    expect(ringScore(0.95, 8)).toBeLessThan(ringScore(0.2, 8));
    expect(ringScore(1.01, 8)).toBe(0);
  });
});

const all: Help = { steady: true, landing: true };
const still: Stick = { x: 0, y: 0, yaw: 0, throttle: 0, brake: 1, flaps: 0 };
describe('endings', () => {
  it('a plane left alone ends when the fuel is gone', () => {
    const f = new Flight(getMission('islands'), { difficulty: 'easy', seed: 1 });
    for (let i = 0; i < 602 * 20 && !f.over; i++) f.step(1 / 20, still, all);
    expect(f.over?.type).toBe('lost');
  }, 30_000);
  it('diving into the sea ends the flight', () => {
    const f = new Flight(getMission('storm'), { difficulty: 'easy', seed: 1 });
    while (!f.over && f.time < 60) f.step(DT, { ...still, y: -1, throttle: 1, brake: 0 }, { steady: false, landing: false });
    expect(f.over?.type).toBe('splash');
  });
  it('hitting an obstacle ends the flight', () => {
    const m = getMission('islands');
    const r = m.from!;
    const f = new Flight(m, { difficulty: 'easy', seed: 1 }, [{ x: r.x, z: r.z, y: r.y, r: 4, h: 10 }]);
    while (!f.over && f.time < 60) f.step(DT, { ...still, throttle: 1, brake: 0 }, all);
    expect(f.over?.type).toBe('crash');
  });
  it('leaving the map warns first, then ends', () => {
    const f = new Flight(getMission('storm'), { difficulty: 'easy', seed: 1 });
    f.plane.pos.set(-6100, 500, 0);
    f.plane.vel.set(-55, 0, 0);
    f.plane.q.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
    f.step(DT, { ...still, throttle: 0.6 }, all);
    expect(f.outside).toBeGreaterThan(0);
    expect(f.over).toBeNull();
    while (!f.over && f.time < 40) f.step(DT, { ...still, throttle: 0.6 }, all);
    expect(f.over?.type).toBe('lost');
  });
  it('a missed ring is lost and the flight goes on', () => {
    const m = getMission('storm');
    const f = new Flight(m, { difficulty: 'easy', seed: 1 });
    f.plane.pos.y += 200;
    while (f.ring === 0 && f.time < 60) f.step(DT, { ...still, throttle: 0.6, brake: 0 }, { steady: true, landing: false });
    expect(f.results[0]).toBe(0);
    expect(f.over).toBeNull();
  });
  it('practice never ends', () => {
    const f = new Flight(getMission('storm'), { difficulty: 'easy', seed: 1, practice: true });
    for (let i = 0; i < 60 * 30; i++) f.step(DT, { ...still, y: -1, throttle: 1 }, { steady: false, landing: false });
    expect(f.over).toBeNull();
  });
  it('the same seed gives the same weather, and rougher levels blow harder', () => {
    const fly2 = () => { const f = new Flight(getMission('storm'), { difficulty: 'hard', seed: 4 }); for (let i = 0; i < 300; i++) f.step(DT, { ...still, throttle: 0.6 }, all); return f.plane.pos.toArray(); };
    expect(fly2()).toEqual(fly2());
    expect(WEATHER.hard.wind).toBeGreaterThan(WEATHER.easy.wind);
    expect(Mission.on(MISSIONS.islands!.to, MISSIONS.islands!.to.x, MISSIONS.islands!.to.z)).toEqual({ along: 450, offset: 0 });
  });
});
