import * as THREE from 'three';
import { patch } from './patch';

/** Gives a part one colour and one finish: roughness and metalness. */
export function finish(g: THREE.BufferGeometry, colour: THREE.ColorRepresentation, rough: number, metal: number): THREE.BufferGeometry {
  const out = g.index ? g : new THREE.BufferGeometry().copy(g).setIndex([...Array(g.getAttribute('position').count).keys()]);
  const n = out.getAttribute('position').count;
  const c = new THREE.Color(colour);
  out.setAttribute('color', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]!), 3));
  out.setAttribute('finish', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? metal : rough)), 2));
  for (const name of Object.keys(out.attributes)) if (!['position', 'normal', 'color', 'finish'].includes(name)) out.deleteAttribute(name);
  return out;
}
export const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));

/** Vertex colours plus per-vertex roughness and metalness, so a whole assembly is one draw call. */
export function finishMaterial(key: string): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true }), {
    key: `finish-${key}`,
    vertexHead: 'attribute vec2 finish; varying vec2 vFinish;',
    vertex: { begin_vertex: 'vFinish = finish;' },
    fragmentHead: 'varying vec2 vFinish;',
    fragment: { roughnessmap_fragment: 'roughnessFactor = vFinish.x;', metalnessmap_fragment: 'metalnessFactor = vFinish.y;' },
  });
}
