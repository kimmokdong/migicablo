import * as THREE from 'three';
import { GU, FOG_GLSL } from './globals';
import type { PickupStore } from '../sim/api';

// kind → [r, g, b, size]  (HDR colours: they are meant to bloom)
const LOOK: Array<[number, number, number, number]> = [
  [0.35, 1.5, 2.6, 0.16],   // Xp        — cyan mote
  [1.3, 0.55, 2.8, 0.26],   // XpBig     — violet shard
  [2.4, 0.35, 0.5, 0.26],   // Heal      — rose
  [2.6, 1.7, 0.35, 0.2],    // Shard     — gold
  [0.5, 2.4, 1.1, 0.3],     // Magnet    — green
];

/** All pickups in one draw call: spinning, bobbing emissive gems with a soft ground glow sprite. */
export class PickupRenderer {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh; private glow: THREE.InstancedMesh;
  private iData: THREE.InstancedBufferAttribute; private iCol: THREE.InstancedBufferAttribute;
  private cap: number;

  constructor(capacity = 3072) {
    this.cap = capacity;
    this.iData = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4); this.iData.setUsage(THREE.DynamicDrawUsage);   // x, y, z, size
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4); this.iCol.setUsage(THREE.DynamicDrawUsage);     // rgb, phase
    const uniforms = { uTime: GU.uTime, uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams, uSunDir: GU.uSunDir };
    // 납작한 테이블과 거들, 깊은 파빌리온이 있는 육각 연마석. 면마다 반사가 다르게 보이게 한다.
    const blank = new THREE.LatheGeometry([
      new THREE.Vector2(0, -1), new THREE.Vector2(0.63, 0.04), new THREE.Vector2(0.64, 0.17),
      new THREE.Vector2(0.29, 0.83), new THREE.Vector2(0, 0.89),
    ], 6);
    const gem = blank.toNonIndexed(); blank.dispose(); gem.computeVertexNormals();
    gem.setAttribute('iData', this.iData); gem.setAttribute('iCol', this.iCol);
    const gemMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 iData; attribute vec4 iCol; uniform float uTime; varying vec3 vN; varying vec3 vCol; varying vec3 vW; varying vec3 vV;
        void main() {
          float a = uTime * 2.4 + iCol.a * 6.2831; float c = cos(a), s = sin(a);
          vec3 p = position * iData.w; p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
          vec3 n = normal; n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
          vec3 w = iData.xyz + p + vec3(0.0, iData.w * 1.5 + sin(uTime * 3.0 + iCol.a * 20.0) * 0.07, 0.0);
          vN = n; vCol = iCol.rgb; vW = w; vV = cameraPosition - w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec3 vN; varying vec3 vCol; varying vec3 vW; varying vec3 vV;
        ${FOG_GLSL}
        void main() {
          vec3 n = normalize(vN), eye = normalize(vV);
          float fr = pow(max(0.0, 1.0 - abs(dot(n, eye))), 1.6);
          float facet = 0.5 + 0.5 * max(dot(n, normalize(vec3(0.3, 0.9, 0.2))), 0.0);
          float glint = pow(max(dot(reflect(-eye,n),uSunDir),0.0),12.0);
          vec3 col = vCol * (0.55 * facet + fr * 1.55) + vec3(1.0) * (fr * 0.6 + glint * 1.45);
          gl_FragColor = vec4(aaFog(col, vW), 1.0);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(gem, gemMat, capacity); this.mesh.frustumCulled = false; this.mesh.count = 0;
    const quad = new THREE.PlaneGeometry(1, 1); quad.rotateX(-Math.PI / 2);
    quad.setAttribute('iData', this.iData); quad.setAttribute('iCol', this.iCol);
    const glowMat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        attribute vec4 iData; attribute vec4 iCol; varying vec2 vUv; varying vec3 vCol;
        void main() { vUv = uv - 0.5; vCol = iCol.rgb; vec3 w = iData.xyz + position * iData.w * 6.0 + vec3(0.0, 0.05, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec2 vUv; varying vec3 vCol;
        void main() { float d = length(vUv) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2); gl_FragColor = vec4(vCol * a * 0.16, 0.0); }`,
    });
    this.glow = new THREE.InstancedMesh(quad, glowMat, capacity); this.glow.frustumCulled = false; this.glow.count = 0; this.glow.renderOrder = 5;
    this.group.add(this.glow, this.mesh);
  }

  sync(p: PickupStore): void {
    const n = Math.min(p.count, this.cap); const d = this.iData.array as Float32Array, c = this.iCol.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const L = LOOK[p.kind[i]] ?? LOOK[0]; const o = i * 4;
      const pop = Math.min(1, p.age[i] * 5); const pull = 1 - p.attract[i] * 0.35;
      d[o] = p.x[i]; d[o + 1] = p.y[i]; d[o + 2] = p.z[i]; d[o + 3] = L[3] * pop * pull;
      c[o] = L[0]; c[o + 1] = L[1]; c[o + 2] = L[2]; c[o + 3] = ((i * 0.618034) % 1);
    }
    this.mesh.count = n; this.glow.count = n;
    if (n) { this.iData.needsUpdate = true; this.iCol.needsUpdate = true; }
  }
}
