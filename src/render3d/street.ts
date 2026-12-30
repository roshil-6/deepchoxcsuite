import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { finish, finishMaterial } from './finish';

/** One metre of concrete barrier along z. */
export function barrierGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const r = 0.05;
  s.moveTo(-0.3, 0); s.lineTo(0.3, 0); s.lineTo(0.3, 0.12); s.lineTo(0.13, 0.36); s.lineTo(0.1, 0.92 - r);
  s.quadraticCurveTo(0.1, 0.92, 0.1 - r, 0.92); s.lineTo(-0.1 + r, 0.92); s.quadraticCurveTo(-0.1, 0.92, -0.1, 0.92 - r);
  s.lineTo(-0.13, 0.36); s.lineTo(-0.3, 0.12);
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: [6, 2, 1][level], steps: 1 }).translate(0, 0, -0.5);
}

/** A post whose arm runs along +x. */
export function lampGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const seg = [14, 8, 5][level]!;
  const steel = (g: THREE.BufferGeometry) => finish(g, 0x50545f, 0.45, 0.8);
  const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 7, 0), new THREE.Vector3(0, 8.4, 0), new THREE.Vector3(3.2, 8.4, 0)), [14, 7, 3][level]!, 0.06, seg);
  const glow = finish(new RoundedBoxGeometry(1, 0.05, 0.24, 1, 0.02).translate(3.4, 8.29, 0), 0xffffff, 9, 0);
  return mergeGeometries([steel(new THREE.CylinderGeometry(0.08, 0.13, 7, seg).translate(0, 3.5, 0)), steel(arm), steel(new RoundedBoxGeometry(1.15, 0.13, 0.34, 1, 0.05).translate(3.4, 8.38, 0)), glow])!;
}

/** Parts finished rougher than 2 glow in the lamp's own colour. */
export function lampMaterial(colour: THREE.Color): THREE.MeshStandardMaterial {
  const m = finishMaterial('lamp');
  const base = m.onBeforeCompile;
  const tone = { value: colour.clone().multiplyScalar(9) };
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.uniforms.lampTone = tone;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lampTone;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vFinish.x > 2.0) totalEmissiveRadiance += lampTone;');
  };
  return m;
}
