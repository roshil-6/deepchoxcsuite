import * as THREE from 'three';
import { clamp, lerp } from '@/sdk/math';

/** One look per time of day, applied after tone mapping. Colours are 0..1 display values. */
export interface Grade {
  /** Added in the shadows. */
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
}
const SIZE = 32;

export function gradeColour(g: Grade, r: number, gr: number, b: number): [number, number, number] {
  const c = [r, gr, b].map((v, i) => {
    const s = lerp(v, v * v * (3 - 2 * v), g.contrast);
    return Math.pow(clamp(s * g.gain[i]! + g.lift[i]! * (1 - s), 0, 1), 1 / g.gamma[i]!);
  }) as [number, number, number];
  const luma = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return c.map((v) => clamp(lerp(luma, v, g.saturation), 0, 1)) as [number, number, number];
}

export function createLut(g: Grade): THREE.Data3DTexture {
  const data = new Uint8Array(SIZE ** 3 * 4);
  let i = 0;
  for (let b = 0; b < SIZE; b++) for (let gr = 0; gr < SIZE; gr++) for (let r = 0; r < SIZE; r++) {
    const c = gradeColour(g, r / (SIZE - 1), gr / (SIZE - 1), b / (SIZE - 1));
    data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], i);
    i += 4;
  }
  const t = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
