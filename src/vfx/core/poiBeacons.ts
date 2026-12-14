// POI beacons: one visual language for "this does something" on every functional point of interest (chests, altars,
// crucible, cursed altar, spring, tablet, resonance crystal, core; the seal device shows only the emblem — its ring and
// column are the sealField visual). Per POI, up to three instances of ONE instanced quad mesh (one draw call):
//   pillar  — slim soft light column in the kind's colour, visible from far away, slow shimmer (cylindrical billboard)
//   halo    — a calm ground ring around the device footprint
//   emblem  — a floating round badge with the kind's emblem (painted `public/assets/ui/poi_<kind>.webp` when present,
//             else a procedural glyph), drawn from one canvas atlas
// States come from the sim's `poi` events (used / channel / paused / done / open / boss): used → spent (no pillar, no halo,
// a dim grey ring + small grey emblem stay so the spot reads "already taken"); the core is LOCKED (dim, grey emblem,
// no pillar) until 'open'. Decorative props are never POIs, so they get nothing. No per-frame allocations: instance data
// is rebuilt only when a state changes; animation runs in the shader on the shared VFX clock.
import * as THREE from 'three';
import type { PoiView } from '../../sim/api';
import UI_FILES from 'virtual:ui-art-manifest';
import type { WorldData, PoiKind } from '../../world/types';
import { VU } from './textures';

const STRIDE = 12;      // a0: pos xyz, type · a1: w, h, cell, alpha · a2: rgb, flags (1 = desaturate)
const CAP = 192;
const CELL = 256, COLS = 4;

/** kinds that get a beacon (order = atlas cell) */
const SEAL_DONE: [number, number, number] = [0.35, 1.15, 1.05];
const KINDS = ['chest', 'guardedChest', 'altar', 'crucible', 'cursedAltar', 'spring', 'tablet', 'resCrystal', 'core', 'seal'] as const;
const ROWS = Math.ceil(KINDS.length / COLS);
type BKind = typeof KINDS[number];
interface KindLook { col: [number, number, number]; foot: number; top: number; pillar: number }
// colour (HDR-ish), footprint radius (m, halo), device top (m, emblem sits above), pillar height (m)
const LOOK: Record<BKind, KindLook> = {
  chest:        { col: [1.35, 1.0, 0.35], foot: 1.3, top: 1.2, pillar: 9 },
  guardedChest: { col: [1.45, 0.55, 0.18], foot: 2.0, top: 1.9, pillar: 10 },
  altar:        { col: [1.0, 0.85, 1.35], foot: 1.9, top: 1.7, pillar: 9 },
  crucible:     { col: [0.3, 1.15, 1.05], foot: 4.2, top: 1.8, pillar: 11 },
  cursedAltar:  { col: [0.75, 0.3, 1.35], foot: 1.9, top: 1.9, pillar: 9 },
  spring:       { col: [0.35, 1.3, 0.6], foot: 2.7, top: 2.4, pillar: 9 },
  tablet:       { col: [0.85, 0.95, 1.3], foot: 1.3, top: 2.5, pillar: 8 },
  resCrystal:   { col: [0.55, 0.75, 1.5], foot: 1.3, top: 4.4, pillar: 9 },
  core:         { col: [1.4, 1.15, 0.7], foot: 7.6, top: 13.5, pillar: 22 },
  seal:         { col: [1.3, 0.95, 0.35], foot: 0, top: 5.6, pillar: 0 },
};
const ELEM_COL: Record<string, [number, number, number]> = {
  fire: [1.5, 0.55, 0.15], water: [0.3, 0.7, 1.5], ice: [0.6, 1.1, 1.5], lightning: [1.2, 1.1, 0.4], poison: [0.55, 1.3, 0.25],
  wind: [0.45, 1.3, 1.0], earth: [1.1, 0.75, 0.35], light: [1.4, 1.25, 0.7], dark: [0.7, 0.35, 1.3], gravity: [0.7, 0.45, 1.35],
};

const VERT = /* glsl */ `
attribute vec4 a0; attribute vec4 a1; attribute vec4 a2;
uniform float uVfxTime;
varying vec2 vUv; varying float vType; varying vec4 vA1; varying vec4 vA2; varying float vSeed;
void main() {
  vUv = position.xy + 0.5; vType = a0.w; vA1 = a1; vA2 = a2; vSeed = fract(a0.x * 0.137 + a0.z * 0.311);
  vec3 base = a0.xyz;
  if (a0.w < 0.5) {
    // pillar: vertical quad turned toward the camera around Y
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + vec3(1e-4, 0.0, 0.0));
    vec3 wp = base + right * (position.x * a1.x) + vec3(0.0, (position.y + 0.5) * a1.y, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  } else if (a0.w < 1.5 || a0.w > 2.5) {
    // halo / spent ring: flat on the ground
    vec3 wp = base + vec3(position.x * a1.x * 2.0, 0.06, position.y * a1.x * 2.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  } else {
    // emblem badge: camera-facing, gentle bob
    float bob = sin(uVfxTime * 1.6 + vSeed * 6.28) * 0.12 * a1.w;
    vec4 mv = viewMatrix * vec4(base + vec3(0.0, bob, 0.0), 1.0);
    mv.xy += position.xy * a1.x;
    gl_Position = projectionMatrix * mv;
  }
}`;

const FRAG = /* glsl */ `
uniform float uVfxTime; uniform sampler2D tAtlas;
varying vec2 vUv; varying float vType; varying vec4 vA1; varying vec4 vA2; varying float vSeed;
void main() {
  float t = uVfxTime, alpha = vA1.w;
  vec3 col = vA2.rgb;
  if (vType < 0.5) {
    // pillar: soft core falling off sideways and upward, slow shimmer bands rising
    float u = (vUv.x - 0.5) * 2.0, v = vUv.y;
    float core = exp(-u * u * 7.0), fall = pow(1.0 - v, 1.4) * smoothstep(0.0, 0.06, v);
    float bands = 0.75 + 0.25 * sin(v * 9.0 - t * 1.4 + vSeed * 6.28);
    float a = core * fall * bands * alpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(col * a * 1.35, a * 0.5);                       // additive + some coverage: keeps its colour on pale daylight ground
  } else if (vType < 1.5) {
    // halo: calm ring + faint fill, slow breathing
    float r = length(vUv - 0.5) * 2.0;
    if (r > 1.0) discard;
    float br = 0.85 + 0.15 * sin(t * 1.3 + vSeed * 6.28);
    float ring = 1.0 - smoothstep(0.06, 0.12, abs(r - 0.84));
    float fill = (1.0 - smoothstep(0.2, 0.84, r)) * 0.18;
    float a = (ring * 0.85 + fill) * alpha * br;
    if (a < 0.003) discard;
    gl_FragColor = vec4(col * a * 1.2, a * 0.7);
  } else if (vType < 2.5) {
    // emblem badge: dark translucent disc + coloured rim + emblem from the atlas
    vec2 p = vUv - 0.5; float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float cell = vA1.z; vec2 cuv = vec2(mod(cell, ${COLS}.0), floor(cell / ${COLS}.0));
    vec2 auv = vec2((cuv.x + vUv.x) / ${COLS}.0, 1.0 - (cuv.y + 1.0 - vUv.y) / ${ROWS}.0);
    vec4 em = texture2D(tAtlas, auv);
    float disc = (1.0 - smoothstep(0.9, 0.96, r)) * 0.62;
    float rim = 1.0 - smoothstep(0.035, 0.07, abs(r - 0.92));
    vec3 c = mix(vec3(0.03, 0.025, 0.04), col * 0.9, rim);
    float a = max(disc, rim);
    vec3 e = em.rgb;
    if (vA2.w > 0.5) { float g = dot(e, vec3(0.3, 0.55, 0.15)); e = vec3(g) * 0.55; c = mix(c, vec3(dot(c, vec3(0.33))), 0.8); }
    c = mix(c, e, em.a);
    a = max(a, em.a) * alpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(c * a, a);
  } else {
    // spent: a dim grey dashed ring
    float r = length(vUv - 0.5) * 2.0;
    if (r > 1.0) discard;
    vec2 q = vUv - 0.5; float ang = atan(q.y, q.x);
    float dash = step(0.45, fract(ang / 6.2831853 * 16.0));
    float ring = (1.0 - smoothstep(0.03, 0.06, abs(r - 0.86))) * dash;
    float a = ring * alpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vec3(0.22, 0.21, 0.2) * a, a * 0.6);
  }
}`;

const S_IDLE = 0, S_USED = 1, S_OPEN = 2, S_LOCKED = 3, S_BUSY = 4;

export class PoiBeacons {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(CAP * STRIDE);
  private buf: THREE.InstancedInterleavedBuffer;
  private n = 0;
  private atlas: HTMLCanvasElement | null = null;
  private tex: THREE.Texture;
  private world: WorldData | null = null;
  private state = new Uint8Array(0);
  private idIndex = new Map<number, number>();
  private dirty = false;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a0', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute('a1', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    g.setAttribute('a2', new THREE.InterleavedBufferAttribute(this.buf, 4, 8));
    g.instanceCount = 0;
    this.tex = this.buildAtlas();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uVfxTime: VU.uVfxTime, tAtlas: { value: this.tex } }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 25; this.mesh.name = 'vfx.poiBeacons';
  }

  // ---- emblem atlas -------------------------------------------------------------------------------------------------
  private buildAtlas(): THREE.Texture {
    if (typeof document === 'undefined') { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; }
    const cv = document.createElement('canvas'); cv.width = CELL * COLS; cv.height = CELL * ROWS;
    this.atlas = cv;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    KINDS.forEach((k, i) => drawGlyph(ctx, k, (i % COLS) * CELL, Math.floor(i / COLS) * CELL));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    // painted emblems replace the glyph of their cell when the file exists (manifest = files in public/assets/ui)
    const present = new Set<string>(UI_FILES as string[]);
    const base = new URL(`${import.meta.env.BASE_URL}assets/ui/`, document.baseURI).href;
    KINDS.forEach((k, i) => {
      const file = `poi_${k}.webp`;
      if (!present.has(file)) return;
      const img = new Image(); img.decoding = 'async';
      img.onload = () => {
        const x = (i % COLS) * CELL, y = Math.floor(i / COLS) * CELL, s = CELL * 0.74;
        ctx.clearRect(x, y, CELL, CELL);
        ctx.drawImage(img, x + (CELL - s) / 2, y + (CELL - s) / 2, s, s);
        tex.needsUpdate = true;
      };
      img.onerror = () => { /* keep the procedural glyph */ };
      img.src = base + file;
    });
    return tex;
  }

  // ---- world / state ------------------------------------------------------------------------------------------------
  setWorld(world: WorldData | null): void {
    this.world = world; this.idIndex.clear();
    const n = world ? world.pois.length : 0;
    this.state = new Uint8Array(n);
    if (world) for (let k = 0; k < n; k++) { const p = world.pois[k]; this.idIndex.set(p.id, k); if (p.kind === 'core') this.state[k] = S_LOCKED; }
    this.dirty = true;
  }
  /** sim.poiViews() (cached by the sim, cheap): a crucible with nothing to evolve and a locked core show dimmed (grey
   *  halo + desaturated emblem, no pillar); they light up again as soon as they become usable. */
  setViews(views: readonly PoiView[]): void {
    for (let i = 0; i < views.length; i++) {
      const v = views[i]; if (v.kind === 'seal' || v.kind === 'start') continue;
      const k = this.idIndex.get(v.id); if (k === undefined) continue;
      const cur = this.state[k];
      if (cur === S_USED || cur === S_BUSY || (v.kind === 'core' && cur === S_OPEN)) continue;
      const dim = v.state === 'locked' || v.reason === 'poi.crucibleEmpty';
      const s = dim ? S_LOCKED : v.kind === 'core' ? (v.usable ? S_OPEN : cur) : S_IDLE;
      if (s !== cur) { this.state[k] = s; this.dirty = true; }
    }
  }
  /** sim `poi` event: state ∈ used | channel | paused | done | open | boss */
  onPoi(id: number, state: string): void {
    const k = this.idIndex.get(id); if (k === undefined) return;
    const s = state === 'used' || state === 'done' || state === 'boss' ? S_USED : state === 'open' ? S_OPEN : state === 'channel' ? S_BUSY : state === 'paused' ? S_IDLE : this.state[k];
    if (s !== this.state[k]) { this.state[k] = s; this.dirty = true; }
  }

  private push(x: number, y: number, z: number, type: number, w: number, h: number, cell: number, alpha: number, c: readonly number[], k: number, flags: number): void {
    if (this.n >= CAP) return;
    const d = this.data, o = this.n++ * STRIDE;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = type; d[o + 4] = w; d[o + 5] = h; d[o + 6] = cell; d[o + 7] = alpha;
    d[o + 8] = c[0] * k; d[o + 9] = c[1] * k; d[o + 10] = c[2] * k; d[o + 11] = flags;
  }

  /** Rebuild the instance list when something changed (cheap: a few dozen POIs, only on state changes). */
  update(): void {
    if (!this.dirty) return;
    this.dirty = false; this.n = 0;
    const w = this.world;
    if (w) {
      for (let k = 0; k < w.pois.length; k++) {
        const p = w.pois[k], cell = KINDS.indexOf(p.kind as BKind);
        if (cell < 0) continue;                        // 'start' and anything decorative: nothing
        const L = LOOK[p.kind as Exclude<PoiKind, 'start'>], st = this.state[k];
        const col = p.kind === 'altar' && p.element && ELEM_COL[p.element] ? ELEM_COL[p.element] : L.col;
        const ey = p.y + L.top + (p.kind === 'core' ? 0.5 : 1.5), big = p.kind === 'core' ? 3.4 : 2.0;
        if (p.kind === 'seal') {
          // the seal draws its own ring / column; the badge marks it as an objective until it is running or done
          if (st === S_IDLE) this.push(p.x, ey + 0.8, p.z, 2, 2.2, 0, cell, 1, col, 1, 0);
          // done (held for the rest of the run): a calm teal halo + a small teal emblem, readable from far away
          else if (st === S_USED) { this.push(p.x, p.y, p.z, 1, 4.2, 0, cell, 0.9, SEAL_DONE, 1, 0); this.push(p.x, ey + 0.6, p.z, 2, 1.6, 0, cell, 0.9, SEAL_DONE, 1, 0); }
          continue;
        }
        if (st === S_USED) {
          if (p.kind === 'core') continue;
          this.push(p.x, p.y, p.z, 3, Math.max(1.1, L.foot), 0, cell, 0.8, col, 1, 0);
          this.push(p.x, p.y + L.top + 0.6, p.z, 2, big * 0.7, 0, cell, 0.55, col, 1, 1);
        } else if (st === S_LOCKED) {
          this.push(p.x, p.y, p.z, 1, L.foot, 0, cell, 0.35, [0.5, 0.5, 0.55], 1, 0);
          this.push(p.x, ey, p.z, 2, big, 0, cell, 0.75, col, 1, 1);
        } else {
          const strong = st === S_OPEN ? 1.4 : 1;
          this.push(p.x, p.y, p.z, 0, p.kind === 'core' ? 2.8 : 1.3, L.pillar * strong, cell, 0.7 * strong, col, 1, 0);
          this.push(p.x, p.y, p.z, 1, L.foot + 0.4, 0, cell, 0.9, col, 1, 0);
          this.push(p.x, ey, p.z, 2, big, 0, cell, 1, col, 1, 0);
        }
      }
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.buf.clearUpdateRanges();
    if (this.n > 0) { this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; }
  }
}

// ---- procedural glyphs (fallback emblems): bold white shapes with a dark outline, centred in a 256 px cell ------------
function drawGlyph(c: CanvasRenderingContext2D, kind: BKind, x0: number, y0: number): void {
  const cx = x0 + CELL / 2, cy = y0 + CELL / 2, s = CELL / 256;
  c.save(); c.translate(cx, cy); c.scale(s, s);
  c.lineJoin = 'round'; c.lineCap = 'round';
  const path = (): void => {
    c.beginPath();
    switch (kind) {
      case 'chest': case 'guardedChest':
        c.rect(-62, -18, 124, 70); c.moveTo(-62, -18); c.quadraticCurveTo(0, -78, 62, -18); c.moveTo(-62, 8); c.lineTo(62, 8);
        c.rect(-12, 0, 24, 26);
        if (kind === 'guardedChest') { c.moveTo(-84, -70); c.lineTo(84, 62); c.moveTo(84, -70); c.lineTo(-84, 62); }
        break;
      case 'altar': c.moveTo(-70, 60); c.lineTo(70, 60); c.lineTo(48, 20); c.lineTo(-48, 20); c.closePath();
        c.moveTo(0, 10); c.bezierCurveTo(-34, -18, -8, -44, 0, -78); c.bezierCurveTo(8, -44, 34, -18, 0, 10); break;
      case 'crucible': c.moveTo(-74, -30); c.lineTo(74, -30); c.bezierCurveTo(70, 40, 40, 62, 0, 62); c.bezierCurveTo(-40, 62, -70, 40, -74, -30);
        c.moveTo(-30, -48); c.lineTo(-18, -70); c.moveTo(0, -46); c.lineTo(0, -76); c.moveTo(30, -48); c.lineTo(18, -70); break;
      case 'cursedAltar': c.arc(0, -10, 50, 0, Math.PI * 2); c.moveTo(-22, -16); c.arc(-20, -16, 11, 0, Math.PI * 2); c.moveTo(31, -16); c.arc(20, -16, 11, 0, Math.PI * 2);
        c.moveTo(-26, 40); c.lineTo(-26, 64); c.moveTo(0, 40); c.lineTo(0, 66); c.moveTo(26, 40); c.lineTo(26, 64); break;
      case 'spring': c.moveTo(0, -78); c.bezierCurveTo(30, -36, 58, -6, 58, 22); c.arc(0, 22, 58, 0, Math.PI); c.bezierCurveTo(-58, -6, -30, -36, 0, -78);
        c.moveTo(-12, 26); c.lineTo(12, 26); c.moveTo(0, 14); c.lineTo(0, 38); break;
      case 'tablet': c.moveTo(-50, 70); c.lineTo(-50, -40); c.arc(0, -40, 50, Math.PI, 0); c.lineTo(50, 70); c.closePath();
        c.moveTo(-28, -30); c.lineTo(28, -30); c.moveTo(-28, -2); c.lineTo(28, -2); c.moveTo(-28, 26); c.lineTo(16, 26); break;
      case 'resCrystal': c.moveTo(0, -82); c.lineTo(42, -20); c.lineTo(0, 82); c.lineTo(-42, -20); c.closePath(); c.moveTo(-42, -20); c.lineTo(42, -20); c.moveTo(0, -82); c.lineTo(0, 82); break;
      case 'core': c.arc(0, 0, 70, 0, Math.PI * 2); c.moveTo(42, 0); c.arc(0, 0, 42, 0, Math.PI * 2); c.moveTo(14, 0); c.arc(0, 0, 14, 0, Math.PI * 2);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; c.moveTo(Math.cos(a) * 46, Math.sin(a) * 46); c.lineTo(Math.cos(a) * 66, Math.sin(a) * 66); } break;
      case 'seal': c.arc(0, 0, 66, 0, Math.PI * 2);
        for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3, b = a + Math.PI * 2 / 3; c.moveTo(Math.cos(a) * 66, Math.sin(a) * 66); c.lineTo(Math.cos(b) * 66, Math.sin(b) * 66); } break;
    }
  };
  path(); c.strokeStyle = 'rgba(10,8,14,0.95)'; c.lineWidth = 30; c.stroke();
  path(); c.strokeStyle = '#ffffff'; c.lineWidth = 13; c.stroke();
  c.restore();
}
