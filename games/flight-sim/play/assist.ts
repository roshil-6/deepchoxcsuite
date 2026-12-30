import { clamp, smoothstep } from '@/sdk/math';
import { attitude, stallSpeed, type Airframe, type Controls } from '../logic';
import { GLIDE, Mission, type Runway } from './missions';

/** What the player asks for: stick (up is nose up, right is right), lever and flaps. */
export interface Stick { x: number; y: number; yaw: number; throttle: number; brake: number; flaps: number }
export interface Help { steady: boolean; landing: boolean }
export interface Memory { climb: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface Approach { along: number; offset: number; off: number; above: number; ready: boolean }
/** Where the plane is on the final approach, and whether landing help should take part. */
export function approach(p: Airframe, r: Runway, heading: number): Approach {
  const { along, offset } = Mission.on(r, p.pos.x, p.pos.z);
  const off = wrap(heading - r.heading);
  const above = p.pos.y - r.y - p.spec.stance - 0.05;
  const before = r.aim - along;
  // Big runways are met from further out, in the same proportions.
  const k = r.aim / 150;
  const ready = Math.abs(off) < 0.75 && before < 1750 * k && along < r.length * 0.7 && Math.abs(offset) < 70 * k + Math.max(0, before) * 0.28 && above < 50 * k + Math.max(0, before) * 0.14;
  return { along, offset, off, above, ready };
}

/** Turns the stick into control surfaces. Help only ever moves the same surfaces the player has. */
export function handle(p: Airframe, stick: Stick, help: Help, mem: Memory, runway: Runway, grounded: boolean, airspeed: number, alpha: number, dt: number): Controls {
  const now = attitude(p);
  const out: Controls = { pitch: stick.y, roll: stick.x, yaw: stick.yaw, throttle: stick.throttle, brake: stick.brake, flaps: stick.flaps };
  // An airliner cannot leave the ground without some flap, and must not keep it at speed.
  if (help.steady && p.spec.jet) out.flaps = clamp(stick.flaps, airspeed < p.spec.liftoff * 1.2 ? 0.5 : 0, airspeed < p.spec.liftoff * 1.35 ? 1 : 0);
  if (grounded) {
    mem.climb = 0;
    // The same stick steers the nose wheel.
    out.yaw = clamp(stick.x + stick.yaw, -1, 1);
    out.roll = clamp(-now.bank * 2, -1, 1);
    // Long planes stop lifting the nose before the tail scrapes.
    if (p.spec.jet) out.pitch = clamp(out.pitch, -1, (p.spec.tail - now.pitch) * 7 - p.rate.pitch * 5);
    return out;
  }
  const { spec } = p;
  const { limits, flare: level } = spec;
  let bank = stick.x * limits.bank;
  let climb = stick.y * (stick.y > 0 ? limits.climb : limits.dive);
  let assisted = help.steady;
  if (help.landing) {
    const a = approach(p, runway, now.heading);
    if (a.ready) {
      assisted = true;
      const free = 1 - Math.abs(stick.x);
      const before = Math.max(0, runway.aim - a.along);
      // Aim for the centre line some way ahead, and hold off the drift with a little bank.
      const track = Math.atan2(p.vel.x, p.vel.z);
      const want = runway.heading + clamp(a.offset / (3 * spec.approach * (spec.jet ? 1.9 : 1) + before * 0.16), -0.45, 0.45);
      bank += clamp(-wrap(want - track) * 1.9, -0.5, 0.5) * free;
      const slope = before > 0 ? -GLIDE + clamp((before * GLIDE - a.above) / (7 * spec.approach), -0.09, 0.07) : -0.05;
      // Flare: the closer the ground, the slower the descent.
      const flare = -(level.sink + Math.max(0, a.above) * level.rate) / Math.max(20, airspeed);
      climb = (Math.abs(stick.y) > 0.15 ? climb : slope);
      const low = a.above < level.height;
      if (low) climb = Math.max(climb, flare);
      if (low) bank = clamp(bank, spec.jet ? -0.07 : -0.12, spec.jet ? 0.07 : 0.12);
      if (stick.throttle < 0.95 || low) out.throttle = a.above < level.height * 0.36 ? 0 : clamp(spec.carry.power + (spec.approach - airspeed) * spec.carry.gain, 0, 1);
      out.flaps = 1;
      if (spec.jet) {
        // Flaps come out in step with the falling speed, and panels on the wing help while it is too high.
        const fast = airspeed / spec.approach;
        out.flaps = clamp((1.55 - fast) / 0.3, 0, 1);
        if (!low) out.brake = Math.max(stick.brake, clamp((fast - 1.06) * 6, 0, 1));
      }
      // Turning right lowers the heading, so a nose left of the runway needs right rudder.
      if (a.above < level.height / 2) out.yaw = clamp(a.off * 6 * smoothstep(level.height / 2, level.height / 7, a.above), -1, 1);
    }
  }
  if (!assisted) return out;
  // Too slow to hold height: let the nose down before the wing gives up.
  const margin = airspeed / stallSpeed(p.flaps, 1, p.pos.y, spec);
  climb -= smoothstep(...spec.slow, margin) * 0.36;
  const err = climb - now.climb;
  mem.climb = clamp(mem.climb + err * spec.settle * dt, -0.6, 0.6);
  const hold = (1 / Math.max(0.5, Math.cos(now.bank)) - 1) * 0.55;
  out.pitch = clamp(err * spec.firm + mem.climb + hold - (p.rate.pitch * 0.75) / spec.quick.pitch, margin < 1.08 ? -1 : -0.75, margin < 1.08 ? 0.1 : 0.8);
  // Never ask the wing for more than it can hold.
  out.pitch = Math.min(out.pitch, (0.22 - alpha) * 9);
  out.pitch = Math.max(-1, out.pitch);
  out.roll = clamp((bank - now.bank) * 2.1 - (p.rate.roll * 0.55) / spec.quick.roll, -1, 1);
  return out;
}
