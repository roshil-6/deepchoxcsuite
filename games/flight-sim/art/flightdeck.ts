import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { patch } from '@/render3d/patch';
import { clamp } from '@/sdk/math';
import type { Readings } from './aircraft';

const W = 1536;
const H = 512;
const FONT = '"Figtree Variable", system-ui, sans-serif';
const CYAN = '#35d6ff';
const GREEN = '#5dff7a';
const AMBER = '#ffb52e';
const slice = 'gl_Position.z = gl_Position.w * (-0.99999 + 0.0002 * clamp(-mvPosition.z, 0.0, 4.0));';

/** The captain's seat of an airliner: three live screens, glareshield, window posts and controls. */
export class FlightDeck {
  readonly root = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly stick: THREE.Object3D;
  private readonly levers: THREE.Object3D;
  private wait = 0;

  /** Airbus cockpits have a side stick and a table; Boeings have a yoke. */
  constructor(yoke: boolean) {
    const paint = finishMaterial('flightdeck');
    const base = paint.onBeforeCompile;
    // Drawn in a thin slice right behind the lens, so nothing outside can poke through it.
    paint.onBeforeCompile = (s, r) => { base(s, r); s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${slice}`); };
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = patch(new THREE.MeshStandardMaterial({ map: this.texture, emissiveMap: this.texture, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.2 }), { key: 'screens', vertex: { project_vertex: slice } });
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, hex: number, rough = 0.85, metal = 0.05) => parts.push(finish(g, hex, rough, metal));
    const box = (w: number, h: number, d: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 2, r);
    const panel = yoke ? 0x4a4437 : 0x37424f;
    // Everything is placed relative to the captain's eye, looking along +z. Left is +x.
    add(at(box(2.7, 0.62, 0.06, 0.03), -0.35, -0.64, 0.82, 0.14), panel);
    for (const x of [0.435, 0, -0.435]) add(at(box(0.41, 0.395, 0.03), x, -0.525, 0.786, 0.14), 0x0b0c10, 0.5);
    // Glareshield with the autopilot panel set into its edge.
    add(at(box(2.7, 0.05, 0.5, 0.02), -0.35, -0.268, 0.92, 0.05), 0x15171c, 0.96);
    add(at(box(1.06, 0.075, 0.03), -0.42, -0.305, 0.675, 0.05), panel);
    for (let i = 0; i < 5; i++) {
      add(at(box(0.075, 0.024, 0.01, 0.003), -0.03 - i * 0.195, -0.291, 0.657), 0x050608, 0.2);
      add(at(new THREE.CylinderGeometry(0.012, 0.014, 0.02, 20), -0.03 - i * 0.195, -0.322, 0.652, Math.PI / 2), 0xb9bec8, 0.4, 0.3);
      for (const k of [-1, 1]) add(at(box(0.018, 0.014, 0.012, 0.003), -0.03 - i * 0.195 + k * 0.062, -0.322, 0.656), i === 1 ? 0x1f9c4a : 0xd9dce2, 0.6);
    }
    // Window posts and the overhead edge.
    const post = (a: [number, number, number], b: [number, number, number], r: number) => add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, r, 12), 0x8d949f, 0.6);
    post([-0.41, -0.42, 1.12], [-0.34, 0.62, 0.62], 0.026);
    post([0.7, -0.5, 0.95], [0.5, 0.62, 0.5], 0.036);
    post([-1.5, -0.5, 0.95], [-1.15, 0.62, 0.5], 0.036);
    add(at(box(3, 0.16, 0.5, 0.04), -0.35, 0.68, 0.48, -0.35), 0x767d88, 0.7);
    for (const x of [0.02, -0.72]) add(at(box(0.46, 0.012, 0.13, 0.005), x, 0.5, 0.56, -0.9), 0x22262e, 0.3);
    add(at(box(0.08, 0.5, 1.6, 0.03), 0.98, -0.52, 0.2), 0x59616d);
    // Centre stand with the thrust levers.
    add(at(box(0.36, 0.3, 0.6, 0.03), -0.6, -0.86, 0.5, -0.2), panel);
    const solid = mergeGeometries(parts)!;
    this.root.add(new THREE.Mesh(solid, paint));
    const screens = new THREE.Mesh(new THREE.PlaneGeometry(1.29, 0.43).rotateY(Math.PI), face);
    screens.position.set(0, -0.524, 0.768);
    screens.rotation.x = 0.14;
    this.root.add(screens);

    const grip: THREE.BufferGeometry[] = [];
    if (yoke) {
      for (const s of [1, -1]) {
        grip.push(finish(at(new THREE.CapsuleGeometry(0.019, 0.1, 6, 16), s * 0.15, 0.06, 0, 0, 0, -s * 0.16), 0x24262c, 0.6, 0));
        grip.push(finish(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(s * 0.145, 0, 0), new THREE.Vector3(s * 0.12, -0.05, 0), new THREE.Vector3(0, -0.045, 0.02)), 14, 0.017, 12), 0x2b2e35, 0.6, 0));
      }
      grip.push(finish(at(box(0.1, 0.055, 0.03), 0, -0.04, 0.01), 0x1b1d23, 0.5, 0));
      grip.push(finish(new THREE.CylinderGeometry(0.02, 0.028, 0.4, 14).translate(0, -0.24, 0.02), 0x3a3e47, 0.5, 0.2));
    } else {
      grip.push(finish(new THREE.CapsuleGeometry(0.024, 0.1, 6, 16).translate(0, 0.06, 0), 0x15161a, 0.6, 0));
      grip.push(finish(new THREE.SphereGeometry(0.01, 12, 8).translate(0, 0.125, -0.014), 0xd22d2d, 0.4, 0));
      grip.push(finish(new THREE.CylinderGeometry(0.045, 0.06, 0.04, 20).translate(0, -0.02, 0), 0x24262c, 0.8, 0));
    }
    const handle = new THREE.Mesh(mergeGeometries(grip)!, paint);
    handle.position.set(yoke ? 0 : 0.46, yoke ? -0.44 : -0.4, yoke ? 0.56 : 0.54);
    this.stick = handle;
    const arms: THREE.BufferGeometry[] = [];
    for (const x of [-0.05, 0.05]) {
      arms.push(finish(at(box(0.02, 0.2, 0.02, 0.006), x, 0.1, 0), 0xc9ced8, 0.4, 0.5));
      arms.push(finish(at(box(0.06, 0.035, 0.04, 0.01), x, 0.21, 0), 0xf0f2f5, 0.5, 0));
    }
    this.levers = new THREE.Mesh(mergeGeometries(arms)!, paint);
    this.levers.position.set(-0.6, -0.73, 0.5);
    this.root.add(handle, this.levers);
    this.root.traverse((o) => { o.frustumCulled = false; o.renderOrder = -5; });
  }

  update(dt: number, s: Readings): void {
    this.stick.rotation.set(-s.stickY * 0.2, 0, s.stickX * 0.45);
    this.levers.rotation.x = -0.45 + s.engine * 0.9;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1 / 15;
    const g = this.canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#040507';
    g.fillRect(0, 0, W, H);
    const screen = (i: number, draw: () => void) => {
      g.save();
      g.translate(i * 518 + 10, 26);
      g.beginPath(); g.rect(0, 0, 480, 460); g.clip();
      draw();
      g.restore();
    };
    screen(0, () => this.flight(g, s));
    screen(1, () => this.map(g, s));
    screen(2, () => this.engines(g, s));
    this.texture.needsUpdate = true;
  }

  /** Attitude in the middle, speed on the left, height on the right, heading below. */
  private flight(g: CanvasRenderingContext2D, s: Readings): void {
    g.save();
    g.beginPath(); g.roundRect(92, 40, 276, 330, 24); g.clip();
    g.translate(230, 205);
    g.rotate(-s.bank);
    g.translate(0, s.pitch * 420);
    g.fillStyle = '#1b86d8'; g.fillRect(-400, -900, 800, 900);
    g.fillStyle = '#7a4a21'; g.fillRect(-400, 0, 800, 900);
    g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 3; g.font = `600 17px ${FONT}`; g.textAlign = 'center';
    g.beginPath(); g.moveTo(-400, 0); g.lineTo(400, 0);
    for (let k = -4; k <= 4; k++) if (k) { const w = k % 2 ? 24 : 48; g.moveTo(-w, -k * 36.6); g.lineTo(w, -k * 36.6); if (k % 2 === 0) { g.fillText(String(Math.abs(k * 5)), -w - 18, -k * 36.6 + 6); g.fillText(String(Math.abs(k * 5)), w + 18, -k * 36.6 + 6); } }
    g.stroke();
    g.restore();
    g.strokeStyle = '#ffd23c'; g.lineWidth = 8; g.beginPath(); g.moveTo(138, 205); g.lineTo(190, 205); g.lineTo(190, 219); g.moveTo(322, 205); g.lineTo(270, 205); g.lineTo(270, 219); g.stroke();
    g.fillStyle = '#ffd23c'; g.fillRect(226, 201, 8, 8);
    const tape = (x: number, w: number, value: number, step: number, px: number, right: boolean) => {
      g.save();
      g.beginPath(); g.rect(x, 40, w, 330); g.clip();
      g.fillStyle = '#23272f'; g.fillRect(x, 40, w, 330);
      g.fillStyle = g.strokeStyle = '#eef1f6'; g.lineWidth = 3; g.font = `600 21px ${FONT}`; g.textAlign = right ? 'left' : 'right';
      for (let v = Math.ceil((value - 175 / px) / step) * step; v <= value + 175 / px; v += step) {
        if (v < 0) continue;
        const y = 205 - (v - value) * px;
        g.beginPath(); g.moveTo(right ? x : x + w, y); g.lineTo(right ? x + 10 : x + w - 10, y); g.stroke();
        g.fillText(String(v), right ? x + 15 : x + w - 15, y + 7);
      }
      g.restore();
      g.fillStyle = '#000'; g.strokeStyle = '#ffd23c'; g.lineWidth = 3;
      g.beginPath(); g.rect(x + 1, 184, w - 2, 42); g.fill(); g.stroke();
      g.fillStyle = GREEN; g.font = `800 27px ${FONT}`; g.textAlign = 'center'; g.fillText(String(Math.round(value)), x + w / 2, 215);
    };
    tape(2, 84, s.speed, 20, 2.1, false);
    // Red strip: slower than this and the wing stops flying.
    const y = 205 - (s.slowest - s.speed) * 2.1;
    if (y < 370) { g.fillStyle = '#ff3030'; g.fillRect(78, Math.max(40, y), 8, 370 - Math.max(40, y)); }
    tape(374, 92, s.height, 50, 0.9, true);
    g.fillStyle = CYAN; g.font = `700 20px ${FONT}`; g.textAlign = 'center';
    g.fillText('km/h', 44, 30); g.fillText('metres', 420, 30);
    g.fillStyle = '#fff'; g.fillText(`${s.climb >= 0 ? '▲' : '▼'} ${Math.abs(s.climb).toFixed(1)} m/s`, 416, 400);
    g.fillStyle = '#23272f'; g.fillRect(92, 392, 276, 52);
    g.save(); g.beginPath(); g.rect(92, 392, 276, 52); g.clip();
    const deg = ((s.heading * 180) / Math.PI + 720) % 360;
    g.fillStyle = g.strokeStyle = '#eef1f6'; g.lineWidth = 3; g.font = `600 20px ${FONT}`;
    for (let k = Math.ceil((deg - 34) / 10) * 10; k < deg + 34; k += 10) { const x = 230 + (k - deg) * 4.4; g.beginPath(); g.moveTo(x, 392); g.lineTo(x, 404); g.stroke(); g.fillText(String((k + 360) % 360), x, 428); }
    g.restore();
    g.fillStyle = '#ffd23c'; g.beginPath(); g.moveTo(230, 404); g.lineTo(221, 388); g.lineTo(239, 388); g.fill();
    if (s.stall > 0.05) { g.fillStyle = '#ff2626'; g.fillRect(170, 60, 120, 40); g.fillStyle = '#fff'; g.font = `800 28px ${FONT}`; g.fillText('STALL', 230, 90); }
  }

  /** Compass with the way to the next ring or the runway. */
  private map(g: CanvasRenderingContext2D, s: Readings): void {
    g.save();
    g.translate(240, 300);
    g.strokeStyle = '#eef1f6'; g.fillStyle = '#eef1f6'; g.lineWidth = 3; g.textAlign = 'center';
    g.beginPath(); g.arc(0, 0, 210, Math.PI, 0); g.stroke();
    g.strokeStyle = '#59616d'; g.setLineDash([8, 10]); g.beginPath(); g.arc(0, 0, 105, Math.PI, 0); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#eef1f6';
    for (let k = 0; k < 36; k++) {
      const a = Math.atan2(Math.sin((k * Math.PI) / 18 - s.heading), Math.cos((k * Math.PI) / 18 - s.heading));
      if (Math.abs(a) > 1.52) continue;
      g.save(); g.rotate(a);
      g.beginPath(); g.moveTo(0, -210); g.lineTo(0, k % 3 ? -198 : -190); g.stroke();
      if (k % 3 === 0) { g.font = `600 24px ${FONT}`; g.fillText(k % 9 ? String(k) : 'NESW'[k / 9]!, 0, -164); }
      g.restore();
    }
    const off = Math.atan2(Math.sin(s.goal.heading - s.heading), Math.cos(s.goal.heading - s.heading));
    const far = clamp(s.goal.distance / 6000, 0.05, 1) * 205;
    g.save(); g.rotate(clamp(off, -1.7, 1.7));
    g.strokeStyle = '#ff5cf0'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -18); g.lineTo(0, -far); g.stroke();
    g.fillStyle = '#ff5cf0'; g.beginPath(); g.arc(0, -far, 9, 0, 7); g.fill();
    g.restore();
    g.strokeStyle = '#ffd23c'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, -22); g.lineTo(0, 24); g.moveTo(-26, 0); g.lineTo(26, 0); g.moveTo(-11, 20); g.lineTo(11, 20); g.stroke();
    g.restore();
    g.font = `700 24px ${FONT}`; g.textAlign = 'left'; g.fillStyle = GREEN; g.fillText(`${Math.round(((s.heading * 180) / Math.PI + 720) % 360)}°`, 14, 34);
    g.textAlign = 'right'; g.fillStyle = '#ff9df5'; g.fillText(`${(s.goal.distance / 1000).toFixed(1)} km`, 466, 34);
    g.textAlign = 'center'; g.fillStyle = CYAN; g.font = `600 20px ${FONT}`; g.fillText('NEXT RING OR RUNWAY', 240, 440);
  }

  private engines(g: CanvasRenderingContext2D, s: Readings): void {
    const dial = (x: number, value: number, name: string) => {
      g.save(); g.translate(x, 140);
      g.strokeStyle = '#59616d'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 86, 0, 3.7); g.stroke();
      g.strokeStyle = value > 0.96 ? AMBER : GREEN; g.beginPath(); g.arc(0, 0, 86, 0, 3.7 * clamp(value, 0.02, 1)); g.stroke();
      g.save(); g.rotate(3.7 * value); g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(80, 0); g.stroke(); g.restore();
      g.fillStyle = '#fff'; g.font = `800 34px ${FONT}`; g.textAlign = 'left'; g.fillText(String(Math.round(value * 100)), 18, -14);
      g.fillStyle = CYAN; g.font = `600 20px ${FONT}`; g.textAlign = 'center'; g.fillText(name, 0, 118);
      g.restore();
    };
    dial(124, 0.2 + s.engine * 0.8, 'FAN %');
    dial(356, s.engine, 'THRUST %');
    g.font = `700 24px ${FONT}`; g.textAlign = 'left'; g.fillStyle = CYAN; g.fillText('FLAPS', 30, 330); g.fillText('WHEELS', 30, 404);
    g.strokeStyle = '#59616d'; g.lineWidth = 4; g.strokeRect(150, 306, 290, 30);
    g.fillStyle = GREEN; g.fillRect(153, 309, 284 * clamp(s.flaps, 0, 1), 24);
    const down = s.gear > 0.98;
    const up = s.gear < 0.02;
    [0, 1, 2].forEach((i) => {
      g.fillStyle = down ? '#0f7d33' : up ? '#14171c' : '#7a5200'; g.strokeStyle = down ? GREEN : up ? '#59616d' : AMBER;
      g.beginPath(); g.roundRect(150 + i * 98, 376, 90, 42, 8); g.fill(); g.stroke();
      g.fillStyle = down ? '#fff' : up ? '#8a919c' : '#ffe0a0'; g.textAlign = 'center'; g.font = `700 20px ${FONT}`; g.fillText(down ? 'DOWN' : up ? 'UP' : 'MOVE', 195 + i * 98, 404);
    });
  }
}
