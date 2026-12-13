// Ribbon / trail layer: camera-facing (or ground-flat) strips built from polylines. All ribbons of a pool live in ONE
// dynamic vertex buffer (fixed slots of MAXP points) → one draw call per pool. Vertices hold the polyline centre +
// tangent; expansion to a strip happens in the vertex shader, so a static ribbon never re-uploads while the camera moves.
// Fades over life are computed on the GPU from spawn time / life.
import * as THREE from 'three';
import { VU } from './textures';
import { VFX_COMMON } from './glsl';
import type { Budget } from './budget';

export const RIBBON_MAXP = 48;
const VSTRIDE = 28;
const VPS = RIBBON_MAXP * 2;              // vertices per slot

export const enum RibbonTex { Plain = 0, Flame = 1, Electric = 2, Wind = 3, Prism = 4 }
export const enum Facing { Camera = 0, Ground = 1 }

const VERT = /* glsl */ `
${VFX_COMMON}
attribute vec4 b0, b1, b2, b3, b4, b5, b6;
varying vec4 vHalo; varying vec4 vCore; varying vec4 vP; varying vec4 vQ;
void main() {
  float age = uVfxTime - b5.x;
  // 폭이 0인 끝점도 실제 위치에 있어야 마지막 삼각형이 가늘게 닫힌다.
  if (b5.y <= 0.0 || age < 0.0 || age > b5.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 pos = b0.xyz, tan = b1.xyz;
  vec3 s;
  if (b6.w > 0.5) s = cross(tan, vec3(0.0, 1.0, 0.0));
  else s = cross(tan, normalize(cameraPosition - pos));
  float l = length(s); s = l > 1e-5 ? s / l : vec3(0.0, 1.0, 0.0);
  vec3 wp = pos + s * b1.w * b0.w;
  if (b6.w > 0.5) wp.y += 0.03;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  float fade = smoothstep(0.0, max(b5.z, 1e-4), age) * (1.0 - smoothstep(b5.y - b5.w, b5.y, age));
  vHalo = vec4(b3.rgb, b3.a * fade);
  vCore = b4;
  vP = vec4(b2.x, b0.w, b2.z, b2.w);       // u (m), side, seed, noise amount
  vQ = vec4(b6.xyz,b2.y);                  // scroll, uvScale, tex mode, length fraction
}
`;
const FRAG = /* glsl */ `
${VFX_COMMON}
varying vec4 vHalo; varying vec4 vCore; varying vec4 vP; varying vec4 vQ;
void main() {
  float mode = vQ.z;
  float u = vP.x*vQ.y, t = uVfxTime*vQ.x;
  float y = vP.y;
  // 가장자리는 고정하고 중심만 물결치게 해 좁은 궤적에서도 잘리지 않게 한다.
  if (mode > 0.5 && mode < 3.5) {
    float shift = mode < 1.5 ? 0.27 : mode < 2.5 ? 0.11 : 0.17;
    y += (1.0-y*y)*shift*vP.w*sin(5.3*u-3.4*t+6.28*vP.z);
  }
  float x = abs(y);
  // body profile: flame/wind ribbons are broad sheets with soft edges; plain/electric are glowing lines
  float halo = mode > 0.5 && mode < 1.5 ? 1.0 - smoothstep(0.45, 1.0, x) : pow(max(1.0 - x, 0.0), 1.6);
  float feather = clamp(0.49*fwidth(vP.y),0.002,0.36);
  float width = max(vCore.a, 0.001);
  float core = (1.0 - smoothstep(width * 0.45 - feather, width + feather, x))
             * min(1.0, vCore.a / max(feather, 0.001));
  float a = halo;
  vec3 hc = vHalo.rgb;
  vec3 filament = vec3(0.0);
  if (mode > 3.5) {
    // 프리즘 광선은 백색 심 주위로 분광된 두 가닥이 교차한다.
    float phase = u*4.1+t*2.92;
    float f = sin(phase)*0.6;
    float lw = max(0.045,feather);
    vec2 line = 1.0-smoothstep(vec2(0.011),vec2(0.055+lw),abs(vec2(y-f,y+f)));
    float pulse = pow(max(0.0,cos(phase*0.46)),9.0);
    filament = (vec3(0.14,0.63,1.29)*line.x+vec3(1.59,0.37,0.085)*line.y)
             * (0.77+pulse*0.78)*min(1.0,0.18/lw);
    hc *= 0.72+0.42*pulse;
  } else if (vP.w > 0.0) {
    float n;
    if (mode < 1.5) {
      float st = texture2D(tNoise2,vec2(y*0.22+vP.z,u*0.45-t)).r;
      float fb = texture2D(tNoise,vec2(u*0.3-t*0.6,y*0.25+vP.z*1.3)).r;
      float body = st*0.65+fb*0.75-x*0.55;
      n = smoothstep(0.42,0.78,body);
      hc *= 0.55+0.9*smoothstep(0.4,0.95,body);
      if (mode > 0.5) {
        float tongue = texture2D(tNoise2,vec2(y*0.61+0.17*fb+vP.z,u*0.29-t*0.8)).r;
        n = smoothstep(0.26,0.65,body+0.41*tongue-0.09);
        hc = mix(hc*vec3(1.0,0.44,0.24),hc*vec3(1.27,1.62,1.16),n);
        filament = vCore.rgb*halo*0.52*smoothstep(0.6,0.91,tongue+0.21*fb);
      }
    } else if (mode < 2.5) {
      float fb = texture2D(tNoise,vec2(u*0.6-t*3.0,vP.z+floor(uVfxTime*24.0)*0.137)).g;
      n = 0.53+0.81*fb;
      float streamer = abs(y-(fb-0.5)*1.49);
      filament = vCore.rgb*(1.0-smoothstep(0.019,0.078+feather,streamer))
               * min(0.51,0.036/feather) * smoothstep(0.16,0.4,x);
      hc *= vec3(0.77,0.87,1.0);
    } else {
      float st = texture2D(tNoise2,vec2(y*0.24+vP.z,u*0.25-t)).r;
      n = smoothstep(0.29,0.76,st);
      float wisp = abs(x-0.55+0.18*sin(u*4.5-t*3.7+vP.z));
      filament = hc*(1.0-smoothstep(0.017,0.08+feather,wisp))*min(0.73,0.065/feather)*n;
    }
    a *= mix(1.0,n,vP.w);
    core *= mix(1.0,n,vP.w*0.55);
  }
  vec3 col = hc*a+vCore.rgb*core+filament;
  float alpha = vHalo.a;
  if (mode > 0.5 && mode < 1.5) alpha *= 1.0-smoothstep(0.31,1.0,vQ.w);
  if (alpha*max(max(col.r,col.b),col.g) < 0.002) discard;
#ifdef ADDITIVE
  gl_FragColor = vec4(vfxHighlight(col * alpha), 0.0);
#else
  float aa = clamp(max(a, core), 0.0, 1.0) * alpha;
  gl_FragColor = vec4(col * alpha, aa);
#endif
}
`;

/** A polyline strip handle. Configure style fields, set points, then `commit()` (or use the trail helpers). */
export class Ribbon {
  readonly pts = new Float32Array(RIBBON_MAXP * 3);
  /** optional per-point width multipliers (1 by default) */
  readonly pw = new Float32Array(RIBBON_MAXP).fill(1);
  n = 0;
  /** point count at the last write (pool bookkeeping: only max(n, prevN) points are rewritten / uploaded) */
  prevN = 0;
  width = 0.2;
  taper0 = 1; taper1 = 1;              // width multiplier at start / end (linear between)
  tipSoft = 0;                         // fraction of length rounded off at both tips (0..0.5)
  halo: [number, number, number] = [1, 1, 1]; alpha = 1;    // HDR colour of the glow body
  core: [number, number, number] = [0, 0, 0]; coreWidth = 0.3;   // HDR colour of the centre line, fraction of width
  seed = 0; noise = 0; scroll = 1; uvScale = 0.5; tex: RibbonTex = RibbonTex.Plain;
  facing: Facing = Facing.Camera;
  spawn = 0; life = 1e9; fadeIn = 0; fadeOut = 0;
  uOffset = 0;                         // added to the along-coordinate (trails keep noise anchored to the world)
  active = false; gen = 0;
  // own colour arrays: callers often assign a SHARED style array to `halo` / `core` (e.g. lightning BoltStyle); the pool
  // must never reset those in place, or every later user of that style would inherit white halos / black cores.
  readonly ownHalo: [number, number, number] = [1, 1, 1];
  readonly ownCore: [number, number, number] = [0, 0, 0];
  constructor(readonly pool: RibbonPool, readonly slot: number) {}

  setPoint(i: number, x: number, y: number, z: number): void { const o = i * 3; this.pts[o] = x; this.pts[o + 1] = y; this.pts[o + 2] = z; }
  /** convenience: copy n xyz triplets */
  setPoints(src: ArrayLike<number>, n: number): void { n = Math.min(n, RIBBON_MAXP); for (let i = 0; i < n * 3; i++) this.pts[i] = src[i]; this.n = n; }
  /** Start the fade clock now with the given life (seconds) and fade-out. */
  play(now: number, life = 1e9, fadeIn = 0, fadeOut = 0): this { this.spawn = now; this.life = life; this.fadeIn = fadeIn; this.fadeOut = fadeOut; return this; }
  /** Fade out from now over `t` seconds (then the pool frees it automatically). */
  fadeAway(now: number, t: number): void { this.life = now - this.spawn + t; this.fadeOut = t; this.pool.autoFree(this); this.commit(); }

  // ---- trail helpers ------------------------------------------------------------------------------------------
  /** Push a new head position (index 0 = head). Points closer than minDist to the previous head just move the head. */
  trailPush(x: number, y: number, z: number, minDist: number, maxPoints = RIBBON_MAXP): void {
    const p = this.pts;
    if (this.n === 0) { this.setPoint(0, x, y, z); this.setPoint(1, x, y, z); this.n = 2; return; }
    const dx = x - p[3], dy = y - p[4], dz = z - p[5];
    const d0 = Math.hypot(x - p[0], y - p[1], z - p[2]);
    this.uOffset += d0;
    if (Math.hypot(dx, dy, dz) >= minDist) {
      const n = Math.min(this.n + 1, Math.min(maxPoints, RIBBON_MAXP));
      p.copyWithin(3, 0, (n - 1) * 3);
      this.n = n;
    }
    this.setPoint(0, x, y, z);
  }
  /** Move the tail toward the head (trail dissolve after the emitter stops): removes points at `rate` per second. */
  trailShrink(dt: number, rate: number): void {
    this.shrinkAcc += dt * rate;
    while (this.shrinkAcc >= 1 && this.n > 1) { this.n--; this.shrinkAcc -= 1; }
  }
  private shrinkAcc = 0;
  resetTrail(): void { this.n = 0; this.uOffset = 0; this.shrinkAcc = 0; }

  /** Write vertex data. Call after changing points or style. */
  commit(): void { this.pool.write(this); }
  release(): void { this.pool.free(this); }
}

/** No-op ribbon returned when the budget refuses a low-priority ribbon (callers never need null checks). */
class NullRibbon extends Ribbon {
  override commit(): void {}
  override release(): void {}
  override fadeAway(): void {}
}

const MERGE_GAP = 2;
const byNum = (x: number, y: number): number => x - y;

export class RibbonPool {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array;
  private buf: THREE.InterleavedBuffer;
  private ribbons: Ribbon[] = [];
  private freeList: number[] = [];
  private fading: Ribbon[] = [];
  // dirty slots → one upload range per contiguous run (a single dMin..dMax span re-uploaded megabytes every frame
  // when bolts at both ends of the pool re-jittered, which stalled the GPU pipeline for 20–60 ms on ANGLE/D3D11)
  private dirty: Uint8Array; private dirtyList: number[] = [];
  private maxUsed = -1;
  used = 0;
  readonly nullRibbon: Ribbon;
  now = 0;

  constructor(readonly capacity: number, readonly additive: boolean) {
    this.data = new Float32Array(capacity * VPS * VSTRIDE);
    this.dirty = new Uint8Array(capacity);   // per slot: points to upload (0 = clean)
    this.buf = new THREE.InterleavedBuffer(this.data, VSTRIDE).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    for (let k = 0; k < 7; k++) g.setAttribute('b' + k, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    const idx = new Uint32Array(capacity * (RIBBON_MAXP - 1) * 6);
    let o = 0;
    for (let s = 0; s < capacity; s++) for (let i = 0; i < RIBBON_MAXP - 1; i++) {
      const v = s * VPS + i * 2;
      idx[o++] = v; idx[o++] = v + 1; idx[o++] = v + 2; idx[o++] = v + 1; idx[o++] = v + 3; idx[o++] = v + 2;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...VU }, vertexShader: VERT, fragmentShader: FRAG, defines: additive ? { ADDITIVE: '' } : {},
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 32 : 22;
    this.mesh.name = additive ? 'vfx.ribbons.add' : 'vfx.ribbons.alpha';
    for (let s = capacity - 1; s >= 0; s--) { this.ribbons[s] = new Ribbon(this, s); this.freeList.push(s); }
    this.nullRibbon = new NullRibbon(this, -1);
  }

  alloc(): Ribbon | null {
    const s = this.freeList.pop();
    if (s === undefined) return null;
    const r = this.ribbons[s];
    r.active = true; r.gen++; r.n = 0; r.resetTrail(); r.pw.fill(1);
    r.width = 0.2; r.taper0 = r.taper1 = 1; r.tipSoft = 0; r.alpha = 1; r.halo = r.ownHalo; r.halo[0] = r.halo[1] = r.halo[2] = 1;
    r.core = r.ownCore; r.core[0] = r.core[1] = r.core[2] = 0; r.coreWidth = 0.3; r.seed = 0; r.noise = 0; r.scroll = 1; r.uvScale = 0.5;
    r.tex = RibbonTex.Plain; r.facing = Facing.Camera; r.spawn = this.now; r.life = 1e9; r.fadeIn = 0; r.fadeOut = 0;
    this.used++;
    if (s > this.maxUsed) { this.maxUsed = s; this.mesh.geometry.setDrawRange(0, (this.maxUsed + 1) * (RIBBON_MAXP - 1) * 6); }
    return r;
  }
  free(r: Ribbon): void {
    if (!r.active || r.slot < 0) return;
    r.active = false; r.n = 0;
    // collapse: life = 0 hides every vertex of the slot
    const base = r.slot * VPS * VSTRIDE;
    for (let v = 0; v < VPS; v++) this.data[base + v * VSTRIDE + 21] = 0;
    this.mark(r.slot, RIBBON_MAXP); r.prevN = 0;
    this.freeList.push(r.slot); this.used--;
    const fi = this.fading.indexOf(r); if (fi >= 0) { this.fading[fi] = this.fading[this.fading.length - 1]; this.fading.pop(); }
  }
  autoFree(r: Ribbon): void { if (r.slot >= 0 && this.fading.indexOf(r) < 0) this.fading.push(r); }
  private mark(s: number, pts: number): void {
    if (!this.dirty[s]) this.dirtyList.push(s);
    if (pts > this.dirty[s]) this.dirty[s] = pts;
  }

  write(r: Ribbon): void {
    if (r.slot < 0 || !r.active) return;
    const d = this.data, p = r.pts, n = Math.max(0, Math.min(r.n, RIBBON_MAXP));
    const base = r.slot * VPS * VSTRIDE;
    // cumulative length
    let total = 0;
    for (let i = 1; i < n; i++) total += Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]);
    const inv = total > 1e-6 ? 1 / total : 0;
    let acc = 0;
    const lastX = n > 0 ? p[(n - 1) * 3] : 0, lastY = n > 0 ? p[(n - 1) * 3 + 1] : 0, lastZ = n > 0 ? p[(n - 1) * 3 + 2] : 0;
    // only the live points plus whatever a longer previous write left behind (a freed slot's tail has life 0 = hidden)
    const m = Math.min(RIBBON_MAXP, Math.max(n + 1, r.prevN));
    for (let i = 0; i < m; i++) {
      let x: number, y: number, z: number, tx = 0, ty = 0, tz = 0, w = 0, t01 = 1;
      if (i < n) {
        x = p[i * 3]; y = p[i * 3 + 1]; z = p[i * 3 + 2];
        if (i > 0) acc += Math.hypot(x - p[i * 3 - 3], y - p[i * 3 - 2], z - p[i * 3 - 1]);
        const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i;
        tx = p[b * 3] - p[a * 3]; ty = p[b * 3 + 1] - p[a * 3 + 1]; tz = p[b * 3 + 2] - p[a * 3 + 2];
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        t01 = acc * inv;
        w = r.width * (r.taper0 + (r.taper1 - r.taper0) * t01) * r.pw[i];
        if (r.tipSoft > 0) {
          const e = Math.min(t01, 1 - t01) / r.tipSoft;
          if (e < 1) w *= Math.sin(Math.max(0, e) * Math.PI * 0.5);
        }
        if (n < 2) w = 0;
      } else { x = lastX; y = lastY; z = lastZ; tx = 1; }
      for (let sd = 0; sd < 2; sd++) {
        const o = base + (i * 2 + sd) * VSTRIDE;
        d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = sd === 0 ? -1 : 1;
        d[o + 4] = tx; d[o + 5] = ty; d[o + 6] = tz; d[o + 7] = w;
        d[o + 8] = r.uOffset - acc; d[o + 9] = r.taper1 < 0.1 ? t01 : 0; d[o + 10] = r.seed; d[o + 11] = r.noise;
        d[o + 12] = r.halo[0]; d[o + 13] = r.halo[1]; d[o + 14] = r.halo[2]; d[o + 15] = r.alpha;
        d[o + 16] = r.core[0]; d[o + 17] = r.core[1]; d[o + 18] = r.core[2]; d[o + 19] = r.coreWidth;
        d[o + 20] = r.spawn; d[o + 21] = r.life; d[o + 22] = r.fadeIn; d[o + 23] = r.fadeOut;
        d[o + 24] = r.scroll; d[o + 25] = r.uvScale; d[o + 26] = r.tex; d[o + 27] = r.facing;
      }
    }
    this.mark(r.slot, m); r.prevN = n + 1;
  }

  update(now: number): void {
    this.now = now;
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const r = this.fading[i];
      if (now - r.spawn > r.life) this.free(r);
    }
  }
  flush(): void {
    // Upload only what changed: dirty slots sorted, slots ≤ MERGE_GAP apart joined into one range (few bufferSubData
    // calls), each range ending at the last slot's written points. A single dMin..dMax span used to re-upload megabytes
    // whenever ribbons at both ends of the pool changed (lightning re-jitter), stalling the GPU for 20–60 ms; one range
    // per slot fixed the stalls but cost hundreds of calls a frame in busy fights.
    const L = this.dirtyList;
    if (L.length === 0) return;
    const S = VPS * VSTRIDE;
    // 장면 전환 시 reset과 update가 렌더 전에 연속 실행된다. GPU가 아직 읽지 않은
    // 범위도 다시 합쳐야 이전 주문의 궤적이 시간을 되감았을 때 되살아나지 않는다.
    for (const pending of this.buf.updateRanges) {
      const end = Math.ceil((pending.start + pending.count) / S);
      for (let slot = Math.floor(pending.start / S); slot < end; slot++) this.mark(slot, RIBBON_MAXP);
    }
    this.buf.clearUpdateRanges();
    L.sort(byNum);
    let a = L[0], b = a;
    for (let i = 1; i <= L.length; i++) {
      const sl = i < L.length ? L[i] : -1;
      if (sl >= 0 && sl - b <= MERGE_GAP) { b = sl; continue; }
      this.buf.addUpdateRange(a * S, (b - a) * S + this.dirty[b] * 2 * VSTRIDE);
      a = b = sl;
    }
    for (let i = 0; i < L.length; i++) this.dirty[L[i]] = 0;
    L.length = 0;
    this.buf.needsUpdate = true;
  }
  clear(): void { for (const r of this.ribbons) if (r.active) this.free(r); this.fading.length = 0; }
  pressure(): number { return this.used / this.capacity; }
}

/** Ribbon layer: additive + alpha pools with budget-aware allocation. */
export class Ribbons {
  readonly add: RibbonPool;
  readonly alpha: RibbonPool;
  constructor(addCap: number, alphaCap: number, private budget: Budget) {
    this.add = new RibbonPool(addCap, true);
    this.alpha = new RibbonPool(alphaCap, false);
  }
  /** Allocate a ribbon. Never returns null: when refused by the budget / pool, returns an inert NullRibbon. */
  alloc(priority: 0 | 1 | 2 | 3 = 1, blend: 'add' | 'alpha' = 'add'): Ribbon {
    const pool = blend === 'add' ? this.add : this.alpha;
    if (priority > 0 && !this.budget.allow(priority)) return pool.nullRibbon;
    return pool.alloc() ?? pool.nullRibbon;
  }
  update(now: number): void { this.add.update(now); this.alpha.update(now); }
  flush(): void { this.add.flush(); this.alpha.flush(); }
  clear(): void { this.add.clear(); this.alpha.clear(); }
  pressure(): number { return Math.max(this.add.pressure(), this.alpha.pressure()); }
  get used(): number { return this.add.used + this.alpha.used; }
}
