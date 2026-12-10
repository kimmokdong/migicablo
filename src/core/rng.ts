// Deterministic seeded random streams. No Math.random / Math.sin hashing anywhere in sim or worldgen.
// Each subsystem takes its own named stream so that e.g. a different level-up choice never perturbs world generation.

/** xmur3 string hash → 32-bit seed generator. */
export function hashString(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  constructor(seed: string) {
    const h = hashString(seed);
    this.a = h(); this.b = h(); this.c = h(); this.d = h();
    for (let i = 0; i < 12; i++) this.u32();
  }
  /** sfc32 */
  u32(): number {
    this.a >>>= 0; this.b >>>= 0; this.c >>>= 0; this.d >>>= 0;
    const t = (this.a + this.b + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }
  /** [0, 1) */
  next(): number { return this.u32() / 4294967296; }
  /** [min, max) */
  range(min: number, max: number): number { return min + (max - min) * this.next(); }
  /** integer in [min, max] inclusive */
  int(min: number, max: number): number { return min + Math.floor(this.next() * (max - min + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  sign(): number { return this.next() < 0.5 ? -1 : 1; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  /** weighted pick; weights need not be normalised */
  weighted<T>(items: readonly T[], weight: (t: T) => number): T {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    let r = this.next() * total;
    for (const it of items) { r -= Math.max(0, weight(it)); if (r < 0) return it; }
    return items[items.length - 1];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  /** approx. normal(0,1) */
  gauss(): number { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.2247; }
  fork(name: string): Rng { return new Rng(`${this.u32()}:${name}`); }
}

/** Named independent streams derived from one run seed. */
export class RngStreams {
  private cache = new Map<string, Rng>();
  constructor(public readonly seed: string) {}
  get(name: string): Rng {
    let r = this.cache.get(name);
    if (!r) { r = new Rng(`${this.seed}/${name}`); this.cache.set(name, r); }
    return r;
  }
}

const SEED_WORDS_A = ['황혼', '여명', '폭풍', '서리', '잿빛', '별빛', '심연', '수정', '고요', '메아리', '부서진', '잊힌', '타오르는', '떠도는', '은빛', '칠흑'];
const SEED_WORDS_B = ['성소', '첨탑', '회랑', '제단', '봉인', '유적', '섬', '관문', '기관', '광장', '폭포', '심장', '왕관', '거울', '뿌리', '눈'];
/** Human-friendly shareable seed, e.g. "황혼-첨탑-4821". Uses Math.random on purpose (only for *choosing* a new seed). */
export function randomSeedString(): string {
  const a = SEED_WORDS_A[Math.floor(Math.random() * SEED_WORDS_A.length)];
  const b = SEED_WORDS_B[Math.floor(Math.random() * SEED_WORDS_B.length)];
  return `${a}-${b}-${Math.floor(1000 + Math.random() * 9000)}`;
}
