// env_clouds — 1024² seamless RGBA cloud layers: R billowy low-freq, G wispy cirrus, B detail erosion, A coverage mask.
import { fbm, worley, W, pnoise, clamp, smoothstep, value } from '../lib/noise.mjs';
import { evalChannels, writePacked } from '../lib/maps.mjs';

function billow(u, v, f, oct, seed) {
  let s = 0, a = 1, n = 0, ff = f;
  for (let o = 0; o < oct; o++) { worley(u, v, ff, ff, seed + o); s += a * (1 - Math.min(1, W.f1)); n += a; a *= 0.5; ff *= 2; }
  return s / n;
}

export default function envClouds(ctx) {
  const N = 1024;
  const ch = evalChannels(N, N, (u, v, o) => {
    const wu = u + 0.05 * fbm(u, v, 2, 3, 1), wv = v + 0.05 * fbm(u, v, 2, 3, 2);
    o[0] = 0.6 * billow(wu, wv, 4, 4, 3) + 0.4 * (0.5 + 0.5 * fbm(wu, wv, 3, 5, 4));
    // cirrus: stretched along u, warped
    const cu = u + 0.08 * fbm(u, v, 2, 3, 5);
    o[1] = Math.pow(clamp(0.5 + 0.6 * fbm(cu, v + 0.03 * pnoise(u, v, 4, 6), 2, 6, 7, 0.55, 8)), 1.5);
    o[2] = 0.5 * billow(u, v, 16, 3, 8) + 0.5 * (0.5 + 0.5 * fbm(u, v, 24, 3, 9));
    o[3] = smoothstep(-0.2, 0.3, fbm(u, v, 2, 5, 10) + 0.1 * fbm(u, v, 8, 3, 11));
  });
  return writePacked(ctx, 'env_clouds', N, N, ch, { norm: [true, true, true, false] });
}
