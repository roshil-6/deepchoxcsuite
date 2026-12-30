import { clamp } from '@/sdk/math';
import { CAR, steerLimit, type Controls } from '../logic';
import { FRAMES, type Circuit } from './track';

export interface Help { steer: boolean; brake: boolean }
export interface Driven { x: number; z: number; heading: number; forward: number; side: number; s: number; offset: number }

const wrap = (i: number) => ((i % FRAMES) + FRAMES) % FRAMES;

/** Lowest speed allowed over the next stretch, from the same table the bots read. */
export function safeSpeed(track: Circuit, s: number, speed: number): number {
  let limit = Infinity;
  for (let m = 0; m <= 8 + speed * 0.32; m += 2) limit = Math.min(limit, track.limit[Math.floor(wrap(s + m / track.step))]!);
  return limit;
}

/** Steering that keeps the car on the road beside the racing line, -1..1. */
export function guideSteer(track: Circuit, c: Driven): number {
  const reach = 6 + Math.max(0, c.forward) * 0.42;
  const s = c.s + reach / track.step;
  const room = track.def.halfWidth - CAR.halfWidth - 0.6;
  // Mostly the lane the player is in, drawn gently towards the line.
  const offset = clamp(c.offset * 0.45 + track.line[Math.floor(wrap(s))]! * 0.55, -room, room);
  const aim = track.at(s, offset);
  const a = Math.atan2(aim.x - c.x, aim.z - c.z) - c.heading;
  const turn = -Math.atan2(Math.sin(a), Math.cos(a));
  const wheel = Math.atan2(2 * (CAR.front + CAR.rear) * Math.sin(turn), reach) * 1.25;
  const slide = c.forward > 6 ? Math.atan2(c.side, c.forward) : 0;
  return clamp((wheel + slide * 0.9) / steerLimit(c.forward, 1 - 0.3 * track.def.rain), -1, 1);
}

/**
 * Adds help to what the player asked for. It uses only the car's own pedals and wheel, so it can
 * never go faster or grip better than an unaided driver.
 */
export function assist(track: Circuit, c: Driven, want: Controls, help: Help): Controls {
  let { steer, throttle, brake } = want;
  const facing = Math.cos(c.heading - track.at(c.s).heading);
  if (help.steer && c.forward > 4 && facing > 0.2) {
    const guide = guideSteer(track, c);
    // The harder the player steers, the more the car is theirs. Steering off the road is still softened.
    const own = Math.abs(steer);
    const agrees = Math.sign(guide) === Math.sign(steer);
    steer = clamp(steer * (agrees ? 0.7 : 0.6) + guide * (1 - own * (agrees ? 0.35 : 0.5)), -1, 1);
  }
  if (help.brake && c.forward > 8 && facing > 0.2) {
    const spare = safeSpeed(track, c.s, c.forward) * 0.94 - c.forward;
    if (spare < 1) throttle = Math.min(throttle, clamp(spare + 0.4, 0, 1));
    if (spare < -0.7) brake = Math.max(brake, clamp(-spare / 5, 0.12, 1));
  }
  return { steer, throttle, brake };
}
