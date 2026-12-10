// vfx_noise2 — 512² RGBA seamless: R vertical flame streaks, G curl-distorted swirl fBm, B cracks/veins (thin bright lines), A caustics.
import { fbm, pnoise, worley, W, clamp, smoothstep } from '../lib/noise.mjs';
import { evalChannels, writePacked } from '../lib/maps.mjs';

// curl of a periodic potential (finite differences) — divergence-free swirl
function curl(u, v, f, seed) {
  const e = 1 / 2048;
  const dpdx = (fbm(u + e, v, f, 3, seed) - fbm(u - e, v, f, 3, seed)) / (2 * e);
  const dpdy = (fbm(u, v + e, f, 3, seed) - fbm(u, v - e, f, 3, seed)) / (2 * e);
  return [dpdy, -dpdx];
}

export default function vfxNoise2(ctx) {
  const N = 512;
  const ch = evalChannels(N, N, (u, v, o) => {
    // R: flame streaks — high frequency across, low along v, warped sideways
    const wx = u + 0.04 * fbm(u, v, 3, 3, 1);
    o[0] = Math.pow(clamp(0.5 + 0.55 * fbm(wx, v, 6, 5, 2, 0.55, 1) + 0.25 * pnoise(wx, v, 24, 3, 2)), 1.6);
    // G: swirl — advect domain along curl field in 3 steps
    let x = u, y = v;
    for (let k = 0; k < 3; k++) { const c = curl(x, y, 3, 4); x += c[0] * 0.0025; y += c[1] * 0.0025; }
    o[1] = fbm(x, y, 4, 5, 5);
    // B: cracks / veins
    const cu = u + 0.05 * fbm(u, v, 4, 4, 6), cv = v + 0.05 * fbm(u, v, 4, 4, 7);
    worley(cu, cv, 6, 6, 8, 1, true); const e1 = W.edge;
    worley(cu, cv, 14, 14, 9, 1, true); const e2 = W.edge;
    o[2] = Math.max(1 - smoothstep(0.0, 0.025, e1), (1 - smoothstep(0.0, 0.03, e2)) * smoothstep(0.0, 0.3, fbm(u, v, 5, 3, 10)) * 0.7);
    // A: caustics — sharpened warped cell borders, two layers
    const au = u + 0.06 * fbm(u, v, 3, 3, 11), av = v + 0.06 * fbm(u, v, 3, 3, 12);
    worley(au, av, 7, 7, 13, 1, true); const c1 = Math.pow(clamp(1 - W.edge * 6), 6);
    worley(av + 0.3, au, 9, 9, 14, 1, true); const c2 = Math.pow(clamp(1 - W.edge * 6), 6);
    o[3] = clamp(c1 + c2 * 0.8);
  });
  return writePacked(ctx, 'vfx_noise2', N, N, ch, { norm: [true, true, false, false] });
}
