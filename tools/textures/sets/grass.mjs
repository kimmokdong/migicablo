// grass — top-down short grass/moss ground: z-buffered splatted blades in clumps, flow-field directions, moss base.
// Tile = 3 m. Muted olive, low saturation.
import { fbm, pnoise, worley, W, rng, clamp, smoothstep, lerp } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 3;

export default function grass(ctx) {
  const P = N * N, R = rng(777);
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const clump = new Float32Array(P);
  // ---- base layer: soil + moss cushions ----
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    worley(u + 0.03 * fbm(u, v, 4, 2, 1), v + 0.03 * fbm(u, v, 4, 2, 2), 12, 12, 3);
    const cl = clamp(1 - W.f1 * 1.1) * 0.8 + 0.35 * (0.5 + 0.5 * fbm(u, v, 5, 3, 4));
    clump[i] = clamp(cl);
    const moss = 0.5 + 0.5 * fbm(u, v, 16, 4, 5);
    const soilC = [0.07, 0.058, 0.045], mossC = [0.065, 0.075, 0.032], mossL = [0.11, 0.12, 0.055];
    const mt = smoothstep(0.35, 0.6, moss);
    const ml = 0.5 + 0.5 * pnoise(u, v, 128, 6);
    for (let c = 0; c < 3; c++) albedo[i * 3 + c] = lerp(soilC[c], lerp(mossC[c], mossL[c], ml), mt) * (0.85 + 0.3 * (0.5 + 0.5 * pnoise(u, v, 300, 7)));
    height[i] = 0.002 * moss + 0.0015 * pnoise(u, v, 200, 8) * mt + 0.001 * fbm(u, v, 40, 3, 9);
    rough[i] = 0.95;
  }
  // ---- blades ----
  const zb = Float32Array.from(height);
  const dark = [0.035, 0.045, 0.02], mid = [0.078, 0.092, 0.038], tip = [0.15, 0.165, 0.078], dry = [0.19, 0.17, 0.105];
  const COUNT = 260000;
  for (let b = 0; b < COUNT; b++) {
    const bx = R() * N, by = R() * N;
    const bi = (by | 0) * N + (bx | 0);
    const dens = clump[bi];
    if (R() > 0.04 + 1.1 * dens * dens) continue;
    const u = bx / N, v = by / N;
    const flow = fbm(u, v, 3, 3, 20) * Math.PI * 1.6 + 0.6 * fbm(u, v, 12, 2, 21);
    worley(u + 0.03 * fbm(u, v, 4, 2, 1), v + 0.03 * fbm(u, v, 4, 2, 2), 12, 12, 3);
    const radial = Math.atan2(-W.vy, -W.vx);
    const rw = smoothstep(0.05, 0.4, W.f1) * 0.4;
    const ang = Math.atan2(lerp(Math.sin(flow), Math.sin(radial), rw), lerp(Math.cos(flow), Math.cos(radial), rw)) + (R() - 0.5) * 1.5;
    const len = (5 + 12 * R()) * (0.6 + 0.6 * dens);
    const wid = 0.9 + 0.9 * R();
    const hgt = (0.006 + 0.016 * R()) * (0.3 + 1.2 * dens);
    const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len;
    const mf = fbm(u, v, 2, 3, 23);
    const macro = [1 + 0.12 * mf, 1 + 0.05 * mf, 1 - 0.06 * mf].map((m) => m * (1 + 0.12 * fbm(u, v, 3, 2, 24)));
    const dryness = smoothstep(0.3, 0.8, 0.5 + 0.5 * fbm(u, v, 6, 3, 22)) * R();
    const shade = 0.75 + 0.5 * R();
    const x0 = Math.floor(Math.min(bx, bx + dx) - 3), x1 = Math.ceil(Math.max(bx, bx + dx) + 3);
    const y0 = Math.floor(Math.min(by, by + dy) - 3), y1 = Math.ceil(Math.max(by, by + dy) + 3);
    const ll = dx * dx + dy * dy;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const qx = px + 0.5 - bx, qy = py + 0.5 - by;
      const t = clamp((qx * dx + qy * dy) / ll);
      const ex = qx - dx * t, ey = qy - dy * t;
      const w = wid * (1 - 0.75 * t);
      const d = Math.sqrt(ex * ex + ey * ey);
      if (d > w) continue;
      const wx = ((px % N) + N) % N, wy = ((py % N) + N) % N, k = wy * N + wx;
      // blade rises from root then bends over: height peaks mid-length
      const across = 1 - (d / w) * (d / w);
      const z = height[k] * 0.3 + hgt * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (0.75 + 0.25 * across);
      if (z <= zb[k]) continue;
      zb[k] = z;
      for (let c = 0; c < 3; c++) {
        let col = t < 0.5 ? lerp(dark[c], mid[c], t * 2) : lerp(mid[c], tip[c], (t - 0.5) * 2);
        col = lerp(col, dry[c], dryness * t);
        albedo[k * 3 + c] = col * shade * (0.85 + 0.15 * across) * macro[c];
      }
      rough[k] = 0.72 + 0.12 * (1 - across);
    }
  }
  // a few tiny violet/blue flower specks would belong to a decal layer, not the tileable base (kept out on purpose)
  return finishSet(ctx, { name: 'grass', N, tileM: TILE, height: zb, albedo, rough, normalStrength: 0.9, aoStrength: 1.4, aoRadii: [2, 6, 18], albedoAO: 0.45, farTiles: 6 });
}
