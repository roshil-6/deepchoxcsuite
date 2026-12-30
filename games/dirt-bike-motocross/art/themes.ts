import * as THREE from 'three';
import type { Mood } from '@/render3d/pipeline';
import type { SkyLook } from '@/render3d/sky';

export interface Theme {
  mood: Mood;
  sky: SkyLook;
  /** Colour of the ridden dirt, the land beside it, and steep rock. */
  dirt: number; land: number; rock: number;
  cover: 'dirt' | 'grass' | 'snow';
  /** Boulders and steps on the trail, and the stripe on its ramps. */
  stone: number; lip: number;
  water: number;
  dust: THREE.Color; clod: THREE.Color; spray: THREE.Color;
  night: boolean;
}
const dir = (azimuth: number, height: number) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(height), Math.sin(height), Math.cos(azimuth) * Math.cos(height));
const c = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export const THEMES: Record<string, Theme> = {
  mesa: {
    mood: {
      sun: dir(-0.95, 0.62), sunColour: c(0xffdfb8), sunIntensity: 5.4, fogColour: c(0xd8a888, 0.4), shafts: 0.35, density: 0.0026, falloff: 0.05,
      exposure: 0.98, bloom: 0.06, environment: 1.15,
      grade: { lift: [0.012, 0.002, 0.014], gamma: [1.02, 1.0, 0.99], gain: [1.03, 1.0, 0.96], saturation: 1.12, contrast: 0.24 },
    },
    sky: { zenith: 0x1f6fcf, horizon: 0xf3d3b0, ground: 0x6a4028, glow: 0xffe0b0, clouds: 0.24, cloudLit: 0xfff1e0, cloudDark: 0xb79a9a, stars: 0, disc: 50 },
    dirt: 0xf0c8a4, land: 0xf6d6ba, rock: 0xf0b896, stone: 0xb87850, lip: 0x5b2be0, cover: 'dirt', water: 0x1b3a36, dust: c(0xd09a70), clod: c(0x7a3a1c), spray: c(0xb9a090), night: false,
  },
  pinewater: {
    mood: {
      sun: dir(2.45, 0.36), sunColour: c(0xffd9a4), sunIntensity: 4.6, fogColour: c(0xa9c0c8, 0.42), shafts: 0.34, density: 0.0042, falloff: 0.08,
      exposure: 1.08, bloom: 0.08, environment: 1.35,
      grade: { lift: [0.0, 0.01, 0.018], gamma: [1.0, 1.02, 1.0], gain: [1.02, 1.01, 0.97], saturation: 1.12, contrast: 0.22 },
    },
    sky: { zenith: 0x4b8bc4, horizon: 0xe2cfae, ground: 0x3a4030, glow: 0xe8b070, clouds: 0.42, cloudLit: 0xffe9cc, cloudDark: 0x8d9cb0, stars: 0, disc: 60 },
    dirt: 0x8a6446, land: 0xdfe8c8, rock: 0x8a8278, stone: 0x8f8b84, lip: 0xe11d48, cover: 'grass', water: 0x16333a, dust: c(0x9a8570), clod: c(0x35241a), spray: c(0xcfd8dc), night: false,
  },
  arena: {
    mood: {
      sun: dir(0.5, 0.95), sunColour: c(0xdfe6ff), sunIntensity: 6.4, fogColour: c(0x4a3a8a, 0.22), shafts: 0.07, density: 0.006, falloff: 0.045,
      exposure: 1.12, bloom: 0.13, environment: 0.8,
      grade: { lift: [0.01, 0.004, 0.04], gamma: [1.0, 1.0, 1.04], gain: [1.02, 0.99, 1.06], saturation: 1.18, contrast: 0.3 },
    },
    sky: { zenith: 0x060922, horizon: 0x40286e, ground: 0x0b0a16, glow: 0xaebcff, clouds: 0.3, cloudLit: 0x4b3a80, cloudDark: 0x0f0f2c, stars: 1, disc: 8 },
    dirt: 0xf0c49c, land: 0xcfb4a4, rock: 0xcfb4a4, stone: 0x9a8a84, lip: 0xf43f8e, cover: 'dirt', water: 0x0a1020, dust: c(0xa89080, 0.8), clod: c(0x4a3020), spray: c(0x8f9ac8), night: true,
  },
  foothills: {
    mood: {
      sun: dir(-0.7, 0.72), sunColour: c(0xfff0d2), sunIntensity: 5.2, fogColour: c(0xb4d2e8, 0.45), shafts: 0.2, density: 0.0022, falloff: 0.02,
      exposure: 1.02, bloom: 0.06, environment: 1.25,
      grade: { lift: [0.0, 0.006, 0.014], gamma: [1.01, 1.03, 1.0], gain: [1.02, 1.02, 0.98], saturation: 1.18, contrast: 0.22 },
    },
    sky: { zenith: 0x2378d8, horizon: 0xcfe6f2, ground: 0x46583a, glow: 0xfff2cc, clouds: 0.36, cloudLit: 0xffffff, cloudDark: 0xa9bccf, stars: 0, disc: 46 },
    dirt: 0xb88a5c, land: 0xd8ecb4, rock: 0x9a948a, stone: 0x99958c, lip: 0xf43f8e, cover: 'grass', water: 0x1b4a52, dust: c(0xb89a74), clod: c(0x5a3a20), spray: c(0xcfd8dc), night: false,
  },
  canyon: {
    mood: {
      sun: dir(-1.15, 0.3), sunColour: c(0xffd0a0), sunIntensity: 4.8, fogColour: c(0xd8a08c, 0.36), shafts: 0.3, density: 0.0026, falloff: 0.02,
      exposure: 1.02, bloom: 0.09, environment: 1.1,
      grade: { lift: [0.02, 0.002, 0.024], gamma: [1.02, 0.99, 1.0], gain: [1.0, 1.0, 1.0], saturation: 0.94, contrast: 0.25 },
    },
    sky: { zenith: 0x4a4f9a, horizon: 0xffb27a, ground: 0x6a3428, glow: 0xffa060, clouds: 0.36, cloudLit: 0xffc890, cloudDark: 0x8a5a86, stars: 0, disc: 60 },
    dirt: 0xf0d0b4, land: 0xf0dccc, rock: 0xe8c8b4, stone: 0xb08468, lip: 0x22d3ee, cover: 'dirt', water: 0x1b3a36, dust: c(0xd08a60), clod: c(0x74321a), spray: c(0xb9a090), night: false,
  },
  snow: {
    mood: {
      sun: dir(-0.8, 0.5), sunColour: c(0xfff2e0), sunIntensity: 4.2, fogColour: c(0xbcd4ec, 0.5), shafts: 0.22, density: 0.0032, falloff: 0.015,
      exposure: 0.9, bloom: 0.07, environment: 1.05,
      grade: { lift: [0.002, 0.008, 0.026], gamma: [0.99, 1.0, 1.03], gain: [1.0, 1.01, 1.04], saturation: 1.1, contrast: 0.24 },
    },
    sky: { zenith: 0x2a66b8, horizon: 0xdfeaf4, ground: 0x8a9ab0, glow: 0xfff0dc, clouds: 0.46, cloudLit: 0xffffff, cloudDark: 0x9aaccc, stars: 0, disc: 46 },
    dirt: 0x9a7a64, land: 0xf2f7ff, rock: 0x6c7280, stone: 0x868c98, lip: 0xf43f8e, cover: 'snow', water: 0x24485c, dust: c(0xe4ecf6), clod: c(0x5a4a40), spray: c(0xe4ecf6), night: false,
  },
};
