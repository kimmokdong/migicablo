// Deterministic, seamless (periodic-lattice) noise library.
// All "u,v" style helpers take coordinates in [0,1) tile space with INTEGER frequencies, so results tile perfectly.

export function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul((y | 0) + 0x632be5ab, 0x165667b1) ^ Math.imul((s | 0) + 0x5bd1e995, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return (h ^ (h >>> 15)) >>> 0;
}
export const rand01 = (x, y, s) => hash(x, y, s) / 4294967296;
export const hashf = (h, k) => hash(h, k, 0x51ed) / 4294967296; // derive extra floats from an id

/** Small seeded PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a0, b0) => a0 + (b0 - a0) * f();
  f.int = (a0, b0) => Math.floor(a0 + (b0 - a0 + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

const mod = (a, n) => ((a % n) + n) % n;
export const fract = (x) => x - Math.floor(x);
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Shortest periodic delta in [-0.5,0.5). */
export const wrapDelta = (d) => d - Math.round(d);

const GX = new Float64Array(256), GY = new Float64Array(256);
for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2 + 0.123; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Periodic Perlin gradient noise on lattice coords (period px,py). Returns ~[-1,1]. */
export function perlin(x, y, px, py, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const x0 = mod(xi, px), y0 = mod(yi, py);
  const x1 = x0 + 1 === px ? 0 : x0 + 1, y1 = y0 + 1 === py ? 0 : y0 + 1;
  const g00 = hash(x0, y0, seed) & 255, g10 = hash(x1, y0, seed) & 255;
  const g01 = hash(x0, y1, seed) & 255, g11 = hash(x1, y1, seed) & 255;
  const n00 = GX[g00] * fx + GY[g00] * fy;
  const n10 = GX[g10] * (fx - 1) + GY[g10] * fy;
  const n01 = GX[g01] * fx + GY[g01] * (fy - 1);
  const n11 = GX[g11] * (fx - 1) + GY[g11] * (fy - 1);
  const u = fade(fx), v = fade(fy);
  const a = n00 + (n10 - n00) * u, b = n01 + (n11 - n01) * u;
  return (a + (b - a) * v) * 1.414;
}
/** Perlin at tile coords u,v with integer frequency fx (and fy). */
export const pnoise = (u, v, fx, seed = 0, fy = fx) => perlin(u * fx, v * fy, fx, fy, seed);

/** Periodic value noise, returns [0,1]. */
export function value(u, v, fx, seed = 0, fy = fx) {
  const x = u * fx, y = v * fy;
  const xi = Math.floor(x), yi = Math.floor(y);
  const tx = fade(x - xi), ty = fade(y - yi);
  const x0 = mod(xi, fx), y0 = mod(yi, fy), x1 = mod(xi + 1, fx), y1 = mod(yi + 1, fy);
  const a = rand01(x0, y0, seed), b = rand01(x1, y0, seed), c = rand01(x0, y1, seed), d = rand01(x1, y1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

/** Periodic fBm of Perlin. freq integer, lacunarity 2. Returns ~[-1,1] (normalised by amplitude sum). */
export function fbm(u, v, freq, oct, seed = 0, gain = 0.5, fy = freq) {
  let sum = 0, amp = 1, norm = 0, f = freq, g = fy;
  for (let o = 0; o < oct; o++) {
    sum += amp * perlin(u * f, v * g, f, g, seed + o * 1013);
    norm += amp; amp *= gain; f *= 2; g *= 2;
  }
  return sum / norm;
}
/** Ridged multifractal-ish: sharp crests. Returns [0,1]. */
export function ridged(u, v, freq, oct, seed = 0, gain = 0.5, fy = freq) {
  let sum = 0, amp = 1, norm = 0, f = freq, g = fy, w = 1;
  for (let o = 0; o < oct; o++) {
    let n = 1 - Math.abs(perlin(u * f, v * g, f, g, seed + o * 1013));
    n *= n; n *= w; w = clamp(n * 1.5);
    sum += amp * n; norm += amp; amp *= gain; f *= 2; g *= 2;
  }
  return sum / norm;
}
/** Turbulence (sum of |noise|). Returns ~[0,1]. */
export function turb(u, v, freq, oct, seed = 0, gain = 0.5, fy = freq) {
  let sum = 0, amp = 1, norm = 0, f = freq, g = fy;
  for (let o = 0; o < oct; o++) {
    sum += amp * Math.abs(perlin(u * f, v * g, f, g, seed + o * 1013));
    norm += amp; amp *= gain; f *= 2; g *= 2;
  }
  return (sum / norm) * 1.6;
}

/**
 * Periodic Worley / cellular noise. nx,ny integer cell counts per tile.
 * Results in W: f1,f2 (cell units), id/id2 (hash of nearest cells), vx,vy (vector pixel->nearest feature, cell units),
 * edge (true distance to the Voronoi border, cell units) when computeEdge is set.
 */
export const W = { f1: 0, f2: 0, id: 0, id2: 0, vx: 0, vy: 0, edge: 0, cx: 0, cy: 0 };
export function worley(u, v, nx, ny = nx, seed = 0, jitter = 1, computeEdge = false) {
  const x = u * nx, y = v * ny;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  let f1 = 1e9, f2 = 1e9, id = 0, id2 = 0, vx = 0, vy = 0, cx = 0, cy = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const wx = mod(xi + dx, nx), wy = mod(yi + dy, ny);
      const h = hash(wx, wy, seed);
      const jx = (h & 0xffff) / 65536, jy = (h >>> 16) / 65536;
      const px = dx + 0.5 + (jx - 0.5) * jitter - fx;
      const py = dy + 0.5 + (jy - 0.5) * jitter - fy;
      const d = px * px + py * py;
      if (d < f1) { f2 = f1; id2 = id; f1 = d; id = h; vx = px; vy = py; cx = dx; cy = dy; }
      else if (d < f2) { f2 = d; id2 = h; }
    }
  }
  W.f1 = Math.sqrt(f1); W.f2 = Math.sqrt(f2); W.id = id; W.id2 = id2; W.vx = vx; W.vy = vy;
  if (computeEdge) {
    let md = 1e9;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ox = cx + dx, oy = cy + dy;
        if (ox === cx && oy === cy) continue;
        const wx = mod(xi + ox, nx), wy = mod(yi + oy, ny);
        const h = hash(wx, wy, seed);
        const jx = (h & 0xffff) / 65536, jy = (h >>> 16) / 65536;
        const px = ox + 0.5 + (jx - 0.5) * jitter - fx;
        const py = oy + 0.5 + (jy - 0.5) * jitter - fy;
        const ex = px - vx, ey = py - vy;
        const el = Math.hypot(ex, ey);
        if (el < 1e-6) continue;
        const d = ((vx + px) * 0.5 * ex + (vy + py) * 0.5 * ey) / el;
        if (d < md) md = d;
      }
    }
    W.edge = md;
  }
  return W;
}

/** fBm of inverted Worley (cells bright). Returns [0,1]-ish. */
export function worleyFbm(u, v, n, oct, seed = 0, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0, f = n;
  for (let o = 0; o < oct; o++) {
    worley(u, v, f, f, seed + o * 77);
    sum += amp * (1 - Math.min(1, W.f1)); norm += amp; amp *= gain; f *= 2;
  }
  return sum / norm;
}

/** 2-D domain warp offsets (tile units) from periodic fBm. Writes into out[0..1]. */
export function warp2(u, v, freq, oct, amp, seed, out) {
  out[0] = u + amp * fbm(u, v, freq, oct, seed);
  out[1] = v + amp * fbm(u, v, freq, oct, seed + 7919);
  return out;
}
