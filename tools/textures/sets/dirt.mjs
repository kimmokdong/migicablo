// dirt — packed earth with small pebbles, shallow ruts and fine crumbs. Tile = 3 m.
import { fbm, pnoise, worley, W, hashf, clamp, smoothstep, lerp, ridged } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 3;

function pebbleLayer(u, v, cells, seed, prob, out) {
  worley(u, v, cells, cells, seed, 0.9);
  const id = W.id;
  if (hashf(id, 1) > prob) return false;
  const a = hashf(id, 2) * Math.PI, ex = 1 + 0.8 * hashf(id, 3);
  const r = 0.18 + 0.2 * hashf(id, 4);
  const px = W.vx * Math.cos(a) + W.vy * Math.sin(a), py = -W.vx * Math.sin(a) + W.vy * Math.cos(a);
  const d = Math.hypot(px * ex, py) / r;
  if (d >= 1) return false;
  out.d = d; out.id = id; out.r = r * (3 / cells);
  return true;
}

export default function dirt(ctx) {
  const P = N * N;
  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const o = { d: 0, id: 0, r: 0 };
  const pebPal = [[0.30, 0.28, 0.30], [0.36, 0.32, 0.28], [0.22, 0.21, 0.22], [0.42, 0.38, 0.34], [0.27, 0.22, 0.18]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const base = 0.008 * fbm(u, v, 4, 5, 1) - 0.004 * Math.pow(ridged(u, v, 3, 3, 2, 0.5, 1), 3) + 0.0015 * fbm(u, v, 40, 3, 3);
    worley(u, v, 500, 500, 4);
    const crumb = W.f1 < 0.4 && hashf(W.id, 1) < 0.35 ? 0.0006 * (1 - W.f1 / 0.4) : 0;
    let h = base + crumb + 0.0003 * pnoise(u, v, 400, 5);
    const tone = fbm(u, v, 5, 4, 6), damp = smoothstep(0.1, 0.5, fbm(u, v, 3, 3, 7));
    const col = [0.16, 0.125, 0.095].map((c) => c * (1 + 0.18 * tone) * (1 - 0.25 * damp) * (1 + 0.1 * pnoise(u, v, 300, 8)));
    col[0] *= 1 + 0.06 * fbm(u, v, 8, 3, 9);
    let rg = 0.9 - 0.08 * damp;
    // pebbles: two sizes
    let peb = false;
    if (pebbleLayer(u, v, 40, 10, 0.14, o) || pebbleLayer(u, v, 90, 11, 0.12, o)) peb = true;
    if (peb) {
      const dome = Math.sqrt(1 - o.d * o.d);
      const ph = base * 0.7 + o.r * 0.3 * dome - o.r * 0.06 + 0.0003 * pnoise(u, v, 300, 12);
      if (ph > h) {
        h = ph;
        const pc = pebPal[Math.floor(hashf(o.id, 5) * pebPal.length)];
        const k = (0.8 + 0.35 * hashf(o.id, 6)) * (0.7 + 0.3 * dome);
        for (let c = 0; c < 3; c++) col[c] = lerp(lerp(pc[c] * k, col[c], 0.35), col[c], smoothstep(0.8, 1, o.d));
        rg = 0.7;
      }
    }
    height[i] = h;
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = rg;
  }
  return finishSet(ctx, { name: 'dirt', N, tileM: TILE, height, albedo, rough, normalStrength: 1.2, aoStrength: 1.3, albedoAO: 0.35 });
}
