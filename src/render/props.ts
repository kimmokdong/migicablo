import * as THREE from 'three';
import type { Assets } from './assets';
import { shadowInView } from './shadowBounds';
import { namedMaterial } from './materials';
import type { PropInstance } from '../world/types';

const REGION = 48;
const FAR = /^(DistantIsle|IslandUnder)/;

/** Static world props: one InstancedMesh per (module part × material × 48 m region). */
export class PropRenderer {
  readonly group = new THREE.Group();
  readonly missing = new Set<string>();
  private readonly casters: THREE.InstancedMesh[] = [];
  private readonly devices: { bounds: THREE.Box3; meshes: THREE.Mesh[] }[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  /** modules that must exist as real objects (animated children) */
  readonly objects: Array<{ prop: PropInstance; object: THREE.Object3D }> = [];

  constructor(private assets: Assets, props: PropInstance[], opts: { objectModules?: RegExp; separate?: (p: PropInstance) => boolean } = {}) {
    const byModule = new Map<string, PropInstance[]>();
    for (const p of props) {
      if (!assets.has(p.module)) { this.missing.add(p.module); continue; }
      if (opts.objectModules?.test(p.module) || opts.separate?.(p)) {
        const object = assets.instantiate(p.module, 'field')!;
        object.position.set(p.x, p.y, p.z); object.rotation.y = p.rotY; object.scale.setScalar(p.scale);
        this.group.add(object); this.objects.push({ prop: p, object });
        const meshes: THREE.Mesh[] = [];
        object.traverse(o => { if (o instanceof THREE.Mesh && o.castShadow) meshes.push(o); });
        if (meshes.length) {
          // 회전하는 고리까지 포함하도록 장치 중심의 수평 외접 반경을 사용한다.
          const bounds = new THREE.Box3().setFromObject(object);
          const radius = Math.hypot(Math.max(p.x - bounds.min.x, bounds.max.x - p.x), Math.max(p.z - bounds.min.z, bounds.max.z - p.z));
          bounds.min.x = p.x - radius; bounds.max.x = p.x + radius;
          bounds.min.z = p.z - radius; bounds.max.z = p.z + radius;
          this.devices.push({ bounds, meshes });
        }
        continue;
      }
      // bucket by region so every InstancedMesh has a tight bounding sphere (frustum + shadow-frustum culling)
      const key = FAR.test(p.module) ? p.module : `${p.module}|${Math.floor(p.x / REGION)},${Math.floor(p.z / REGION)}`;
      let arr = byModule.get(key); if (!arr) byModule.set(key, (arr = []));
      arr.push(p);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const boxSphere = new THREE.Sphere();
    for (const [key, list] of byModule) {
      const name = key.split('|')[0];
      const def = assets.modules.get(name)!;
      const far = FAR.test(name);
      for (const part of def.parts) {
        const braid = name.startsWith('Banner_') && part.name.includes('Cloth') && part.materialName === 'M_Gold';
        const slot = name === 'Roots_A' ? 'M_Bark' : braid ? 'M_Braid' : part.materialName;
        const mesh = new THREE.InstancedMesh(part.geometry, namedMaterial(slot, 'field'), list.length);
        // 정적 소품의 변환은 모두 instanceMatrix에 있다. 회전하는 장치 등은 위에서 따로 처리한다.
        mesh.matrixAutoUpdate = false;
        mesh.name = `${name}/${part.name}`;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          t.set(p.x, p.y, p.z); q.setFromAxisAngle(up, p.rotY); s.setScalar(p.scale);
          m.compose(t, q, s).multiply(part.matrix);
          mesh.setMatrixAt(i, m);
          const v = 0.9 + p.tint * 0.2;
          c.setRGB(v * (1 + (p.tint - 0.5) * 0.05), v, v * (1 - (p.tint - 0.5) * 0.06));
          mesh.setColorAt(i, c);
        }
        mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = !far; mesh.receiveShadow = !far;
        if (!far) this.casters.push(mesh);
        mesh.computeBoundingSphere(); mesh.computeBoundingBox();
        // 순차적으로 합친 구가 지나치게 커진 묶음은 같은 소품을 감싸는 더 작은 구로 판정한다.
        mesh.boundingBox!.getBoundingSphere(boxSphere);
        if (boxSphere.radius < mesh.boundingSphere!.radius) mesh.boundingSphere!.copy(boxSphere);
        this.group.add(mesh);
      }
    }
    if (this.missing.size) console.warn('[props] missing modules:', [...this.missing].join(', '));
  }

  /** 소품과 그 그림자가 모두 카메라 밖에 머무는 경우에만 그림자 패스에서 제외한다. */
  updateShadows(camera: THREE.Camera, toSun: THREE.Vector3): THREE.Frustum {
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const planes = this.frustum.setFromProjectionMatrix(this.viewProjection).planes;
    for (const mesh of this.casters) mesh.castShadow = shadowInView(mesh.boundingBox!, planes, toSun);
    for (const { bounds, meshes } of this.devices) {
      const visible = shadowInView(bounds, planes, toSun);
      for (const mesh of meshes) mesh.castShadow = visible;
    }
    return this.frustum;
  }

  dispose(): void { this.group.removeFromParent(); }
}
