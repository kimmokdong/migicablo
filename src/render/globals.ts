import * as THREE from 'three';
import type { Quality } from '../core/graphics';
export type { Quality } from '../core/graphics';

/** Uniforms shared by every world/VFX material (same object references → update once per frame). */
export const GU = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.6).normalize() },   // direction TO the sun
  uSunColor: { value: new THREE.Color(1, 0.7, 0.45) },
  uFogColor: { value: new THREE.Color(0.45, 0.35, 0.5) },
  uFogSun: { value: new THREE.Color(1.0, 0.6, 0.4) },
  /** x = density, y = height base (m), z = height falloff, w = sun-scatter exponent */
  uFogParams: { value: new THREE.Vector4(0.0017, -10, 0.09, 6) },
  /** x,z = direction wind blows toward, y = strength 0..1, w = gust time */
  uWind: { value: new THREE.Vector4(0.8, 0.35, 0.6, 0) },
  uWetness: { value: 0 },            // 0 dry … 1 soaked (rain)
  uFrost: { value: 0 },              // 0 … 1 (cold snap)
  uPlayerPos: { value: new THREE.Vector3() },
  // 카메라 기준 캐릭터 중심(vViewPosition 좌표계)과 발밑의 월드 높이
  uPlayerView: { value: new THREE.Vector4(0, 0, 0, 0) },
  uAmbientTint: { value: new THREE.Color(1, 1, 1) },
  uEmissiveBoost: { value: 1 },      // crystals/runes glow multiplier (time of day, mana storm)
};

/** GLSL: declarations + height/distance fog with sun in-scatter. Call aaFog(colour, worldPos). */
export const FOG_GLSL = /* glsl */ `
uniform vec3 uFogColor; uniform vec3 uFogSun; uniform vec4 uFogParams; uniform vec3 uSunDir;
vec3 aaFog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition; float d = length(v); vec3 dir = v / max(d, 1e-4);
  float hf = exp(-max(wp.y - uFogParams.y, 0.0) * uFogParams.z);
  float f = 1.0 - exp(-d * uFogParams.x * (0.3 + 1.6 * hf));
  float s = pow(max(dot(dir, uSunDir), 0.0), uFogParams.w);
  vec3 fc = mix(uFogColor, uFogSun, s * 0.85);
  return mix(col, fc, clamp(f, 0.0, 1.0));
}
`;

/** GLSL: cheap hash / value noise / fbm used across shaders. */
export const NOISE_GLSL = /* glsl */ `
float aaHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float aaHash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float aaNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aaHash(i), aaHash(i + vec2(1, 0)), f.x), mix(aaHash(i + vec2(0, 1)), aaHash(i + vec2(1, 1)), f.x), f.y); }
float aaNoise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n000 = aaHash3(i), n100 = aaHash3(i + vec3(1,0,0)), n010 = aaHash3(i + vec3(0,1,0)), n110 = aaHash3(i + vec3(1,1,0));
  float n001 = aaHash3(i + vec3(0,0,1)), n101 = aaHash3(i + vec3(1,0,1)), n011 = aaHash3(i + vec3(0,1,1)), n111 = aaHash3(i + vec3(1,1,1));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z); }
float aaFbm(vec2 p) { float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * aaNoise(p); p = m * p; a *= 0.5; } return v; }
float aaFbm3(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * aaNoise3(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
`;

// 캐릭터 앞에 놓인 조각만 잘라낸다. 중심은 완전히 비우고 경계는 고정된 디더로 부드럽게 잇는다.
// 깊이 패스와 그림자 재질에는 적용하지 않아 투명 물체 정렬이나 별도 렌더링이 필요 없다.
export const PLAYER_VIEW_GLSL = /* glsl */ `
uniform vec4 uPlayerView;
void revealPlayer(vec3 viewPos, float height) {
  float front = uPlayerView.z - viewPos.z;
  if (front <= 0.12 || height <= uPlayerView.w + 0.10) return;
  vec2 delta = viewPos.xy * (uPlayerView.z / viewPos.z) - uPlayerView.xy;
  float d2 = dot(delta, delta);
  if (d2 >= 10.24) return;
  float fade = (1.0 - smoothstep(2.89, 10.24, d2)) * smoothstep(0.12, 0.62, front);
  float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
  if (noise < fade) discard;
}
`;

export interface QualitySettings {
  combatDetail?: 'very-low' | 'low';
  weather?: number; fxaa?: boolean; lightTerrain?: boolean;
  resScale: number; shadowSize: number; shadowRange: number; ao: boolean; aoHalfRes: boolean; smaa: boolean; distortion: boolean;
  bloomLevels: number; grass: number; vfx: number; maxLights: number; anisotropy: number; clouds: number; shafts: boolean;
}
const LOW: QualitySettings = {
  resScale: 1, shadowSize: 0, shadowRange: 38, ao: false, aoHalfRes: true, smaa: false, distortion: false,
  bloomLevels: 0, grass: 0.25, vfx: 0.35, weather: 0, maxLights: 0, anisotropy: 1, clouds: 3, shafts: false, lightTerrain: true,
};
export const QUALITY: Record<Quality, QualitySettings> = {
  'very-low': { ...LOW, resScale: 0.7, combatDetail: 'very-low', vfx: 0.24 },
  low: { ...LOW, combatDetail: 'low' },
  medium: { ...LOW, shadowSize: 1024, bloomLevels: 3, grass: 0.6, vfx: 0.6, weather: 0.4, maxLights: 1, clouds: 4, fxaa: true },
  high:   { resScale: 1.0,  shadowSize: 4096, shadowRange: 50, ao: true,  aoHalfRes: true,  smaa: true,  distortion: true,  bloomLevels: 7, grass: 1.0,  vfx: 1.0, maxLights: 6, anisotropy: 8,  clouds: 5, shafts: true },
  ultra:  { resScale: 1.0,  shadowSize: 4096, shadowRange: 56, ao: true,  aoHalfRes: false, smaa: true,  distortion: true,  bloomLevels: 8, grass: 1.5,  vfx: 1.4, maxLights: 8, anisotropy: 16, clouds: 6, shafts: true },
};

/**
 * three's point-light loop evaluates the full BRDF for every light on every fragment, even for lights with zero
 * intensity or out of range (measured: the 6 pooled VFX lights cost ~5.5 ms per frame at 1600×900). This variant of the
 * `lights_fragment_begin` chunk skips the BRDF when the light does not reach the fragment.
 */
export const LIGHTS_FRAGMENT_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  /(getPointLightInfo\( pointLight, geometryPosition, directLight \);[\s\S]*?)(RE_Direct\( directLight,[^;]*;)/,
  '$1if ( directLight.visible ) { $2 }');
if (LIGHTS_FRAGMENT_BEGIN === THREE.ShaderChunk.lights_fragment_begin) console.warn('[globals] point-light early-out patch did not apply');
/** Apply to a fragment shader inside onBeforeCompile. */
export const patchLights = (fragmentShader: string): string => fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS_FRAGMENT_BEGIN);
