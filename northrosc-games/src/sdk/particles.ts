export interface Emit {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  size: number;
  /** Size multiplier reached at the end of life. */
  grow?: number;
  gravity?: number;
  drag?: number;
  r: number; g: number; b: number; a?: number;
}

/** Fixed-capacity simulation in flat arrays. A renderer reads the first `count` entries. */
export class ParticleSystem {
  count = 0;
  readonly position: Float32Array;
  readonly colour: Float32Array;
  readonly size: Float32Array;
  private readonly vel: Float32Array;
  /** life, maxLife, gravity, drag, startSize, grow, startAlpha */
  private readonly meta: Float32Array;

  constructor(readonly capacity: number) {
    this.position = new Float32Array(capacity * 3);
    this.colour = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.meta = new Float32Array(capacity * 7);
  }

  emit(p: Emit): boolean {
    if (this.count >= this.capacity || p.life <= 0) return false;
    const i = this.count++;
    this.position.set([p.x, p.y, p.z], i * 3);
    this.vel.set([p.vx, p.vy, p.vz], i * 3);
    this.colour.set([p.r, p.g, p.b, p.a ?? 1], i * 4);
    this.size[i] = p.size;
    this.meta.set([p.life, p.life, p.gravity ?? 0, p.drag ?? 0, p.size, p.grow ?? 1, p.a ?? 1], i * 7);
    return true;
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; ) {
      const m = i * 7;
      this.meta[m]! -= dt;
      if (this.meta[m]! <= 0) {
        this.remove(i);
        continue;
      }
      const p = i * 3;
      const keep = Math.exp(-this.meta[m + 3]! * dt);
      this.vel[p + 1]! -= this.meta[m + 2]! * dt;
      for (let k = 0; k < 3; k++) {
        this.vel[p + k]! *= keep;
        this.position[p + k]! += this.vel[p + k]! * dt;
      }
      const left = this.meta[m]! / this.meta[m + 1]!;
      this.size[i] = this.meta[m + 4]! * (1 + (this.meta[m + 5]! - 1) * (1 - left));
      this.colour[i * 4 + 3] = this.meta[m + 6]! * left;
      i++;
    }
  }

  clear(): void {
    this.count = 0;
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    for (const [arr, n] of [
      [this.position, 3], [this.vel, 3], [this.colour, 4], [this.size, 1], [this.meta, 7],
    ] as const)
      arr.copyWithin(i * n, last * n, last * n + n);
  }
}
