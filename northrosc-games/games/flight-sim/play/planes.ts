/** Every aircraft as numbers. The flight rules, the helpers, the autopilot and the models all read these. */

export type PlaneId = 'light' | 'a380' | 'b777' | 'b747';
/** A springy contact point: a wheel, or the skid under the tail. */
export interface Contact { x: number; y: number; z: number; spring: number; damp: number; brakes: boolean; steers: boolean; skid: boolean }

export interface PlaneSpec {
  id: PlaneId;
  jet: boolean;
  mass: number;
  /** Wing area in square metres, and half the span in metres. */
  wing: number;
  span: number;
  /** Resistance to turning about the pitch, yaw and roll axes. */
  inertia: { x: number; y: number; z: number };
  /** Most thrust in newtons. Propellers are limited by power, jets lose thrust as they speed up. */
  thrust: number;
  power: number;
  lapse: number;
  /** How fast the engine follows the lever, per second. */
  spool: number;
  drag: number;
  induced: number;
  stallAngle: number;
  /** Lift and drag added by full flaps, and seconds to move them all the way. */
  flapLift: number;
  flapDrag: number;
  flapTime: number;
  /** Air pressure where the controls have their normal strength, and how quickly each axis answers. */
  pressure: number;
  quick: { pitch: number; roll: number; yaw: number };
  contacts: readonly Contact[];
  /** Steepest nose-up angle on the ground before the tail would scrape. */
  tail: number;
  /** Height of the origin above the ground when parked. */
  stance: number;
  /** Parts that must never touch anything. */
  hull: readonly (readonly [number, number, number])[];
  /** Speeds in m/s. */
  liftoff: number;
  cruise: number;
  approach: number;
  /** Steepest climb, descent and bank that steady flying asks for, in radians. */
  limits: { climb: number; dive: number; bank: number };
  /** How firmly steady flying corrects small errors over time. */
  settle: number;
  /** How firmly it corrects at once. */
  firm: number;
  /** Multiples of the stall speed between which steady flying lets the nose down. */
  slow: readonly [number, number];
  /** Power landing help starts from, and how much it adds for each m/s too slow. */
  carry: { power: number; gain: number };
  /** Height where landing help starts to level off, and how gently. */
  flare: { height: number; sink: number; rate: number };
}

const G = 9.81;
/** Wheels for a jet: springs sized so it sits a little into its struts. */
function gear(mass: number, stance: number, nose: number, mains: readonly (readonly [number, number])[], tail: readonly [number, number]): Contact[] {
  const stiff = mass * 42;
  const soft = mass * 9;
  const base = -stance - G / 42;
  const share = 0.9 / mains.length;
  return [
    { x: 0, y: base, z: nose, spring: stiff * 0.1, damp: soft * 0.1, brakes: false, steers: true, skid: false },
    ...mains.map(([x, z]) => ({ x, y: base, z, spring: stiff * share, damp: soft * share, brakes: true, steers: false, skid: false })),
    { x: 0, y: tail[0], z: tail[1], spring: stiff * 0.8, damp: soft * 0.8, brakes: false, steers: false, skid: true },
  ];
}
const small = (x: number, y: number, z: number, brakes: boolean, steers = false, skid = false): Contact => ({ x, y, z, spring: 62_000, damp: 6200, brakes, steers, skid });

export const LIGHT: PlaneSpec = {
  id: 'light', jet: false, mass: 1100, wing: 16, span: 5.35, inertia: { x: 2900, y: 4000, z: 1900 },
  thrust: 4000, power: 152_000, lapse: 0, spool: 2.2, drag: 0.027, induced: 0.055, stallAngle: 0.28, flapLift: 0.55, flapDrag: 0.045, flapTime: 2.5,
  pressure: 1531, quick: { pitch: 1, roll: 1, yaw: 1 },
  contacts: [small(0, -1.05, 1.55, false, true), small(1.35, -1.05, -0.35, true), small(-1.35, -1.05, -0.35, true), small(0, -0.25, -3.6, false, false, true)],
  tail: 1, stance: 1, hull: [[0, -0.55, 2.45], [0, -0.62, 0.6], [5.3, 0.25, 0.1], [-5.3, 0.25, 0.1], [0, 1.5, -3.9]],
  liftoff: 31, cruise: 56, approach: 37, limits: { climb: 0.24, dive: 0.3, bank: 0.92 }, settle: 1.1, firm: 3.2, slow: [1.38, 1.08], carry: { power: 0.32, gain: 0.09 },
  flare: { height: 14, sink: 0.45, rate: 0.3 },
};

const jet = { jet: true, power: Infinity, lapse: 300, spool: 0.7, drag: 0.026, induced: 0.045, stallAngle: 0.27, flapLift: 0.9, flapDrag: 0.055, flapTime: 7, settle: 0.9, firm: 6, slow: [1.17, 1.04], tail: 0.125 } as const;
const limits = { climb: 0.15, dive: 0.13, bank: 0.55 } as const;

/** Airbus A380-800 at a light landing weight: the widest wing, slow and steady. */
export const A380: PlaneSpec = {
  ...jet, id: 'a380', mass: 400_000, wing: 845, span: 39.9, inertia: { x: 1.16e8, y: 1.9e8, z: 8.6e7 }, thrust: 1_680_000,
  pressure: 4000, quick: { pitch: 0.75, roll: 0.2, yaw: 0.42 }, stance: 6.5,
  contacts: gear(400_000, 6.5, 28.5, [[6.2, -2.2], [-6.2, -2.2], [2.6, -5], [-2.6, -5]], [-1.7, -31]),
  hull: [[0, -3.6, 31], [0, -4.1, 8], [0, 0.4, -38], [39.5, 2.6, -14], [-39.5, 2.6, -14], [0, 17, -36]],
  liftoff: 78, cruise: 104, approach: 71, limits, carry: { power: 0.18, gain: 0.038 }, flare: { height: 30, sink: 0.8, rate: 0.23 },
};
/** Boeing 777-300ER: two very large engines and the quickest climb. */
export const B777: PlaneSpec = {
  ...jet, id: 'b777', mass: 240_000, wing: 437, span: 32.4, inertia: { x: 6.6e7, y: 1e8, z: 3.6e7 }, thrust: 1_330_000,
  pressure: 4400, quick: { pitch: 0.82, roll: 0.25, yaw: 0.46 }, stance: 5.6,
  contacts: gear(240_000, 5.6, 27, [[5.5, -3.2], [-5.5, -3.2]], [-1.4, -31]),
  hull: [[0, -2.7, 30], [0, -3.1, 6], [0, 0.6, -40], [32, 2.2, -14.5], [-32, 2.2, -14.5], [0, 12.4, -38]],
  liftoff: 84, cruise: 107, approach: 76, limits, carry: { power: 0.19, gain: 0.038 }, flare: { height: 30, sink: 0.8, rate: 0.23 },
};
/** Boeing 747-400: four engines, swept wings and the famous hump. */
export const B747: PlaneSpec = {
  ...jet, id: 'b747', mass: 260_000, wing: 541, span: 32.2, inertia: { x: 7e7, y: 1.1e8, z: 4.2e7 }, thrust: 1_400_000,
  pressure: 4000, quick: { pitch: 0.8, roll: 0.23, yaw: 0.45 }, stance: 5.4,
  contacts: gear(260_000, 5.4, 23.5, [[5.5, -1.8], [-5.5, -1.8], [1.9, -4.8], [-1.9, -4.8]], [-1.3, -29]),
  hull: [[0, -2.6, 28], [0, -3.2, 6], [0, 0.6, -38.5], [31.5, 2.5, -17], [-31.5, 2.5, -17], [0, 13.4, -37]],
  liftoff: 79, cruise: 105, approach: 71, limits, carry: { power: 0.19, gain: 0.038 }, flare: { height: 30, sink: 0.8, rate: 0.23 },
};

export const PLANES: Record<PlaneId, PlaneSpec> = { light: LIGHT, a380: A380, b777: B777, b747: B747 };
export const getPlane = (id: string): PlaneSpec => (Object.hasOwn(PLANES, id) ? PLANES[id as PlaneId] : LIGHT);
