import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '@/sdk/math';
import { patch } from './patch';
import { pbrParams, type PbrMaps } from './textures';
import { createNoise2 } from '@/sdk/noise';
import type { Rng } from '@/sdk/rng';

/** Three detail levels, finest first. */
export type Trio = [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
export const trio = (f: (level: 0 | 1 | 2) => THREE.BufferGeometry): Trio => [f(0), f(1), f(2)];
export const place = (x: number, y: number, z: number, turn = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(sx, sy, sz));

/** Tall bare trunk with a spray of drooping fronds. */
function palm(level: 0 | 1 | 2, rng: Rng): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const lean = (y: number) => (y / 7) ** 2 * 0.7;
  const trunk = new THREE.CylinderGeometry(0.15, 0.26, 7, [10, 6, 4][level]!, [10, 4, 1][level]!, true).translate(0, 3.5, 0);
  const t = trunk.getAttribute('position');
  for (let v = 0; v < t.count; v++) t.setX(v, t.getX(v) + lean(t.getY(v)));
  const [fronds, parts] = ([[17, 7], [11, 4], [7, 2]] as const)[level]!;
  const pos: number[] = [];
  const nor: number[] = [];
  const colour: number[] = [];
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 * 2.4 + rng.range(-0.15, 0.15);
    const rise = i / fronds;
    const long = rng.range(2.7, 3.4);
    const at = (k: number, side: number) => {
      const out = k * long * (1 - 0.18 * k);
      const w = Math.sin(Math.min(1, k * 1.15 + 0.1) * Math.PI * 0.95) * 0.46 * side;
      const y = 7 + k * (0.4 + rise * 1.5) - k * k * (2.6 - rise * 0.9) - Math.abs(w) * 0.55;
      return [lean(7) + Math.cos(a) * out - Math.sin(a) * w, y, Math.sin(a) * out + Math.cos(a) * w] as const;
    };
    for (let k = 0; k < parts; k++) for (const s of [1, -1]) {
      const [p, q, r, u] = [at(k / parts, 0), at((k + 1) / parts, 0), at(k / parts, s), at((k + 1) / parts, s)];
      for (const [v, dark] of [[p, 0.62], [r, 0.9], [q, 0.7], [q, 0.7], [r, 0.9], [u, 1]] as const) {
        pos.push(...v);
        const n = new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
        nor.push(n.x, n.y, n.z);
        colour.push(...Array(3).fill(dark * (0.75 + 0.25 * rise)));
      }
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(pos.filter((_, i) => i % 3 !== 1).map((v) => v * 0.4), 2));
  crown.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  trunk.setAttribute('color', new THREE.BufferAttribute(new Float32Array(t.count * 3).fill(1), 3));
  return { trunk, crown };
}

export type TreeKind = 'broad' | 'pine' | 'palm';
/** Trunk and a crown of noisy, smoothly joined blobs. */
export function tree(level: 0 | 1 | 2, kind: TreeKind, rng: Rng): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  if (kind === 'palm') return palm(level, rng);
  const noise = createNoise2(kind === 'pine' ? 5 : 6);
  const seg = [12, 7, 4][level]!;
  const trunk = new THREE.CylinderGeometry(0.1, 0.24, kind === 'pine' ? 2.4 : 3, seg, level ? 1 : 4, true).translate(0, kind === 'pine' ? 1.2 : 1.5, 0);
  const crowns: THREE.BufferGeometry[] = [];
  if (kind === 'pine') {
    const tiers = [7, 5, 3][level]!;
    for (let i = 0; i < tiers; i++) {
      const k = i / tiers;
      const r = (1 - k) ** 0.85 * 1.9 + 0.25;
      const cone = new THREE.ConeGeometry(r, 9 / tiers + 0.7, [22, 11, 6][level]!, level ? 1 : 3, true);
      const p = cone.getAttribute('position');
      for (let v = 0; v < p.count; v++) {
        const a = Math.atan2(p.getZ(v), p.getX(v));
        const droop = 1 + noise(Math.cos(a) * 2.4 + i * 7, Math.sin(a) * 2.4) * 0.36;
        p.setXYZ(v, p.getX(v) * droop, p.getY(v) - Math.hypot(p.getX(v), p.getZ(v)) * 0.12, p.getZ(v) * droop);
      }
      crowns.push(cone.translate(0, 1.5 + k * 7.6 + 0.6, 0));
    }
  } else {
    const blobs = [[0, 5.1, 0, 2], [1.35, 4.4, 0.3, 1.45], [-1.1, 4.3, 0.9, 1.5], [-0.3, 4.4, -1.35, 1.5], [0.5, 6.3, 0.3, 1.25]] as const;
    for (const [x, y, z, r] of level === 2 ? blobs.slice(0, 3) : blobs) {
      const ball = new THREE.SphereGeometry(r, [18, 10, 6][level]!, [13, 7, 4][level]!);
      const p = ball.getAttribute('position');
      for (let v = 0; v < p.count; v++) {
        const [a, b, c] = [p.getX(v), p.getY(v), p.getZ(v)];
        const k = 1 + (noise(a * 1.5 + x * 5 + c * 0.7, b * 1.5 + y + c * 1.1) * 0.24 + noise(a * 3.7 + c, b * 3.7 - c * 2) * 0.13);
        p.setXYZ(v, a * k, b * k * 0.88, c * k);
      }
      crowns.push(ball.translate(x, y, z));
    }
  }
  const crown = mergeGeometries(crowns)!;
  crown.computeVertexNormals();
  // Rounds the lighting across the whole crown, and darkens its underside and heart.
  const p = crown.getAttribute('position');
  const n = crown.getAttribute('normal');
  const colour = new Float32Array(p.count * 3);
  const mid = kind === 'pine' ? 5 : 5;
  for (let v = 0; v < p.count; v++) {
    const out = new THREE.Vector3(p.getX(v), kind === 'pine' ? 0.7 : p.getY(v) - mid + 0.6, p.getZ(v)).normalize();
    const m = new THREE.Vector3(n.getX(v), n.getY(v), n.getZ(v)).lerp(out, 0.55).normalize();
    n.setXYZ(v, m.x, m.y, m.z);
    const reach = Math.hypot(p.getX(v), p.getZ(v)) / 2.4;
    const ao = kind === 'pine' ? clamp(0.32 + reach * 0.8, 0.3, 1) : clamp(0.35 + (p.getY(v) - 2.6) * 0.17 + reach * 0.12, 0.28, 1);
    colour.fill(ao * rng.range(0.93, 1), v * 3, v * 3 + 3);
  }
  crown.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  trunk.setAttribute('color', new THREE.BufferAttribute(new Float32Array(trunk.getAttribute('position').count * 3).fill(1), 3));
  return { trunk, crown };
}

/** Leaves that sway in the wind. */
export function crownMaterial(leaves: PbrMaps, kind: 'broad' | 'pine', time: { value: number }): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ ...pbrParams(leaves), metalness: 0, vertexColors: true, side: kind === 'pine' ? THREE.DoubleSide : THREE.FrontSide }), {
    key: `crown-${kind}`, uniforms: { clock: time }, vertexHead: 'uniform float clock;',
    vertex: { begin_vertex: 'float gust = clock * 1.4 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05; transformed.xz += vec2(sin(gust), cos(gust * 0.8)) * 0.012 * max(0.0, position.y - 1.5) * (1.0 + 0.5 * sin(gust * 3.1 + position.x));' },
  });
}

/** A noisy rock about one metre in radius. */
export function boulder(level: 0 | 1 | 2): THREE.BufferGeometry {
  const bump = createNoise2(77);
  const g = new THREE.SphereGeometry(1, [28, 14, 7][level], [20, 10, 5][level]);
  const p = g.getAttribute('position');
  for (let v = 0; v < p.count; v++) {
    const [a, b, c] = [p.getX(v), p.getY(v), p.getZ(v)];
    const k = 1 + bump(a * 1.3 + c, b * 1.3 - c * 0.6) * 0.34 + (level ? 0 : bump(a * 4 + c * 2, b * 4) * 0.07);
    p.setXYZ(v, a * k, b * k, c * k);
  }
  g.computeVertexNormals();
  return g;
}
