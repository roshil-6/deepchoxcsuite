import type { Rapier } from '@/sdk/physics';
import { clamp, damp } from '@/sdk/math';
import { createRng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { BotDriver, type BotView } from '../ai';
import {
  addDamage, advance, CAR, carForces, COUNTDOWN, HARD_HIT, loopDelta, newProgress, order, raceDistance, raceOver, repair,
  slipstream, verdict, type Controls, type Progress, type Surface, type Verdict,
} from '../logic';
import { Circuit, FRAMES } from './track';

type Body = InstanceType<Rapier['RigidBody']>;

export interface Car {
  id: number;
  human: boolean;
  body: Body;
  bot: BotDriver | null;
  progress: Progress;
  controls: Controls;
  /** Previous and current pose, for interpolation between fixed steps. */
  px: number; pz: number; pHeading: number;
  x: number; z: number; heading: number;
  forward: number; side: number; yaw: number;
  s: number; offset: number;
  surface: Surface; wet: number;
  draft: number; damage: number; scrub: number;
  wheelAngle: number;
  /** Smoothed accelerations, for body roll and dive. */
  ax: number; ay: number;
  place: number;
  cleanLap: boolean;
  stuck: number;
  /** Seconds left before a reset car may move again. */
  hold: number;
  wrongWay: number;
}

export interface RaceEvent {
  type: 'light' | 'go' | 'hit' | 'lap' | 'finish' | 'reset';
  car: number;
  /** Speed change for a hit, lights lit for 'light'. */
  power: number;
  x: number;
  z: number;
}

export interface RaceSetup {
  bots: number;
  difficulty: Difficulty;
  seed: number;
  /** Skips the countdown and never ends. */
  practice?: boolean;
  /** Race length. Three laps unless a test asks for fewer. */
  laps?: number;
}

const RESET_HOLD = 1.5;
const right = (h: number) => ({ x: -Math.cos(h), z: Math.sin(h) });

/** One race: Rapier bodies pushed by the pure rules in logic.ts. Runs with no renderer. */
export class Race {
  readonly cars: Car[] = [];
  /** Seconds since the green light. Negative during the countdown. */
  time: number;
  over: Verdict | null = null;
  private readonly world: InstanceType<Rapier['World']>;
  private events: RaceEvent[] = [];
  private lights = 0;

  constructor(R: Rapier, readonly track: Circuit, readonly setup: RaceSetup) {
    this.time = setup.practice ? 0 : -COUNTDOWN;
    this.world = new R.World({ x: 0, y: 0, z: 0 });
    this.buildWalls(R);
    const rng = createRng(setup.seed).fork('bots');
    for (let i = 0; i <= setup.bots; i++) {
      const human = i === 0;
      // The player starts fourth so there is a race to win.
      const slot = human ? Math.min(3, setup.bots) : i - 1 < 3 ? i - 1 : i;
      const p = track.at(-(7 + slot * 7) / track.step, slot % 2 ? 2.4 : -2.4);
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, 0, p.z)
          .setRotation({ x: 0, y: Math.sin(p.heading / 2), z: 0, w: Math.cos(p.heading / 2) })
          .enabledTranslations(true, false, true)
          .enabledRotations(false, true, false)
          .setAdditionalMassProperties(CAR.mass, { x: 0, y: 0, z: 0 }, { x: CAR.inertia, y: CAR.inertia, z: CAR.inertia }, { x: 0, y: 0, z: 0, w: 1 })
          .setCcdEnabled(true)
          .setCanSleep(false),
      );
      const edge = 0.25;
      this.world.createCollider(
        R.ColliderDesc.roundCuboid(CAR.halfWidth - edge, 0.5, CAR.halfLength - edge, edge).setDensity(0).setFriction(0.25).setRestitution(0.18),
        body,
      );
      const spot = track.locate(p.x, p.z);
      this.cars.push({
        id: i, human, body, bot: human ? null : new BotDriver(track, setup.difficulty, rng.fork(`bot${i}`)),
        progress: newProgress(), controls: { steer: 0, throttle: 0, brake: 0 },
        px: p.x, pz: p.z, pHeading: p.heading, x: p.x, z: p.z, heading: p.heading,
        forward: 0, side: 0, yaw: 0, ...spot, surface: 'road', wet: 0,
        draft: 0, damage: 0, scrub: 0, wheelAngle: 0, ax: 0, ay: 0, place: slot + 1, cleanLap: true, stuck: 0, hold: 0, wrongWay: 0,
      });
    }
    this.rank();
  }

  step(dt: number, input: Controls & { reset?: boolean }): RaceEvent[] {
    this.events = [];
    const before = this.time;
    this.time += dt;
    if (before < 0) this.countdown(before);
    const racing = this.time >= 0;

    for (const c of this.cars) {
      c.hold = Math.max(0, c.hold - dt);
      let want: Controls = { steer: 0, throttle: 0, brake: 1 };
      if (c.progress.finish !== null) {
        // Finished cars coast down out of the way.
        want = { steer: clamp(this.follow(c), -1, 1), throttle: c.forward < 12 ? 0.3 : 0, brake: c.forward > 16 ? 0.4 : 0 };
      } else if (racing && c.hold === 0) {
        want = c.bot ? c.bot.drive(this.time, dt, this.view(c)) : c.human ? input : want;
        if (c.human && input.reset && Math.abs(c.forward) < 60) this.reset(c);
      }
      // Hands take time to turn a wheel: keys and bots share the same steering rate.
      const rate = Math.abs(want.steer) < Math.abs(c.controls.steer) ? 11 : 7;
      c.controls = { ...want, steer: damp(c.controls.steer, want.steer, rate, dt) };
      // Held cars stand on the spot. The brake pedal alone would select reverse.
      if (!racing || c.hold > 0) {
        c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        c.scrub = 0;
      } else this.push(c, dt);
    }

    const wanted = this.cars.map((c) => {
      const v = c.body.linvel();
      return { x: v.x, z: v.z };
    });
    this.world.timestep = dt;
    this.world.step();
    this.cars.forEach((c, i) => this.read(c, wanted[i]!, dt, racing));
    this.rank();
    if (!this.setup.practice && !this.over && raceOver(this.cars.map((c) => c.progress.finish), this.time))
      this.over = verdict(this.cars.map((c) => c.progress.finish));
    return this.events;
  }

  free(): void {
    this.world.free();
  }

  private countdown(before: number): void {
    const lit = (t: number) => clamp(Math.floor((t + COUNTDOWN) / 0.7), 0, 5);
    if (this.time >= 0) return void this.emit('go', 0, 0);
    if (lit(this.time) > this.lights) {
      this.lights = lit(this.time);
      if (before < 0) this.emit('light', 0, this.lights);
    }
  }
  get lightsLit(): number {
    return this.time >= 0 ? 0 : this.lights;
  }

  private emit(type: RaceEvent['type'], car: number, power: number): void {
    const c = this.cars[car]!;
    this.events.push({ type, car, power, x: c.x, z: c.z });
  }

  private follow(c: Car): number {
    const aim = this.track.at(c.s + 14 / this.track.step, clamp(c.offset, -4, 4) * 0.8);
    const a = Math.atan2(aim.x - c.x, aim.z - c.z) - c.heading;
    return -Math.atan2(Math.sin(a), Math.cos(a)) * 3;
  }

  private view(c: Car): BotView {
    const pose = (o: Car) => ({ x: o.x, z: o.z, heading: o.heading, speed: o.forward, s: o.s, offset: o.offset });
    return { me: { ...pose(c), side: c.side, yaw: c.yaw }, others: this.cars.filter((o) => o !== c).map(pose) };
  }

  private push(c: Car, dt: number): void {
    const me = { x: c.x, z: c.z, heading: c.heading, speed: c.forward };
    let draft = 0;
    for (const o of this.cars) if (o !== c) draft = Math.max(draft, slipstream(me, { x: o.x, z: o.z, heading: o.heading, speed: o.forward }));
    c.draft = damp(c.draft, draft, 5, dt);
    const f = carForces(
      { forward: c.forward, side: c.side, yaw: c.yaw }, c.controls,
      {
        grip: this.track.grip(c.s, c.offset), draft: c.draft, damage: c.damage, grass: c.surface === 'grass',
        slope: this.track.slope(c.s) * Math.cos(c.heading - this.track.at(c.s).heading),
      },
      dt,
    );
    c.scrub = f.scrub;
    c.wheelAngle = f.wheelAngle;
    const r = right(c.heading);
    const sin = Math.sin(c.heading);
    const cos = Math.cos(c.heading);
    c.body.applyImpulse({ x: (sin * f.forward + r.x * f.side) * dt, y: 0, z: (cos * f.forward + r.z * f.side) * dt }, true);
    // Rightward yaw is a negative turn about the up axis.
    c.body.applyTorqueImpulse({ x: 0, y: -f.moment * dt, z: 0 }, true);
    c.ax = damp(c.ax, f.forward / CAR.mass, 7, dt);
    c.ay = damp(c.ay, f.side / CAR.mass, 7, dt);
  }

  private read(c: Car, wanted: { x: number; z: number }, dt: number, racing: boolean): void {
    const t = c.body.translation();
    const q = c.body.rotation();
    const v = c.body.linvel();
    c.px = c.x; c.pz = c.z; c.pHeading = c.heading;
    c.x = t.x; c.z = t.z;
    c.heading = 2 * Math.atan2(q.y, q.w);
    const r = right(c.heading);
    c.forward = v.x * Math.sin(c.heading) + v.z * Math.cos(c.heading);
    c.side = v.x * r.x + v.z * r.z;
    c.yaw = -c.body.angvel().y;

    // Whatever changed the speed beyond our own forces was a collision.
    const dv = Math.hypot(v.x - wanted.x, v.z - wanted.z);
    if (dv > 1.2) {
      this.emit('hit', c.id, dv);
      if (c.progress.finish === null) c.damage = addDamage(c.damage, dv);
      if (dv > HARD_HIT) c.cleanLap = false;
    }

    const from = c.s;
    Object.assign(c, this.track.locate(c.x, c.z, from));
    c.surface = this.track.surface(c.offset);
    c.wet = this.track.wet(c.s, c.offset);
    if (!racing) return;
    const was = c.progress.finish;
    if (advance(c.progress, from, c.s, FRAMES, this.time, dt, this.setup.laps)) {
      c.damage = repair(c.damage, c.cleanLap);
      c.cleanLap = true;
      this.emit(was === null && c.progress.finish !== null ? 'finish' : 'lap', c.id, c.progress.lap);
    }
    const facing = Math.cos(c.heading - this.track.at(c.s).heading);
    c.wrongWay = facing < -0.3 && c.forward > 3 ? c.wrongWay + dt : 0;
    // Bots free themselves the same way a player can.
    const blocked = c.bot && c.progress.finish === null && c.hold === 0 && (Math.abs(c.forward) < 1.5 || facing < 0);
    c.stuck = blocked ? c.stuck + dt : 0;
    if (c.stuck > 2.5) this.reset(c);
  }

  /** Puts the car back on the centre line where it is now. It costs the hold time and all speed. */
  private reset(c: Car): void {
    if (c.hold > 0) return;
    let s = c.s;
    // Never drop a car onto another one.
    for (let i = 0; i < 6 && this.cars.some((o) => o !== c && Math.abs(loopDelta(s, o.s, FRAMES)) * this.track.step < 6 && Math.abs(o.offset) < 2.6); i++)
      s -= 7 / this.track.step;
    const p = this.track.at(s, 0);
    c.body.setTranslation({ x: p.x, y: 0, z: p.z }, true);
    c.body.setRotation({ x: 0, y: Math.sin(p.heading / 2), z: 0, w: Math.cos(p.heading / 2) }, true);
    c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    c.x = c.px = p.x; c.z = c.pz = p.z; c.heading = c.pHeading = p.heading;
    c.forward = c.side = c.yaw = c.stuck = 0;
    c.s = ((s % FRAMES) + FRAMES) % FRAMES;
    c.offset = 0;
    c.hold = RESET_HOLD;
    this.emit('reset', c.id, 0);
  }

  private rank(): void {
    const by = order(this.cars.map((c) => ({ finish: c.progress.finish, distance: raceDistance(c.progress, c.s, FRAMES) })));
    by.forEach((car, i) => { this.cars[car]!.place = i + 1; });
  }

  private buildWalls(R: Rapier): void {
    const { track } = this;
    const span = 6;
    for (const side of [-1, 1])
      for (let i = 0; i < FRAMES; i += span) {
        const a = track.at(i, side * track.wall);
        const b = track.at(i + span, side * track.wall);
        const h = Math.atan2(b.x - a.x, b.z - a.z);
        const half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
        const r = right(h);
        // Thick blocks set back from the face, so a fast car cannot tunnel through.
        const back = side * 1;
        this.world.createCollider(
          R.ColliderDesc.cuboid(1, 1, half + 0.05)
            .setTranslation((a.x + b.x) / 2 + r.x * back, 0, (a.z + b.z) / 2 + r.z * back)
            .setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) })
            .setFriction(0.12)
            .setRestitution(0.12),
        );
      }
  }
}
