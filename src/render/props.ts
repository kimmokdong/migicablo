import * as THREE from 'three';
import type { Assets } from './assets';
import { namedMaterial } from './materials';
import type { PropInstance } from '../world/types';

const REGION = 48;
const FAR = /^(DistantIsle|IslandUnder)/;

/** Static world props: one InstancedMesh per (module part × material × 48 m region). */
export class PropRenderer {
  readonly group = new THREE.Group();
  readonly missing = new Set<string>();
  /** modules that must exist as real objects (animated children) */
  readonly objects: Array<{ prop: PropInstance; object: THREE.Object3D }> = [];

  constructor(private assets: Assets, props: PropInstance[], opts: { objectModules?: RegExp } = {}) {
    const byModule = new Map<string, PropInstance[]>();
    for (const p of props) {
      if (!assets.has(p.module)) { this.missing.add(p.module); continue; }
      if (opts.objectModules?.test(p.module)) {
        const object = assets.instantiate(p.module)!;
        object.position.set(p.x, p.y, p.z); object.rotation.y = p.rotY; object.scale.setScalar(p.scale);
        this.group.add(object); this.objects.push({ prop: p, object });
        continue;
      }
      // bucket by region so every InstancedMesh has a tight bounding sphere (frustum + shadow-frustum culling)
      const key = FAR.test(p.module) ? p.module : `${p.module}|${Math.floor(p.x / REGION)},${Math.floor(p.z / REGION)}`;
      let arr = byModule.get(key); if (!arr) byModule.set(key, (arr = []));
      arr.push(p);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (const [key, list] of byModule) {
      const name = key.split('|')[0];
      const def = assets.modules.get(name)!;
      const far = FAR.test(name);
      for (const part of def.parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, namedMaterial(part.materialName), list.length);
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
        mesh.computeBoundingSphere(); mesh.computeBoundingBox();
        this.group.add(mesh);
      }
    }
    if (this.missing.size) console.warn('[props] missing modules:', [...this.missing].join(', '));
  }

  dispose(): void { this.group.removeFromParent(); }
}
