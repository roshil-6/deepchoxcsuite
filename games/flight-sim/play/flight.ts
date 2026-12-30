import { Quaternion, Vector3 } from 'three';
import { clamp } from '@/sdk/math';
import { createNoise2, type Noise2 } from '@/sdk/noise';
import type { Difficulty } from '@/sdk/types';
import { handle, type Help, type Memory, type Stick } from './assist';
import { attitude, fly, FUEL_SECONDS, HARD_TOUCH, landingScore, ringScore, type Air, type Airframe, type Attitude, type Controls, type Touchdown } from '../logic';
import { Mission } from './missions';
import { getPlane, type PlaneSpec } from './planes';

export const WEATHER: Record<Difficulty, { wind: number; gust: number; ring: number }> = {
  easy: { wind: 1.5, gust: 0.25, ring: 56 },
  medium: { wind: 4.5, gust: 1.1, ring: 44 },
  hard: { wind: 7.5, gust: 2.2, ring: 34 },
};
export interface Obstacle { x: number; z: number; y: number; r: number; h: number }
export interface FlightEvent { type: 'ring' | 'miss' | 'touch' | 'crash' | 'splash' | 'liftoff' | 'fuel' | 'stopped'; value: number; x: number; y: number; z: number }
export type Ending =
  | { type: 'landed'; rings: number; landing: ReturnType<typeof landingScore>; total: number }
  | { type: 'crash' | 'splash' | 'away' | 'lost' };

export interface FlightSetup { difficulty: Difficulty; seed: number; practice?: boolean; plane?: string }
const HASH = 40;

/** One flight from the start line to a stop, a crash or an empty tank. Runs with no renderer. */
export class Flight {
  readonly plane: Airframe;
  readonly before = { pos: new Vector3(), q: new Quaternion() };
  time = 0;
  air: Air = { lift: 0, drag: 0, thrust: 0, alpha: 0, beta: 0, airspeed: 0, stall: 0 };
  controls: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 1, flaps: 0 };
  view: Attitude;
  grounded: boolean;
  ring = 0;
  /** Points per ring, or null while it is still ahead. */
  readonly results: (number | null)[];
  touch: Touchdown | null = null;
  flown = false;
  over: Ending | null = null;
  outside = 0;
  /** Whether landing help was on at any moment of the final approach. */
  helped = false;
  readonly ringRadius: number;
  readonly spec: PlaneSpec;
  /** Wheels: 0 folded away, 1 down. They move by themselves. */
  gear = 1;
  private lower = true;
  /** Seconds of steady, slow descent. */
  private sinking = 0;
  readonly wind = new Vector3();
  private readonly memory: Memory = { climb: 0 };
  private readonly noise: Noise2;
  private still = 0;
  private aloft = 0;
  private events: FlightEvent[] = [];
  private readonly grid = new Map<number, Obstacle[]>();
  private readonly weather;

  constructor(readonly mission: Mission, readonly setup: FlightSetup, obstacles: readonly Obstacle[] = []) {
    this.weather = WEATHER[setup.difficulty];
    this.spec = getPlane(setup.plane ?? '');
    this.ringRadius = this.weather.ring * mission.scale;
    this.results = mission.rings.map(() => null);
    this.noise = createNoise2(setup.seed);
    const { from, def } = mission;
    const heading = from ? from.heading : Math.atan2(mission.route[4]!.x - def.air!.x, mission.route[4]!.z - def.air!.z);
    const back = from ? 40 * mission.scale - from.length / 2 : 0;
    const pos = from ? new Vector3(from.x + Math.sin(heading) * back, from.y + this.spec.stance - 0.01, from.z + Math.cos(heading) * back) : new Vector3(def.air!.x, def.air!.y, def.air!.z);
    const speed = from ? 0 : def.air!.speed;
    this.plane = {
      spec: this.spec, spoilers: 0, pos, vel: new Vector3(Math.sin(heading) * speed, 0, Math.cos(heading) * speed), q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading),
      rate: { pitch: 0, yaw: 0, roll: 0 }, engine: from ? 0 : 0.5, flaps: 0, trim: 0.03,
    };
    this.grounded = from !== null;
    this.flown = from === null;
    if (!from && this.spec.jet) { this.gear = 0; this.lower = false; }
    this.view = attitude(this.plane);
    this.before.pos.copy(pos);
    this.before.q.copy(this.plane.q);
    // The wind blows mostly across the runway, from a side the seed decides.
    const side = this.noise(3.3, 7.7) > 0 ? 1 : -1;
    const across = mission.to.heading + (Math.PI / 2) * side + this.noise(9.1, 2.2) * 0.8;
    this.wind.set(Math.sin(across), 0, Math.cos(across)).multiplyScalar(this.weather.wind);
    for (const o of obstacles) for (let i = Math.floor((o.x - o.r - 6) / HASH); i <= Math.floor((o.x + o.r + 6) / HASH); i++)
      for (let j = Math.floor((o.z - o.r - 6) / HASH); j <= Math.floor((o.z + o.r + 6) / HASH); j++) {
        const list = this.grid.get(i * 4096 + j);
        if (list) list.push(o);
        else this.grid.set(i * 4096 + j, [o]);
      }
  }

  get fuel(): number { return clamp(1 - this.time / FUEL_SECONDS, 0, 1); }
  get score(): number { return this.results.reduce<number>((a, b) => a + (b ?? 0), 0); }

  step(dt: number, stick: Stick, help: Help): FlightEvent[] {
    this.events = [];
    if (this.over) return this.events;
    const { plane: p, mission, weather } = this;
    const had = this.fuel;
    this.time += dt;
    if (had > 0 && this.fuel === 0) this.emit('fuel', 0);
    this.before.pos.copy(p.pos);
    this.before.q.copy(p.q);
    const c = handle(p, stick, help, this.memory, mission.to, this.grounded, this.air.airspeed, this.air.alpha, dt);
    if (this.fuel === 0) c.throttle = 0;
    this.controls = c;
    if (help.landing && !this.grounded && this.ring >= mission.rings.length - 1) this.helped = true;

    // Gusts grow with height, and calm down in the lee of the ground.
    const over = p.pos.y - mission.height(p.pos.x, p.pos.z);
    const k = weather.gust * clamp(over / 60, 0.15, 1);
    const t = this.time;
    const gust = new Vector3(this.noise(t * 0.5, 1.5) * 2, this.noise(t * 0.7, 5.5) * 1.3, this.noise(t * 0.5, 9.5) * 2).multiplyScalar(k)
      .addScaledVector(this.wind, clamp(over / 25, 0.45, 1));
    const rough = this.noise(t * 1.7, 20.5) * k;
    let sink = 0;
    let wheels = 0;
    for (let i = 0; i < 2; i++) {
      const s = fly(p, c, gust, rough, mission, dt / 2);
      this.air = s.air;
      sink = Math.max(sink, s.sink);
      wheels = Math.max(wheels, s.wheels);
    }
    this.view = attitude(p);
    this.wheels(dt, over);
    this.rings();
    this.landing(wheels, sink, dt);
    if (!this.over) this.collide();
    if (!this.over) this.limits(dt);
    return this.events;
  }

  private emit(type: FlightEvent['type'], value: number): void {
    const { x, y, z } = this.plane.pos;
    this.events.push({ type, value, x, y, z });
  }
  private end(e: Ending): void {
    if (this.setup.practice) return;
    this.over = e;
  }

  /** Jets fold their wheels away once they climb, and lower them for an approach. A short dip after take-off is not one. */
  private wheels(dt: number, over: number): void {
    if (!this.spec.jet) return;
    const { y } = this.plane.vel;
    this.sinking = y < -1.5 && over < 260 && this.air.airspeed < this.spec.liftoff * 1.35 ? this.sinking + dt : 0;
    if (this.grounded || this.sinking > 5 || (y < -0.5 && over < 35)) this.lower = true;
    else if (over > 45 && y > 1) this.lower = false;
    this.gear = clamp(this.gear + (this.lower ? dt : -dt) / 6, 0, 1);
  }

  private rings(): void {
    const { mission } = this;
    const r = mission.rings[this.ring];
    if (!r || this.setup.practice) return;
    const ahead = (q: Vector3) => ((q.x - r.x) * Math.sin(r.heading) + (q.z - r.z) * Math.cos(r.heading)) * Math.cos(r.climb) + (q.y - r.y) * Math.sin(r.climb);
    const [a, b] = [ahead(this.before.pos), ahead(this.plane.pos)];
    const { x, y, z } = this.plane.pos;
    const gap = Math.hypot(x - r.x, y - r.y, z - r.z);
    if (a < 0 && b >= 0 && gap < 900 * mission.scale) {
      const points = ringScore(gap / this.ringRadius, this.results.length);
      this.results[this.ring++] = points;
      this.emit(points ? 'ring' : 'miss', points);
    } else if (b > 260 * mission.scale && gap < 1200 * mission.scale) {
      this.results[this.ring++] = 0;
      this.emit('miss', 0);
    }
  }

  private landing(wheels: number, sink: number, dt: number): void {
    const { plane: p, mission } = this;
    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (wheels === 0) {
      this.aloft += dt;
      if (this.aloft > 0.35) this.grounded = false;
      if (this.aloft > 2 && !this.flown) { this.flown = true; this.emit('liftoff', 0); }
      this.still = 0;
      return;
    }
    const hit = this.aloft > 0.12;
    this.aloft = 0;
    this.grounded = true;
    const strip = mission.stripAt(p.pos.x, p.pos.z);
    if (hit) {
      this.emit('touch', sink);
      if (sink > HARD_TOUCH || (!strip && mission.slope(p.pos.x, p.pos.z) > 0.3)) { this.crash('crash'); return; }
      if (this.flown && strip === mission.to) {
        const { along, offset } = Mission.on(strip, p.pos.x, p.pos.z);
        if (this.touch) { this.touch.bounces++; this.touch.sink = Math.max(this.touch.sink, sink); }
        else {
          const off = this.view.heading - strip.heading;
          this.touch = { sink, offset, along, skew: Math.atan2(Math.sin(off), Math.cos(off)), bounces: 0 };
        }
      }
    }
    if (!this.flown) return;
    this.still = speed < 2.5 ? this.still + dt : 0;
    if (this.still < 0.8) return;
    if (strip === mission.to && this.touch) {
      const landing = landingScore(this.touch, strip);
      const rings = this.score;
      this.emit('stopped', landing.total);
      this.end({ type: 'landed', rings, landing, total: rings + Math.round(landing.total * (this.helped ? 0.5 : 1)) });
    } else this.end({ type: 'away' });
  }

  private crash(type: 'crash' | 'splash'): void {
    this.emit(type, this.plane.vel.length());
    this.end({ type });
  }

  private readonly point = new Vector3();
  private collide(): void {
    const { plane: p, mission } = this;
    for (const [x, y, z] of this.spec.hull) {
      const q = this.point.set(x, y, z).applyQuaternion(p.q).add(p.pos);
      const g = mission.height(q.x, q.z);
      if (g < 0 && q.y < 0.1) return this.crash('splash');
      if (q.y < g) return this.crash('crash');
      for (const o of this.grid.get(Math.floor(q.x / HASH) * 4096 + Math.floor(q.z / HASH)) ?? [])
        if (q.y < o.y + o.h && (q.x - o.x) ** 2 + (q.z - o.z) ** 2 < o.r * o.r) return this.crash('crash');
    }
  }

  private limits(dt: number): void {
    const { x, y, z } = this.plane.pos;
    const out = Math.max(Math.abs(x), Math.abs(z)) > this.mission.size / 2 - 500 || y > this.mission.ceiling;
    this.outside = out ? this.outside + dt : 0;
    if (this.outside > 20) this.end({ type: 'lost' });
    // A plane that never leaves the ground still runs out of time.
    if (this.fuel === 0 && this.grounded && this.plane.vel.length() < 2.5) this.end({ type: this.flown ? 'away' : 'lost' });
  }
}
