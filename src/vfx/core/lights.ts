// 실제 광원 수는 품질 전환 시에만 바꾼다. 개별 효과는 가상 광원을 요청한다.
// Effects request *virtual* lights (pulses with
// attack/hold/decay envelopes, or sustained handles); each frame the highest-scoring virtual lights
// (priority × brightness / distance to focus) drive the real lights, the rest become cheap additive ground-glow decals.
import * as THREE from 'three';
import { DecalType, type Decal, type Decals } from './decals';

export class VLight {
  x = 0; y = 0; z = 0;
  r = 1; g = 1; b = 1;
  intensity = 0;            // peak intensity (three.js candela-ish; ~40 small burst, ~150 big fire)
  distance = 10;            // cutoff range (m); also scales the fake glow radius
  priority = 1;             // 0 critical … 3 cosmetic (lower = more important)
  attack = 0.02; hold = 0; decay = 0.3;
  flicker = 0;              // 0..1 random flicker amount (fire)
  sustained = false;        // true: stays at full level until release()
  level = 0;                // current envelope 0..1
  t = 0; active = false; releasing = false; seed = 0; gen = 0;
  constructor(private pool: LightPool) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  color(r: number, g: number, b: number): this { this.r = r; this.g = g; this.b = b; return this; }
  /** sustained lights: start the decay now; the pool frees it when the envelope reaches 0 */
  release(decay = this.decay): void { if (!this.active) return; this.sustained = false; this.releasing = true; this.decay = Math.max(0.01, decay); this.t = 0; }
  /** current output intensity (envelope × flicker) */
  out(time: number): number {
    if (!this.flicker) return this.intensity * this.level;
    const f = Math.sin(time * 23.0 + this.seed * 40) * 0.5 + Math.sin(time * 37.3 + this.seed * 17) * 0.3 + Math.sin(time * 9.1) * 0.2;
    return this.intensity * this.level * (1 + f * this.flicker * 0.5);
  }
}

const NULL_POOL = null as unknown as LightPool;

export class LightPool {
  readonly real: THREE.PointLight[] = [];
  readonly group = new THREE.Group();
  private all: VLight[] = [];
  private live: VLight[] = [];
  private fake: Decal[] = [];
  private nullLight = new VLight(NULL_POOL);
  time = 0;
  stats = { live: 0, real: 0, fake: 0 };

  constructor(count: number, private decals: Decals, private maxVirtual = 160, private maxFake = 48) {
    this.group.name = 'vfx.lights';
    this.setCount(count);
    for (let i = 0; i < maxVirtual; i++) this.all.push(new VLight(this));
  }

  setCount(count: number): void {
    while (this.real.length > count) this.real.pop()!.removeFromParent();
    while (this.real.length < count) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false; l.position.set(0, -1000, 0);
      this.real.push(l); this.group.add(l);
    }
  }

  private take(priority: number): VLight {
    for (const v of this.all) if (!v.active) {
      v.active = true; v.gen++; v.releasing = false; v.sustained = false; v.level = 0; v.t = 0; v.flicker = 0; v.priority = priority;
      this.live.push(v); return v;
    }
    return this.nullLight;
  }

  /** One-shot light pulse (explosions, impacts). */
  pulse(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, distance: number,
    attack = 0.02, hold = 0.04, decay = 0.35, priority = 1): VLight {
    const v = this.take(priority);
    v.set(x, y, z).color(r, g, b); v.intensity = intensity; v.distance = distance; v.attack = attack; v.hold = hold; v.decay = decay;
    v.seed = (x * 13.1 + z * 7.7) % 1;
    return v;
  }
  /** Sustained light handle (fire tornado, orbs). Move it with set(); call release() when done. */
  hold(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, distance: number, attack = 0.15, priority = 1, flicker = 0): VLight {
    const v = this.pulse(x, y, z, r, g, b, intensity, distance, attack, 0, 0.3, priority);
    v.sustained = true; v.flicker = flicker;
    return v;
  }

  update(dt: number, fx: number, fz: number): void {
    this.time += dt;
    // envelopes
    for (let i = this.live.length - 1; i >= 0; i--) {
      const v = this.live[i];
      v.t += dt;
      if (v.releasing) { v.level = Math.max(0, v.level - dt / v.decay); if (v.level <= 0) { v.active = false; this.live[i] = this.live[this.live.length - 1]; this.live.pop(); } continue; }
      if (v.t < v.attack) v.level = v.t / v.attack;
      else if (v.sustained || v.t < v.attack + v.hold) v.level = 1;
      else { const k = (v.t - v.attack - v.hold) / v.decay; v.level = Math.max(0, 1 - k); if (k >= 1) { v.active = false; this.live[i] = this.live[this.live.length - 1]; this.live.pop(); } }
    }
    // score + insertion sort (descending)
    const L = this.live;
    for (let i = 1; i < L.length; i++) {
      const v = L[i], sv = this.score(v, fx, fz); let j = i - 1;
      while (j >= 0 && this.score(L[j], fx, fz) < sv) { L[j + 1] = L[j]; j--; }
      L[j + 1] = v;
    }
    let ri = 0, fi = 0;
    for (const v of L) {
      const I = v.out(this.time);
      if (I <= 0.01) continue;
      if (ri < this.real.length) {
        const l = this.real[ri++];
        l.position.set(v.x, v.y, v.z); l.color.setRGB(v.r, v.g, v.b); l.intensity = I; l.distance = v.distance;
      } else if (fi < this.maxFake) {
        let d = this.fake[fi];
        if (!d) { d = this.decals.alloc(DecalType.Glow); this.fake[fi] = d; }
        fi++;
        const k = Math.min(3, I / 60);
        d.x = v.x; d.z = v.z; d.hx = d.hz = v.distance * 0.45; d.color[0] = v.r * k; d.color[1] = v.g * k; d.color[2] = v.b * k; d.alpha = 1;
        d.spawn = -1; d.life = 1e9; d.commit();
      }
    }
    this.stats.live = L.length; this.stats.real = ri; this.stats.fake = fi;
    for (let i = ri; i < this.real.length; i++) { const l = this.real[i]; if (l.intensity !== 0) { l.intensity = 0; l.position.set(0, -1000, 0); } }
    for (let i = fi; i < this.fake.length; i++) { const d = this.fake[i]; if (d.alpha !== 0) { d.alpha = 0; d.commit(); } }
  }
  private score(v: VLight, fx: number, fz: number): number {
    const d2 = (v.x - fx) * (v.x - fx) + (v.z - fz) * (v.z - fz);
    return (4 - v.priority) * v.intensity * v.level / (1 + d2 / 400);
  }
  clear(): void {
    for (const v of this.live) v.active = false;
    this.live.length = 0;
    for (const l of this.real) { l.intensity = 0; l.position.set(0, -1000, 0); }
    for (const d of this.fake) { d.alpha = 0; d.commit(); }
  }
  /** fake decals must be re-acquired after the decal layer was cleared */
  dropFakes(): void { this.fake.length = 0; }
}
