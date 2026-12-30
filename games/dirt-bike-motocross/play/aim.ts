import * as THREE from 'three';
import { gradeLanding, wrap, type Bike } from '../logic';
import { GRAVITY, type Track } from './track';

const DOTS = 26;
const TONES = { clean: new THREE.Color(0.35, 2.4, 0.5), fair: new THREE.Color(2.6, 1.7, 0.2), rough: new THREE.Color(2.8, 1.1, 0.12), crash: new THREE.Color(3, 0.2, 0.2) };

/** Landing marker: a dotted path to where the bike will come down, coloured by how that landing would be judged now. */
export class LandingMarker {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), DOTS + 1);
    this.mesh.frustumCulled = false;
  }
  /** Hidden unless the bike is flying, or close to a jump at riding speed. */
  aim(b: Bike, track: Track, z: number): void {
    const lip = b.air > 0 ? null : track.lips.find((l) => l.x > b.x && l.x - b.x < 15);
    const show = b.down <= 0 && b.finish === null && (b.air > 0.12 || (lip && b.vx > 7));
    this.mesh.visible = Boolean(show);
    if (!show) return;
    let [x, y, vx, vy, angle] = [b.x, b.y, b.vx, b.vy, b.angle];
    if (lip) {
      const a = Math.atan(lip.slope);
      [x, y, vx, vy, angle] = [lip.x, lip.y + 0.72, b.vx * Math.cos(a), b.vx * Math.sin(a), 0];
    }
    const path: { x: number; y: number }[] = [];
    const dt = 0.02;
    let down = false;
    for (let t = 0; t < 4 && !down; t += dt) {
      vy -= GRAVITY * dt;
      x += vx * dt;
      y += vy * dt;
      down = y - 0.62 <= track.height(x);
      path.push({ x, y });
    }
    const slope = track.slope(x, 0.6);
    const impact = Math.max(0, (vx * slope - vy) / Math.hypot(1, slope));
    // On the ramp only the speed can be judged. In the air the bike's own angle counts too.
    this.mesh.material.color.copy(TONES[gradeLanding(lip ? 0 : wrap(angle - Math.atan(slope)), impact)]);
    for (let i = 0; i < DOTS; i++) {
      const p = path[Math.floor(((i + 1) / DOTS) * (path.length - 1))]!;
      const s = 0.045 + 0.035 * (i / DOTS);
      this.mesh.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(p.x, p.y - 0.45 * (i / DOTS), z));
    }
    this.turn.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan(slope));
    this.mesh.setMatrixAt(DOTS, this.m.compose(new THREE.Vector3(x, track.height(x) + 0.05, z), this.turn, new THREE.Vector3(1.1, 0.035, 0.4)));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
