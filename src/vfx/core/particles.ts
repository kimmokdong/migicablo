// GPU particle layer: stateless instanced quads. The CPU writes a particle ONCE when it spawns (ring buffer); position,
// size, rotation, colour and fade are evaluated analytically in the vertex shader from the spawn parameters and the
// shared clock VU.uVfxTime. One draw call per pool (additive / premultiplied-alpha). Zero allocation per emit.
import * as THREE from 'three';
import { VU } from './textures';
import { VFX_COMMON } from './glsl';
import { VRng, rr, type Range } from './rng';
import type { Budget } from './budget';

export const enum Orient { Billboard = 0, Stretch = 1, Ground = 2, Upright = 3 }
const STRIDE = 40;

/** Declarative particle recipe. Define once at module level and reuse (no allocation per burst). */
export interface PSpec {
  blend?: 'add' | 'alpha';             // pool; 'alpha' = premultiplied (smoke, debris, dark wisps). default 'add'
  priority?: 0 | 1 | 2 | 3;            // budget class: 0 never thinned … 3 first to go. default 2
  life: Range;                         // seconds
  size: Range;                         // world metres (quad edge)
  sizeEnd?: Range;                     // end size as a multiplier of the start size (default 1)
  sizePow?: number;                    // size curve exponent over life (default 1 = linear)
  speed?: Range;                       // m/s along the emission direction of the shape
  vel?: readonly [number, number, number];   // constant extra velocity
  velJitter?: number;                  // random extra velocity (sphere, m/s)
  gravity?: number;                    // m/s² downward (negative = buoyant)
  accel?: readonly [number, number, number];
  drag?: number;                       // linear drag 1/s
  sprite: number | readonly number[];  // SPR cell or a group to pick from
  orient?: Orient; stretch?: number;   // Stretch: extra length per (m/s), in seconds
  rot?: Range; spin?: Range;           // radians, rad/s (rot default random)
  ramp: number;                        // RAMP row
  ramp0?: Range; ramp1?: Range;        // ramp coordinate at birth / death (default 0.95 → 0.35)
  rampTex?: number;                    // 0..1: how much sprite luminance darkens the ramp (hot core, darker rim). default 0.5
  intensity: Range;                    // HDR multiplier (see docs/VFX_GUIDE.md)
  tint?: readonly [number, number, number];
  alpha?: Range; additive?: number;    // alpha pool only: 0 = normal over, 1 = fully additive
  fadeIn?: number; fadeOut?: number;   // life fractions: fade in until fadeIn, fade out from fadeOut → 1
  turb?: Range; turbFreq?: number;     // smooth wander amplitude (m) and frequency (Hz-ish)
  ground?: boolean;                    // clamp to and fade at ground height (Emitter.groundY)
  delay?: Range;                       // spawn delay (s)
}

/** Mutable emission context reused by an effect: origin, inherited velocity, scale multipliers, ground height. */
export class Emitter {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;              // inherited velocity
  groundY = -1e4;
  size = 1; speed = 1; intensity = 1; alpha = 1; life = 1;
  ramp = -1;                           // override spec ramp row when >= 0
  at(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  reset(): this { this.vx = this.vy = this.vz = 0; this.size = this.speed = this.intensity = this.alpha = this.life = 1; this.ramp = -1; this.groundY = -1e4; return this; }
}

// ---------------------------------------------------------------------------------------------------------------
const VERT = /* glsl */ `
${VFX_COMMON}
attribute vec4 a0, a1, a2, a3, a4, a5, a6, a7, a8, a9;
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec2 vMotion;

vec3 simPos(float t) {
  vec3 p;
  float flags = a8.x;
  if (mod(floor(flags / 8.0), 2.0) > 0.5) {
    // orbit: centre a0.xz moving with a1.xz, height a0.y + a1.y t + ½ a2.y t², radius r0 + vr t, angular speed conserving r·ω
    float r0 = a7.x, vr = a7.w;
    float r = max(r0 + vr * t, 0.04);
    float th = abs(vr) > 1e-3 ? a7.y + a7.z * r0 / vr * log(r / max(r0, 0.04)) : a7.y + a7.z * t;
    p = vec3(a0.x + a1.x * t + cos(th) * r, a0.y + a1.y * t + 0.5 * a2.y * t * t, a0.z + a1.z * t + sin(th) * r);
  } else {
    float k = a2.w;
    if (k > 1e-4) { vec3 gk = a2.xyz / k; p = a0.xyz + gk * t + (a1.xyz - gk) * (1.0 - exp(-k * t)) / k; }
    else p = a0.xyz + a1.xyz * t + 0.5 * a2.xyz * t * t;
  }
  if (a6.x > 0.0) {
    vec3 q = vec3(a6.z * 61.7, a6.z * 17.3 + t * a6.y, a6.z * 33.1 + t * a6.y * 0.7);
    vec3 n = vec3(aaNoise3(q), aaNoise3(q + vec3(19.1, 7.3, 3.7)), aaNoise3(q + vec3(5.3, 31.7, 13.1))) - 0.5;
    p += n * 2.0 * a6.x * min(t * 3.0, 1.0);
  }
  return p;
}

void main() {
  float age = uVfxTime - a0.w, life = a1.w;
  if (age < 0.0 || age >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float t01 = age / life;
  float flags = a8.x;
  float orient = mod(flags, 4.0);
  bool grounded = mod(floor(flags / 4.0), 2.0) > 0.5;
  vec2 c = position.xy;
  float sz = mix(a3.x, a3.y, pow(t01, a9.w));
  vec3 p = simPos(age);
  float below = 0.0;
  if (grounded) { below = a6.w - p.y; p.y = max(p.y, a6.w + 0.04); }
  float ang = a3.z + a3.w * age;
  vec4 mv; float wy = p.y;
  if (orient < 0.5) {
    vec2 rc = rot2(ang) * c * sz;
    vec3 w = p + camRightWS() * rc.x + camUpWS() * rc.y; wy = w.y;
    mv = viewMatrix * vec4(w, 1.0);
  } else if (orient < 1.5) {
    vec3 p2 = simPos(max(age - 0.035, 0.0));
    if (grounded) p2.y = max(p2.y, a6.w + 0.04);
    vec4 v0 = viewMatrix * vec4(p, 1.0), v1 = viewMatrix * vec4(p2, 1.0);
    vec2 d = v0.xy - v1.xy; float l = length(d);
    vec2 ax = l > 1e-5 ? d / l : vec2(1.0, 0.0);
    float L = sz * (1.0 + a5.w * l / 0.035);
    mv = v0; mv.xy += ax * c.x * L + vec2(-ax.y, ax.x) * c.y * sz;
  } else if (orient < 2.5) {
    vec2 rc = rot2(ang) * c * sz;
    mv = viewMatrix * vec4(p + vec3(rc.x, 0.0, rc.y), 1.0);
  } else {
    vec3 vd = normalize(cameraPosition - p);
    vec3 rgt = normalize(cross(vec3(0.0, 1.0, 0.0), vd));
    vec2 rc = rot2(ang * 0.15) * c * sz;
    wy = p.y + rc.y;
    mv = viewMatrix * vec4(p + rgt * rc.x + vec3(0.0, rc.y, 0.0), 1.0);
  }
  gl_Position = projectionMatrix * mv;
  float s = a5.x; float col = mod(s, 8.0), row = floor(s / 8.0);
  vec2 cu = (c + 0.5) * 0.985 + 0.0075;
  vUv = vec2((col + cu.x) / 8.0, 1.0 - (row + 1.0 - cu.y) / 8.0);
  float fade = smoothstep(0.0, max(a5.y, 1e-4), t01) * (1.0 - smoothstep(a5.z, 1.0, t01));
  if (grounded) fade *= 1.0 - smoothstep(0.0, 0.5, below);
  vA = vec4(a4.x, mix(a4.y, a4.z, t01), a8.w, a4.w);
  vB = vec4(a9.xyz, a8.y * fade);
  // per-fragment ground softening for big sprites (only when grounded)
  vC = vec4(a8.z, grounded ? (wy-a6.w)/(0.3*sz+0.02) : 10.0, s, t01);
  vMotion = vec2(a6.z,age);
}
`;

const FRAG = /* glsl */ `
${VFX_COMMON}
varying vec2 vUv; varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec2 vMotion;
void main() {
  float cell = vC.z, age = vC.w;
  vec2 p = fract(vUv*8.0)*2.0-1.0;
  bool smoke = (cell>5.5 && cell<11.5) || abs(cell-60.0)<0.5;
  bool fire = cell>11.5 && cell<17.5;
  // 불꽃과 연기의 밝은 부분이 가장자리 쪽으로 말려 올라간다. 인접한 아틀라스 칸은 읽지 않는다.
  vec2 st = vUv;
  float energy = 1.0;
  float opacity = 1.0;
  if (smoke || fire) {
    float drift = vMotion.y*(fire ? 1.42 : 0.41);
    vec2 q = p*vec2(0.34,0.23)+vec2(vMotion.x,-drift);
    vec2 eddy = texture2D(tNoise,q).rg-0.5;
    float detail = texture2D(tNoise,q*2.1+eddy*0.42+vec2(drift,0.0)).r;
    st += eddy*(1.0-p*p)*(fire ? 0.024 : 0.017);
    float body = detail+eddy.x*0.38-0.31*age;
    opacity = mix(1.0,smoothstep(-0.08,0.37,body),0.32+0.61*age);
    energy = fire ? 0.66+0.69*smoothstep(0.03,0.57,body) : 0.81+0.36*detail;
  }
  vec4 tx = texture2D(tParticles,st);
  float m = tx.a;
  float a = m*vB.a*clamp(vC.y,0.0,1.0)*opacity;
  if (a < 0.002) discard;
  float u = vA.y*mix(1.0,0.35+0.65*tx.r,vA.z);
  vec3 col = ramp(vA.x,u)*vA.w*vB.rgb*energy;
  // 파편의 면을 따라 번쩍이는 빛, 물방울의 테두리와 반사점.
  if (cell>21.5 && cell<24.5) {
    float cut = abs(p.x+p.y*0.24);
    float glint = abs(p.y+0.55*p.x-1.8*age+0.82);
    col *= 0.54+0.47*step(0.02,p.x+0.24*p.y) + 0.32*(1.0-smoothstep(0.0,0.19,cut));
    col += vec3(0.71,1.18,1.73)*(1.0-smoothstep(0.01,0.12,glint));
  } else if (abs(cell-19.0)<0.5 || (cell>41.5 && cell<44.5)) {
    float glint = length(p-vec2(-0.23,0.28));
    col = col*(0.55+0.58*smoothstep(0.18,0.78,length(p)))+vec3(1.8)*(1.0-smoothstep(0.035,0.21,glint));
  }
#ifdef ADDITIVE
  gl_FragColor = vec4(vfxHighlight(col * a), 0.0);
#else
  gl_FragColor = vec4(col * a, a * (1.0 - vC.x));
#endif
}
`;

/** Instances per page. Small on purpose: see ParticlePool. */
const PAGE = 2048;

/** One fixed-size instance buffer + mesh. */
class ParticlePage {
  readonly data: Float32Array;
  readonly mesh: THREE.Mesh;
  private buf: THREE.InstancedInterleavedBuffer;
  private head = 0; private scan = 0;
  hi = 0;                                   // highest live slot + 1 (= instances drawn)
  private dMin = Infinity; private dMax = -1;

  constructor(readonly capacity: number, material: THREE.Material, additive: boolean, index: number) {
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e9;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    for (let k = 0; k < 10; k++) g.setAttribute('a' + k, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.renderOrder = additive ? 30 : 20;
    this.mesh.name = (additive ? 'vfx.particles.add.' : 'vfx.particles.alpha.') + index;
  }
  /** Lowest dead slot, or -1 when every slot is alive. */
  alloc(now: number): number {
    const d = this.data, cap = this.capacity; let i = this.scan;
    while (i < cap && now - d[i * STRIDE + 3] < d[i * STRIDE + 7]) i++;
    if (i >= cap) { this.scan = cap; return -1; }
    this.scan = i + 1; this.touch(i);
    return i * STRIDE;
  }
  /** Overwrite the next slot in ring order (pool exhausted). */
  steal(): number { const i = this.head; this.head = (this.head + 1) % this.capacity; this.touch(i); return i * STRIDE; }
  private touch(i: number): void { if (i + 1 > this.hi) this.hi = i + 1; if (i < this.dMin) this.dMin = i; if (i > this.dMax) this.dMax = i; }
  liveCount(now: number): number {
    let alive = 0; const d = this.data;
    for (let o = 0, e = this.hi * STRIDE; o < e; o += STRIDE) if (now - d[o + 3] < d[o + 7]) alive++;
    return alive;
  }
  clear(): void {
    for (let i = 0; i < this.capacity; i++) { this.data[i * STRIDE + 3] = -1e9; this.data[i * STRIDE + 7] = 0; }
    if (this.hi > 0) { this.dMin = 0; this.dMax = this.hi - 1; }
    this.head = 0; this.scan = 0; this.hi = 0;
  }
  flush(now: number): void {
    this.scan = 0;
    const d = this.data; let hi = this.hi;
    while (hi > 0 && now - d[(hi - 1) * STRIDE + 3] >= d[(hi - 1) * STRIDE + 7]) hi--;
    this.hi = hi; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = hi; this.mesh.visible = hi > 0;
    if (this.dMax < 0) return;
    // GPU 업로드 전 재갱신 시 기존 삭제 구간과 새 변경 구간을 합친다.
    const pending = this.buf.updateRanges[0];
    const start = this.dMin * STRIDE, end = (this.dMax + 1) * STRIDE;
    if (pending) {
      const first = Math.min(pending.start, start);
      pending.count = Math.max(pending.start + pending.count, end) - first;
      pending.start = first;
    } else this.buf.addUpdateRange(start, end - start);
    this.buf.needsUpdate = true;
    this.dMin = Infinity; this.dMax = -1;
  }
}

/**
 * Particle pool = a list of small pages, filled lowest-page / lowest-slot first, so live particles stay packed and only
 * pages that hold live particles are drawn or uploaded.
 *
 * Why pages: on ANGLE / Direct3D 11 a large DYNAMIC instance buffer is expensive in two ways that have nothing to do with
 * how many particles are alive — (1) drawing N instances re-streams all N × 10 attributes on the CPU (49k idle instances
 * cost ~13 ms per frame), and (2) a partial bufferSubData into a 5 MB buffer costs several ms and causes 30 ms spikes
 * (measured in combat: 12.4 ms avg / p95 32 ms with one 32k buffer, 6.9 ms / p95 8.7 ms with 2k).
 */
export class ParticlePool {
  private pageLimit = 1;
  private readonly material: THREE.ShaderMaterial;
  get capacity(): number { return this.pageLimit * PAGE; }
  /** data array of the page used by the most recent alloc() */
  data: Float32Array;
  /** group holding one mesh per page (named vfx.particles.add / vfx.particles.alpha) */
  readonly mesh = new THREE.Group();
  private pages: ParticlePage[] = [];
  private first = 0;          // pages below this index were found full during this frame
  private stealPage = 0;
  spawnedThisFrame = 0;

  constructor(capacity: number, readonly additive: boolean) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...VU }, vertexShader: VERT, fragmentShader: FRAG,
      defines: additive ? { ADDITIVE: '' } : {},
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.setCapacity(capacity);
    this.data = this.addPage().data;
    this.mesh.name = additive ? 'vfx.particles.add' : 'vfx.particles.alpha';
  }

  // 한도를 줄여도 이미 나타난 입자는 수명이 끝날 때까지 유지한다.
  setCapacity(capacity: number): void {
    this.pageLimit = Math.max(1, Math.ceil(capacity / PAGE));
    this.stealPage %= this.pageLimit;
  }

  private addPage(): ParticlePage {
    const page = new ParticlePage(PAGE, this.material, this.additive, this.pages.length);
    this.pages.push(page);
    this.mesh.add(page.mesh);
    return page;
  }

  /** number of instances currently drawn (sum over pages) */
  get drawn(): number { let n = 0; for (const p of this.pages) n += p.hi; return n; }

  /** Reserve a slot and return its float offset into `this.data` (caller fills STRIDE floats). */
  alloc(now: number): number {
    this.spawnedThisFrame++;
    for (let k = this.first; k < this.pageLimit; k++) {
      const page = this.pages[k] ?? this.addPage();
      const o = page.alloc(now);
      if (o >= 0) { this.data = page.data; return o; }
      this.first = k + 1;
    }
    const pg = this.pages[this.stealPage]; this.stealPage = (this.stealPage + 1) % this.pageLimit;   // exhausted: overwrite
    this.data = pg.data; return pg.steal();
  }
  /** Fraction (0..1) of the pool in use — pressure for the budget manager. */
  pressure(_now: number): number { return Math.min(1, this.drawn / this.capacity); }
  liveCount(now: number): number { let n = 0; for (const p of this.pages) n += p.liveCount(now); return n; }
  clear(): void { for (const p of this.pages) p.clear(); this.first = 0; this.stealPage = 0; }
  flush(now: number): void { this.spawnedThisFrame = 0; this.first = 0; for (const p of this.pages) p.flush(now); }
}

const TAU = Math.PI * 2;

/** Particle layer: two pools + emission helpers (sphere / cone / ring / disc / line / orbit). */
export class Particles {
  readonly add: ParticlePool;
  readonly alpha: ParticlePool;
  readonly rng = new VRng(12345);
  time = 0;
  /** global density multiplier (engine.q.vfx) */
  density = 1;

  constructor(addCap: number, alphaCap: number, private budget: Budget) {
    this.add = new ParticlePool(addCap, true);
    this.alpha = new ParticlePool(alphaCap, false);
  }

  /** Scaled count for n requested particles of a given priority (quality × budget, stochastic rounding). */
  count(n: number, priority = 2): number {
    const k = priority === 0 ? 1 : this.density * this.budget.particleScale(priority);
    return this.rng.round(n * k);
  }

  /** Low-level: write one particle. Position/velocity in world space; everything else from spec + emitter. */
  spawn(s: PSpec, em: Emitter, px: number, py: number, pz: number, vx: number, vy: number, vz: number, orbit?: OrbitArgs): void {
    const R = this.rng;
    const pool = s.blend === 'alpha' ? this.alpha : this.add;
    const o = pool.alloc(this.time), d = pool.data;
    const life = rr(R, s.life) * em.life;
    const size = rr(R, s.size) * em.size;
    const v = s.vel, ac = s.accel, j = s.velJitter ?? 0;
    d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = this.time + (s.delay !== undefined ? rr(R, s.delay) : 0);
    d[o + 4] = vx + em.vx + (v ? v[0] : 0) + (j ? R.sym(j) : 0);
    d[o + 5] = vy + em.vy + (v ? v[1] : 0) + (j ? R.sym(j) : 0);
    d[o + 6] = vz + em.vz + (v ? v[2] : 0) + (j ? R.sym(j) : 0);
    d[o + 7] = life;
    d[o + 8] = ac ? ac[0] : 0; d[o + 9] = (ac ? ac[1] : 0) - (s.gravity ?? 0); d[o + 10] = ac ? ac[2] : 0; d[o + 11] = s.drag ?? 0;
    d[o + 12] = size; d[o + 13] = size * (s.sizeEnd !== undefined ? rr(R, s.sizeEnd) : 1);
    d[o + 14] = s.rot !== undefined ? rr(R, s.rot) : R.next() * TAU; d[o + 15] = s.spin !== undefined ? rr(R, s.spin) * (R.next() < 0.5 ? -1 : 1) : 0;
    d[o + 16] = em.ramp >= 0 ? em.ramp : s.ramp;
    d[o + 17] = s.ramp0 !== undefined ? rr(R, s.ramp0) : 0.95; d[o + 18] = s.ramp1 !== undefined ? rr(R, s.ramp1) : 0.35;
    d[o + 19] = rr(R, s.intensity) * em.intensity;
    const sp = s.sprite; d[o + 20] = typeof sp === 'number' ? sp : sp[Math.floor(R.next() * sp.length)];
    d[o + 21] = s.fadeIn ?? 0.08; d[o + 22] = s.fadeOut ?? 0.55; d[o + 23] = s.stretch ?? 0;
    d[o + 24] = s.turb !== undefined ? rr(R, s.turb) : 0; d[o + 25] = s.turbFreq ?? 1; d[o + 26] = R.next() * 100; d[o + 27] = em.groundY;
    let flags = (s.orient ?? 0) + (s.ground ? 4 : 0);
    if (orbit) {
      flags += 8;
      d[o + 28] = orbit.r0; d[o + 29] = orbit.theta; d[o + 30] = orbit.omega; d[o + 31] = orbit.vr;
    } else { d[o + 28] = d[o + 29] = d[o + 30] = d[o + 31] = 0; }
    d[o + 32] = flags; d[o + 33] = (s.alpha !== undefined ? rr(R, s.alpha) : 1) * em.alpha; d[o + 34] = s.additive ?? 0; d[o + 35] = s.rampTex ?? 0.5;
    const t = s.tint; d[o + 36] = t ? t[0] : 1; d[o + 37] = t ? t[1] : 1; d[o + 38] = t ? t[2] : 1; d[o + 39] = s.sizePow ?? 1;
  }

  // ---- shapes ---------------------------------------------------------------------------------------------------
  /** n particles at the emitter origin flying in random directions. */
  point(s: PSpec, n: number, em: Emitter): void { this.sphere(s, n, em, 0); }

  /** On/in a sphere of `radius`, velocity radially outward × speed (upBias adds to vy as a fraction of speed). */
  sphere(s: PSpec, n: number, em: Emitter, radius: number, upBias = 0): void {
    const R = this.rng; n = this.count(n, s.priority);
    for (let i = 0; i < n; i++) {
      const u = R.next() * 2 - 1, th = R.next() * TAU, q = Math.sqrt(1 - u * u);
      const dx = q * Math.cos(th), dy = u, dz = q * Math.sin(th);
      const rad = radius * Math.cbrt(R.next()), sp = (s.speed !== undefined ? rr(R, s.speed) : 0) * em.speed;
      this.spawn(s, em, em.x + dx * rad, em.y + dy * rad, em.z + dz * rad, dx * sp, dy * sp + upBias * sp, dz * sp);
    }
  }

  /** Cone around direction (dx,dy,dz) (need not be normalised) with half-angle `angle`; optional source disc radius. */
  cone(s: PSpec, n: number, em: Emitter, dx: number, dy: number, dz: number, angle: number, radius = 0): void {
    const R = this.rng; n = this.count(n, s.priority);
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    // orthonormal basis
    let ux = 0, uy = 1, uz = 0; if (Math.abs(dy) > 0.9) { ux = 1; uy = 0; }
    let bx = dy * uz - dz * uy, by = dz * ux - dx * uz, bz = dx * uy - dy * ux; const bl = Math.hypot(bx, by, bz); bx /= bl; by /= bl; bz /= bl;
    const cx = dy * bz - dz * by, cy = dz * bx - dx * bz, cz = dx * by - dy * bx;
    const cosA = Math.cos(angle);
    for (let i = 0; i < n; i++) {
      const ct = 1 - R.next() * (1 - cosA), st = Math.sqrt(1 - ct * ct), ph = R.next() * TAU;
      const a = st * Math.cos(ph), b = st * Math.sin(ph);
      const vx = dx * ct + bx * a + cx * b, vy = dy * ct + by * a + cy * b, vz = dz * ct + bz * a + cz * b;
      const sp = (s.speed !== undefined ? rr(R, s.speed) : 0) * em.speed, rad = radius * Math.sqrt(R.next());
      this.spawn(s, em, em.x + (bx * Math.cos(ph) + cx * Math.sin(ph)) * rad, em.y + (by * Math.cos(ph) + cy * Math.sin(ph)) * rad,
        em.z + (bz * Math.cos(ph) + cz * Math.sin(ph)) * rad, vx * sp, vy * sp, vz * sp);
    }
  }

  /** Horizontal ring of `radius` (± jitter). Velocity = (outward·radialK + tangent·tangentK + up·upK) × speed. */
  ring(s: PSpec, n: number, em: Emitter, radius: number, radialK = 1, upK = 0, tangentK = 0, jitter = 0): void {
    const R = this.rng; n = this.count(n, s.priority);
    for (let i = 0; i < n; i++) {
      const th = R.next() * TAU, c = Math.cos(th), sn = Math.sin(th), r = radius + R.sym(jitter);
      const sp = (s.speed !== undefined ? rr(R, s.speed) : 0) * em.speed;
      this.spawn(s, em, em.x + c * r, em.y, em.z + sn * r, (c * radialK - sn * tangentK) * sp, upK * sp, (sn * radialK + c * tangentK) * sp);
    }
  }

  /** Uniform in a horizontal disc; velocity = up × speed (+ outward × radialK × speed). */
  disc(s: PSpec, n: number, em: Emitter, radius: number, radialK = 0): void {
    const R = this.rng; n = this.count(n, s.priority);
    for (let i = 0; i < n; i++) {
      const th = R.next() * TAU, r = radius * Math.sqrt(R.next()), c = Math.cos(th), sn = Math.sin(th);
      const sp = (s.speed !== undefined ? rr(R, s.speed) : 0) * em.speed;
      this.spawn(s, em, em.x + c * r, em.y, em.z + sn * r, c * radialK * sp, sp, sn * radialK * sp);
    }
  }

  /** Along the segment emitter-origin → (x1,y1,z1), random direction × speed. */
  line(s: PSpec, n: number, em: Emitter, x1: number, y1: number, z1: number): void {
    const R = this.rng; n = this.count(n, s.priority);
    for (let i = 0; i < n; i++) {
      const t = R.next(), u = R.next() * 2 - 1, th = R.next() * TAU, q = Math.sqrt(1 - u * u);
      const sp = (s.speed !== undefined ? rr(R, s.speed) : 0) * em.speed;
      this.spawn(s, em, em.x + (x1 - em.x) * t, em.y + (y1 - em.y) * t, em.z + (z1 - em.z) * t, q * Math.cos(th) * sp, u * sp, q * Math.sin(th) * sp);
    }
  }

  /** Orbit around a vertical axis at the emitter: radius r0∈[rMin,rMax], angular speed ω (rad/s at r0, conserves r·ω),
   *  radial speed vr (negative = spiral in), rising speed vy; heights in [hMin,hMax] above em.y. Centre drifts with em.v. */
  orbit(s: PSpec, n: number, em: Emitter, rMin: number, rMax: number, omega: Range, vr: Range, vy: Range, hMin = 0, hMax = 0): void {
    const R = this.rng; n = this.count(n, s.priority);
    const O = this.orbitArgs;
    for (let i = 0; i < n; i++) {
      O.r0 = R.range(rMin, rMax); O.theta = R.next() * TAU; O.omega = rr(R, omega); O.vr = rr(R, vr);
      this.spawn(s, em, em.x, em.y + R.range(hMin, hMax), em.z, 0, rr(R, vy), 0, O);
    }
  }
  private orbitArgs: OrbitArgs = { r0: 0, theta: 0, omega: 0, vr: 0 };

  update(time: number): void { this.time = time; }
  flush(): void { this.add.flush(this.time); this.alpha.flush(this.time); }
  clear(): void { this.add.clear(); this.alpha.clear(); }
  pressure(): number { return Math.max(this.add.pressure(this.time), this.alpha.pressure(this.time)); }
}

export interface OrbitArgs { r0: number; theta: number; omega: number; vr: number; }
