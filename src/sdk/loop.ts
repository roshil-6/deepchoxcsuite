/** Fixed-timestep accumulator: same rules on a 30 Hz phone and a 240 Hz monitor. */
export class FixedLoop {
  private acc = 0;
  constructor(
    private readonly update: (dt: number) => void,
    readonly step = 1 / 60,
    private readonly maxSteps = 5,
  ) {}

  /** Advances by real seconds and returns the 0..1 interpolation factor for rendering. */
  advance(seconds: number): number {
    this.acc += Math.max(0, seconds);
    let n = 0;
    while (this.acc >= this.step - 1e-9 && n < this.maxSteps) {
      this.update(this.step);
      this.acc -= this.step;
      n++;
    }
    // After a long stall, drop the backlog rather than spiral.
    if (n === this.maxSteps && this.acc >= this.step) this.acc = 0;
    this.acc = Math.max(0, this.acc);
    return Math.min(1, this.acc / this.step);
  }

  reset(): void {
    this.acc = 0;
  }
}
