// Deterministic visual-only RNG (never touches the sim's RngStreams). Cheap, allocation-free.

export class VRng {
  private s: number;
  constructor(seed = 1) { this.s = (seed >>> 0) || 0x9e3779b9; }
  seed(seed: number): this { this.s = (Math.floor(seed * 4294967296) ^ (seed >>> 0) ^ 0x9e3779b9) >>> 0 || 1; this.next(); return this; }
  /** uniform [0,1) */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  /** symmetric [-a, a) */
  sym(a = 1): number { return (this.next() * 2 - 1) * a; }
  int(n: number): number { return Math.floor(this.next() * n); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  /** stochastic rounding: 2.3 → 2 (70%) or 3 (30%) — keeps average counts under fractional budgets */
  round(x: number): number { const f = Math.floor(x); return f + (this.next() < x - f ? 1 : 0); }
}

export type Range = number | readonly [number, number];
export function rr(rng: VRng, r: Range): number { return typeof r === 'number' ? r : r[0] + (r[1] - r[0]) * rng.next(); }
