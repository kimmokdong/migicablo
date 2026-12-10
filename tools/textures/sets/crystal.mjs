// crystal — subtle faceted + striated relief for amethyst crystals; albedo near-white for tinting. Tile = 1 m.
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 1;

function facet(u, v, n, seed) {
  worley(u, v, n, n, seed, 0.9, true);
  const a = hashf(W.id, 1) * Math.PI * 2, s = 0.2 + 0.8 * hashf(W.id, 2);
  return { h: (-W.vx * Math.cos(a) - W.vy * Math.sin(a)) * s, e: W.edge, id: W.id };
}

export default function crystal(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const A = facet(u, v, 4, 1), B = facet(u, v, 11, 2);
    // growth striations run along v (crystal long axis)
    const stri = 0.5 * pnoise(u, v, 160, 3, 4) + 0.25 * pnoise(u, v, 320, 4, 8) + 0.15 * pnoise(u, v, 640, 5, 8);
    const ridge = 1 - smoothstep(0, 0.02, A.e); // facet ridges
    const h = 0.012 * A.h + 0.003 * B.h + 0.0005 * stri + 0.0015 * ridge + 0.0008 * fbm(u, v, 6, 3, 6);
    height[i] = h;
    const inc = smoothstep(0.35, 0.7, fbm(u, v, 5, 4, 7)); // cloudy inclusions
    const g = 0.86 - 0.08 * inc + 0.03 * hashf(A.id, 3) + 0.04 * ridge;
    albedo[i * 3] = g * 0.99; albedo[i * 3 + 1] = g * 0.98; albedo[i * 3 + 2] = g;
    rough[i] = clamp(0.1 + 0.18 * inc + 0.05 * Math.abs(stri) + 0.05 * hashf(B.id, 4), 0.05, 0.6);
  }
  return finishSet(ctx, { name: 'crystal', N, tileM: TILE, height, albedo, rough, normalStrength: 1.2, aoStrength: 0.6, albedoAO: 0.1, farTiles: 4 });
}
