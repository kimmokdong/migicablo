import * as THREE from 'three';
import { GU, FOG_GLSL, NOISE_GLSL, patchLights } from './globals';
import { tex, namedMaterial } from './materials';
import { RELIEF_GLSL } from './mineral';
import { Surface, type WorldData } from '../world/types';

const CHUNK = 48;

function hash2(x: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
function fbm(x: number, z: number, oct = 4): number {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f + i * 17.3, z * f - i * 9.1); a *= 0.5; f *= 2.03; }
  return v;
}

const TERRAIN_FRAG_PARS = /* glsl */ `
varying vec3 vZone;
uniform vec2 uPlaza;
uniform sampler2D tPaving;
varying vec3 vAAWorldPos; varying vec3 vAAWorldNrm; varying vec4 vSplat; varying vec4 vExtra;
uniform sampler2D tFlagA, tFlagN, tFlagO, tFlagH, tCobA, tCobN, tCobH, tGrassA, tGrassN, tDirtA, tRockA, tRockN;
uniform float uTime, uWetness, uFrost, uEmissiveBoost; uniform vec3 uAmbientTint;
${NOISE_GLSL}
${FOG_GLSL}
${RELIEF_GLSL}
// 광장에 새긴 팔각 나침반. 멀어지면 가는 테두리를 부드럽게 지운다.
float aaInlay(vec2 pos) {
  float r = length(pos);
  float px = max(fwidth(r), 0.008);
  vec2 q = abs(pos);
  vec2 d = vec2(max(q.x, q.y), min(q.x, q.y));
  float spoke = min(d.x + d.y * 4.6 - 3.55, (d.x + d.y + (d.x - d.y) * 4.1) * 0.7071 - 2.48);
  float star = (1.0 - smoothstep(-0.045, 0.045, spoke)) * smoothstep(0.29, 0.35, r);
  float rim = min(min(abs(r - 3.68), abs(r - 3.94)), min(abs(r - 0.41), abs(r - 1.72)));
  return max(1.0 - smoothstep(0.028, 0.042 + px, rim), star * 0.7) * (1.0 - smoothstep(0.06, 0.19, px));
}
`;
const TERRAIN_FRAG_MAP = /* glsl */ `
vec2 wuv = vAAWorldPos.xz;
vec3 geoN = normalize(vAAWorldNrm);
float slope = 1.0 - geoN.y;
// 같은 얼룩을 돌의 색, 빗물의 광택, 서리 분포에 공유한다.
float patchNoise = aaNoise(wuv * 0.21 + 9.0);
float macro = aaNoise(wuv * 0.055) * 0.55 + patchNoise * 0.45;
float micro = aaNoise(wuv * 2.7);
vec2 fuv = wuv * 0.14;
#ifdef AA_LIGHT_TERRAIN
// 바닥 무늬는 원래 해상도로 유지하고 같은 재질을 두 방향으로 겹쳐 읽는 비용을 줄인다.
vec4 fA = texture2D(tFlagA, fuv);
float fH = texture2D(tFlagH, fuv).r;
vec4 cA = texture2D(tCobA, wuv * 0.19); float cH = 0.5;
vec3 gA = texture2D(tGrassA, wuv * 0.137 + vec2(patchNoise, macro) * 0.19).rgb;
#else
vec2 fuv2 = mat2(0.7986, -0.6018, 0.6018, 0.7986) * wuv * 0.14 + vec2(0.37, 0.61);
float fH1 = texture2D(tFlagH, fuv).r, fH2 = texture2D(tFlagH, fuv2).r;
float fMix = smoothstep(-0.04, 0.04, (fH2 - fH1) + (aaNoise(wuv * 0.035 + 3.0) - 0.5) * 2.6);
vec4 fA = mix(texture2D(tFlagA, fuv), texture2D(tFlagA, fuv2), fMix); float fH = mix(fH1, fH2, fMix);
vec4 cA = texture2D(tCobA, wuv * 0.19); float cH = texture2D(tCobH, wuv * 0.19).r;
vec2 pasture = wuv * 0.137 + vec2(patchNoise, macro) * 0.19;
vec3 gA = mix(texture2D(tGrassA, pasture).rgb, texture2D(tGrassA, wuv.yx * 0.062 + 0.37).rgb, 0.32);
#endif
vec3 dA = texture2D(tDirtA, wuv * 0.202).rgb;
vec3 rA = texture2D(tRockA, wuv * 0.105).rgb;
float rockW = clamp(1.0 - (vSplat.x + vSplat.y + vSplat.z + vSplat.w), 0.0, 1.0) + smoothstep(0.2, 0.45, slope) * 1.5;
float wF = vSplat.x * (0.4 + fH), wC = vSplat.y * (0.4 + cH), wG = vSplat.z * (0.5 + micro * 0.6), wD = vSplat.w * (0.55 + micro * 0.3), wR = rockW * 0.85;
float mx = max(max(wF, wC), max(max(wG, wD), wR)) - 0.16;
wF = max(wF - mx, 0.0); wC = max(wC - mx, 0.0); wG = max(wG - mx, 0.0); wD = max(wD - mx, 0.0); wR = max(wR - mx, 0.0);
float wsum = wF + wC + wG + wD + wR + 1e-5; wF /= wsum; wC /= wsum; wG /= wsum; wD /= wsum; wR /= wsum;
// grass / moss invading the gaps between stones (stronger where vExtra.y says "overgrown")
float gap = (1.0 - smoothstep(0.12, 0.42, fH)) * wF + (1.0 - smoothstep(0.12, 0.4, cH)) * wC;
float og = clamp(gap * (0.35 + vExtra.y * 1.9) + (wF + wC) * smoothstep(0.62, 0.95, vExtra.y + micro * 0.3) * 0.55, 0.0, 1.0);
// 푸른 회색에서 따뜻한 석회색으로, 풀밭은 짙은 녹색에서 옅은 올리브색으로 이어진다.
float patina = smoothstep(0.21, 0.8, macro);
vec3 stoneTint = mix(vec3(0.53, 0.62, 0.76), vec3(1.10, 0.98, 0.82), patina);
vec3 grassCol = mix(gA, vec3(gA.g * 0.66), 0.18) * mix(vec3(0.66, 0.81, 1.13), vec3(1.11, 1.0, 0.87), patina);
grassCol += vec3(0.003, 0.017, 0.022) * (1.0 - patina);
float crystal = smoothstep(0.08, 0.83, vZone.x + (micro - 0.5) * 0.16);
float rune = smoothstep(0.13, 0.85, vZone.y);
vec3 soil = mix(dA * (0.58 + rA * 2.2), rA * vec3(0.64, 0.46, 1.12), crystal);
vec2 center = wuv - uPlaza;
float court = 1.0 - smoothstep(5.87, 5.97, length(center) + (micro - 0.5) * 0.075);
vec3 paving = texture2D(tPaving, center / 19.6 + 0.5).rgb;
vec3 flags = mix(fA.rgb * (0.79 + rA * 0.88), paving * 0.69, court);
flags *= mix(vec3(1.0), vec3(0.57, 0.70, 0.92), rune);
float border = abs(length(center) - 5.85);
float brass = max(aaInlay(center), 1.0 - smoothstep(0.034, 0.079, border)) * (0.69 + 0.3 * patchNoise) * wF;
flags *= 0.58 + 0.42 * smoothstep(0.10, 0.16, border);
flags = mix(flags, vec3(0.255, 0.123, 0.042) * (0.67 + paving), brass);
vec3 alb = (flags * wF + cA.rgb * (0.57 + rA * 1.23) * wC) * stoneTint + grassCol * wG + soil * wD + rA * vec3(0.84, 0.79, 0.76) * wR;
og = clamp(og * (1.0 - court) + vZone.z * (0.14 + micro * 0.32) * (1.0 - court * 0.75), 0.0, 1.0);
alb = mix(alb, grassCol * 0.72, og);
alb *= 1.0 - 0.31 * vZone.z;
alb *= mix(0.72, 1.0, smoothstep(0.0, 0.5, vExtra.x));
// 이끼보다 맨돌에 물이 맺히고 물 타일은 비가 오지 않아도 젖어 있다.
float stoneW = (wF + wC) * (1.0 - og);
float wet = min(1.0, uWetness * (0.32 + stoneW * (0.12 + 0.55 * patchNoise)) + vExtra.z * 0.55);
alb *= mix(1.0, 0.78, wet);
// 침수 유적의 물길은 비가 올 때도 주변의 젖은 돌과 구분한다.
float pool = smoothstep(0.22, 0.72, max(vExtra.w, vExtra.z * 0.85) + (micro - 0.5) * 0.17);
float ripple = sin(dot(wuv, vec2(2.2, 3.7)) + patchNoise * 8.0 + uTime * 1.6 + micro * 0.93)
             + sin(dot(wuv, vec2(-3.3, 2.4)) + micro * 1.5 - uTime * 1.13 + macro * 12.0)
             + 0.38*sin(dot(wuv,vec2(5.3,6.4)) + 1.4 * uTime + micro * 3.0);
float caustic = pow(max(0.0, 1.0 - abs(ripple) * 1.8), 3.0);
alb = mix(alb, alb * vec3(0.31, 0.67, 0.80) + vec3(0.016, 0.107, 0.15) * (0.90 + caustic * 0.48 + ripple * 0.08), pool);
alb += vec3(0.07, 0.13, 0.14) * pool * (1.0 - pool) * (1.4 + micro);
alb = mix(alb, vec3(0.80, 0.88, 0.97), uFrost * 0.55 * smoothstep(0.2, 0.8, (micro + patchNoise) * 0.6));
diffuseColor.rgb *= alb;
`;
const TERRAIN_FRAG_ROUGH = /* glsl */ `
#ifdef AA_LIGHT_TERRAIN
vec3 fO = vec3(0.72 + 0.28 * fH, 0.8, 0.0);
#else
vec3 fO = mix(texture2D(tFlagO, fuv).rgb, texture2D(tFlagO, fuv2).rgb, fMix);
#endif
vec3 cO = vec3(mix(0.55, 1.0, smoothstep(0.1, 0.45, cH)), 0.82, 0.0);
float roughnessFactor = fO.g * wF + cO.g * wC + 0.96 * (wG + wD) + 0.9 * wR;
roughnessFactor = mix(roughnessFactor, 0.96, og);
roughnessFactor = mix(roughnessFactor, 0.38, max(brass, crystal * 0.67));
roughnessFactor = clamp(mix(roughnessFactor, 0.18, wet * 0.9), 0.04, 1.0);
roughnessFactor = mix(roughnessFactor, 0.15, pool);
`;
const TERRAIN_FRAG_NORMAL = /* glsl */ `
{
#ifdef AA_LIGHT_TERRAIN
  vec3 tn = (texture2D(tFlagN, fuv).xyz * 2.0 - 1.0) * wF + vec3(0.0, 0.0, 1.0 - wF);
#else
  vec3 fN2 = texture2D(tFlagN, fuv2).xyz * 2.0 - 1.0; fN2.xy = mat2(0.7986, 0.6018, -0.6018, 0.7986) * fN2.xy;
  vec3 tn = mix(texture2D(tFlagN, fuv).xyz * 2.0 - 1.0, fN2, fMix) * wF + (texture2D(tCobN, wuv * 0.19).xyz * 2.0 - 1.0) * wC
          + (texture2D(tGrassN, wuv * 0.3333).xyz * 2.0 - 1.0) * (wG + og * 0.6) + (texture2D(tGrassN, wuv * 0.41 + 0.5).xyz * 2.0 - 1.0) * wD * 0.6
          + (texture2D(tRockN, wuv * 0.2).xyz * 2.0 - 1.0) * wR;
#endif
  tn = mix(tn, vec3(0.0,0.0,1.0), court * wF);
  tn.xy *= (0.96 - wet * 0.35) * (1.0 - pool * 0.92);
  vec3 wn = normalize(vec3(tn.x, 0.0, tn.y) + geoN * max(tn.z, 0.2));
  float relief = paving.g * 0.067 * court * wF - brass * 0.012 + gA.g * 0.092 * (wG + og)
               + rA.g * (0.097 * wR + 0.048 * wD + 0.018 * (wF + wC));
  normal = aaRelief(normalize(mat3(viewMatrix) * wn), -vViewPosition, mix(relief, 0.009 * ripple, pool));
}
`;
const TERRAIN_FRAG_AO = /* glsl */ `
float aaAO = mix(1.0, fO.r, wF * (1.0 - court) * 0.9) * mix(1.0, cO.r, wC * 0.9) * mix(0.8, 1.0, smoothstep(0.0, 0.35, vExtra.x));
reflectedLight.indirectDiffuse *= aaAO * uAmbientTint;
reflectedLight.indirectSpecular *= aaAO * aaAO;
reflectedLight.directDiffuse *= mix(1.0, aaAO, 0.35);
`;

function terrainMaterial(world: WorldData): THREE.MeshStandardMaterial {
  const start = world.pois.find(p => p.kind === 'start');
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const T = (f: string, s: boolean, fb: [number, number, number]) => ({ value: tex(f, s, fb) });
  const uniforms: Record<string, THREE.IUniform> = {
    tFlagA: T('flagstone_albedo.webp', true, [118, 108, 116]), tFlagN: T('flagstone_normal.webp', false, [128, 128, 255]), tFlagO: T('flagstone_orm.webp', false, [255, 200, 0]), tFlagH: T('flagstone_height.webp', false, [160, 160, 160]),
    tCobA: T('cobble_albedo.webp', true, [104, 96, 104]), tCobN: T('cobble_normal.webp', false, [128, 128, 255]), tCobH: T('cobble_height.webp', false, [160, 160, 160]),
    tGrassA: T('field_meadow.webp', true, [74, 88, 46]), tGrassN: T('grass_normal.webp', false, [128, 128, 255]),
    tPaving: T('sanctuary_paving.webp', true, [154, 144, 132]), uPlaza: { value: new THREE.Vector2(start?.x ?? 10000, start?.z ?? 10000) },
    tDirtA: T('dirt_albedo.webp', true, [92, 76, 64]),
    tRockA: T('field_crag.webp', true, [96, 88, 98]), tRockN: T('rock_normal.webp', false, [128, 128, 255]),
    uTime: GU.uTime, uWetness: GU.uWetness, uFrost: GU.uFrost, uEmissiveBoost: GU.uEmissiveBoost, uAmbientTint: GU.uAmbientTint,
    uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams, uSunDir: GU.uSunDir,
  };
  m.customProgramCacheKey = () => 'aaTerrain';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aSplat; attribute vec4 aExtra; attribute vec3 aZone; varying vec3 vZone; varying vec3 vAAWorldPos; varying vec3 vAAWorldNrm; varying vec4 vSplat; varying vec4 vExtra;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvAAWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vAAWorldNrm = normalize(mat3(modelMatrix) * objectNormal); vSplat = aSplat; vExtra = aExtra; vZone = aZone;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_FRAG_PARS)
      .replace('#include <map_fragment>', TERRAIN_FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', TERRAIN_FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', TERRAIN_FRAG_NORMAL)
      .replace('#include <aomap_fragment>', TERRAIN_FRAG_AO)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = aaFog(gl_FragColor.rgb, vAAWorldPos);');
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return m;
}

/** Terrain surface (marching squares over WorldData.land) + cliff skirts hanging below the coast. */
export class Terrain {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  private geos: THREE.BufferGeometry[] = [];

  constructor(readonly world: WorldData) {
    this.material = terrainMaterial(world);
    const t0 = performance.now();
    const n = world.cells, s = n + 1, cell = world.cell, half = (n * cell) / 2;
    const H = world.height, L = world.land, S = world.surface;
    // ---- per-vertex fields ---------------------------------------------------------------------------------
    const splat = new Float32Array(s * s * 4);   // flagstone, cobble, grass, dirt
    const extra = new Float32Array(s * s * 4);   // coast proximity, overgrowth, wet, flooded seal
    const flood = world.pois.find(p => p.arena?.kind === 'flood');
    const nrm = new Float32Array(s * s * 3);
    // 지형 버텍스에 수정·룬 지대와 고정 소품 밑 접촉 음영을 굽는다.
    const zones = new Float32Array(s * s * 3);
    for (const p of world.props) {
      if (!/^(Pillar|Boulder|Rubble|Obelisk|Brazier|Altar|Plinth|Crystal_|Chest|Statue|EchoTablet|Wall)/.test(p.module)) continue;
      const x = (p.x + half) / cell, z = (p.z + half) / cell;
      const r = Math.min(5, (0.85 + p.scale * (/^(Boulder|Wall|Pillar)/.test(p.module) ? 1.75 : 1.0)) / cell);
      for (let j = Math.max(0, Math.ceil(z-r)); j <= Math.min(n, z+r); j++) {
        for (let i = Math.max(0, Math.ceil(x-r)); i <= Math.min(n, x+r); i++) {
          const k = j*s + i;
          if (Math.abs(p.y - H[k]) > 1.3) continue;
          const t = Math.max(0, 1 - ((x-i)**2 + (z-j)**2) / (r*r));
          zones[k*3+2] = Math.max(zones[k*3+2], t*t);
        }
      }
    }
    const surfW = (sf: number, out: Float32Array) => {
      switch (sf) {
        case Surface.Flagstone: out[0] += 1; break;
        case Surface.Rune: out[0] += 1; out[6] += 1; break;
        case Surface.Cobble: out[1] += 1; break;
        case Surface.Grass: out[2] += 1; break;
        case Surface.Dirt: out[3] += 1; break;
        case Surface.CrystalGround: out[3] += 1; out[5] += 1; break;
        case Surface.Water: out[3] += 0.6; out[4] += 1; break;
        default: break; // Rock / None → remainder becomes rock
      }
    };
    const acc = new Float32Array(7);
    for (let vz = 0; vz < s; vz++) for (let vx = 0; vx < s; vx++) {
      const vi = vz * s + vx;
      if (L[vi] < -2.5) continue;
      acc.fill(0); let cnt = 0;
      for (let dz = -2; dz <= 1; dz++) for (let dx = -2; dx <= 1; dx++) {
        const cx = vx + dx, cz = vz + dz; if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
        const sf = S[cz * n + cx]; if (sf === Surface.None) continue;
        surfW(sf, acc); cnt++;
      }
      if (cnt > 0) { splat[vi * 4] = acc[0] / cnt; splat[vi * 4 + 1] = acc[1] / cnt; splat[vi * 4 + 2] = acc[2] / cnt; splat[vi * 4 + 3] = acc[3] / cnt; extra[vi * 4 + 2] = acc[4] / cnt; }
      const wx = vx * cell - half, wz = vz * cell - half;
      if (cnt) { zones[vi*3] = acc[5] / cnt; zones[vi*3+1] = acc[6] / cnt; }
      if (flood && (wx - flood.x) ** 2 + (wz - flood.z) ** 2 <= 100) extra[vi * 4 + 3] = extra[vi * 4 + 2];
      extra[vi * 4] = Math.min(1, Math.max(0, L[vi] / 6));
      extra[vi * 4 + 1] = Math.min(1, Math.max(0, fbm(wx * 0.06, wz * 0.06, 3) * 1.5 - 0.3 + (1 - Math.min(1, L[vi] / 9)) * 0.45));
      const hl = H[vz * s + Math.max(0, vx - 1)], hr = H[vz * s + Math.min(n, vx + 1)], hd = H[Math.max(0, vz - 1) * s + vx], hu = H[Math.min(n, vz + 1) * s + vx];
      let nx = (hl - hr) / (2 * cell), nz = (hd - hu) / (2 * cell), ny = 1; const il = 1 / Math.hypot(nx, ny, nz);
      nrm[vi * 3] = nx * il; nrm[vi * 3 + 1] = ny * il; nrm[vi * 3 + 2] = nz * il;
    }
    const landAt = (fx: number, fz: number): number => {   // grid coords
      fx = Math.min(n - 0.001, Math.max(0, fx)); fz = Math.min(n - 0.001, Math.max(0, fz));
      const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
      return (L[iz * s + ix] * (1 - tx) + L[iz * s + ix + 1] * tx) * (1 - tz) + (L[(iz + 1) * s + ix] * (1 - tx) + L[(iz + 1) * s + ix + 1] * tx) * tz;
    };
    const rock = namedMaterial('M_Rock', 'field');
    // ---- chunks ----------------------------------------------------------------------------------------------
    const cornerOf = [[0, 0], [0, 1], [1, 1], [1, 0]] as const;   // order that yields up-facing triangles
    for (let cz0 = 0; cz0 < n; cz0 += CHUNK) for (let cx0 = 0; cx0 < n; cx0 += CHUNK) {
      const pos: number[] = [], nor: number[] = [], spl: number[] = [], ext: number[] = [], idx: number[] = [];
      const vmap = new Map<number, number>();
      const zone: number[] = [];
      const sPos: number[] = [], sCol: number[] = [], sIdx: number[] = [];
      const smap = new Map<number, number>();
      const cornerVert = (vx: number, vz: number): number => {
        const key = vz * s + vx; let id = vmap.get(key); if (id !== undefined) return id;
        id = pos.length / 3; vmap.set(key, id);
        zone.push(zones[key*3], zones[key*3+1], zones[key*3+2]);
        pos.push(vx * cell - half, H[key], vz * cell - half); nor.push(nrm[key * 3], nrm[key * 3 + 1], nrm[key * 3 + 2]);
        spl.push(splat[key * 4], splat[key * 4 + 1], splat[key * 4 + 2], splat[key * 4 + 3]); ext.push(extra[key * 4], extra[key * 4 + 1], extra[key * 4 + 2], extra[key * 4 + 3]);
        return id;
      };
      const edgeVert = (ax: number, az: number, bx: number, bz: number): number => {
        // canonical edge key (a < b)
        let ka = az * s + ax, kb = bz * s + bx; if (ka > kb) { const t = ka; ka = kb; kb = t; const tx = ax; ax = bx; bx = tx; const tz = az; az = bz; bz = tz; }
        const key = s * s + ka * 2 + (kb - ka === 1 ? 0 : 1);
        let id = vmap.get(key); if (id !== undefined) return id;
        const va = L[ka], vb = L[kb]; const t = va / (va - vb);
        for (let k = 0; k < 3; k++) zone.push(zones[ka*3+k] * (1-t) + zones[kb*3+k] * t);
        id = pos.length / 3; vmap.set(key, id);
        pos.push((ax + (bx - ax) * t) * cell - half, H[ka] + (H[kb] - H[ka]) * t, (az + (bz - az) * t) * cell - half);
        const x = nrm[ka * 3] + (nrm[kb * 3] - nrm[ka * 3]) * t, y = nrm[ka * 3 + 1] + (nrm[kb * 3 + 1] - nrm[ka * 3 + 1]) * t, z = nrm[ka * 3 + 2] + (nrm[kb * 3 + 2] - nrm[ka * 3 + 2]) * t;
        const il = 1 / Math.hypot(x, y, z); nor.push(x * il, y * il, z * il);
        for (let k = 0; k < 4; k++) spl.push(splat[ka * 4 + k] + (splat[kb * 4 + k] - splat[ka * 4 + k]) * t);
        ext.push(0, extra[ka * 4 + 1] + (extra[kb * 4 + 1] - extra[ka * 4 + 1]) * t, 0, 0);
        return id;
      };
      // cliff skirt profile: [outward metres, downward metres]
      const PROFILE = [[0, 0], [0.4, 0.7], [0.75, 2.6], [-0.4, 6.0], [-3.2, 11.5], [-8.5, 19]];
      const skirtVert = (topId: number, level: number): number => {
        const key = topId * 8 + level; let id = smap.get(key); if (id !== undefined) return id;
        const px = pos[topId * 3], py = pos[topId * 3 + 1], pz = pos[topId * 3 + 2];
        const gx = (px + half) / cell, gz = (pz + half) / cell;
        let dx = landAt(gx + 0.8, gz) - landAt(gx - 0.8, gz), dz = landAt(gx, gz + 0.8) - landAt(gx, gz - 0.8);
        const dl = Math.hypot(dx, dz) || 1; dx /= -dl; dz /= -dl;    // outward
        const thick = 0.65 + fbm(px * 0.035 + 40, pz * 0.035, 3) * 1.1;
        const [o, d] = PROFILE[level];
        const jitter = level === 0 ? 0 : (fbm(px * 0.33 + level * 7.7, pz * 0.33 - level * 3.1, 3) - 0.5) * (1.2 + level * 0.9);
        const out = o * (level >= 3 ? thick : 1) + jitter;
        const down = d * thick + (level > 0 ? (vnoise(px * 0.7 + level, pz * 0.7) - 0.5) * 0.8 : 0);
        id = sPos.length / 3; smap.set(key, id);
        sPos.push(px + dx * out, py - down, pz + dz * out);
        const depth = level / (PROFILE.length - 1);
        sCol.push(1 - depth * 0.62, vnoise(px * 1.3, pz * 1.3 + level) * 0.6, level <= 1 ? 0.95 - level * 0.35 : Math.max(0, 0.3 - depth), 0);
        return id;
      };
      const poly: number[] = [], isCross: boolean[] = [];
      for (let cz = cz0; cz < Math.min(n, cz0 + CHUNK); cz++) for (let cx = cx0; cx < Math.min(n, cx0 + CHUNK); cx++) {
        const v = [L[cz * s + cx], L[(cz + 1) * s + cx], L[(cz + 1) * s + cx + 1], L[cz * s + cx + 1]];
        const inside = (v[0] > 0 ? 1 : 0) + (v[1] > 0 ? 1 : 0) + (v[2] > 0 ? 1 : 0) + (v[3] > 0 ? 1 : 0);
        if (inside === 0) continue;
        poly.length = 0; isCross.length = 0;
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) & 3;
          const ax = cx + cornerOf[i][0], az = cz + cornerOf[i][1], bx = cx + cornerOf[j][0], bz = cz + cornerOf[j][1];
          if (v[i] > 0) { poly.push(cornerVert(ax, az)); isCross.push(false); }
          if ((v[i] > 0) !== (v[j] > 0)) { poly.push(edgeVert(ax, az, bx, bz)); isCross.push(true); }
        }
        for (let i = 1; i < poly.length - 1; i++) idx.push(poly[0], poly[i], poly[i + 1]);
        if (inside < 4) {
          for (let i = 0; i < poly.length; i++) {
            const j = (i + 1) % poly.length;
            if (isCross[i] && isCross[j]) {
              const a = poly[i], b = poly[j];
              for (let lv = 0; lv < PROFILE.length - 1; lv++) {
                const a0 = skirtVert(a, lv), b0 = skirtVert(b, lv), a1 = skirtVert(a, lv + 1), b1 = skirtVert(b, lv + 1);
                sIdx.push(a0, a1, b0, b0, a1, b1);
              }
            }
          }
        }
      }
      if (idx.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('aSplat', new THREE.Float32BufferAttribute(spl, 4)); g.setAttribute('aExtra', new THREE.Float32BufferAttribute(ext, 4));
        g.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 3));
        g.setIndex(idx); g.computeBoundingSphere(); g.computeBoundingBox();
        const mesh = new THREE.Mesh(g, this.material); mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'terrain';
        // 불투명 소품과 캐릭터가 깊이를 먼저 기록하도록 해 가려진 바닥의 재질 연산을 줄인다.
        mesh.renderOrder = 10; mesh.matrixAutoUpdate = false;
        this.group.add(mesh); this.geos.push(g);
      }
      if (sIdx.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3)); g.setAttribute('aaColor', new THREE.Float32BufferAttribute(sCol, 4));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((sPos.length / 3) * 2), 2));
        g.setIndex(sIdx); g.computeVertexNormals(); g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, rock); mesh.receiveShadow = true; mesh.castShadow = true; mesh.name = 'cliff';
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh); this.geos.push(g);
      }
    }
    console.info(`[terrain] built in ${(performance.now() - t0).toFixed(0)} ms, ${this.group.children.length} meshes`);
  }

  setLightTerrain(enabled = false): void {
    const defines = this.material.defines ??= {};
    if (!!defines.AA_LIGHT_TERRAIN === enabled) return;
    if (enabled) defines.AA_LIGHT_TERRAIN = 1;
    else delete defines.AA_LIGHT_TERRAIN;
    this.material.needsUpdate = true;
  }

  dispose(): void { for (const g of this.geos) g.dispose(); this.material.dispose(); this.group.removeFromParent(); }
}
