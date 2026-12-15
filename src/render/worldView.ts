import { heightAt, retractsInArena } from '../world/types';
import * as THREE from 'three';
import type { Engine } from './engine';
import type { Assets } from './assets';
import { GU } from './globals';
import { Terrain } from './terrain';
import { PropRenderer } from './props';
import { Grass } from './grass';
import { CloudSea } from './cloudsea';
import { FieldDetails } from './fieldDetails';
import { EnemyState, type SimApi } from '../sim/api';
import type { WorldData } from '../world/types';

export const WORLD_PACKS = ['env_arch', 'env_nature', 'env_landmarks'];

// 실시간 그림자가 없는 전투에서만 사용한다. 마법·공격 예고용 데칼의 할당량을 차지하지 않는다.
function makeFootShadows(capacity: number) {
  const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: `
      varying vec2 offset;
      void main() {
        offset = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 offset;
      void main() {
        float fade = max(0.0, 1.0 - dot(offset, offset));
        gl_FragColor = vec4(0.012, 0.008, 0.024, 0.55 * fade * fade);
      }`,
  });
  const mesh = new THREE.InstancedMesh(plane, mat, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.name = 'footShadows';
  return mesh;
}

/** Everything static that visualises one WorldData: terrain, cliffs, instanced props, grass, cloud sea. */
export class WorldView {
  readonly group = new THREE.Group();
  readonly details: FieldDetails;
  private feet?: ReturnType<typeof makeFootShadows>;
  private footMatrix = new THREE.Matrix4();
  private retracting: THREE.Object3D[] = [];
  private rings: { object: THREE.Object3D; speed: number }[] = [];
  readonly terrain: Terrain; readonly props: PropRenderer; readonly grass: Grass; readonly cloudSea: CloudSea;

  constructor(private engine: Engine, readonly world: WorldData, assets: Assets) {
    this.terrain = new Terrain(world);
    this.terrain.setLightTerrain(engine.q.lightTerrain);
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
    this.terrain.setLightTerrain(this.engine.q.lightTerrain);
    if (sim && !this.engine.q.shadowSize) this.updateFootShadows(sim);
    else if (this.feet) this.feet.visible = false;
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

  private updateFootShadows({ player, enemies: e }: SimApi): void {
    if (!this.feet) {
      this.feet = makeFootShadows(e.capacity + 1);
      this.group.add(this.feet);
    }
    const mesh = this.feet;
    mesh.visible = true;
    mesh.count = 0;
    const put = (x: number, z: number, r: number) => {
      const y = heightAt(this.world, x, z);
      const dx = (heightAt(this.world, x + r, z) - heightAt(this.world, x - r, z)) * .5;
      const dz = (heightAt(this.world, x, z + r) - heightAt(this.world, x, z - r)) * .5;
      this.footMatrix.set(r, 0, 0, x, dx, 1, dz, y + .035, 0, 0, r, z, 0, 0, 0, 1);
      mesh.setMatrixAt(mesh.count++, this.footMatrix);
    };
    put(player.x, player.z, .85);
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] === EnemyState.Dying || e.sunk?.[i] || e.graveDepth?.[i]) continue;
      put(e.x[i], e.z[i], Math.max(.36, e.radius[i] * 1.5));
    }
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    if (this.feet) {
      this.feet.geometry.dispose();
      this.feet.material.dispose();
      this.feet.dispose();
    }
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
