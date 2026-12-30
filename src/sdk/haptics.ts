export class Haptics {
  constructor(private readonly enabled: () => boolean) {}
  tap(): void { this.run(12); }
  hit(strength = 0.5): void { this.run(Math.round(20 + strength * 60)); }
  private run(ms: number): void {
    if (this.enabled() && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
  }
}
