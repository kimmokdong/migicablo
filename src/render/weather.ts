import * as THREE from 'three';
import { GU, QUALITY } from './globals';
import type { Engine } from './engine';
import type { Weather } from '../world/types';

// Atmospheric particles that live in a box wrapped around the camera (no CPU simulation): drifting motes (always on),
// rain streaks, snow, embers/ash, mana sparks, rift flecks. Weather also drives wetness / frost / fog / wind targets.

interface Look {
  motes: number; moteColor: number; moteSize: number;       // ambient dust / mana motes
  rain: number; snow: number; sparks: number; sparkColor: number;
  wet: number; frost: number; fogMul: number; wind: number; emissive: number; exposure: number;
}
const BASE: Look = { motes: 0.55, moteColor: 0xffd9a8, moteSize: 1, rain: 0, snow: 0, sparks: 0, sparkColor: 0xb48cff, wet: 0, frost: 0, fogMul: 1, wind: 0.35, emissive: 1, exposure: 1 };
export const WEATHER_LOOK: Record<Weather, Look> = {
  clear:            { ...BASE },
  rain:             { ...BASE, motes: 0.15, rain: 1, wet: 1, fogMul: 1.6, wind: 0.5, exposure: 0.98 },
  gale:             { ...BASE, motes: 1, moteSize: 1.3, wind: 1, fogMul: 1.15 },
  coldSnap:         { ...BASE, motes: 0.2, moteColor: 0xd8ecff, snow: 1, frost: 1, fogMul: 1.5, wind: 0.45, exposure: 0.95 },
  heatWave:         { ...BASE, motes: 0.8, moteColor: 0xffb070, sparks: 0.5, sparkColor: 0xff8a3a, fogMul: 1.25, wind: 0.2, exposure: 1.06 },
  fog:              { ...BASE, motes: 0.3, moteColor: 0xd8d2e6, fogMul: 3.6, wind: 0.15, exposure: 0.93 },
  lowGravity:       { ...BASE, motes: 1, moteColor: 0xbfd6ff, moteSize: 1.6, sparks: 0.35, sparkColor: 0x9fc4ff, wind: 0.12, emissive: 1.1 },
  manaStorm:        { ...BASE, motes: 0.5, moteColor: 0xc9a8ff, sparks: 1, sparkColor: 0xb070ff, fogMul: 1.35, wind: 0.7, emissive: 1.3 },
  crystalResonance: { ...BASE, motes: 0.9, moteColor: 0xe0b8ff, moteSize: 1.2, sparks: 0.6, sparkColor: 0xd9a0ff, emissive: 1.45 },
  dimensionalRift:  { ...BASE, motes: 0.4, moteColor: 0x9a7cff, sparks: 0.8, sparkColor: 0x6a3cff, fogMul: 1.5, wind: 0.4, emissive: 1.15, exposure: 0.94 },
};

const WRAP = /* glsl */ `
uniform vec3 uBox; uniform float uTime; uniform vec4 uWind;
vec3 aaWrap(vec3 base, vec3 vel) {
  vec3 p = base * uBox + vel * uTime;
  return mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
}`;

function seeds(count: number, n = 3): THREE.InstancedBufferAttribute {
  const a = new Float32Array(count * n); let s = 1234567;
  for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; a[i] = s / 4294967296; }
  return new THREE.InstancedBufferAttribute(a, n);
}

export class WeatherFx {
  readonly group = new THREE.Group();
  private cur: Look = { ...BASE }; private target: Look = { ...BASE };
  private baseFog = GU.uFogParams.value.x; private baseEmissive = 1; private baseExposure = 1;
  private motes: THREE.Mesh; private rain: THREE.Mesh; private snow: THREE.Mesh; private sparks: THREE.Mesh;
  private density = -1;
  private windDir = new THREE.Vector2(0.8, 0.6);
  weather: Weather = 'clear';

  constructor(private engine: Engine) {
    const scale = QUALITY.ultra.vfx;
    const quad = new THREE.PlaneGeometry(1, 1);
    const mk = (count: number, box: [number, number, number], vs: string, fs: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending): THREE.Mesh => {
      const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.getAttribute('position')); g.setAttribute('uv', quad.getAttribute('uv'));
      g.setAttribute('aSeed', seeds(count, 3)); g.setAttribute('aRnd', seeds(count + 7, 3)); g.instanceCount = count;
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending, fog: false, premultipliedAlpha: blending === THREE.AdditiveBlending,
        uniforms: { uTime: GU.uTime, uWind: GU.uWind, uBox: { value: new THREE.Vector3(...box) }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(0xffffff) }, uSize: { value: 1 }, uSunDir: GU.uSunDir, uSunColor: GU.uSunColor, ...uniforms },
        vertexShader: `attribute vec3 aSeed; attribute vec3 aRnd; uniform float uAmount, uSize; varying vec2 vUv; varying float vA; varying float vR;\n${WRAP}\n${vs}`,
        fragmentShader: `precision highp float; uniform vec3 uColor, uSunDir, uSunColor; uniform float uAmount; varying vec2 vUv; varying float vA; varying float vR;\n${fs}`,
      });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false; this.group.add(mesh); return mesh;
    };
    const fade = /* glsl */ `float aaFade(vec3 w) { float d = distance(w, cameraPosition); return smoothstep(1.5, 5.0, d) * (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, d)); }`;

    // --- ambient motes: tiny soft specks drifting on the wind, catching the sun ---
    this.motes = mk(Math.floor(2600 * scale), [56, 26, 56], /* glsl */ `${fade}
      void main() {
        vec3 vel = vec3(uWind.x, 0.0, uWind.z) * (0.5 + uWind.y * 2.6) * (0.6 + aRnd.x * 0.8) + vec3(0.0, (aRnd.y - 0.45) * 0.35, 0.0);
        vec3 w = aaWrap(aSeed, vel);
        w += vec3(sin(uTime * (0.5 + aRnd.x) + aRnd.z * 40.0), cos(uTime * (0.4 + aRnd.y) + aRnd.x * 40.0), sin(uTime * (0.45 + aRnd.z) + aRnd.y * 40.0)) * 0.45;
        float keep = step(aRnd.z, uAmount);
        float sz = (0.035 + aRnd.y * 0.06) * uSize * keep;
        vec4 mv = viewMatrix * vec4(w, 1.0); mv.xy += position.xy * sz;
        gl_Position = projectionMatrix * mv; vUv = uv - 0.5; vR = aRnd.x;
        vA = aaFade(w) * (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * (1.0 + aRnd.x * 2.0) + aRnd.y * 30.0)));
      }`, /* glsl */ `
      void main() { float d = length(vUv) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.0) * vA; if (a < 0.003) discard; gl_FragColor = vec4(uColor * (0.9 + vR * 1.6) * a, 0.0); }`, {}, THREE.AdditiveBlending);

    // --- rain: velocity-stretched streaks ---
    this.rain = mk(Math.floor(9000 * scale), [44, 30, 44], /* glsl */ `${fade}
      void main() {
        vec3 vel = vec3(uWind.x * (3.0 + uWind.y * 9.0), -(24.0 + aRnd.x * 8.0), uWind.z * (3.0 + uWind.y * 9.0));
        vec3 w = aaWrap(aSeed, vel);
        vec3 dir = normalize(vel); vec3 side = normalize(cross(dir, normalize(cameraPosition - w)));
        float keep = step(aRnd.z, uAmount);
        w += (dir * position.y * (0.55 + aRnd.y * 0.5) + side * position.x * 0.016) * keep;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); vUv = uv - 0.5; vR = aRnd.x; vA = aaFade(w);
      }`, /* glsl */ `
      void main() { float a = (1.0 - abs(vUv.x) * 2.0) * (1.0 - abs(vUv.y) * 2.0) * vA * 0.42; if (a < 0.004) discard; gl_FragColor = vec4(uColor, a); }`, {}, THREE.NormalBlending);

    // --- snow: soft flakes with sway ---
    this.snow = mk(Math.floor(5200 * scale), [48, 26, 48], /* glsl */ `${fade}
      void main() {
        vec3 vel = vec3(uWind.x * (1.0 + uWind.y * 4.0), -(1.6 + aRnd.x * 1.4), uWind.z * (1.0 + uWind.y * 4.0));
        vec3 w = aaWrap(aSeed, vel);
        w.xz += vec2(sin(uTime * 1.3 + aRnd.y * 30.0), cos(uTime * 1.1 + aRnd.z * 30.0)) * 0.35;
        float keep = step(aRnd.z, uAmount); float sz = (0.05 + aRnd.y * 0.07) * keep;
        vec4 mv = viewMatrix * vec4(w, 1.0); mv.xy += position.xy * sz;
        gl_Position = projectionMatrix * mv; vUv = uv - 0.5; vR = aRnd.x; vA = aaFade(w);
      }`, /* glsl */ `
      void main() { float d = length(vUv) * 2.0; float a = smoothstep(1.0, 0.25, d) * vA * 0.85; if (a < 0.004) discard; gl_FragColor = vec4(uColor, a); }`, {}, THREE.NormalBlending);

    // --- sparks: rising embers / mana flecks with a short tail (HDR, blooms) ---
    this.sparks = mk(Math.floor(1500 * scale), [50, 22, 50], /* glsl */ `${fade}
      void main() {
        vec3 vel = vec3(uWind.x * (0.6 + uWind.y * 2.0), 0.9 + aRnd.x * 1.6, uWind.z * (0.6 + uWind.y * 2.0));
        vec3 w = aaWrap(aSeed, vel);
        vec3 wob = vec3(sin(uTime * 2.1 + aRnd.y * 50.0), 0.0, cos(uTime * 1.7 + aRnd.z * 50.0));
        w += wob * 0.5;
        vec3 dir = normalize(vel + wob * 1.5); vec3 side = normalize(cross(dir, normalize(cameraPosition - w)));
        float keep = step(aRnd.z, uAmount); float tw = 0.5 + 0.5 * sin(uTime * (3.0 + aRnd.x * 5.0) + aRnd.y * 60.0);
        w += (dir * position.y * (0.16 + aRnd.y * 0.22) + side * position.x * 0.035) * keep;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); vUv = uv - 0.5; vR = aRnd.x; vA = aaFade(w) * tw * tw;
      }`, /* glsl */ `
      void main() { float a = pow(max(0.0, 1.0 - abs(vUv.x) * 2.0), 1.5) * smoothstep(-0.5, 0.35, vUv.y) * (1.0 - smoothstep(0.35, 0.5, vUv.y)) * vA; if (a < 0.004) discard; gl_FragColor = vec4(uColor * 3.2 * a, 0.0); }`, {}, THREE.AdditiveBlending);

    this.applyDensity();
    engine.scene.add(this.group);
  }

  /** Call after engine.setTimeOfDay (captures the time-of-day base values that weather modulates). */
  syncBase(): void { this.baseFog = this.engine.tod?.fogDensity ?? this.baseFog; this.baseEmissive = this.engine.tod?.emissiveBoost ?? 1; this.baseExposure = this.engine.tod?.exposure ?? 1; }

  set(weather: Weather, windDir: number, windStrength: number, instant = false): void {
    this.weather = weather; this.target = { ...WEATHER_LOOK[weather] };
    this.target.wind = Math.max(this.target.wind * 0.6, Math.min(1, this.target.wind * 0.5 + windStrength * 0.6));
    this.windDir.set(Math.sin(windDir), Math.cos(windDir));
    if (instant) { this.cur = { ...this.target }; this.apply(); }
  }

  private applyDensity(): void {
    const density = this.engine.q.weather ?? this.engine.q.vfx;
    if (density === this.density) return;
    this.density = density;
    for (const mesh of [this.motes, this.rain, this.snow, this.sparks]) {
      const geometry = mesh.geometry as THREE.InstancedBufferGeometry;
      geometry.instanceCount = Math.round(geometry.getAttribute('aSeed').count * density / QUALITY.ultra.vfx);
    }
  }

  private apply(): void {
    this.applyDensity();
    const c = this.cur; const u = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).uniforms;
    const night = (this.engine.tod?.sunIntensity ?? 3) < 1.2 ? 0.55 : 1;
    u(this.motes).uAmount.value = c.motes; (u(this.motes).uColor.value as THREE.Color).set(c.moteColor).multiplyScalar(0.9 * night); u(this.motes).uSize.value = c.moteSize; this.motes.visible = c.motes > 0.01;
    u(this.rain).uAmount.value = c.rain; (u(this.rain).uColor.value as THREE.Color).copy(GU.uFogColor.value).lerp(new THREE.Color(0xdfe8ff), 0.6); this.rain.visible = c.rain > 0.01;
    u(this.snow).uAmount.value = c.snow; (u(this.snow).uColor.value as THREE.Color).set(0xf2f6ff).multiplyScalar(0.55 + 0.45 * night); this.snow.visible = c.snow > 0.01;
    u(this.sparks).uAmount.value = c.sparks; (u(this.sparks).uColor.value as THREE.Color).set(c.sparkColor); this.sparks.visible = c.sparks > 0.01;
    GU.uWetness.value = c.wet; GU.uFrost.value = c.frost;
    GU.uFogParams.value.x = this.baseFog * c.fogMul;
    GU.uWind.value.set(this.windDir.x, c.wind, this.windDir.y, 0);
    GU.uEmissiveBoost.value = this.baseEmissive * c.emissive;
    this.engine.exposure.exposure = this.baseExposure * c.exposure;
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 0.45); const c = this.cur as unknown as Record<string, number>, t = this.target as unknown as Record<string, number>;
    for (const key of ['motes', 'moteSize', 'rain', 'snow', 'sparks', 'wet', 'frost', 'fogMul', 'wind', 'emissive', 'exposure']) c[key] += (t[key] - c[key]) * k;
    this.cur.moteColor = this.target.moteColor; this.cur.sparkColor = this.target.sparkColor;
    this.apply();
  }

  dispose(): void { this.engine.scene.remove(this.group); }
}
