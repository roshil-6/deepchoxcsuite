import { clamp, damp, smoothstep } from '@/sdk/math';
import { GRAVITY, WATER, type Track } from './play/track';

export * from '@/sdk/race';

/** The same machine for everyone. Lengths in metres from the centre of mass, forces in newtons. */
export const BIKE = {
  mass: 190, inertia: 46,
  rear: -0.68, front: 0.74, mount: -0.06, wheel: 0.33,
  travel: 0.32, spring: 8200, damping: 820, stop: 90_000,
  force: 1750, power: 19_500, brake: 2300, grip: 1.15, drag: 0.78, roll: 60,
  /** Turning the rider can do in the air, in radians per second squared. */
  twist: 11, spin: 6.2,
};
export const LANES = 6;
export const laneOf = (id: number) => 2.4 - id * 0.92;
export const COUNTDOWN = 3.4;
const BOOST_SECONDS = 2;
const HEAD = { x: -0.04, y: 0.86 };
const BODY = [{ x: 0.62, y: 0.38 }, { x: -0.86, y: 0.3 }, { x: 0.05, y: -0.42 }];
const DOWN = 1.7;

export interface Controls { throttle: number; brake: number; /** -1 leans back, 1 leans forward. */ lean: number; boost: boolean }
export const IDLE: Controls = { throttle: 0, brake: 0, lean: 0, boost: false };
export interface Wheel { /** 0 fully out to 1 fully in. */ squash: number; touching: boolean; load: number; slip: number; spin: number }

export interface Bike {
  x: number; y: number; angle: number;
  vx: number; vy: number; w: number;
  rear: Wheel; front: Wheel;
  controls: Controls;
  /** Seconds since either wheel last touched. */
  air: number;
  /** Angle at take-off, for counting flips. */
  from: number;
  boost: number; boosting: boolean;
  /** Seconds left lying on the ground, or 0 while riding. */
  down: number;
  /** Seconds left at rest after being put back. */
  hold: number;
  stuck: number;
  lean: number;
  /** Totals for the result. */
  airTime: number; flips: number; clean: number; crashes: number;
  finish: number | null;
}
export type BikeEvent =
  | { type: 'launch' }
  | { type: 'land'; grade: Grade; flips: number; impact: number }
  | { type: 'crash'; impact: number; splash: boolean }
  | { type: 'restart' };
export type Grade = 'clean' | 'fair' | 'rough';

const wheel = (): Wheel => ({ squash: 0.35, touching: true, load: 0, slip: 0, spin: 0 });
export const RIDE = 0.61;
export function newBike(track: Track, x: number): Bike {
  return {
    x, y: track.height(x) + RIDE, angle: Math.atan(track.slope(x, 0.7)), vx: 0, vy: 0, w: 0, rear: wheel(), front: wheel(), controls: IDLE,
    air: 0, from: 0, boost: 0.25, boosting: false, down: 0, hold: 0, stuck: 0, lean: 0, airTime: 0, flips: 0, clean: 0, crashes: 0, finish: null,
  };
}
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Judges a landing by how well the bike matches the ground and how hard it comes down. */
export function gradeLanding(tilt: number, impact: number): Grade | 'crash' {
  const t = Math.abs(tilt);
  if (t > 1.05 || impact > 17) return 'crash';
  if (t < 0.3 && impact < 6.5) return 'clean';
  return t > 0.6 || impact > 10.5 ? 'rough' : 'fair';
}
/** Boost earned by a landing, as a share of a full tank. */
export const boostFor = (grade: Grade, flips: number, air: number) => (grade === 'rough' ? 0 : flips * 0.4 + (grade === 'clean' ? 0.1 + Math.min(0.12, air * 0.07) : 0));

/** Moves one bike by `dt`: two sprung wheels on a rigid frame, pushed by engine, brakes, drag and the rider's weight. */
export function stepBike(b: Bike, track: Track, want: Controls, dt: number): BikeEvent[] {
  const events: BikeEvent[] = [];
  b.hold = Math.max(0, b.hold - dt);
  if (b.down > 0) {
    b.down -= dt;
    tumble(b, track, dt);
    if (b.down <= 0) { restart(b, track); events.push({ type: 'restart' }); }
    return events;
  }
  b.controls = b.hold > 0 ? { ...IDLE, brake: 1 } : want;
  const c = b.controls;
  b.lean = damp(b.lean, c.lean, 14, dt);
  b.boosting = c.boost && b.boost > 0 && c.throttle > 0;
  if (b.boosting) b.boost = Math.max(0, b.boost - dt / BOOST_SECONDS);

  const wasAir = b.air;
  const falling = { vx: b.vx, vy: b.vy };
  const n = 5;
  let touched = false;
  for (let i = 0; i < n; i++) touched = physics(b, track, c, dt / n) || touched;

  if (!touched) {
    if (b.air === 0) { b.from = b.angle; }
    b.air += dt;
    b.airTime += dt;
    if (wasAir < 0.12 && b.air >= 0.12) events.push({ type: 'launch' });
  } else if (wasAir > 0) {
    b.air = 0;
    if (wasAir > 0.3) {
      const slope = track.slope(b.x, 0.7);
      const tilt = wrap(b.angle - Math.atan(slope));
      const impact = Math.max(0, (falling.vx * slope - falling.vy) / Math.hypot(1, slope));
      const grade = gradeLanding(tilt, impact);
      if (grade === 'crash') return [...events, crash(b, impact, false)];
      const flips = Math.abs(Math.round((b.angle - tilt - b.from) / (Math.PI * 2)));
      b.flips += flips;
      if (grade === 'clean' && wasAir > 0.45) b.clean++;
      b.boost = Math.min(1, b.boost + (wasAir > 0.45 ? boostFor(grade, flips, wasAir) : 0));
      if (grade === 'rough') { b.vx *= 0.72; b.w *= 0.5; }
      events.push({ type: 'land', grade, flips, impact });
    }
    b.angle = wrap(b.angle);
  }
  const head = point(b, HEAD.x + b.lean * 0.16, HEAD.y);
  if (head.y < track.height(head.x) + 0.1) return [...events, crash(b, Math.hypot(b.vx, b.vy), false)];
  // Shallow puddles splash. Deep water stops the engine.
  if (b.y < WATER + 0.25 && track.height(b.x) < WATER - 0.5) return [...events, crash(b, Math.hypot(b.vx, b.vy), true)];
  b.stuck = c.throttle > 0 && Math.hypot(b.vx, b.vy) < 0.7 && b.hold === 0 ? b.stuck + dt : 0;
  if (b.stuck > 2.5) { restart(b, track); events.push({ type: 'restart' }); }
  return events;
}

export function point(b: Bike, x: number, y: number): { x: number; y: number } {
  const [s, c] = [Math.sin(b.angle), Math.cos(b.angle)];
  return { x: b.x + x * c - y * s, y: b.y + x * s + y * c };
}

function physics(b: Bike, track: Track, c: Controls, dt: number): boolean {
  const [sin, cos] = [Math.sin(b.angle), Math.cos(b.angle)];
  let fx = 0;
  let fy = -BIKE.mass * GRAVITY;
  let torque = 0;
  const speed = Math.hypot(b.vx, b.vy);
  let touched = false;
  for (const w of [b.rear, b.front]) {
    const isRear = w === b.rear;
    const ax = isRear ? BIKE.rear : BIKE.front;
    // Wheel at full droop, then pushed back up by the ground.
    const reach = BIKE.mount - BIKE.travel;
    const hang = { x: b.x + ax * cos - reach * sin, y: b.y + ax * sin + reach * cos };
    const slope = track.slope(hang.x, 0.22);
    const l = Math.hypot(1, slope);
    const nx = -slope / l;
    const ny = 1 / l;
    const depth = (track.height(hang.x) - hang.y) * ny + BIKE.wheel;
    const up = -sin * nx + cos * ny; // how squarely the leg meets the ground
    if (depth <= 0 || up < 0.2) {
      w.touching = false;
      w.load = w.slip = 0;
      w.squash = damp(w.squash, 0, 18, dt);
      const drive = isRear && c.throttle ? 34 : 0;
      w.spin += (drive ? drive - w.spin : -w.spin * 0.3) * Math.min(1, dt * 3);
      continue;
    }
    touched = true;
    const squash = depth / up;
    const rx = hang.x - nx * BIKE.wheel - b.x;
    const ry = hang.y - ny * BIKE.wheel - b.y;
    const vx = b.vx - b.w * ry;
    const vy = b.vy + b.w * rx;
    const into = -(vx * nx + vy * ny);
    const k = Math.min(squash, BIKE.travel) / BIKE.travel;
    let load = BIKE.spring * Math.min(squash, BIKE.travel) * (0.75 + 0.9 * k * k) + BIKE.damping * (into > 0 ? 1.15 : 1) * into;
    if (squash > BIKE.travel) load += BIKE.stop * (squash - BIKE.travel) + 1500 * Math.max(0, into);
    load = Math.max(0, load);
    const along = vx * ny - vy * nx;
    let push = 0;
    if (isRear) {
      const extra = b.boosting ? 1.45 : 1;
      push += c.throttle * Math.min(BIKE.force * extra, (BIKE.power * extra) / Math.max(4, Math.abs(along)));
      push -= Math.sign(along) * Math.min(BIKE.roll, Math.abs(along) * 60);
    }
    push -= c.brake * BIKE.brake * (isRear ? 0.55 : 0.45) * clamp(along / 0.6, -1, 1);
    const most = BIKE.grip * load;
    w.slip = Math.min(1, Math.max(0, Math.abs(push) / Math.max(1, most) - 0.72));
    push = clamp(push, -most, most);
    const tx = ny;
    const ty = -nx;
    const gx = nx * load + tx * push;
    const gy = ny * load + ty * push;
    fx += gx;
    fy += gy;
    // Riders move their weight to hold the front down, so only part of the pull lifts it.
    torque += rx * (ny * load) - ry * (nx * load) + (rx * (ty * push) - ry * (tx * push)) * 0.62;
    w.touching = true;
    w.load = load;
    w.squash = damp(w.squash, Math.min(1.05, squash / BIKE.travel), 60, dt);
    w.spin = along / BIKE.wheel * (1 + w.slip * c.throttle * 0.8);
  }
  const drag = BIKE.drag * speed;
  fx -= drag * b.vx;
  fy -= drag * b.vy * 0.4;
  if (touched) {
    torque -= b.lean * 480;
    b.w *= Math.exp(-1.6 * dt);
  } else {
    // In the air: weight shift turns the bike, the spinning wheels resist, throttle and brake nudge the nose.
    const turn = -b.lean * BIKE.twist + c.throttle * 0.5 - c.brake * 1.6;
    torque += BIKE.inertia * turn;
    b.w *= Math.exp(-(Math.abs(b.lean) > 0.1 ? 0.5 : 2.2) * dt);
  }
  b.vx += (fx / BIKE.mass) * dt;
  b.vy += (fy / BIKE.mass) * dt;
  b.w = clamp(b.w + (torque / BIKE.inertia) * dt, -BIKE.spin, BIKE.spin);
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.angle += b.w * dt;
  return touched;
}

function crash(b: Bike, impact: number, splash: boolean): BikeEvent {
  b.down = DOWN;
  b.crashes++;
  b.air = 0;
  b.boosting = false;
  b.controls = IDLE;
  if (splash) { b.vx *= 0.25; b.vy *= 0.2; }
  return { type: 'crash', impact, splash };
}

/** A riderless bike: hard corners that bounce and scrape. */
function tumble(b: Bike, track: Track, dt: number): void {
  const n = 4;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    b.vy -= GRAVITY * h;
    let sunk = 0;
    for (const p of [...BODY, { x: BIKE.rear, y: -0.62 }, { x: BIKE.front, y: -0.62 }]) {
      const q = point(b, p.x, p.y);
      const deep = track.height(q.x) - q.y;
      if (deep <= 0) continue;
      const s = track.slope(q.x);
      const l = Math.hypot(1, s);
      const [nx, ny] = [-s / l, 1 / l];
      const [rx, ry] = [q.x - b.x, q.y - b.y];
      const vx = b.vx - b.w * ry;
      const vy = b.vy + b.w * rx;
      const into = vx * nx + vy * ny;
      const arm = rx * ny - ry * nx;
      const j = into < 0 ? (-1.25 * into) / (1 / BIKE.mass + (arm * arm) / BIKE.inertia) : 0;
      const along = vx * ny - vy * nx;
      const grip = clamp(-along * 40, -0.6 * j, 0.6 * j);
      const [jx, jy] = [nx * j + ny * grip, ny * j - nx * grip];
      b.vx += jx / BIKE.mass;
      b.vy += jy / BIKE.mass;
      b.w = clamp(b.w + (rx * jy - ry * jx) / BIKE.inertia, -9, 9);
      sunk = Math.max(sunk, deep);
      b.vx *= 1 - 1.4 * h;
    }
    // Pushed out of the ground gently, and never thrown higher than a hop.
    b.y += sunk * 0.2;
    if (sunk) b.vy = Math.min(b.vy, 2.6);
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.angle += b.w * h;
  }
  b.rear.squash = damp(b.rear.squash, 0, 8, dt);
  b.front.squash = damp(b.front.squash, 0, 8, dt);
  b.rear.touching = b.front.touching = false;
  b.rear.load = b.front.load = 0;
}

function restart(b: Bike, track: Track): void {
  const fresh = newBike(track, track.restart(b.x));
  const { boost, airTime, flips, clean, crashes, finish } = b;
  Object.assign(b, fresh, { boost, airTime, flips, clean, crashes, finish, hold: 0.7 });
}

/** Speed to revs through five gears, for the dial and the engine note. */
export function engine(speed: number): { gear: number; revs: number } {
  const tops = [8, 13, 18.5, 24, 34];
  const v = Math.max(0, speed);
  const i = tops.findIndex((t) => v < t);
  const gear = i < 0 ? 4 : i;
  return { gear: gear + 1, revs: clamp(0.2 + smoothstep(0, 1, v / tops[gear]!) * 0.8, 0, 1) };
}
