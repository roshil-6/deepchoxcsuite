import { Quaternion, Vector3 } from 'three';
import { clamp, smoothstep } from '@/sdk/math';
import { LIGHT, type PlaneSpec } from './play/planes';

/** Pure flight rules: forces, wheels and scoring. No rendering and no clock. */

export const G = 9.81;
export const FUEL_SECONDS = 600;
export const HARD_TOUCH = 5;

export interface Controls {
  /** Nose up. */
  pitch: number;
  /** Right wing down. */
  roll: number;
  /** Nose right. */
  yaw: number;
  throttle: number;
  brake: number;
  /** 0 up, 1 fully down. */
  flaps: number;
}
export interface Airframe {
  spec: PlaneSpec;
  pos: Vector3;
  vel: Vector3;
  q: Quaternion;
  /** Turning rates in rad/s: nose up, nose right, roll right. */
  rate: { pitch: number; yaw: number; roll: number };
  /** Engine output follows the lever with a delay. */
  engine: number;
  flaps: number;
  trim: number;
  /** Panels that dump lift after a jet lands, 0..1. */
  spoilers: number;
}
export interface Air {
  lift: number;
  drag: number;
  thrust: number;
  /** Angle between the wing and the air. */
  alpha: number;
  beta: number;
  airspeed: number;
  /** 0 flying to 1 fully stalled. */
  stall: number;
}

export const density = (height: number) => 1.225 * Math.exp(-Math.max(0, height) / 8500);

/** Lift rises with angle until the wing stalls, then falls away. */
export function liftCurve(alpha: number, flaps: number, s: PlaneSpec = LIGHT): { cl: number; stall: number } {
  const limit = s.stallAngle - flaps * 0.03;
  const stall = Math.max(smoothstep(limit, limit + 0.11, alpha), smoothstep(limit, limit + 0.11, -alpha));
  const attached = 5.2 * (alpha + 0.035) + flaps * s.flapLift;
  return { cl: attached * (1 - stall) + 1.05 * Math.sin(2 * alpha) * stall, stall };
}
export function dragCurve(cl: number, alpha: number, flaps: number, stall: number, groundEffect = 0, s: PlaneSpec = LIGHT): number {
  return s.drag + flaps * s.flapDrag + s.induced * (1 - 0.45 * groundEffect) * cl * cl + stall * (0.12 + 0.9 * Math.sin(alpha) ** 2);
}
/** Slowest speed that still carries the plane, in m/s, at a given load. */
export function stallSpeed(flaps: number, load = 1, height = 0, s: PlaneSpec = LIGHT): number {
  const { cl } = liftCurve(s.stallAngle - flaps * 0.03, flaps, s);
  return Math.sqrt((2 * s.mass * G * load) / (density(height) * s.wing * cl));
}

const axes = { fwd: new Vector3(), up: new Vector3(), right: new Vector3() };
/** Forward, up and right in world space. The model faces +z, so right is -x. */
export function directions(q: Quaternion, out = axes): typeof axes {
  out.fwd.set(0, 0, 1).applyQuaternion(q);
  out.up.set(0, 1, 0).applyQuaternion(q);
  out.right.set(-1, 0, 0).applyQuaternion(q);
  return out;
}
export interface Attitude { pitch: number; bank: number; heading: number; climb: number }
export function attitude(p: Airframe): Attitude {
  const { fwd, up, right } = directions(p.q);
  return {
    pitch: Math.asin(clamp(fwd.y, -1, 1)), bank: Math.atan2(-right.y, up.y), heading: Math.atan2(fwd.x, fwd.z),
    climb: Math.atan2(p.vel.y, Math.max(1, Math.hypot(p.vel.x, p.vel.z))),
  };
}

export interface Ground { height(x: number, z: number): number; runway(x: number, z: number): boolean }
export interface Step { air: Air; wheels: number; sink: number; force: number }

const wind3 = new Vector3();
const dir = new Vector3();
const lift = new Vector3();
const force = new Vector3();
const point = new Vector3();
const spin = new Vector3();
const turn = new Quaternion();

/** Moves the plane forward by `dt` seconds. `wind` is the air's own motion, gusts included. */
export function fly(p: Airframe, c: Controls, wind: Vector3, roughness: number, ground: Ground, dt: number): Step {
  const { spec } = p;
  p.engine += (clamp(c.throttle, 0, 1) - p.engine) * (1 - Math.exp(-spec.spool * dt));
  p.flaps += clamp(c.flaps - p.flaps, -dt / spec.flapTime, dt / spec.flapTime);
  const { fwd, up, right } = directions(p.q);
  const rho = density(p.pos.y);
  const flow = wind3.copy(p.vel).sub(wind);
  const airspeed = flow.length();
  const ahead = flow.dot(fwd);
  const alpha = airspeed > 1 ? Math.atan2(-flow.dot(up), Math.max(0.5, ahead)) : 0;
  const beta = airspeed > 1 ? Math.atan2(flow.dot(right), Math.max(0.5, ahead)) : 0;
  const pressure = 0.5 * rho * airspeed * airspeed;
  const over = p.pos.y - ground.height(p.pos.x, p.pos.z);
  const cushion = smoothstep(spec.span * 1.7, spec.stance, over);
  const { cl, stall } = liftCurve(alpha, p.flaps, spec);
  const cd = dragCurve(cl, alpha, p.flaps, stall, cushion, spec) + p.spoilers * 0.06 + (1 - p.engine) * 0.012 + 0.35 * beta * beta;
  const liftN = pressure * spec.wing * cl * (1 + 0.07 * cushion) * (1 - (over < spec.stance + 1.5 ? 0.75 : 0.15) * p.spoilers);
  const dragN = pressure * spec.wing * cd;
  const thrust = Math.min(spec.thrust * (spec.lapse ? Math.max(0.1, 1 - ahead / spec.lapse) : 1), spec.power / Math.max(ahead, 10)) * p.engine * (rho / 1.225);

  force.set(0, -spec.mass * G, 0).addScaledVector(fwd, thrust);
  if (airspeed > 0.5) {
    dir.copy(flow).divideScalar(airspeed);
    // Lift is at right angles to the air, towards the roof of the plane.
    lift.copy(up).addScaledVector(dir, -up.dot(dir)).normalize();
    force.addScaledVector(lift, liftN).addScaledVector(dir, -dragN).addScaledVector(right, -pressure * spec.wing * 0.7 * beta);
  }

  // Control strength grows with dynamic pressure. For the light plane, 1 is a 50 m/s cruise.
  const k = pressure / spec.pressure;
  const s = Math.sqrt(k);
  // A heavy plane obeys the same rules on a slower clock.
  const { pitch: qp, roll: qr, yaw: qy } = spec.quick;
  p.trim = clamp(p.trim + c.pitch * 0.035 * qp * dt, -0.02, 0.13);
  const pull = 2.1 / (1 + 0.55 * Math.max(0, k - 0.4));
  let ap = k * qp * qp * (pull * clamp(c.pitch, -1, 1) - 6 * (clamp(alpha, -0.6, 0.6) - p.trim)) - 3.3 * s * qp * p.rate.pitch;
  let ar = k * qr * qr * (7.2 * clamp(c.roll, -1, 1) * (1 - 0.75 * stall) - 1.4 * beta) - (5 * s + 0.2) * qr * p.rate.roll;
  let ay = k * qy * qy * (1.7 * clamp(c.yaw, -1, 1) + 5 * beta - 0.35 * clamp(c.roll, -1, 1)) - (2.6 * s + 0.1) * qy * p.rate.yaw;
  // A stalled wing never lets go evenly, so one side drops.
  ar += (stall * k * 2.6 * Math.sign(beta || 1) + roughness * s * 0.9) * qr * qr;
  ap += roughness * s * 0.25 * qp * qp;

  // Wheels: springs, tyre grip and brakes.
  let wheels = 0;
  let sink = 0;
  let load = 0;
  const torque = spin.set(0, 0, 0);
  const heavy = spec.mass / LIGHT.mass;
  for (const { x, y, z, spring, damp, brakes, steers, skid } of spec.contacts) {
    point.set(x, y, z).applyQuaternion(p.q);
    const wx = p.pos.x + point.x;
    const wz = p.pos.z + point.z;
    const depth = ground.height(wx, wz) - (p.pos.y + point.y);
    if (depth <= 0) continue;
    wheels++;
    // Speed of this wheel, including the plane's own turning.
    const w = worldRate(p);
    const v = new Vector3().crossVectors(w, point).add(p.vel);
    sink = Math.max(sink, -v.y);
    const push = clamp(depth * spring - v.y * damp, 0, spring);
    load += push;
    const steer = steers ? (c.yaw * 0.55) / (1 + Math.hypot(p.vel.x, p.vel.z) * 0.13) : 0;
    const roll = new Vector3(fwd.x, 0, fwd.z).normalize().applyAxisAngle(new Vector3(0, 1, 0), -steer);
    const across = new Vector3(-roll.z, 0, roll.x);
    const along = v.dot(roll);
    const side = v.dot(across);
    const paved = ground.runway(wx, wz);
    const hold = (paved ? 0.025 : 0.09) + (brakes ? clamp(c.brake, 0, 1) * (paved ? 0.5 : 0.34) : 0) + (skid ? 0.4 : 0);
    const f = new Vector3(0, push, 0)
      .addScaledVector(roll, -clamp(along * 2600 * heavy, -hold * push, hold * push))
      .addScaledVector(across, -clamp(side * 5200 * heavy, -0.85 * push, 0.85 * push));
    force.add(f);
    torque.add(new Vector3().crossVectors(point, f));
  }
  // On the ground they press the wheels down. In the air they are the only way to slow a jet quickly.
  const dump = spec.jet && c.throttle < 0.3 ? (wheels > 1 ? Number(c.brake > 0.3) : clamp(c.brake, 0, 1) * smoothstep(20, 60, over)) : 0;
  p.spoilers += clamp(dump - p.spoilers, -dt, dt * 1.6);
  if (wheels) {
    torque.applyQuaternion(turn.copy(p.q).invert());
    ap -= torque.x / spec.inertia.x;
    ay -= torque.y / spec.inertia.y;
    ar += torque.z / spec.inertia.z;
  }

  p.rate.pitch = clamp(p.rate.pitch + ap * dt, -3, 3);
  p.rate.yaw = clamp(p.rate.yaw + ay * dt, -3, 3);
  p.rate.roll = clamp(p.rate.roll + ar * dt, -5, 5);
  p.vel.addScaledVector(force, dt / spec.mass);
  p.pos.addScaledVector(p.vel, dt);
  spin.set(-p.rate.pitch, -p.rate.yaw, p.rate.roll);
  const angle = spin.length() * dt;
  if (angle > 1e-9) p.q.multiply(turn.setFromAxisAngle(spin.normalize(), angle)).normalize();
  return { air: { lift: liftN, drag: dragN, thrust, alpha, beta, airspeed, stall }, wheels, sink, force: load };
}
const worldRate = (p: Airframe) => new Vector3(-p.rate.pitch, -p.rate.yaw, p.rate.roll).applyQuaternion(p.q);

export interface Touchdown {
  /** Fastest downward speed on any touch, in m/s. */
  sink: number;
  /** Metres from the centre line. */
  offset: number;
  /** Metres past the start of the runway. */
  along: number;
  /** Angle between the plane and the runway. */
  skew: number;
  bounces: number;
}
export const LANDING_POINTS = 500;
export const RING_POINTS = 500;

export function landingScore(t: Touchdown, r: { halfWidth: number; aim: number }): { total: number; parts: Record<'touch' | 'centre' | 'spot' | 'straight' | 'bounce', number> } {
  const parts = {
    touch: Math.round(200 * (1 - clamp((t.sink - 0.7) / 3.3, 0, 1))),
    centre: Math.round(100 * (1 - clamp((Math.abs(t.offset) - 1) / (r.halfWidth - 1), 0, 1))),
    spot: Math.round(100 * (1 - clamp((Math.abs(t.along - r.aim) - r.aim * 0.27) / (r.aim * 2.4), 0, 1))),
    straight: Math.round(50 * (1 - clamp((Math.abs(t.skew) - 0.03) / 0.22, 0, 1))),
    bounce: Math.max(0, 50 - 25 * t.bounces),
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}
export function landingGrade(points: number): string {
  return points >= 450 ? 'Perfect landing' : points >= 360 ? 'Smooth landing' : points >= 230 ? 'Safe landing' : 'Rough landing';
}
/** `miss` is how far from the middle the plane passed, as a fraction of the ring's radius. */
export function ringScore(miss: number, rings: number): number {
  if (miss > 1) return 0;
  return Math.round((RING_POINTS / rings) * (miss < 0.35 ? 1 : 1 - (0.4 * (miss - 0.35)) / 0.65));
}
