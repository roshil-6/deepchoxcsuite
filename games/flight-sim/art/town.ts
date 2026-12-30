import { clamp, smoothstep } from '@/sdk/math';
import { createRng } from '@/sdk/rng';
import { Mission } from '../play/missions';

/** Pure layout of the wide maps' towns, so a test can prove no tower stands in the way of a route. */
export type TowerKind = 'plain' | 'steps' | 'round';
export interface Tower { x: number; z: number; y: number; wide: number; deep: number; tall: number; turn: number; kind: TowerKind }

/** Buildings stand on a street grid: tallest in the middle, lower towards the edge, none near a runway or the route. */
export function planTown(mission: Mission): Tower[] {
  const { city, seed } = mission.def;
  if (!city) return [];
  const rng = createRng(seed + 900);
  const pitch = city.tall > 100 ? 74 : 46;
  const turn = 0.32;
  const n = Math.ceil(city.r / pitch);
  const cells: { i: number; j: number; roll: number }[] = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const k = Math.hypot(i, j) / n;
    // Every sixth street is a wide avenue.
    if (k > 1 || i % 6 === 0 || j % 7 === 0) continue;
    cells.push({ i, j, roll: rng.next() * (0.35 + 0.65 * k) });
  }
  cells.sort((a, b) => a.roll - b.roll);
  const out: Tower[] = [];
  for (const { i, j } of cells) {
    if (out.length >= city.count) break;
    const [dx, dz] = [i * pitch, j * pitch];
    const x = city.x + dx * Math.cos(turn) + dz * Math.sin(turn);
    const z = city.z - dx * Math.sin(turn) + dz * Math.cos(turn);
    const y = mission.height(x, z);
    if (y < 3.5 || y > 140 || mission.slope(x, z) > 0.2) continue;
    if (mission.def.sights?.some((s) => s.kind === 'spire' && Math.hypot(s.x - x, s.z - z) < 210)) continue;
    const k = Math.hypot(dx, dz) / city.r;
    const core = Math.exp(-((k / 0.42) ** 2));
    let tall = 14 + city.tall * (0.06 + 0.94 * core * rng.next() ** 1.7) * (1 - 0.5 * k);
    let blocked = false;
    for (const r of mission.strips) {
      const { along, offset } = Mission.on(r, x, z);
      const beyond = Math.max(0, -along, along - r.length);
      if (beyond < 500 && Math.abs(offset) < 260) blocked = true;
      // The right-hand side belongs to the airport.
      if (beyond < 100 && offset > 0 && offset < r.flat + 60) blocked = true;
      tall = Math.min(tall, 12 + Math.max(0, Math.abs(offset) - 240) * 0.14 + Math.max(0, beyond - 500) * 0.05);
    }
    for (const p of mission.route) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < 520) tall = Math.min(tall, p.y - y - 110 + Math.max(0, d - 260) * 0.8);
    }
    if (blocked || tall < 9) continue;
    const kind: TowerKind = tall > 90 ? rng.pick(['plain', 'steps', 'round', 'steps']) : 'plain';
    const slim = clamp(1 - smoothstep(60, 300, tall) * 0.25, 0.6, 1);
    const wide = pitch * rng.range(0.44, 0.68) * slim;
    out.push({ x, z, y, tall, wide, deep: kind === 'round' ? wide : pitch * rng.range(0.44, 0.68) * slim, turn, kind });
  }
  return out;
}
