/** Order, results and closing time, the same for every race. */
export const FINISH_WINDOW = 45;

export interface Standing {
  finish: number | null;
  distance: number;
}
/** Racer indices, leader first. Finished racers rank by time, the rest by distance. */
export function order(racers: readonly Standing[]): number[] {
  return racers
    .map((_, i) => i)
    .sort((a, b) => {
      const A = racers[a]!;
      const B = racers[b]!;
      if (A.finish !== null || B.finish !== null) return (A.finish ?? Infinity) - (B.finish ?? Infinity) || a - b;
      return B.distance - A.distance || a - b;
    });
}

export interface Verdict {
  outcome: 'win' | 'lose' | 'draw';
  /** The player's milliseconds, or null when they never finished. */
  time: number | null;
}
/** Decides the race for the player, who is always the first racer. */
export function verdict(finishes: readonly (number | null)[]): Verdict {
  const ms = finishes.map((f) => (f === null ? null : Math.round(f * 1000)));
  const time = ms[0] ?? null;
  const best = Math.min(...ms.map((t) => t ?? Infinity));
  if (best === Infinity) return { outcome: 'draw', time };
  if (time !== best) return { outcome: 'lose', time };
  return { outcome: ms.filter((t) => t === best).length > 1 ? 'draw' : 'win', time };
}

/** The race closes when the player is home, or a while after the first finisher. */
export function raceOver(finishes: readonly (number | null)[], time: number): boolean {
  if (finishes[0] !== null) return true;
  return time > Math.min(...finishes.map((f) => f ?? Infinity)) + FINISH_WINDOW;
}

export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
