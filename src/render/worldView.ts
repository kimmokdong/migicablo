import { retractsInArena } from '../world/types';
import * as THREE from 'three';
import type { Engine } from './engine';
import type { Assets } from './assets';
import { GU } from './globals';
import { Terrain } from './terrain';
import { PropRenderer } from './props';
import { Grass } from './grass';
import { CloudSea } from './cloudsea';
import { FieldDetails } from './fieldDetails';
import type { SimApi } from '../sim/api';
import type { WorldData } from '../world/types';

export const WORLD_PACKS = ['env_arch', 'env_nature', 'env_landmarks'];

/** Everything static that visualises one WorldData: terrain, cliffs, instanced props, grass, cloud sea. */
export class WorldView {
  readonly group = new THREE.Group();
  readonly details: FieldDetails;
  private retracting: THREE.Object3D[] = [];
  private rings: { object: THREE.Object3D; speed: number }[] = [];
  readonly terrain: Terrain; readonly props: PropRenderer; readonly grass: Grass; readonly cloudSea: CloudSea;

  constructor(private engine: Engine, readonly world: WorldData, assets: Assets) {
    this.terrain = new Terrain(world);
    this.details = new FieldDetails(world);
    const core = world.pois.find(p => p.kind === 'core');
    this.props = new PropRenderer(assets, world.props, { separate: p => retractsInArena(p,core), objectModules: /^(SealDevice|CoreEngine|Chest|RingGate)/ });
    for (const o of this.props.objects) if (retractsInArena(o.prop,core)) this.retracting.push(o.object);
    for (const o of this.props.objects) o.object.traverse(c => {
      if (!c.name.startsWith('SealRing_') && !c.name.startsWith('CoreRing_')) return;
      const k = +c.name.slice(-1);
      this.rings.push({ object: c, speed: (0.5 + k * 0.3) * (k % 2 ? -1 : 1) });
    });
    this.cloudSea = new CloudSea(engine.sky);
    this.grass = new Grass(world, engine.q.grass);
    this.props.group.add(this.details.group);
    this.group.add(this.terrain.group, this.props.group, this.cloudSea.group, this.grass.group);
    engine.scene.add(this.group);
    engine.scene.userData.world = world;     // read by the VFX layer (POI beacons) — presentation only
  }

  update(dt: number, sim?: SimApi): void {
    for (const o of this.retracting) o.visible = !(sim?.bossActive || sim?.bossDefeated);
    const frustum = this.props.updateShadows(this.engine.camera, this.engine.sky.sunDir);
    // updateShadows에서 갱신한 카메라 행렬을 공유해 이동과 화면 흔들림도 따라간다.
    const target = GU.uPlayerView.value;
    if (sim) {
      const { x, y, z } = sim.player;
      target.set(x, y + 1.05, z, 1).applyMatrix4(this.engine.camera.matrixWorldInverse).negate();
      target.w = y;
    } else target.set(0, 0, 0, 0);
    this.details.update(sim, frustum);
    this.cloudSea.update(this.engine.camera);
    this.grass.update(this.engine.focus.x, this.engine.focus.z);
    for (const ring of this.rings) ring.object.rotation.y += dt * ring.speed;
  }

  dispose(): void {
    GU.uPlayerView.value.set(0, 0, 0, 0);
    this.engine.scene.remove(this.group);
    if (this.engine.scene.userData.world === this.world) delete this.engine.scene.userData.world;
    this.terrain.dispose();
    this.details.group.removeFromParent();
    this.details.dispose();
    for (const layer of this.cloudSea.group.children) (layer as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.dispose();
    // grass / cloud geometry is owned by this view; prop geometry belongs to the shared asset packs (only free instance buffers)
    for (const g of [this.grass.group, this.cloudSea.group]) g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (o as THREE.InstancedMesh).dispose?.(); } });
    this.props.group.traverse((o) => (o as THREE.InstancedMesh).dispose?.());
  }
}
