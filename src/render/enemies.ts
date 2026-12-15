import * as THREE from 'three';
import type { Assets } from './assets';
import { GU, FOG_GLSL, NOISE_GLSL, PLAYER_VIEW_GLSL, patchLights } from './globals';
import { tex } from './materials';
import { MINERAL_GLSL, RELIEF_GLSL } from './mineral';
import type { EnemyStore } from '../sim/api';
import { ELEMENT_IDS, ELEMENTS } from '../data/elements';

// Enemies are rigid multi-part models merged into ONE geometry per type and animated in the vertex shader
// (see public/assets/models/enemies.manifest.json → motionSpec). One draw call (+1 shadow) per enemy type.

const MAX_PARTS = 16;
const MOTION: Record<string, number> = { none: 0, bob: 1, spin: 2, swing: 3, scuttle: 4, pulse: 5, orbit: 6, wobble: 7 };
const ATTACK: Record<string, number> = { none: 0, swing: 1, lunge: 2, flare: 3 };

interface Surf { tint: [number, number, number]; rough: number; metal: number; mode: number; emis: [number, number, number]; }
// mode: 0 none, 1 full emissive, 2 crystal (fresnel + inner glow), 3 void
const SURF: Record<string, Surf> = {
  M_Crystal:     { tint: [0.17, 0.055, 0.48], rough: 0.17, metal: 0.15, mode: 2, emis: [0.52, 0.16, 1.45] },
  M_CrystalCore: { tint: [0.80, 0.33, 0.08], rough: 0.21, metal: 0.16, mode: 1, emis: [4.5, 1.8, 0.45] },
  M_Rune:        { tint: [0.3, 0.2, 0.15], rough: 0.42, metal: 0, mode: 1, emis: [2.7, 1.1, 0.26] },
  M_StoneDark:   { tint: [0.15, 0.14, 0.19], rough: 0.86, metal: 0, mode: 0, emis: [0, 0, 0] },
  M_Stone:       { tint: [0.27, 0.25, 0.30], rough: 0.85, metal: 0, mode: 0, emis: [0, 0, 0] },
  M_Rock:        { tint: [0.28, 0.25, 0.30], rough: 0.92, metal: 0, mode: 0, emis: [0, 0, 0] },
  M_Gold:        { tint: [1.0, 0.57, 0.19], rough: 0.32, metal: 0.76, mode: 0, emis: [0, 0, 0] },
  M_Metal:       { tint: [0.16, 0.20, 0.29], rough: 0.36, metal: 0.84, mode: 0, emis: [0, 0, 0] },
  M_Ethereal:    { tint: [0.65, 0.85, 1.0], rough: 0.3, metal: 0, mode: 1, emis: [0.3, 0.75, 1.25] },
  M_Void:        { tint: [0.03, 0.02, 0.05], rough: 0.38, metal: 0, mode: 3, emis: [0.62, 0.14, 1.25] },
};

/** decode three 8-bit values packed as a * 65536 + b * 256 + c (exact in highp float) → 0..1 */
const U8_GLSL = /* glsl */ `vec3 aaU8(float v) { float a = floor((v + 0.5) / 65536.0); float b = floor((v - a * 65536.0 + 0.5) / 256.0); return clamp(vec3(a, b, v - a * 65536.0 - b * 256.0) / 255.0, 0.0, 1.0); }`;

const ANIM_PARS = /* glsl */ `
attribute float aPart; attribute vec4 iAnim; attribute vec4 iFx; attribute vec4 iStatus; attribute vec4 iStatus2; attribute vec4 iTint;
uniform float uTime; uniform vec4 uDim;
uniform vec3 uPivot[${MAX_PARTS}]; uniform vec3 uAxis[${MAX_PARTS}]; uniform vec4 uMotion[${MAX_PARTS}]; uniform vec3 uAtkAxis[${MAX_PARTS}]; uniform vec2 uAtk[${MAX_PARTS}];
vec3 aaRot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void aaAnimate(inout vec3 p, inout vec3 n) {
  int i = int(aPart + 0.5);
  vec3 piv = uPivot[i], ax = uAxis[i]; vec4 m = uMotion[i];
  float t = iAnim.x + iAnim.w * 7.0; float ph = 6.2831853 * (m.z * t + m.w);
  int mt = int(m.x + 0.5);
  vec3 q = p - piv;
  if (mt == 1) { q += ax * m.y * sin(ph); }
  else if (mt == 2) { q = aaRot(q, ax, ph); n = aaRot(n, ax, ph); }
  else if (mt == 3) { float a = m.y * sin(ph); q = aaRot(q, ax, a); n = aaRot(n, ax, a); }
  else if (mt == 4) { float mv = clamp(iAnim.y, 0.15, 1.5); float a = m.y * sin(ph) * mv; q = aaRot(q, ax, a); n = aaRot(n, ax, a); q.y += 0.5 * m.y * piv.y * max(0.0, cos(ph)) * mv; }
  else if (mt == 5) { q *= 1.0 + m.y * sin(ph); }
  else if (mt == 6) { float a = 6.2831853 * m.z * t; vec3 up = vec3(0.0, 1.0, 0.0); q = aaRot(q + piv, up, a) - piv; n = aaRot(n, up, a); q.y += m.y * sin(ph); }
  else if (mt == 7) { vec3 t1 = normalize(cross(ax, vec3(0.31, 0.87, 0.38))); vec3 t2 = cross(ax, t1); float a1 = m.y * sin(ph), a2 = m.y * sin(1.37 * ph + 1.7);
    q = aaRot(aaRot(q, t1, a1), t2, a2); n = aaRot(aaRot(n, t1, a1), t2, a2); }
  // attack overlay (iAnim.z: 0 → 1 wind-up/strike → 0)
  int at = int(uAtk[i].x + 0.5);
  if (at > 0) {
    float a = sin(clamp(iAnim.z, 0.0, 1.0) * 3.14159265); float amp = uAtk[i].y; vec3 aax = uAtkAxis[i];
    if (at == 1) { q = aaRot(q, aax, amp * a); n = aaRot(n, aax, amp * a); }
    else { q += aax * amp * a; if (at == 3) q *= 1.0 + 0.25 * a; }
  }
  p = q + piv;
  // spawn sink + airborne lift, packed on the CPU into one offset (iStatus2.z = airborne * 1.4 - spawn * 1.6) so
  // iStatus2.w is free for spore (all 16 vertex attribute slots are in use)
  p.y += iStatus2.z;
  // frozen: the body swells a little along its normals into an ice block; shock: short sharp jolts (a few per second)
  float aaFzV = clamp(iFx.z - floor(iFx.z * 0.25 + 0.1) * 4.0, 0.0, 1.0);
  p += n * (aaFzV * 0.045 / max(uDim.z, 1e-3));
  float aaJolt = iStatus.y * step(0.8, fract(uTime * 3.1 + iAnim.w * 7.0));
  p.xz += aaJolt * vec2(sin(uTime * 91.0 + iAnim.w * 40.0), cos(uTime * 83.0 + iAnim.w * 30.0)) * (0.04 / max(uDim.z, 1e-3));
  // hit squash
  p *= 1.0 + (iFx.x - floor(iFx.x * 0.5) * 2.0) * 0.06;
}
`;

// 일반 몬스터는 저사양에서 광물 텍스처와 픽셀 단위 조명 대신 정점 색으로 상태를 표현한다.
function lightEnemyMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uTime: GU.uTime, uSunDir: GU.uSunDir, uSunColor: GU.uSunColor, uEmissiveBoost: GU.uEmissiveBoost,
      uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams },
    vertexShader: /* glsl */ `
      ${ANIM_PARS}
      ${U8_GLSL}
      ${FOG_GLSL}
      attribute vec4 aTint, aSurf;
      attribute vec3 aEmis;
      uniform vec3 uReactCol[${REACT_COLS}], uSunColor;
      uniform float uEmissiveBoost;
      varying vec3 vLit;
      void main() {
        vec3 p = position, n = normal;
        aaAnimate(p, n);
        float death = max(0.0, iFx.y);
        p *= 1.0 - smoothstep(0.0, 1.0, death);
        mat4 m = modelMatrix * instanceMatrix;
        vec4 world = m * vec4(p, 1.0);
        n = normalize(mat3(m) * n);
        float rim = 1.0 - abs(dot(n, normalize(cameraPosition - world.xyz)));
        float elite = floor(iFx.z * 0.25 + 0.1), frozen = iFx.z - elite * 4.0;
        float reaction = floor(iFx.x * 0.5), hit = iFx.x - 2.0 * reaction;
        float index = floor(iTint.y * 0.5), mutation = iTint.y - 2.0 * index;
        vec3 tint = aaU8(iTint.x), magic = aaU8(iTint.z), control = aaU8(iTint.w), aura = aaU8(iFx.w);
        vec3 base = mix(aTint.rgb, tint, step(0.5, aSurf.z) * mutation);
        vec3 col = base * aSurf.w * (0.44 + 0.22 * n.y + uSunColor * max(dot(n, uSunDir), 0.0));
        float glow = aSurf.z < 1.5 ? 1.0 : 0.33 + 0.65 * rim;
        col += mix(aEmis, tint * length(aEmis), mutation) * glow * uEmissiveBoost;
        col *= 1.0 - 0.65 * max(-iFx.y, magic.x);
        vec3 status = iStatus.x * vec3(1.0,0.19,0.02) + iStatus.y * vec3(0.35,0.62,1.0)
          + max(iStatus.z, iStatus2.w) * vec3(0.26,0.9,0.05) + max(iStatus.w, magic.z) * vec3(0.75,0.08,0.94)
          + iStatus2.x * vec3(0.02,0.27,0.7) + iStatus2.y * vec3(0.25,0.65,1.0)
          + magic.y * vec3(0.56,0.03,0.28) + control.x * vec3(0.5,0.32,0.07)
          + control.y * vec3(0.6,0.02,0.7) + control.z * vec3(0.6,0.8,0.08)
          + aura.x * vec3(1.0,0.66,0.06) + aura.y * vec3(0.8,0.8,0.6);
        col += (0.15 + rim * 0.55) * min(status, vec3(1.2));
        col = mix(col, vec3(0.18,0.55,0.95) * (0.68 + rim), frozen * 0.7);
        col += rim * rim * (step(0.5, elite) * vec3(1.0,0.48,0.1) + step(3.5, aura.z * 255.0) * vec3(0.24,0.66,1.0));
        col += (0.18 + rim) * (uReactCol[int(index)] * (reaction / 63.0) + hit * vec3(1.0,0.86,0.68));
        vLit = aaFog(mix(col, tint, death), world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLit;
      void main() {
        gl_FragColor = vec4(vLit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function enemyMaterial(u: Record<string, THREE.IUniform>, key: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  const uniforms: Record<string, THREE.IUniform> = {
    ...u, uPlayerView: GU.uPlayerView, tDetail: { value: tex('field_obsidian.webp', true, [46, 47, 58]) },
    tCut: { value: tex('field_crag.webp', true, [118, 115, 112]) }, uTime: GU.uTime, uEmissiveBoost: GU.uEmissiveBoost,
    uFogColor: GU.uFogColor, uFogSun: GU.uFogSun, uFogParams: GU.uFogParams, uSunDir: GU.uSunDir,
  };
  m.customProgramCacheKey = () => 'aaEnemy';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ANIM_PARS}
        attribute vec4 aTint; attribute vec4 aSurf; attribute vec3 aEmis;
        varying vec3 vObj; varying vec3 vObjN; varying vec3 vAAWorldPos; varying vec4 vTint; varying vec4 vSurf; varying vec3 vEmis;
        varying vec4 vFx; varying vec4 vStatus; varying vec4 vStatus2; varying vec4 vITint; varying float vSeed; flat varying vec3 vPack; varying vec3 vReact;
        uniform vec3 uReactCol[${REACT_COLS}];
        ${U8_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nvec3 aaP = position; aaAnimate(aaP, objectNormal);`)
      .replace('#include <begin_vertex>', `vec3 transformed = aaP;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vObj = position; vObjN = normal; vTint = aTint; vSurf = aSurf; vEmis = aEmis; vStatus = iStatus; vStatus2 = iStatus2; vSeed = iAnim.w;
        // packed instance data (see sync): iFx.z = elite * 4 + frozen · iTint.x = 8-bit rgb, iTint.y = tint amount ·
        // iTint.zw / iFx.w = three 8-bit statuses each, decoded per fragment from a flat varying (exact integers)
        float aaEl = floor(iFx.z * 0.25 + 0.1);
        // iFx.x = flash (0..1) + 2 × reaction-glow level (0..63) · iTint.y = tint amount (0..1) + 2 × reaction colour index
        float aaRq = floor(iFx.x * 0.5), aaTi = floor(iTint.y * 0.5);
        vFx = vec4(iFx.x - aaRq * 2.0, iFx.y, clamp(iFx.z - aaEl * 4.0, 0.0, 1.0), aaEl);
        vReact = uReactCol[int(aaTi + 0.5)] * (aaRq / 63.0);
        vITint = vec4(aaU8(iTint.x), iTint.y - aaTi * 2.0); vPack = vec3(iTint.zw, iFx.w);
        vAAWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vObjN; varying vec3 vAAWorldPos; varying vec4 vTint; varying vec4 vSurf; varying vec3 vEmis;
        varying vec4 vFx; varying vec4 vStatus; varying vec4 vStatus2; varying vec4 vITint; varying float vSeed; flat varying vec3 vPack; varying vec3 vReact;
        ${U8_GLSL}
        ${PLAYER_VIEW_GLSL}
        uniform sampler2D tDetail, tCut; uniform float uTime, uEmissiveBoost; uniform vec4 uDim;
        ${NOISE_GLSL}\n${FOG_GLSL}\n${RELIEF_GLSL}\n${MINERAL_GLSL}`)
      .replace('#include <map_fragment>', `
        if (vFx.w > 2.5) revealPlayer(vViewPosition, vAAWorldPos.y);
        // iFx.y is packed: > 0 death dissolve (dying enemies are never blind), < 0 = -blind
        float aaDis = max(vFx.y, 0.0), aaBlind = max(-vFx.y, 0.0), aaSpore = vStatus2.w;
        float aaDn = aaNoise3(vObj * 3.2 + vSeed * 17.0) * 0.7 + aaNoise3(vObj * 9.0) * 0.3;
        if (aaDis > 0.001 && aaDn < aaDis * 1.15 - 0.08) discard;
        vec3 aaON = normalize(vObjN); vec3 aaBW = pow(abs(aaON), vec3(4.0)); aaBW /= (aaBW.x + aaBW.y + aaBW.z);
        // 정지 자세 기준의 삼면 투사. 관절이 움직여도 광맥이 외피를 따라간다.
        vec3 aaOP = vObj * (0.32 + uDim.z * 0.52) + vec3(vSeed * 0.57);
        vec3 mineral = texture2D(tDetail, aaOP.zy).rgb * aaBW.x + texture2D(tDetail, aaOP.xz).rgb * aaBW.y + texture2D(tDetail, aaOP.xy).rgb * aaBW.z;
        vec3 cutP = aaOP * 0.56;
        float grit = texture2D(tCut, cutP.zy).g * aaBW.x + texture2D(tCut, cutP.xz).g * aaBW.y + texture2D(tCut, cutP.xy).g * aaBW.z;
        float vein = smoothstep(0.01, 0.145, mineral.r - mineral.b * 0.72);
        float grain = clamp(sqrt(mineral.g) * 3.2 + grit * 1.2, 0.12, 1.36);
        float edgeWear = vTint.a * smoothstep(0.06, 0.32, grit);
        float casing = 1.0 - step(0.5, vSurf.z);
        bool aaCry = vSurf.z > 1.5 && vSurf.z < 2.5;
        vec3 aaCol = vTint.rgb * mix(0.65 + grain * 0.46, 0.22 + grain * 0.95, casing * (1.0 - vSurf.y));
        aaCol += casing * vec3(0.24,0.205,0.16) * edgeWear * 0.55;
        aaCol = mix(aaCol, vec3(0.95, 0.49, 0.12), vein * casing * (1.0 - vSurf.y));
        float relief = (grit * 0.048 + grain * 0.006 - vein * 0.005) * casing * (1.0 - 0.72 * vSurf.y);
        // elemental mutation tint recolours crystals/cores
        if (vSurf.z > 0.5) aaCol = mix(aaCol, vITint.rgb * (0.4 + 0.6 * dot(aaCol, vec3(0.333))), vITint.a);
        // ---- element statuses (combat v3): whole-body looks that read on a CROWD from the gameplay camera — the albedo
        // carries most of the read (daylight), the emissive pass adds the moving part (flames, arcs, veins, drips).
        // Each block runs only while its status is on (instance-coherent branches).
        float aaFrozen = vFx.z;
        float aaLum = dot(aaCol, vec3(0.299, 0.587, 0.114));
        float aaHt = (vObj.y - uDim.x) * uDim.z;                    // 0 at the feet → 1 at the crown
        vec3 aaQ = vObj * uDim.z;                                   // model space in heights (same pattern size on every model)
        // innate status (pre-primed enemy, packed in iFx.w's low byte: 1 wet, 2 burn, 3 frost; +4 = warded)
        float aaInn = mod(floor(aaU8(vPack.z).z * 255.0 + 0.5), 4.0);
        float aaInW = 1.0 - step(0.5, abs(aaInn - 1.0)), aaInB = 1.0 - step(0.5, abs(aaInn - 2.0)), aaInF = 1.0 - step(0.5, abs(aaInn - 3.0));
        float aaSt = uTime * (1.0 - aaU8(vPack.x).x);                // stasis stops the status animations
        float aaWet = vStatus2.x, aaChill = vStatus2.y * (1.0 - aaFrozen), aaBurn = vStatus.x, aaShock = vStatus.y, aaPois = vStatus.z, aaCurse = vStatus.w;
        float aaDrip = 0.0, aaFrost = 0.0, aaFn = 0.5, aaFront = 0.0, aaFacet = 0.0, aaFl = 0.0, aaFlame = 0.0, aaBub = 0.0, aaBubRim = 0.0, aaVein = 0.0;
        if (aaWet > 0.001) {        // 습윤: soaked — darker and bluer, glossy (roughness), water running down in streaks
          aaDrip = aaWet * smoothstep(0.6 - 0.07 * aaInW, 0.67 - 0.07 * aaInW, aaNoise3(vec3(aaQ.x * 7.0, aaQ.y * 1.3 + aaSt * 0.9, aaQ.z * 7.0) + vSeed * 5.0));
          aaCol = mix(aaCol, aaCol * vec3(0.24, 0.32, 0.46) + vec3(0.0, 0.01, 0.03), aaWet * (0.85 + 0.15 * aaInW));
          aaCol = mix(aaCol, vec3(0.015, 0.04, 0.09), aaDrip * 0.7);
        }
        if (aaChill > 0.001) {      // 냉기: frost creeps up from the feet with the stack count (full chill = frost to the crown)
          aaFn = aaNoise3(aaQ * 6.0 + vSeed * 5.0);
          aaFront = aaChill * (1.12 + 0.3 * aaInF) - 0.04;
          aaFrost = smoothstep(aaFront + 0.05, aaFront - 0.03, aaHt + (aaFn - 0.5) * 0.3);
          aaCol *= mix(vec3(1.0), vec3(0.84, 0.95, 1.12), aaChill * 0.7);
          aaCol = mix(aaCol, vec3(0.72, 0.86, 0.98) * (0.6 + 0.55 * aaLum) + vec3(0.08, 0.1, 0.12) * step(0.66, aaFn), aaFrost * 0.88);
        }
        if (aaFrozen > 0.001) {     // 빙결: an ice-block statue — pale translucent faceted ice (the body swells in the vertex shader)
          aaFacet = aaNoise3(floor(aaQ * 5.0 + vSeed * 3.0) * 1.7);
          aaCol = mix(aaCol, vec3(0.50, 0.75, 0.94) * (0.62 + 0.35 * aaLum + 0.35 * aaFacet), aaFrozen * 0.94);
        }
        if (aaBurn > 0.001) {       // 연소: charred, with tongues of flame running up the body (emissive pass)
          aaFl = aaNoise3(vec3(aaQ.x * 4.5, aaHt * 3.2 - aaSt * 2.4, aaQ.z * 4.5) + vSeed * 9.0) + aaBurn * 0.2 + aaInB * 0.06 - (1.0 - aaHt) * 0.06;
          aaFlame = aaBurn * smoothstep(0.56, 0.64, aaFl);
          aaCol *= mix(vec3(1.0), vec3(0.30, 0.20, 0.16), aaBurn * 0.8);
        }
        if (aaPois > 0.001) {       // 중독: sickly green, bubbles swelling and popping on the skin
          aaCol = mix(aaCol, vec3(0.20, 0.55, 0.0) * (0.6 + 0.6 * aaLum), aaPois * 0.96);
          vec3 bs = aaQ * 4.2; vec3 bc = floor(bs);
          float bph = fract(sin(dot(bc, vec3(17.13, 61.7, 23.9)) + vSeed * 7.7) * 43758.5453);
          float br = fract(aaSt * 0.55 + bph * 3.0) * 0.4 * step(bph, 0.7);
          float bd = length(fract(bs) - 0.5 - (vec3(fract(bph * 7.1), fract(bph * 13.3), fract(bph * 29.7)) - 0.5) * 0.3);
          float on = aaPois * step(0.05, br);
          aaBub = on * (1.0 - smoothstep(br - 0.03, br, bd));
          aaBubRim = on * (smoothstep(br - 0.08, br - 0.035, bd) - smoothstep(br - 0.02, br + 0.01, bd));
          aaCol = mix(aaCol, vec3(0.55, 0.86, 0.16), aaBub * 0.65);
        }
        if (aaCurse > 0.001) {      // 저주: darkened violet-black with a net of glowing veins (emissive pass)
          float vn = aaNoise3(aaQ * 3.0 + vec3(0.0, aaSt * 0.12, 0.0) + vSeed * 13.0), vn2 = aaNoise3(aaQ * 7.0 + vSeed * 3.0);
          aaVein = aaCurse * max(1.0 - smoothstep(0.012, 0.04, abs(vn - 0.5)), (1.0 - smoothstep(0.01, 0.03, abs(vn2 - 0.5))) * 0.6);
          aaCol = mix(aaCol, aaCol * vec3(0.20, 0.12, 0.30) + vec3(0.025, 0.0, 0.05), aaCurse * 0.88);
          aaCol = mix(aaCol, vec3(0.10, 0.02, 0.16), aaVein * 0.7);
        }
        aaCol *= mix(vec3(1.0), vec3(0.85, 0.85, 1.05), aaShock * 0.6);     // 감전: cool cast (arcs + jolt flash are emissive)
        // blind: a violet-black veil over the upper body (the "head" region, by height within the model) with a soft,
        // slowly drifting lower edge — the enemy reads as hooded and subdued (cores are dimmed in the emissive pass)
        float aaVeilEdge = 0.5 + 0.09 * (aaNoise3(vec3(vObj.x * 2.5 * uDim.z, uTime * 0.3, vObj.z * 2.5 * uDim.z) + vSeed * 9.0) - 0.5) * 2.0;
        float aaVeil = aaBlind * smoothstep(aaVeilEdge - 0.05, aaVeilEdge + 0.04, aaHt);
        aaCol = mix(aaCol, vec3(0.045, 0.03, 0.075) + aaCol * 0.15, aaVeil * 0.92);
        // 포자낭은 보랏빛 균사 위에 맺힌 주황색 알갱이로 일반 중독과 구분한다.
        vec3 aaSc = vObj * (2.65 * uDim.z); vec3 aaCell = floor(aaSc);
        float aaPh = fract(sin(dot(aaCell, vec3(12.9898, 78.233, 37.719)) + vSeed * 3.1) * 43758.5453);
        vec3 aaJit = vec3(fract(aaPh * 7.13), fract(aaPh * 13.7), fract(aaPh * 29.3)) * 0.24 + 0.38;
        float aaDd = length(fract(aaSc) - aaJit);
        float aaPus = aaSpore * (1.0 - smoothstep(0.22, 0.32, aaDd));
        aaCol = mix(aaCol, vec3(0.18, 0.035, 0.24), aaSpore * (0.36 + 0.54 * (1.0 - smoothstep(0.35, 0.45, aaDd))));
        aaCol = mix(aaCol, vec3(0.97, 0.48, 0.055), aaPus);
        // ---- fusion statuses (M5b / M5c), unpacked from the flat varying
        vec3 aaP1 = aaU8(vPack.x), aaP2 = aaU8(vPack.y), aaP3 = aaU8(vPack.z);
        float aaStasis = aaP1.x, aaBF = aaP1.y, aaHex = aaP1.z, aaRoot = aaP2.x, aaFear = aaP2.y, aaCorr = aaP2.z, aaIrr = aaP3.x, aaDaz = aaP3.y;
        float aaR = length(vObj.xz) * uDim.w;                       // 0 at the model axis → 1 at its widest
        // corrode: pitted green-brown eroded patches (darker pit cores)
        float aaCn = aaNoise3(vObj * (5.0 * uDim.z) + vSeed * 4.0);
        float aaCorP = aaCorr * smoothstep(0.6, 0.65, aaCn), aaCorPit = aaCorr * smoothstep(0.7, 0.75, aaCn);
        aaCol = mix(aaCol, vec3(0.24, 0.21, 0.08) * (0.7 + aaLum), aaCorP * 0.85);
        aaCol = mix(aaCol, vec3(0.04, 0.05, 0.015), aaCorPit * 0.85);
        // root (속박 · 진흙): wet mud caked up the legs to ~40 % of the height, a ragged top edge with splashes thrown higher
        float aaAng = atan(vObj.z, vObj.x);
        float aaRootTop = 0.0, aaRootB = 0.0;
        if (aaRoot > 0.001) {
          float sp = smoothstep(0.8, 0.97, sin(aaAng * 7.0 + vSeed * 11.0)) * 0.14;
          aaRootTop = (0.36 + 0.05 * sin(aaAng * 5.0 + vSeed * 20.0) + 0.06 * (aaNoise3(aaQ * 5.0 + vSeed) - 0.5) + sp) * min(1.0, aaRoot * 1.5);
          aaRootB = 1.0 - smoothstep(aaRootTop - 0.02, aaRootTop + 0.01, aaHt);
          float clump = aaNoise3(aaQ * 9.0 + vSeed * 2.0);
          aaCol = mix(aaCol, vec3(0.15, 0.10, 0.06) * (0.7 + 0.6 * clump), aaRootB * 0.92);
        }
        // fear: drained, pale (shake is on the CPU)
        aaCol = mix(aaCol, vec3(aaLum * 1.08 + 0.05) * vec3(1.02, 1.0, 0.96), aaFear * 0.35);
        // stasis: time stopped — desaturated cool blue-grey, still shaded
        aaCol = mix(aaCol, vec3(aaLum) * vec3(0.72, 0.82, 1.02) + vec3(0.01, 0.02, 0.04), aaStasis * 0.85);
        // black flame: black-violet tongues licking up the body (edges glow in the emissive pass)
        float aaBFg = clamp(aaBF * 6.0, 0.0, 1.0);
        float aaBFx = aaNoise3(vec3(vObj.x * uDim.z * 3.5, aaHt * 2.6 - uTime * (1.7 - aaStasis * 1.7), vObj.z * uDim.z * 3.5) + vSeed * 7.0) * 0.9
          + (0.6 - aaHt) * 0.4 + aaBF * 0.22;
        float aaBFm = aaBFg * smoothstep(0.42, 0.47, aaBFx);
        aaCol = mix(aaCol, vec3(0.02, 0.008, 0.035), aaBFm * 0.95);
        // irradiate: faint gold-green cast (the speckle glints are emissive)
        aaCol *= mix(vec3(1.0), vec3(1.02, 1.06, 0.84), aaIrr);
        // hex: a crown of five turning violet sigil marks round the top of the head (darkened under their glow)
        float aaHexA = aaAng + uTime * 0.9 * (1.0 - aaStasis);
        float aaHexBand = smoothstep(0.66, 0.70, aaHt) - smoothstep(0.80, 0.84, aaHt);
        float aaHexMark = smoothstep(0.55, 0.62, fract(aaHexA * 0.7958)) - smoothstep(0.88, 0.95, fract(aaHexA * 0.7958));
        float aaHexM = aaHex * (aaHexBand * aaHexMark + (smoothstep(0.645, 0.66, aaHt) - smoothstep(0.66, 0.675, aaHt)) * 0.6);
        aaCol = mix(aaCol, vec3(0.08, 0.03, 0.12), aaHexM * 0.6);
        // hit flash: a brief brightness lift that keeps albedo and shading (iFx.x is the render-side flash, see sync)
        diffuseColor.rgb *= aaCol * (1.0 + vFx.x * 0.35);
        diffuseColor.rgb += vReact * 0.05;   // reaction glow: the body takes the reaction's colour for a beat`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(vSurf.x, 0.25, casing * clamp(vein + edgeWear * 0.5 + 0.14 * grain, 0.0, 1.0));
        roughnessFactor = mix(roughnessFactor, 0.3, aaWet * 0.9);
        roughnessFactor = mix(roughnessFactor, 0.28, aaRootB * 0.8);
        roughnessFactor = mix(roughnessFactor, 0.1, aaFrozen * 0.9);
        roughnessFactor = mix(roughnessFactor, 0.95, aaBurn * 0.5 * (1.0 - aaWet));`)
      .replace('#include <normal_fragment_maps>', 'normal = aaRelief(normal, -vViewPosition, relief * (1.0 - aaFrozen));')
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = max(vSurf.y, vein * casing * 0.61) * (1.0 - vFx.z);`)
      .replace('#include <aomap_fragment>', `float aaAO = vSurf.w; reflectedLight.indirectDiffuse *= aaAO; reflectedLight.indirectSpecular *= aaAO; reflectedLight.directDiffuse *= mix(1.0, aaAO, 0.35);`)
      .replace('#include <emissivemap_fragment>', `
        {
          vec3 wn = inverseTransformDirection(normal, viewMatrix); vec3 V = normalize(cameraPosition - vAAWorldPos);
          float fr = pow(1.0 - clamp(dot(wn, V), 0.0, 1.0), 2.4);
          vec3 em = vEmis; if (vSurf.z > 0.5) em = mix(em, vITint.rgb * dot(em, vec3(0.4)), vITint.a);
          float e = 0.0, mineralPixel = length(fwidth(aaOP)) * 2.2;
          if (vSurf.z > 2.5) { e = fr * fr * 1.45 + vein * 0.8 + smoothstep(0.56, 0.88, aaNoise3(vObj * 3.0 + vec3(0.0, uTime * 0.4, 0.0))) * (0.46 + grain); }
          else if (aaCry) { em = aaMineral(aaOP * 2.2, wn, V, em, fr, mineralPixel); e = 1.0; }
          else if (vSurf.z > 0.5) { e = (0.91 + 0.17 * sin(uTime * 3.1 + vSeed * 40.0)) * (0.52 + 0.56 * grain + fr); }
          vec3 rad = em * e * uEmissiveBoost * (1.0 - vFx.z * 0.7) * (1.0 - 0.8 * aaBlind) * (1.0 - 0.55 * aaStasis) * (1.0 - 0.5 * aaBFm);   // blind / stasis / black-flame tongues dim the cores
          // readable cool rim on every enemy (muted under the blind veil)
          rad += vec3(0.20, 0.16, 0.42) * fr * 0.55 * (1.0 - 0.6 * aaVeil) * (1.0 - 0.7 * aaBFm) * (1.0 - 0.7 * vStatus.z);   // poison: the green carries the rim
          // element statuses: a coloured rim (sr) + the moving surface part (sd); each sum is capped so a stack of statuses
          // stays one rim and one surface layer instead of a white-hot body
          float st = aaSt; vec3 sr = vec3(0.0), sd = vec3(0.0);
          if (aaBurn > 0.001) {           // flames licking up the body + glowing char between them
            sr += vec3(1.0, 0.3, 0.04) * aaBurn;
            sd += vec3(1.7, 0.36, 0.03) * aaFlame + vec3(1.1, 0.6, 0.1) * aaFlame * smoothstep(0.7, 0.82, aaFl);
            sd += vec3(0.28, 0.05, 0.0) * aaBurn * (1.0 - aaFlame) * (0.5 + 0.5 * aaInB);
          }
          if (aaShock > 0.001) {          // arcs crawling over the body + a whole-body flash on each jolt (vertex jitter)
            float n1 = aaNoise3(aaQ * 3.5 + vec3(st * 4.0, -st * 3.0, st * 3.5) + vSeed * 7.0);
            float n2 = aaNoise3(aaQ * 6.0 - vec3(st * 5.0, st * 4.0, -st * 2.0) + vSeed * 3.0);
            float arc = max(1.0 - smoothstep(0.0, 0.035, abs(n1 - 0.5)), (1.0 - smoothstep(0.0, 0.025, abs(n2 - 0.5))) * 0.7);
            float fk = 0.55 + 0.45 * step(0.4, fract(st * 13.0 + vSeed * 9.0));
            float jolt = step(0.8, fract(uTime * 3.1 + vSeed * 7.0));
            sr += vec3(0.55, 0.45, 1.0) * aaShock * (fk + jolt);
            sd += vec3(1.3, 1.2, 2.6) * aaShock * arc * fk + vec3(0.35, 0.3, 0.95) * aaShock * jolt * 0.7;
          }
          if (aaPois > 0.001) {           // bubble rims glow lime
            sr += vec3(0.42, 0.85, 0.12) * aaPois * 0.85;
            sd += (vec3(0.75, 1.5, 0.15) * (aaBubRim * 1.4 + aaBub * 0.4) + vec3(0.13, 0.34, 0.0) * aaPois) * (1.0 - 0.6 * aaSpore);
          }
          if (aaCurse > 0.001) {          // glowing violet veins + a pulsing aura rim
            float pu = 0.7 + 0.3 * sin(st * 2.6 + vSeed * 20.0);
            sr += vec3(0.55, 0.16, 0.9) * aaCurse * pu * 0.8;
            sd += vec3(1.1, 0.30, 1.9) * aaVein * pu;
          }
          if (aaWet > 0.001) {            // water sheen on the top surfaces, bright running drips, blue rim
            sr += vec3(0.2, 0.55, 1.0) * aaWet * 0.22;
            sd += vec3(0.25, 0.55, 0.95) * aaDrip * (0.4 + 0.2 * aaInW);
          }
          if (aaChill > 0.001 || aaFrozen > 0.001) {   // the frost front glows, frost and ice sparkle; ice glows from inside
            float h = aaHt + (aaFn - 0.5) * 0.3;
            float edge = aaChill * (smoothstep(aaFront - 0.07, aaFront - 0.01, h) - smoothstep(aaFront - 0.01, aaFront + 0.05, h));
            float spk = pow(aaNoise3(aaQ * 14.0 + floor(uTime * 5.0) * 0.37), 6.0) * 8.0;
            sr += vec3(0.68, 0.88, 1.0) * max(aaChill * 0.55, aaFrozen * 1.0);
            sd += vec3(0.6, 0.9, 1.3) * (edge * 0.9 + aaFrost * spk * 0.35) + vec3(0.3, 0.6, 1.0) * aaFrozen * (0.14 + 0.5 * aaFacet * aaFacet + spk * 0.2);
          }
          sr /= max(1.0, max(sr.r, max(sr.g, sr.b)) / 1.3);
          sd /= max(1.0, max(sd.r, max(sd.g, sd.b)) / 2.6);
          rad += (sr * (fr * 1.3 + fr * fr * 0.6) + sd) * (1.0 - 0.65 * aaVeil);   // the blind hood swallows status glow
          // blind: thin violet seam along the veil's lower edge
          rad += vec3(0.38, 0.12, 0.62) * aaBlind * (smoothstep(aaVeilEdge - 0.06, aaVeilEdge - 0.01, aaHt) - smoothstep(aaVeilEdge - 0.01, aaVeilEdge + 0.04, aaHt)) * 0.9;
          rad += vec3(1.6, 0.83, 0.055) * aaPus * (0.88 + 0.38 * sin(uTime * 4.2 + aaPh * 40.0));
          // ---- fusion statuses (restrained: small bright edges / marks; the albedo carries the read). Summed into fe and
          // capped, so a stack of them stays a few marks instead of a glowing body
          vec3 fe = vec3(0.0);
          // black flame: violet-white edges on the black tongues + a dim violet under-glow — the spell's main feedback
          float aaBFe = aaBFg * (smoothstep(0.375, 0.405, aaBFx) - smoothstep(0.415, 0.445, aaBFx));
          fe += vec3(0.80, 0.48, 1.6) * aaBFe * (0.9 + 0.5 * aaBF) + vec3(0.14, 0.02, 0.26) * aaBFm * 0.1 + vec3(0.40, 0.12, 0.75) * aaBFg * fr * 0.22;
          // stasis: faint glassy rim
          fe += vec3(0.55, 0.70, 0.90) * aaStasis * (fr * fr * 1.3 + fr * 0.25);
          // root / mud: a wet highlight on the mud's top edge
          fe += vec3(0.22, 0.16, 0.08) * aaRoot * (smoothstep(aaRootTop - 0.05, aaRootTop - 0.01, aaHt) - smoothstep(aaRootTop - 0.01, aaRootTop + 0.01, aaHt)) * fr;
          // corrode: faint sickly glow on the eroded rims
          fe += vec3(0.30, 0.50, 0.08) * (aaCorP - aaCorPit) * 0.35;
          // fear: cold pale rim
          fe += vec3(0.55, 0.62, 0.75) * aaFear * fr * 0.5;
          // irradiate: twinkling gold-green speckles
          {
            vec3 sc = vObj * (6.0 * uDim.z); vec3 cl = floor(sc);
            float ph = fract(sin(dot(cl, vec3(41.3, 17.9, 63.1)) + vSeed * 5.3) * 43758.5453);
            vec3 jt = vec3(fract(ph * 5.7), fract(ph * 11.3), fract(ph * 23.9)) * 0.4 + 0.3;
            float dt = (1.0 - smoothstep(0.1, 0.17, length(fract(sc) - jt))) * step(ph, 0.5);
            float tw = 0.5 + 0.5 * sin(uTime * (1.0 - aaStasis) * 6.0 + ph * 50.0);
            fe += vec3(1.1, 1.3, 0.25) * aaIrr * dt * (0.25 + 0.75 * tw * tw) * 1.8 + vec3(0.30, 0.40, 0.06) * aaIrr * fr * 0.5;
          }
          // dazzle: a white-gold glint on the top of the head
          {
            // the highest part of the model (head top / crest tip) flares, with a twinkle
            float cap = smoothstep(0.9, 0.985, aaHt);
            fe += vec3(1.6, 1.4, 0.85) * aaDaz * cap * (0.6 + 0.4 * sin(uTime * 7.0 + vSeed * 30.0)) * 2.2
              + vec3(0.9, 0.8, 0.45) * aaDaz * smoothstep(0.6, 0.85, aaHt) * fr * 0.5;
          }
          // hex: a slowly turning violet sigil (ring + five spokes) on the head
          fe += vec3(0.80, 0.32, 1.30) * aaHexM * 2.2;
          rad += fe / max(1.0, max(fe.r, max(fe.g, fe.b)) / 1.8);
          // elite: crimson-gold aura rim (a touch stronger on a frozen body so it survives the pale ice; slightly muted under
          // the blind veil but never removed)
          rad += vec3(1.8, 0.5, 0.25) * step(0.5, vFx.w) * fr * (0.9 + 0.3 * sin(uTime * 2.3)) * (1.0 + 0.5 * vFx.z) * (1.0 - 0.35 * aaVeil);
          // hit flash: warm-white rim + a faint lift (the albedo lift is in map_fragment). iFx.x is a short render-side
          // pulse (≈0.12 s) with a refractory period, so rapid hits blink instead of holding the pack white
          rad += vec3(1.0, 0.93, 0.84) * vFx.x * (0.03 + fr * 0.75);
          // reaction glow (vfx/spells/reactions.ts): every enemy a reaction went through glows in its colour for ~1.4 s
          rad += vReact * (0.2 + fr * 1.4);
          // death dissolve edge burns in the colour of the killing element
          if (aaDis > 0.001) { float edge = smoothstep(aaDis * 1.15 + 0.1, aaDis * 1.15 - 0.06, aaDn); rad += vITint.rgb * edge * 7.0; }
          totalEmissiveRadiance = rad;
        }`)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = aaFog(gl_FragColor.rgb, vAAWorldPos);');
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return m;
}

function depthMaterial(u: Record<string, THREE.IUniform>): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.customProgramCacheKey = () => 'aaEnemyDepth';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uTime: GU.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ANIM_PARS}`)
      .replace('#include <begin_vertex>', `vec3 aaP = position; vec3 aaN = normal; aaAnimate(aaP, aaN); vec3 transformed = aaP; if (iFx.y > 0.5) transformed *= 0.0;`);
  };
  return m;
}

type Detail = 'very-low' | 'low';
type Simplifier = typeof import('meshoptimizer/simplifier').MeshoptSimplifier;

// 서로 다른 관절이나 재질을 합치지 않도록 원본 메시별로 인덱스만 줄인다.
function reducedIndices(tool: Simplifier, full: Uint32Array, ends: number[], pos: Float32Array, detail: Detail): Uint32Array {
  const small = detail === 'very-low';
  const out = new Uint32Array(full.length);
  let start = 0, count = 0;
  for (const end of ends) {
    const src = full.subarray(start, end);
    const target = Math.max(36, 3 * Math.floor(src.length * (small ? 0.25 : 0.45) / 3));
    const reduced = target < src.length
      ? tool.simplify(src, pos, 3, target, small ? 0.035 : 0.018, ['Permissive', 'Sparse'])[0] : src;
    const keep = reduced.length >= 12 ? reduced : src;
    out.set(keep, count);
    count += keep.length; start = end;
  }
  return out.slice(0, count);
}

interface TypeRender {
  lod?: { standard: THREE.Material; light: THREE.Material; ends: number[]; full: Uint32Array; cache: Partial<Record<Detail, Uint32Array>> };
  id: string; visScale: number; mesh: THREE.InstancedMesh; capacity: number; count: number;
  iAnim: THREE.InstancedBufferAttribute; iFx: THREE.InstancedBufferAttribute; iStatus: THREE.InstancedBufferAttribute; iStatus2: THREE.InstancedBufferAttribute; iTint: THREE.InstancedBufferAttribute;
  hover: number;
  /** model-space height (yMax - yMin), for sinking a model fully below the ground */
  height: number;
}

export const ENEMY_PACKS = ['enemies', 'enemies2'];
/** Reaction glow, written by the VFX layer (vfx/spells/reactions.ts) per enemy id (& 8191): `t` = VFX time the glow
 *  starts, `col` = palette index; `now` = current VFX time (set by VfxSystem.update). Presentation only. */
export const REACT_COLS = 24;
export const REACT_GLOW = { t: new Float32Array(8192).fill(-1e9), col: new Uint8Array(8192), now: 0,
  palette: Array.from({ length: REACT_COLS }, () => new THREE.Vector3(1, 1, 1)) };
const reactGlowAt = (k: number): number => {
  const a = REACT_GLOW.now - REACT_GLOW.t[k];
  return a < 0 || a > 1.8 ? 0 : a < 0.4 ? 1 : 1 - (a - 0.4) / 1.4;   // hold, so the struck body still reads a beat later
};
/** Visual size multiplier applied to a model's native size (pack 1 was modelled small; pack 2 at gameplay size). */
const VIS: Record<string, number> = { shardling: 1.3, dartling: 1.2, geode: 1.2, splitter: 1.25, splitterling: 1.6, wisp: 1.0, ringOrb: 1.0, sentinel: 0.62, warden: 1.25, shatteredGuardian: 1.5 };
const BIG = new Set(['sentinel', 'warden', 'shatteredGuardian']);
const REACT_UNIFORM = { value: REACT_GLOW.palette };

// Hit flash: the sim sets hitFlash = 1 on every hit and decays it slowly, so under rapid hits it never falls. The renderer
// turns each NEW hit into a short pulse (FLASH_LEN) and ignores hits during FLASH_GAP after a pulse started, so a pack
// under fire blinks instead of staying lit.
const FLASH_MASK = 8191, FLASH_LEN = 0.12, FLASH_GAP = 0.3;
/** Sunk (sinkhole): drop into the ground over SINK_TIME s, hidden while fully under, rise back as the sim value fades. */
const SINK_TIME = 0.2;
/** 0..1 → 8-bit integer; three of them packed into one float (exact in fp32: < 2^24) */
const q8 = (v: number | undefined): number => (v === undefined || !(v > 0) ? 0 : v >= 1 ? 255 : Math.round(v * 255));
const pack3 = (a: number | undefined, b: number | undefined, c: number | undefined): number => q8(a) * 65536 + q8(b) * 256 + q8(c);

export interface EnemyVisualInfo { id: string; radius: number; height: number; hover: number; }

export class EnemyRenderer {
  // 표시 위치에만 짧게 반동을 준다. 이동과 충돌 판정에는 영향을 주지 않는다.
  private recoilData=new Float32Array((FLASH_MASK+1)*4);
  resetHits(){this.recoilData.fill(0);}
  recoil(id:number,dx:number,dz:number,damage:number){
    const index=(id&FLASH_MASK)*4, r=this.recoilData, mag=Math.hypot(dx,dz);
    if(mag<.01 || damage<=0)return;
    const q=Math.min(.26,.034+.012*Math.sqrt(damage))/mag;
    r[index]=id;r[index+1]=dx*q;r[index+2]=dz*q;r[index+3]=performance.now()*.001;
  }
  readonly group = new THREE.Group();
  readonly info = new Map<string, EnemyVisualInfo>();
  private types: (TypeRender | null)[] = [];
  private detail?: Detail;
  private simplifier?: Simplifier;
  private requested = false;
  private frustum = new THREE.Frustum();
  private viewProjection = new THREE.Matrix4();
  private bounds = new THREE.Sphere();
  private deathColors = ELEMENT_IDS.map((e) => new THREE.Color(ELEMENTS[e].core));
  /** render-side hit flash per enemy id (& FLASH_MASK): last seen sim hitFlash, and when the current flash pulse started */
  private flashSeen = new Float32Array(FLASH_MASK + 1);
  private flashStart = new Float32Array(FLASH_MASK + 1).fill(-1e4);
  /** per enemy id: render-side sink progress 0..1 (sunk enemies drop below the ground over SINK_TIME, then are hidden) */
  private sinkVis = new Float32Array(FLASH_MASK + 1);
  /** per enemy id: animation phase / attack pose held while in stasis */
  private heldAnim = new Float32Array(FLASH_MASK + 1);
  private heldAtk = new Float32Array(FLASH_MASK + 1);
  private lastSync = -1;
  /** mutation bit → tint colour (rgb) + amount; set by the game from data */
  mutationTint: (mutation: number) => [number, number, number, number] | null = () => null;

  /**
   * @param types enemy type index → { model id, collision radius at scale 1 } (same order as the sim's ENEMY_TYPES)
   * Convention: instance y = ground + the type's hover height; hovering models are re-centred so their body sits at y.
   */
  constructor(assets: Assets, types: Array<{ model: string; radius: number }>, capacityPerType = 640, packs: string[] = ENEMY_PACKS) {
    const defs = new Map<string, any>(); const roots = new Map<string, THREE.Object3D>();
    for (const pack of packs) {
      const gltf = assets.gltf.get(pack); const manifest = assets.manifests.get(pack);
      if (!gltf || !manifest) continue;
      gltf.scene.updateMatrixWorld(true);
      for (const e of manifest.enemies) { const r = gltf.scene.getObjectByName(e.id); if (r) { defs.set(e.id, e); roots.set(e.id, r); } }
    }
    if (!defs.size) { console.warn('[enemies] no enemy pack loaded'); return; }
    types.forEach((ty, typeIndex) => {
      const id = defs.has(ty.model) ? ty.model : 'shardling';
      const def = defs.get(id); const root = roots.get(id);
      if (!def || !root) { this.types[typeIndex] = null; return; }
      const hoverShift: number = def.hover || 0;
      this.info.set(id, { id, radius: def.radius, height: def.height, hover: def.hover });
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const ends: number[] = [];
      const pos: number[] = [], nor: number[] = [], part: number[] = [], tint: number[] = [], surf: number[] = [], emis: number[] = [], idx: number[] = [];
      const uPivot: THREE.Vector3[] = [], uAxis: THREE.Vector3[] = [], uMotion: THREE.Vector4[] = [], uAtkAxis: THREE.Vector3[] = [], uAtk: THREE.Vector2[] = [];
      for (let k = 0; k < MAX_PARTS; k++) { uPivot.push(new THREE.Vector3()); uAxis.push(new THREE.Vector3(0, 1, 0)); uMotion.push(new THREE.Vector4()); uAtkAxis.push(new THREE.Vector3(0, 1, 0)); uAtk.push(new THREE.Vector2()); }
      const b2t = (a: number[]) => new THREE.Vector3(a[0], a[2], -a[1]);   // Blender axis → three
      const v = new THREE.Vector3(), nrmM = new THREE.Matrix3(), m4 = new THREE.Matrix4();
      def.parts.slice(0, MAX_PARTS).forEach((pd: any, pi: number) => {
        const node = root.children.find((c) => c.name === pd.name) ?? root.children.find((c) => c.name.replace(/[^A-Za-z0-9_]/g, '') === String(pd.name).replace(/[^A-Za-z0-9_]/g, ''));
        if (!node) { console.warn('[enemies] part missing', id, pd.name); return; }
        uPivot[pi].setFromMatrixPosition(m4.multiplyMatrices(inv, node.matrixWorld)); uPivot[pi].y -= hoverShift;
        uAxis[pi].copy(b2t(pd.axis ?? [0, 0, 1])).normalize();
        uMotion[pi].set(MOTION[pd.motion] ?? 0, pd.amp ?? 0, pd.speed ?? 1, pd.phase ?? 0);
        if (pd.attack) { uAtkAxis[pi].copy(b2t(pd.attack.axis ?? [0, 0, 1])).normalize(); uAtk[pi].set(ATTACK[pd.attack.motion] ?? 0, pd.attack.amp ?? 0); }
        node.traverse((o) => {
          const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
          const g = mesh.geometry; const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const sf = SURF[mat?.name ?? ''] ?? SURF.M_StoneDark;
          m4.multiplyMatrices(inv, mesh.matrixWorld); nrmM.getNormalMatrix(m4);
          const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('aaColor') ?? g.getAttribute('color');
          const base = pos.length / 3;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(m4); pos.push(v.x, v.y - hoverShift, v.z);
            v.fromBufferAttribute(n, i).applyMatrix3(nrmM).normalize(); nor.push(v.x, v.y, v.z);
            // 네 번째 색 채널을 활용해 기존 16개 버텍스 속성 이내에서 마모 마스크를 전달한다.
            part.push(pi); tint.push(...sf.tint, c?.getY(i) ?? 0); emis.push(...sf.emis);
            const ao = c ? Math.pow(Math.max(0, c.getX(i)), 1 / 2.2) : 1;
            surf.push(sf.rough, sf.metal, sf.mode, 0.35 + 0.65 * ao);
          }
          const ix = g.getIndex();
          if (ix) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(base + i);
          ends.push(idx.length);
        });
      });
      let yMin = Infinity, yMax = -Infinity, rMax = 0;
      for (let q = 0; q < pos.length; q += 3) {
        const y = pos[q + 1]; if (y < yMin) yMin = y; if (y > yMax) yMax = y;
        const r = Math.hypot(pos[q], pos[q + 2]); if (r > rMax) rMax = r;
      }
      if (!(yMax > yMin)) { yMin = 0; yMax = 1; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1)); geo.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 4));
      geo.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 4)); geo.setAttribute('aEmis', new THREE.Float32BufferAttribute(emis, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
      geo.setIndex(idx);
      const cap = BIG.has(id) ? 24 : capacityPerType;
      const mk = (size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
      const tr: TypeRender = { id, capacity: cap, count: 0, iAnim: mk(4), iFx: mk(4), iStatus: mk(4), iStatus2: mk(4), iTint: mk(4), hover: def.hover, height: Math.max(0.01, yMax - yMin), visScale: (VIS[id] ?? 1) / Math.max(0.05, ty.radius), mesh: null as unknown as THREE.InstancedMesh };
      geo.setAttribute('iAnim', tr.iAnim); geo.setAttribute('iFx', tr.iFx); geo.setAttribute('iStatus', tr.iStatus); geo.setAttribute('iStatus2', tr.iStatus2); geo.setAttribute('iTint', tr.iTint);
      // uDim: model-space height range (x min, y max, z 1/height) and w = 1 / widest xz radius (head-top marks)
      const hInv = 1 / Math.max(0.01, yMax - yMin);
      const u = { uReactCol: REACT_UNIFORM, uPivot: { value: uPivot }, uAxis: { value: uAxis }, uMotion: { value: uMotion }, uAtkAxis: { value: uAtkAxis }, uAtk: { value: uAtk },
        uDim: { value: new THREE.Vector4(yMin, yMax, hInv, 1 / Math.max(0.05, rMax)) } };
      const material = enemyMaterial(u, id);
      // uniforms differ per type → each type needs its own program-independent uniform set; three shares the program (same cache key) and uploads per-material values
      const mesh = new THREE.InstancedMesh(geo, material, cap);
      mesh.customDepthMaterial = depthMaterial(u);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.name = 'enemy:' + id;
      tr.mesh = mesh; this.types[typeIndex] = tr; this.group.add(mesh);
      if (id !== 'warden' && id !== 'shatteredGuardian') {
        tr.lod = { standard: material, light: lightEnemyMaterial(u), ends, full: new Uint32Array(idx), cache: {} };
      }
    });
  }

  setDetail(detail?: Detail): void {
    if (this.detail === detail) return;
    this.detail = detail;
    this.applyDetail();
    if (!detail || this.requested) return;
    this.requested = true;
    void import('meshoptimizer/simplifier').then(async ({ MeshoptSimplifier: tool }) => {
      if (!tool.supported) return;
      await tool.ready;
      this.simplifier = tool;
      if (this.detail) this.applyDetail();
    }).catch(err => console.warn('몬스터 경량 모델 준비 실패, 원본 형상 사용', err));
  }

  private applyDetail(): void {
    const d = this.detail;
    for (const t of this.types) {
      if (!t?.lod) continue;
      const lod = t.lod, geo = t.mesh.geometry;
      t.mesh.material = d ? lod.light : lod.standard;
      if (!this.simplifier) continue;
      const indices = d ? lod.cache[d] ??= reducedIndices(this.simplifier, lod.full, lod.ends,
        geo.getAttribute('position').array as Float32Array, d) : lod.full;
      const index = geo.getIndex()!;
      index.array.set(indices);
      index.needsUpdate = true;
      geo.setDrawRange(0, indices.length);
    }
  }

  /** Copy the sim's SoA state into instance buffers. Call once per rendered frame. */
  sync(e: EnemyStore, customBoss=false, camera?: THREE.Camera): void {
    const cull = this.detail && camera;
    if (cull) this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(cull.projectionMatrix, cull.matrixWorldInverse));
    for (const t of this.types) if (t) t.count = 0;
    const now = performance.now() * 0.001;
    const fdt = this.lastSync < 0 ? 0 : Math.min(0.1, now - this.lastSync); this.lastSync = now;
    const seen = this.flashSeen, start = this.flashStart, spore = e.spore, blind = e.blind;
    const sinkV = this.sinkVis, hAnim = this.heldAnim, hAtk = this.heldAtk;
    const sunk = e.sunk, stasis = e.stasis, bf = e.blackFlame, hex = e.hex, root = e.root, fear = e.fear, corr = e.corrode, irr = e.irradiate, daz = e.dazzle, inn = e.innate, ward = e.ward;
    for (let i = 0; i < e.count; i++) {
      if(customBoss && e.elite[i]===3) continue;
      const t = this.types[e.type[i]]; if (!t || t.count >= t.capacity) continue;
      const fk = e.id[i] & FLASH_MASK;
      // sunk: the sim value jumps to 1 when the enemy falls in and fades to 0 over its last 0.2 s; the renderer moves toward
      // it at most 1 / SINK_TIME per second, so the drop takes ~0.2 s and the pop back up is never instant
      const sTarget = sunk ? sunk[i] : 0, sv0 = sinkV[fk], sStep = fdt / SINK_TIME;
      const pit = sTarget > sv0 ? Math.min(sTarget, sv0 + sStep) : Math.max(sTarget, sv0 - sStep);
      sinkV[fk] = pit;
      const sv = Math.max(pit, e.graveDepth?.[i] ?? 0);
      if (cull && t.lod) {
        this.bounds.center.set(e.x[i], e.y[i], e.z[i]);
        this.bounds.radius = 2.5 + (t.height + 1.4) * Math.max(e.radius[i] * t.visScale, e.scale[i]);
        if (!this.frustum.intersectsSphere(this.bounds)) continue;
      }
      const k = t.count++;
      const im = t.mesh.instanceMatrix.array as Float32Array; const o = k * 16;
      // fully under → zero scale (hidden, casts no shadow); fear → a fast small shake on the CPU (shadow follows)
      const hide = sv > 0.97;
      const yaw = e.yaw[i], s = hide ? 0 : e.radius[i] > 0 ? e.radius[i] * t.visScale : e.scale[i], c = Math.cos(yaw) * s, sn = Math.sin(yaw) * s;
      const fr = fear ? fear[i] : 0, shake = fr > 0 ? fr * 0.05 * Math.max(0.6, s) : 0;
      im[o] = c; im[o + 1] = 0; im[o + 2] = -sn; im[o + 3] = 0;
      im[o + 4] = 0; im[o + 5] = s; im[o + 6] = 0; im[o + 7] = 0;
      im[o + 8] = sn; im[o + 9] = 0; im[o + 10] = c; im[o + 11] = 0;
      im[o + 12] = e.x[i] + (shake ? shake * Math.sin(now * 53 + fk * 1.7) : 0); im[o + 13] = e.y[i];
      im[o + 14] = e.z[i] + (shake ? shake * Math.sin(now * 61 + fk * 2.3) : 0); im[o + 15] = 1;
      const ri=fk*4, recoil=this.recoilData;
      if(e.elite[i]<3 && recoil[ri]===e.id[i]){
        const v=(now-recoil[ri+3])/.165;
        if(v>=0&&v<1) {
          const ease=Math.sin(Math.sqrt(v)*Math.PI)*(e.elite[i]?.42:1);
          im[o+12]+=recoil[ri+1]*ease; im[o+14]+=recoil[ri+2]*ease;
        }
      }
      const a = k * 4;
      const speed = Math.hypot(e.vx[i], e.vz[i]);
      const st = e.state[i], stT = e.stateTime[i];
      const dying = st === 2, spawning = st === 0;
      const ia = t.iAnim.array as Float32Array;
      // stasis: hold the animation phase and attack pose (completely still); otherwise keep tracking them
      const stz = stasis ? stasis[i] : 0;
      if (stz <= 0.01) { hAnim[fk] = e.anim[i]; hAtk[fk] = e.attack[i]; }
      ia[a] = hAnim[fk]; ia[a + 1] = stz > 0.01 ? 0.15 : Math.min(1.5, speed / 2.5 + 0.1); ia[a + 2] = hAtk[fk]; ia[a + 3] = (e.id[i] * 0.6180339887) % 1;
      const hf = e.hitFlash[i];
      if (hf > seen[fk] + 0.05 && now - start[fk] > FLASH_GAP) start[fk] = now;
      seen[fk] = hf;
      const fAge = now - start[fk], flash = fAge < FLASH_LEN ? 1 - fAge / FLASH_LEN : 0;
      const fx = t.iFx.array as Float32Array;
      // packed: z = elite * 4 + frozen; w = irradiate | dazzle as 8-bit | low byte innate (0..3) + 4 if warded
      const rg = dying ? 0 : reactGlowAt(fk);
      fx[a] = (dying ? 0 : Math.min(0.999, flash * flash)) + 2 * Math.round(rg * 63); fx[a + 2] = e.elite[i] * 4 + Math.min(1, e.frozen[i]);
      fx[a + 3] = dying ? 0 : pack3(irr?.[i], daz?.[i], 0) + (inn ? inn[i] & 3 : 0) + (ward && ward[i] > 0 ? 4 : 0);   // low byte: innate | warded
      fx[a + 1] = dying ? Math.min(1, stT / 0.7) : -(blind ? blind[i] : 0);     // packed: dissolve > 0, blind as < 0
      const s1 = t.iStatus.array as Float32Array, s2 = t.iStatus2.array as Float32Array;
      s1[a] = e.burn[i]; s1[a + 1] = e.shock[i]; s1[a + 2] = e.poison[i]; s1[a + 3] = e.curse[i];
      s2[a] = e.wet[i]; s2[a + 1] = e.chill[i];
      s2[a + 2] = e.airborne[i] * 1.4 - (spawning ? Math.max(0, 1 - stT / 0.5) * 1.6 : 0)   // packed vertical offset (model units)
        - sv * (t.height * 1.1 + 1.6 / Math.max(0.05, s || 1));                       // sinking: below the ground incl. hover
      s2[a + 3] = spore && !dying ? spore[i] : 0;
      // iTint packed: x = 8-bit rgb (death / mutation colour, 0..1), y = amount, z = stasis | blackFlame | hex, w = root | fear | corrode
      const ti = t.iTint.array as Float32Array;
      if (dying) {
        // the dissolve edge tells the status the enemy died in (frozen → ice, shocked → lightning, burning → fire,
        // poisoned → poison, cursed → dark), else the killing element — matches the VFX death burst (vfx/spells/deaths.ts)
        const de = e.frozen[i] > 0.02 ? 2 : e.shock[i] > 0.05 ? 3 : e.burn[i] > 0.05 ? 0 : e.poison[i] > 0.05 ? 4 : e.curse[i] > 0.05 ? 8 : e.deathElement[i] % 10;
        const dc = this.deathColors[de]; ti[a] = pack3(dc.r, dc.g, dc.b); ti[a + 1] = 0; ti[a + 2] = 0; ti[a + 3] = 0; }
      else {
        const mt = e.mutation[i] ? this.mutationTint(e.mutation[i]) : null;
        const rc = rg > 0 ? 2 * REACT_GLOW.col[fk] : 0;
        if (mt) { ti[a] = pack3(mt[0], mt[1], mt[2]); ti[a + 1] = Math.min(0.999, mt[3]) + rc; } else { ti[a] = 16777215; ti[a + 1] = rc; }
        ti[a + 2] = pack3(stz, bf?.[i], hex?.[i]); ti[a + 3] = pack3(root?.[i], fr, corr?.[i]);
      }
    }
    for (const t of this.types) {
      if (!t) continue;
      t.mesh.count = t.count;
      if (t.count) { t.mesh.instanceMatrix.needsUpdate = true; t.iAnim.needsUpdate = true; t.iFx.needsUpdate = true; t.iStatus.needsUpdate = true; t.iStatus2.needsUpdate = true; t.iTint.needsUpdate = true; }
    }
  }
}
