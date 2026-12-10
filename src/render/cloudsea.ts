import * as THREE from 'three';
import { GU, NOISE_GLSL } from './globals';
import type { Sky } from './sky';

/** Soft sea of clouds far below the islands (two parallax layers) — sells the "floating in the sky" read. */
export class CloudSea {
  readonly group = new THREE.Group();
  constructor(sky: Sky, layers = 2) {
    const su = sky.material.uniforms;
    for (let i = 0; i < layers; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: false,
        uniforms: {
          uTime: GU.uTime, uSunDir: GU.uSunDir, uLit: su.uCloudLit, uShade: su.uCloudShade, uGlow: su.uSunGlow, uHorizon: su.uHorizon, uBelow: su.uBelow,
          uScale: { value: i === 0 ? 0.0052 : 0.0031 }, uSpeed: { value: i === 0 ? 1.0 : 0.6 }, uOpacity: { value: i === 0 ? 0.92 : 1.0 }, uCover: { value: i === 0 ? 0.46 : 0.62 },
        },
        vertexShader: /* glsl */ `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          precision highp float; varying vec3 vW;
          uniform float uTime, uScale, uSpeed, uOpacity, uCover; uniform vec3 uSunDir, uLit, uShade, uGlow, uHorizon, uBelow;
          ${NOISE_GLSL}
          void main() {
            vec2 p = vW.xz * uScale + vec2(uTime * 0.006, uTime * 0.0025) * uSpeed;
            float warp = aaFbm(p * 0.6 + 7.0);
            float n = aaFbm(p + (warp - 0.5) * 1.6);
            float d = aaFbm(p * 3.1 + 3.0);
            float c = smoothstep(1.0 - uCover - 0.1, 1.0 - uCover + 0.28, n + d * 0.18);
            // fake lighting: thicker = brighter tops, sun side warm
            vec3 V = normalize(vW - cameraPosition);
            float sd = pow(max(dot(V, uSunDir), 0.0), 3.0);
            float top = smoothstep(0.35, 0.95, n + d * 0.25);
            vec3 col = mix(uShade, uLit, top * 0.85 + sd * 0.35);
            col += uGlow * sd * 0.35 * top;
            float dist = length(vW.xz - cameraPosition.xz);
            float far = smoothstep(500.0, 1700.0, dist);
            col = mix(col, mix(uBelow, uHorizon, 0.6), far);
            float a = c * uOpacity * (1.0 - smoothstep(1500.0, 2100.0, dist));
            gl_FragColor = vec4(col, a);
          }`,
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(2100, 48), mat);
      mesh.rotation.x = -Math.PI / 2; mesh.position.y = i === 0 ? -85 : -150; mesh.renderOrder = -900 + i; mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
  update(camera: THREE.Camera): void { this.group.position.set(camera.position.x, 0, camera.position.z); }
}
