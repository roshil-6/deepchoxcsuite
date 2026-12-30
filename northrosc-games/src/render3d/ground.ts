import * as THREE from 'three';
import { FRAMES, type Loop } from '@/sdk/circuit';
import { smoothstep } from '@/sdk/math';
import { patch } from './patch';
import { MIRROR } from './pipeline';
import { pbrParams, type PbrMaps } from './textures';

/** Answers how far a place is from a closed road, and whether it lies inside the loop. */
export function loopFinder(track: Loop) {
  const nearest = (x: number, z: number) => {
    let best = Infinity;
    let k = 0;
    for (let i = 0; i < FRAMES; i += 3) {
      const d = (track.x[i]! - x) ** 2 + (track.z[i]! - z) ** 2;
      if (d < best) { best = d; k = i; }
    }
    return { d: Math.sqrt(best), k };
  };
  const inside = (x: number, z: number) => {
    let odd = false;
    for (let i = 0, j = FRAMES - 8; i < FRAMES; j = i, i += 8)
      if (track.z[i]! > z !== track.z[j]! > z && x < ((track.x[j]! - track.x[i]!) * (z - track.z[i]!)) / (track.z[j]! - track.z[i]!) + track.x[i]!) odd = !odd;
    return odd;
  };
  return { nearest, inside };
}

/** Rolling ground, finest near the middle. Steep parts turn to rock. */
export function createTerrain(height: (x: number, z: number) => number, surface: PbrMaps, tint: number, stone: number): THREE.Mesh {
  const n = 236;
  const pos: number[] = [];
  const uv: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  const spread = (i: number) => { const u = (i / n) * 2 - 1; return Math.sign(u) * (Math.abs(u) ** 1.75) * 1150; };
  const dry = new THREE.Color(tint);
  const rock = new THREE.Color(stone).multiply(dry);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = spread(i);
    const z = spread(j);
    const y = height(x, z);
    const steep = Math.hypot(height(x + 4, z) - y, height(x, z + 4) - y) / 4;
    const c = dry.clone().lerp(rock, smoothstep(0.35, 0.75, steep));
    pos.push(x, y, z);
    uv.push(x / 6, z / 6);
    colour.push(c.r, c.g, c.b);
    if (i < n && j < n) {
      const a = j * (n + 1) + i;
      index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = patch(new THREE.MeshStandardMaterial({ ...pbrParams(surface), vertexColors: true, metalness: 0 }), {
    key: 'terrain',
    fragment: { map_fragment: 'diffuseColor.rgb *= 0.55 + 0.95 * texture2D(map, vMapUv * 0.063).g; diffuseColor.rgb *= 0.7 + 0.6 * texture2D(map, vMapUv * 0.011).g;' },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.layers.enable(MIRROR);
  return mesh;
}
