// vfx_ramps — 256×64 RGBA: 16 rows of 4 px. u=0 transparent/dark → element secondary → core → hot near-white at u=1.
// Row order: fire, water, ice, lightning, poison, wind, earth, light, dark, gravity, then 6 fusion/neutral ramps.
import path from 'node:path';
import fs from 'node:fs';
import { img, save, hex, enc, resize, toRGB } from '../lib/image.mjs';
import { smoothstep } from '../lib/noise.mjs';

// stops: [t, '#hex', alpha]; colours from ART_DIRECTION §3
const R = [
  ['fire', [[0, '#120404', 0], [0.25, '#5a0e06', 0.35], [0.5, '#c0300c', 0.75], [0.7, '#ff5a1f', 0.95], [0.86, '#ffb84a', 1], [1, '#fff4d8', 1]]],
  ['water', [[0, '#02121a', 0], [0.3, '#0a4a5a', 0.35], [0.55, '#1a8fa8', 0.75], [0.78, '#4fc3f7', 0.95], [1, '#eafaff', 1]]],
  ['ice', [[0, '#040c24', 0], [0.3, '#123a8a', 0.4], [0.6, '#6cc6ff', 0.8], [0.8, '#beebff', 0.95], [1, '#f6fdff', 1]]],
  ['lightning', [[0, '#0a0620', 0], [0.3, '#3a2a9a', 0.35], [0.55, '#7c6cff', 0.8], [0.8, '#c8c0ff', 0.95], [1, '#f6f4ff', 1]]],
  ['poison', [[0, '#0a0e02', 0], [0.3, '#3a4a0c', 0.4], [0.55, '#6fae1e', 0.75], [0.78, '#9be23c', 0.95], [1, '#f2ffd0', 1]]],
  ['wind', [[0, '#061410', 0], [0.3, '#2c6a5a', 0.25], [0.6, '#8fe0c4', 0.65], [0.82, '#d8fff2', 0.9], [1, '#ffffff', 1]]],
  ['earth', [[0, '#0e0904', 0], [0.3, '#3a2a1c', 0.45], [0.55, '#8a5a2a', 0.8], [0.78, '#c98b4b', 0.95], [1, '#fff0d8', 1]]],
  ['light', [[0, '#141004', 0], [0.3, '#6a5214', 0.3], [0.55, '#d8a83a', 0.75], [0.8, '#fff3b0', 0.95], [1, '#fffef4', 1]]],
  ['dark', [[0, '#000000', 0], [0.3, '#1a0b2e', 0.55], [0.6, '#4a1f7a', 0.8], [0.82, '#9d4edd', 0.95], [1, '#f0dcff', 1]]],
  ['gravity', [[0, '#05030f', 0], [0.3, '#2b1b6b', 0.5], [0.6, '#7a3aa8', 0.8], [0.82, '#ff7ae0', 0.95], [1, '#fff0fb', 1]]],
  ['fusion_hellfire', [[0, '#120404', 0], [0.3, '#7a1a08', 0.4], [0.55, '#ff5a1f', 0.8], [0.75, '#ffb84a', 0.95], [0.9, '#d8fff2', 1], [1, '#ffffff', 1]]],
  ['fusion_stormfrost', [[0, '#040820', 0], [0.3, '#2a3a9a', 0.4], [0.55, '#7c6cff', 0.8], [0.78, '#beebff', 0.95], [1, '#ffffff', 1]]],
  ['fusion_magma', [[0, '#0a0604', 0], [0.3, '#3a2a1c', 0.5], [0.55, '#a8300c', 0.85], [0.78, '#ff7a2a', 0.95], [1, '#fff0c8', 1]]],
  ['fusion_void', [[0, '#000000', 0], [0.3, '#1a0b2e', 0.55], [0.55, '#2b1b6b', 0.8], [0.8, '#c04ee0', 0.95], [1, '#ffd8f6', 1]]],
  ['fusion_venom_tide', [[0, '#02100c', 0], [0.3, '#1a5a4a', 0.4], [0.55, '#4fc3a8', 0.8], [0.8, '#9be23c', 0.95], [1, '#f4fff0', 1]]],
  ['neutral', [[0, '#000000', 0], [0.35, '#3a3a40', 0.4], [0.7, '#a8a8b4', 0.85], [1, '#ffffff', 1]]],
];

function sampleRamp(stops, t) {
  let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
  const [t0, c0, a0] = stops[i], [t1, c1, a1] = stops[i + 1];
  const k = smoothstep(0, 1, (t - t0) / (t1 - t0));
  const A = hex(c0), B = hex(c1);
  return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k, a0 + (a1 - a0) * k];
}

export default function vfxRamps(ctx) {
  const W = 256, H = 64, im = img(W, H, 4);
  R.forEach(([, stops], row) => {
    for (let x = 0; x < W; x++) {
      const [r, g, b, a] = sampleRamp(stops, x / (W - 1)); // colour interpolated in linear, stored sRGB
      for (let y = row * 4; y < row * 4 + 4; y++) { const o = (y * W + x) * 4; im.data[o] = enc(r); im.data[o + 1] = enc(g); im.data[o + 2] = enc(b); im.data[o + 3] = Math.round(a * 255); }
    }
  });
  const files = { 'vfx_ramps.png': save(path.join(ctx.outDir, 'vfx_ramps.png'), im) };
  const meta = { file: 'vfx_ramps.png', rowHeightPx: 4, rows: R.map(([n], i) => ({ name: n, row: i, v: 1 - (i * 4 + 2) / H })) };
  fs.writeFileSync(path.join(ctx.outDir, 'vfx_ramps.json'), JSON.stringify(meta, null, 1) + '\n');
  files['vfx_ramps.json'] = fs.statSync(path.join(ctx.outDir, 'vfx_ramps.json')).size;
  save(path.join(ctx.reviewDir, 'vfx_ramps_sheet.png'), resize(toRGB(im, [0, 0, 0], true), 1024, 512));
  return { files, review: path.join(ctx.reviewDir, 'vfx_ramps_sheet.png') };
}
