import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lerp } from '@/sdk/math';
import { at, finish, finishMaterial } from './finish';

export function standGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, rough = 0.8, metal = 0, rx = 0) =>
    parts.push(finish(at(new RoundedBoxGeometry(w, h, d, level === 0 ? 2 : 1, 0.04), x, y, z, rx), hex, rough, metal));
  for (let i = 0; i < 9; i++) {
    box(24, 0.5 + i * 0.52, 0.95, 0, (0.5 + i * 0.52) / 2, i * 0.92, i % 2 ? 0x8b8f9f : 0x9a9eae);
    if (level === 0) box(24, 0.05, 0.36, 0, 0.62 + i * 0.52, i * 0.92 + 0.16, 0xf43f8e, 0.5);
  }
  const posts = level === 2 ? 2 : 5;
  for (let i = 0; i < posts; i++) {
    const x = lerp(-11.6, 11.6, i / (posts - 1));
    box(0.22, 9.2, 0.22, x, 4.6, 8.7, 0xe7e9f2, 0.35, 0.7);
    if (level < 2) box(0.16, 0.24, 9.6, x, 8.75, 4.2, 0xe7e9f2, 0.35, 0.7, -0.1);
  }
  box(25, 0.16, 10.4, 0, 9.05, 4, 0x5b2be0, 0.45, 0.2, -0.1);
  box(25, 0.55, 0.12, 0, 8.5, -1.16, 0xffffff, 0.5);
  return mergeGeometries(parts)!;
}

export function personGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const seg = [9, 6, 4][level]!;
  const parts = [
    finish(new THREE.CapsuleGeometry(0.17, 0.36, level ? 1 : 3, seg).translate(0, 0.42, 0), 0xffffff, 0.85, 0),
    finish(new THREE.SphereGeometry(0.115, seg, Math.max(3, seg - 2)).translate(0, 0.9, 0), 0xc58c6a, 0.8, 0),
  ];
  if (level < 2) for (const s of [1, -1]) parts.push(finish(at(new THREE.CapsuleGeometry(0.045, 0.34, 1, 5), s * 0.27, 0.8, 0, 0, 0, -s * 0.62), 0xc58c6a, 0.8, 0));
  return mergeGeometries(parts)!;
}

/** A standing spectator with both arms up, about 1.7 m tall. The shirt takes the instance colour. */
export function fanGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const n = [12, 7, 4][level]!;
  const caps = [4, 2, 1][level]!;
  const limb = (ax: number, ay: number, bx: number, by: number, bz: number, r: number, hex: number, rough: number) => {
    const d = new THREE.Vector3(bx - ax, by - ay, bz);
    const g = new THREE.CapsuleGeometry(r, d.length(), caps, n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return finish(g.translate((ax + bx) / 2, (ay + by) / 2, bz / 2), hex, rough, 0);
  };
  const parts = [
    finish(new THREE.CapsuleGeometry(0.15, 0.3, caps, n).scale(1.12, 1, 0.72).translate(0, 1.16, 0), 0xffffff, 0.86, 0),
    finish(new THREE.SphereGeometry(0.105, n, n).scale(0.92, 1.15, 1).translate(0, 1.6, 0.01), 0xb9805c, 0.8, 0),
    finish(new THREE.SphereGeometry(0.115, n, n, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.95, 1.05, 1.05).translate(0, 1.625, -0.012), 0x2a1c16, 0.81, 0),
  ];
  for (const s of [1, -1]) {
    parts.push(limb(s * 0.09, 0.86, s * 0.12, 0.08, 0.02, 0.066, 0x2c3350, 0.8));
    if (level === 2) { parts.push(limb(s * 0.2, 1.36, s * 0.3, 1.88, 0.06, 0.04, 0xb9805c, 0.8)); continue; }
    parts.push(limb(s * 0.18, 1.36, s * 0.34, 1.5, 0.1, 0.052, 0xffffff, 0.86), limb(s * 0.34, 1.5, s * 0.29, 1.84, 0.1, 0.038, 0xb9805c, 0.8));
  }
  return mergeGeometries(parts)!;
}

/** Shirts take the instance colour, skin does not. `excite` makes the crowd jump. */
export function crowdMaterial(time: { value: number }, excite: { value: number }): THREE.MeshStandardMaterial {
  const m = finishMaterial('crowd');
  const shell = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    shell(s, r);
    Object.assign(s.uniforms, { clock: time, excite });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float clock, excite;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (finish.x < 0.82) vColor.rgb = color.rgb;')
      .replace('vFinish = finish;', 'vFinish = finish; float seat = instanceMatrix[3].x + instanceMatrix[3].z; transformed.y += abs(sin(clock * (5.0 + fract(seat * 3.7) * 3.0) + seat * 2.3)) * excite * (0.12 + 0.3 * fract(seat * 7.3)); transformed.x += sin(clock * 3.0 + seat) * 0.04 * step(0.7, position.y);');
  };
  return m;
}

export const SIGNS: [string, string, string][] = [
  ['VOLTA', '#22D3EE', '#0b0a1f'], ['KITE FUEL', '#A3E635', '#14122e'], ['NORTHROSC', '#F43F8E', '#ffffff'], ['NORTH PIER', '#FACC15', '#14122e'], ['HALO TYRES', '#7C3AED', '#ffffff'], ['BRAKE LATE', '#ffffff', '#E11D48'],
];
/** All boards share one picture, one row each. */
export function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128 * SIGNS.length;
  const g = c.getContext('2d')!;
  SIGNS.forEach(([text, back, ink], i) => {
    g.fillStyle = back;
    g.fillRect(0, i * 128, 1024, 128);
    g.fillStyle = ink;
    g.globalAlpha = 0.16;
    for (let k = -1; k < 12; k++) { g.beginPath(); g.moveTo(k * 100, i * 128 + 128); g.lineTo(k * 100 + 40, i * 128 + 128); g.lineTo(k * 100 + 100, i * 128); g.lineTo(k * 100 + 60, i * 128); g.fill(); }
    g.globalAlpha = 1;
    g.font = '800 92px "Bricolage Grotesque Variable", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 512, i * 128 + 70, 960);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** One sign from the shared picture. */
export function board(row: number, width: number, height: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / SIGNS.length);
  return g;
}
