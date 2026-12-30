import type { CarLook } from '@/render3d/car';

/** `glow` is the light under the car. The first car is the player's. */
export interface DriftLook extends CarLook { glow: number }
export const LOOKS: DriftLook[] = [
  { paint: 0x3fe6e4, stripe: 0x14122e, number: 1, glow: 0x16e0ff },
  { paint: 0xf4246f, stripe: 0xf4f4f8, number: 2, glow: 0xff2a90 },
  { paint: 0xf2f3f7, stripe: 0xe8431f, number: 3, glow: 0xff7a1a },
  { paint: 0x5b2be0, stripe: 0xa3e635, number: 4, glow: 0x9dff2a },
];
