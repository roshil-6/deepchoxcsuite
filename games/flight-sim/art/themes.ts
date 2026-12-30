import * as THREE from 'three';
import type { Mood } from '@/render3d/pipeline';
import type { TreeKind } from '@/render3d/nature';
import type { SkyLook } from '@/render3d/sky';

export interface Theme {
  mood: Mood;
  sky: SkyLook;
  /** 0 day to 1 night: lamps, windows and dials. */
  night: number;
  rain: boolean;
  snow?: boolean;
  land: { low: number; high: number; rock: number; sand: number; snowLine: number };
  /** How much farmland covers flat ground, 0..1. Left out means all of it. */
  farms?: number;
  sea: { deep: number; shallow: number };
  clouds: { count: number; low: number; high: number; size: number; lit: THREE.Color; dark: THREE.Color; alpha: number };
  trees: { kinds: TreeKind[]; count: number; top: number; hue: [number, number]; light: [number, number] };
}
const dir = (azimuth: number, height: number) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(height), Math.sin(height), Math.cos(azimuth) * Math.cos(height));
const c = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export const THEMES: Record<string, Theme> = {
  islands: {
    mood: {
      sun: dir(0.75, 0.72), sunColour: c(0xfff0d6), sunIntensity: 5.4, fogColour: c(0x8fc1ee, 0.72), shafts: 0.12, density: 0.000085, falloff: 0.0016,
      exposure: 0.86, bloom: 0.05, environment: 1.05,
      grade: { lift: [0.0, 0.006, 0.02], gamma: [1.0, 1.0, 1.02], gain: [1.02, 1.0, 0.99], saturation: 1.16, contrast: 0.24 },
    },
    sky: { zenith: 0x1c62cf, horizon: 0xa9d5f5, ground: 0x4d83a8, glow: 0xfff0cc, clouds: 0.16, cloudLit: 0xffffff, cloudDark: 0xb4c8e0, stars: 0, disc: 60 },
    night: 0, rain: false,
    land: { low: 0x86a84a, high: 0x6d8a3e, rock: 0x9b8d7c, sand: 0xf0dcae, snowLine: 9999 }, sea: { deep: 0x06385f, shallow: 0x2fd0c8 },
    clouds: { count: 46, low: 430, high: 760, size: 1, lit: c(0xffffff, 1.5), dark: c(0x8fa9c9, 0.95), alpha: 0.85 },
    trees: { kinds: ['broad', 'pine'], count: 6200, top: 260, hue: [0.2, 0.31], light: [0.22, 0.34] },
  },
  alps: {
    mood: {
      sun: dir(1.25, 0.235), sunColour: c(0xffb27a), sunIntensity: 6.4, fogColour: c(0xc78fa6, 0.4), shafts: 0.3, density: 0.00011, falloff: 0.0019,
      exposure: 1.0, bloom: 0.07, environment: 1.2,
      grade: { lift: [0.008, 0.0, 0.03], gamma: [1.02, 1.0, 1.02], gain: [1.04, 0.99, 0.98], saturation: 1.14, contrast: 0.24 },
    },
    sky: { zenith: 0x35569f, horizon: 0xffb184, ground: 0x7a5a68, glow: 0xff9a55, clouds: 0.3, cloudLit: 0xffcaa4, cloudDark: 0x8a77a6, stars: 0, disc: 70 },
    night: 0.2, rain: false,
    land: { low: 0x83954c, high: 0x74783f, rock: 0x8c8078, sand: 0xa39a80, snowLine: 640 }, sea: { deep: 0x0d2f48, shallow: 0x3f8f96 },
    clouds: { count: 34, low: 640, high: 1000, size: 1.15, lit: c(0xffb98c, 1.7), dark: c(0x7f6f9d, 0.8), alpha: 0.75 },
    trees: { kinds: ['pine'], count: 9000, top: 560, hue: [0.28, 0.38], light: [0.13, 0.21] },
  },
  storm: {
    mood: {
      sun: dir(-2.2, 0.8), sunColour: c(0x9db6ff), sunIntensity: 0.75, fogColour: c(0x26345c, 0.3), shafts: 0.05, density: 0.0002, falloff: 0.0022,
      exposure: 1.25, bloom: 0.13, environment: 0.95,
      grade: { lift: [0.004, 0.008, 0.04], gamma: [1.0, 1.0, 1.05], gain: [1.0, 0.99, 1.07], saturation: 1.12, contrast: 0.28 },
    },
    sky: { zenith: 0x0a1128, horizon: 0x2b3a66, ground: 0x0b1020, glow: 0xaebcff, clouds: 0.72, cloudLit: 0x4a5a86, cloudDark: 0x10162c, stars: 0.6, disc: 8 },
    night: 1, rain: true,
    land: { low: 0x4f6044, high: 0x48543c, rock: 0x5c6070, sand: 0x7c7a70, snowLine: 9999 }, sea: { deep: 0x040a16, shallow: 0x0d2a38 },
    clouds: { count: 40, low: 520, high: 820, size: 1.5, lit: c(0x5b6da0, 0.75), dark: c(0x141c36, 0.8), alpha: 0.7 },
    trees: { kinds: ['broad', 'pine'], count: 3600, top: 400, hue: [0.24, 0.36], light: [0.14, 0.22] },
  },
  harbour: {
    mood: {
      sun: dir(0.35, 0.88), sunColour: c(0xfff3e0), sunIntensity: 5.6, fogColour: c(0x9cc4e8, 0.7), shafts: 0.1, density: 0.00004, falloff: 0.001,
      exposure: 0.84, bloom: 0.05, environment: 1.1,
      grade: { lift: [0.0, 0.005, 0.016], gamma: [1.0, 1.0, 1.02], gain: [1.02, 1.0, 0.99], saturation: 1.14, contrast: 0.24 },
    },
    sky: { zenith: 0x1f66cc, horizon: 0xb7daf4, ground: 0x5a8aa8, glow: 0xfff2d8, clouds: 0.22, cloudLit: 0xffffff, cloudDark: 0xb6c8de, stars: 0, disc: 60 },
    night: 0, rain: false,
    land: { low: 0x7f9d4a, high: 0x5f7f3c, rock: 0x91877a, sand: 0xe6d3a6, snowLine: 9999 }, sea: { deep: 0x07406a, shallow: 0x35b9bf },
    clouds: { count: 44, low: 1000, high: 1500, size: 1.7, lit: c(0xffffff, 1.5), dark: c(0x93abc8, 0.95), alpha: 0.85 },
    trees: { kinds: ['broad', 'pine'], count: 9000, top: 520, hue: [0.21, 0.32], light: [0.2, 0.31] },
  },
  harbournight: {
    mood: {
      sun: dir(-1.1, 0.7), sunColour: c(0xa9beff), sunIntensity: 0.7, fogColour: c(0x2a3560, 0.3), shafts: 0.05, density: 0.00006, falloff: 0.0013,
      exposure: 1.25, bloom: 0.12, environment: 0.9,
      grade: { lift: [0.004, 0.006, 0.035], gamma: [1.0, 1.0, 1.05], gain: [1.02, 0.99, 1.06], saturation: 1.18, contrast: 0.26 },
    },
    sky: { zenith: 0x080e22, horizon: 0x38406e, ground: 0x0b1020, glow: 0xc3ceff, clouds: 0.25, cloudLit: 0x4b5885, cloudDark: 0x141a33, stars: 1, disc: 10 },
    night: 1, rain: false,
    land: { low: 0x4d5e40, high: 0x44523a, rock: 0x5c6070, sand: 0x7c7a70, snowLine: 9999 }, sea: { deep: 0x040b1a, shallow: 0x0d2a3c },
    clouds: { count: 26, low: 1150, high: 1600, size: 1.6, lit: c(0x5e6c9c, 0.7), dark: c(0x171f3c, 0.8), alpha: 0.6 },
    trees: { kinds: ['broad', 'pine'], count: 6000, top: 520, hue: [0.24, 0.36], light: [0.14, 0.22] },
  },
  gulf: {
    mood: {
      sun: dir(-1.75, 0.3), sunColour: c(0xffc182), sunIntensity: 6, fogColour: c(0xe2ac7c, 0.46), shafts: 0.22, density: 0.00006, falloff: 0.0012,
      exposure: 0.95, bloom: 0.07, environment: 1.1,
      grade: { lift: [0.008, 0.002, 0.016], gamma: [1.02, 1.0, 1.0], gain: [1.04, 1.0, 0.95], saturation: 1.12, contrast: 0.24 },
    },
    sky: { zenith: 0x3f6fae, horizon: 0xffcb94, ground: 0xa8805a, glow: 0xffb266, clouds: 0.14, cloudLit: 0xffdcb4, cloudDark: 0xa78a92, stars: 0, disc: 70 },
    night: 0.12, rain: false, farms: 0,
    land: { low: 0xcda56f, high: 0xb98a58, rock: 0xa8623c, sand: 0xecd0a0, snowLine: 9999 }, sea: { deep: 0x0a4560, shallow: 0x39b7ab },
    clouds: { count: 16, low: 1300, high: 1800, size: 1.6, lit: c(0xffd2a0, 1.6), dark: c(0xa08795, 0.85), alpha: 0.6 },
    trees: { kinds: ['palm'], count: 3600, top: 30, hue: [0.2, 0.27], light: [0.2, 0.3] },
  },
  canyon: {
    mood: {
      sun: dir(2.1, 0.55), sunColour: c(0xffe3bd), sunIntensity: 5.8, fogColour: c(0xd3b598, 0.6), shafts: 0.14, density: 0.000045, falloff: 0.0011,
      exposure: 0.84, bloom: 0.05, environment: 1.05,
      grade: { lift: [0.004, 0.002, 0.012], gamma: [1.0, 1.0, 1.0], gain: [1.03, 1.0, 0.97], saturation: 1.16, contrast: 0.26 },
    },
    sky: { zenith: 0x2a6fc4, horizon: 0xdfd3c0, ground: 0xa07a58, glow: 0xffe6bd, clouds: 0.1, cloudLit: 0xffffff, cloudDark: 0xc0b4b0, stars: 0, disc: 60 },
    night: 0, rain: false, farms: 0,
    land: { low: 0xc4935e, high: 0xb27544, rock: 0xae5a34, sand: 0xe8ca98, snowLine: 9999 }, sea: { deep: 0x0a4666, shallow: 0x3cc0b4 },
    clouds: { count: 20, low: 1250, high: 1700, size: 1.5, lit: c(0xffffff, 1.5), dark: c(0xb09f9b, 0.95), alpha: 0.75 },
    trees: { kinds: ['palm'], count: 3000, top: 30, hue: [0.2, 0.27], light: [0.2, 0.3] },
  },
  fjord: {
    mood: {
      sun: dir(-0.5, 0.42), sunColour: c(0xffe9cf), sunIntensity: 5, fogColour: c(0xa9c3df, 0.62), shafts: 0.14, density: 0.00005, falloff: 0.0011,
      exposure: 0.82, bloom: 0.05, environment: 1,
      grade: { lift: [0.0, 0.006, 0.022], gamma: [0.99, 1.0, 1.03], gain: [1.0, 1.0, 1.02], saturation: 1.08, contrast: 0.26 },
    },
    sky: { zenith: 0x2a66b4, horizon: 0xc6dcee, ground: 0x6f8ba4, glow: 0xfff0d8, clouds: 0.26, cloudLit: 0xffffff, cloudDark: 0xaebdd2, stars: 0, disc: 60 },
    night: 0, rain: false,
    land: { low: 0x77824c, high: 0x5f6b43, rock: 0x7f7c7b, sand: 0x9c9688, snowLine: 330 }, sea: { deep: 0x06293f, shallow: 0x2f7f88 },
    clouds: { count: 40, low: 1050, high: 1600, size: 1.6, lit: c(0xffffff, 1.45), dark: c(0x8fa4c2, 0.95), alpha: 0.8 },
    trees: { kinds: ['pine'], count: 14000, top: 420, hue: [0.3, 0.4], light: [0.14, 0.22] },
  },
  aurora: {
    mood: {
      sun: dir(2.6, 0.24), sunColour: c(0xffa98e), sunIntensity: 1.9, fogColour: c(0x7d8ea8, 0.42), shafts: 0.12, density: 0.00012, falloff: 0.0011,
      exposure: 1.15, bloom: 0.11, environment: 1,
      grade: { lift: [0.006, 0.006, 0.03], gamma: [1.0, 1.0, 1.05], gain: [1.01, 1.0, 1.02], saturation: 1.05, contrast: 0.24 },
    },
    sky: { zenith: 0x2c456e, horizon: 0xb9b3b8, ground: 0x4d5a6c, glow: 0xffab80, clouds: 0.5, cloudLit: 0xb9b2ba, cloudDark: 0x4a5a78, stars: 0.35, disc: 40 },
    night: 0.75, rain: false, snow: true, farms: 0,
    land: { low: 0x6a7060, high: 0x585f56, rock: 0x6c6c78, sand: 0x8a8c96, snowLine: -140 }, sea: { deep: 0x0a1a34, shallow: 0x28506c },
    clouds: { count: 30, low: 1150, high: 1600, size: 1.8, lit: c(0xd2b8b8, 1.1), dark: c(0x4d5e7c, 0.85), alpha: 0.7 },
    trees: { kinds: ['pine'], count: 11000, top: 420, hue: [0.4, 0.52], light: [0.24, 0.36] },
  },
};
