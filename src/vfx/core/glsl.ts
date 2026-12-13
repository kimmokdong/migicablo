// Shared GLSL snippets for VFX materials (original code; standard techniques only).
import { NOISE_GLSL } from '../../render/globals';

/** Declarations for the shared VU uniforms + helpers. Include once per shader. */
export const VFX_COMMON = /* glsl */ `
uniform float uVfxTime;
uniform sampler2D tNoise, tNoise2, tParticles, tSigils, tRamps;
${NOISE_GLSL}
// ramp row → v (16 rows × 4 px in a 64 px texture, flipY)
float rampV(float row) { return 1.0 - (row * 4.0 + 2.0) / 64.0; }
vec3 ramp(float row, float u) { return texture2D(tRamps, vec2(clamp(u, 0.004, 0.996), rampV(row))).rgb; }
// 강한 가산광만 완만하게 압축한다. RGB 비율과 약한 잔광은 그대로 유지한다.
vec3 vfxHighlight(vec3 rgb) {
  float peak = max(max(rgb.r, rgb.g), rgb.b);
  return rgb / (1.0 + 0.095 * max(0.0, peak - 1.8));
}
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 camRightWS() { return vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); }
vec3 camUpWS() { return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
`;
