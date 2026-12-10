// stone — weathered carved ruin stone surface (no blocks): chisel-mark patches, pitting, fine cracks, soft stains.
// Tile = 3 m, used triplanar on pillars/arches (so drip streaks are vertical in v).
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep, lerp, ridged } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 3;

export default function stone(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const base = [0.33, 0.305, 0.34], warm = [0.38, 0.34, 0.31], cool = [0.27, 0.265, 0.30];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    // macro undulation / weathering
    const wu = u + 0.02 * fbm(u, v, 3, 3, 1), wv = v + 0.02 * fbm(u, v, 3, 3, 2);
    const macro = 0.012 * fbm(wu, wv, 3, 5, 3);
    // spalling: surface skin flaked off in irregular plates (sharp step)
    const spN = fbm(u, v, 5, 5, 33) + 0.15 * pnoise(u, v, 60, 34);
    const spall = smoothstep(0.2, 0.235, spN);
    const erosion = -0.006 * Math.pow(ridged(wu, wv, 6, 4, 4), 2.5) - 0.002 * spall * (1 + fbm(u, v, 30, 3, 35));

    // chisel-mark patches: each Voronoi patch carries parallel tooling marks at its own angle
    worley(wu, wv, 9, 9, 5, 0.9, true);
    const pid = W.id, ang = hashf(pid, 1) * Math.PI, freq = 70 + 60 * hashf(pid, 2);
    const lx = -W.vx, ly = -W.vy;
    const along = lx * Math.cos(ang) + ly * Math.sin(ang), across = -lx * Math.sin(ang) + ly * Math.cos(ang);
    const wob = 0.35 * pnoise(u, v, 40, 6);
    const ph = (along * freq / 9) + wob + 0.15 * Math.sin(across * 9);
    const groove = Math.pow(Math.abs(Math.sin(ph * Math.PI)), 0.6);
    const toolOn = hashf(pid, 3) < 0.7 ? 1 : 0.25;
    const patchFade = smoothstep(0.0, 0.18, W.edge) * smoothstep(-0.2, 0.25, fbm(u, v, 6, 3, 30));
    const chisel = -0.0016 * (1 - groove) * toolOn * patchFade * (0.6 + 0.4 * fbm(u, v, 20, 2, 7));
    const seam = 0;

    // pitting (two sizes)
    worley(u, v, 140, 140, 8);
    const pitM = smoothstep(-0.2, 0.3, fbm(u, v, 6, 3, 9));
    let pit = W.f1 < 0.28 && hashf(W.id, 1) < 0.5 ? 0.0022 * Math.pow(1 - W.f1 / 0.28, 1.5) * pitM : 0;
    worley(u, v, 360, 360, 10);
    pit += W.f1 < 0.3 && hashf(W.id, 1) < 0.5 ? 0.0006 * (1 - W.f1 / 0.3) : 0;

    // fine cracks: warped Voronoi border network, partially masked
    const cu = u + 0.025 * fbm(u, v, 5, 3, 11), cv = v + 0.025 * fbm(u, v, 5, 3, 12);
    worley(cu, cv, 6, 6, 13, 1, true);
    const c1 = (1 - smoothstep(0.002, 0.008, W.edge)) * smoothstep(0.12, 0.3, fbm(u, v, 4, 3, 14));
    worley(cu + 0.004 * pnoise(u, v, 70, 15), cv, 15, 15, 16, 1, true);
    const c2 = (1 - smoothstep(0.0, 0.012, W.edge)) * smoothstep(0.3, 0.5, fbm(u, v, 7, 3, 17)) * 0.6;
    const crack = clamp(c1 + c2);
    const grain = 0.0004 * pnoise(u, v, 256, 18) + 0.00025 * pnoise(u, v, 512, 19);

    height[i] = macro + erosion + chisel + seam - pit - 0.003 * crack + grain;

    // albedo: soft stains, vertical rain streaks, mineral speckle
    const tone = fbm(u, v, 3, 4, 20), tone2 = fbm(u, v, 7, 4, 21);
    const col = [0, 0, 0];
    for (let c = 0; c < 3; c++) col[c] = lerp(lerp(base[c], warm[c], clamp(0.5 + tone)), cool[c], clamp(0.5 + tone2 * 0.8) * 0.5);
    const streak = smoothstep(0.15, 0.6, fbm(u + 0.01 * pnoise(u, v, 8, 31, 2), v, 96, 3, 22, 0.55, 4)) * smoothstep(-0.05, 0.35, fbm(u, v, 4, 2, 23));
    const stain = smoothstep(0.1, 0.5, fbm(u, v, 5, 5, 24));
    const green = smoothstep(0.25, 0.6, fbm(u, v, 6, 4, 25)) * 0.5;
    const speck = 1 + 0.08 * pnoise(u, v, 300, 26) + 0.05 * pnoise(u, v, 600, 27);
    for (let c = 0; c < 3; c++) {
      let a = col[c] * speck;
      a *= (1 - 0.2 * streak) * (1 + 0.16 * fbm(u, v, 2, 3, 32));
      a = lerp(a, [0.2, 0.17, 0.15][c], stain * 0.4);
      a = lerp(a, [0.14, 0.16, 0.09][c], green * 0.6);
      a *= 1 - 0.55 * crack - 60 * pit;
      a *= (1 + 30 * erosion) * (1 - 0.12 * spall) * (1 + 0.22 * tone2);
      col[c] = a;
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(0.82 + 0.06 * tone - 0.03 * groove * toolOn * patchFade + 0.1 * crack + 0.05 * green, 0.5, 1);
  }
  return finishSet(ctx, { name: 'stone', N, tileM: TILE, height, albedo, rough, normalStrength: 2.0, aoStrength: 1.2, albedoAO: 0.3, farTiles: 6 });
}
