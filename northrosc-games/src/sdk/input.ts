import type { ControlRegion } from './layout';
import { clamp, deadzone } from './math';
import type { ControlScheme } from './types';

export interface PlayerInput {
  x: number; y: number;
  x2: number; y2: number;
  held(button: string): boolean;
  /** True once per press, until read. */
  pressed(button: string): boolean;
}

interface Touch { region: ControlRegion; x: number; y: number }

/** Binds each finger to the control it landed on, so a sliding thumb never presses its neighbour. */
export class TouchRouter {
  private readonly touches = new Map<number, Touch>();
  private regions: ControlRegion[] = [];

  setRegions(regions: ControlRegion[]): void {
    this.regions = regions;
    this.touches.clear();
  }
  down(id: number, x: number, y: number): ControlRegion | null {
    const region = this.regions.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (!region) return null;
    this.touches.set(id, { region, x, y });
    return region;
  }
  move(id: number, x: number, y: number): void {
    const t = this.touches.get(id);
    if (t) { t.x = x; t.y = y; }
  }
  up(id: number): void { this.touches.delete(id); }
  clear(): void { this.touches.clear(); }

  stick(id: string): { x: number; y: number } {
    for (const t of this.touches.values()) {
      const r = t.region;
      if (r.id !== id) continue;
      return {
        x: clamp((t.x - r.x - r.w / 2) / (r.w * 0.4), -1, 1),
        y: clamp((r.y + r.h / 2 - t.y) / (r.h * 0.4), -1, 1),
      };
    }
    return { x: 0, y: 0 };
  }
  held(id: string): boolean {
    for (const t of this.touches.values())
      if (t.region.id === id) return true;
    return false;
  }
}

interface KeyMap { left: string; right: string; up: string; down: string; buttons: Record<string, string> }
const WASD: KeyMap = {
  left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS',
  buttons: { accel: 'KeyW', brake: 'KeyS', a: 'Space', b: 'ShiftLeft', c: 'KeyC' },
};
const ARROWS: KeyMap = {
  left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  buttons: { accel: 'ArrowUp', brake: 'ArrowDown', a: 'Enter', b: 'ShiftRight', c: 'Slash' },
};
const PAD_BUTTONS: Record<string, number> = { accel: 7, brake: 6, a: 0, b: 1, c: 3 };
const GAME_KEYS = new Set(
  [WASD, ARROWS].flatMap((m) => [m.left, m.right, m.up, m.down, ...Object.values(m.buttons)])
    .concat('KeyQ', 'KeyE'),
);

export class InputHub {
  readonly touch = new TouchRouter();
  private readonly keys = new Set<string>();
  private readonly edges = new Set<string>();
  private readonly wasHeld = new Set<string>();
  private dual = false;
  /** A stick that moves both ways plus a power lever: W and S belong to the lever, the arrows to the nose. */
  private lever = false;
  private enabled = true;

  configure(scheme: Pick<ControlScheme, 'stick' | 'buttons'>): void {
    this.dual = scheme.stick === 'dual';
    this.lever = scheme.stick === 'xy' && scheme.buttons.some((b) => b.id === 'accel');
    this.release();
  }
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.release();
  }
  /** Forgets presses nobody read. Keys and thumbs still down keep working, so a new match needs no second press. */
  settle(): void { this.edges.clear(); }
  release(): void {
    this.keys.clear();
    this.touch.clear();
    this.edges.clear();
    this.wasHeld.clear();
  }

  keyDown(code: string): boolean {
    if (!this.enabled || !GAME_KEYS.has(code)) return false;
    this.keys.add(code);
    return true;
  }
  keyUp(code: string): void { this.keys.delete(code); }

  /** Attaches to the DOM. Pointer events on `surface` drive the touch controls. */
  attach(surface: HTMLElement): () => void {
    const ac = new AbortController();
    const o = { signal: ac.signal };
    const at = (e: PointerEvent) => {
      const b = surface.getBoundingClientRect();
      return [e.pointerId, e.clientX - b.left, e.clientY - b.top] as const;
    };
    addEventListener('keydown', (e) => { if (this.keyDown(e.code)) e.preventDefault(); }, o);
    addEventListener('keyup', (e) => this.keyUp(e.code), o);
    addEventListener('blur', () => this.release(), o);
    surface.addEventListener('pointerdown', (e) => {
      if (this.enabled && this.touch.down(...at(e))) {
        e.preventDefault();
        // Synthetic events have no active pointer to capture.
        try { surface.setPointerCapture(e.pointerId); } catch { /* still tracked by id */ }
      }
    }, o);
    surface.addEventListener('pointermove', (e) => this.touch.move(...at(e)), o);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      surface.addEventListener(type, (e) => this.touch.up(e.pointerId), o);
    return () => { ac.abort(); this.release(); };
  }

  /** Call once per fixed update, before reading the player. */
  poll(buttonIds: readonly string[]): void {
    for (const id of buttonIds) {
      const now = this.isHeld(id);
      if (now && !this.wasHeld.has(id)) this.edges.add(id);
      if (now) this.wasHeld.add(id);
      else this.wasHeld.delete(id);
    }
  }

  player(): PlayerInput {
    const main = this.touch.stick('stick');
    const second = this.touch.stick('stick2');
    const pad = this.pad();
    const axis = (neg: string, pos: string) => (this.keys.has(pos) ? 1 : 0) - (this.keys.has(neg) ? 1 : 0);
    const sum = (...v: number[]) => clamp(v.reduce((a, b) => a + b, 0), -1, 1);
    // With two sticks, WASD is the left one and the arrows the right one.
    const left = this.dual ? [WASD] : [WASD, ARROWS];
    const right = this.dual ? [ARROWS] : [];
    const ax = (i: number) => deadzone(pad?.axes[i] ?? 0);
    return {
      x: sum(main.x, ax(0), ...left.map((m) => axis(m.left, m.right))),
      y: sum(main.y, -ax(1), ...(this.lever ? [ARROWS] : left).map((m) => axis(m.down, m.up))),
      x2: sum(second.x, ax(2), this.lever ? axis('KeyQ', 'KeyE') : 0, ...right.map((m) => axis(m.left, m.right))),
      y2: sum(second.y, -ax(3), ...right.map((m) => axis(m.down, m.up))),
      held: (id) => this.isHeld(id),
      pressed: (id) => this.edges.delete(id),
    };
  }

  private isHeld(id: string): boolean {
    if (!this.enabled) return false;
    return (
      this.touch.held(id) ||
      (this.lever && (id === 'accel' || id === 'brake') ? [WASD] : [WASD, ARROWS]).some((m) => { const k = m.buttons[id]; return k !== undefined && this.keys.has(k); }) ||
      (this.pad()?.buttons[PAD_BUTTONS[id] ?? -1]?.pressed ?? false)
    );
  }
  private pad(): Gamepad | null {
    if (!this.enabled || typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    return navigator.getGamepads().find((g) => g?.connected) ?? null;
  }
}
