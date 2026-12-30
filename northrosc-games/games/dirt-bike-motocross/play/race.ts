import { createRng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { BotRider } from '../ai';
import { COUNTDOWN, IDLE, newBike, order, raceOver, stepBike, verdict, type Bike, type BikeEvent, type Controls, type Verdict } from '../logic';
import type { Track } from './track';

export interface Rider extends Bike {
  id: number;
  human: boolean;
  bot: BotRider | null;
  place: number;
  /** Pose one step ago, for interpolation. */
  px: number; py: number; pAngle: number;
}
/** Something to ride into on Summit Trail. */
export interface Pickup { kind: 'fuel' | 'coin'; x: number; y: number; taken: boolean }
export type RaceEvent = (BikeEvent | { type: 'light'; lit: number } | { type: 'go' } | { type: 'finish' } | { type: 'pickup'; item: Pickup } | { type: 'empty' }) & { rider: number };
export interface RaceSetup { bots: number; difficulty: Difficulty; seed: number; practice?: boolean }
/** Where the front wheels wait behind the gate. */
export const GRID = -1.6;

/** One race from the gate to the flag. Runs with no renderer. */
export class Race {
  readonly riders: Rider[] = [];
  /** Seconds since the gate dropped. Negative while waiting. */
  time: number;
  over: Verdict | null = null;
  private lights = 0;

  constructor(readonly track: Track, readonly setup: RaceSetup) {
    this.time = setup.practice ? 0 : -COUNTDOWN;
    const rng = createRng(setup.seed).fork('bots');
    for (let id = 0; id <= setup.bots; id++) {
      const human = id === 0;
      const b = newBike(track, GRID);
      this.riders.push({ ...b, id, human, bot: human ? null : new BotRider(track, setup.difficulty, rng.fork(`bot${id}`)), place: id + 1, px: b.x, py: b.y, pAngle: b.angle });
    }
  }

  step(dt: number, input: Controls): RaceEvent[] {
    const events: RaceEvent[] = [];
    const before = this.time;
    this.time += dt;
    if (before < 0) {
      const lit = this.time > -3 ? Math.min(3, Math.floor(this.time + 3) + 1) : 0;
      if (this.time >= 0) events.push({ type: 'go', rider: 0 });
      else if (lit > this.lights) events.push({ type: 'light', lit, rider: 0 });
      this.lights = lit;
    }
    for (const r of this.riders) {
      r.px = r.x; r.py = r.y; r.pAngle = r.angle;
      let want: Controls = { ...IDLE, brake: 1 };
      if (r.finish !== null) want = { ...IDLE, brake: r.air > 0 ? 0 : 0.7 };
      else if (this.time >= 0) want = r.bot ? r.bot.drive(this.time, r) : r.human ? input : want;
      for (const e of stepBike(r, this.track, want, dt)) events.push({ ...e, rider: r.id });
      // A landing or restart can turn the angle by full circles, which must not be drawn as a spin.
      r.pAngle += Math.round((r.angle - r.pAngle) / (Math.PI * 2)) * Math.PI * 2;
      if (Math.abs(r.x - r.px) > 2) { r.px = r.x; r.py = r.y; r.pAngle = r.angle; }
      if (this.setup.practice) { if (r.x > this.track.length) Object.assign(r, newBike(this.track, 0)); continue; }
      if (r.finish === null && r.x >= this.track.length && r.down <= 0) {
        // The exact moment of crossing, so ties are decided by time and not by step.
        r.finish = this.time - ((r.x - this.track.length) / Math.max(0.1, r.x - r.px)) * dt;
        events.push({ type: 'finish', rider: r.id });
      }
    }
    order(this.riders.map((r) => ({ finish: r.finish, distance: r.x }))).forEach((id, i) => { this.riders[id]!.place = i + 1; });
    const finishes = this.riders.map((r) => r.finish);
    if (!this.setup.practice && !this.over && raceOver(finishes, this.time)) this.over = verdict(finishes);
    return events;
  }
}
