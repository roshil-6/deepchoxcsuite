import * as THREE from 'three';
import type { Mood } from '@/render3d/pipeline';
import type { SkyLook } from '@/render3d/sky';

export interface Theme {
  mood: Mood;
  sky: SkyLook;
  /** 0 lights off to 1 full beam. */
  headlights: number;
  /** Strength of the light under each car. */
  underglow: number;
  ground: 'grass' | 'concrete';
  tint: number;
  stone: number;
  lamps: { spacing: number; colour: THREE.Color; power: number };
  /** How brightly painted signs shine by themselves. */
  signs: number;
  smoke: THREE.Color;
  water: number | null;
}
const dir = (azimuth: number, height: number) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(height), Math.sin(height), Math.cos(azimuth) * Math.cos(height));
const c = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export const THEMES: Record<string, Theme> = {
  neon: {
    mood: {
      sun: dir(0.8, 0.8), sunColour: c(0xa89cff), sunIntensity: 1.7, fogColour: c(0x6a2c8a, 0.2), shafts: 0.05, density: 0.0085, falloff: 0.1,
      exposure: 1.3, bloom: 0.12, environment: 2.6,
      grade: { lift: [0.015, 0.0, 0.045], gamma: [1.02, 0.98, 1.06], gain: [1.06, 0.97, 1.08], saturation: 1.24, contrast: 0.3 },
    },
    sky: { zenith: 0x080720, horizon: 0x5a2470, ground: 0x0a0812, glow: 0xb8b0ff, clouds: 0.5, cloudLit: 0x6a3478, cloudDark: 0x150c30, stars: 0.5, disc: 0 },
    headlights: 1, underglow: 0.6, ground: 'concrete', tint: 0x74748c, stone: 0x74748c, lamps: { spacing: 32, colour: c(0xffc58a), power: 9 }, signs: 2.1, smoke: c(0xa79cc4), water: null,
  },
  maple: {
    mood: {
      sun: dir(-2.3, 0.3), sunColour: c(0xffd9ae), sunIntensity: 7.4, fogColour: c(0xb9bfd6, 0.34), shafts: 0.6, density: 0.005, falloff: 0.055,
      exposure: 1.12, bloom: 0.07, environment: 1.3,
      grade: { lift: [0.004, 0.004, 0.022], gamma: [1.02, 1.0, 1.0], gain: [1.04, 0.99, 0.97], saturation: 1.14, contrast: 0.24 },
    },
    sky: { zenith: 0x4a7fc4, horizon: 0xf6d6bc, ground: 0x4a4038, glow: 0xffc490, clouds: 0.42, cloudLit: 0xffe6d0, cloudDark: 0x9a94b0, stars: 0, disc: 40 },
    headlights: 0.35, underglow: 0.07, ground: 'grass', tint: 0xdcd488, stone: 0x9a8a80, lamps: { spacing: 48, colour: c(0xffb868), power: 1.6 }, signs: 0.1, smoke: c(0xd9d4d6), water: null,
  },
  lagoon: {
    mood: {
      sun: dir(1.9, 0.24), sunColour: c(0xffb27a), sunIntensity: 6.4, fogColour: c(0xc49ab8, 0.32), shafts: 0.6, density: 0.0042, falloff: 0.07,
      exposure: 1.05, bloom: 0.09, environment: 1.2,
      grade: { lift: [0.01, 0.0, 0.028], gamma: [1.03, 1.0, 1.0], gain: [1.05, 0.99, 0.97], saturation: 1.18, contrast: 0.24 },
    },
    sky: { zenith: 0x3a5fb0, horizon: 0xffb487, ground: 0x4a3c40, glow: 0xff9a5a, clouds: 0.36, cloudLit: 0xffc6a4, cloudDark: 0x8a78a4, stars: 0, disc: 60 },
    headlights: 0.25, underglow: 0.1, ground: 'concrete', tint: 0xd8c4b0, stone: 0xb8a898, lamps: { spacing: 40, colour: c(0xffc27a), power: 2.4 }, signs: 0.25, smoke: c(0xe0ccc8), water: 0x14464a,
  },
};
