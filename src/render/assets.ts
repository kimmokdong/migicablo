import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl } from '../core/assetUrl';
import { gltfLoader } from './gltf';
import { namedMaterial, prepGeometry } from './materials';

export interface ModulePart { geometry: THREE.BufferGeometry; materialName: string; matrix: THREE.Matrix4; name: string; }
export interface ModuleDef {
  name: string; pack: string; parts: ModulePart[];
  /** animated/child sub-objects kept separate (e.g. SealRing_0) — only for modules instantiated as real objects */
  root: THREE.Object3D;
  manifest: Record<string, any> | null;
  size: THREE.Vector3;
}

/** Loads GLB packs + sidecar manifests and exposes modules by root-object name. */
export class Assets {
  readonly modules = new Map<string, ModuleDef>();
  readonly gltf = new Map<string, GLTF>();
  readonly manifests = new Map<string, any>();
  private loader = gltfLoader();

  async loadPack(pack: string): Promise<boolean> {
    const url = assetUrl(`models/${pack}.glb`);
    let gltf: GLTF;
    try { gltf = await this.loader.loadAsync(url); } catch (e) { console.warn('[assets] pack missing', pack); return false; }
    this.gltf.set(pack, gltf);
    let manifest: any = null;
    try { const r = await fetch(assetUrl(`models/${pack}.manifest.json`)); if (r.ok) manifest = await r.json(); } catch { /* optional */ }
    if (manifest) this.manifests.set(pack, manifest);
    const byName = new Map<string, any>();
    for (const m of manifest?.modules ?? []) byName.set(m.name, m);
    gltf.scene.updateMatrixWorld(true);
    for (const root of gltf.scene.children) {
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const parts: ModulePart[] = [];
      const box = new THREE.Box3();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        prepGeometry(mesh.geometry);
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const matrix = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
        parts.push({ geometry: mesh.geometry, materialName: mat?.name || 'M_Stone', matrix, name: mesh.name });
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(matrix));
      });
      if (!parts.length) continue;
      this.modules.set(root.name, { name: root.name, pack, parts, root, manifest: byName.get(root.name) ?? null, size: box.getSize(new THREE.Vector3()) });
    }
    return true;
  }

  has(name: string): boolean { return this.modules.has(name); }

  /** A real (non-instanced) Object3D copy of a module with game materials — for landmarks with animated children. */
  instantiate(name: string, variant: 'static' | 'moving' | 'field' = 'static'): THREE.Object3D | null {
    const def = this.modules.get(name); if (!def) return null;
    const obj = def.root.clone(true);
    obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1);
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      mesh.material = namedMaterial(mat?.name || 'M_Stone', variant);
      mesh.castShadow = true; mesh.receiveShadow = true;
    });
    return obj;
  }
}
