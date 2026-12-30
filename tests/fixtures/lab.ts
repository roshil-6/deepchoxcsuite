import * as THREE from 'three';
import { Stage3D } from '@/render3d/stage';
import { loadPhysics } from '@/sdk/physics';
import type { GameModule, MatchSetup } from '@/sdk/types';

/** Smallest real game: Rapier balls and three beacons. It exists to prove the SDK contract. */
const START_Z = 0;
const GAP = 12;

const lab: GameModule = {
  async create(ctx) {
    const R = await loadPhysics();
    const world = new R.World({ x: 0, y: -9.81, z: 0 });
    world.createCollider(R.ColliderDesc.cuboid(60, 0.5, 120).setTranslation(0, -0.5, -60));
    const stage = new Stage3D(ctx.container, ctx.layout(), ctx.quality());
    const sky = new THREE.Scene();
    sky.background = new THREE.Color(0x5a35b0);
    stage.light(sky);
    stage.scene.background = new THREE.Color(0x2a1658);
    const sun = new THREE.DirectionalLight(0xffc27a, 3);
    sun.position.set(6, 12, 4);
    stage.scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 240), new THREE.MeshStandardMaterial({ color: 0x35307a, roughness: 0.6 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -60;
    stage.scene.add(floor);
    const beacons = new THREE.InstancedMesh(new THREE.TorusGeometry(2.4, 0.18, 12, 48), new THREE.MeshStandardMaterial({ emissive: 0xa3e635, emissiveIntensity: 2 }), 3);
    for (let i = 0; i < 3; i++) beacons.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 2.2, START_Z - GAP * (i + 1)));
    stage.scene.add(beacons);

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.8, 32, 24), new THREE.MeshPhysicalMaterial({ color: 0x22d3ee, roughness: 0.25, clearcoat: 1 }));
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic());
    world.createCollider(R.ColliderDesc.ball(0.8).setRestitution(0.3), body);
    stage.scene.add(mesh);
    let gates = 0;
    let setup: MatchSetup;
    let time = 0;
    const fx: Record<string, boolean> = { Fog: true };

    const hud = () => ctx.setHud({ primary: `${gates}/3`, label: 'Beacons', rows: [{ label: 'x', value: body.translation().x.toFixed(1) }] });
    return {
      start(s) {
        setup = s;
        time = 0;
        gates = 0;
        body.setTranslation({ x: 0, y: 0.8, z: START_Z }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      },
      update(dt) {
        time += dt;
        const input = ctx.input.player();
        const push = (input.held('accel') ? 26 : 0) - (input.held('brake') ? 26 : 0);
        body.applyImpulse({ x: input.x * 26 * dt, y: 0, z: -push * dt }, true);
        if (Math.abs(input.x) > 0.3) ctx.completeTutorialStep('steer');
        if (input.held('accel')) ctx.completeTutorialStep('go');
        world.timestep = dt;
        world.step();
        if (!setup.tutorial && body.translation().z < START_Z - GAP * (gates + 1)) { gates++; ctx.audio.ui(); ctx.haptics.tap(); }
        hud();
        if (gates === 3) ctx.finish({ outcome: 'win', headline: 'All three beacons', score: Math.round(time * 1000) });
      },
      render() {
        const t = body.translation();
        mesh.position.set(t.x, t.y, t.z);
        mesh.quaternion.copy(body.rotation() as THREE.Quaternion);
        stage.camera.position.set(t.x, 4, t.z + 9);
        stage.camera.lookAt(t.x, 1, t.z - 4);
        stage.render();
      },
      resize: (l) => stage.resize(l),
      setQuality: (t) => stage.setQuality(t),
      stats: () => stage.stats(),
      effects: () => fx,
      setEffect: (n, on) => { fx[n] = on; },
      destroy() { world.free(); stage.destroy(); },
    };
  },
};
export default lab;
