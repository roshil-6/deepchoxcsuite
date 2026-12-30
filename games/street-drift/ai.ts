import { loopDelta, wrapFrame as wrap } from '@/sdk/circuit';
import { clamp, damp, smoothstep } from '@/sdk/math';
import type { Rng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { CAR, G, SLIDE, type Controls } from './logic';
import { FRAMES, ZONE, type Course } from './play/track';

export interface Driven { x: number; z: number; heading: number; forward: number; side: number; yaw: number; s: number; offset: number; turning: number }

const rad = Math.PI / 180;
const turnTo = (a: number) => -Math.atan2(Math.sin(a), Math.cos(a)); // positive to the right

/** Lowest cornering speed over the next stretch. */
export function safeSpeed(course: Course, s: number, speed: number): number {
  let limit = Infinity;
  for (let m = 0; m <= 5 + speed * 0.35; m += 2) limit = Math.min(limit, course.limit[Math.floor(wrap(s + m / course.step))]!);
  return limit;
}
/** Average bend from here to a second or so ahead, positive to the right. */
export function bendSoon(course: Course, s: number, speed: number, ahead: number): number {
  let sum = 0;
  let n = 0;
  for (let m = 0; m <= 6 + speed * ahead; m += 2, n++) sum += course.bendAt(s, m);
  return sum / n;
}

/** Stick position that turns the car at `yaw` rad/s, whatever the wheels are doing. */
export function steerForYaw(c: Driven, yaw: number): number {
  const v = Math.max(3, c.forward);
  // The wheels already follow most of the slide by themselves. The stick adds the rest.
  const free = Math.atan2(c.side + CAR.front * c.yaw, v) * (1 - 0.85 * smoothstep(3, 8, c.forward));
  return clamp((free + clamp((yaw - c.yaw) * 0.28, -0.32, 0.32)) / CAR.reach, -1, 1);
}

export interface Plan { /** Side to slide on: 1 nose left, -1 nose right, 0 stay straight. */ way: number; offset: number; pace: number }

/** Follows the road, sliding through its corners, with nothing but the stick and pedals. */
export function follow(course: Course, c: Driven, plan: Plan): Controls {
  const speed = Math.hypot(c.forward, c.side);
  const slip = speed > 3 ? Math.atan2(c.side, c.forward) : 0;
  const deep = Math.abs(slip) / rad;
  const reach = 5 + speed * 0.55;
  const aim = course.at(c.s + reach / course.step, plan.offset);
  // How sharply the car's path has to bend to reach the aim point, positive to the right.
  const off = turnTo(Math.atan2(aim.x - c.x, aim.z - c.z) - (c.heading - slip));
  const bend = (2 * Math.sin(clamp(off, -1.3, 1.3))) / reach;
  const pull = (bend * speed * speed) / (CAR.grip * G * course.grip(c.s, c.offset));
  const spare = safeSpeed(course, c.s, speed) * plan.pace - speed;
  const sliding = deep > 11 && speed > 6.5;
  const side = Math.sign(slip);
  // In a slide the stick sets how hard the corner pulls. Otherwise it turns the wheels.
  const into = clamp((-side * pull - SLIDE.pull) / SLIDE.swing, -1, 1);
  const steer = sliding ? -side * into : steerForYaw(c, clamp(bend * speed + (plan.way ? -plan.way * 0.5 : 0), -2.4, 2.4));
  const start = plan.way !== 0 && speed > 8.5 && plan.way * slip < 0.24 && -plan.way * pull > 0.06;
  return {
    steer: start ? clamp(steer - plan.way * 0.8, -1, 1) : steer,
    throttle: clamp(spare > 0 ? 0.5 + spare / 4 : sliding && spare > -2.5 ? 0.5 + spare * 0.15 : 0, 0, 1),
    brake: spare < -1.5 ? clamp((-spare - 1.5) / 6, 0.1, 0.8) : 0,
    // A pull on the handbrake throws the tail out at the start of a slide.
    handbrake: start,
  };
}

export interface Help { drift: boolean; speed: boolean }

/**
 * Adds help to what the player asked for. It moves the same stick and pedals the player has, so the
 * car itself never grips or pulls any better.
 */
export function assist(course: Course, c: Driven, want: Controls, help: Help): Controls {
  let { steer, throttle, brake, handbrake } = want;
  const speed = Math.hypot(c.forward, c.side);
  const facing = Math.cos(c.heading - course.at(c.s).heading);
  if (help.drift && c.forward > 4 && facing > -0.1) {
    // Holding the stick asks for a slide that way and the help keeps it on the road. Letting go straightens the car.
    const room = course.def.halfWidth - 1.8;
    const held = Math.abs(want.steer) > 0.2;
    const lean = Math.sign(want.steer) * (course.def.halfWidth - ZONE.wide * 0.5);
    const auto = follow(course, c, { way: held && speed > 7 ? -Math.sign(want.steer) : 0, offset: clamp(held ? lean * 0.6 : c.offset * 0.7, -room, room), pace: 1 });
    // The player always has a say: more stick is always more turn.
    steer = held ? clamp(auto.steer * 0.72 + want.steer * 0.28, -1, 1) : auto.steer;
    handbrake ||= held && auto.handbrake && throttle > 0;
  }
  if (help.speed && c.forward > 7 && facing > 0) {
    const spare = safeSpeed(course, c.s, speed) * 0.98 - speed;
    if (spare < 1) throttle = Math.min(throttle, clamp(0.5 + spare / 3, 0, 1));
    if (spare < -1.5) brake = Math.max(brake, clamp((-spare - 1.5) / 6, 0.1, 0.8));
  }
  return { steer, throttle, brake, handbrake };
}

const SKILL: Record<Difficulty, { pace: number; error: number; ahead: number; skip: number; link: number }> = {
  easy: { pace: 0.86, error: 1, ahead: 0.55, skip: 0.35, link: 0.016 },
  medium: { pace: 0.93, error: 0.6, ahead: 0.75, skip: 0.15, link: 0.012 },
  hard: { pace: 1.02, error: 0.3, ahead: 1, skip: 0, link: 0.006 },
};

/** Drives with the same stick and pedals as a player, in the same car. Levels change only its nerve and tidiness. */
export class BotDrifter {
  private readonly skill;
  private way = 0;
  private lane = 0;
  private wander = 0;
  private wanderTo = 0;
  private wanderIn = 0;
  private skip = false;
  constructor(private readonly course: Course, difficulty: Difficulty, private readonly rng: Rng) {
    this.skill = SKILL[difficulty];
  }
  drive(dt: number, c: Driven, others: readonly Driven[]): Controls {
    const { course, skill, rng } = this;
    const speed = Math.hypot(c.forward, c.side);
    if ((this.wanderIn -= dt) <= 0) { this.wanderIn = rng.range(0.7, 2); this.wanderTo = rng.range(-1, 1) * skill.error; }
    this.wander = damp(this.wander, this.wanderTo, 2, dt);
    const bend = bendSoon(course, c.s, speed, skill.ahead);
    const way = Math.abs(bend) > skill.link ? -Math.sign(bend) : 0;
    // Weaker drivers let some corners go by without a slide.
    if (way !== this.way && way !== 0) this.skip = rng.next() < skill.skip;
    this.way = way;
    let lane = 0;
    let ease = 1;
    for (const o of others) {
      const gap = loopDelta(c.s, o.s, FRAMES) * course.step;
      if (gap < -5 || gap > 13) continue;
      if (Math.abs(c.offset - o.offset) < 3) { lane += c.offset >= o.offset ? 2.2 : -2.2; if (gap > 0) ease = 0.84; }
    }
    this.lane = damp(this.lane, clamp(lane, -3, 3), 2, dt);
    const room = course.def.halfWidth - 2;
    const line = course.line[Math.floor(wrap(c.s + (5 + speed * 0.5) / course.step))]!;
    return follow(course, c, { way: this.skip ? 0 : way, offset: clamp(line * 0.75 + this.lane + this.wander * 1.6, -room, room), pace: (skill.pace + this.wander * 0.05) * ease });
  }
}
