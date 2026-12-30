import { clamp } from '@/sdk/math';
import { RIDE, type Controls } from '../logic';
import { Race, type Pickup, type RaceEvent, type RaceSetup } from './race';
import { GRAVITY, type Track } from './track';

/** Fuel burnt each second, as a share of the tank: ticking over, and flat out. */
export const BURN = { idle: 0.012, full: 0.05 };
const COIN = 10;

/** Cans stand further apart on every stage. Coins lead over the jumps and along the climbs. */
export function pickups(track: Track): Pickup[] {
  const out: Pickup[] = [];
  const put = (kind: Pickup['kind'], x: number, y: number) => out.push({ kind, x, y, taken: false });
  const every = 160 + (track.def.stage ?? 1) * 5;
  for (let x = every * 0.75; x < track.length - 40; x += every) {
    // Not on a take-off ramp or over a gap, where nobody could reach them.
    let at = x;
    while (track.ramps.some((r) => at > r.from - 4 && at < r.to + 34)) at += 2;
    put('fuel', at, track.height(at) + 0.55);
  }
  for (const l of track.lips) {
    const a = Math.atan(l.slope);
    for (let i = 1; i <= 5; i++) {
      const t = i * 0.2;
      const x = l.x + l.best * Math.cos(a) * t;
      const y = l.y + RIDE + l.best * Math.sin(a) * t - (GRAVITY * t * t) / 2;
      if (y > track.height(x) + 0.5) put('coin', x, y);
    }
  }
  for (let x = 40; x < track.length - 20; x += 5)
    if (track.slope(x, 3) > 0.2 && !track.ramps.some((r) => x > r.from - 3 && x < r.to + 3)) put('coin', x, track.height(x) + 0.8);
  return out;
}

/** One stage of Summit Trail: a single rider, a fuel tank, and the arch at the top. */
export class Climb extends Race {
  fuel = 1;
  coins = 0;
  readonly items: Pickup[];
  private stopped = 0;

  constructor(track: Track, setup: Omit<RaceSetup, 'bots'>) {
    super(track, { ...setup, bots: 0 });
    if (!setup.practice) this.time = -2;
    this.items = pickups(track);
  }

  override step(dt: number, input: Controls): RaceEvent[] {
    const me = this.riders[0]!;
    const events: RaceEvent[] = super.step(dt, this.fuel > 0 ? input : { ...input, throttle: 0, boost: false });
    if (this.time < 0) return events;
    for (const item of this.items) {
      if (item.taken || Math.abs(item.x - me.x) > 1.3 || me.down > 0) continue;
      // A can is caught from any height. A coin has to be touched.
      if (item.kind === 'coin' && Math.abs(item.y - me.y) > 1.2) continue;
      item.taken = true;
      if (item.kind === 'fuel') this.fuel = 1;
      else this.coins++;
      events.push({ type: 'pickup', item, rider: 0 });
    }
    if (this.setup.practice || me.finish !== null) return events;
    const had = this.fuel;
    const throttle = me.down > 0 ? 0 : me.controls.throttle;
    this.fuel = Math.max(0, had - (BURN.idle + (BURN.full - BURN.idle) * throttle) * dt);
    if (had > 0 && this.fuel === 0) events.push({ type: 'empty', rider: 0 });
    // Rolling on with a dry tank is allowed, all the way to the arch.
    this.stopped = this.fuel === 0 && me.down <= 0 && Math.abs(me.vx) < 1.2 ? this.stopped + dt : 0;
    if (this.stopped > 1 && !this.over) this.over = { outcome: 'lose', time: null };
    return events;
  }

  /** Later stages are worth more than anything a rider can collect on an earlier one. */
  get points(): number {
    const { clean, flips, crashes } = this.riders[0]!;
    const extra = this.coins * COIN + clean * 25 + flips * 100 + Math.round(this.fuel * 200) - crashes * 50;
    return (this.track.def.stage ?? 1) * 3000 + clamp(extra, 0, 2999);
  }
}
