import * as THREE from 'three';
import { GU, FOG_GLSL, patchLights } from './globals';
import { Surface, Walk, heightAt, type WorldData } from '../world/types';

function hash(n: number): number { let h = Math.imul(n | 0, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca77); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

/** A tuft of N tapered blades fanning outward. uv.y = 0 at root … 1 at tip. */
function tuftGeometry(blades: number, seed: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + hash(seed + b) * 1.3, lean = 0.25 + hash(seed + b * 7 + 1) * 0.5, h = 0.75 + hash(seed + b * 3 + 2) * 0.5;
    const w = 0.07 + hash(seed + b * 5 + 3) * 0.035, r0 = 0.03 + hash(seed + b * 11) * 0.09;
    const dx = Math.sin(a), dz = Math.cos(a), px = Math.cos(a), pz = -Math.sin(a);
    const base = pos.length / 3;
    for (let s = 0; s <= 2; s++) {
      const t = s / 2, ww = w * (1 - t * 0.85), out = r0 + lean * t * t * 0.55, y = h * t * (1 - 0.18 * t);
      pos.push(dx * out - px * ww, y, dz * out - pz * ww, dx * out + px * ww, y, dz * out + pz * ww);
      uv.push(0, t, 1, t);
      nor.push(dx * 0.35, 0.94, dz * 0.35, dx * 0.35, 0.94, dz * 0.35);
    }
    for (let s = 0; s < 2; s++) { const i = base + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
/** Small 5-petal flower on a stem. uv.y: stem 0..0.6, petals 1. uv.x = 2 marks petals (coloured by instance colour). */
function flowerGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  // stem (thin crossed quads)
  for (let k = 0; k < 2; k++) {
    const px = k ? 0.012 : 0, pz = k ? 0 : 0.012, b = pos.length / 3;
    pos.push(-px, 0, -pz, px, 0, pz, -px, 0.34, -pz, px, 0.34, pz); uv.push(0, 0, 0, 0, 0, 0.6, 0, 0.6); nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const c = pos.length / 3; pos.push(0, 0.36, 0); uv.push(3, 1); nor.push(0, 1, 0);
  for (let p = 0; p < 5; p++) {
    const a0 = (p / 5) * Math.PI * 2, a1 = a0 + 0.55, am = a0 + 0.275, b = pos.length / 3;
    pos.push(Math.sin(a0) * 0.05, 0.37, Math.cos(a0) * 0.05, Math.sin(am) * 0.13, 0.33, Math.cos(am) * 0.13, Math.sin(a1) * 0.05, 0.37, Math.cos(a1) * 0.05);
    uv.push(2, 1, 2, 1, 2, 1); nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    idx.push(c, b, b + 1, c, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

function foliageMaterial(flower: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: GU.uTime, uWind: GU.uWind, uPlayerPos: GU.uPlayerPos, uWetness: GU.uWetness,
    uRoot: { value: new THREE.Color(0x3c4c20) }, uTip: { value: new THREE.Color(0xa3b158) },
    uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams, uSunDir: GU.uSunDir,
  };
  m.customProgramCacheKey = () => 'aaFoliage' + (flower ? 'F' : 'G');
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime; uniform vec4 uWind; uniform vec3 uPlayerPos; varying vec3 vAAWorldPos; varying vec2 vAAUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          float hgt = clamp(uv.y, 0.0, 1.0); float bend = hgt * hgt;
          float ph = uTime * (1.3 + uWind.y * 2.5) + wp.x * 0.42 * uWind.x + wp.z * 0.42 * uWind.z;
          float gust = sin(ph) * 0.5 + sin(ph * 2.7 + wp.x * 0.9) * 0.25 + sin(uTime * 0.6 + wp.z * 0.11 + wp.x * 0.07) * 0.6;
          vec2 off = uWind.xz * gust * (0.05 + 0.2 * uWind.y) * bend;
          // bend away from the player
          vec2 d = wp.xz - uPlayerPos.xz; float dl = length(d);
          off += (d / max(dl, 0.001)) * smoothstep(1.6, 0.2, dl) * 0.32 * bend;
          // convert the world-space offset back to instance space (uniform scale + Y rotation → use inverse of mat3)
          vec3 lo = inverse(mat3(modelMatrix * instanceMatrix)) * vec3(off.x, -length(off) * 0.4, off.y);
          transformed += lo;
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvAAWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vAAUv = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAAWorldPos; varying vec2 vAAUv; uniform vec3 uRoot, uTip; uniform float uWetness;\n${FOG_GLSL}`)
      .replace('#include <color_fragment>', flower
        ? `vec3 fc = vAAUv.x > 2.5 ? vec3(1.0, 0.86, 0.45) : (vAAUv.x > 1.5 ? vColor.rgb : mix(uRoot, uTip, vAAUv.y) * 0.8); diffuseColor.rgb = fc;`
        : `diffuseColor.rgb = mix(uRoot, uTip, vAAUv.y * vAAUv.y) * vColor.rgb * mix(1.0, 0.7, uWetness); `)
      .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);`)
      .replace('#include <aomap_fragment>', `float gao = mix(0.55, 1.0, smoothstep(0.0, 0.7, vAAUv.y)); reflectedLight.indirectDiffuse *= gao; reflectedLight.directDiffuse *= mix(0.6, 1.0, gao);`)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = aaFog(gl_FragColor.rgb, vAAWorldPos);');
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return m;
}

/** Grass tufts per grass cell. 0 = no tufts (user decision 2026-12-10: the meadow reads better as clean painted ground;
 *  only the sparse wildflowers remain as colour accents). Set to 11 to bring the tufts back. */
const TUFTS_PER_CELL = 0;
/** Wildflowers on grass cells. Off by the same decision (user 2026-12-10: "들꽃도 빼버려"). */
const FLOWERS = false;

/** Instanced wildflowers (and optionally grass tufts) on Grass surfaces. */
export class Grass {
  static readonly CHUNK = 24;
  readonly group = new THREE.Group();
  private chunks: THREE.InstancedMesh[] = [];
  constructor(world: WorldData, density: number) {
    if (!TUFTS_PER_CELL && !FLOWERS) return;
    const n = world.cells, half = (n * world.cell) / 2;
    // Bucketed into CHUNK-sized cells so each bucket is frustum-culled and distance-culled on its own (the whole world
    // can hold > 150k tufts; only what is near the camera should ever reach the GPU).
    const CH = Grass.CHUNK, nch = Math.ceil((n * world.cell) / CH);
    const tufts: number[][] = [], flowers: number[][] = [];   // per chunk: x, z, scale, rot, tint
    const bucket = (arr: number[][], x: number, z: number): number[] => {
      const k = Math.min(nch - 1, Math.max(0, Math.floor((z + half) / CH))) * nch + Math.min(nch - 1, Math.max(0, Math.floor((x + half) / CH)));
      return (arr[k] ??= []);
    };
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const i = cz * n + cx; const sf = world.surface[i];
      if (world.walk[i] === Walk.Void && sf === Surface.None) continue;
      let per = 0;
      // Tufts only on real grass. Sparse weeds on cobble / dirt / rock read as black specks from the gameplay camera
      // (worst at dusk and night), so paved and bare ground stay clean.
      if (sf === Surface.Grass) per = TUFTS_PER_CELL; else continue;
      const count = per * density; const whole = Math.floor(count) + (hash(i * 3 + 1) < count - Math.floor(count) ? 1 : 0);
      for (let k = 0; k < whole; k++) {
        const hx = hash(i * 31 + k * 7 + 2), hz = hash(i * 17 + k * 13 + 5);
        const x = (cx + hx) * world.cell - half, z = (cz + hz) * world.cell - half;
        const patch = Math.sin(x * 0.21 + Math.sin(z * 0.13) * 2.0) * 0.5 + 0.5;
        bucket(tufts, x, z).push(x, z, 0.26 + hash(i * 5 + k) * 0.2 + patch * 0.2, hash(i * 7 + k * 3) * 6.283, hash(i * 11 + k * 5));
      }
      if (FLOWERS && sf === Surface.Grass && hash(i * 41 + 9) < 0.085 * Math.min(1.5, density)) {
        const x = (cx + hash(i * 43)) * world.cell - half, z = (cz + hash(i * 47)) * world.cell - half;
        bucket(flowers, x, z).push(x, z, 0.8 + hash(i * 53) * 0.7, hash(i * 59) * 6.283, hash(i * 61));
      }
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sv = new THREE.Vector3(), t = new THREE.Vector3(), c = new THREE.Color();
    const mk = (geo: THREE.BufferGeometry, buckets: number[][], flower: boolean) => {
      const material = foliageMaterial(flower);
      for (const data of buckets) {
        if (!data || !data.length) continue;
        const count = data.length / 5;
        const mesh = new THREE.InstancedMesh(geo, material, count);
        for (let k = 0; k < count; k++) {
          const x = data[k * 5], z = data[k * 5 + 1], sc = data[k * 5 + 2], tint = data[k * 5 + 4];
          t.set(x, heightAt(world, x, z) - 0.02, z); q.setFromAxisAngle(up, data[k * 5 + 3]); sv.set(sc, sc * (0.8 + tint * 0.5), sc);
          mesh.setMatrixAt(k, m.compose(t, q, sv));
          if (flower) { if (tint < 0.55) c.setHex(0x8f6cf0); else if (tint < 0.85) c.setHex(0x5f8cf5); else c.setHex(0xf0e6ff); }
          else c.setRGB(0.82 + tint * 0.36, 0.86 + tint * 0.22, 0.75 + (1 - tint) * 0.3);
          mesh.setColorAt(k, c);
        }
        mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true;
        mesh.castShadow = false; mesh.receiveShadow = true; mesh.name = flower ? 'flowers' : 'grass';
        mesh.computeBoundingSphere(); mesh.frustumCulled = true;
        this.chunks.push(mesh); this.group.add(mesh);
      }
    };
    mk(tuftGeometry(5, 7), tufts, false);
    mk(flowerGeometry(), flowers, true);
  }

  /** Hide buckets that are too far from the focus point to matter (call once per frame). */
  update(fx: number, fz: number, maxDist = 95): void {
    const lim = maxDist + Grass.CHUNK * 0.75;
    for (const mesh of this.chunks) { const bs = mesh.boundingSphere!; mesh.visible = Math.hypot(bs.center.x - fx, bs.center.z - fz) < lim; }
  }
  dispose(): void { this.group.removeFromParent(); }
}
