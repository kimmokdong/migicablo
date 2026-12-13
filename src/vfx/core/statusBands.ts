// Crowd-level status read (combat v3): a soft element-coloured band on the ground under every statused enemy, and the
// elemental shell of a warded elite. Both are read straight from the enemy store (read-only) and drawn as ONE instanced
// draw each; shapes and patterns are procedural in the fragment shader. No per-frame allocations.
//
// Ground band: one soft disc per enemy in the colour of its dominant status. The discs are flat-topped with a ragged
// edge, so a primed pack standing together reads as one coloured patch ("a wet pack") rather than a ring per enemy.
//   0 wet (dark water + glints) · 1 chill / frozen (pale frost) · 2 burn (embers) · 3 shock (flicker) · 4 poison (green)
//   5 curse (violet-black) · 6 mud / root (brown)
// Innate (pre-primed) enemies get a larger, denser band so a pre-primed pack is visible before it is touched.
//
// Ward shell: a smooth instanced bubble round a warded elite (fresnel rim, two slow flowing bands, soft inner glow),
// in the two element colours of the ONE reaction that breaks it (status colour + trigger colour); it pops on `wardBreak`
// (the burst itself is in spells/reactions.ts).
import * as THREE from 'three';
import type { EnemyStore } from '../../sim/api';
import { REACTIONS } from '../../data/reactions';
import { VU } from './textures';

const STRIDE = 8;          // x y z type · size alpha seed innate
const CAP = 1024;

const BAND_VERT = /* glsl */ `
attribute vec4 a0; attribute vec4 a1;
varying vec2 vL; varying vec2 vW; varying float vType; varying float vAlpha; varying float vSeed; varying float vInn;
void main() {
  vL = position.xy * 2.0; vType = a0.w; vAlpha = a1.y; vSeed = a1.z; vInn = a1.w;
  vec3 wp = a0.xyz + vec3(position.x * a1.x * 2.0, 0.0, position.y * a1.x * 2.0);
  vW = wp.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
}`;

const BAND_FRAG = /* glsl */ `
uniform float uVfxTime;
varying vec2 vL; varying vec2 vW; varying float vType; varying float vAlpha; varying float vSeed; varying float vInn;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = length(vL);
  if (r > 1.0) discard;
  float t = uVfxTime;
  // world-space noise → neighbouring discs share the same ragged pattern, so overlapping bands merge into one patch
  float n = vn(vW * 0.9) * 0.65 + vn(vW * 2.3 + 7.0) * 0.35;
  float e = r + (n - 0.5) * 0.45;
  float m = 1.0 - smoothstep(0.5, 0.92, e);                 // flat-topped body
  float rimDist = (e - 0.8) / 0.054;
  float rim = exp(-rimDist*rimDist)*(1.0-smoothstep(0.88,1.0,r));
  vec3 rgb; float a;
  int ty = int(vType + 0.5);
  if (ty == 0) {                       // wet: dark water + slow glints + a thin bright rim
    float g = pow(vn(vW * 3.0 + vec2(t * 0.35, -t * 0.25)) * vn(vW * 2.2 - vec2(t * 0.2, t * 0.3)), 2.0) * 2.4;
    a = m * 0.55; rgb = vec3(0.01, 0.03, 0.07) * a + vec3(0.18, 0.45, 0.85) * (g * m * 0.5 + rim * 0.35);
  } else if (ty == 1) {                // chill / frozen: pale frost crust with sparkles
    float sp = pow(vn(vW*9.0),7.0)*(1.8+1.7*sin(3.8*t+19.0*n));
    float facet = abs(sin(atan(vL.y,vL.x)*3.0+vSeed*4.0)+0.18*(n-0.5));
    float spine = (1.0-smoothstep(0.008,0.085,facet*r))*smoothstep(0.17,0.47,r);
    a = m*0.35; rgb = vec3(0.29,0.53,0.75)*a + vec3(0.43,0.83,1.2)*(sp*m*0.54+rim*0.18+spine*m*0.51);
  } else if (ty == 2) {                // burn: scorched ground with glowing embers
    float em = smoothstep(0.62, 0.8, vn(vW * 2.6 + vec2(0.0, t * 0.6))) * (0.65 + 0.35 * sin(t * 7.0 + n * 20.0));
    a = m * 0.42; rgb = vec3(0.06, 0.02, 0.0) * a + vec3(1.2, 0.36, 0.05) * (em * m * 0.9 + rim * 0.35 + m * 0.08);
  } else if (ty == 3) {                // shock: a violet charge that flickers
    float flick = floor(t*11.0+vSeed*1.67);
    float arc = vL.x + (vn(vW*3.38+flick)-0.5)*0.53;
    float ln = 1.0-smoothstep(0.006,0.04+0.48*fwidth(vL.x),abs(arc));
    a = m*0.22;
    rgb = vec3(0.039,0.025,0.125)*a + vec3(0.39,0.39,1.48)*(ln*m*0.75+rim*(0.16+0.1*sin(t*5.0+vSeed*8.0+vL.x*6.0))+0.042*m);
  } else if (ty == 4) {                // poison: green slick with bubbles
    float b = smoothstep(0.78, 0.86, vn(vW * 4.0 + vec2(0.0, t * 0.4)));
    a = m * 0.5; rgb = vec3(0.12, 0.3, 0.01) * a + vec3(0.45, 0.95, 0.1) * (b * m * 0.6 + rim * 0.3);
  } else if (ty == 5) {                // curse: violet-black stain with a pulsing violet rim
    float pu = 0.7 + 0.3 * sin(t * 2.4 + vSeed * 6.0);
    a = m * 0.55; rgb = vec3(0.05, 0.0, 0.09) * a + vec3(0.55, 0.16, 0.95) * (rim * 0.5 * pu + m * 0.04);
  } else {                             // mud: wet brown mud
    float c = vn(vW * 3.5);
    a = m * 0.7; rgb = vec3(0.13, 0.085, 0.045) * (0.7 + 0.5 * c) * a + vec3(0.25, 0.2, 0.12) * rim * 0.25;
  }
  float k = vAlpha * (1.0 + 0.3 * vInn);
  a = clamp(a * k, 0.0, 0.85); rgb *= k;
  if (a < 0.003 && dot(rgb, rgb) < 1e-6) discard;
  gl_FragColor = vec4(rgb, a);
}`;

// ward shell: a sphere (icosahedron, flat facets) drawn round the elite's body
const SHELL_VERT = /* glsl */ `
attribute vec4 s0; attribute vec4 s1; attribute vec4 s2;
uniform float uVfxTime;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vC1; varying vec3 vC2; varying float vA; varying float vSeed;
void main() {
  vC1 = s1.rgb; vC2 = s2.rgb; vA = s1.w; vSeed = s2.w;
  float a = uVfxTime * 0.35 + s2.w * 6.28;
  float c = cos(a), s = sin(a);
  vec3 p = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z);
  vObj = position;
  float pulse = 1.0 + 0.025 * sin(uVfxTime * 2.2 + s2.w * 20.0);
  vec4 wp = vec4(s0.xyz + p * s0.w * pulse * vec3(1.0, 1.0, 1.0), 1.0);
  vN = normalize(vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z));
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SHELL_FRAG = /* glsl */ `
uniform float uVfxTime;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vC1; varying vec3 vC2; varying float vA; varying float vSeed;
void main() {
  vec3 n = normalize(vN), v = normalize(vV);
  float nd = abs(dot(n, v)), fr = pow(1.0 - nd, 2.6);
  float t = uVfxTime + vSeed * 20.0;
  // slow flowing energy: two families of soft bands drifting over the surface in the two element colours
  vec3 q = vObj;
  float f1 = sin(q.y * 5.0 + sin(q.x * 3.1 + t * 0.7) * 1.6 + t * 1.1);
  float f2 = sin((q.x + q.z) * 4.2 + cos(q.y * 2.7 - t * 0.6) * 1.8 - t * 0.9);
  float flow = smoothstep(0.55, 1.0, f1) * 0.7 + smoothstep(0.6, 1.0, f2) * 0.55;
  float k = 0.5 + 0.5 * sin(q.y * 1.7 + atan(q.z, q.x) * 1.0 + t * 0.5);
  vec3 col = mix(vC1, vC2, smoothstep(0.2, 0.8, k));
  vec3 flowCol = mix(vC2, vC1, smoothstep(0.2, 0.8, k));
  // a bright fresnel rim, the flowing bands, a soft inner glow toward the centre of the silhouette
  float inner = pow(nd, 3.0) * 0.18;
  vec3 rgb = col * (fr * 1.9 + inner) + flowCol * flow * (0.35 + 0.65 * fr);
  float a = clamp(fr * 0.85 + flow * 0.25 + inner * 0.6 + 0.04, 0.0, 1.0) * vA;
  gl_FragColor = vec4(rgb * vA, a * 0.5);
}`;

/** element colour (linear, emissive-ish) by reaction status / trigger */
const STATUS_COL: Record<string, readonly [number, number, number]> = {
  wet: [0.2, 0.55, 1.2], freeze: [0.55, 0.85, 1.2], chill2OrFreeze: [0.55, 0.85, 1.2], burn: [1.3, 0.45, 0.08],
  poison: [0.45, 1.0, 0.12], poison3: [0.45, 1.0, 0.12], curse: [0.65, 0.22, 1.1], airborne: [0.6, 1.0, 0.8],
  shock: [0.62, 0.52, 1.4], groundedPull: [0.85, 0.6, 0.3],
};
const ELEM_COL: Record<string, readonly [number, number, number]> = {
  fire: [1.3, 0.45, 0.08], water: [0.2, 0.55, 1.2], ice: [0.55, 0.85, 1.2], lightning: [0.62, 0.52, 1.4], poison: [0.45, 1.0, 0.12],
  wind: [0.6, 1.0, 0.8], earth: [0.85, 0.6, 0.3], light: [1.3, 1.1, 0.55], dark: [0.65, 0.22, 1.1], gravity: [0.55, 0.4, 1.0], heavy: [0.85, 0.6, 0.3],
};
const WHITE: readonly [number, number, number] = [1, 1, 1];
/** per REACTIONS index: [status colour, trigger colour] (built once) */
const WARD_COLS: Array<[readonly [number, number, number], readonly [number, number, number]]> =
  REACTIONS.map((r) => [STATUS_COL[r.status] ?? WHITE, ELEM_COL[r.element] ?? WHITE]);
export function wardColours(ward: number): [readonly [number, number, number], readonly [number, number, number]] {
  return WARD_COLS[ward - 1] ?? [WHITE, WHITE];
}

const SH_STRIDE = 12, SH_CAP = 64;

export class StatusBands {
  readonly band: THREE.Mesh;
  readonly shell: THREE.Mesh;
  private data = new Float32Array(CAP * STRIDE);
  private buf: THREE.InstancedInterleavedBuffer;
  private n = 0;
  private sdata = new Float32Array(SH_CAP * SH_STRIDE);
  private sbuf: THREE.InstancedInterleavedBuffer;
  private sn = 0;
  /** per enemy id (& 8191): shell fade 0..1 (grows in on spawn, the break pops it) */
  private shellA = new Float32Array(8192);
  /** per enemy id (& 8191): the last ward it carried (kept after the break so the shatter knows its colours) */
  private lastWard = new Uint8Array(8192);

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a0', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute('a1', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    g.instanceCount = 0;
    const premul = {
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    } as const;
    const mat = new THREE.ShaderMaterial({ uniforms: { uVfxTime: VU.uVfxTime }, vertexShader: BAND_VERT, fragmentShader: BAND_FRAG, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...premul });
    this.band = new THREE.Mesh(g, mat);
    this.band.frustumCulled = false; this.band.renderOrder = 2; this.band.name = 'vfx.statusBands';

    const ico = new THREE.IcosahedronGeometry(1, 3);   // smooth sphere (indexed, smooth normals)
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', ico.getAttribute('position')); sg.setAttribute('normal', ico.getAttribute('normal')); if (ico.getIndex()) sg.setIndex(ico.getIndex());
    this.sbuf = new THREE.InstancedInterleavedBuffer(this.sdata, SH_STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('s0', new THREE.InterleavedBufferAttribute(this.sbuf, 4, 0));
    sg.setAttribute('s1', new THREE.InterleavedBufferAttribute(this.sbuf, 4, 4));
    sg.setAttribute('s2', new THREE.InterleavedBufferAttribute(this.sbuf, 4, 8));
    sg.instanceCount = 0;
    const smat = new THREE.ShaderMaterial({ uniforms: { uVfxTime: VU.uVfxTime }, vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, side: THREE.FrontSide, ...premul });
    this.shell = new THREE.Mesh(sg, smat);
    this.shell.frustumCulled = false; this.shell.renderOrder = 34; this.shell.name = 'vfx.wardShells';
  }

  private push(x: number, y: number, z: number, type: number, size: number, alpha: number, seed: number, inn: number): void {
    if (this.n >= CAP) return;
    const d = this.data, o = this.n++ * STRIDE;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = type; d[o + 4] = size; d[o + 5] = alpha; d[o + 6] = seed; d[o + 7] = inn;
  }

  /** the ward the elite nearest to (x, z) carried last (0 = none known) — for the colours of the wardBreak shatter */
  lastWardNear(e: EnemyStore | null, x: number, z: number): number {
    if (!e) return 0;
    let best = 0, bd = 9;
    for (let i = 0; i < e.count; i++) {
      if (!e.elite[i]) continue;
      const w = this.lastWard[e.id[i] & 8191]; if (!w) continue;
      const d = Math.hypot(e.x[i] - x, e.z[i] - z); if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  /** Rebuild from the enemy store (null → nothing). `ground` = terrain height. */
  update(e: EnemyStore | null, ground: (x: number, z: number) => number, dt: number): void {
    const prev = this.n, sprev = this.sn; this.n = 0; this.sn = 0;
    if (e) {
      const sunk = e.sunk, ally = e.ally, root = e.root, inn = e.innate, ward = e.ward, sA = this.shellA;
      for (let i = 0; i < e.count; i++) {
        if (e.state[i] === 2) continue;
        if (sunk && sunk[i] > 0.3) continue;
        if (ally && ally[i] === 1) continue;
        const x = e.x[i], z = e.z[i], rad = Math.max(0.35, e.radius[i]), seed = (e.id[i] * 0.6180339887) % 1;
        // ward shell (elites only, few): fades in over 0.4 s, the break clears it at once (ward → 0)
        const fk = e.id[i] & 8191;
        if (ward && ward[i] > 0) {
          sA[fk] = Math.min(1, sA[fk] + dt * 2.5); this.lastWard[fk] = ward[i];
          if (this.sn < SH_CAP) {
            const [c1, c2] = wardColours(ward[i]), o = this.sn++ * SH_STRIDE, d = this.sdata;
            const r = rad * 1.3 + 0.4;
            d[o] = x; d[o + 1] = e.y[i] + rad * 1.2 + 0.3 + e.airborne[i] * 1.2; d[o + 2] = z; d[o + 3] = r;
            d[o + 4] = c1[0]; d[o + 5] = c1[1]; d[o + 6] = c1[2]; d[o + 7] = sA[fk];
            d[o + 8] = c2[0]; d[o + 9] = c2[1]; d[o + 10] = c2[2]; d[o + 11] = seed;
          }
        } else sA[fk] = 0;
        // dominant status → band type (hard states first, then the strongest value)
        const fz = e.frozen[i], ch = e.chill[i], wt = e.wet[i], bu = e.burn[i], sh = e.shock[i], po = e.poison[i], cu = e.curse[i], rt = root ? root[i] : 0;
        let ty = -1, v = 0.02;
        if (rt > v) { ty = 6; v = rt; }
        if (fz > 0.02) { ty = 1; v = Math.max(fz, 0.9); }
        else {
          if (wt > v) { ty = 0; v = wt; }
          if (ch * 1.2 > v) { ty = 1; v = ch * 1.2; }
          if (bu > v) { ty = 2; v = bu; }
          if (po > v) { ty = 4; v = po; }
          if (cu > v) { ty = 5; v = cu; }
          if (sh > v) { ty = 3; v = sh; }
        }
        if (ty < 0) continue;
        const iv = inn ? inn[i] : 0;
        const innate = (iv === 1 && ty === 0) || (iv === 2 && ty === 2) || (iv === 3 && ty === 1) ? 1 : 0;
        const size = rad * 2.1 + 0.9 + innate * 0.5;
        this.push(x, ground(x, z) + 0.04, z, ty, size, Math.min(1, v * 1.3), seed, innate);
      }
    }
    const g = this.band.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = this.n;
    if (this.n > 0 || prev > 0) { this.buf.clearUpdateRanges(); if (this.n > 0) { this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; } }
    const sg = this.shell.geometry as THREE.InstancedBufferGeometry;
    sg.instanceCount = this.sn;
    if (this.sn > 0 || sprev > 0) { this.sbuf.clearUpdateRanges(); if (this.sn > 0) { this.sbuf.addUpdateRange(0, this.sn * SH_STRIDE); this.sbuf.needsUpdate = true; } }
  }
}
