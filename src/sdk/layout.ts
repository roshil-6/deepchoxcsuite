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

const MAX_ASPECT = 2.4;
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
}

/** Touch targets, always inside the stage. */
export function controlRegions(v: Rect, scheme: ControlScheme): ControlRegion[] {
  const pad = Math.round(clamp(Math.min(v.w, v.h) * 0.04, 10, 28));
  const stick = Math.round(clamp(Math.min(v.w * 0.36, v.h * 0.42), 92, 190));
  const roomy = Math.round(clamp(Math.min(v.w * 0.19, v.h * 0.25), 60, 104));
  const regions: ControlRegion[] = [
    { id: 'stick', kind: 'stick', label: 'Steer', x: v.x + pad, y: v.y + v.h - pad - stick, w: stick, h: stick },
  ];
  const right = v.x + v.w - pad;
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
