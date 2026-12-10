// Helpers for packed-channel data textures (noise packs, cloud layers) + their review sheets.
import path from 'node:path';
import { img, save, channel, sheet, down } from './image.mjs';
import { normalize } from './field.mjs';

/** Evaluate fn(u,v,out[4]) per pixel → 4 Float32 channels. */
export function evalChannels(w, h, fn, n = 4) {
  const ch = Array.from({ length: n }, () => new Float32Array(w * h));
  const out = new Float64Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    fn((x + 0.5) / w, (y + 0.5) / h, out);
    for (let c = 0; c < n; c++) ch[c][y * w + x] = out[c];
  }
  return ch;
}
/** Contrast-normalise each channel to [0,1] (optionally with gamma), pack into an RGBA/RGB PNG + review sheet. */
export function writePacked(ctx, name, w, h, chans, { gamma = [], norm = [] } = {}) {
  const n = chans.length;
  const im = img(w, h, n);
  chans.forEach((c0, ci) => {
    const c = norm[ci] === false ? c0 : normalize(c0);
    const g = gamma[ci] ?? 1;
    for (let i = 0; i < w * h; i++) im.data[i * n + ci] = Math.round(Math.pow(Math.min(1, Math.max(0, c[i])), g) * 255);
  });
  const files = { [`${name}.png`]: save(path.join(ctx.outDir, `${name}.png`), im) };
  // review: each channel tiled 2×2 so seams are visible
  const panels = [];
  for (let ci = 0; ci < n; ci++) {
    const one = channel(im, ci);
    const t = img(w * 2, h * 2, 3);
    for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) { const s = ((y % h) * w + (x % w)) * 3, o = (y * w * 2 + x) * 3; t.data[o] = one.data[s]; t.data[o + 1] = one.data[s + 1]; t.data[o + 2] = one.data[s + 2]; }
    panels.push(w * 2 > 1024 ? down(t, 2) : t);
  }
  const review = path.join(ctx.reviewDir, `${name}_sheet.png`);
  save(review, sheet([panels]));
  return { files, review };
}
