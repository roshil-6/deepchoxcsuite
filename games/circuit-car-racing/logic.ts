export * from '@/sdk/race';
import { loopDelta } from '@/sdk/circuit';
import { clamp } from '@/sdk/math';

export { loopDelta };

/** Pure rules. No physics engine, no rendering, no clock. */

export const LAPS = 3;
export const GATES = 8;
export const COUNTDOWN = 4;
export const G = 9.81;

export const CAR = {
  mass: 1180,
  inertia: 1900,
  /** Distance from the centre of mass to each axle. */
  front: 1.32,
  rear: 1.28,
  halfWidth: 0.95,
  halfLength: 2.2,
  power: 345_000,
  maxDrive: 10_500,
  drag: 1.25,
  roll: 190,
  downforce: 1.5,
  grip: 1.42,
  maxSteer: 0.52,
} as const;

export type Surface = 'road' | 'kerb' | 'grass';

/** Fraction of dry-tarmac grip. `wet` is 0 for dry and 1 for standing water. */
export function surfaceGrip(surface: Surface, wet: number): number {
  const base = surface === 'road' ? 1 : surface === 'kerb' ? 0.93 : 0.56;
  return base * (1 - 0.3 * clamp(wet, 0, 1));
}

/** Simplified Pacejka curve: grip rises to a peak near 8 degrees of slip, then falls away. */
export function tyreCurve(slip: number): number {
  return Math.sin(1.5 * Math.atan(9.5 * slip));
}

export interface Motion {
  /** Forward and rightward speed in m/s, and rightward yaw rate in rad/s, in the car's own frame. */
  forward: number;
  side: number;
  yaw: number;
}
export interface Controls {
  /** -1 left to 1 right. */
  steer: number;
  throttle: number;
  brake: number;
}
export interface Conditions {
  grip: number;
  /** 0..1 slipstream strength. */
  draft: number;
  damage: number;
  /** Uphill slope as rise over run. */
  slope: number;
  grass: boolean;
}
export interface Forces {
  forward: number;
  side: number;
  /** Rightward turning moment. */
  moment: number;
  frontSlip: number;
  rearSlip: number;
  /** 0..1, how far the tyres are past their limit. Drives smoke, marks and squeal. */
  scrub: number;
  wheelAngle: number;
}

/** Most a car can usefully turn its wheels at this speed: enough to reach the tyre peak, not far beyond. */
export function steerLimit(speed: number, grip: number): number {
  const v = Math.max(speed, 4);
  const wheelbase = CAR.front + CAR.rear;
  return Math.min(CAR.maxSteer, 0.105 + (wheelbase * CAR.grip * grip * G) / (v * v));
}

export function carForces(m: Motion, c: Controls, k: Conditions, dt: number): Forces {
  const speed = Math.hypot(m.forward, m.side);
  const grip = CAR.grip * k.grip * (1 - 0.16 * k.damage);
  const down = CAR.downforce * m.forward * m.forward;
  const weight = CAR.mass * G + down;
  const wheelbase = CAR.front + CAR.rear;

  const throttle = clamp(c.throttle, 0, 1);
  const brake = clamp(c.brake, 0, 1);
  // Braking moves weight onto the front tyres, power moves it back.
  const shift = clamp(brake * 0.1 - throttle * 0.05, -0.05, 0.1);
  const loadF = weight * (CAR.rear / wheelbase + shift);
  const loadR = weight - loadF;

  // A bent car pulls to one side.
  const wheelAngle = clamp(c.steer, -1, 1) * steerLimit(speed, k.grip) + k.damage * 0.012;
  const vf = Math.max(Math.abs(m.forward), 0.5);
  const frontSide = m.side + CAR.front * m.yaw;
  const rearSide = m.side - CAR.rear * m.yaw;
  const dir = m.forward < -0.5 ? -1 : 1;
  // Turned wheels do nothing to a car that is not rolling.
  const rolling01 = clamp(Math.abs(m.forward), 0, 1);
  const frontSlip = Math.atan2(frontSide, vf) - wheelAngle * dir * rolling01;
  const rearSlip = Math.atan2(rearSide, vf);

  let drive = 0;
  if (throttle > 0) drive = Math.min(CAR.maxDrive, CAR.power / Math.max(m.forward, 8)) * throttle * (1 - 0.35 * k.damage);
  let stop = 0;
  if (brake > 0) {
    if (m.forward > 0.6) stop = brake * 0.94 * grip * weight;
    else if (throttle === 0) drive = -4200 * brake * clamp(1 + (m.forward + 0.6) / 9, 0, 1); // reverse gear
  }

  // Traction control: leave the rear tyres some sideways grip while they are sliding.
  const rearLimit = grip * 1.06 * loadR;
  const allowed = rearLimit * Math.sqrt(Math.max(0.12, 1 - tyreCurve(Math.min(0.17, Math.abs(rearSlip))) ** 2 * 0.86));
  const rearDrive = clamp(drive, -allowed, allowed);
  const frontStop = stop * 0.6;
  const rearStop = Math.min(stop * 0.4, allowed);

  // Friction circle: what goes into braking or drive is not available for turning.
  const left = (limit: number, used: number) => limit * Math.sqrt(Math.max(0.1, 1 - Math.min(1, used / limit) ** 2));
  let fy = -tyreCurve(frontSlip) * left(grip * loadF, frontStop * 0.92);
  let ry = -tyreCurve(rearSlip) * left(rearLimit, Math.max(Math.abs(rearDrive), rearStop) * 0.92);
  // At walking pace the curve is too stiff for one time step, so never push past rest.
  const capF = ((CAR.mass / 2) * Math.abs(frontSide - vf * Math.tan(wheelAngle) * dir * rolling01)) / dt;
  const capR = ((CAR.mass / 2) * Math.abs(rearSide)) / dt;
  fy = clamp(fy, -capF * 0.55, capF * 0.55);
  ry = clamp(ry, -capR * 0.55, capR * 0.55);

  const air = CAR.drag * (1 - 0.48 * k.draft) * m.forward * Math.abs(m.forward);
  const rolling = (CAR.roll + (k.grass ? 1500 : 0)) * clamp(m.forward / 2, -1, 1);
  const stopping = Math.min(frontStop + rearStop, (CAR.mass * Math.abs(m.forward)) / dt) * Math.sign(m.forward);
  const forward = rearDrive - air - rolling - stopping - fy * Math.sin(wheelAngle) - CAR.mass * G * k.slope;

  // Stability control: resists turning faster than the tyres can carry, so a slide can be caught.
  const reachable = (grip * G * 1.15) / Math.max(speed, 6);
  const asked = clamp((m.forward * Math.tan(wheelAngle)) / wheelbase, -reachable, reachable);
  const excess = m.yaw - asked;
  const assist = speed < 5 ? 0 : -Math.sign(excess) * Math.min(11_000, Math.max(0, Math.abs(excess) - 0.1) * 15_000) * k.grip;

  const over = Math.max(Math.abs(frontSlip), Math.abs(rearSlip));
  const lock = Math.abs(rearDrive) >= allowed * 0.99 && Math.abs(drive) > allowed * 1.05 ? 0.35 : 0;
  return {
    forward,
    side: fy * Math.cos(wheelAngle) + ry,
    moment: CAR.front * fy * Math.cos(wheelAngle) - CAR.rear * ry + assist,
    frontSlip,
    rearSlip,
    scrub: speed < 3 ? 0 : clamp((over - 0.13) / 0.2, 0, 1) || lock,
    wheelAngle,
  };
}

export interface Pose {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/** 0..1 tow from one car ahead: strongest a car length back, gone by 26 m or 2.4 m to the side. */
export function slipstream(me: Pose, ahead: Pose): number {
  const dx = ahead.x - me.x;
  const dz = ahead.z - me.z;
  const sin = Math.sin(ahead.heading);
  const cos = Math.cos(ahead.heading);
  const gap = dx * sin + dz * cos - CAR.halfLength * 2;
  const side = Math.abs(-dx * cos + dz * sin);
  if (gap < -0.5 || gap > 26 || side > 2.4) return 0;
  if (Math.cos(me.heading - ahead.heading) < 0.8) return 0;
  const speed = clamp((Math.min(me.speed, ahead.speed) - 14) / 18, 0, 1);
  return (1 - Math.max(0, gap) / 26) * (1 - side / 2.4) ** 0.5 * speed;
}

/** Damage from one knock, by the change of speed in m/s. Light contact is free. */
export function impactDamage(dv: number): number {
  return dv < 3.5 ? 0 : Math.min(0.45, (dv - 3.5) * 0.028);
}
export const HARD_HIT = 5;
export const addDamage = (now: number, dv: number) => Math.min(1, now + impactDamage(dv));
/** A lap with no hard hit repairs a quarter of the car. */
export const repair = (now: number, clean: boolean) => (clean ? Math.max(0, now - 0.25) : now);

export interface Progress {
  /** Next checkpoint that will count. Gate 0 is the start line. */
  next: number;
  /** Laps completed. -1 until the car first crosses the start line from the grid. */
  lap: number;
  passed: number;
  lapStart: number;
  lapTimes: number[];
  finish: number | null;
}
export const newProgress = (): Progress => ({ next: 0, lap: -1, passed: 0, lapStart: 0, lapTimes: [], finish: null });

/**
 * Advances checkpoint state for a move from `from` to `to` on a circuit of length `n`.
 * Only a forward crossing of the expected gate counts, so cutting or reversing earns nothing.
 * Returns true when a lap is completed.
 */
export function advance(p: Progress, from: number, to: number, n: number, time: number, dt: number, laps = LAPS): boolean {
  if (p.finish !== null) return false;
  const move = loopDelta(from, to, n);
  if (move <= 0) return false;
  const gate = (p.next * n) / GATES;
  const reach = loopDelta(from, gate, n);
  if (reach < 0 || reach > move) return false;
  // Time of the crossing inside this step, so results are finer than one frame.
  const at = time - dt * (1 - reach / move);
  const line = p.next === 0;
  p.next = (p.next + 1) % GATES;
  p.passed++;
  if (!line) return false;
  p.lap++;
  if (p.lap === 0) {
    p.lapStart = 0; // the first lap is timed from the green light
    return false;
  }
  p.lapTimes.push(at - p.lapStart);
  p.lapStart = at;
  if (p.lap >= laps) p.finish = at;
  return true;
}

/** Distance in gates, used for race order. */
export function raceDistance(p: Progress, s: number, n: number): number {
  const size = n / GATES;
  const last = ((p.next - 1 + GATES) % GATES) * size;
  return p.passed + clamp(loopDelta(last, s, n) / size, -0.99, 0.999);
}
