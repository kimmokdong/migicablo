// Mesh FX layer: pooled meshes with ONE flexible "FX surface" shader (all instances share a single GPU program per
// blend mode). Two scrolling noise layers (independent scale/speed/channel), UV twist (spiral scroll on vortex UVs),
// UV distortion, soft alpha erosion with a hot burn edge, fresnel rim/centre fades, v-gradient mask, ramp colour,
// optional vertex displacement along the normal. Presets are plain constant objects → no allocation per spawn.
import * as THREE from 'three';
import { VU } from './textures';
import { VFX_COMMON } from './glsl';

/** Noise channel names: tNoise R/G/B/A = perlin fBm / worley / ridged / smooth value; tNoise2 R/G/B/A = vertical
 *  flame streaks / swirly fBm / cracks / caustics. */
export type Chan = 'perlin' | 'worley' | 'ridged' | 'value' | 'streaks' | 'swirl' | 'cracks' | 'caustics';
const CH: Record<Chan, [number, number]> = {
  perlin: [0, 0], worley: [0, 1], ridged: [0, 2], value: [0, 3], streaks: [1, 0], swirl: [1, 1], cracks: [1, 2], caustics: [1, 3],
};

export interface SurfacePreset {
  ramp: number; rampLo?: number; rampHi?: number; rampGain?: number;   // ramp row + coordinate range + heat gain
  intensity?: number; alpha?: number;
  noiseA?: readonly [number, number, number, number];   // scaleU, scaleV, speedU, speedV
  chanA?: Chan;
  noiseB?: readonly [number, number, number, number];
  chanB?: Chan;
  mix?: number;                                         // 0 = noise A only, 1 = A × B (more contrast)
  twist?: number;                                       // u += v·twist (spiral)
  distort?: number;                                     // B distorts A's UVs
  erode?: readonly [number, number, number, number];    // threshold, softness, edge width, edge ramp boost
  fresnel?: readonly [number, number, number, number];  // power, rim brightness boost, rim alpha fade, centre alpha fade
  maskV?: readonly [number, number, number, number];    // alpha × smoothstep(a,b,v) × (1 − smoothstep(c,d,v))
  tint?: readonly [number, number, number];
  solid?: number; // 입체 표면의 반사광 세기. 생략하면 기존 발광 이펙트.
  displace?: readonly [number, number, number];         // amp (m, object space), noise scale, scroll speed
  surf?: boolean; // 물결의 마루와 거품을 같은 위상으로 흔든다.
  filament?: readonly [number, number, number, number]; // 끝쪽 색과 초당 이동 주기
  side?: 'double' | 'front' | 'back';
  dark?: number;                                        // alpha pool: occlusion strength (1 = opaque where a = 1)
  heatV?: readonly [number, number];                    // heat × mix(bottom, top, v): hot base, cooler top
  sway?: readonly [number, number, number, number];     // object-space bend: leanX·v², leanZ·v², wobble amp, wobble freq (per v)
}

const VERT = /* glsl */ `
${VFX_COMMON}
uniform vec4 uDisplace; uniform vec4 uSway; uniform float uSeed; uniform float uSolid;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec3 p = position;
  if (uDisplace.x != 0.0) {
    float n = texture2D(tNoise, uv * uDisplace.y + vec2(uSeed, -uVfxTime * uDisplace.z)).r - 0.5;
    p += normal * n * uDisplace.x;
  }
  if (uDisplace.w > 0.5) {
    float crest = smoothstep(0.24,0.54,uv.y) * (1.0-smoothstep(0.63,0.91,uv.y)) * position.y;
    float breakPhase = sin(17.0*uv.x - uVfxTime*4.8) + 0.46*sin(41.0*uv.x + uVfxTime*6.0);
    p.y += 0.095*crest*breakPhase;
    p.z += 0.057*crest*sin(17.0*uv.x - uVfxTime*4.8 + 1.57);
  }
  if (uSway.x != 0.0 || uSway.y != 0.0 || uSway.z != 0.0) {
    float h = uv.y;
    p.x += uSway.x * h * h + uSway.z * h * sin(h * uSway.w * 6.2832 - uVfxTime * 2.1 + uSeed);
    p.z += uSway.y * h * h + uSway.z * h * cos(h * uSway.w * 6.2832 - uVfxTime * 1.7 + uSeed * 1.3);
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vN = uSolid >= 0.0 ? normalize((normalMatrix * normal) * mat3(viewMatrix)) : normalize(mat3(modelMatrix) * normal);
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FRAG = /* glsl */ `
${VFX_COMMON}
uniform vec4 uRamp; uniform float uIntensity, uAlpha, uTwist, uDistort, uSeed, uMix, uDark; uniform float uSolid;
uniform vec4 uDisplace;
uniform vec4 uFilament;
uniform vec4 uNoiseA, uNoiseB, uA1, uA2, uB1, uB2, uErode, uFresnel, uMaskV; uniform vec3 uTint; uniform vec2 uHeatV;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vec2 uv = vUv; uv.x += uv.y * uTwist;
  float t = uVfxTime;
#ifdef ADDITIVE
  if (uFilament.w != 0.0) {
    // 리본마다 위상을 분리하고, 가느다란 중심선 위로 두 번째 원소의 파동을 흘린다.
    float id = floor(uv.x), along = fract(uv.x), across = abs(2.0*uv.y - 1.0);
    float phase = 6.2831853*(1.37*along - t*uFilament.w + 0.382*id + uSeed);
    float pulse = pow(max(0.0,cos(phase)),5.0);
    float fw = clamp(fwidth(uv.y),0.005,0.45);
    float core = (1.0 - smoothstep(0.09,0.32+fw,across))*min(1.0,0.2/fw);
    float envelope = smoothstep(0.0,0.13,along)*(1.0-smoothstep(0.77,1.0,along));
    vec3 tone = mix(uTint,uFilament.rgb,smoothstep(0.16,0.95,along+0.17*sin(phase)));
    float power = (0.23*(1.0-across*across)+0.72*core)*(0.68+0.93*pulse);
    gl_FragColor = vec4(vfxHighlight(tone * (envelope*power*uAlpha)),0.0);
    return;
  }
#endif
  vec2 ub = uv * uNoiseB.xy + uNoiseB.zw * t + vec2(uSeed * 3.1, uSeed * 1.7);
  float nb = dot(texture2D(tNoise, ub), uB1) + dot(texture2D(tNoise2, ub), uB2);
  vec2 ua = uv * uNoiseA.xy + uNoiseA.zw * t + (nb - 0.5) * uDistort + vec2(uSeed * 7.3, uSeed * 2.9);
  float na = dot(texture2D(tNoise, ua), uA1) + dot(texture2D(tNoise2, ua), uA2);
  float n = clamp(mix(na, na * nb * 2.0, uMix), 0.0, 1.0);
  float v = vUv.y;
  float mv = smoothstep(uMaskV.x, uMaskV.y, v) * (1.0 - smoothstep(uMaskV.z, uMaskV.w, v));
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(clamp(f, 0.0, 1.0), uFresnel.x);
  float val = n * mv * mix(1.0, 1.0 - rim, uFresnel.z) * mix(1.0, rim, uFresnel.w);
  float feather = clamp(0.5 * fwidth(val), 0.001, 0.12);
  float a = smoothstep(uErode.x - feather, uErode.x + max(0.001, uErode.y) + feather, val);
  if (a * uAlpha < 0.003) discard;
  float edge = (1.0 - smoothstep(0.0, max(feather, uErode.z), val - uErode.x)) * a;
  float heat = clamp((val - uErode.x) * uRamp.w * mix(uHeatV.x, uHeatV.y, v), 0.0, 1.0);
  vec3 col = ramp(uRamp.x, mix(uRamp.y, uRamp.z, heat) + edge * uErode.w) * uTint * uIntensity * (1.0 + rim * uFresnel.y);
  if (uDisplace.w > 0.5) {
    float curl = 1.0-smoothstep(0.03,0.23,abs(v-0.57+0.16*(nb-0.5)));
    float lace = smoothstep(0.57,0.89,na+0.25*nb);
    col *= 0.84 + 0.24*curl + 0.23*rim;
    col += vec3(0.45,0.83,1.02) * (0.26*rim + 0.85*lace*curl);
    // 파도 뒷면에도 마루에서 아래로 늘어지는 거품의 결이 보이도록 한다.
    float foam = smoothstep(0.48,0.79,nb + 0.19*na) * smoothstep(0.19,0.51,v);
    col += vec3(0.37,0.63,0.74) * foam * (0.26+0.74*lace);
    a *= smoothstep(0.0,0.21,v);
  }
  if (uSolid >= 0.0) {
    vec3 N = normalize(vN), L = normalize(vec3(-0.63, 0.84, -0.48));
    float diffuse = max(0.0, dot(N,L));
    float spec = max(0.0, dot(N,normalize(L + normalize(vV))));
    col *= 0.39 + 0.84 * diffuse + 0.12 * N.y;
    col += vec3(0.68,0.86,1.0) * uSolid * pow(spec,22.0) * (0.5 + nb);
  }
#ifdef ADDITIVE
  gl_FragColor = vec4(vfxHighlight(col * a * uAlpha), 0.0);
#else
  gl_FragColor = vec4(col * a * uAlpha, a * uAlpha * uDark);
#endif
}
`;

function makeUniforms() {
  return {
    ...VU,
    uRamp: { value: new THREE.Vector4(0, 0.2, 0.95, 1.5) }, uIntensity: { value: 1 }, uAlpha: { value: 1 },
    uNoiseA: { value: new THREE.Vector4(2, 1, 0, -0.5) }, uNoiseB: { value: new THREE.Vector4(1, 1, 0, -0.2) },
    uA1: { value: new THREE.Vector4(1, 0, 0, 0) }, uA2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uB1: { value: new THREE.Vector4(1, 0, 0, 0) }, uB2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uMix: { value: 0.5 }, uTwist: { value: 0 }, uDistort: { value: 0.2 }, uSeed: { value: 0 },
    uErode: { value: new THREE.Vector4(0.3, 0.2, 0.08, 0.2) }, uFresnel: { value: new THREE.Vector4(2, 0, 0, 0) },
    uMaskV: { value: new THREE.Vector4(-1, 0, 1, 2) }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    uFilament: { value: new THREE.Vector4() },
    uDisplace: { value: new THREE.Vector4(0, 1, 0, 0) }, uDark: { value: 1 }, uSolid: { value: -1 },
    uHeatV: { value: new THREE.Vector2(1, 1) }, uSway: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
}
export type SurfaceUniforms = ReturnType<typeof makeUniforms>;

function setChan(dst1: THREE.Vector4, dst2: THREE.Vector4, c: Chan): void {
  const [tex, ch] = CH[c]; dst1.set(0, 0, 0, 0); dst2.set(0, 0, 0, 0);
  (tex === 0 ? dst1 : dst2).setComponent(ch, 1);
}

export class MeshFx {
  readonly mesh: THREE.Mesh;
  readonly u: SurfaceUniforms;
  readonly mat: THREE.ShaderMaterial;
  active = false; gen = 0;
  constructor(readonly pool: MeshFxPool, readonly additive: boolean) {
    this.u = makeUniforms();
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, defines: additive ? { ADDITIVE: '' } : {},
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(Geo_EMPTY, this.mat);
    this.mesh.frustumCulled = true;
    this.mesh.renderOrder = additive ? 31 : 21;
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = true;
  }
  /** Apply a preset (resets every surface parameter to preset-or-default). */
  apply(p: SurfacePreset): this {
    const u = this.u;
    u.uRamp.value.set(p.ramp, p.rampLo ?? 0.2, p.rampHi ?? 0.95, p.rampGain ?? 1.5);
    u.uIntensity.value = p.intensity ?? 1; u.uAlpha.value = p.alpha ?? 1;
    const a = p.noiseA ?? DEF_NA, b = p.noiseB ?? DEF_NB;
    u.uNoiseA.value.set(a[0], a[1], a[2], a[3]); u.uNoiseB.value.set(b[0], b[1], b[2], b[3]);
    setChan(u.uA1.value, u.uA2.value, p.chanA ?? 'perlin'); setChan(u.uB1.value, u.uB2.value, p.chanB ?? 'swirl');
    u.uMix.value = p.mix ?? 0.5; u.uTwist.value = p.twist ?? 0; u.uDistort.value = p.distort ?? 0.2;
    const e = p.erode ?? DEF_ER; u.uErode.value.set(e[0], e[1], e[2], e[3]);
    const f = p.fresnel ?? DEF_FR; u.uFresnel.value.set(f[0], f[1], f[2], f[3]);
    const m = p.maskV ?? DEF_MV; u.uMaskV.value.set(m[0], m[1], m[2], m[3]);
    const t = p.tint ?? DEF_TI; u.uTint.value.set(t[0], t[1], t[2]);
    const filament = p.filament;
    if (filament) u.uFilament.value.fromArray(filament);
    else u.uFilament.value.set(0,0,0,0);
    const d = p.displace ?? DEF_DI; u.uDisplace.value.set(d[0], d[1], d[2], p.surf ? 1 : 0);
    u.uDark.value = p.dark ?? 1; u.uSolid.value = p.solid ?? -1;
    this.mat.depthWrite = p.solid !== undefined && !this.additive;
    const hv = p.heatV ?? DEF_HV; u.uHeatV.value.set(hv[0], hv[1]);
    const sw = p.sway ?? DEF_SW; u.uSway.value.set(sw[0], sw[1], sw[2], sw[3]);
    this.mat.side = p.side === 'front' ? THREE.FrontSide : p.side === 'back' ? THREE.BackSide : THREE.DoubleSide;
    return this;
  }
  /** Erosion threshold shortcut (0 = fully visible … 1 = fully dissolved). */
  set erode(v: number) { this.u.uErode.value.x = v; }
  get erode(): number { return this.u.uErode.value.x; }
  set intensity(v: number) { this.u.uIntensity.value = v; }
  set alpha(v: number) {
    this.u.uAlpha.value = v;
    if (this.u.uSolid.value >= 0) this.mat.depthWrite = !this.additive && v > 0.95;
  }
  set seed(v: number) { this.u.uSeed.value = v; }
  release(): void { this.pool.free(this); }
}
const Geo_EMPTY = new THREE.BufferGeometry();
const DEF_NA = [2, 1, 0, -0.5] as const, DEF_NB = [1, 1, 0, -0.2] as const, DEF_ER = [0.3, 0.2, 0.08, 0.2] as const;
const DEF_HV = [1, 1] as const, DEF_SW = [0, 0, 0, 1] as const;
const DEF_FR = [2, 0, 0, 0] as const, DEF_MV = [-1, 0, 1, 2] as const, DEF_TI = [1, 1, 1] as const, DEF_DI = [0, 1, 0] as const;

export class MeshFxPool {
  readonly group = new THREE.Group();
  private free_: { add: MeshFx[]; alpha: MeshFx[] } = { add: [], alpha: [] };
  used = 0; total = 0;
  /** soft cap on live meshes (each is a draw call); used / budget feeds the budget manager */
  budget = 160;
  /** inert mesh handed out when the budget refuses an optional (priority ≥ 2) mesh layer */
  readonly nullFx: MeshFx;
  constructor() { this.group.name = 'vfx.meshes'; this.nullFx = new MeshFx(this, true); }
  /** Get a pooled mesh with geometry `geo`. Caller positions/scales `fx.mesh` and applies a preset. */
  acquire(geo: THREE.BufferGeometry, blend: 'add' | 'alpha' = 'add'): MeshFx {
    const list = this.free_[blend];
    let fx = list.pop();
    if (!fx) { fx = new MeshFx(this, blend === 'add'); this.group.add(fx.mesh); this.total++; }
    fx.mesh.geometry = geo; fx.mesh.visible = true; fx.active = true; fx.gen++;
    fx.mesh.position.set(0, 0, 0); fx.mesh.rotation.set(0, 0, 0); fx.mesh.scale.set(1, 1, 1);
    this.used++;
    return fx;
  }
  free(fx: MeshFx): void {
    if (!fx.active || fx === this.nullFx) return;
    fx.active = false; fx.mesh.visible = false; this.used--;
    this.free_[fx.additive ? 'add' : 'alpha'].push(fx);
  }
  /** Pre-create n meshes per blend so the program compiles at load, not on first cast. */
  prewarm(n: number): void {
    const tmp: MeshFx[] = [];
    for (let i = 0; i < n; i++) { tmp.push(this.acquire(Geo_EMPTY, 'add'), this.acquire(Geo_EMPTY, 'alpha')); }
    for (const f of tmp) f.release();
  }
}
