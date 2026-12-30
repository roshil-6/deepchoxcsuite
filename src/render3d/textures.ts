import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '@/sdk/math';
import { createRng } from '@/sdk/rng';

/** Albedo, normal, and one map holding AO (red), roughness (green) and metalness (blue). */
export interface PbrMaps { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture }
export type Surface = 'asphalt' | 'grass' | 'concrete' | 'metal' | 'bark' | 'leaves' | 'dirt';

/** Tileable value noise on a `cells` x `cells` lattice, 0..1. */
function lattice(seed: number, cells: number): (u: number, v: number) => number {
  const rng = createRng(seed);
  const g = Float32Array.from({ length: cells * cells }, () => rng.next());
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let fx = x - ix;
    let fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = ix % cells;
    const x1 = (ix + 1) % cells;
    const y0 = (iy % cells) * cells;
    const y1 = ((iy + 1) % cells) * cells;
    return lerp(lerp(g[x0 + y0]!, g[x1 + y0]!, fx), lerp(g[x0 + y1]!, g[x1 + y1]!, fx), fy);
  };
}
function fractal(seed: number, cells: number, octaves: number): (u: number, v: number) => number {
  const layers = Array.from({ length: octaves }, (_, i) => lattice(seed + i * 17, cells << i));
  return (u, v) => {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    for (const f of layers) { sum += f(u, v) * amp; total += amp; amp *= 0.55; }
    return sum / total;
  };
}

type Texel = { h: number; rgb: [number, number, number]; rough: number; metal?: number };
type Recipe = { bump: number; at: (u: number, v: number) => Texel };
const mix3 = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => lerp(v, b[i]!, t)) as [number, number, number];

function recipe(kind: Surface): Recipe {
  switch (kind) {
    case 'asphalt': {
      const grit = fractal(3, 96, 2);
      const patchy = fractal(5, 4, 4);
      const crack = fractal(9, 6, 4);
      return { bump: 1.0, at: (u, v) => {
        const g = grit(u, v);
        const p = patchy(u, v);
        const line = 1 - smoothstep(0, 0.006, Math.abs(crack(u, v) - 0.5));
        const worn = line * smoothstep(0.58, 0.66, p);
        return { h: g * 0.8 + p * 0.2 - worn * 0.7, rgb: mix3([0.17, 0.17, 0.185], [0.36, 0.355, 0.36], clamp(g * 0.75 + p * 0.35 - worn * 0.5, 0, 1)), rough: 0.78 + g * 0.18 };
      } };
    }
    case 'grass': {
      const blades = fractal(21, 128, 2);
      const clump = fractal(23, 10, 3);
      return { bump: 3.2, at: (u, v) => {
        const b = blades(u, v);
        const c = clump(u, v);
        return { h: b * 0.7 + c * 0.6, rgb: mix3([0.2, 0.31, 0.1], [0.52, 0.66, 0.25], clamp(b * 0.6 + c * 0.5 - 0.05, 0, 1)), rough: 0.86 + b * 0.1 };
      } };
    }
    case 'dirt': {
      const clod = fractal(71, 14, 4);
      const crumb = fractal(73, 80, 2);
      const damp = fractal(75, 3, 4);
      const stones = lattice(77, 46);
      return { bump: 3.4, at: (u, v) => {
        const c = clod(u, v);
        const k = crumb(u, v);
        const stone = smoothstep(0.86, 0.93, stones(u, v));
        const lump = smoothstep(0.42, 0.7, c);
        return { h: lump * 0.5 + k * 0.4 + stone * 0.35, rgb: mix3(mix3([0.36, 0.3, 0.25], [0.78, 0.7, 0.62], clamp(lump * 0.35 + k * 0.45 + damp(u, v) * 0.25, 0, 1)), [0.7, 0.68, 0.66], stone * 0.7), rough: 0.84 + k * 0.14 - stone * 0.15 };
      } };
    }
    case 'concrete': {
      const fine = fractal(31, 64, 2);
      const stain = fractal(33, 3, 5);
      return { bump: 1.2, at: (u, v) => {
        const joint = Math.min(...[u, v].map((q) => Math.abs(((q * 2) % 1) - 0.5) * 2));
        const gap = smoothstep(0.965, 0.99, 1 - joint);
        const s = stain(u, v);
        return { h: fine(u, v) * 0.35 - gap * 0.9, rgb: mix3([0.34, 0.34, 0.37], [0.6, 0.59, 0.58], clamp(s * 1.1 - gap * 0.6, 0, 1)), rough: 0.72 + s * 0.2 };
      } };
    }
    case 'metal': {
      const streak = fractal(41, 4, 2);
      const brush = lattice(43, 128);
      return { bump: 0.7, at: (u, v) => {
        const b = brush(u * 0.0625, v);
        const s = streak(u, v);
        return { h: b * 0.4, rgb: mix3([0.62, 0.64, 0.68], [0.82, 0.83, 0.85], b * 0.6 + s * 0.4), rough: 0.28 + s * 0.24, metal: 0.92 };
      } };
    }
    case 'bark': {
      const ridge = fractal(51, 8, 4);
      return { bump: 5, at: (u, v) => {
        const r = Math.abs(ridge(u, v * 0.5) - 0.5) * 2;
        return { h: r, rgb: mix3([0.16, 0.11, 0.075], [0.42, 0.32, 0.23], r), rough: 0.92 };
      } };
    }
    case 'leaves': {
      const leaf = fractal(61, 28, 3);
      return { bump: 4, at: (u, v) => {
        const l = leaf(u, v);
        const k = smoothstep(0.3, 0.72, l);
        return { h: k, rgb: mix3([0.36, 0.4, 0.3], [1, 1, 0.9], k), rough: 0.74 + (1 - k) * 0.2 };
      } };
    }
  }
}

/** Draws a complete material from noise. AO is baked from how far each point sits below its surroundings. */
export function createPbr(kind: Surface, size: number, anisotropy: number): PbrMaps {
  const { at, bump } = recipe(kind);
  const n = size * size;
  const height = new Float32Array(n);
  const albedo = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4);
  const orm = new Uint8Array(n * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const t = at(x / size, y / size);
    height[i] = t.h;
    albedo.set([t.rgb[0] * 255, t.rgb[1] * 255, t.rgb[2] * 255, 255], i * 4);
    orm.set([255, clamp(t.rough, 0, 1) * 255, (t.metal ?? 0) * 255, 255], i * 4);
  }
  const mask = size - 1;
  const h = (x: number, y: number) => height[(y & mask) * size + (x & mask)]!;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const dx = (h(x - 1, y) - h(x + 1, y)) * bump;
    const dy = (h(x, y - 1) - h(x, y + 1)) * bump;
    const l = 127.5 / Math.hypot(dx, dy, 1);
    normal.set([127.5 + dx * l, 127.5 + dy * l, 127.5 + l, 255], i);
    const near = (h(x - 3, y) + h(x + 3, y) + h(x, y - 3) + h(x, y + 3) + h(x - 2, y - 2) + h(x + 2, y + 2) + h(x + 2, y - 2) + h(x - 2, y + 2)) / 8;
    orm[i] = clamp(1 - (near - h(x, y)) * 2.4, 0.25, 1) * 255;
  }
  const make = (data: Uint8Array, srgb = false) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(albedo, true), normalMap: make(normal), orm: make(orm) };
}

export const pbrParams = (m: PbrMaps): THREE.MeshStandardMaterialParameters => ({
  map: m.map, normalMap: m.normalMap, aoMap: m.orm, roughnessMap: m.orm, metalnessMap: m.orm, roughness: 1, metalness: 1,
});
