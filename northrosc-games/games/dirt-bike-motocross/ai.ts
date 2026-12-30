import { BOT_PROFILES, DelayedView } from '@/sdk/bot';
import { clamp } from '@/sdk/math';
import type { Rng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { wrap, type Bike, type Controls } from './logic';
import { fly, type Track } from './play/track';

/** Lean that brings the bike level with the slope it is about to land on. */
export function balance(b: Bike, track: Track, error = 0): number {
  if (b.air > 0) {
    const f = fly(track, b.x, b.y, b.vx, b.vy);
    const tilt = wrap(b.angle - Math.atan(f.slope) - error);
    return clamp(tilt * 2.6 + b.w * 0.55, -1, 1);
  }
  // On the ground, only stop the front from looping over backwards or digging in.
  const tilt = wrap(b.angle - Math.atan(track.slope(b.x, 0.8)));
  const over = b.rear.touching && !b.front.touching ? Math.max(0, tilt - 0.12) : b.front.touching && !b.rear.touching ? Math.min(0, tilt + 0.12) : 0;
  return clamp(over * 3.4 + (over ? b.w * 0.5 : 0), -1, 1);
}

/** Help for the player: fills in balance while the stick is let go. Same bike, same forces. */
export function assist(b: Bike, track: Track, want: Controls, on: boolean): Controls {
  if (!on) return want;
  // Wheelies are fine until the bike is about to go over.
  const rise = b.air === 0 || !b.rear.touching && b.air < 0.25 ? wrap(b.angle - Math.atan(track.slope(b.x, 0.8))) + b.w * 0.22 : 0;
  if (rise > 0.5) return { ...want, lean: 1, throttle: 0 };
  if (Math.abs(want.lean) > 0.15) return want;
  return { ...want, lean: balance(b, track) };
}

interface Seen { x: number; speed: number; air: boolean }
/** Rides with the same controls as a player, but sees late and misjudges a little. */
export class BotRider {
  private readonly eyes: DelayedView<Seen>;
  private readonly skill;
  private wobble = 0;
  private pace = 1;
  private jump = -1;

  constructor(private readonly track: Track, private readonly difficulty: Difficulty, private readonly rng: Rng) {
    this.skill = BOT_PROFILES[difficulty];
    this.eyes = new DelayedView(this.skill.reaction);
    this.pace = this.rng.range(0.97, 1.03);
  }

  drive(time: number, b: Bike): Controls {
    const seen = this.eyes.observe(time, { x: b.x, speed: Math.hypot(b.vx, b.vy), air: b.air > 0 }) ?? { x: b.x, speed: 0, air: false };
    const { track, skill } = this;
    const i = track.lips.findIndex((l) => l.x > b.x - 0.5);
    if (i !== this.jump) {
      this.jump = i;
      // A new guess for every jump: how fast to take it, and how level to land.
      this.pace = 1 + this.rng.range(-1, 1) * skill.error * 0.9;
      this.wobble = this.rng.range(-1, 1) * skill.error * 1.7;
    }
    const lip = track.lips[i];
    let throttle = { easy: 0.44, medium: 0.74, hard: 1 }[this.difficulty];
    if (seen.speed < 9) throttle = 1; // pulling away, or climbing out of a gap
    let brake = 0;
    if (lip) {
      const gap = lip.x - seen.x;
      const daring = { easy: 1, medium: 1.03, hard: 1.07 }[this.difficulty];
      const target = Math.max(lip.least + 1.5, lip.best * daring * this.pace);
      const over = seen.speed - target;
      const room = (seen.speed ** 2 - target ** 2) / (2 * 7);
      if (over > 0 && gap < room + 5) { throttle = 0; brake = clamp(over / 4, 0.15, 1); }
      else if (over > -0.6 && gap < 14) throttle = 0.35;
    }
    const level = !lip || lip.x - b.x > (this.difficulty === 'hard' ? 26 : 44);
    const boost = level && b.air === 0 && b.boost > 0.3 && this.difficulty !== 'easy';
    const lean = balance(b, track, this.wobble);
    return { throttle, brake: b.air > 0 ? 0 : brake, lean, boost: boost || (b.boosting && level) };
  }
}
