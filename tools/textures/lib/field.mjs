// Scalar-field utilities on wrap-around (toroidal) grids.

export const F = (w, h = w) => new Float32Array(w * h);

/** Separable wrap-around box blur, repeated `passes` times (3 ≈ gaussian). Returns new array. */
export function blur(src, w, h, r, passes = 3) {
  r = Math.max(1, Math.round(r));
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const inv = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[row + (((k % w) + w) % w)];
      for (let x = 0; x < w; x++) {
        b[row + x] = s * inv;
        s += a[row + ((x + r + 1) % w)] - a[row + ((((x - r) % w) + w) % w)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += b[(((k % h) + h) % h) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s * inv;
        s += b[((y + r + 1) % h) * w + x] - b[((((y - r) % h) + h) % h) * w + x];
      }
    }
  }
  return a;
}

export function minmax(a) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  return [mn, mx];
}
export function normalize(a) {
  const [mn, mx] = minmax(a);
  const s = mx > mn ? 1 / (mx - mn) : 0;
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] - mn) * s;
  return o;
}

/** Bilinear wrap sample of field (w x h) at pixel coords. */
export function sample(a, w, h, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const tx = x - xi, ty = y - yi;
  const x0 = ((xi % w) + w) % w, y0 = ((yi % h) + h) % h;
  const x1 = (x0 + 1) % w, y1 = (y0 + 1) % h;
  const p = a[y0 * w + x0], q = a[y0 * w + x1], r = a[y1 * w + x0], s = a[y1 * w + x1];
  return (p + (q - p) * tx) * (1 - ty) + (r + (s - r) * tx) * ty;
}

// ---- Exact Euclidean distance transform (Felzenszwalb) on a torus ----
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e30; z[1] = 1e30;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e30;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
/** Distance (pixels) from each pixel to the nearest pixel where seed[i] != 0, with wrap-around. */
export function edt(seed, w, h) {
  const INF = 1e20;
  const n = 3 * Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const tmp = new Float64Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let k = 0; k < 3 * h; k++) f[k] = seed[(k % h) * w + x] ? 0 : INF;
    edt1d(f, 3 * h, d, v, z);
    for (let y = 0; y < h; y++) tmp[y * w + x] = d[y + h];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let k = 0; k < 3 * w; k++) f[k] = tmp[y * w + (k % w)];
    edt1d(f, 3 * w, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x + w]);
  }
  return out;
}

/**
 * Tangent-space normal map (OpenGL convention: +X right, +Y up = toward image top) from a height field in metres.
 * texel = metres per pixel. Returns Float32Array of xyz.
 */
export function heightToNormal(hgt, w, h, texel, strength = 1) {
  const n = new Float32Array(w * h * 3);
  const k = strength / (2 * texel);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      // 3x3 Sobel for slightly smoother, less aliased gradients
      const row = y * w;
      const dx = (hgt[row + xp] - hgt[row + xm]) * 2 + (hgt[ym + xp] - hgt[ym + xm]) + (hgt[yp + xp] - hgt[yp + xm]);
      const dyUp = (hgt[ym + x] - hgt[yp + x]) * 2 + (hgt[ym + xm] - hgt[yp + xm]) + (hgt[ym + xp] - hgt[yp + xp]);
      let nx = -dx * k * 0.25, ny = -dyUp * k * 0.25, nz = 1;
      const l = 1 / Math.hypot(nx, ny, nz);
      const i = (row + x) * 3;
      n[i] = nx * l; n[i + 1] = ny * l; n[i + 2] = nz * l;
    }
  }
  return n;
}

/** Ambient occlusion from height cavities (multi-scale). Returns [0,1], 1 = open. */
export function heightToAO(hgt, w, h, texel, strength = 1, radii = [3, 10, 28]) {
  const ao = new Float32Array(w * h).fill(0);
  const weights = [0.45, 0.35, 0.2];
  radii.forEach((r, ri) => {
    const b = blur(hgt, w, h, r, 2);
    const rm = r * texel;
    for (let i = 0; i < ao.length; i++) {
      const d = b[i] - hgt[i];
      if (d > 0) ao[i] += weights[ri] * Math.atan(d / rm) / (Math.PI / 2);
    }
  });
  for (let i = 0; i < ao.length; i++) ao[i] = Math.max(0, 1 - ao[i] * strength * 2.2);
  return ao;
}
