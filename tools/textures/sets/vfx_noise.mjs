// vfx_noise — 512² RGBA seamless: R Perlin fBm, G inverted Worley (cells bright), B ridged/turbulence, A low-freq value noise.
import { fbm, worley, W, ridged, turb, value } from '../lib/noise.mjs';
import { evalChannels, writePacked } from '../lib/maps.mjs';

export default function vfxNoise(ctx) {
  const N = 512;
  const ch = evalChannels(N, N, (u, v, o) => {
    o[0] = fbm(u, v, 4, 6, 1);
    worley(u, v, 8, 8, 2); const a = W.f1; worley(u, v, 16, 16, 3);
    o[1] = (1 - Math.min(1, a)) * 0.7 + (1 - Math.min(1, W.f1)) * 0.3;
    o[2] = 0.6 * ridged(u, v, 4, 5, 4) + 0.4 * turb(u, v, 4, 5, 5);
    o[3] = 0.65 * value(u, v, 3, 6) + 0.35 * value(u, v, 6, 7);
  });
  return writePacked(ctx, 'vfx_noise', N, N, ch, { gamma: [1, 1.3, 1.1, 1] });
}
