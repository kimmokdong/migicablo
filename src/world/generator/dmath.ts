// Deterministic maths for world generation. Only IEEE-exact operations (+ − × ÷ sqrt floor round) are used, so the same
// seed yields bit-identical worlds in every JS engine (Math.sin/cos/atan2/exp/pow/hypot differ in the last bits between
// engines and are therefore banned inside src/world/generator — see docs/WORLD_GENERATION.md §Determinism).

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** sin(x) via range reduction + odd Taylor polynomial (|err| < 1e-7). */
export function dsin(x: number): number {
  let r = x - Math.round(x / TAU) * TAU;          // [-π, π]
  if (r > HALF_PI) r = PI - r; else if (r < -HALF_PI) r = -PI - r;
  const r2 = r * r;
  return r * (1 - r2 / 6 * (1 - r2 / 20 * (1 - r2 / 42 * (1 - r2 / 72 * (1 - r2 / 110 * (1 - r2 / 156))))));
}
export function dcos(x: number): number { return dsin(x + HALF_PI); }

const TAN_PI_12 = 0.2679491924311227, SQRT3 = 1.7320508075688772;
function atanSmall(t: number): number { // |t| <= 1
  let off = 0;
  if (t > TAN_PI_12) { t = (t * SQRT3 - 1) / (SQRT3 + t); off = PI / 6; }
  const t2 = t * t;
  return off + t * (1 - t2 * (1 / 3 - t2 * (1 / 5 - t2 * (1 / 7 - t2 * (1 / 9 - t2 / 11)))));
}
export function datan(t: number): number {
  const s = t < 0 ? -1 : 1; t = t * s;
  return s * (t > 1 ? HALF_PI - atanSmall(1 / t) : atanSmall(t));
}
/** atan2(y, x) with the usual quadrant conventions. */
export function datan2(y: number, x: number): number {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}
/** Yaw (rotY, three.js convention) that turns local +Z toward direction (dx, dz). */
export function yawTo(dx: number, dz: number): number { return datan2(dx, dz); }
export function len(x: number, z: number): number { return Math.sqrt(x * x + z * z); }

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number): number { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
/** Polynomial smooth maximum (k = blend width in metres). */
export function smax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}
export function smin(a: number, b: number, k: number): number { return -smax(-a, -b, k); }

/** Distance from p to segment ab and the clamped projection parameter. */
export function segDistT(px: number, pz: number, ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return [Math.sqrt(qx * qx + qz * qz), t];
}
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  return segDistT(px, pz, ax, az, bx, bz)[0];
}
/** Allocation-free segment distance; the projection parameter is left in `segT.t`. */
export const segT = { t: 0 };
export function segDistFast(px: number, pz: number, ax: number, az: number, dx: number, dz: number, il2: number): number {
  let t = ((px - ax) * dx + (pz - az) * dz) * il2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  segT.t = t;
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}
/** Proper segment intersection (shared endpoints do not count). */
export function segmentsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const d1 = o(ax, az, bx, bz, cx, cz), d2 = o(ax, az, bx, bz, dx, dz), d3 = o(cx, cz, dx, dz, ax, az), d4 = o(cx, cz, dx, dz, bx, bz);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

// ---- seeded value noise (integer hash, no trig) ------------------------------------------------------------------
export function hash2i(x: number, z: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2i(ix, iz, seed), b = hash2i(ix + 1, iz, seed), c = hash2i(ix, iz + 1, seed), d = hash2i(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
/** fBm in [0, 1) (approximately centred on 0.5). */
export function fbm(x: number, z: number, seed: number, oct = 4): number {
  let v = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f + i * 17.3, z * f - i * 9.1, seed + i * 131); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
/** 32-bit seed number derived from a string (for noise seeds). */
export function seedNum(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) & 0x7fffffff;
}
