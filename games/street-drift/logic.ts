import { clamp, smoothstep } from '@/sdk/math';

/** Pure rules. No physics engine, no rendering, no clock. */

export const COUNTDOWN = 3.4;
/** Seconds in a round. */
export const ROUND = 75;
export const G = 9.81;

export const CAR = {
  mass: 1180,
  inertia: 1750,
  /** Distance from the centre of mass to each axle. */
  front: 1.32,
  rear: 1.28,
  halfWidth: 0.97,
  halfLength: 2.25,
  power: 290_000,
  maxDrive: 11_500,
  drag: 1.5,
  roll: 170,
  grip: 1.22,
  /** Steering lock is far wider than on a race car, so the front wheels can point into a slide. */
  lock: 0.98,
  /** How far the stick turns the wheels from where they would roll freely. */
  reach: 0.6,
} as const;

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
  handbrake: boolean;
}
export interface Forces {
  forward: number;
  side: number;
  /** Rightward turning moment. */
  moment: number;
  wheelAngle: number;
  /** 0..1, how hard the rear tyres are sliding. Drives smoke, marks and squeal. */
  slide: number;
}

/** Grip rises to a peak near 9 degrees of slip and falls away only a little, so a slide can be held. */
export const tyreCurve = (slip: number) => Math.sin(1.35 * Math.atan(8.5 * slip));

/** Angle at which the front wheels would roll freely, without pushing the car either way. */
export const freeAngle = (m: Motion) => Math.atan2(m.side + CAR.front * m.yaw, Math.max(Math.abs(m.forward), 0.8));

/** The steering's own pull: at speed the wheels swing most of the way towards the free angle. */
export function wheelFor(steer: number, m: Motion): number {
  const caster = 0.85 * smoothstep(3, 8, m.forward);
  return clamp(clamp(steer, -1, 1) * CAR.reach + freeAngle(m) * caster, -CAR.lock, CAR.lock);
}

/** How a car behaves once its tail is out. Accelerations are shares of grip, angles are degrees. */
export const SLIDE = {
  /** The slide rules fade in between these angles. */
  from: 7, to: 15,
  /** Inward pull with the stick centred, and what full stick adds or takes away. */
  pull: 0.48, swing: 0.4,
  /** Angle the car settles at: a base for power, plus the stick, plus the handbrake. */
  power: 21, stick: 32, brake: 16, most: 64,
} as const;

/** Share of grip pulling a sliding car into its corner. `into` is the stick, 1 full into the corner. */
export const slidePull = (into: number) => SLIDE.pull + SLIDE.swing * clamp(into, -1, 1);

/**
 * A slide, seen from the car's path: the stick into the corner tightens the line and deepens the angle,
 * away from it opens the line and straightens the car. Power keeps it going, angle costs speed.
 */
function slideForces(m: Motion, c: Controls, grip01: number, slope: number): { forward: number; side: number; moment: number } {
  const v = Math.max(3, Math.hypot(m.forward, m.side));
  const beta = Math.atan2(m.side, m.forward);
  const way = Math.sign(beta) || 1;
  const deep = Math.abs(beta) / (Math.PI / 180);
  const throttle = c.handbrake ? 0 : clamp(c.throttle, 0, 1);
  const into = -clamp(c.steer, -1, 1) * way;
  const g = CAR.grip * grip01 * G;
  const inward = slidePull(into) * g * clamp(v / 7, 0.3, 1);
  const push = throttle * Math.min(0.78 * g, (CAR.power * 0.72) / CAR.mass / v);
  const scrub = (0.07 + 0.3 * Math.min(1.4, deep / 50) + 0.65 * clamp(c.brake, 0, 1) + (c.handbrake ? 0.34 : 0)) * g;
  const along = push - scrub - (CAR.drag / CAR.mass) * v * v - G * slope * Math.cos(beta);
  // Along the path and to its right, turned into the car's own frame.
  const [ux, us] = [m.forward / v, m.side / v];
  const across = -way * inward;
  const rest = SLIDE.power * throttle + SLIDE.stick * into + (c.handbrake ? SLIDE.brake : 0);
  const want = (way * clamp(rest, -14, SLIDE.most) * Math.PI) / 180;
  const yaw = across / v - 3.4 * (want - beta);
  return {
    forward: CAR.mass * (along * ux - across * us),
    side: CAR.mass * (along * us + across * ux),
    moment: CAR.inertia * clamp((yaw - m.yaw) * 9, -16, 16),
  };
}

export function carForces(m: Motion, c: Controls, grip01: number, slope: number, dt: number): Forces {
  const speed = Math.hypot(m.forward, m.side);
  const grip = CAR.grip * grip01;
  const weight = CAR.mass * G;
  const wheelbase = CAR.front + CAR.rear;
  const throttle = c.handbrake ? 0 : clamp(c.throttle, 0, 1);
  const brake = clamp(c.brake, 0, 1);
  const shift = clamp(brake * 0.1 - throttle * 0.05, -0.05, 0.1);
  const loadF = weight * (CAR.rear / wheelbase + shift);
  const loadR = weight - loadF;

  const wheelAngle = wheelFor(c.steer, m);
  const vf = Math.max(Math.abs(m.forward), 0.8);
  const frontSide = m.side + CAR.front * m.yaw;
  const rearSide = m.side - CAR.rear * m.yaw;
  const dir = m.forward < -0.5 ? -1 : 1;
  const rolling01 = clamp(Math.abs(m.forward), 0, 1);
  const frontSlip = Math.atan2(frontSide, vf) - wheelAngle * dir * rolling01;
  const rearSlip = Math.atan2(rearSide, vf);

  const limitF = grip * loadF;
  const limitR = grip * loadR;
  let fy = -tyreCurve(frontSlip) * limitF;
  // Well past its limit the tail skates, so a deep slide does not have to be a tight corner.
  let ry = -tyreCurve(rearSlip) * limitR * (1 - 0.35 * smoothstep(0.15, 0.6, Math.abs(rearSlip)));
  const capF = ((CAR.mass / 2) * Math.abs(frontSide - vf * Math.tan(wheelAngle) * dir * rolling01)) / dt;
  const capR = ((CAR.mass / 2) * Math.abs(rearSide)) / dt;
  fy = clamp(fy, -capF * 0.55, capF * 0.55);
  ry = clamp(ry, -capR * 0.55, capR * 0.55);

  let drive = Math.min(CAR.maxDrive, CAR.power / Math.max(m.forward, 8)) * throttle;
  let stop = 0;
  if (brake > 0) {
    if (m.forward > 0.6) stop = brake * 0.8 * grip * weight;
    else if (throttle === 0) drive = -4200 * brake * clamp(1 + (m.forward + 0.6) / 8, 0, 1); // reverse gear
  }
  let frontStop = Math.min(stop * 0.65, limitF);
  let rx = drive - Math.min(stop * 0.35, limitR) * Math.sign(m.forward);
  if (c.handbrake) {
    // Locked wheels drag straight back against the slide and hold nothing sideways.
    const v = Math.hypot(m.forward, rearSide);
    const k = v < 0.2 ? 0 : (limitR * 0.82) / v;
    rx = -m.forward * k;
    ry = -rearSide * k;
  }
  // One grip limit per axle: spinning the rear wheels spends grip that would have held the tail.
  const asked = Math.hypot(rx, ry);
  const over = asked / limitR;
  if (over > 1) { rx /= over; ry /= over; }
  frontStop = Math.min(frontStop, Math.sqrt(Math.max(0, limitF ** 2 - fy ** 2) + (limitF * 0.35) ** 2));

  const hold = (CAR.mass * Math.abs(m.forward)) / dt;
  if (stop > 0 || c.handbrake) rx = clamp(rx, -hold * 0.5, hold);
  const air = CAR.drag * m.forward * Math.abs(m.forward);
  const roll = CAR.roll * clamp(m.forward / 2, -1, 1);
  const f: Forces = {
    forward: rx - air - roll - Math.min(frontStop, hold * 0.5) * Math.sign(m.forward) - fy * Math.sin(wheelAngle) - CAR.mass * G * slope,
    side: fy * Math.cos(wheelAngle) + ry,
    moment: CAR.front * fy * Math.cos(wheelAngle) - CAR.rear * ry - m.yaw * 1500,
    wheelAngle,
    slide: speed < 2.5 ? (throttle > 0.5 && over > 1.1 ? 0.35 : 0) : clamp(Math.max((Math.abs(rearSlip) - 0.12) / 0.3, (over - 1.3) * 0.5, c.handbrake ? 0.7 : 0), 0, 1),
  };
  const deep = Math.abs(Math.atan2(m.side, m.forward)) * (180 / Math.PI);
  const k = smoothstep(SLIDE.from, SLIDE.to, deep) * smoothstep(5, 7.5, speed) * (1 - smoothstep(95, 115, deep));
  if (k > 0) {
    const s = slideForces(m, c, grip01, slope);
    for (const key of ['forward', 'side', 'moment'] as const) f[key] += (s[key] - f[key]) * k;
  }
  return f;
}

/** Degrees between where the car points and where it goes. Positive when the nose points left of the path. */
export function slipAngle(m: Pick<Motion, 'forward' | 'side'>): number {
  return Math.hypot(m.forward, m.side) < 3 ? 0 : (Math.atan2(m.side, m.forward) * 180) / Math.PI;
}

/* ---- Scoring ---- */

export const SCORE = {
  /** Degrees where a slide starts to count, where it pays in full, and where the car has spun. */
  least: 12, full: 42, spin: 100,
  /** Slowest speed that counts and the speed that pays in full, m/s. */
  slow: 6, fast: 20,
  /** Points a second at full angle and full speed, before the multiplier. */
  rate: 400,
  clip: 750,
  most: 5,
  /** Seconds of driving straight before a combo is banked. */
  hold: 1.6,
  /** Knocks softer than this, in m/s, do not break a combo. */
  tap: 1.2,
} as const;

export interface Combo {
  /** Safe points. */
  banked: number;
  /** Points of the open combo, lost on a wall. */
  open: number;
  /** Builds with time spent sliding, changes of direction and clips. One whole step per multiplier. */
  heat: number;
  /** Seconds since the car last slid. */
  idle: number;
  drifting: boolean;
  /** Side of the last slide, -1 or 1. */
  way: number;
  slideTime: number;
  best: number; longest: number; steepest: number; clips: number; lost: number;
}
export const newCombo = (): Combo => ({ banked: 0, open: 0, heat: 0, idle: 0, drifting: false, way: 0, slideTime: 0, best: 0, longest: 0, steepest: 0, clips: 0, lost: 0 });
export const multiplier = (c: Combo) => Math.min(SCORE.most, 1 + Math.floor(c.heat));

/** Points a second for a slide, before the multiplier. */
export function driftRate(angle: number, speed: number): number {
  const a = Math.abs(angle);
  if (a < SCORE.least || a > SCORE.spin || speed < SCORE.slow) return 0;
  const steep = 0.25 + 0.75 * clamp((a - SCORE.least) / (SCORE.full - SCORE.least), 0, 1);
  return SCORE.rate * steep * clamp(0.3 + (0.7 * (speed - SCORE.slow)) / (SCORE.fast - SCORE.slow), 0.3, 1.25);
}

export type ComboEvent = { type: 'banked' | 'lost' | 'level' | 'switch' | 'clip'; points: number };

export function bank(c: Combo): ComboEvent[] {
  const points = Math.round(c.open);
  c.banked += points;
  c.best = Math.max(c.best, points);
  c.open = c.heat = c.way = 0;
  return points > 0 ? [{ type: 'banked', points }] : [];
}
/** A wall or a spin: the open points and the multiplier are gone. Banked points are safe. */
export function drop(c: Combo): ComboEvent[] {
  const points = Math.round(c.open);
  c.open = c.heat = c.way = c.slideTime = c.idle = 0;
  c.drifting = false;
  if (points <= 0) return [];
  c.lost++;
  return [{ type: 'lost', points }];
}

/** One step of a car's combo. `counts` is false while the rear wheels are off the road. */
export function stepCombo(c: Combo, angle: number, speed: number, counts: boolean, dt: number): ComboEvent[] {
  if (Math.abs(angle) > SCORE.spin && speed > 3) return drop(c);
  const out: ComboEvent[] = [];
  const rate = counts ? driftRate(angle, speed) : 0;
  const level = multiplier(c);
  c.drifting = rate > 0;
  if (rate > 0) {
    const way = Math.sign(angle);
    if (c.way && way !== c.way) { c.heat += 0.5; out.push({ type: 'switch', points: 0 }); }
    c.way = way;
    c.idle = 0;
    c.heat += dt * 0.32;
    c.slideTime += dt;
    c.longest = Math.max(c.longest, c.slideTime);
    c.steepest = Math.max(c.steepest, Math.abs(angle));
    c.open += rate * multiplier(c) * dt;
  } else {
    c.slideTime = 0;
    if (c.open > 0 && (c.idle += dt) >= SCORE.hold) out.push(...bank(c));
  }
  if (multiplier(c) > level) out.push({ type: 'level', points: multiplier(c) });
  return out;
}
/** Sliding through a painted clip zone. */
export function clip(c: Combo): ComboEvent[] {
  if (!c.drifting) return [];
  const points = SCORE.clip * multiplier(c);
  c.open += points;
  c.heat += 0.5;
  c.clips++;
  return [{ type: 'clip', points }];
}

export interface Verdict { outcome: 'win' | 'lose' | 'draw'; score: number }
/** Decides a round for the player, who is always the first car. */
export function verdict(scores: readonly number[]): Verdict {
  const score = scores[0]!;
  const best = Math.max(...scores);
  if (score < best) return { outcome: 'lose', score };
  return { outcome: scores.filter((s) => s === best).length > 1 ? 'draw' : 'win', score };
}
