// Stage c — field rasterisation. land = smooth union of the (domain-warped) node / link / fill / blob shapes per island
// plus a filler margin; organic coasts from warp + detail noise. height = node elevations (flat plazas, bowls, rough
// highlands) joined by link profiles (smooth ramps, exact stair ramps, flat bridge decks) and a sharp Shepard blend
// elsewhere, so terrace edges become short steep (Blocked) banks and stairs are the real access. The canyon pattern
// raises Blocked rock ridges on non-floor land → genuine corridors. Surfaces follow node kinds with noisy borders and
// worn cobble paths along links. Hot loops are allocation-free (≈ 30–50 ms for 385² vertices in Node).
import { ARENA_RADII, Surface, Walk } from '../types';
import { clamp, fbm, lerp, segDistFast, segDistT, segT, smax, smoothstep } from './dmath';
import type { GLink, GNode, Gen } from './plan';

export function nodeSdf(n: GNode, x: number, z: number): number {
  if (n.shape === 'capsule') {
    const ax = n.x - n.ax * n.hl, az = n.z - n.az * n.hl, dx = n.ax * 2 * n.hl, dz = n.az * 2 * n.hl;
    return segDistFast(x, z, ax, az, dx, dz, 1 / (dx * dx + dz * dz || 1)) - n.hw;
  }
  const dx = x - n.x, dz = z - n.z;
  return Math.sqrt(dx * dx + dz * dz) - n.radius;
}
function triSdf(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, x: number, z: number): number {
  const d = Math.min(segDistT(x, z, ax, az, bx, bz)[0], segDistT(x, z, bx, bz, cx, cz)[0], segDistT(x, z, cx, cz, ax, az)[0]);
  const s1 = (bx - ax) * (z - az) - (bz - az) * (x - ax), s2 = (cx - bx) * (z - bz) - (cz - bz) * (x - bx), s3 = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
  const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  return inside ? -d : d;
}

/** Height profile of a link at param t (0 at a, 1 at b). */
export function linkProfile(g: Gen, l: GLink, t: number): number {
  const A = g.plan.nodes[l.a], B = g.plan.nodes[l.b];
  const ea = A.elevation, eb = B.elevation, L = l.len;
  if (l.kind === 'stairs' && l.s0 !== undefined && l.s1 !== undefined) {
    if (t <= l.s0) return ea; if (t >= l.s1) return eb;
    return lerp(ea, eb, (t - l.s0) / (l.s1 - l.s0));
  }
  if (l.kind === 'bridge' && l.tA !== undefined && l.tB !== undefined && l.deck !== undefined) {
    const ap = 8 / L, d = l.deck;
    if (t < l.tA) { const t0 = Math.max(A.radius / L, l.tA - ap); return lerp(ea, d, smoothstep(t0, l.tA, t)); }
    if (t > l.tB) { const t1 = Math.min(1 - B.radius / L, l.tB + ap); return lerp(d, eb, smoothstep(l.tB, t1, t)); }
    return d - 0.05;
  }
  const t0 = A.radius / L, t1 = 1 - B.radius / L;
  if (t1 <= t0) return lerp(ea, eb, t);
  return lerp(ea, eb, smoothstep(t0, t1, t));
}

function nodeHeight(g: Gen, n: GNode, x: number, z: number, dn: number): number {
  const ns = g.plan.noiseSeed, e = n.elevation, inner = -dn;
  switch (n.kind) {
    case 'basin': { const t = clamp(inner / n.radius, 0, 1); return e - 1.3 * t * t * (3 - 2 * t); }
    case 'shallows': return e - 0.35 * smoothstep(0, n.radius * 0.5, inner);
    case 'highland': return e + (fbm(x * 0.09, z * 0.09, ns + 7, 2) - 0.5) * 1.4 * smoothstep(0, 5, inner);
    case 'canyon': case 'cliffEdge': case 'islet': return e + (fbm(x * 0.08, z * 0.08, ns + 7, 2) - 0.5) * 0.5 * smoothstep(0, 4, inner);
    case 'crystalField': case 'terrace': return e + (fbm(x * 0.07, z * 0.07, ns + 7, 2) - 0.5) * 0.3 * smoothstep(0, 4, inner);
    default: return e;
  }
}

export function landAt(g: Gen, x: number, z: number): number {
  const s = g.s, n = g.n; let fx = x + g.half, fz = z + g.half;
  fx = clamp(fx, 0, n - 0.0001); fz = clamp(fz, 0, n - 0.0001);
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, L = g.land;
  return (L[iz * s + ix] * (1 - tx) + L[iz * s + ix + 1] * tx) * (1 - tz) + (L[(iz + 1) * s + ix] * (1 - tx) + L[(iz + 1) * s + ix + 1] * tx) * tz;
}

export function rasterize(g: Gen): void {
  const { n, s, half, plan } = g, P = plan.params, ns = plan.noiseSeed;
  const nodes = plan.nodes, links = plan.links;
  const land = g.land, height = g.height;
  land.fill(-8); height.fill(0);
  // ---- domain warp: 2 m lattice → per-vertex warped coordinates ------------------------------------------------------
  const W = P.dominant === 'openRuins' ? 8 : P.dominant === 'splitIsles' ? 6.5 : 7;
  const cs = (s >> 2) + 2, cwx = new Float32Array(cs * cs), cwz = new Float32Array(cs * cs);
  for (let j = 0; j < cs; j++) for (let i = 0; i < cs; i++) {
    const x = i * 4 - half, z = j * 4 - half;
    cwx[j * cs + i] = (fbm(x * 0.026, z * 0.026, ns + 11, 3) - 0.5) * 2 * W + (fbm(x * 0.085, z * 0.085, ns + 12, 2) - 0.5) * W * 0.5;
    cwz[j * cs + i] = (fbm(x * 0.026 + 31, z * 0.026 - 17, ns + 13, 3) - 0.5) * 2 * W + (fbm(x * 0.085 - 5, z * 0.085 + 9, ns + 14, 2) - 0.5) * W * 0.5;
  }
  const WX = new Float32Array(s * s), WZ = new Float32Array(s * s);
  for (let vz = 0; vz < s; vz++) for (let vx = 0; vx < s; vx++) {
    const i = vx >> 2, j = vz >> 2, tx = (vx & 3) * 0.25, tz = (vz & 3) * 0.25, k = j * cs + i, v = vz * s + vx;
    WX[v] = vx - half + (cwx[k] * (1 - tx) + cwx[k + 1] * tx) * (1 - tz) + (cwx[k + cs] * (1 - tx) + cwx[k + cs + 1] * tx) * tz;
    WZ[v] = vz - half + (cwz[k] * (1 - tx) + cwz[k + 1] * tx) * (1 - tz) + (cwz[k + cs] * (1 - tx) + cwz[k + cs + 1] * tx) * tz;
  }
  // ---- land: smooth union per island (hard max between islands) ------------------------------------------------------
  const owner = new Int16Array(s * s).fill(-1);
  const M = P.margin, K = 7;
  const stamp = (island: number, x0: number, z0: number, x1: number, z1: number, f: (x: number, z: number) => number, wk = 1) => {
    const pad = W * 1.6 + M + 4;
    const vx0 = Math.max(0, Math.floor(x0 - pad + half)), vx1 = Math.min(n, Math.ceil(x1 + pad + half));
    const vz0 = Math.max(0, Math.floor(z0 - pad + half)), vz1 = Math.min(n, Math.ceil(z1 + pad + half));
    for (let vz = vz0; vz <= vz1; vz++) for (let vx = vx0; vx <= vx1; vx++) {
      const v = vz * s + vx;
      const val = wk === 1 ? f(WX[v], WZ[v]) : f(vx - half + (WX[v] - vx + half) * wk, vz - half + (WZ[v] - vz + half) * wk);
      if (val < -8) continue;
      const cur = land[v];
      if (owner[v] === island || cur <= -7.99) { land[v] = smax(cur, val, K); owner[v] = island; }
      else if (val > cur) { land[v] = val; owner[v] = island; }
    }
  };
  for (const b of plan.blobs) stamp(b.island, b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r, (x, z) => b.r - Math.sqrt((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z)));
  for (const nd of nodes) {
    const ext = nd.shape === 'capsule' ? nd.hl + nd.hw : nd.radius;
    const m = nd.kind === 'cliffEdge' ? M * 0.5 : nd.role === 'secret' ? M * 0.7 : M;
    stamp(nd.island, nd.x - ext, nd.z - ext, nd.x + ext, nd.z + ext, (x, z) => m - nodeSdf(nd, x, z));
  }
  for (const l of links) {
    if (l.kind === 'bridge') continue;
    const A = nodes[l.a], B = nodes[l.b], dx = B.x - A.x, dz = B.z - A.z, il2 = 1 / (dx * dx + dz * dz);
    const cw = l.kind === 'causeway';
    const hw = cw ? l.width / 2 + 1.6 : l.width / 2 + M * 0.55;
    stamp(A.island, Math.min(A.x, B.x), Math.min(A.z, B.z), Math.max(A.x, B.x), Math.max(A.z, B.z), (x, z) => hw - segDistFast(x, z, A.x, A.z, dx, dz, il2), cw ? 0.2 : 0.6);
  }
  for (const f of plan.fills) {
    const A = nodes[f.a], B = nodes[f.b], C = nodes[f.c];
    stamp(f.island, Math.min(A.x, B.x, C.x), Math.min(A.z, B.z, C.z), Math.max(A.x, B.x, C.x), Math.max(A.z, B.z, C.z),
      (x, z) => M * 0.6 - triSdf(A.x, A.z, B.x, B.z, C.x, C.z, x, z));
  }
  // coast detail
  for (let vz = 0; vz < s; vz++) for (let vx = 0; vx < s; vx++) {
    const v = vz * s + vx, l = land[v];
    if (l > -6 && l < 6) land[v] = clamp(l + (fbm((vx - half) * 0.15, (vz - half) * 0.15, ns + 21, 2) - 0.5) * 2.6, -8, 8);
    else land[v] = clamp(l, -8, 8);
    if (vx < 3 || vz < 3 || vx > n - 3 || vz > n - 3) land[v] = -8;
  }
  // ---- bridges: find the coast crossings, lay a thin deck strip (walkable, hidden under the Bridge modules) -----------
  for (const l of links) {
    if (l.kind !== 'bridge') continue;
    const A = nodes[l.a], B = nodes[l.b], L = l.len, dx = (B.x - A.x) / L, dz = (B.z - A.z) / L;
    let tA = -1, tB = -1;
    for (let d = A.radius; d < L; d += 0.5) if (landAt(g, A.x + dx * d, A.z + dz * d) < 0.2) { tA = (d - 0.5) / L; break; }
    for (let d = B.radius; d < L; d += 0.5) if (landAt(g, B.x - dx * d, B.z - dz * d) < 0.2) { tB = 1 - (d - 0.5) / L; break; }
    if (tA < 0 || tB < 0 || (tB - tA) * L < 5 || (tB - tA) * L > 46) {
      l.kind = 'causeway'; l.width = 8;
      const ddx = B.x - A.x, ddz = B.z - A.z, il2 = 1 / (ddx * ddx + ddz * ddz);
      stamp(A.island, Math.min(A.x, B.x), Math.min(A.z, B.z), Math.max(A.x, B.x), Math.max(A.z, B.z), (x, z) => l.width / 2 + 1.6 - segDistFast(x, z, A.x, A.z, ddx, ddz, il2), 0.2);
      continue;
    }
    l.tA = tA; l.tB = tB; l.deck = Math.round(((A.elevation + B.elevation) / 2) * 100) / 100;
    const x0 = Math.min(A.x, B.x) - 4, x1 = Math.max(A.x, B.x) + 4, z0 = Math.min(A.z, B.z) - 4, z1 = Math.max(A.z, B.z) + 4;
    const ddx = B.x - A.x, ddz = B.z - A.z, il2 = 1 / (ddx * ddx + ddz * ddz);
    for (let vz = Math.max(0, Math.floor(z0 + half)); vz <= Math.min(n, Math.ceil(z1 + half)); vz++)
      for (let vx = Math.max(0, Math.floor(x0 + half)); vx <= Math.min(n, Math.ceil(x1 + half)); vx++) {
        const d = segDistFast(vx - half, vz - half, A.x, A.z, ddx, ddz, il2), t = segT.t;
        if (d > 2.8 || t < tA - 3 / L || t > tB + 3 / L) continue;
        const v = vz * s + vx; land[v] = Math.max(land[v], Math.min(1.3, 2.55 - d));
      }
  }
  // ---- heights ------------------------------------------------------------------------------------------------------
  const NN = nodes.length, LL = links.length;
  const lAx = new Float64Array(LL), lAz = new Float64Array(LL), lDx = new Float64Array(LL), lDz = new Float64Array(LL), lIl2 = new Float64Array(LL), lW = new Float64Array(LL), lPath = new Float64Array(LL);
  links.forEach((l, j) => {
    const A = nodes[l.a], B = nodes[l.b];
    lAx[j] = A.x; lAz[j] = A.z; lDx[j] = B.x - A.x; lDz[j] = B.z - A.z; lIl2[j] = 1 / (lDx[j] * lDx[j] + lDz[j] * lDz[j]);
    lW[j] = l.kind === 'bridge' ? 2.2 : l.width / 2;
    lPath[j] = l.kind === 'bridge' ? 2.2 : Math.min(2.6, l.width * 0.25);
  });
  const dn = new Float64Array(NN), dl = new Float64Array(LL), tl = new Float64Array(LL);
  const vFloor = new Float32Array(s * s).fill(99), vRidge = new Float32Array(s * s);
  const vND = new Float32Array(s * s), vNode = new Int16Array(s * s).fill(-1), vPath = new Float32Array(s * s).fill(99), vStair = new Uint8Array(s * s);
  const ridgeOn = P.ridge > 0.05, ridgeStart = 2.6 + P.weights.canyon * 1.8;
  // spatial culling: 16 m blocks list the shapes within the Shepard falloff (44 m)
  const BS = 16, NB = Math.ceil(s / BS), FALL = 34, allN = nodes.map((_, i) => i), allL = links.map((_, j) => j);
  const bNodes: number[][] = [], bLinks: number[][] = [];
  for (let bz = 0; bz < NB; bz++) for (let bx = 0; bx < NB; bx++) {
    const cx = bx * BS + BS / 2 - half, cz = bz * BS + BS / 2 - half, rad = BS * 0.71 + FALL;
    bNodes.push(allN.filter((i) => nodeSdf(nodes[i], cx, cz) < rad));
    bLinks.push(allL.filter((j) => segDistFast(cx, cz, lAx[j], lAz[j], lDx[j], lDz[j], lIl2[j]) - lW[j] < rad));
  }
  const wOf = (d: number) => { const f = 1 - d / FALL, d2 = d * d; return (f * f) / (d2 * d2 + 1e-3); };
  // low-frequency noise fields on the 4 m lattice (filler undulation, ridge mask, ridge detail)
  const nFill = new Float32Array(cs * cs), nMask = new Float32Array(cs * cs), nDet = new Float32Array(cs * cs);
  for (let j = 0; j < cs; j++) for (let i = 0; i < cs; i++) {
    const x = i * 4 - half, z = j * 4 - half, k = j * cs + i;
    nFill[k] = fbm(x * 0.035, z * 0.035, ns + 31, 3);
    if (ridgeOn) { nMask[k] = fbm(x * 0.017, z * 0.017, ns + 41, 2); nDet[k] = fbm(x * 0.06, z * 0.06, ns + 43, 3); }
  }
  const lat = (F: Float32Array, vx: number, vz: number) => {
    const i = vx >> 2, j = vz >> 2, tx = (vx & 3) * 0.25, tz = (vz & 3) * 0.25, k = j * cs + i;
    return (F[k] * (1 - tx) + F[k + 1] * tx) * (1 - tz) + (F[k + cs] * (1 - tx) + F[k + cs + 1] * tx) * tz;
  };
  for (let vz = 0; vz < s; vz++) for (let vx = 0; vx < s; vx++) {
    const v = vz * s + vx;
    if (land[v] < -3.5) continue;
    const x = vx - half, z = vz - half, blk = Math.floor(vz / BS) * NB + Math.floor(vx / BS);
    let cn = bNodes[blk], cl = bLinks[blk];
    if (!cn.length) { cn = allN; cl = allL; }
    let bn = cn[0], bd = 1e9;
    for (const i of cn) { const d = nodeSdf(nodes[i], x, z); dn[i] = d; if (d < bd) { bd = d; bn = i; } }
    let bl = -1, bld = 1e9, pathD = 99, stair = 0;
    for (const j of cl) {
      const d0 = segDistFast(x, z, lAx[j], lAz[j], lDx[j], lDz[j], lIl2[j]), t = segT.t, d = d0 - lW[j];
      dl[j] = d; tl[j] = t;
      if (d < bld) { bld = d; bl = j; }
      const pd = d0 - lPath[j]; if (pd < pathD) pathD = pd;
      const l = links[j];
      if (l.kind === 'stairs' && l.s0 !== undefined && t >= l.s0 - 0.02 && t <= l.s1! + 0.02 && d < 0) stair = 1;
    }
    let h: number;
    let inside = 0;
    if (bd <= 0) for (const i of cn) if (dn[i] < 3) inside++;
    if (bd <= 0 && inside <= 1) h = nodeHeight(g, nodes[bn], x, z, bd);
    else if (bd <= 0) {
      // overlapping / touching nodes: blend their floors so no crease (slope block) forms on the seam
      let sw = 0, sh = 0;
      for (const i of cn) { const d = dn[i]; if (d >= 3) continue; const w = wOf((d > 0 ? d : 0) + 1); sw += w; sh += w * (d <= 0 ? nodeHeight(g, nodes[i], x, z, d) : nodes[i].elevation); }
      h = sh / sw;
    } else {
      // Shepard (p = 4) over nearby shapes with a 1 m core: inside one capsule its profile dominates, overlapping
      // capsules blend smoothly (no creases), and the filler between shapes forms short terrace banks
      let sw = 0, sh = 0;
      for (const i of cn) { const d = dn[i] + 1; if (d >= FALL) continue; const w = wOf(d); sw += w; sh += w * nodes[i].elevation; }
      for (const j of cl) { const d = (dl[j] > 0 ? dl[j] : 0) + 1; if (d >= FALL) continue; const w = wOf(d); sw += w; sh += w * linkProfile(g, links[j], tl[j]); }
      h = sw > 0 ? sh / sw : bld <= 0 ? linkProfile(g, links[bl], tl[bl]) : nodes[bn].elevation;
    }
    const fd = Math.min(bd, bld);
    vFloor[v] = fd; vNode[v] = bn; vPath[v] = pathD; vStair[v] = stair; vND[v] = bd;
    if (bl >= 0 && bld < 3 && links[bl].kind === 'bridge') vStair[v] |= 2;   // bridge decks: keep exact heights
    if (fd > 0) h += (lat(nFill, vx, vz) - 0.5) * 2 * P.noiseAmp * smoothstep(0, 9, fd);
    if (ridgeOn && fd > ridgeStart) {
      const mask = P.ridge >= 0.9 ? 1 : smoothstep(0.56 - P.ridge * 0.45, 0.7 - P.ridge * 0.45, lat(nMask, vx, vz));
      if (mask > 0) {
        const r = P.ridgeAmp * mask * smoothstep(ridgeStart, ridgeStart + 5, fd) * (0.72 + 0.56 * lat(nDet, vx, vz));
        vRidge[v] = r; h += r;
      }
    }
    height[v] = h;
  }
  // crease relaxation: 3 box-blur passes over walkable filler / corridor vertices (not node floors inside, stairs or
  // ridges) — removes 1 m seams between shapes of different elevation that would otherwise read as blocked slopes
  {
    const tmp = new Float32Array(s * s);
    for (let pass = 0; pass < 4; pass++) {
      tmp.set(height);
      for (let vz = 1; vz < n; vz++) for (let vx = 1; vx < n; vx++) {
        const v = vz * s + vx;
        if (land[v] < 0.3 || vND[v] <= -3 || vStair[v] || vRidge[v] > 0.3) continue;
        if (land[v - s - 1] < 0 || land[v - s + 1] < 0 || land[v + s - 1] < 0 || land[v + s + 1] < 0) continue;
        height[v] = (tmp[v - s - 1] + tmp[v - s] + tmp[v - s + 1] + tmp[v - 1] + tmp[v] + tmp[v + 1] + tmp[v + s - 1] + tmp[v + s] + tmp[v + s + 1]) / 9;
      }
    }
    for (let v = 0; v < s * s; v++) height[v] = Math.round(height[v] * 1000) / 1000;
  }
  // 좁은 섬·협곡도 결계 안에서는 평탄하다. 바깥 연결로와는 완만하게 이어 준다.
  const core=nodes[plan.core], flat=ARENA_RADII[0]+1.8, blend=flat+5;
  for(let j=Math.max(0,Math.floor(core.z+half-blend));j<=Math.min(n,core.z+half+blend);j++){
    for(let i=Math.max(0,Math.floor(core.x+half-blend));i<=Math.min(n,core.x+half+blend);i++){
      const v=j*s+i,d=Math.hypot(i-half-core.x,j-half-core.z);
      if(d>=blend)continue;
      const k=smoothstep(flat,blend,d);
      land[v]=Math.max(land[v],flat+1-d);
      height[v]=Math.round(lerp(core.elevation,height[v],k)*1000)/1000;
      vRidge[v]*=k;
      if(d<flat){vNode[v]=plan.core;vFloor[v]=Math.min(vFloor[v],d-flat);}
    }
  }
  // ---- cells ----------------------------------------------------------------------------------------------------------
  const { walk, surface, region, floorDist, ridge } = g;
  walk.fill(Walk.Void); surface.fill(Surface.None); region.fill(-1);
  const cryst = P.crystalDensity;
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const i = cz * n + cx, v0 = cz * s + cx, v1 = v0 + 1, v2 = v0 + s, v3 = v2 + 1;
    const l = (land[v0] + land[v1] + land[v2] + land[v3]) / 4;
    if (l <= -1.5) continue;
    const x = cx + 0.5 - half, z = cz + 0.5 - half;
    const fd = (vFloor[v0] + vFloor[v1] + vFloor[v2] + vFloor[v3]) / 4;
    const rg = (vRidge[v0] + vRidge[v1] + vRidge[v2] + vRidge[v3]) / 4;
    floorDist[i] = fd; ridge[i] = rg;
    const h0 = height[v0], h1 = height[v1], h2 = height[v2], h3 = height[v3];
    const slope = Math.max(Math.abs(h0 - h1), Math.abs(h2 - h3), Math.abs(h0 - h2), Math.abs(h1 - h3), Math.abs(h0 - h3) * 0.7071, Math.abs(h1 - h2) * 0.7071);
    const bn = vNode[v0] >= 0 ? vNode[v0] : vNode[v3] >= 0 ? vNode[v3] : 0;
    region[i] = bn;
    const n1 = fbm(x * 0.11, z * 0.11, ns + 51, 3), n2 = fbm(x * 0.06 + 7, z * 0.06 - 3, ns + 52, 2);
    const nd = nodes[bn], dnc = nodeSdf(nd, x, z), jitter = (n1 - 0.5) * 5;
    const stair = (vStair[v0] | vStair[v1] | vStair[v2] | vStair[v3]) & 1;
    let sf: number = Surface.Grass;
    if (dnc + jitter * 0.6 < 0) sf = nodeSurface(nd, dnc, n1, n2);
    else {
      const path = Math.min(vPath[v0], vPath[v3]) + (n1 - 0.5) * 2.2 < 0;
      if (stair) sf = Surface.Flagstone;
      else if (path) sf = Surface.Cobble;
      else if (n2 > 0.66) sf = Surface.Dirt;
      if (!path && !stair && cryst > 0.55 && fbm(x * 0.05 - 11, z * 0.05 + 4, ns + 53, 2) > 1.05 - cryst * 0.45) sf = Surface.CrystalGround;
    }
    if (l < 1.7 && (sf === Surface.Grass || sf === Surface.Dirt) && n1 < 0.45) sf = Surface.Rock;
    if (!stair && (rg > 0.8 || slope > 0.6)) sf = Surface.Rock;
    surface[i] = sf;
    if (l > 0.6) walk[i] = !stair && (rg > 1.0 || slope > 0.75) ? Walk.Blocked : Walk.Open;
  }
}

function nodeSurface(nd: GNode, dn: number, n1: number, n2: number): number {
  const inner = -dn, r = nd.radius;
  switch (nd.kind) {
    case 'plaza': case 'core': case 'crossroads': return inner > 2.5 + n1 * 2 ? Surface.Flagstone : Surface.Cobble;
    case 'ruinPlaza': return n2 > 0.63 ? Surface.Grass : n2 < 0.3 ? Surface.Dirt : inner > 1.5 ? Surface.Flagstone : Surface.Cobble;
    case 'temple': case 'colonnade': return inner > 1 ? Surface.Flagstone : Surface.Cobble;
    case 'canyon': return n1 > 0.62 ? Surface.Rock : n2 > 0.55 ? Surface.Grass : Surface.Dirt;
    case 'terrace': return inner > r * 0.45 ? Surface.Flagstone : n2 > 0.55 ? Surface.Dirt : Surface.Grass;
    case 'crystalField': return n1 < 0.36 ? Surface.Dirt : Surface.CrystalGround;
    case 'shallows': return inner > r * 0.3 + (n1 - 0.5) * 7 ? Surface.Water : n2 > 0.5 ? Surface.Dirt : Surface.Grass;
    case 'highland': return n1 > 0.6 ? Surface.Rock : Surface.Grass;
    case 'basin': return n1 < 0.36 ? Surface.Dirt : Surface.Grass;
    case 'cliffEdge': return n1 > 0.64 ? Surface.Rock : Surface.Grass;
    case 'secret': return inner > r * 0.45 ? Surface.Rune : Surface.Flagstone;
    default: return Surface.Grass;
  }
}
