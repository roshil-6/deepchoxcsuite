import type { Rapier } from '@/sdk/physics';
import { loopDelta } from '@/sdk/circuit';
import { clamp, damp } from '@/sdk/math';
import { createRng } from '@/sdk/rng';
import type { Difficulty } from '@/sdk/types';
import { BotDrifter, type Driven } from '../ai';
import { bank, CAR, carForces, clip, COUNTDOWN, drop, newCombo, ROUND, SCORE, slipAngle, stepCombo, verdict, type Combo, type ComboEvent, type Controls, type Verdict } from '../logic';
import { FRAMES, type Course } from './track';

type Body = InstanceType<Rapier['RigidBody']>;

export interface Car extends Driven {
  id: number;
  human: boolean;
  body: Body;
  bot: BotDrifter | null;
  controls: Controls;
  combo: Combo;
  /** Previous pose, for interpolation between fixed steps. */
  px: number; pz: number; pHeading: number;
  /** Slip angle in degrees. */
  angle: number;
  slide: number; wheelAngle: number;
  ax: number; ay: number;
  place: number;
  stuck: number; hold: number; wrongWay: number;
  /** Last clip zone taken, and when. */
  zone: number; zoneAt: number;
  /** Seconds since the last hard touch, so one scrape counts once. */
  since: number;
}

export type RoundEvent = { car: number; x: number; z: number; points: number; type: ComboEvent['type'] | 'light' | 'go' | 'hit' | 'reset' | 'end' };
export interface RoundSetup {
  bots: number;
  difficulty: Difficulty;
  seed: number;
  /** Skips the countdown and never ends. */
  practice?: boolean;
  seconds?: number;
}
const RESET_HOLD = 1;
const right = (h: number) => ({ x: -Math.cos(h), z: Math.sin(h) });

/** One round: Rapier bodies pushed by the pure rules in logic.ts. Runs with no renderer. */
export class Round {
  readonly cars: Car[] = [];
  /** Seconds since the start. Negative during the countdown. */
  time: number;
  over: Verdict | null = null;
  readonly seconds: number;
  private readonly world: InstanceType<Rapier['World']>;
  private readonly walls = new Set<number>();
  private events: RoundEvent[] = [];
  private lights = 0;

  constructor(R: Rapier, readonly course: Course, readonly setup: RoundSetup) {
    this.time = setup.practice ? 0 : -COUNTDOWN;
    this.seconds = setup.seconds ?? ROUND;
    this.world = new R.World({ x: 0, y: 0, z: 0 });
    this.buildWalls(R);
    const rng = createRng(setup.seed).fork('bots');
    for (let i = 0; i <= setup.bots; i++) {
      const human = i === 0;
      // The player starts at the back, with clear road and every rival in sight.
      const slot = human ? setup.bots : i - 1;
      const p = course.at(-(5 + slot * 9) / course.step, slot % 2 ? 2.4 : -2.4);
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, 0, p.z).setRotation({ x: 0, y: Math.sin(p.heading / 2), z: 0, w: Math.cos(p.heading / 2) })
          .enabledTranslations(true, false, true).enabledRotations(false, true, false)
          .setAdditionalMassProperties(CAR.mass, { x: 0, y: 0, z: 0 }, { x: CAR.inertia, y: CAR.inertia, z: CAR.inertia }, { x: 0, y: 0, z: 0, w: 1 })
          .setCcdEnabled(true).setCanSleep(false),
      );
      const edge = 0.3;
      this.world.createCollider(R.ColliderDesc.roundCuboid(CAR.halfWidth - edge, 0.5, CAR.halfLength - edge, edge).setDensity(0).setFriction(0.2).setRestitution(0.2), body);
      this.cars.push({
        id: i, human, body, bot: human ? null : new BotDrifter(course, setup.difficulty, rng.fork(`bot${i}`)),
        controls: { steer: 0, throttle: 0, brake: 0, handbrake: false }, combo: newCombo(),
        px: p.x, pz: p.z, pHeading: p.heading, x: p.x, z: p.z, heading: p.heading, forward: 0, side: 0, yaw: 0, turning: 0, ...course.locate(p.x, p.z),
        angle: 0, slide: 0, wheelAngle: 0, ax: 0, ay: 0, place: slot + 1, stuck: 0, hold: 0, wrongWay: 0, zone: -1, zoneAt: -99, since: 9,
      });
    }
  }

  get left(): number { return Math.max(0, this.seconds - Math.max(0, this.time)); }
  score(c: Car): number { return c.combo.banked + Math.round(c.combo.open); }

  step(dt: number, input: Controls & { reset?: boolean }): RoundEvent[] {
    this.events = [];
    this.time += dt;
    const lit = clamp(Math.floor((this.time + COUNTDOWN) / 0.8), 0, 3);
    if (this.time >= 0 && this.time - dt < 0) this.emit('go', this.cars[0]!, 0);
    else if (this.time < 0 && lit > this.lights) this.emit('light', this.cars[0]!, (this.lights = lit));
    const racing = this.time >= 0;

    for (const c of this.cars) {
      c.hold = Math.max(0, c.hold - dt);
      let want: Controls = { steer: 0, throttle: 0, brake: 1, handbrake: false };
      if (this.over) want = { steer: c.controls.steer * 0.9, throttle: 0, brake: 0.3, handbrake: false };
      else if (racing && c.hold === 0) {
        want = c.bot ? c.bot.drive(dt, c, this.cars.filter((o) => o !== c)) : c.human ? input : want;
        if (c.human && input.reset) this.reset(c);
      }
      const rate = Math.abs(want.steer) < Math.abs(c.controls.steer) ? 14 : 10;
      c.controls = { ...want, steer: damp(c.controls.steer, want.steer, rate, dt) };
      if (!racing || c.hold > 0) {
        c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        c.slide = 0;
      } else this.push(c, dt);
    }
    const wanted = this.cars.map((c) => { const v = c.body.linvel(); return { x: v.x, z: v.z }; });
    this.world.timestep = dt;
    this.world.step();
    this.cars.forEach((c, i) => this.read(c, wanted[i]!, dt, racing));
    const by = [...this.cars].sort((a, b) => this.score(b) - this.score(a) || a.id - b.id);
    if (racing) by.forEach((c, i) => { c.place = i + 1; });
    if (racing && !this.setup.practice && !this.over && this.time >= this.seconds) {
      // Whatever is open when the clock stops is safe.
      for (const c of this.cars) for (const e of bank(c.combo)) this.emit(e.type, c, e.points);
      this.over = verdict(this.cars.map((c) => c.combo.banked));
      this.emit('end', this.cars[0]!, 0);
    }
    return this.events;
  }
  free(): void { this.world.free(); }

  private emit(type: RoundEvent['type'], c: Car, points: number): void { this.events.push({ type, car: c.id, points, x: c.x, z: c.z }); }

  private push(c: Car, dt: number): void {
    const slope = this.course.slope(c.s) * Math.cos(c.heading - this.course.at(c.s).heading);
    const f = carForces(c, c.controls, this.course.grip(c.s, c.offset), slope, dt);
    c.slide = f.slide;
    c.wheelAngle = f.wheelAngle;
    const r = right(c.heading);
    const [sin, cos] = [Math.sin(c.heading), Math.cos(c.heading)];
    c.body.applyImpulse({ x: (sin * f.forward + r.x * f.side) * dt, y: 0, z: (cos * f.forward + r.z * f.side) * dt }, true);
    // Rightward yaw is a negative turn about the up axis.
    c.body.applyTorqueImpulse({ x: 0, y: -f.moment * dt, z: 0 }, true);
    c.ax = damp(c.ax, f.forward / CAR.mass, 7, dt);
    c.ay = damp(c.ay, f.side / CAR.mass, 7, dt);
    // How fast the car's path turns, whichever way the nose points.
    const v2 = Math.max(9, c.forward ** 2 + c.side ** 2);
    c.turning = damp(c.turning, (f.side * c.forward - f.forward * c.side) / CAR.mass / v2, 14, dt);
  }

  private touchesWall(c: Car): boolean {
    let hit = false;
    const mine = c.body.collider(0);
    this.world.contactPairsWith(mine, (o) => { hit ||= this.walls.has(o.handle); });
    return hit;
  }

  private read(c: Car, wanted: { x: number; z: number }, dt: number, racing: boolean): void {
    const [t, q, v] = [c.body.translation(), c.body.rotation(), c.body.linvel()];
    c.px = c.x; c.pz = c.z; c.pHeading = c.heading;
    c.x = t.x; c.z = t.z;
    c.heading = 2 * Math.atan2(q.y, q.w);
    const r = right(c.heading);
    c.forward = v.x * Math.sin(c.heading) + v.z * Math.cos(c.heading);
    c.side = v.x * r.x + v.z * r.z;
    c.yaw = -c.body.angvel().y;
    c.angle = slipAngle(c);
    c.since += dt;
    Object.assign(c, this.course.locate(c.x, c.z, c.s));
    if (!racing) return;

    const live = !this.over;
    const say = (list: ComboEvent[]) => list.forEach((e) => this.emit(e.type, c, e.points));
    // Whatever changed the speed beyond our own forces was a knock.
    const dv = Math.hypot(v.x - wanted.x, v.z - wanted.z);
    if (dv > SCORE.tap) {
      if (c.since > 0.25) this.emit('hit', c, dv);
      c.since = 0;
      // Walls shove a car, they do not turn it into a spinning top.
      const w = c.body.angvel().y;
      if (Math.abs(w) > 1.2) { c.body.setAngvel({ x: 0, y: Math.sign(w) * 1.2, z: 0 }, true); c.yaw = clamp(c.yaw, -1.2, 1.2); }
      if (live && this.touchesWall(c)) say(drop(c.combo));
    }
    const speed = Math.hypot(c.forward, c.side);
    if (live) {
      say(stepCombo(c.combo, c.angle, speed, Math.abs(c.offset) < this.course.def.halfWidth + 0.7, dt));
      // The nose or the tail may take the clip, whichever is nearer the corner.
      const zone = this.course.zoneAt(c.s, c.offset);
      if (zone >= 0 && c.combo.drifting && (zone !== c.zone || this.time - c.zoneAt > 12)) {
        c.zone = zone;
        c.zoneAt = this.time;
        say(clip(c.combo));
      }
    }
    const facing = Math.cos(c.heading - this.course.at(c.s).heading);
    c.wrongWay = facing < -0.3 && c.forward > 3 ? c.wrongWay + dt : 0;
    c.stuck = c.bot && live && c.hold === 0 && (speed < 1.5 || facing < -0.2) ? c.stuck + dt : 0;
    if (c.stuck > 1.8) this.reset(c);
  }

  /** Puts the car back on the road where it is now. The open combo is lost. */
  private reset(c: Car): void {
    if (c.hold > 0) return;
    let s = c.s;
    for (let i = 0; i < 6 && this.cars.some((o) => o !== c && Math.abs(loopDelta(s, o.s, FRAMES)) * this.course.step < 6 && Math.abs(o.offset) < 2.8); i++) s -= 7 / this.course.step;
    const p = this.course.at(s, 0);
    c.body.setTranslation({ x: p.x, y: 0, z: p.z }, true);
    c.body.setRotation({ x: 0, y: Math.sin(p.heading / 2), z: 0, w: Math.cos(p.heading / 2) }, true);
    c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    Object.assign(c, { x: p.x, px: p.x, z: p.z, pz: p.z, heading: p.heading, pHeading: p.heading, forward: 0, side: 0, yaw: 0, turning: 0, stuck: 0, hold: RESET_HOLD, offset: 0, s: ((s % FRAMES) + FRAMES) % FRAMES });
    for (const e of drop(c.combo)) this.emit(e.type, c, e.points);
    this.emit('reset', c, 0);
  }

  private buildWalls(R: Rapier): void {
    const { course } = this;
    const span = 4;
    for (const side of [-1, 1]) for (let i = 0; i < FRAMES; i += span) {
      const a = course.at(i, side * course.wall);
      const b = course.at(i + span, side * course.wall);
      const h = Math.atan2(b.x - a.x, b.z - a.z);
      const r = right(h);
      // Thick blocks set back from the face, so a fast car cannot tunnel through.
      const wall = this.world.createCollider(
        R.ColliderDesc.cuboid(1, 1, Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.05)
          .setTranslation((a.x + b.x) / 2 + r.x * side, 0, (a.z + b.z) / 2 + r.z * side)
          .setRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }).setFriction(0.05).setRestitution(0.1),
      );
      this.walls.add(wall.handle);
    }
  }
}
