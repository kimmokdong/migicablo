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
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 camRightWS() { return vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); }
vec3 camUpWS() { return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
`;
