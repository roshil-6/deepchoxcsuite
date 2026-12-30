import * as THREE from 'three';
import type { Mood } from '@/render3d/pipeline';
import type { SkyLook } from '@/render3d/sky';

export interface Theme {
  mood: Mood;
  sky: SkyLook;
  /** 0 lights off to 1 full beam. */
  headlights: number;
  ground: 'grass' | 'concrete';
  tint: number;
  hills: number;
  lamps: { spacing: number; colour: THREE.Color; power: number } | null;
  rain: boolean;
  spray: THREE.Color;
  dust: THREE.Color;
}
const dir = (azimuth: number, height: number) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(height), Math.sin(height), Math.cos(azimuth) * Math.cos(height));
const c = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export const THEMES: Record<string, Theme> = {
  lakeside: {
    mood: {
      sun: dir(2.2, 0.33), sunColour: c(0xffcf9a), sunIntensity: 6.6, fogColour: c(0x9db4d8, 0.34), shafts: 0.62, density: 0.0032, falloff: 0.075,
      exposure: 1.02, bloom: 0.07, environment: 1.25,
      grade: { lift: [0.0, 0.004, 0.022], gamma: [1.02, 1.0, 1.0], gain: [1.02, 1.0, 0.98], saturation: 1.12, contrast: 0.22 },
    },
    sky: { zenith: 0x2a6fd0, horizon: 0xffcf9e, ground: 0x4a4238, glow: 0xffb46a, clouds: 0.3, cloudLit: 0xffdcb8, cloudDark: 0x8f8fb4, stars: 0, disc: 60 },
    headlights: 0, ground: 'grass', tint: 0xffffff, hills: 1, lamps: null, rain: false, spray: c(0xd8c2b8), dust: c(0xc9a878),
  },
  harbour: {
    mood: {
      sun: dir(-0.9, 0.7), sunColour: c(0x86a6ff), sunIntensity: 0.55, fogColour: c(0x3d2c7a, 0.16), shafts: 0.05, density: 0.0075, falloff: 0.09,
      exposure: 1.25, bloom: 0.12, environment: 0.9,
      grade: { lift: [0.01, 0.005, 0.05], gamma: [1.0, 1.0, 1.05], gain: [1.02, 0.98, 1.08], saturation: 1.18, contrast: 0.3 },
    },
    sky: { zenith: 0x070a24, horizon: 0x3a2466, ground: 0x0a0a14, glow: 0xaebcff, clouds: 0.34, cloudLit: 0x4b3a80, cloudDark: 0x0f0f2c, stars: 1, disc: 9 },
    headlights: 1, ground: 'concrete', tint: 0x8f93a8, hills: 0, lamps: { spacing: 36, colour: c(0xffb163), power: 13 }, rain: false, spray: c(0x7a7fa8), dust: c(0x6a6a80),
  },
  ridge: {
    mood: {
      sun: dir(0.7, 0.75), sunColour: c(0xb9cbe0), sunIntensity: 1.1, fogColour: c(0x8296ab, 0.42), shafts: 0.12, density: 0.0105, falloff: 0.045,
      exposure: 0.92, bloom: 0.08, environment: 0.85,
      grade: { lift: [0.0, 0.012, 0.028], gamma: [0.98, 1.0, 1.03], gain: [0.97, 1.0, 1.05], saturation: 0.9, contrast: 0.3 },
    },
    sky: { zenith: 0x4a5a6e, horizon: 0x93a3b3, ground: 0x2c3230, glow: 0xcdd9e6, clouds: 0.95, cloudLit: 0x9aa9b8, cloudDark: 0x3a4554, stars: 0, disc: 0 },
    headlights: 0.75, ground: 'grass', tint: 0xc4d2c0, hills: 3, lamps: { spacing: 60, colour: c(0xdfeaff), power: 3 }, rain: true, spray: c(0xaebccb), dust: c(0x9aa48e),
  },
};
