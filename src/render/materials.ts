import * as THREE from 'three';
import { assetUrl } from '../core/assetUrl';
import { GU, FOG_GLSL, NOISE_GLSL, PLAYER_VIEW_GLSL, patchLights } from './globals';
import { MINERAL_GLSL, RELIEF_GLSL } from './mineral';

// ---------------------------------------------------------------------------------------------------------------
// Tileable PBR texture sets (public/assets/textures/<set>_{albedo,normal,orm}.webp). Missing files fall back to flat 1×1.
const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
let anisotropy = 8;
export function setTextureAnisotropy(a: number): void { if (a === anisotropy) return; anisotropy = a; for (const t of cache.values()) { t.anisotropy = a; t.needsUpdate = true; } }

function flat(r: number, g: number, b: number, a = 255): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const x = c.getContext('2d')!; x.fillStyle = `rgba(${r},${g},${b},${a / 255})`; x.fillRect(0, 0, 2, 2); return c;
}
export const texturesPending: Promise<unknown>[] = [];

// 이미지 로딩 완료 후 GPU 전송까지 마쳐 첫 등장 시 텍스처 업로드로 멈추지 않게 한다.
export function prepareTextures(renderer: THREE.WebGLRenderer): void {
  for (const texture of cache.values()) renderer.initTexture(texture);
}
export function tex(file: string, srgb: boolean, fallback: [number, number, number]): THREE.Texture {
  const hit = cache.get(file); if (hit) return hit;
  const t = new THREE.Texture(flat(...fallback) as unknown as HTMLImageElement);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy; t.needsUpdate = true;
  cache.set(file, t);
  texturesPending.push(new Promise<void>((res) => {
    loader.load(assetUrl(`textures/${file}`), (loaded) => { t.image = loaded.image; t.needsUpdate = true; res(); }, undefined, () => { console.warn('[tex] missing', file); res(); });
  }));
  return t;
}
export interface TexSet { albedo: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture; }
export function texSet(name: string, fallbackAlbedo: [number, number, number] = [120, 112, 122]): TexSet {
  return { albedo: tex(`${name}_albedo.webp`, true, fallbackAlbedo), normal: tex(`${name}_normal.webp`, false, [128, 128, 255]), orm: tex(`${name}_orm.webp`, false, [255, 210, 0]) };
}

// ---------------------------------------------------------------------------------------------------------------
export interface WorldMatOpts {
  set: string;                         // texture set name
  albedo?: string;                     // 별도 색상 지도. 미세 요철과 거칠기는 원래 세트에서 가져온다.
  relief?: number;                     // 색상 지도의 밝기 차이에 따른 추가 요철 (m)
  scale?: number;                      // texture repeats per metre
  tint?: THREE.ColorRepresentation;
  mapping?: 'world' | 'object' | 'uv'; // triplanar in world space (static props), object space (moving things) or plain UV (cloth)
  uvScale?: number;
  roughness?: number;                  // multiplier on the ORM roughness
  metal?: boolean;
  normalStrength?: number;
  moss?: number;                       // 0..1 how strongly the vertex moss mask shows
  wear?: number;                       // edge wear brightening
  ao?: number;                         // vertex AO strength
  macro?: number;                      // large-scale tone variation
  emissive?: THREE.ColorRepresentation; emissiveIntensity?: number;
  emissiveMode?: 'mask' | 'full' | 'crystal' | 'void' | 'none';
  pulse?: number;                      // emissive pulse amount
  flatShading?: boolean;
  side?: THREE.Side;
  wind?: number;                       // vertex sway (cloth banners): amplitude in metres
  transparent?: boolean; opacity?: number;
  rim?: number;                        // cool fresnel rim (readability for characters)
}

const VERT_PARS = /* glsl */ `
attribute vec4 aaColor;
varying vec3 vAAWorldPos; varying vec3 vAAWorldNrm; varying vec3 vAAObjPos; varying vec3 vAAObjNrm; varying vec4 vAACol; varying vec2 vAAUv;
uniform float uTime; uniform vec4 uWind; uniform float uWindAmp;
`;
const VERT_MAIN = /* glsl */ `
#ifdef USE_INSTANCING
  mat4 aaM = modelMatrix * instanceMatrix;
#else
  mat4 aaM = modelMatrix;
#endif
vAAObjPos = position; vAAObjNrm = normal;
vAAWorldPos = (aaM * vec4(transformed, 1.0)).xyz;
vAAWorldNrm = normalize(mat3(aaM) * objectNormal);
vAACol = aaColor; vAAUv = uv;
`;
// GLB 전장 깃발과 테두리는 같은 UV 방향과 진폭을 사용한다.
const VERT_WIND = /* glsl */ `
#ifdef AA_WIND
{
  #ifdef USE_INSTANCING
    vec3 wp0 = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  // GLB의 천은 위쪽 고정점이 v=0, 해진 끝이 v=1이다.
  #ifdef AA_FIELD
    float free = clamp(uv.y, 0.0, 1.0);
  #else
    float free = clamp(1.0 - uv.y, 0.0, 1.0);
  #endif
  free *= free;
  float ph = uTime * (1.6 + uWind.y * 2.2) + wp0.x * 0.35 + wp0.z * 0.27 + wp0.y * 0.9;
  float s = sin(ph) * 0.6 + sin(ph * 2.3 + 1.3) * 0.3 + sin(ph * 4.1) * 0.1;
  transformed += objectNormal * s * uWindAmp * free * (0.4 + uWind.y);
}
#endif
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vAAWorldPos; varying vec3 vAAWorldNrm; varying vec3 vAAObjPos; varying vec3 vAAObjNrm; varying vec4 vAACol; varying vec2 vAAUv;
uniform sampler2D tAlbedo, tNormalT, tOrm, tMoss;
uniform float uTexScale, uUvScale, uRoughMul, uNormalStrength, uMoss, uWear, uAO, uMacro, uEmissiveI, uPulse, uTime, uWetness, uFrost, uEmissiveBoost;
uniform vec3 uTint, uEmissiveC, uAmbientTint; uniform float uRim, uRelief;
${NOISE_GLSL}
${FOG_GLSL}
${RELIEF_GLSL}
${MINERAL_GLSL}
vec4 aaTri(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
vec3 aaTriNormal(sampler2D t, vec3 p, vec3 w, vec3 n, float strength) {
  vec3 tx = texture2D(t, p.zy).xyz * 2.0 - 1.0, ty = texture2D(t, p.xz).xyz * 2.0 - 1.0, tz = texture2D(t, p.xy).xyz * 2.0 - 1.0;
  tx.xy *= strength; ty.xy *= strength; tz.xy *= strength;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x); ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y); tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}
`;

// replaces <map_fragment>: computes albedo + shared locals used by later chunks
const FRAG_MAP = /* glsl */ `
#ifdef AA_OBJECT_SPACE
  vec3 aaPos = vAAObjPos; vec3 aaGeoN = normalize(vAAObjNrm);
#else
  vec3 aaPos = vAAWorldPos; vec3 aaGeoN = normalize(vAAWorldNrm);
#endif
vec3 aaWN = normalize(vAAWorldNrm);
#ifdef FLAT_SHADED
  aaWN = normalize(cross(dFdx(vAAWorldPos), dFdy(vAAWorldPos)));
  #ifndef AA_OBJECT_SPACE
    aaGeoN = aaWN;
  #endif
#endif
if (!gl_FrontFacing) { aaWN = -aaWN; aaGeoN = -aaGeoN; }
vec3 aaP = aaPos * uTexScale;
vec3 aaW = aaGeoN * aaGeoN; aaW *= aaW; aaW /= (aaW.x + aaW.y + aaW.z);
#ifdef AA_UV
  #ifdef AA_STANDARD
    vec4 aaAlb = texture2D(tAlbedo, clamp(vec2(vAAUv.x, 1.0 - vAAUv.y), 0.002, 0.998));
  #else
    vec4 aaAlb = texture2D(tAlbedo, vAAUv * uUvScale);
  #endif
  vec4 aaOrm = texture2D(tOrm, vAAUv * uUvScale);
#else
  vec4 aaAlb = aaTri(tAlbedo, aaP, aaW); vec4 aaOrm = aaTri(tOrm, aaP, aaW);
#endif
float aaMacroN = aaNoise3(vAAWorldPos * 0.31) * 0.6 + aaNoise3(vAAWorldPos * 0.07 + 5.0) * 0.4;
vec3 aaCol = aaAlb.rgb * uTint * mix(1.0 - uMacro, 1.0 + uMacro * 0.8, aaMacroN);
float aaVAO = vAACol.r, aaVWear = vAACol.g, aaVMoss = vAACol.b, aaVEmi = vAACol.a;
#ifdef AA_FIELD
  // 그늘에 쌓인 먼지와 홈의 산화층. 금속의 닳은 모서리는 밝게 남긴다.
  float patina = (1.0 - aaVAO) * (1.0 - aaVWear * 0.75);
  aaCol *= mix(vec3(1.0), vec3(0.41,0.38,0.36), patina);
  aaCol += vec3(0.046,0.085,0.069) * aaOrm.b * patina;
#endif
aaCol = mix(aaCol, aaCol * 1.4 + 0.025, clamp(aaVWear * uWear, 0.0, 1.0));
float aaMossMask = 0.0;
#ifdef AA_MOSS
  float aaMn = aaNoise3(vAAWorldPos * 1.9) * 0.6 + aaNoise3(vAAWorldPos * 6.3) * 0.4;
  aaMossMask = smoothstep(0.42, 0.72, aaVMoss * uMoss + max(aaWN.y, 0.0) * 0.18 * uMoss + (aaMn - 0.5) * 0.5 - (aaAlb.r - 0.3) * 0.5);
  vec3 aaMossCol = texture2D(tMoss, vAAWorldPos.xz * 0.37 + vAAWorldPos.y * vec2(0.11, 0.19)).rgb * vec3(0.8, 0.95, 0.7) * mix(0.75, 1.15, aaMn);
  aaCol = mix(aaCol, aaMossCol, aaMossMask * 0.92);
#endif
// rain wetness: darker, glossier on up-facing surfaces
float aaWet = uWetness * (0.55 + 0.45 * smoothstep(0.2, 0.9, aaWN.y));
aaCol *= mix(1.0, 0.8, aaWet);
// cold snap: rime on up-facing surfaces and in crevices
float aaFrostM = uFrost * smoothstep(0.15, 0.85, aaWN.y * 0.7 + aaNoise(vAAWorldPos.xz * 1.7) * 0.5);
aaCol = mix(aaCol, vec3(0.80, 0.88, 0.97), aaFrostM * 0.6);
diffuseColor.rgb *= aaCol;
`;
const FRAG_ROUGH = /* glsl */ `
float roughnessFactor = clamp(roughness * aaOrm.g * uRoughMul, 0.04, 1.0);
roughnessFactor = mix(roughnessFactor, 0.95, aaMossMask * 0.8);
roughnessFactor = mix(roughnessFactor, 0.18, aaWet * 0.85);
`;
const FRAG_METAL = /* glsl */ `float metalnessFactor = metalness * aaOrm.b * (1.0 - aaMossMask);`;
const FRAG_NORMAL = /* glsl */ `
#ifdef AA_UV
  {
    vec3 tn = texture2D(tNormalT, vAAUv * uUvScale).xyz * 2.0 - 1.0; tn.xy *= uNormalStrength;
    vec3 q0 = dFdx(vAAWorldPos), q1 = dFdy(vAAWorldPos); vec2 st0 = dFdx(vAAUv), st1 = dFdy(vAAUv);
    vec3 T = q0 * st1.t - q1 * st0.t, B = -q0 * st1.s + q1 * st0.s;
    float tl = dot(T, T), bl = dot(B, B);
    vec3 wn = aaWN;
    if (tl > 1e-14 && bl > 1e-14) wn = normalize(T * inversesqrt(tl) * tn.x + B * inversesqrt(bl) * tn.y + aaWN * max(tn.z, 0.05));
    normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
  }
#else
  {
    vec3 n2 = aaTriNormal(tNormalT, aaP, aaW, aaGeoN, uNormalStrength * (1.0 - aaMossMask * 0.6));
    #ifdef AA_OBJECT_SPACE
      // object-space result → rotate by the same rotation that maps the geometric normal to world space
      vec3 wn = aaWN + (n2 - aaGeoN); wn = dot(wn, wn) > 1e-8 ? normalize(wn) : aaWN;
    #else
      vec3 wn = n2;
    #endif
    normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
  }
#endif
`;
const FRAG_RELIEF = /* glsl */ `
#ifdef AA_FIELD
  float aaH = dot(aaAlb.rgb, vec3(0.28, 0.58, 0.14)) * uRelief;
  normal = aaRelief(normal, -vViewPosition, aaH * (1.0 - aaWet * 0.42));
#endif
`;
const FRAG_AO = /* glsl */ `
float aaAO = mix(1.0, aaVAO, uAO) * mix(1.0, aaOrm.r, 0.85);
reflectedLight.indirectDiffuse *= aaAO * uAmbientTint;
reflectedLight.indirectSpecular *= aaAO * aaAO;
reflectedLight.directDiffuse *= mix(1.0, aaAO, 0.3);
`;
const FRAG_EMISSIVE = /* glsl */ `
{
  vec3 aaV = normalize(cameraPosition - vAAWorldPos);
  float aaFr = pow(1.0 - clamp(dot(aaWN, aaV), 0.0, 1.0), 2.6);
  float aaPul = 1.0 + uPulse * (sin(uTime * 1.7 + vAAWorldPos.x * 0.35 + vAAWorldPos.z * 0.29 + vAAObjPos.y * 1.3) * 0.5 + sin(uTime * 4.3 + vAAObjPos.y * 5.0) * 0.12);
  float aaE = 0.0;
  vec3 aaEmission = uEmissiveC;
  #if defined(AA_EMI_MASK)
    aaE = aaVEmi;
  #elif defined(AA_EMI_FULL)
    aaE = 1.0 + aaFr * 0.8;
  #elif defined(AA_EMI_CRYSTAL)
    #ifdef AA_FIELD
      aaEmission = aaMineral(vAAObjPos, aaWN, aaV, uEmissiveC, aaFr, length(fwidth(vAAObjPos)));
      aaE = 1.0;
    #else
      vec3 rd = refract(-aaV, aaWN, 0.72);
      float inner = aaNoise3(vAAObjPos * 2.6 + rd * 1.4); inner = inner * inner * inner * 3.2;
      float veins = smoothstep(0.55, 0.9, aaNoise3(vAAObjPos * 7.0 - rd * 0.8));
      aaE = 0.12 + inner * 0.9 + veins * 0.35 + aaFr * 1.5;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, 0.5);
    #endif
  #elif defined(AA_EMI_VOID)
    float sw = aaNoise3(vAAObjPos * 3.0 + vec3(0.0, uTime * 0.35, 0.0));
    aaE = aaFr * 2.2 + smoothstep(0.62, 0.8, sw) * 1.4;
  #endif
  totalEmissiveRadiance = aaEmission * uEmissiveI * aaE * aaPul * uEmissiveBoost + vec3(0.32, 0.75, 1.0) * uRim * aaFr * (0.68 + 0.32 * aaWN.y);
}
`;
const FRAG_FOG = /* glsl */ `gl_FragColor.rgb = aaFog(gl_FragColor.rgb, vAAWorldPos);`;

export function makeWorldMaterial(o: WorldMatOpts, field = false): THREE.MeshStandardMaterial {
  const albedo = tex(o.albedo ?? `${o.set}_albedo.webp`, true, [120, 112, 122]);
  const moss = (o.moss ?? 0) > 0;
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: o.metal ? (field ? 0.8 : 1) : 0, flatShading: !!o.flatShading, side: o.side ?? THREE.FrontSide,
    transparent: !!o.transparent, opacity: o.opacity ?? 1, envMapIntensity: 1,
  });
  const uniforms: Record<string, THREE.IUniform> = {
    tAlbedo: { value: albedo }, tNormalT: { value: tex(`${o.set}_normal.webp`, false, [128, 128, 255]) },
    tOrm: { value: tex(`${o.set}_orm.webp`, false, [255, 210, 0]) }, uRelief: { value: o.relief ?? 0 },
    tMoss: { value: tex(field ? 'field_meadow.webp' : 'grass_albedo.webp', true, [70, 86, 44]) },
    uTexScale: { value: o.scale ?? 1 / 3 }, uUvScale: { value: o.uvScale ?? 1 }, uTint: { value: new THREE.Color(o.tint ?? 0xffffff) },
    uRoughMul: { value: o.roughness ?? 1 }, uNormalStrength: { value: o.normalStrength ?? 1 }, uMoss: { value: o.moss ?? 0 }, uWear: { value: o.wear ?? 0.5 },
    uAO: { value: o.ao ?? 1 }, uMacro: { value: o.macro ?? 0.22 }, uEmissiveC: { value: new THREE.Color(o.emissive ?? 0x000000) },
    uEmissiveI: { value: o.emissiveIntensity ?? 0 }, uPulse: { value: o.pulse ?? 0 }, uWindAmp: { value: o.wind ?? 0 }, uRim: { value: o.rim ?? 0 },
    uTime: GU.uTime, uWind: GU.uWind, uWetness: GU.uWetness, uFrost: GU.uFrost, uEmissiveBoost: GU.uEmissiveBoost, uAmbientTint: GU.uAmbientTint,
    uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams, uSunDir: GU.uSunDir,
  };
  const defines: string[] = [];
  if (field) {
    defines.push('AA_FIELD');
    uniforms.uPlayerView = GU.uPlayerView;
  }
  if (o.albedo === 'sanctuary_standard.webp') defines.push('AA_STANDARD');
  const mapping = o.mapping ?? 'world';
  if (mapping === 'object') defines.push('AA_OBJECT_SPACE');
  if (mapping === 'uv') defines.push('AA_UV');
  if (moss) defines.push('AA_MOSS');
  if (o.wind) defines.push('AA_WIND');
  const em = o.emissiveMode ?? (o.emissiveIntensity ? 'mask' : 'none');
  if (em === 'mask') defines.push('AA_EMI_MASK'); else if (em === 'full') defines.push('AA_EMI_FULL');
  else if (em === 'crystal') defines.push('AA_EMI_CRYSTAL'); else if (em === 'void') defines.push('AA_EMI_VOID');
  const defs = defines.map((d) => `#define ${d}`).join('\n') + '\n';
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => 'aaWorld|' + defines.join(',');
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = defs + shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_WIND)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = defs + shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS + (field ? PLAYER_VIEW_GLSL : ''))
      .replace('#include <map_fragment>', (field ? 'revealPlayer(vViewPosition, vAAWorldPos.y);\n' : '') + FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', FRAG_METAL)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL + FRAG_RELIEF)
      .replace('#include <aomap_fragment>', FRAG_AO)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n' + FRAG_FOG);
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Named material library — GLB material slots are replaced by these (see docs/TECHNICAL_DESIGN.md §6).
const DEFS: Record<string, WorldMatOpts> = {
  M_Stone:       { set: 'stone', scale: 1 / 3, tint: 0xddd6c8, moss: 0.9, wear: 0.55, roughness: 1.0 },
  M_StoneDark:   { set: 'stone', scale: 1 / 3, tint: 0x8f8a86, moss: 0.7, wear: 0.6, roughness: 1.0 },
  M_StoneFloor:  { set: 'flagstone', scale: 1 / 4, tint: 0xe2dccf, moss: 0.8, wear: 0.35 },
  M_Rock:        { set: 'rock', scale: 1 / 5, tint: 0xbab2ac, moss: 0.8, wear: 0.45, normalStrength: 1.2 },
  M_Gold:        { set: 'gold', scale: 1 / 1.2, tint: 0xffd9a0, metal: true, wear: 0.25, roughness: 0.9, macro: 0.08 },
  M_Metal:       { set: 'gold', scale: 1 / 1.2, tint: 0x6a6c7a, metal: true, wear: 0.3, roughness: 1.15, macro: 0.1 },
  M_Crystal:     { set: 'crystal', scale: 1 / 1.5, tint: 0xb48cff, roughness: 0.22, wear: 0.9, emissive: 0x8a4dff, emissiveIntensity: 2.2, emissiveMode: 'crystal', pulse: 0.25, flatShading: true, mapping: 'object', macro: 0 },
  M_CrystalCore: { set: 'crystal', scale: 1 / 1.5, tint: 0xfff0ff, roughness: 0.3, emissive: 0xe0b0ff, emissiveIntensity: 6.0, emissiveMode: 'full', pulse: 0.35, mapping: 'object', macro: 0 },
  M_Rune:        { set: 'stone', scale: 1 / 3, tint: 0x3a2c22, emissive: 0xffb45a, emissiveIntensity: 3.2, emissiveMode: 'full', pulse: 0.3, macro: 0 },
  M_ClothRed:    { set: 'cloth', mapping: 'uv', uvScale: 5, tint: 0xc0383c, roughness: 1.0, wear: 0.1, side: THREE.DoubleSide, wind: 0.28, macro: 0.1 },
  M_ClothBlue:   { set: 'cloth', mapping: 'uv', uvScale: 6, tint: 0x509cff, roughness: 0.9, wear: 0.15, side: THREE.DoubleSide, macro: 0.1 },
  M_ClothDark:   { set: 'cloth', mapping: 'uv', uvScale: 6, tint: 0x3b3852, roughness: 1.0, wear: 0.1, side: THREE.DoubleSide, macro: 0.1 },
  M_Leather:     { set: 'dirt', scale: 1.5, mapping: 'object', tint: 0xa07a5c, roughness: 0.8, wear: 0.3, macro: 0.05 },
  M_Wood:        { set: 'dirt', scale: 1.2, mapping: 'object', tint: 0xa88262, roughness: 0.9, wear: 0.35, macro: 0.1 },
  M_Moss:        { set: 'grass', scale: 1 / 2, tint: 0xb8c890, roughness: 1.0, wear: 0, macro: 0.2 },
  M_Leaf:        { set: 'grass', scale: 1 / 1.5, tint: 0xc8d8a0, roughness: 0.9, wear: 0, side: THREE.DoubleSide, macro: 0.2 },
  M_Void:        { set: 'crystal', scale: 1 / 1.5, tint: 0x0a0612, roughness: 0.4, emissive: 0x9d4edd, emissiveIntensity: 2.4, emissiveMode: 'void', mapping: 'object', macro: 0 },
  M_Ethereal:    { set: 'crystal', scale: 1 / 1.5, tint: 0xbfe6ff, roughness: 0.35, emissive: 0x8fd0ff, emissiveIntensity: 3.0, emissiveMode: 'full', pulse: 0.4, mapping: 'object', macro: 0 },
};

// 전장의 색과 마모 강도는 거점과 플레이어가 이미 쓰는 재질과 분리한다.
const FIELD: Record<string, Partial<WorldMatOpts>> = {
  M_Stone:      { albedo: 'sanctuary_limestone.webp', scale: 0.47, tint: 0xb6adab, relief: 0.045, normalStrength: 0.65, wear: 0.85, moss: 0.83 },
  M_StoneDark:  { albedo: 'field_crag.webp', scale: 0.21, tint: 0xaaa8b6, relief: 0.082, normalStrength: 0.42 },
  // 원형 단과 기단은 이미 개별 돌로 조각돼 있어 사각 줄눈을 다시 투사하지 않는다.
  M_StoneFloor: { set: 'stone', albedo: 'sanctuary_limestone.webp', scale: 0.37, tint: 0xa29da2, relief: 0.036, normalStrength: 0.56, wear: 0.65, moss: 0.48 },
  M_Rock:       { albedo: 'field_crag.webp', scale: 0.105, tint: 0xe1d9d5, relief: 0.23, normalStrength: 0.5, wear: 0.54, moss: 0.74 },
  M_Wood:       { albedo: 'sanctuary_walnut.webp', scale: 0.66, tint: 0xffead9, roughness: 0.71, relief: 0.028, normalStrength: 0.2 },
  M_Bark:       { set: 'rock', albedo: 'field_crag.webp', scale: 0.57, tint: 0x9a754f, roughness: 1.1, relief: 0.024, moss: 0.4 },
  M_Gold:       { tint: 0xffce8c, roughness: 0.78, wear: 0.48, macro: 0.14, relief: 0.006 },
  M_Crystal:    { tint: 0x8250cb, emissive: 0x9549ff, emissiveIntensity: 1.46, pulse: 0.13, normalStrength: 0.24 },
  M_CrystalCore:{ tint: 0x936ed1, emissiveMode: 'crystal', emissive: 0xc697ff, emissiveIntensity: 2.64, pulse: 0.18, normalStrength: 0.24, flatShading: true },
  M_ClothRed:   { albedo: 'sanctuary_standard.webp', tint: 0xffefdd, wind: 0.19, roughness: 0.89, relief: 0.003 },
  M_Braid:      { ...DEFS.M_Gold, mapping: 'uv', side: THREE.DoubleSide, wind: 0.19, uvScale: 3 },
  M_Leaf:       { albedo: 'field_meadow.webp', tint: 0xbcdcb4, relief: 0.018 },
};
const lib = new Map<string, THREE.MeshStandardMaterial>();
/** Shared material for a GLB material name. `variant` lets callers request e.g. object-space versions for moving props. */
export function namedMaterial(name: string, variant: 'static' | 'moving' | 'field' = 'static'): THREE.MeshStandardMaterial {
  const key = name + '|' + variant;
  let m = lib.get(key);
  if (!m) {
    const d = DEFS[name] ?? DEFS.M_Stone;
    if (!DEFS[name] && !FIELD[name]) console.warn('[materials] unknown material name', name);
    const opts: WorldMatOpts = variant === 'field' ? { ...d, ...FIELD[name] } : { ...d };
    if (variant === 'moving' && (opts.mapping ?? 'world') === 'world') { opts.mapping = 'object'; opts.moss = (opts.moss ?? 0) * 0.5; }
    if (variant === 'moving') { opts.rim = 1.25; if (!opts.emissiveMode && !opts.emissiveIntensity) opts.emissiveMode = 'mask'; }
    m = makeWorldMaterial(opts, variant === 'field');
    m.name = name;
    lib.set(key, m);
  }
  return m;
}
export function materialDef(name: string): WorldMatOpts | undefined { return DEFS[name]; }

/** GLTF geometry prep: the game shaders read vertex masks from `aaColor` (vec4: AO, wear, moss, emissive). */
export function prepGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.getAttribute('aaColor')) return g;
  const c = g.getAttribute('color');
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 4);
  if (c) {
    for (let i = 0; i < n; i++) {
      arr[i * 4] = c.getX(i); arr[i * 4 + 1] = c.getY(i); arr[i * 4 + 2] = c.getZ(i); arr[i * 4 + 3] = c.itemSize >= 4 ? c.getW(i) : 0;
    }
    g.deleteAttribute('color');
  } else {
    for (let i = 0; i < n; i++) { arr[i * 4] = 1; }
  }
  g.setAttribute('aaColor', new THREE.BufferAttribute(arr, 4));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
