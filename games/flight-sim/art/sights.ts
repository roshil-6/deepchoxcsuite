import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { MIRROR } from '@/render3d/pipeline';
import { lerp } from '@/sdk/math';
import type { Obstacle } from '../play/flight';
import type { Mission, Sight } from '../play/missions';

type V = [number, number, number];
const tube = (a: V, b: V, r: number, seg = 8) => {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
  return g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Cable-stayed bridge along x, `long` metres from end to end, with its deck at 62 m. */
function bridge(long: number, bed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const deck = 62;
  parts.push(finish(box(long, 3.4, 27).translate(0, deck, 0), 0xb8bdc7, 0.7, 0.1), finish(box(long, 0.3, 24).translate(0, deck + 1.8, 0), 0x3b3e46, 0.9, 0));
  for (const s of [1, -1]) parts.push(finish(box(long, 1.1, 0.4).translate(0, deck + 2.3, s * 13), 0xe9ecf1, 0.5, 0.2));
  for (let k = 1; k < long / 16; k++) parts.push(finish(box(6, 0.1, 0.4).translate(-long / 2 + k * 16, deck + 2, 0), 0xffffff, 0.8, 0));
  for (const t of [-0.24, 0.24]) {
    const x = long * t;
    for (const s of [1, -1]) {
      parts.push(finish(tube([x, bed, s * 21], [x, deck + 45, s * 15], 4.4, 4), 0xf1f3f6, 0.55, 0.05));
      parts.push(finish(tube([x, deck + 45, s * 15], [x, 238, s * 2.4], 3.4, 4), 0xf1f3f6, 0.55, 0.05));
    }
    parts.push(finish(box(5, 5, 42).translate(x, deck - 5, 0), 0xe3e6eb, 0.6, 0.05), finish(new THREE.SphereGeometry(1.8, 12, 8).translate(x, 241, 0), 0xff2a1a, 0.4, 0));
    for (let k = 1; k <= 15; k++) for (const d of [1, -1]) for (const s of [1, -1])
      parts.push(finish(tube([x + d * k * long * 0.0152, deck + 2, s * 13], [x, 146 + k * 5.8, s * 7], 0.32, 5), 0xf6f7f9, 0.35, 0.4));
  }
  for (let k = 0; k <= 10; k++) { const x = (k / 10 - 0.5) * long; if (Math.abs(x) > long * 0.4) parts.push(finish(box(6, deck - bed, 16).translate(x, (deck + bed) / 2, 0), 0xc9cdd4, 0.8, 0)); }
  return mergeGeometries(parts)!;
}
/** A slender tower that steps back as it climbs, with a needle on top. */
function spire(h: number): { solid: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const glass: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const steps = 13;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [(i / steps) * h * 0.82, ((i + 1) / steps) * h * 0.82];
    for (let w = 0; w < 3; w++) {
      // The three wings stop at different heights, winding up the tower.
      const top = steps - 1 - ((w * 2) % 5) - w;
      if (i > top) continue;
      const reach = lerp(44, 9, i / steps);
      const g = new THREE.CapsuleGeometry(lerp(13, 6, i / steps), reach, 4, 18).rotateX(Math.PI / 2);
      const p = g.getAttribute('position');
      const r = lerp(13, 6, i / steps);
      for (let v = 0; v < p.count; v++) p.setXYZ(v, p.getX(v), p.getY(v) > 0 ? b : a, p.getZ(v) + reach / 2);
      g.computeVertexNormals();
      glass.push(finish(g.rotateY((w * Math.PI * 2) / 3 + 0.4), 0x7fa3bd, 0.09, 0.85));
      solid.push(finish(new THREE.CylinderGeometry(r + 0.5, r + 0.5, 1.6, 18).translate(0, b, reach).rotateY((w * Math.PI * 2) / 3 + 0.4), 0xe6eaf0, 0.3, 0.6));
    }
    const c = lerp(17, 8, i / steps);
    glass.push(finish(new THREE.CylinderGeometry(c, c, b - a, 24).translate(0, (a + b) / 2, 0), 0x8fb2c9, 0.09, 0.85));
    solid.push(finish(new THREE.CylinderGeometry(c + 0.6, c + 0.6, 2.2, 24).translate(0, b, 0), 0xe9edf2, 0.3, 0.6));
  }
  solid.push(finish(new THREE.CylinderGeometry(1, 6, h * 0.13, 16).translate(0, h * 0.885, 0), 0xdfe4ea, 0.25, 0.8));
  solid.push(finish(new THREE.CylinderGeometry(0.3, 1, h * 0.06, 10).translate(0, h * 0.97, 0), 0xdfe4ea, 0.25, 0.8));
  solid.push(finish(new THREE.CylinderGeometry(95, 100, 8, 48).translate(0, 4, 0), 0xe5dccb, 0.8, 0));
  return { solid: mergeGeometries(solid)!, glass: mergeGeometries(glass)! };
}
const HUB = 92;
function mast(): THREE.BufferGeometry {
  return mergeGeometries([
    finish(new THREE.CylinderGeometry(1.7, 3.2, HUB, 20).translate(0, HUB / 2, 0), 0xf4f6f8, 0.5, 0.05),
    finish(at(new THREE.CapsuleGeometry(2.4, 8, 6, 14), 0, HUB + 0.5, -2.5, Math.PI / 2), 0xf4f6f8, 0.4, 0.05),
    finish(new THREE.SphereGeometry(0.6, 10, 8).translate(0, HUB + 3.4, -5), 0xff2a1a, 0.4, 0),
  ])!;
}
function rotor(): THREE.BufferGeometry {
  const parts = [finish(new THREE.SphereGeometry(2.2, 16, 10).scale(1, 1, 1.4), 0xf4f6f8, 0.4, 0.05)];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.CylinderGeometry(0.35, 1.7, 55, 10, 12).scale(1, 1, 0.22).translate(0, 28, 0);
    const p = g.getAttribute('position');
    for (let v = 0; v < p.count; v++) { const a = lerp(0.6, 0.06, p.getY(v) / 56); const [x, z] = [p.getX(v), p.getZ(v)]; p.setXYZ(v, x * Math.cos(a) - z * Math.sin(a), p.getY(v), x * Math.sin(a) + z * Math.cos(a)); }
    g.computeVertexNormals();
    parts.push(finish(g.rotateZ((i * Math.PI * 2) / 3), 0xfafbfc, 0.4, 0.05));
  }
  return mergeGeometries(parts)!;
}
const WHEEL = 64;
function wheelRim(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [-3, 3]) parts.push(finish(new THREE.TorusGeometry(WHEEL, 0.7, 8, 90).translate(0, 0, z), 0xf4f6fa, 0.35, 0.4));
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const [x, y] = [Math.cos(a) * WHEEL, Math.sin(a) * WHEEL];
    parts.push(finish(tube([0, 0, i % 2 ? 2.4 : -2.4], [x, y, 0], 0.13, 4), 0xdfe4ec, 0.3, 0.7), finish(tube([x, y, -3], [x, y, 3], 0.4, 5), 0xf4f6fa, 0.4, 0.3));
    parts.push(finish(new THREE.CapsuleGeometry(1.9, 3.2, 6, 12).rotateX(Math.PI / 2).translate(x * 1.055, y * 1.055, 0), [0xff4d2e, 0x22b8cf, 0xffc22e, 0x6d5ce8][i % 4]!, 0.15, 0.2));
  }
  parts.push(finish(new THREE.CylinderGeometry(3, 3, 9, 20).rotateX(Math.PI / 2), 0xe2e6ee, 0.4, 0.4));
  return mergeGeometries(parts)!;
}
function wheelStand(): THREE.BufferGeometry {
  const parts = [finish(box(70, 5, 34).translate(0, 2.5, 0), 0xd9dde4, 0.7, 0)];
  for (const s of [1, -1]) for (const x of [-27, 27]) parts.push(finish(tube([x, 0, s * 16], [0, WHEEL + 9, s * 5.5], 1.5, 10), 0xf4f6fa, 0.4, 0.2));
  return mergeGeometries(parts)!;
}

/** Round obstacles that stand in for each landmark. Also read by the route tests. */
export function sightObstacles(mission: Mission): Obstacle[] {
  const out: Obstacle[] = [];
  for (const s of mission.def.sights ?? []) {
    if (s.kind === 'bridge') {
      const [ax, az, bx, bz] = [...s.from, ...s.to];
      for (let k = 0; k <= 60; k++) out.push({ x: lerp(ax, bx, k / 60), z: lerp(az, bz, k / 60), y: 0, r: 22, h: 66 });
      for (const t of [0.26, 0.74]) out.push({ x: lerp(ax, bx, t), z: lerp(az, bz, t), y: 0, r: 20, h: 243 });
    } else if (s.kind === 'turbines') for (const p of turbineSpots(mission, s)) out.push({ ...p, r: 24, h: HUB + 57 });
    else out.push({ x: s.x, z: s.z, y: Math.max(0, mission.height(s.x, s.z)), r: s.kind === 'spire' ? 40 : 34, h: s.kind === 'spire' ? s.h : 2 * WHEEL + 14 });
  }
  return out;
}
/** A line of turbines along the heading, on whatever ground is there. */
function turbineSpots(mission: Mission, s: Extract<Sight, { kind: 'turbines' }>): { x: number; y: number; z: number }[] {
  return Array.from({ length: s.count }, (_, i) => {
    const d = (i - (s.count - 1) / 2) * 330;
    const x = s.x + Math.sin(s.heading) * d;
    const z = s.z + Math.cos(s.heading) * d;
    return { x, y: Math.max(0, mission.height(x, z)), z };
  });
}

export function buildSights(mission: Mission, night: number): { root: THREE.Group; update(time: number, wind: THREE.Vector3): void } {
  const root = new THREE.Group();
  const plain = finishMaterial('plain');
  const turning: { node: THREE.Object3D; rate: number; from: number }[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(MIRROR);
    parent.add(mesh);
    return mesh;
  };
  const lights: number[] = [];
  for (const s of mission.def.sights ?? []) {
    if (s.kind === 'bridge') {
      const [ax, az, bx, bz] = [...s.from, ...s.to];
      const long = Math.hypot(bx - ax, bz - az);
      const m = add(bridge(long, -30), plain);
      m.position.set((ax + bx) / 2, 0, (az + bz) / 2);
      m.rotation.y = Math.atan2(-(bz - az), bx - ax);
      for (let k = 0; k < 90; k++) lights.push(lerp(ax, bx, k / 89), 70, lerp(az, bz, k / 89));
    } else if (s.kind === 'spire') {
      const { solid, glass } = spire(s.h);
      const node = new THREE.Group();
      node.position.set(s.x, mission.height(s.x, s.z) - 2, s.z);
      add(solid, plain, node);
      add(glass, plain, node);
      root.add(node);
    } else if (s.kind === 'wheel') {
      const node = new THREE.Group();
      node.position.set(s.x, Math.max(1, mission.height(s.x, s.z)), s.z);
      node.rotation.y = s.heading;
      add(wheelStand(), plain, node);
      const rim = add(wheelRim(), night > 0.5 ? Object.assign(plain.clone(), { onBeforeCompile: plain.onBeforeCompile, customProgramCacheKey: plain.customProgramCacheKey, emissive: new THREE.Color(0.5, 0.2, 0.9), emissiveIntensity: 0.6 }) : plain, node);
      rim.position.y = WHEEL + 9;
      turning.push({ node: rim, rate: 0.03, from: 0 });
      root.add(node);
    } else {
      const spots = turbineSpots(mission, s);
      const base = new THREE.InstancedMesh(mast(), plain, spots.length);
      const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.heading + Math.PI / 2);
      const blades = rotor();
      spots.forEach((p, i) => {
        base.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 2, p.z), face, new THREE.Vector3(1, 1, 1)));
        const node = new THREE.Group();
        node.position.set(p.x, p.y - 2, p.z);
        node.quaternion.copy(face);
        const r = add(blades, plain, node);
        r.position.set(0, HUB + 0.5, 4.8);
        turning.push({ node: r, rate: 1.1 + (i % 3) * 0.08, from: i * 1.7 });
        root.add(node);
      });
      base.castShadow = base.receiveShadow = true;
      base.frustumCulled = false;
      base.layers.enable(MIRROR);
      root.add(base);
    }
  }
  if (lights.length && night > 0.5) {
    const g = new THREE.SphereGeometry(1.1, 8, 6);
    const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffd9a0, emissiveIntensity: 7 }), lights.length / 3);
    for (let i = 0; i < lights.length / 3; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(lights[i * 3]!, lights[i * 3 + 1]!, lights[i * 3 + 2]!));
    m.frustumCulled = false;
    m.layers.enable(MIRROR);
    root.add(m);
  }
  return {
    root,
    update(time, wind) {
      const blow = 0.5 + Math.min(1, wind.length() / 9);
      for (const t of turning) t.node.rotation.z = t.from + time * t.rate * (t.rate > 0.5 ? blow : 1);
    },
  };
}
