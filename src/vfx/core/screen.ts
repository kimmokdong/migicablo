// Screen layer: (1) pooled distortion meshes rendered into engine.distortScene (they output signed RG screen-UV
// offsets; the engine composites them as UV distortion) — expanding shockwave rings, heat-haze columns and
// gravitational lenses; (2) Feedback: budgeted wrappers around engine.flash and CameraRig shake/kick so stacked
// effects never produce excessive shake or flash.
import * as THREE from 'three';
import { VU } from './textures';
import { VFX_COMMON } from './glsl';
import { Geo } from './geometry';

export const enum DistortKind { Shock = 0, Haze = 1, Lens = 2 }

const VERT = /* glsl */ `
${VFX_COMMON}
uniform float uKind; uniform vec3 uCenter; uniform vec2 uSize;
varying vec2 vUv; varying vec4 vClip; varying vec4 vCClip;
void main() {
  vUv = uv;
  vec4 wp;
  if (uKind < 0.5) {
    wp = modelMatrix * vec4(position, 1.0);
  } else if (uKind < 1.5) {        // upright billboard column: quad x∈[-0.5,0.5], y∈[0,1]
    vec3 vd = normalize(cameraPosition - uCenter);
    vec3 rgt = normalize(cross(vec3(0.0, 1.0, 0.0), vd));
    wp = vec4(uCenter + rgt * position.x * uSize.x + vec3(0.0, (position.y + 0.5) * uSize.y, 0.0), 1.0);
  } else {                         // spherical billboard
    wp = vec4(uCenter + camRightWS() * position.x * uSize.x + camUpWS() * position.y * uSize.x, 1.0);
  }
  vClip = projectionMatrix * viewMatrix * wp;
  vCClip = projectionMatrix * viewMatrix * vec4(uCenter, 1.0);
  gl_Position = vClip;
}
`;
const FRAG = /* glsl */ `
${VFX_COMMON}
uniform float uKind, uStrength, uRadius, uWidth, uSwirl;
varying vec2 vUv; varying vec4 vClip; varying vec4 vCClip;
void main() {
  vec2 ndc = vClip.xy / vClip.w, c = vCClip.xy / max(vCClip.w, 1e-4);
  vec2 d = ndc - c; float dl = length(d); vec2 dir = dl > 1e-5 ? d / dl : vec2(0.0);
  vec2 off = vec2(0.0);
  if (uKind < 0.5) {
    float v = vUv.y;
    float prof = exp(-pow((v - uRadius) / max(uWidth, 0.005), 2.0));
    off = -dir * prof * uStrength;
  } else if (uKind < 1.5) {
    vec2 q = vUv;
    float m = sin(q.x * 3.14159) * smoothstep(0.0, 0.15, q.y) * (1.0 - smoothstep(0.6, 1.0, q.y));
    vec2 n = vec2(texture2D(tNoise, vec2(q.x * 0.8, q.y * 1.4 - uVfxTime * 0.9)).r, texture2D(tNoise, vec2(q.x * 0.8 + 0.37, q.y * 1.4 - uVfxTime * 1.1)).g) - 0.5;
    off = n * m * uStrength;
  } else {
    vec2 q = vUv * 2.0 - 1.0; float r = length(q);
    float f = (1.0 - smoothstep(0.0, 1.0, r)) * smoothstep(0.0, 0.25, r);
    off = (-dir * f + vec2(-dir.y, dir.x) * f * uSwirl) * uStrength;
  }
  gl_FragColor = vec4(off * 0.5, 0.0, 1.0);
}
`;

export class DistortFx {
  readonly mesh: THREE.Mesh;
  readonly u = {
    ...VU, uKind: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(1, 1) },
    uStrength: { value: 0 }, uRadius: { value: 0 }, uWidth: { value: 0.1 }, uSwirl: { value: 0 },
  };
  kind: DistortKind = DistortKind.Shock;
  active = false; gen = 0; spawn = 0; life = 1e9; strength = 0; maxR = 1;
  constructor(readonly screen: Screen) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(Geo.quad(), mat);
    this.mesh.frustumCulled = false;
  }
  /** move a sustained distortion (haze/lens centre = base of column / centre of lens) */
  at(x: number, y: number, z: number): this { this.u.uCenter.value.set(x, y, z); this.mesh.position.set(x, y, z); return this; }
  release(): void { this.screen.free(this); }
}
class NullDistort extends DistortFx { override release(): void {} }

export class Screen {
  private pool: DistortFx[] = [];
  private live: DistortFx[] = [];
  readonly nullFx: DistortFx;
  enabled = true;
  constructor(private scene: THREE.Scene, private max = 48) { this.nullFx = new NullDistort(this); }

  private take(kind: DistortKind): DistortFx {
    if (!this.enabled || this.live.length >= this.max) return this.nullFx;
    const fx = this.pool.pop() ?? new DistortFx(this);
    fx.kind = kind; fx.active = true; fx.gen++; fx.u.uKind.value = kind; fx.life = 1e9; fx.spawn = this.now;
    fx.mesh.geometry = kind === DistortKind.Shock ? Geo.disc(64, 12) : Geo.quad();
    fx.mesh.rotation.set(0, 0, 0); fx.mesh.scale.set(1, 1, 1);
    this.live.push(fx); this.scene.add(fx.mesh);
    return fx;
  }
  now = 0;
  /** Expanding ground shockwave ring: radius grows 0 → maxRadius over life (ease-out), strength fades. */
  shock(x: number, y: number, z: number, maxRadius: number, strength = 0.04, life = 0.5, width = 0.12): DistortFx {
    const fx = this.take(DistortKind.Shock); if (fx === this.nullFx) return fx;
    fx.at(x, y + 0.1, z); fx.mesh.scale.set(maxRadius, 1, maxRadius);
    fx.life = life; fx.strength = strength; fx.u.uWidth.value = width; fx.u.uRadius.value = 0; fx.u.uStrength.value = strength;
    return fx;
  }
  /** Sustained heat-haze column (width × height m); move with fx.at(), set fx.u.uStrength.value, release when done. */
  haze(x: number, y: number, z: number, width: number, height: number, strength = 0.012): DistortFx {
    const fx = this.take(DistortKind.Haze); fx.at(x, y, z); fx.u.uSize.value.set(width, height); fx.u.uStrength.value = strength; fx.strength = strength;
    return fx;
  }
  /** Sustained gravitational lens (radial pull + optional swirl) of world radius `radius`. */
  lens(x: number, y: number, z: number, radius: number, strength = 0.03, swirl = 0.4): DistortFx {
    const fx = this.take(DistortKind.Lens); fx.at(x, y, z); fx.u.uSize.value.set(radius * 2, radius * 2); fx.u.uStrength.value = strength; fx.u.uSwirl.value = swirl; fx.strength = strength;
    return fx;
  }
  free(fx: DistortFx): void {
    if (!fx.active) return; fx.active = false;
    const i = this.live.indexOf(fx); if (i >= 0) { this.live[i] = this.live[this.live.length - 1]; this.live.pop(); }
    this.scene.remove(fx.mesh); this.pool.push(fx);
  }
  update(now: number): void {
    this.now = now;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const fx = this.live[i];
      if (fx.life > 1e8) continue;
      const t = (now - fx.spawn) / fx.life;
      if (t >= 1) { this.free(fx); continue; }
      if (fx.kind === DistortKind.Shock) { fx.u.uRadius.value = 1 - Math.pow(1 - t, 3); fx.u.uStrength.value = fx.strength * (1 - t); }
    }
  }
  clear(): void { for (let i = this.live.length - 1; i >= 0; i--) this.free(this.live[i]); }
  get count(): number { return this.live.length; }
}

// ---------------------------------------------------------------------------------------------------------------
export interface ShakeTarget { addShake(amount: number): void; addKick(x: number, z: number, amount: number): void; }
export interface FlashTarget { flash(color: THREE.ColorRepresentation, amount: number): void; }

/** Budgeted screen feedback. Per-frame caps + a rolling 0.5 s budget so 40 explosions ≠ 40× shake. */
export class Feedback {
  rig: ShakeTarget | null = null;
  /** user/accessibility multipliers */
  shakeScale = 1; flashScale = 1;
  private frameShake = 0; private frameKick = 0; private frameFlash = 0;
  private rolling = 0; private rollingFlash = 0;
  private kx = 0; private kz = 0;
  private flashCol = new THREE.Color(); private flashBest = 0;
  static readonly MAX_SHAKE_FRAME = 0.28; static readonly MAX_SHAKE_ROLL = 0.7;
  static readonly MAX_KICK_FRAME = 0.35; static readonly MAX_FLASH = 0.22; static readonly MAX_FLASH_ROLL = 0.45;
  constructor(private engine: FlashTarget) {}
  /** trauma-style shake (0.05 small hit … 0.3 big explosion) */
  shake(amount: number): void { this.frameShake += amount * this.shakeScale; }
  /** directional camera kick away from (dx,dz) unit direction */
  kick(dx: number, dz: number, amount: number): void { this.kx += dx * amount; this.kz += dz * amount; this.frameKick += Math.abs(amount); }
  /** additive screen flash (0.05 … 0.2); the brightest request of the frame wins the colour */
  flash(r: number, g: number, b: number, amount: number): void {
    amount *= this.flashScale;
    if (amount > this.flashBest) { this.flashBest = amount; this.flashCol.setRGB(r, g, b); }
    this.frameFlash += amount;
  }
  update(dt: number): void {
    this.rolling = Math.max(0, this.rolling - dt * (Feedback.MAX_SHAKE_ROLL / 0.5));
    this.rollingFlash = Math.max(0, this.rollingFlash - dt * (Feedback.MAX_FLASH_ROLL / 0.5));
    if (this.frameShake > 0 && this.rig) {
      const room = Math.max(0, Feedback.MAX_SHAKE_ROLL - this.rolling);
      const s = Math.min(this.frameShake, Feedback.MAX_SHAKE_FRAME, room);
      if (s > 0) { this.rig.addShake(s); this.rolling += s; }
    }
    if (this.frameKick > 0 && this.rig) {
      const l = Math.hypot(this.kx, this.kz);
      if (l > 1e-4) { const k = Math.min(l, Feedback.MAX_KICK_FRAME) / l; this.rig.addKick(this.kx * k, this.kz * k, 1); }
    }
    if (this.frameFlash > 0) {
      const room = Math.max(0, Feedback.MAX_FLASH_ROLL - this.rollingFlash);
      const f = Math.min(this.frameFlash, Feedback.MAX_FLASH, room);
      if (f > 0.005) { this.engine.flash(this.flashCol, f); this.rollingFlash += f; }
    }
    this.frameShake = this.frameKick = this.frameFlash = this.flashBest = 0; this.kx = this.kz = 0;
  }
}
