// cobble — small rounded cobbles (12–25 cm) for paths, soil/moss between. Tile = 3 m.
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep, lerp } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 3, CELLS = 16; // 3 m / 16 ≈ 19 cm average cobble

export default function cobble(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const pal = [[0.30, 0.28, 0.31], [0.36, 0.325, 0.31], [0.26, 0.25, 0.28], [0.40, 0.37, 0.36], [0.33, 0.30, 0.34], [0.29, 0.26, 0.24]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const wu = u + 0.006 * fbm(u, v, 8, 3, 1) + 0.002 * pnoise(u, v, 60, 3), wv = v + 0.006 * fbm(u, v, 8, 3, 2) + 0.002 * pnoise(u, v, 60, 4);
    worley(wu, wv, CELLS, CELLS, 5, 0.8, true);
    const id = W.id, e = W.edge; // cell units (1 = 19 cm)
    const gap = 0.04 + 0.025 * (0.5 + 0.5 * fbm(u, v, 20, 2, 6));
    const r = 0.1 + 0.08 * hashf(id, 1);
    const t = clamp((e - gap) / r);
    const body = 1 - 0.9 * Math.min(1, W.f1 * W.f1 * 1.6);
    const dome = Math.sqrt(1 - (1 - t) * (1 - t)) * (0.45 + 0.55 * body);
    const top = 0.035 + 0.012 * hashf(id, 2) + 0.004 * fbm(u, v, 30, 3, 7) + 0.0004 * pnoise(u, v, 400, 8);
    const mossN = 0.5 + 0.5 * fbm(u, v, 10, 4, 9);
    const soilH = 0.004 + 0.004 * fbm(u, v, 60, 3, 10) * (mossN > 0.5 ? 1.5 : 1);
    const inside = e > gap;
    height[i] = inside ? soilH + (top - soilH) * dome : soilH;

    const a = pal[Math.floor(hashf(id, 3) * pal.length)], b = pal[Math.floor(hashf(id, 4) * pal.length)];
    const vb = 0.82 + 0.3 * hashf(id, 5);
    const col = [0, 0, 0];
    const fine = 1 + 0.08 * pnoise(u, v, 300, 11) + 0.1 * fbm(u, v, 40, 3, 12);
    for (let c = 0; c < 3; c++) col[c] = lerp(a[c], b[c], hashf(id, 6)) * vb * fine;
    // polished, lighter tops; grime toward the base
    const polish = smoothstep(0.75, 1, dome);
    const grime = 1 - smoothstep(0, 0.5, t);
    for (let c = 0; c < 3; c++) col[c] = lerp(col[c] * (1 + 0.1 * polish), [0.13, 0.11, 0.095][c], grime * 0.45);
    let rg = 0.78 - 0.18 * polish + 0.08 * grime;
    if (!inside || t < 0.12) {
      const m = smoothstep(0.45, 0.65, mossN) * (inside ? 1 - t / 0.12 : 1);
      const soil = [0.075, 0.062, 0.05].map((s) => s * (0.8 + 0.4 * (0.5 + 0.5 * pnoise(u, v, 200, 13))));
      const moss = [0.07, 0.085, 0.032].map((s) => s * (0.8 + 0.6 * (0.5 + 0.5 * pnoise(u, v, 150, 14))));
      const k = inside ? 1 - t / 0.12 : 1;
      for (let c = 0; c < 3; c++) col[c] = lerp(col[c], lerp(soil[c], moss[c], m), k);
      rg = lerp(rg, 0.95, k);
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(rg, 0.4, 1);
  }
  return finishSet(ctx, { name: 'cobble', N, tileM: TILE, height, albedo, rough, normalStrength: 1.3, aoStrength: 1.2, albedoAO: 0.35 });
}
