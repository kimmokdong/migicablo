// cloth — fine plain-weave fabric, neutral grey albedo for tinting, strong weave normal. Tile = 0.5 m (128 threads).
import { fbm, pnoise, value, clamp, lerp } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 0.5, T = 128, PX = N / T; // 8 px per thread

export default function cloth(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const ti = Math.floor(x / PX), tj = Math.floor(y / PX);
    const fx = (x + 0.5) / PX - ti, fy = (y + 0.5) / PX - tj;
    // per-thread thickness (slubs) along its length
    const warpTh = 0.8 + 0.25 * value(ti / T, v, T, 11, 12) + 0.08 * (value(ti / T, 0, T, 12, 1) - 0.5);
    const weftTh = 0.8 + 0.25 * value(u, tj / T, 12, 13, T) + 0.08 * (value(0, tj / T, 1, 14, T) - 0.5);
    // over/under undulation
    const warpZ = Math.cos(Math.PI * ((y + 0.5) / PX - 0.5) + Math.PI * ti);
    const weftZ = -Math.cos(Math.PI * ((x + 0.5) / PX - 0.5) + Math.PI * tj);
    const acrossW = Math.max(0, 1 - Math.pow((fx - 0.5) * 2 / warpTh, 2));
    const acrossF = Math.max(0, 1 - Math.pow((fy - 0.5) * 2 / weftTh, 2));
    const hw = Math.sqrt(acrossW) * (0.6 + 0.4 * warpZ);
    const hf = Math.sqrt(acrossF) * (0.6 + 0.4 * weftZ);
    // fibre striations along each thread
    const fibW = 0.06 * pnoise(u * 2, v, 512, 15, 64);
    const fibF = 0.06 * pnoise(u, v * 2, 64, 16, 512);
    const top = hw >= hf ? hw + fibW : hf + fibF;
    const wrinkle = 0.25 * fbm(u, v, 2, 4, 17);
    height[i] = 0.00035 * (top + wrinkle * 2);
    const gapDark = clamp(Math.max(hw, hf) * 1.4);
    const g = 0.5 * (0.88 + 0.12 * gapDark) * (1 + 0.04 * (hw >= hf ? value(ti / T, 0, T, 18, 1) - 0.5 : value(0, tj / T, 1, 19, T) - 0.5)) * (1 + 0.04 * fbm(u, v, 4, 3, 20));
    albedo[i * 3] = g; albedo[i * 3 + 1] = g; albedo[i * 3 + 2] = g;
    rough[i] = lerp(0.95, 0.78, gapDark);
  }
  return finishSet(ctx, { name: 'cloth', N, tileM: TILE, height, albedo, rough, normalStrength: 2.5, aoStrength: 1.0, albedoAO: 0.25, aoRadii: [2, 4, 10], farTiles: 4 });
}
