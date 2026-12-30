import { clamp } from '@/sdk/math';
import { attitude, type Airframe } from './logic';
import type { Mission } from './play/missions';
import type { Stick } from './play/assist';

/**
 * Flies a mission with the same stick and lever as a player. The debug autopilot and the tests use it
 * to prove every mission can be finished in every weather.
 */
export class Pilot {
  private at = 0;
  constructor(private readonly mission: Mission) {}

  fly(p: Airframe, airspeed: number, grounded: boolean, landed: boolean): Stick {
    const { route, spacing } = this.mission;
    const now = attitude(p);
    const { spec } = p;
    const { limits } = spec;
    const final = this.at > this.mission.final - (spec.jet ? 3000 / spacing : 12);
    // Walk forward to the nearest point of the route. Never backwards.
    while (this.at < route.length - 1 && route[this.at + 1]!.distanceToSquared(p.pos) <= route[this.at]!.distanceToSquared(p.pos)) this.at++;
    if (landed) return { x: this.steer(p, now.heading), y: 0, yaw: 0, throttle: 0, brake: 1, flaps: 1 };
    if (grounded) return { x: this.steer(p, now.heading), y: airspeed > spec.liftoff ? (spec.jet ? 0.5 : 0.7) : 0, yaw: 0, throttle: 1, brake: 0, flaps: spec.jet ? 0.5 : 0 };
    const aim = route[Math.min(route.length - 1, this.at + Math.round((spec.jet ? 620 : 190) / spacing))]!;
    const turn = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z) - Math.atan2(p.vel.x, p.vel.z);
    const err = -Math.atan2(Math.sin(turn), Math.cos(turn));
    const slope = Math.atan2(aim.y - p.pos.y, Math.hypot(aim.x - p.pos.x, aim.z - p.pos.z));
    const speed = final ? spec.approach * (spec.jet ? 1.2 : 1.135) : spec.cruise;
    return {
      x: clamp((err * (spec.jet ? 2 : 2.3)) / limits.bank, -0.95, 0.95), y: clamp(slope / (slope > 0 ? limits.climb : limits.dive), -1, 1), yaw: 0,
      throttle: clamp(0.5 + (speed - airspeed) * (spec.jet ? 0.05 : 0.12), 0, 1),
      brake: spec.jet ? clamp((airspeed - speed) * 0.06, 0, 1) : 0, flaps: spec.jet && (final || airspeed < spec.liftoff * 1.2) ? 0.5 : 0,
    };
  }
  /** Keeps to the centre line while rolling. */
  private steer(p: Airframe, heading: number): number {
    const r = [...this.mission.strips].sort((a, b) => Math.hypot(a.x - p.pos.x, a.z - p.pos.z) - Math.hypot(b.x - p.pos.x, b.z - p.pos.z))[0]!;
    const dx = p.pos.x - r.x;
    const dz = p.pos.z - r.z;
    const offset = -dx * Math.cos(r.heading) + dz * Math.sin(r.heading);
    const off = Math.atan2(Math.sin(heading - r.heading), Math.cos(heading - r.heading));
    return clamp(off * 2.2 - offset * 0.05, -1, 1);
  }
}
