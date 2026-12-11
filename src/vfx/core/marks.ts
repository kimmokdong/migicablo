// Status marks: tiny hovering symbols for the M5c crowd-control statuses, read straight from the enemy store
// (read-only). ONE instanced draw call for every mark on screen; shapes are procedural in the fragment shader.
//   hex       → violet hexagram sigil above the head        (역병 노예 / plagueThralls)
//   dazzle    → white-gold four-point glint above the head  (무지개 렌즈 / rainbowLens)
//   irradiate → small gold-green trefoil above the head     (독광 맥동 / toxicRadiance)
//   root      → shackle ring flat on the ground at the feet
// Several head marks on one enemy sit side by side. Sunk, dying and allied entries are skipped. No per-frame allocations.
import * as THREE from 'three';
import type { EnemyStore } from '../../sim/api';
import { VU } from './textures';

const STRIDE = 8;                 // pos xyz, type, size, alpha, offX (view space), seed
const CAP = 1024;

const VERT = /* glsl */ `
attribute vec4 a0; attribute vec4 a1;
uniform float uVfxTime;
varying vec2 vUv; varying float vType; varying float vAlpha; varying float vSeed;
void main() {
  vUv = position.xy * 2.0; vType = a0.w; vAlpha = a1.y; vSeed = a1.w;
  float size = a1.x;
  if (a0.w > 0.5 && a0.w < 1.5) {
    // root: flat on the ground
    vec3 wp = a0.xyz + vec3(position.x * size * 2.0, 0.0, position.y * size * 2.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
  } else {
    float bob = sin(uVfxTime * 2.6 + a1.w * 6.28) * 0.06;
    vec4 mv = modelViewMatrix * vec4(a0.xyz + vec3(0.0, bob, 0.0), 1.0);
    mv.x += a1.z;
    mv.xy += position.xy * size * 2.0;
    gl_Position = projectionMatrix * mv;
  }
}`;

const FRAG = /* glsl */ `
uniform float uVfxTime;
varying vec2 vUv; varying float vType; varying float vAlpha; varying float vSeed;
float band(float x, float c, float w) { return 1.0 - smoothstep(w * 0.6, w, abs(x - c)); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
// outline of an equilateral triangle (inradius ri) rotated by a0; width w
float tri(vec2 p, float a0, float ri, float w) {
  float m = 0.0;
  for (int k = 0; k < 3; k++) {
    float ak = a0 + float(k) * 2.0943951;
    vec2 n = vec2(cos(ak), sin(ak));
    float d = dot(p, n) - ri;
    float inside = 1.0;
    for (int j = 0; j < 3; j++) { if (j == k) continue; float aj = a0 + float(j) * 2.0943951; inside *= step(dot(p, vec2(cos(aj), sin(aj))), ri + w); }
    m = max(m, (1.0 - smoothstep(w * 0.5, w, abs(d))) * inside);
  }
  return m;
}
void main() {
  vec2 p = vUv; float r = length(p);
  if (r > 1.0) discard;
  float t = uVfxTime;
  vec3 lineC, haloC; float line = 0.0, halo = 0.0;
  if (vType < 0.5) {
    // hex sigil: ring + hexagram, slowly turning
    vec2 q = rot(p, t * 0.7 + vSeed * 6.28);
    line = max(band(r, 0.8, 0.075), max(tri(q, 1.5708, 0.4, 0.07), tri(q, -1.5708, 0.4, 0.07)));
    line = max(line, 1.0 - smoothstep(0.08, 0.13, r));
    halo = max(band(r, 0.8, 0.2), max(tri(q, 1.5708, 0.4, 0.17), tri(q, -1.5708, 0.4, 0.17))) * 0.85;
    halo = max(halo, (1.0 - smoothstep(0.0, 0.95, r)) * 0.25);
    lineC = vec3(0.92, 0.62, 1.25); haloC = vec3(0.22, 0.04, 0.38);
  } else if (vType < 1.5) {
    // root shackle: a chained iron ring at the feet
    float a = atan(p.y, p.x);
    float links = abs(fract(a / 6.2831853 * 14.0 + t * 0.05) - 0.5) * 2.0;     // 0 at link centre, 1 at the joins
    float w = mix(0.13, 0.06, links);
    line = band(r, 0.8, w);
    halo = band(r, 0.8, w + 0.08) * 0.5;
    float shine = 0.6 + 0.4 * sin(a * 2.0 - t * 1.5);
    lineC = mix(vec3(0.62, 0.55, 0.42), vec3(1.05, 0.95, 0.7), shine * (1.0 - links)); haloC = vec3(0.12, 0.09, 0.05);
  } else if (vType < 2.5) {
    // dazzle glint: four-point star, twinkling
    float tw = 0.75 + 0.25 * sin(t * 9.0 + vSeed * 40.0);
    vec2 q = rot(p, t * 0.4 + vSeed * 3.0);
    float st = max(exp(-abs(q.x) * 14.0) * (1.0 - smoothstep(0.0, 0.95 * tw, abs(q.y))), exp(-abs(q.y) * 14.0) * (1.0 - smoothstep(0.0, 0.95 * tw, abs(q.x))));
    vec2 q2 = rot(q, 0.785398);
    float st2 = max(exp(-abs(q2.x) * 20.0) * (1.0 - smoothstep(0.0, 0.5 * tw, abs(q2.y))), exp(-abs(q2.y) * 20.0) * (1.0 - smoothstep(0.0, 0.5 * tw, abs(q2.x))));
    line = clamp(max(st, st2 * 0.8) + exp(-r * r * 30.0), 0.0, 1.0);
    halo = exp(-r * r * 6.0) * 0.55;
    lineC = vec3(1.45, 1.3, 0.85); haloC = vec3(0.45, 0.32, 0.05);
  } else {
    // irradiate trefoil: three blades + a centre dot, slowly turning
    vec2 q = rot(p, t * 0.5 + vSeed * 6.28);
    float a = atan(q.y, q.x) + 3.1415927;
    float sec = fract(a / 2.0943951);
    float blade = step(abs(sec - 0.5), 0.25) * band(r, 0.6, 0.27);
    float dot0 = 1.0 - smoothstep(0.15, 0.2, r);
    line = max(blade, dot0);
    float bladeH = step(abs(sec - 0.5), 0.31) * band(r, 0.6, 0.36);
    halo = max(max(bladeH, 1.0 - smoothstep(0.22, 0.3, r)), band(r, 0.6, 0.5) * 0.35) * 0.9;
    lineC = vec3(0.95, 1.15, 0.3); haloC = vec3(0.08, 0.14, 0.02);
  }
  float a = max(line, halo) * vAlpha;
  if (a < 0.003) discard;
  vec3 c = mix(haloC, lineC, line / max(0.001, max(line, halo)));
  gl_FragColor = vec4(c * a, a);
}`;

export class StatusMarks {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(CAP * STRIDE);
  private buf: THREE.InstancedInterleavedBuffer;
  private n = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a0', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute('a1', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uVfxTime: VU.uVfxTime }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 35; this.mesh.name = 'vfx.statusMarks';
    // keep it drawable (zero instances) so the program compiles at load, not on the first hex
    this.mesh.visible = true;
  }

  private push(x: number, y: number, z: number, type: number, size: number, alpha: number, offX: number, seed: number): void {
    if (this.n >= CAP) return;
    const d = this.data, o = this.n++ * STRIDE;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = type; d[o + 4] = size; d[o + 5] = alpha; d[o + 6] = offX; d[o + 7] = seed;
  }

  /** Rebuild the instance list from the enemy store (null → no marks). */
  update(e: EnemyStore | null): void {
    const prev = this.n; this.n = 0;
    if (e) {
      const hex = e.hex, root = e.root, daz = e.dazzle, irr = e.irradiate, sunk = e.sunk, ally = e.ally;
      if (hex || root || daz || irr) {
        for (let i = 0; i < e.count; i++) {
          if (e.state[i] === 2) continue;                              // dying
          if (sunk && sunk[i] > 0.3) continue;
          if (ally && ally[i] === 1) continue;
          const h = hex ? hex[i] : 0, d = daz ? daz[i] : 0, ir = irr ? irr[i] : 0, rt = root ? root[i] : 0;
          if (h <= 0.02 && d <= 0.02 && ir <= 0.02 && rt <= 0.02) continue;
          const x = e.x[i], z = e.z[i], rad = Math.max(0.35, e.radius[i]), seed = ((e.id[i] * 0.6180339887) % 1);
          if (rt > 0.02) this.push(x, e.y[i] + 0.06, z, 1, rad * 1.1 + 0.2, Math.min(1, rt * 1.5), 0, seed);
          const nh = (h > 0.02 ? 1 : 0) + (d > 0.02 ? 1 : 0) + (ir > 0.02 ? 1 : 0);
          if (nh === 0) continue;
          const y = e.y[i] + Math.max(1.7, rad * 3.4) + 0.5 + e.airborne[i] * 1.2, sz = 0.36, gap = 0.78;
          let k = 0; const base = -(nh - 1) * 0.5 * gap;
          if (h > 0.02) { this.push(x, y, z, 0, sz, Math.min(1, h * 1.5), base + gap * k++, seed); }
          if (d > 0.02) { this.push(x, y, z, 2, sz * 1.35, Math.min(1, d * 1.5), base + gap * k++, seed); }
          if (ir > 0.02) { this.push(x, y, z, 3, sz * 0.9, Math.min(1, ir * 1.5), base + gap * k++, seed); }
        }
      }
    }
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = this.n;
    if (this.n > 0 || prev > 0) {
      this.buf.clearUpdateRanges();
      if (this.n > 0) { this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; }
    }
  }
}
