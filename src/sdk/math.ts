export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent smoothing toward a target. */
export const damp = (a: number, b: number, rate: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-rate * dt));
export const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
export const deadzone = (v: number, zone = 0.12) =>
  Math.abs(v) <= zone ? 0 : (v - Math.sign(v) * zone) / (1 - zone);

/** Trauma-style camera shake: squared falloff, so small knocks stay small. */
export class Shake {
  private trauma = 0;
  private t = 0;
  constructor(private readonly enabled = true) {}
  add(amount: number): void {
    if (this.enabled) this.trauma = clamp(this.trauma + amount, 0, 1);
  }
  sample(dt: number): { x: number; y: number; roll: number } {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const k = this.trauma * this.trauma;
    return {
      x: k * Math.sin(this.t * 61),
      y: k * Math.sin(this.t * 73 + 1),
      roll: k * 0.5 * Math.sin(this.t * 47 + 2),
    };
  }
}
