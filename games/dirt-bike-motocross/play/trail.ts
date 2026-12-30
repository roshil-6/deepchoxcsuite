import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { finish, finishMaterial } from '@/render3d/finish';
import { boulder } from '@/render3d/nature';
import { createRng } from '@/sdk/rng';
import type { Pickup } from './race';
import type { Theme } from '../art/themes';
import { HALF, type Track } from './track';

/** Logs, rocks, stone steps and wooden ramps of Summit Trail, laid exactly on the shape the wheels feel. */
export function obstacles(track: Track, theme: Theme): THREE.Group {
  const group = new THREE.Group();
  const rng = createRng(track.def.seed + 40);
  const bark = theme.cover === 'snow' ? 0x6b5a50 : 0x7a5232;
  const add = (parts: THREE.BufferGeometry[]) => {
    if (!parts.length) return;
    const m = new THREE.Mesh(mergeGeometries(parts)!, finishMaterial('plain'));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  /** Pieces are merged in stretches, so only the ones in view are drawn. */
  const stretch = new Map<number, THREE.BufferGeometry[]>();
  const put = (x: number, g: THREE.BufferGeometry) => { const k = Math.floor(x / 60); stretch.set(k, [...(stretch.get(k) ?? []), g]); };

  for (const t of track.things) {
    const top = track.height(t.x);
    if (t.kind === 'log') {
      const r = t.size * 0.5 + 0.03;
      const long = HALF * 2 + 1;
      const y = top - r + 0.03;
      const turn = rng.range(-0.02, 0.02);
      const lay = (g: THREE.BufferGeometry, colour: number, z = 0) => put(t.x, finish(g.rotateX(Math.PI / 2).translate(0, 0, z).rotateY(turn).translate(t.x, y, 0), colour, 0.9, 0));
      lay(new THREE.CylinderGeometry(r, r * 1.04, long, 28, 6), bark);
      for (const end of [-1, 1]) for (const [k, colour] of [[0.94, 0xd8b184], [0.6, 0xb98a5a], [0.3, 0xd8b184]] as const) lay(new THREE.CylinderGeometry(r * k, r * k, 0.02, 24), colour, end * (long / 2 + 0.012 * (1.6 - k)));
      // Stakes keep it from rolling away.
      for (const z of [-HALF - 0.2, HALF + 0.2]) put(t.x, finish(new THREE.CylinderGeometry(0.05, 0.06, 0.8, 10).translate(t.x + r + 0.07, y + 0.1, z), 0x5b4028, 0.9, 0));
    } else if (t.kind === 'rock') {
      for (let z = -HALF + 0.3; z < HALF; z += rng.range(0.75, 1.15)) {
        const s = rng.range(0.5, 0.75);
        const tall = t.size * rng.range(0.8, 1);
        const g = boulder(1).rotateY(rng.range(0, 6)).scale(s, tall, s);
        g.computeBoundingBox();
        g.translate(t.x + rng.range(-0.1, 0.1), top + 0.03 - g.boundingBox!.max.y, z);
        put(t.x, finish(g, new THREE.Color(theme.stone).multiplyScalar(rng.range(0.75, 1.05)).getHex(), 0.92, 0));
      }
    } else {
      const high = t.size + 0.25;
      for (let z = -HALF; z < HALF - 0.1; z += HALF / 2) {
        const g = new RoundedBoxGeometry(0.62, high, HALF / 2 - 0.04, 3, 0.05).translate(t.x - 0.02, top - high / 2 + 0.02, z + HALF / 4);
        put(t.x, finish(g, new THREE.Color(theme.stone).multiplyScalar(rng.range(0.8, 1.1)).getHex(), 0.9, 0));
      }
    }
  }
  // Plank decks up every take-off ramp, on posts, with a striped lip.
  for (const { from, to } of track.ramps) {
    const start = from + (to - from) * 0.3;
    const n = Math.round((to - start) / 0.32);
    for (let i = 0; i < n; i++) {
      const x = start + ((i + 0.5) / n) * (to - start);
      const last = i >= n - 2;
      const tilt = Math.atan(track.slope(Math.min(x, to - 0.35), 0.15));
      const paint = last ? (i % 2 ? 0xf4f1ff : theme.lip) : new THREE.Color(0xb98a58).multiplyScalar(rng.range(0.75, 1.1)).getHex();
      put(x, finish(new RoundedBoxGeometry(0.3, 0.06, HALF * 2 - 0.5, 1, 0.012).rotateZ(tilt).translate(x, track.height(Math.min(x, to - 0.1)) - 0.012, rng.range(-0.05, 0.05)), paint, 0.8, 0));
    }
    const foot = Math.max(0.2, track.height(to - 0.1) - track.height(to + 6));
    for (const z of [-HALF + 0.3, 0, HALF - 0.3]) put(to, finish(new RoundedBoxGeometry(0.14, foot + 0.3, 0.14, 1, 0.02).translate(to + 0.02, track.height(to - 0.1) - (foot + 0.3) / 2, z), 0x6b4a2c, 0.9, 0));
  }
  for (const parts of stretch.values()) add(parts);
  return group;
}

const canGeometry = () => mergeGeometries([
  finish(new RoundedBoxGeometry(0.62, 0.78, 0.3, 4, 0.07), 0xf0283c, 0.35, 0.1),
  finish(new RoundedBoxGeometry(0.42, 0.07, 0.34, 2, 0.02).rotateZ(0.9), 0xffffff, 0.4, 0),
  finish(new RoundedBoxGeometry(0.42, 0.07, 0.34, 2, 0.02).rotateZ(-0.9), 0xffffff, 0.4, 0),
  finish(new THREE.TorusGeometry(0.13, 0.035, 10, 20, Math.PI).translate(-0.06, 0.39, 0), 0xb01424, 0.4, 0.1),
  finish(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 16).rotateZ(-0.5).translate(0.24, 0.45, 0), 0x1b1b22, 0.4, 0.5),
])!;
const coinGeometry = () => mergeGeometries([
  finish(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 32).rotateX(Math.PI / 2), 0xffc21a, 0.25, 0.7),
  finish(new THREE.TorusGeometry(0.26, 0.04, 10, 36), 0xffe07a, 0.22, 0.8),
  finish(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 5).rotateX(Math.PI / 2), 0xfff0b0, 0.3, 0.6),
])!;

/** Fuel cans and coins, floating in the rider's lane until they are taken. */
export class Pickups {
  readonly group = new THREE.Group();
  private readonly sets: { items: Pickup[]; mesh: THREE.InstancedMesh }[];
  private readonly m = new THREE.Matrix4();

  constructor(items: Pickup[], private readonly z: number) {
    this.sets = (['fuel', 'coin'] as const).map((kind) => {
      const mine = items.filter((i) => i.kind === kind);
      const mesh = new THREE.InstancedMesh(kind === 'fuel' ? canGeometry() : coinGeometry(), finishMaterial('plain'), Math.max(1, mine.length));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      return { items: mine, mesh };
    });
  }
  /** Draws only what is still there and near `x`. */
  update(x: number, clock: number): void {
    for (const { items, mesh } of this.sets) {
      let n = 0;
      for (const i of items) {
        if (i.taken || Math.abs(i.x - x) > 70) continue;
        this.m.makeRotationY(clock * (i.kind === 'coin' ? 2.6 : 1.2) + i.x * 0.3).setPosition(i.x, i.y + Math.sin(clock * 3 + i.x) * 0.06 + (i.kind === 'fuel' ? 0.15 : 0), this.z);
        mesh.setMatrixAt(n++, this.m);
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh } of this.sets) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
  }
}
