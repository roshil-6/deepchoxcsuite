import { clamp } from './math';
import type { ControlScheme } from './types';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Layout {
  width: number;
  height: number;
  /** The 3D area. Whatever is left over becomes HUD bezels. */
  stage: Rect;
  bezel: 'none' | 'sides' | 'ends';
}

// A phone on its side with the browser's bar showing is about 2.6 wide.
const MAX_ASPECT = 2.8;
const MIN_ASPECT = 0.45;

export function computeLayout(width: number, height: number): Layout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const sw = Math.min(w, Math.round(h * MAX_ASPECT));
  const sh = Math.min(h, Math.round(w / MIN_ASPECT));
  return {
    width: w, height: h,
    stage: { x: Math.floor((w - sw) / 2), y: Math.floor((h - sh) / 2), w: sw, h: sh },
    bezel: sw < w ? 'sides' : sh < h ? 'ends' : 'none',
  };
}

export interface ControlRegion extends Rect {
  id: string;
  kind: 'stick' | 'button';
  label: string;
  /** Rarely needed, so drawn smaller and out of the thumb's way. */
  small?: boolean;
}

/** The part of the stage that a notch, rounded corner or home bar does not cover. */
export function clearOf({ stage: s, width, height }: Layout, edge: { left: number; right: number; bottom: number }): Rect {
  const x = Math.max(s.x, edge.left);
  return { x, y: s.y, w: Math.min(s.x + s.w, width - edge.right) - x, h: Math.min(s.y + s.h, height - edge.bottom) - s.y };
}
const RARE = new Set(['b', 'c']);
/** The score's column at the top right. */
const SCORE = 130;

/** Touch targets, always inside the stage. */
export function controlRegions(v: Rect, scheme: ControlScheme): ControlRegion[] {
  const pad = Math.round(clamp(Math.min(v.w, v.h) * 0.04, 10, 28));
  const stick = Math.round(clamp(Math.min(v.w * 0.36, v.h * 0.42), 92, 190));
  const roomy = Math.round(clamp(Math.min(v.w * 0.19, v.h * 0.25), 60, 104));
  const regions: ControlRegion[] = [
    { id: 'stick', kind: 'stick', label: 'Steer', x: v.x + pad, y: v.y + v.h - pad - stick, w: stick, h: stick },
  ];
  const right = v.x + v.w - pad;
  // A phone on its side: Go under the thumb and largest, then Brake and the game's own move, all right of the
  // vehicle. View and Reset sit small above them.
  if (scheme.stick !== 'dual' && v.h < 520 && v.w > v.h * 1.3 && scheme.buttons.some((b) => b.id === 'accel')) {
    const go = Math.round(clamp(v.h * 0.27, 76, 112));
    const next = Math.round(go * 0.82);
    const small = 52;
    const floor = v.y + v.h - pad;
    let x = right;
    for (const b of scheme.buttons.filter((o) => !RARE.has(o.id))) {
      const size = b.id === 'accel' ? go : next;
      regions.push({ id: b.id, kind: 'button', label: b.label, x: x - size, y: floor - size, w: size, h: size });
      x -= size + 10;
    }
    x = right - SCORE;
    for (const b of scheme.buttons.filter((o) => RARE.has(o.id))) {
      regions.push({ id: b.id, kind: 'button', label: b.label, x: x - small, y: floor - next - 12 - small, w: small, h: small, small: true });
      x -= small + 10;
    }
    return regions;
  }
  // Two sticks leave little height, and so does a phone on its side: buttons then share one row.
  const wide = v.h < 520 && v.w > stick + pad * 3 + scheme.buttons.length * (roomy + 10);
  const perRow = scheme.stick === 'dual' ? 3 : wide ? 4 : 2;
  // Three rows shrink to stay below the score, which needs the top 138 px.
  const rows = Math.ceil(scheme.buttons.length / perRow);
  const button = rows > 2 ? Math.max(56, Math.min(roomy, Math.floor((v.h - pad - 138) / rows) - 10)) : roomy;
  let bottom = v.y + v.h - pad;
  if (scheme.stick === 'dual') {
    regions.push({ id: 'stick2', kind: 'stick', label: 'Aim', x: right - stick, y: bottom - stick, w: stick, h: stick });
    bottom -= stick + 10;
  }
  scheme.buttons.forEach((b, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    regions.push({
      id: b.id, kind: 'button', label: b.label, w: button, h: button,
      x: right - button - col * (button + 10),
      y: bottom - button - row * (button + 10),
    });
  });
  return regions;
}
