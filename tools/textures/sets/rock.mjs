// rock — natural cliff rock: strata bands, planar breaks (faceted Voronoi planes), fractures. Tile = 5 m (v = up).
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep, lerp, ridged, fract } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 5;

function facets(u, v, n, seed, amp) {
  worley(u, v, n, n, seed, 0.95, true);
  const a = hashf(W.id, 1) * Math.PI * 2, s = 0.35 + 0.65 * hashf(W.id, 2);
  // plane through the feature point with random slope; vx,vy = pixel->feature (cell units)
  const h = (-W.vx * Math.cos(a) - W.vy * Math.sin(a)) * s + (hashf(W.id, 3) - 0.5) * 0.6;
  return { h: h * amp, edge: W.edge, id: W.id };
}

export default function rock(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const bands = [[0.25, 0.235, 0.255], [0.30, 0.275, 0.27], [0.22, 0.215, 0.24], [0.33, 0.30, 0.30], [0.27, 0.25, 0.28], [0.20, 0.19, 0.20]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const wu = u + 0.03 * fbm(u, v, 2, 4, 1), wv = v + 0.03 * fbm(u, v, 2, 4, 2);
    // strata: tilted wavy layers stacked along v
    const sv = wv * 9 + 1.6 * fbm(u, v, 2, 3, 3) + 0.4 * fbm(u, v, 8, 3, 4);
    const layer = Math.floor(sv), f = sv - layer;
    const lr = hashf(((layer % 9) + 9) % 9, 7);
    const ledge = 0.09 * lr + 0.05 * smoothstep(0.0, 0.25, f) - 0.02 * smoothstep(0.75, 1, f);
    // planar breaks at two scales
    const F1 = facets(wu, wv * 1.0, 5, 5, 0.22);
    const F2 = facets(wu + 0.01 * pnoise(u, v, 20, 6), wv, 13, 7, 0.06);
    // fractures along big facet borders + random cracks
    const frac = (1 - smoothstep(0.0, 0.02 + 0.015 * fbm(u, v, 9, 2, 8), F1.edge)) * smoothstep(-0.1, 0.15, fbm(u, v, 4, 3, 15));
    const frac2 = (1 - smoothstep(0.0, 0.03, F2.edge)) * 0.35 * smoothstep(0.1, 0.35, fbm(u, v, 6, 3, 16));
    const cu = u + 0.02 * fbm(u, v, 6, 3, 9);
    worley(cu, v, 10, 10, 10, 1, true);
    const crack = (1 - smoothstep(0.0, 0.012, W.edge)) * smoothstep(0.25, 0.45, fbm(u, v, 5, 3, 11));
    const detail = 0.012 * fbm(wu, wv, 12, 5, 12) - 0.01 * Math.pow(ridged(u, v, 10, 4, 13), 2) + 0.0015 * pnoise(u, v, 300, 14);
    let h = F1.h * 0.55 + F2.h * 0.8 + ledge * 1.1 + detail - 0.06 * frac - 0.02 * frac2 - 0.015 * crack;
    height[i] = h;

    // albedo
    const L9 = ((layer % 9) + 9) % 9, bandOf = (l) => bands[Math.floor(hashf(((l % 9) + 9) % 9, 11) * bands.length)];
    const bc = bandOf(L9);
    const tone = fbm(u, v, 4, 4, 20), mott = fbm(u, v, 16, 4, 21);
    const col = [0, 0, 0];
    const fv = 0.88 + 0.24 * hashf(F1.id, 9);
    const speck = 1 + 0.1 * pnoise(u, v, 256, 22) + 0.06 * pnoise(u, v, 512, 23);
    const lichen = smoothstep(0.3, 0.55, fbm(u, v, 9, 4, 24) + 0.3 * pnoise(u, v, 60, 25)) * 0.5;
    const ore = smoothstep(0.35, 0.6, fbm(u, v, 5, 3, 26)) * 0.35; // warm iron staining
    const drip = smoothstep(0.15, 0.6, fbm(u + 0.01 * pnoise(u, v, 6, 30, 2), v, 64, 3, 27, 0.55, 4)) * 0.18;
    for (let c = 0; c < 3; c++) {
      let a = lerp(bc[c], bandOf(L9 + 1)[c], smoothstep(0.5, 1, f) * 0.5) * (1 + 0.1 * fbm(u, v, 3, 3, 29)) * fv * (1 + 0.12 * tone + 0.1 * mott) * speck;
      a = lerp(a, [0.36, 0.25, 0.17][c], ore);
      a = lerp(a, [0.42, 0.41, 0.36][c], lichen * (0.4 + 0.6 * smoothstep(0.1, 0.6, pnoise(u, v, 90, 28))));
      a *= 1 - drip;
      a *= 1 - 0.6 * frac - 0.3 * frac2 - 0.5 * crack;
      col[c] = a;
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(0.86 + 0.06 * mott + 0.06 * frac - 0.06 * ore, 0.5, 1);
  }
  return finishSet(ctx, { name: 'rock', N, tileM: TILE, height, albedo, rough, normalStrength: 1.3, aoStrength: 1.0, albedoAO: 0.35, farTiles: 5 });
}
