// flagstone — large irregular worn paving slabs (30–90 cm), hand-laid random-rectangle pattern, mossy joints.
// Tile = 4 m. Layout = packed rectangles on a 10 cm torus grid (no Voronoi), merged/broken slabs, warped joints.
import { edt } from '../lib/field.mjs';
import { fbm, pnoise, worley, W, rng, hashf, clamp, smoothstep, lerp, ridged, wrapDelta, fract } from '../lib/noise.mjs';
import { finishSet } from '../lib/pbr.mjs';

const N = 1024, TILE = 4, G = 80; // 5 cm layout grid

function packSlabs(R) {
  const own = new Int32Array(G * G).fill(-1);
  const sizes = [6, 7, 8, 8, 9, 10, 10, 11, 12, 12, 13, 14, 15, 16, 18];
  let n = 0;
  // random-order seeds, each grows a rectangle in random directions while free -> no aligned courses
  const order = Array.from({ length: G * G }, (_, k) => k);
  for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(R() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  const free = (i, j) => own[((j % G + G) % G) * G + ((i % G + G) % G)] < 0;
  for (const start of order) {
    if (own[start] >= 0) continue;
    const tw = R.pick(sizes), th = R.pick(sizes);
    let x0 = start % G, y0 = Math.floor(start / G), x1 = x0, y1 = y0; // inclusive
    const open = [true, true, true, true];
    for (let guard = 0; guard < 64; guard++) {
      const dirs = [];
      if (open[0] && x1 - x0 + 1 < tw) dirs.push(0); if (open[1] && x1 - x0 + 1 < tw) dirs.push(1);
      if (open[2] && y1 - y0 + 1 < th) dirs.push(2); if (open[3] && y1 - y0 + 1 < th) dirs.push(3);
      if (!dirs.length) break;
      const d = dirs[Math.floor(R() * dirs.length)];
      let ok = true;
      if (d < 2) { const xx = d === 0 ? x1 + 1 : x0 - 1; for (let y = y0; y <= y1; y++) if (!free(xx, y)) { ok = false; break; } if (ok) d === 0 ? x1++ : x0--; }
      else { const yy = d === 2 ? y1 + 1 : y0 - 1; for (let x = x0; x <= x1; x++) if (!free(x, yy)) { ok = false; break; } if (ok) d === 2 ? y1++ : y0--; }
      if (!ok) open[d] = false;
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) own[((y % G + G) % G) * G + ((x % G + G) % G)] = n;
    n++;
  }
  // merge thin/small slabs into their longest-border neighbour
  const stats = () => {
    const area = new Map(), cols = new Map(), rows = new Map();
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const id = own[j * G + i];
      area.set(id, (area.get(id) || 0) + 1);
      if (!cols.has(id)) { cols.set(id, new Set()); rows.set(id, new Set()); }
      cols.get(id).add(i); rows.get(id).add(j);
    }
    return { area, cols, rows };
  };
  for (let guard = 0; guard < 500; guard++) {
    const { area, cols, rows } = stats();
    let victim = -1;
    for (const [id, a] of area) if (a < 30 || Math.min(cols.get(id).size, rows.get(id).size) < 5) { victim = id; break; }
    if (victim < 0) break;
    const border = new Map();
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      if (own[j * G + i] !== victim) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = own[((j + dy + G) % G) * G + ((i + dx + G) % G)];
        if (o !== victim) border.set(o, (border.get(o) || 0) + 1);
      }
    }
    let best = -1, bb = -1;
    for (const [o, c] of border) if (c > bb || (c === bb && area.get(o) < area.get(best))) { bb = c; best = o; }
    for (let k = 0; k < G * G; k++) if (own[k] === victim) own[k] = best;
  }
  // compact ids
  const remap = new Map();
  for (let k = 0; k < G * G; k++) { if (!remap.has(own[k])) remap.set(own[k], remap.size); own[k] = remap.get(own[k]); }
  return { own, count: remap.size };
}

export default function flagstone(ctx) {
  const R = rng(20261210);
  const { own, count } = packSlabs(R);

  // per-slab properties
  const cx = new Float64Array(count), cy = new Float64Array(count), area = new Float64Array(count), ref = new Int32Array(count).fill(-1);
  for (let k = 0; k < G * G; k++) {
    const id = own[k], gx = (k % G + 0.5) / G, gy = (Math.floor(k / G) + 0.5) / G;
    if (ref[id] < 0) { ref[id] = k; cx[id] = 0; cy[id] = 0; }
    const rx = ((ref[id] % G) + 0.5) / G, ry = (Math.floor(ref[id] / G) + 0.5) / G;
    cx[id] += wrapDelta(gx - rx); cy[id] += wrapDelta(gy - ry); area[id]++;
  }
  for (let id = 0; id < count; id++) {
    const rx = ((ref[id] % G) + 0.5) / G, ry = (Math.floor(ref[id] / G) + 0.5) / G;
    cx[id] = fract(rx + cx[id] / area[id]); cy[id] = fract(ry + cy[id] / area[id]);
  }
  const split = [];
  for (let id = 0; id < count; id++) {
    const r = hashf(id, 99);
    if (area[id] >= 110 && r < 0.22) { const a = R() * Math.PI; split[id] = { nx: Math.cos(a), ny: Math.sin(a), off: (R() - 0.5) * 0.02, nid: count + split.filter(Boolean).length }; }
  }
  const total = count + split.filter(Boolean).length;
  const parent = new Int32Array(total);
  for (let id = 0; id < count; id++) { parent[id] = id; if (split[id]) parent[split[id].nid] = id; }

  // ---- pixel id map with warped joints ----
  const P = N * N;
  const id = new Int32Array(P);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N;
    const wu = u + 0.016 * fbm(u, v, 3, 3, 11) + 0.005 * fbm(u, v, 13, 3, 12) + 0.0012 * pnoise(u, v, 60, 15);
    const wv = v + 0.016 * fbm(u, v, 3, 3, 13) + 0.005 * fbm(u, v, 13, 3, 14) + 0.0012 * pnoise(u, v, 60, 16);
    let s = own[Math.floor(fract(wv) * G) * G + Math.floor(fract(wu) * G)];
    const sp = split[s];
    if (sp) {
      const dx = wrapDelta(u - cx[s]), dy = wrapDelta(v - cy[s]);
      if (dx * sp.nx + dy * sp.ny + sp.off + 0.008 * fbm(u, v, 20, 4, 17) > 0) s = sp.nid;
    }
    id[y * N + x] = s;
  }
  // ---- distance to joints, with rounded corners ----
  const seed = new Uint8Array(P), fseed = new Uint8Array(P);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, r = y * N + ((x + 1) % N), d = ((y + 1) % N) * N + x;
    for (const o of [r, d]) {
      if (id[i] === id[o]) continue;
      if (parent[id[i]] === parent[id[o]]) { fseed[i] = 1; fseed[o] = 1; } else { seed[i] = 1; seed[o] = 1; }
    }
  }
  const dist = edt(seed, N, N);
  const RAD = 16;
  const inner = new Uint8Array(P);
  for (let i = 0; i < P; i++) inner[i] = dist[i] > RAD ? 1 : 0;
  const dIn = edt(inner, N, N);
  const fdist = edt(fseed, N, N);

  const height = new Float32Array(P), albedo = new Float32Array(P * 3), rough = new Float32Array(P);
  const pal = [
    [0.31, 0.285, 0.32], [0.36, 0.32, 0.305], [0.265, 0.25, 0.285], [0.40, 0.36, 0.345], [0.33, 0.30, 0.35], [0.29, 0.275, 0.265],
  ];
  const soil = [0.075, 0.062, 0.052];
  const mossA = [0.05, 0.062, 0.028], mossB = [0.13, 0.145, 0.06];
  const lichen = [0.50, 0.48, 0.40];
  const col = [0, 0, 0];

  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const u = (x + 0.5) / N, v = (y + 0.5) / N;
    const s = id[i], ps = parent[s];
    // per slab
    const hr = hashf(s, 1), hr2 = hashf(s, 2), hr3 = hashf(s, 3), hr4 = hashf(s, 4);
    const corner = 0.55 + 0.45 * hashf(s, 5);
    const dRound = dist[i] > RAD ? dist[i] : RAD - dIn[i];
    const dR = lerp(dist[i], dRound, corner);
    // joint width + angular chips
    const gapHalf = 2.4 + 1.6 * (0.5 + 0.5 * fbm(u, v, 16, 3, 21)) + 1.2 * Math.max(0, pnoise(u, v, 40, 22));
    worley(u, v, 36, 36, 31);
    const cr = hashf(W.id, 1);
    let chip = cr > 0.8 ? (6 + 10 * hashf(W.id, 2)) * smoothstep(0.75, 0.35, W.f1 + 0.15 * fbm(u, v, 90, 2, 33)) : 0;
    worley(u, v, 110, 110, 32);
    const cr2 = hashf(W.id, 1);
    chip = Math.max(chip, cr2 > 0.88 ? 3 * smoothstep(0.7, 0.3, W.f1) : 0) + 1.3 * pnoise(u, v, 140, 34) + 0.8 * pnoise(u, v, 280, 35);
    const eEff = gapHalf + chip;
    const edge = dR - eEff; // px from slab edge (negative = joint)

    // slab top surface (metres)
    const dx = wrapDelta(u - cx[ps]) * TILE, dy = wrapDelta(v - cy[ps]) * TILE;
    const tilt = (hr2 - 0.5) * 0.014 * dx + (hr3 - 0.5) * 0.014 * dy;
    const wear = 0.0045 * fbm(u, v, 8, 5, 41) + 0.0016 * fbm(u, v, 40, 4, 42) - 0.0012 * ridged(u, v, 24, 3, 47);
    worley(u, v, 190, 190, 43);
    const pitMask = smoothstep(-0.1, 0.3, fbm(u, v, 7, 3, 44));
    const pit = W.f1 < 0.22 && hashf(W.id, 3) < 0.45 ? 0.0014 * Math.pow(1 - W.f1 / 0.22, 2) * pitMask : 0;
    const grain = 0.0005 * pnoise(u, v, 300, 45) + 0.0003 * pnoise(u, v, 600, 46) + 0.0004 * fbm(u, v, 128, 2, 48);
    const dome = 0.003 * smoothstep(0, 70, edge);
    let top = 0.03 + (hr - 0.5) * 0.008 + tilt + wear - pit + grain + dome;

    // cracks (hairline), only in some slabs
    const cu = u + 0.018 * fbm(u, v, 6, 3, 51), cv = v + 0.018 * fbm(u, v, 6, 3, 52);
    worley(cu, cv, 8, 8, 53, 1, true);
    const crackLine = 1 - smoothstep(0.0025, 0.009, W.edge);
    const crackMask = (hr4 < 0.45 ? 1 : 0) * smoothstep(-0.05, 0.2, fbm(u, v, 5, 3, 54 + (s % 7)));
    worley(cu * 1.0 + 0.003 * pnoise(u, v, 90, 55), cv, 22, 22, 56, 1, true);
    const hair = (1 - smoothstep(0.0, 0.012, W.edge)) * smoothstep(0.15, 0.4, fbm(u, v, 8, 3, 57)) * 0.6;
    const frac = 1 - smoothstep(0.6, 1.8, fdist[i] + 0.8 * pnoise(u, v, 200, 58));
    const crack = clamp(Math.max(crackLine * crackMask + hair, frac * 1.2)) * smoothstep(1, 6, edge);
    top -= 0.0035 * crack + 0.004 * frac;

    // joint profile
    const bevel = 6 + 8 * hashf(s, 6);
    const t = clamp(edge / bevel);
    const prof = 1 - Math.pow(1 - t, 2.4);
    const mossN = 0.5 + 0.5 * fbm(u, v, 12, 4, 71) + 0.18 * pnoise(u, v, 80, 72);
    const tuft = Math.max(0, ridged(u, v, 48, 3, 73) - 0.35);
    const gapFloor = 0.002 + 0.003 * fbm(u, v, 30, 3, 74) + (mossN > 0.5 ? 0.007 * tuft * smoothstep(0.5, 0.7, mossN) : 0);
    // chipped faces are slightly rougher & lower; cut by a fracture step
    let h = gapFloor + (top - gapFloor) * prof;
    if (edge < 0) h = gapFloor;
    height[i] = h;

    // ---- albedo ----
    const a = pal[Math.floor(hr * pal.length)], b = pal[Math.floor(hr2 * pal.length)];
    const vb = (0.74 + 0.4 * hr3) * (0.9 + 0.12 * fbm(u, v, 2, 3, 60));
    const mott = fbm(u, v, 6, 5, 61);
    const shift = fbm(u, v, 4, 4, 62);
    const fine = 1 + 0.07 * pnoise(u, v, 256, 63) + 0.045 * pnoise(u, v, 512, 64);
    for (let c = 0; c < 3; c++) col[c] = lerp(a[c], b[c], hr4) * vb * (1 + 0.18 * mott) * fine;
    col[0] += 0.022 * shift; col[2] -= 0.018 * shift;
    // mineral flecks
    worley(u, v, 320, 320, 65);
    if (W.f1 < 0.16 && hashf(W.id, 4) < 0.35) { const k = 1 + 0.25 * (1 - W.f1 / 0.16); col[0] *= k; col[1] *= k; col[2] *= k; }
    // worn high spots slightly lighter / pits darker
    const wl = 1 + 8 * wear - 120 * pit;
    col[0] *= wl; col[1] *= wl; col[2] *= wl;
    // lichen (pale crusty) and dark lichen spots
    const lich = fbm(u, v, 9, 4, 66) + 0.35 * pnoise(u, v, 70, 67);
    worley(u, v, 110, 110, 68);
    const lichA = smoothstep(0.38, 0.56, lich) * (0.4 + 0.6 * smoothstep(0.7, 0.2, W.f1)) * 0.4;
    for (let c = 0; c < 3; c++) col[c] = lerp(col[c], lichen[c] * vb, lichA);
    const darkSpot = smoothstep(0.38, 0.55, fbm(u, v, 14, 3, 69)) * (W.f1 < 0.35 ? 1 : 0) * 0.5;
    for (let c = 0; c < 3; c++) col[c] *= 1 - darkSpot * 0.55;
    // edge grime + crack dark
    const grime = (1 - smoothstep(0, 18, edge)) * 0.5 + 0.25 * smoothstep(0.2, 0.6, fbm(u, v, 5, 4, 75));
    for (let c = 0; c < 3; c++) col[c] = lerp(col[c], [0.16, 0.135, 0.12][c], grime * 0.6);
    for (let c = 0; c < 3; c++) col[c] *= 1 - 0.6 * crack;
    let rgh = 0.78 + 0.1 * mott - 14 * wear + 0.1 * lichA + 0.12 * crack + 0.06 * (hashf(s, 8) - 0.5);

    // moss: fills joints, creeps onto edges
    const creep = mossN > 0.55 ? (1 - smoothstep(0, 14 * (mossN - 0.45) * 2, edge)) * smoothstep(0.55, 0.75, mossN) : 0;
    const mossTone = 0.5 + 0.5 * pnoise(u, v, 120, 76);
    const mc = [0, 1, 2].map((c) => lerp(mossA[c], mossB[c], mossTone));
    if (edge < 0) {
      const soilC = soil.map((c) => c * (0.75 + 0.5 * (0.5 + 0.5 * pnoise(u, v, 150, 77))));
      const m = smoothstep(0.38, 0.6, mossN);
      for (let c = 0; c < 3; c++) col[c] = lerp(soilC[c], mc[c], m);
      // partial fade into the bevel so the joint edge is soft
      rgh = 0.93;
    } else if (creep > 0) {
      for (let c = 0; c < 3; c++) col[c] = lerp(col[c], mc[c], creep * 0.9);
      rgh = lerp(rgh, 0.9, creep);
      height[i] += 0.0015 * creep * tuft;
    }
    // soften the slab→joint transition across the bevel
    if (edge >= 0 && edge < 3) {
      const k = edge / 3;
      for (let c = 0; c < 3; c++) col[c] = lerp(col[c] * 0.55, col[c], k);
    }
    albedo[i * 3] = col[0]; albedo[i * 3 + 1] = col[1]; albedo[i * 3 + 2] = col[2];
    rough[i] = clamp(rgh, 0.35, 1);
  }

  return finishSet(ctx, { name: 'flagstone', N, tileM: TILE, height, albedo, rough, normalStrength: 1.4, aoStrength: 1.2, albedoAO: 0.35, farTiles: 6 });
}
