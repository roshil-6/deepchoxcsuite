export type QualityTier = 'low' | 'medium' | 'high';

export interface QualitySettings {
  pixelRatio: number;
  shadowMap: number;
  /** Multiplies ray-march and AO sample counts. */
  steps: number;
  /** Multiplies instance and particle counts. */
  density: number;
}

/** Tiers scale cost. They never switch an effect off. */
export const QUALITY: Record<QualityTier, QualitySettings> = {
  low: { pixelRatio: 1, shadowMap: 1024, steps: 0.4, density: 0.45 },
  medium: { pixelRatio: 1.5, shadowMap: 1536, steps: 0.7, density: 0.75 },
  high: { pixelRatio: 2, shadowMap: 2048, steps: 1, density: 1 },
};

const ORDER: QualityTier[] = ['low', 'medium', 'high'];

export function guessTier(coarsePointer: boolean, cores: number, memoryGb: number): QualityTier {
  if (cores <= 4 || memoryGb <= 3) return 'low';
  return coarsePointer ? 'medium' : 'high';
}

/** Drops a tier after 2 s of slow frames; climbs only after 12 s of clear headroom. */
export class QualityGovernor {
  private slow = 0;
  private fast = 0;
  private ceiling: number;
  constructor(public tier: QualityTier, private readonly targetFps = 60) {
    this.ceiling = ORDER.length - 1;
  }
  /** Returns the new tier when it changes. */
  sample(frameSeconds: number): QualityTier | null {
    // A hidden tab or a load hitch is not a rendering cost.
    if (frameSeconds > 0.25) return null;
    const fps = 1 / Math.max(frameSeconds, 1e-4);
    this.slow = fps < this.targetFps * 0.72 ? this.slow + frameSeconds : Math.max(0, this.slow - frameSeconds * 2);
    this.fast = fps > this.targetFps * 0.95 ? this.fast + frameSeconds : 0;
    const i = ORDER.indexOf(this.tier);
    if (this.slow > 2 && i > 0) {
      // Do not climb back to a tier that has already proved too slow.
      this.ceiling = i - 1;
      return this.change(i - 1);
    }
    if (this.fast > 12 && i < this.ceiling) return this.change(i + 1);
    return null;
  }
  private change(i: number): QualityTier {
    this.slow = this.fast = 0;
    return (this.tier = ORDER[i]!);
  }
}
