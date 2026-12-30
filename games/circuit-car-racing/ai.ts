import { BOT_PROFILES, DelayedView, type BotProfile } from '@/sdk/bot';
import { clamp, damp } from '@/sdk/math';
import type { Rng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { CAR, loopDelta, steerLimit, type Controls, type Pose } from './logic';
import { FRAMES, type Circuit } from './play/track';

export interface BotView {
  me: Pose & { s: number; offset: number; side: number; yaw: number };
  others: (Pose & { s: number; offset: number })[];
}

/**
 * Drives with the same three controls as a player, in the same car.
 * Levels change how soon it notices things, how near the limit it dares to go and how tidy it is.
 */
export class BotDriver {
  private readonly profile: BotProfile;
  private readonly seen: DelayedView<BotView['others']>;
  private lane = 0;
  private wander = 0;
  private wanderTo = 0;
  private wanderIn = 0;
  private steer = 0;
  private readonly bold: number;

  constructor(private readonly track: Circuit, difficulty: Difficulty, private readonly rng: Rng) {
    this.profile = BOT_PROFILES[difficulty];
    this.seen = new DelayedView(this.profile.reaction);
    // Small personal differences keep the pack from driving as one.
    this.bold = this.profile.commitment * rng.range(0.975, 1.015);
  }

  drive(time: number, dt: number, view: BotView): Controls {
    const { me } = view;
    const { track, profile } = this;
    const others = this.seen.observe(time, view.others) ?? [];

    this.wanderIn -= dt;
    if (this.wanderIn <= 0) {
      this.wanderIn = this.rng.range(0.8, 2.2);
      this.wanderTo = this.rng.range(-1, 1) * profile.error;
    }
    this.wander = damp(this.wander, this.wanderTo, 2, dt);

    // Pull out to pass a slower car ahead, on the side with more room.
    let lane = 0;
    let ease = 1;
    for (const o of others) {
      const gap = loopDelta(me.s, o.s, FRAMES) * track.step;
      if (gap < -4 || gap > 9 + Math.max(0, me.speed - o.speed) * 1.6) continue;
      const beside = Math.abs(gap) < CAR.halfLength * 2 + 0.6;
      const apart = me.offset - o.offset;
      if (beside) lane += apart >= 0 ? 1.5 : -1.5;
      else if (Math.abs(apart) < 2.3 && me.speed > o.speed - 1) lane += o.offset > 0 ? -2.9 : 2.9;
      if (!beside && gap < 7 && Math.abs(apart) < 1.7 && me.speed > o.speed) ease = Math.min(ease, 0.86);
    }
    this.lane = damp(this.lane, clamp(lane, -3.4, 3.4), 2.2, dt);

    const reach = 5 + me.speed * (0.26 + profile.lookahead * 0.09);
    const aimS = me.s + reach / track.step;
    const room = track.def.halfWidth - CAR.halfWidth - 0.4;
    const offset = clamp(track.line[Math.floor(((aimS % FRAMES) + FRAMES) % FRAMES)]! + this.lane + this.wander * 5, -room, room);
    const aim = track.at(aimS, offset);
    const angle = Math.atan2(aim.x - me.x, aim.z - me.z) - me.heading;
    const turn = -Math.atan2(Math.sin(angle), Math.cos(angle)); // positive to the right
    const wheel = Math.atan2(2 * (CAR.front + CAR.rear) * Math.sin(turn), reach) * 1.25;
    // Steer into a slide.
    const slide = me.speed > 6 ? Math.atan2(me.side, me.speed) : 0;
    const want = clamp((wheel + slide * 0.9) / steerLimit(me.speed, 1 - 0.3 * track.def.rain), -1, 1);
    this.steer = damp(this.steer, want, 16, dt);

    // Read the speed limit a little ahead: nothing here is hidden from the player.
    let limit = Infinity;
    for (let m = 2; m <= 6 + me.speed * 0.25; m += 3)
      limit = Math.min(limit, track.limit[Math.floor((((me.s + m / track.step) % FRAMES) + FRAMES) % FRAMES)]!);
    const target = limit * (0.9 * this.bold + 0.055) * (1 + this.wander * 0.2) * ease * (Math.abs(this.lane) > 1.6 ? 0.965 : 1);
    const spare = target - me.speed;
    return {
      steer: this.steer,
      throttle: spare > 0 ? clamp(spare / 2.2, 0.15, 1) * (Math.abs(slide) > 0.16 ? 0.45 : 1) : 0,
      brake: spare < -0.7 ? clamp(-spare / 5, 0.12, 1) : 0,
    };
  }
}
