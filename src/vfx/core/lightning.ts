// Lightning bolt generator on top of the ribbon layer: recursive midpoint displacement + forks, re-jittered every few
// frames. Each bolt = 1 main ribbon (white core + coloured halo) + an outer wide halo ribbon + up to MAX_FORKS fork ribbons.
import { RIBBON_MAXP, RibbonTex, type Ribbon, type Ribbons } from './ribbons';
import { VRng } from './rng';

const MAX_FORKS = 4;
const tmp = new Float32Array(RIBBON_MAXP * 3);

export interface BoltStyle {
  width: number;                       // main core ribbon width (m)
  halo: [number, number, number];      // HDR halo colour
  core: [number, number, number];      // HDR core colour
  outer: [number, number, number];     // HDR wide outer glow colour (0 → no outer ribbon)
  outerWidth: number;
  roughness: number;                   // displacement as fraction of length
  forks: number;                       // number of forks (0..4)
  forkLen: number;                     // fork length as fraction of bolt length
  rejitter: number;                    // seconds between re-jitters
  segments: number;                    // power-of-two subdivision level (3..5)
  arch: number;                        // upward bow (m) of the main bolt (for ground-to-ground arcs)
  grounded: boolean;                   // 물 위로 퍼지는 전류의 수직 변위만 제한한다.
}
export const BOLT_DEFAULT: BoltStyle = {
  width: 0.22, halo: [1.4, 1.1, 4.5], core: [7, 6.5, 9], outer: [0.25, 0.18, 0.9], outerWidth: 1.4,
  roughness: 0.14, forks: 2, forkLen: 0.35, rejitter: 0.06, segments: 5, arch: 0, grounded: false,
};

export class LightningBolt {
  readonly rng = new VRng(7);
  private main: Ribbon | null = null;
  private outer: Ribbon | null = null;
  private forks: Ribbon[] = [];
  private ax = 0; private ay = 0; private az = 0; private bx = 0; private by = 0; private bz = 0;
  private t = 0; private age = 0; private life = 0.25;
  style: BoltStyle = { ...BOLT_DEFAULT };
  alive = false; gen = 0;
  /** held by an owner (set by VfxSystem.boltFromPool, cleared on release) */
  reserved = false;
  /** 1 → 0 brightness envelope applied on top of the ribbon fades */
  intensity = 1;

  constructor(private ribbons: Ribbons) {}

  /** Strike from A to B; visible for `life` seconds (with fade-out in the last 40 %). */
  strike(ax: number, ay: number, az: number, bx: number, by: number, bz: number, now: number, life: number, seed: number, style?: Partial<BoltStyle>, priority: 0 | 1 | 2 | 3 = 1): void {
    this.release(); this.reserved = true;
    if (style) Object.assign(this.style, BOLT_DEFAULT, style); else Object.assign(this.style, BOLT_DEFAULT);
    const st = this.style;
    this.ax = ax; this.ay = ay; this.az = az; this.bx = bx; this.by = by; this.bz = bz;
    this.rng.seed(seed); this.life = life; this.age = 0; this.t = 0; this.alive = true;
    const fo = life * 0.45;
    this.main = this.ribbons.alloc(priority);
    this.main.play(now, life, 0, fo);
    this.main.width = st.width; this.main.halo = st.halo; this.main.core = st.core; this.main.coreWidth = 0.323;
    this.main.tex = RibbonTex.Electric; this.main.noise = 0.6; this.main.uvScale = 1.2; this.main.scroll = 2; this.main.seed = this.rng.next();
    this.main.tipSoft = 0.04;
    if (st.outer[0] + st.outer[1] + st.outer[2] > 0) {
      this.outer = this.ribbons.alloc(Math.min(3, priority + 1) as 1);
      this.outer.play(now, life, 0, fo);
      this.outer.width = st.outerWidth; this.outer.halo = st.outer; this.outer.coreWidth = 0; this.outer.tipSoft = 0.1;
    }
    for (let i = 0; i < Math.min(MAX_FORKS, st.forks); i++) {
      const f = this.ribbons.alloc(Math.min(3, priority + 1) as 1);
      f.play(now, life * this.rng.range(0.6, 1), 0, fo * 0.8);
      f.width = st.width * 0.55; f.halo = st.halo; f.core = st.core; f.coreWidth = 0.35; f.taper0 = 1; f.taper1 = 0.15;
      f.tex = RibbonTex.Electric; f.noise = 0.6; f.uvScale = 1.2; f.seed = this.rng.next();
      this.forks.push(f);
    }
    this.generate();
  }

  /** Move endpoints (e.g. following moving targets); takes effect at the next re-jitter. */
  setEnds(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    this.ax = ax; this.ay = ay; this.az = az; this.bx = bx; this.by = by; this.bz = bz;
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.age += dt; this.t += dt;
    if (this.age >= this.life) { this.release(); return; }
    if (this.t >= this.style.rejitter) { this.t = 0; this.generate(); }
  }

  release(): void {
    this.main?.release(); this.outer?.release();
    for (const f of this.forks) f.release();
    this.main = this.outer = null; this.forks.length = 0; this.alive = false; this.reserved = false;
  }

  private generate(): void {
    const st = this.style, R = this.rng;
    const segs = Math.min(1 << Math.max(2, Math.min(5, st.segments)), RIBBON_MAXP - 1);
    const n = segs + 1;
    const p = tmp;
    const dx = this.bx - this.ax, dy = this.by - this.ay, dz = this.bz - this.az, len = Math.hypot(dx, dy, dz) || 1;
    for (let i = 0; i < n; i++) {
      const t = i / segs;
      p[i * 3] = this.ax + dx * t; p[i * 3 + 1] = this.ay + dy * t; p[i * 3 + 2] = this.az + dz * t;
    }
    // midpoint displacement: displace mid of each interval at decreasing amplitude (3D random, perpendicular-ish)
    let amp = len * st.roughness;
    for (let step = segs; step >= 2; step >>= 1) {
      for (let i = step >> 1; i < segs; i += step) {
        const a = i - (step >> 1), b = i + (step >> 1);
        p[i * 3] = (p[a * 3] + p[b * 3]) * 0.5 + R.sym(amp);
        p[i * 3 + 1] = (p[a * 3 + 1] + p[b * 3 + 1]) * 0.5 + R.sym(amp * (st.grounded ? 0.24 : 0.7));
        p[i * 3 + 2] = (p[a * 3 + 2] + p[b * 3 + 2]) * 0.5 + R.sym(amp);
      }
      amp *= 0.55;
    }
    // 중점 분할 뒤에 아치를 더해야 시작점과 끝점 사이의 높이가 덮어써지지 않는다.
    for (let i = 1; i < segs; i++) {
      const h = p[i*3+1] + Math.sin(i*Math.PI/segs)*st.arch;
      p[i*3+1] = st.grounded ? Math.max(this.ay + dy * i / segs, h) : h;
    }
    if (this.main) {
      this.main.setPoints(p, n);
      this.main.seed = R.next();
      for (let i = 0; i < n; i++) this.main.pw[i] = (1.18-0.36*i/segs)*(0.74+R.next()*0.47);
      this.main.commit();
    }
    if (this.outer) { this.outer.setPoints(p, n); this.outer.commit(); }
    // forks: start at a random interior point, wander away roughly along the bolt direction
    for (const f of this.forks) {
      const si = 1 + R.int(n - 3);
      let x = p[si * 3], y = p[si * 3 + 1], z = p[si * 3 + 2];
      let fx = dx / len + R.sym(0.9), fy = dy / len + R.sym(0.5) - 0.15, fz = dz / len + R.sym(0.9);
      const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      const fn = 9, step = (len * st.forkLen * R.range(0.6, 1.2)) / (fn - 1);
      f.setPoint(0, x, y, z);
      for (let k = 1; k < fn; k++) {
        x += fx * step + R.sym(step * 0.6); y += fy * step + R.sym(step * 0.4); z += fz * step + R.sym(step * 0.6);
        if (st.grounded) y = Math.max(Math.min(this.ay, this.by), y);
        f.setPoint(k, x, y, z);
      }
      f.n = fn; f.seed = R.next(); f.commit();
    }
  }
}
