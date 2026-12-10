// Hand-directed Phase-1 showcase world ("art proof" scene). Uses the same WorldData contract as the real generator.
// Deterministic (no Math.random). The procedural generator (src/world/generator) replaces this for real runs.
import { Rng } from '../core/rng';
import { CELL, WORLD_CELLS, Walk, Surface, EnvTag, type WorldData, type PropInstance, type Collider, type Poi, type EnvObject } from './types';

function hash2(x: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
export function fbm2(x: number, z: number, oct = 4): number {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f + i * 17.3, z * f - i * 9.1); a *= 0.5; f *= 2.03; }
  return v;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az; const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function makeArtWorld(seed = 'art-proof'): WorldData {
  const n = WORLD_CELLS, s = n + 1, half = (n * CELL) / 2;
  const rng = new Rng(seed);
  const land = new Float32Array(s * s), height = new Float32Array(s * s);
  const walk = new Uint8Array(n * n), surface = new Uint8Array(n * n), region = new Int16Array(n * n).fill(-1);

  // ---- land field ------------------------------------------------------------------------------------------------
  const blobs: Array<[number, number, number]> = [[0, 2, 36], [0, -40, 23], [-40, 12, 15], [26, -34, 14], [66, 6, 17], [-62, 46, 9], [40, 52, 8]];
  const landF = (x: number, z: number): number => {
    const warp = (fbm2(x * 0.045 + 3.3, z * 0.045 - 1.7, 4) - 0.5) * 16 + (fbm2(x * 0.16, z * 0.16, 3) - 0.5) * 4.5;
    let v = -99;
    for (const [bx, bz, r] of blobs) v = Math.max(v, r + warp * Math.min(1, r / 22) - Math.hypot(x - bx, z - bz));
    v = Math.max(v, 3.0 - segDist(x, z, 33, 4, 52, 6));   // bridge deck strip (covered by Bridge modules)
    return v;
  };
  const heightF = (x: number, z: number): number => {
    let h = (fbm2(x * 0.05 + 9, z * 0.05, 3) - 0.5) * 0.9;
    h += smooth(-23.5, -27.5, z) * 2.0 * smooth(40, 24, Math.abs(x));          // north terrace +2 m (stairs at z≈-25)
    h += smooth(46, 56, x) * 1.2;                                               // east islet slightly higher
    const plaza = 1 - smooth(18, 27, Math.hypot(x, z - 2));
    return h * (1 - plaza * 0.85);                                              // plaza is almost flat
  };
  for (let vz = 0; vz < s; vz++) for (let vx = 0; vx < s; vx++) {
    const x = vx * CELL - half, z = vz * CELL - half;
    const far = Math.abs(x) > 110 || Math.abs(z) > 100;
    const l = far ? -8 : landF(x, z);
    land[vz * s + vx] = Math.max(-8, Math.min(8, l));
    height[vz * s + vx] = far ? 0 : heightF(x, z);
  }
  // ---- surfaces & walkability ------------------------------------------------------------------------------------
  let walkable = 0;
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const x = (cx + 0.5) * CELL - half, z = (cz + 0.5) * CELL - half, i = cz * n + cx;
    const l = (land[cz * s + cx] + land[cz * s + cx + 1] + land[(cz + 1) * s + cx] + land[(cz + 1) * s + cx + 1]) / 4;
    if (l <= -1.5) continue;
    const nz = fbm2(x * 0.11 + 5, z * 0.11 + 2, 3);
    const dPlaza = Math.hypot(x, z - 2);
    let sf: number = Surface.Grass;
    if (dPlaza < 21 + (nz - 0.5) * 7) sf = Surface.Flagstone;
    else if (dPlaza < 25 + (nz - 0.5) * 6) sf = Surface.Cobble;
    if (z < -27 && Math.abs(x) < 20 + (nz - 0.5) * 8 && z > -56) sf = Surface.Flagstone;                 // terrace court
    if (segDist(x, z, 0, -20, 0, -30) < 5) sf = Surface.Flagstone;                                        // stairs approach
    if (segDist(x, z, 22, 3, 60, 6) < 3.2 + (nz - 0.5) * 2) sf = Surface.Cobble;                          // path to the bridge / east islet
    if (Math.hypot(x - 66, z - 6) < 9) sf = Surface.Flagstone;                                            // seal dais court
    if (segDist(x, z, -20, 8, -36, 12) < 2.6 + (nz - 0.5) * 2) sf = Surface.Cobble;
    if (sf === Surface.Grass && nz > 0.62) sf = Surface.Dirt;
    if (Math.hypot(x + 40, z - 12) < 8 + (nz - 0.5) * 5) sf = Surface.Dirt;                               // crystal field ground
    if (l < 1.6 && sf === Surface.Grass && nz < 0.4) sf = Surface.Rock;
    surface[i] = sf;
    if (l > 0.6) { walk[i] = Walk.Open; walkable++; }
  }
  const hAt = (x: number, z: number) => heightF(x, z);

  // ---- props -----------------------------------------------------------------------------------------------------
  const props: PropInstance[] = []; const colliders: Collider[] = []; const pois: Poi[] = []; const envObjects: EnvObject[] = [];
  const P = (module: string, x: number, z: number, rotDeg = 0, scale = 1, y?: number, fade = false) => {
    props.push({ module, variant: 0, x, y: y ?? hAt(x, z), z, rotY: (rotDeg * Math.PI) / 180, scale, tint: rng.next(), nodeId: 0, fadeWhenOccluding: fade });
  };
  const ABC = (base: string, k: number) => `${base}_${'ABCDE'[k]}`;
  // north terrace: grand stairs, colonnades, ring gate, statue, temple
  P('StairsWide_A', 0, -24.6, 0);
  P('Colonnade_A', -17, -30.5, 0); P('Colonnade_B', 17, -30.5, 0);
  P('RingGate_A', 0, -50, 0, 1.15);
  P('CrystalFloat_A', 0, -50, 20, 1.6, hAt(0, -50) + 10.5);
  P('Statue_A', -11, -44, 25); P('Obelisk_A', 11, -43, 0); P('Brazier_A', -6, -31, 0); P('Brazier_A', 6, -31, 0);
  P('TempleRuin_A', 27, -37, -20, 0.9);
  P('Wall_C', -27, -41, 70); P('Wall_A', -24, -52, 20);
  // plaza ring of pillars (some broken) — kept outside r≈24 so the fighting space stays open
  const ring: Array<[number, string, number]> = [[205, 'Pillar_A', 1], [232, 'PillarBroken_B', 1], [258, 'Pillar_B', 1.05], [283, 'PillarBroken_A', 1], [128, 'Pillar_C', 1], [152, 'PillarBroken_C', 1.1], [100, 'Pillar_A', 0.95], [52, 'PillarBroken_A', 1.1], [338, 'Pillar_B', 1], [15, 'PillarBroken_B', 0.9]];
  for (const [deg, mod, sc] of ring) { const a = (deg * Math.PI) / 180; P(mod, Math.sin(a) * 26.5, 2 + Math.cos(a) * 26.5, deg * 3.3, sc, undefined, true); }
  P('PillarFallen_A', -15, 21, 40); P('PillarFallen_B', 19, 19, -65); P('PillarFallen_A', 23, -12, 110);
  P('Banner_A', -24.5, -9, 80); P('Banner_B', -22, -16, 60); P('Banner_A', 24, -13, -70);
  P('Arch_A', 30.5, 3.6, 90, 1, undefined, true); P('Arch_B', -29, 9, 100, 0.95, undefined, true);
  P('Wall_A', -18, 27, -30); P('Wall_B', -30, 22, -60); P('WallCorner_A', 21, 27, 200); P('Wall_A', 28, 20, 240);
  P('Plinth_A', -21, 1, 0); P('Plinth_B', 21.5, 9, 0);
  // bridge to the east islet + seal device
  P('BridgeEnd_A', 35, 4.2, 96); P('Bridge_A', 39.5, 4.7, 96); P('Bridge_B', 47.3, 5.5, 96);
  P('SealDevice_A', 66, 6, 0); P('Pillar_B', 74, -2, 30, 0.9); P('PillarBroken_C', 60, 16, 80); P('Banner_B', 73, 13, 200);
  // crystals (west field + scattered)
  P('Crystal_L_A', -44, 13, 30); P('Crystal_M_A', -38, 7, 100); P('Crystal_M_B', -36, 18, 200); P('Crystal_L_B', -47, 4, 250, 0.8);
  P('Crystal_M_C', -30, 14, 310, 0.8); P('Crystal_S_A', -33, 9, 40); P('Crystal_S_B', -41, 19, 160); P('Crystal_S_C', -29, 19, 80);
  P('Crystal_M_A', 12, 30, 140, 0.8); P('Crystal_S_B', 9, 32, 20); P('Crystal_S_A', -27, -22, 200, 1.2); P('Crystal_M_B', 31, -22, 60, 0.9);
  P('Crystal_S_C', 24, 26, 300); P('Crystal_M_C', 58, -3, 10, 0.9); P('Crystal_S_A', 71, 16, 90);
  // landmarks / interactables
  P('Chest_A', -16, 24.5, 150); P('Altar_A', 19, 23, -150); P('EchoTablet_A', -30, -3, 80); P('ManaSpring_A', 34, -30, 0); P('ResonanceCrystal_A', -8, 31, 0);
  P('Crucible_A', -40, 26, 120, 0.9);
  // rubble & slabs
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(23, 33);
    const x = Math.sin(a) * r, z = 2 + Math.cos(a) * r;
    if (landF(x, z) < 2.5) continue;
    const k = rng.int(0, 2);
    P(rng.chance(0.45) ? ABC('Rubble', k) : rng.chance(0.5) ? ABC('FloorSlab', k) : ABC('Boulder', rng.int(0, 3)), x, z, rng.range(0, 360), rng.range(0.7, 1.2));
  }
  for (let i = 0; i < 7; i++) { const a = rng.range(0, Math.PI * 2), r = rng.range(6, 19); P(ABC('FloorSlab', rng.int(0, 2)), Math.sin(a) * r, 2 + Math.cos(a) * r, rng.range(0, 360), rng.range(0.5, 0.8)); }
  // coast dressing: cliff chunks + boulders along the land = 0 contour
  for (let vz = 4; vz < n - 4; vz += 5) for (let vx = 4; vx < n - 4; vx += 5) {
    const jx = vx + rng.range(-2, 2), jz = vz + rng.range(-2, 2);
    const x = jx * CELL - half, z = jz * CELL - half; const l = landF(x, z);
    if (Math.abs(x) > 105 || Math.abs(z) > 95) continue;
    if (l > -0.5 && l < 2.2) {
      const gx = landF(x + 1, z) - landF(x - 1, z), gz = landF(x, z + 1) - landF(x, z - 1);
      const out = Math.atan2(-gx, -gz);
      if (rng.chance(0.62)) P(ABC('CliffChunk', rng.int(0, 4)), x + Math.sin(out) * 1.2, z + Math.cos(out) * 1.2, (out * 180) / Math.PI + rng.range(-25, 25), rng.range(0.8, 1.3), hAt(x, z) - rng.range(0.2, 1.4));
      else if (rng.chance(0.5)) P(ABC('Boulder', rng.int(0, 3)), x, z, rng.range(0, 360), rng.range(0.8, 1.6));
    }
  }
  // island undersides, floating debris, distant isles
  P('IslandUnder_A', 0, -8, 30, 2.1, -6); P('IslandUnder_B', 66, 6, 100, 0.95, -5); P('IslandUnder_C', -42, 14, 200, 0.85, -5);
  P('IslandUnder_B', 0, -44, 250, 1.2, -5); P('IslandUnder_C', -62, 46, 40, 0.5, -4); P('IslandUnder_A', 40, 52, 150, 0.45, -4);
  for (let i = 0; i < 34; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(46, 120);
    const x = Math.sin(a) * r, z = Math.cos(a) * r - 6;
    if (landF(x, z) > -3) continue;
    P(ABC('FloatRock', rng.int(0, 4)), x, z, rng.range(0, 360), rng.range(0.8, 3.2), rng.range(-14, 16));
  }
  P('DistantIsle_A', -150, -330, 20, 1.5, 10); P('DistantIsle_B', 190, -420, 200, 1.9, 55); P('DistantIsle_C', 40, -560, 110, 2.6, -20);
  P('DistantIsle_B', -390, -180, 290, 1.4, 70); P('DistantIsle_C', 420, -120, 30, 1.3, -40); P('DistantIsle_A', -260, 250, 140, 1.2, 30); P('DistantIsle_A', 300, 300, 240, 1.1, -10);

  // ---- POIs / env objects ------------------------------------------------------------------------------------------
  let pid = 0;
  const poi = (kind: Poi['kind'], x: number, z: number, extra: Partial<Poi> = {}) => pois.push({ id: pid++, kind, x, y: hAt(x, z), z, rotY: 0, nodeId: 0, ...extra });
  poi('start', 0, 8); poi('seal', 66, 6); poi('core', 0, -50); poi('chest', -16, 24.5); poi('altar', 19, 23, { element: 'fire' });
  poi('tablet', -30, -3); poi('spring', 34, -30); poi('resCrystal', -8, 31); poi('crucible', -40, 26);
  let eid = 0;
  const env = (kind: EnvObject['kind'], x: number, z: number, r: number, tags: number) => envObjects.push({ id: eid++, kind, x, y: hAt(x, z), z, r, tags, nodeId: 0 });
  env('puddle', 9, 14, 3.2, EnvTag.Wet | EnvTag.Conductive); env('puddle', -11, -9, 2.6, EnvTag.Wet | EnvTag.Conductive); env('puddle', 15, -6, 2.2, EnvTag.Wet | EnvTag.Conductive);
  env('crystal', -38, 7, 2.5, EnvTag.Reflective | EnvTag.Conductive | EnvTag.Destructible); env('crystal', 12, 30, 2.0, EnvTag.Reflective | EnvTag.Conductive | EnvTag.Destructible);
  env('rubble', -15, 21, 2.5, EnvTag.Pullable | EnvTag.Destructible);

  return {
    seed, pattern: { centralPlaza: 0.7, splitIsles: 0.2, canyon: 0, openRuins: 0.05, crystalDense: 0.05 },
    cells: n, cell: CELL, height, land, walk, surface, region,
    nodes: [{ id: 0, kind: 'plaza', x: 0, z: 2, radius: 26, elevation: 0, island: 0, tags: ['start'] }], links: [],
    props, colliders, pois, envObjects,
    environment: { timeOfDay: 'dusk', weather: 'clear', resonance: 'fire', windDir: 0.6, windStrength: 0.5 },
    ecology: { dominant: ['crystal', 'construct'], minor: ['guardian'], mutations: [], affinity: ['fire', 'lightning'] },
    calamity: { type: 'shatteredGuardian', aspect: 'fire', patterns: [], wards: [], summons: 'crystal' },
    stats: { walkableCells: walkable, islands: 4, genMs: 0, repairs: 0 },
  };
}
