import * as THREE from 'three';
import type { FxEntity } from '../sim/api';
import { ELEMENTS } from '../data/elements';

/** Dev overlay (?fxdebug=1): draws every FxEntity's gameplay hit volume as a ring so VFX can be checked against it. */
export class FxDebug {
  readonly group = new THREE.Group();
  private pool: THREE.LineLoop[] = [];
  private geo: THREE.BufferGeometry;
  constructor() {
    const pts: number[] = []; for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; pts.push(Math.sin(a), 0, Math.cos(a)); }
    this.geo = new THREE.BufferGeometry(); this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  }
  sync(fx: readonly FxEntity[]): void {
    while (this.pool.length < fx.length) {
      const l = new THREE.LineLoop(this.geo, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
      l.renderOrder = 999; l.frustumCulled = false; this.pool.push(l); this.group.add(l);
    }
    for (let i = 0; i < this.pool.length; i++) {
      const l = this.pool[i]; const f = fx[i];
      if (!f) { l.visible = false; continue; }
      l.visible = true; l.position.set(f.x, f.y + 0.08, f.z); const r = Math.max(0.15, f.radius);
      if (f.length > 0) { l.scale.set(r, 1, f.length * 0.5); l.rotation.y = Math.atan2(f.dx, f.dz); l.position.x += f.dx * f.length * 0.5; l.position.z += f.dz * f.length * 0.5; }
      else { l.scale.set(r, 1, r); l.rotation.y = 0; }
      (l.material as THREE.LineBasicMaterial).color.set(f.hostile ? 0xff2244 : (ELEMENTS[f.elements[0]]?.core ?? 0xffffff));
    }
  }
}
