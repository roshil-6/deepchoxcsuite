import { createRng } from './rng';

export type Noise2 = (x: number, y: number) => number;

/** Seeded gradient noise, roughly -1..1. */
export function createNoise2(seed: number): Noise2 {
  const rng = createRng(seed);
  const perm = rng.shuffle(Array.from({ length: 256 }, (_, i) => i));
  const grads = Array.from({ length: 256 }, () => {
    const a = rng.range(0, Math.PI * 2);
    return [Math.cos(a), Math.sin(a)] as const;
  });
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (ix: number, iy: number, fx: number, fy: number) => {
    const g = grads[perm[(perm[ix & 255]! + iy) & 255]!]!;
    return g[0] * fx + g[1] * fy;
  };
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fade(fx);
    const v = fade(fy);
    const a = dot(ix, iy, fx, fy);
    const b = dot(ix + 1, iy, fx - 1, fy);
    const c = dot(ix, iy + 1, fx, fy - 1);
    const d = dot(ix + 1, iy + 1, fx - 1, fy - 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.41;
  };
}

export function fbm(noise: Noise2, x: number, y: number, octaves = 4, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * f, y * f) * amp;
    norm += amp;
    amp *= gain;
    f *= 2.03;
  }
  return sum / norm;
}
