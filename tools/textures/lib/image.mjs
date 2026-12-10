// Colour helpers, 8-bit image ops and review-sheet composition.
import { writePNG } from './png.mjs';

export const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const LUT_N = 8192;
const LUT = new Uint8Array(LUT_N + 1);
for (let i = 0; i <= LUT_N; i++) LUT[i] = Math.round(linToSrgb(i / LUT_N) * 255);
/** Linear float -> sRGB byte. */
export const enc = (c) => LUT[c <= 0 ? 0 : c >= 1 ? LUT_N : (c * LUT_N + 0.5) | 0];
export const u8 = (c) => (c <= 0 ? 0 : c >= 1 ? 255 : (c * 255 + 0.5) | 0);
/** '#rrggbb' -> linear [r,g,b]. */
export const hex = (s) => {
  const n = parseInt(s.replace('#', ''), 16);
  return [srgbToLin(((n >> 16) & 255) / 255), srgbToLin(((n >> 8) & 255) / 255), srgbToLin((n & 255) / 255)];
};

/** Image = { w, h, c, data: Uint8Array } */
export const img = (w, h, c = 3, fill = 0) => ({ w, h, c, data: new Uint8Array(w * h * c).fill(fill) });
export const save = (file, im) => writePNG(file, im.w, im.h, im.c, im.data);

export function tile(im, nx, ny = nx) {
  const o = img(im.w * nx, im.h * ny, im.c);
  for (let y = 0; y < o.h; y++) {
    const sy = y % im.h;
    for (let tx = 0; tx < nx; tx++) {
      o.data.set(im.data.subarray(sy * im.w * im.c, (sy + 1) * im.w * im.c), (y * o.w + tx * im.w) * im.c);
    }
  }
  return o;
}
/** Integer box downsample (gamma-naive, fine for review). */
export function down(im, f) {
  if (f === 1) return im;
  const o = img(Math.floor(im.w / f), Math.floor(im.h / f), im.c);
  const inv = 1 / (f * f);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) for (let c = 0; c < im.c; c++) {
    let s = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += im.data[((y * f + j) * im.w + x * f + i) * im.c + c];
    o.data[(y * o.w + x) * o.c + c] = Math.round(s * inv);
  }
  return o;
}
export function resize(im, w, h) {
  const o = img(w, h, im.c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(im.w - 1, Math.floor((x * im.w) / w)), sy = Math.min(im.h - 1, Math.floor((y * im.h) / h));
    for (let c = 0; c < im.c; c++) o.data[(y * w + x) * im.c + c] = im.data[(sy * im.w + sx) * im.c + c];
  }
  return o;
}
export function crop(im, x0, y0, w, h) {
  const o = img(w, h, im.c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < im.c; c++)
    o.data[(y * w + x) * im.c + c] = im.data[(((y0 + y) % im.h) * im.w + ((x0 + x) % im.w)) * im.c + c];
  return o;
}
export function toRGB(im, bg = [0, 0, 0], checker = false) {
  if (im.c === 3) return im;
  const o = img(im.w, im.h, 3);
  for (let i = 0; i < im.w * im.h; i++) {
    const x = i % im.w, y = (i / im.w) | 0;
    let b = bg;
    if (checker) b = ((x >> 4) + (y >> 4)) & 1 ? [40, 40, 48] : [24, 24, 30];
    if (im.c === 1) { o.data.set([im.data[i], im.data[i], im.data[i]], i * 3); continue; }
    if (im.c === 2) { const a = im.data[i * 2 + 1] / 255, v = im.data[i * 2]; for (let c = 0; c < 3; c++) o.data[i * 3 + c] = v * a + b[c] * (1 - a); continue; }
    const a = im.data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) o.data[i * 3 + c] = Math.round(im.data[i * 4 + c] * a + b[c] * (1 - a));
  }
  return o;
}
/** Single channel of an image as grey RGB. */
export function channel(im, ch) {
  const o = img(im.w, im.h, 3);
  for (let i = 0; i < im.w * im.h; i++) { const v = im.data[i * im.c + ch]; o.data[i * 3] = o.data[i * 3 + 1] = o.data[i * 3 + 2] = v; }
  return o;
}
/** Grid of RGB images. rows: array of arrays of images. */
export function sheet(rows, gap = 8, bg = [18, 18, 22]) {
  const rowH = rows.map((r) => Math.max(...r.map((m) => m.h)));
  const rowW = rows.map((r) => r.reduce((s, m) => s + m.w, 0) + gap * (r.length + 1));
  const W = Math.max(...rowW), H = rowH.reduce((s, h) => s + h, 0) + gap * (rows.length + 1);
  const o = img(W, H, 3);
  for (let i = 0; i < W * H; i++) o.data.set(bg, i * 3);
  let y = gap;
  rows.forEach((r, ri) => {
    let x = gap;
    for (const m0 of r) {
      const m = toRGB(m0);
      for (let j = 0; j < m.h; j++) o.data.set(m.data.subarray(j * m.w * 3, (j + 1) * m.w * 3), ((y + j) * W + x) * 3);
      x += m.w + gap;
    }
    y += rowH[ri] + gap;
  });
  return o;
}

/**
 * Lit preview of a PBR set seen from straight above: warm raking key light (~20° elevation), cool fill, AO ambient.
 * albedo: Float32 linear rgb; normal: Float32 xyz; rough/metal/ao: Float32. Returns sRGB image.
 */
export function shade(N, albedo, normal, rough, metal, ao, opts = {}) {
  const el = ((opts.elev ?? 20) * Math.PI) / 180, az = ((opts.az ?? 135) * Math.PI) / 180;
  const L = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const fel = (55 * Math.PI) / 180, faz = az + Math.PI;
  const L2 = [Math.cos(fel) * Math.cos(faz), Math.cos(fel) * Math.sin(faz), Math.sin(fel)];
  const keyC = [1.0 * 3.2, 0.74 * 3.2, 0.52 * 3.2], fillC = [0.35, 0.4, 0.62], ambC = [0.2, 0.2, 0.27];
  const exposure = opts.exposure ?? 0.6;
  const o = img(N, N, 3);
  const H1 = norm3([L[0], L[1], L[2] + 1]), H2 = norm3([L2[0], L2[1], L2[2] + 1]);
  for (let i = 0; i < N * N; i++) {
    const nx = normal[i * 3], ny = normal[i * 3 + 1], nz = normal[i * 3 + 2];
    const r = Math.max(0.04, rough[i]), m = metal ? metal[i] : 0;
    const a = ao ? ao[i] : 1;
    const shin = Math.min(2000, 2 / (r * r * r * r) - 2);
    const nl1 = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const nl2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
    const nh1 = Math.max(0, nx * H1[0] + ny * H1[1] + nz * H1[2]);
    const nh2 = Math.max(0, nx * H2[0] + ny * H2[1] + nz * H2[2]);
    const sn = (shin + 8) / (8 * Math.PI);
    const s1 = sn * Math.pow(nh1, shin) * nl1, s2 = sn * Math.pow(nh2, shin) * nl2;
    for (let c = 0; c < 3; c++) {
      const alb = albedo[i * 3 + c];
      const dif = alb * (1 - m);
      const F0 = 0.04 * (1 - m) + alb * m;
      const lc = (dif / Math.PI) * Math.PI * (keyC[c] * nl1 + fillC[c] * nl2) + F0 * (keyC[c] * s1 + fillC[c] * s2) + (dif * ambC[c] + F0 * (0.35 + 1.1 * (1 - r)) * [0.62, 0.52, 0.55][c]) * a;
      const v = lc * exposure * (0.5 + 0.5 * a);
      // ACES-ish filmic
      const t = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
      o.data[i * 3 + c] = enc(t);
    }
  }
  return o;
}
function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
