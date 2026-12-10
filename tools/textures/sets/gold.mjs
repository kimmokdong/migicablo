// gold — hammered, worn bronze-gold: overlapping peen dimples, wear scratches, darkened cavities. metallic = 1. Tile = 1 m.
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep, lerp } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 1;

export default function gold(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P), metal = new Float32Array(P).fill(1);
  const goldC = [0.86, 0.6, 0.27], bronze = [0.62, 0.38, 0.17], dark = [0.18, 0.11, 0.05];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    worley(u, v, 22, 22, 1, 0.9);
    const d1 = W.f1 * W.f1;
    worley(u + 0.01 * pnoise(u, v, 10, 2), v, 55, 55, 3, 0.9);
    const d2 = W.f1 * W.f1;
    // scratches: patch-local straight streaks
    worley(u, v, 7, 7, 4);
    const a = hashf(W.id, 1) * Math.PI;
    const s = (-W.vx * Math.sin(a) + -W.vy * Math.cos(a)) * 7;
    const sc = Math.pow(Math.abs(pnoise(s * 0.08, (-W.vx * Math.cos(a) + W.vy * Math.sin(a)) * 0.02, 1e6, 5)), 0.3);
    const scratch = (1 - smoothstep(0.0, 0.08, Math.abs(Math.sin(s * 60 + 3 * fbm(u, v, 8, 2, 6))))) * smoothstep(0.2, 0.5, fbm(u, v, 6, 3, 7)) * (1 - sc * 0.5);
    const macro = 0.0015 * fbm(u, v, 3, 4, 8);
    const h = macro + 0.0012 * d1 + 0.0005 * d2 - 0.00015 * scratch + 0.00005 * pnoise(u, v, 500, 9);
    height[i] = h;
    const cav = smoothstep(0.15, 0.65, 1 - (0.6 * d1 + 0.4 * d2) * 2.2); // dimple centres + general low areas
    const grime = smoothstep(0.15, 0.55, -fbm(u, v, 5, 4, 10) + 0.15 * pnoise(u, v, 40, 13)) * 0.6;
    const wear = smoothstep(0.1, 0.6, d1) * (1 - grime);
    const col = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      let k = lerp(bronze[c], goldC[c], 0.45 + 0.4 * wear + 0.15 * fbm(u, v, 4, 3, 11));
      k = lerp(k, dark[c], clamp(grime * 0.7 + cav * 0.25));
      k = lerp(k, goldC[c] * 1.08, scratch * 0.5);
      col[c] = k;
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(0.32 + 0.3 * grime + 0.12 * cav - 0.1 * wear + 0.05 * pnoise(u, v, 200, 12), 0.15, 0.9);
  }
  return finishSet(ctx, { name: 'gold', N, tileM: TILE, height, albedo, rough, metal, normalStrength: 2.0, aoStrength: 1.0, albedoAO: 0.2, aoRadii: [3, 8, 20] });
}
