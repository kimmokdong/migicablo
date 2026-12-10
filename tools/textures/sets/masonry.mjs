// masonry — ashlar block wall courses with recessed mortar, rounded/chipped edges, a few broken corners. Tile = 3 m (v = up).
import { fbm, pnoise, worley, W, rng, hashf, clamp, smoothstep, lerp, ridged } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 3;

export default function masonry(ctx) {
  const R = rng(4242);
  // courses (metres, sum = 3) and per-course block widths (sum = 3, random phase)
  const courses = [0.52, 0.44, 0.58, 0.48, 0.40, 0.58];
  const rows = [];
  let acc = 0;
  for (const h of courses) {
    const widths = [];
    let s = 0;
    while (s < 3 - 1e-6) {
      let w = R.range(0.55, 1.25);
      if (3 - s - w < 0.45) w = 3 - s;
      widths.push(w); s += w;
    }
    rows.push({ y0: acc / 3, y1: (acc + h) / 3, widths: widths.map((w) => w / 3), off: R() });
    acc += h;
  }
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const pal = [[0.34, 0.31, 0.345], [0.39, 0.355, 0.34], [0.30, 0.29, 0.315], [0.36, 0.33, 0.37], [0.32, 0.30, 0.28]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const wu = u + 0.0025 * fbm(u, v, 12, 3, 1), wv = v + 0.0025 * fbm(u, v, 12, 3, 2);
    const vv = ((wv % 1) + 1) % 1;
    let ri = rows.findIndex((r) => vv >= r.y0 && vv < r.y1); if (ri < 0) ri = rows.length - 1;
    const row = rows[ri];
    let uu = ((wu - row.off) % 1 + 1) % 1;
    let bi = 0, bx0 = 0;
    while (bi < row.widths.length - 1 && uu >= bx0 + row.widths[bi]) { bx0 += row.widths[bi]; bi++; }
    const bw = row.widths[bi], bh = row.y1 - row.y0;
    // local metres from block centre
    const lx = (uu - bx0 - bw / 2) * TILE, ly = (vv - row.y0 - bh / 2) * TILE;
    const hx = (bw * TILE) / 2, hy = (bh * TILE) / 2;
    const id = ri * 31 + bi + 1;
    // rounded-rect SDF (metres, negative inside)
    const rad = 0.025 + 0.02 * hashf(id, 1);
    const qx = Math.abs(lx) - hx + rad, qy = Math.abs(ly) - hy + rad;
    let sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
    // broken corners: some blocks lose a big chunk at one corner
    const cornerSel = Math.floor(hashf(id, 2) * 4);
    if (hashf(id, 3) < 0.3) {
      const cx = (cornerSel & 1 ? 1 : -1) * hx, cy = (cornerSel & 2 ? 1 : -1) * hy;
      const cr = 0.08 + 0.1 * hashf(id, 4);
      const dc = Math.hypot(lx - cx, ly - cy) - cr * (1 + 0.35 * fbm(u, v, 30, 3, 5));
      sd = Math.max(sd, -dc);
    }
    // small edge chips
    sd += 0.006 * Math.max(0, fbm(u, v, 40, 3, 6)) + 0.003 * pnoise(u, v, 120, 7);
    const mortarHalf = 0.008 + 0.003 * (0.5 + 0.5 * pnoise(u, v, 30, 8));
    const edge = -sd - mortarHalf; // metres inside the block face
    const bevel = 0.012 + 0.012 * hashf(id, 5);
    const t = clamp(edge / bevel);
    const prof = 1 - Math.pow(1 - t, 2.2);
    // block face: slight pillow + tooling + pits
    const pillow = 0.004 * (1 - Math.pow(Math.abs(lx) / hx, 4)) * (1 - Math.pow(Math.abs(ly) / hy, 4));
    const face = 0.02 + pillow + 0.003 * fbm(u, v, 9, 5, 9) - 0.002 * Math.pow(ridged(u, v, 14, 3, 10), 2) + 0.0004 * pnoise(u, v, 300, 11);
    worley(u, v, 160, 160, 12);
    const pit = W.f1 < 0.25 && hashf(W.id, 1) < 0.4 ? 0.0015 * (1 - W.f1 / 0.25) : 0;
    const mortarH = 0.006 + 0.002 * fbm(u, v, 60, 3, 13);
    const inBlock = edge > 0;
    height[i] = inBlock ? mortarH + (face - pit - mortarH) * prof : mortarH;

    const a = pal[Math.floor(hashf(id, 6) * pal.length)];
    const vb = 0.82 + 0.3 * hashf(id, 7);
    const col = [0, 0, 0];
    const mott = fbm(u, v, 6, 5, 14);
    const drip = smoothstep(0.15, 0.6, fbm(u + 0.01 * pnoise(u, v, 6, 15, 2), v, 72, 3, 16, 0.55, 4)) * smoothstep(-0.1, 0.3, fbm(u, v, 3, 2, 17));
    for (let c = 0; c < 3; c++) col[c] = a[c] * vb * (1 + 0.14 * mott) * (1 + 0.07 * pnoise(u, v, 300, 18)) * (1 - 0.2 * drip) * (1 - 40 * pit);
    const edgeGrime = 1 - smoothstep(0, 0.03, edge);
    for (let c = 0; c < 3; c++) col[c] = lerp(col[c], [0.16, 0.14, 0.13][c], edgeGrime * 0.4);
    let rg = 0.82 + 0.06 * mott;
    if (!inBlock) {
      const mo = [0.22, 0.20, 0.19].map((m) => m * (0.75 + 0.5 * (0.5 + 0.5 * pnoise(u, v, 200, 19))));
      const moss = smoothstep(0.3, 0.55, fbm(u, v, 8, 3, 20));
      for (let c = 0; c < 3; c++) col[c] = lerp(mo[c], [0.07, 0.085, 0.035][c], moss * 0.8);
      rg = 0.93;
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(rg, 0.4, 1);
  }
  return finishSet(ctx, { name: 'masonry', N, tileM: TILE, height, albedo, rough, normalStrength: 1.5, aoStrength: 1.2, albedoAO: 0.35, preview: { az: 110 } });
}
