import type { Rng } from '../../core/rng';
import { Surface, Walk, type Poi, type SealArena } from '../types';
import { dcos, dsin, PI, TAU } from './dmath';
import type { Gen } from './plan';
import { place } from './placer';

// 전투 구역의 방향은 +Z 기준. 적이 나타나는 각도와 환경 오브젝트도 이 축을 공유한다.
export function arenaPoint(p: Poi, angle: number, radius: number) {
  const a = p.arena!.yaw + angle;
  return { x: p.x + dsin(a) * radius, z: p.z + dcos(a) * radius };
}

// 통로에서 가장 먼 쪽에 절벽을 내고, 협곡은 양쪽 입구가 열린 축을 고른다.
function orientation(g: Gen, p: Poi, pass: boolean) {
  const dirs = g.plan.nodes[p.nodeId].linkDirs;
  let yaw = 0, score = -Infinity;
  for (let j = 0; j < 32; j++) {
    const a = j * TAU / 32;
    let gap = 1;
    for (const d of dirs) gap = Math.min(gap, pass ? 1 - Math.abs(dsin(a - d)) : 1 - dcos(a - d));
    if (pass) {
      for (const sign of [-1, 1]) for (const r of [10, 12, 14]) {
        const x = Math.floor(p.x + sign * dsin(a) * r + g.half), z = Math.floor(p.z + sign * dcos(a) * r + g.half);
        if (g.walk[z * g.n + x] !== Walk.Open) gap -= 1;
      }
    } else {
      const x = p.x + dsin(a) * 10, z = p.z + dcos(a) * 10;
      if (g.pois.some(q => q !== p && (q.x - x) ** 2 + (q.z - z) ** 2 < 64)) continue;
      if (g.props.some(q => (q.x - x) ** 2 + (q.z - z) ** 2 < 36)) continue;
    }
    if (gap > score) { yaw = a; score = gap; }
  }
  return { yaw, score };
}

// 지형 메시가 참조하는 꼭짓점과 충돌용 셀을 함께 깎는다. 봉인 중심과 이동로는 남긴다.
function carveRift(g: Gen, p: Poi) {
  const { x, z } = arenaPoint(p, 0, 10);
  const { s, n, half, land } = g;
  const x0 = Math.floor(x + half), z0 = Math.floor(z + half);
  for (let j = Math.max(0, z0 - 6); j <= Math.min(n, z0 + 6); j++)
    for (let i = Math.max(0, x0 - 6); i <= Math.min(n, x0 + 6); i++) {
      const d = Math.sqrt((i - half - x) ** 2 + (j - half - z) ** 2) - 3.6;
      if (d < 2) land[j * s + i] = Math.min(land[j * s + i], d);
    }
  for (let j = Math.max(0, z0 - 7); j <= Math.min(n - 1, z0 + 7); j++)
    for (let i = Math.max(0, x0 - 7); i <= Math.min(n - 1, x0 + 7); i++) {
      const v = j * s + i, k = j * n + i;
      if ((land[v] + land[v + 1] + land[v + s] + land[v + s + 1]) / 4 <= 0.6) {
        g.walk[k] = Walk.Void; g.surface[k] = Surface.None; g.region[k] = -1;
      }
    }
}

export function buildSealArenas(g: Gen, rng: Rng): void {
  const sites = rng.shuffle(g.pois.filter(p => p.kind === 'seal'));
  if (sites.length !== 5) return; // 기존 생성 검증에서 재시도
  for (const kind of ['pass', 'rift'] as const) {
    const ranked = sites.map(p => ({ p, ...orientation(g, p, kind === 'pass') })).sort((a, b) => b.score - a.score);
    const { p, yaw } = ranked[0];
    p.arena = { kind, yaw };
    sites.splice(sites.indexOf(p), 1);
    if (kind === 'rift') carveRift(g, p);
  }
  const other: SealArena[] = ['flood', 'prism', 'plaza'];
  sites.forEach((p, i) => { p.arena = { kind: other[i], yaw: rng.range(0, TAU) }; });

  for (const p of g.pois) {
    if (!p.arena) continue;
    const { kind, yaw } = p.arena;
    const c = dcos(yaw), s = dsin(yaw);
    for (let j = -10; j <= 10; j++) for (let i = -10; i <= 10; i++) {
      const x = Math.floor(p.x + g.half) + i, z = Math.floor(p.z + g.half) + j;
      const dx = x + 0.5 - g.half - p.x, dz = z + 0.5 - g.half - p.z;
      const k = z * g.n + x, d2 = dx * dx + dz * dz;
      if (d2 > 100 || g.walk[k] !== Walk.Open || g.keep[k] === 3) continue;
      const side = Math.abs(dx * c - dz * s);
      g.surface[k] = kind === 'plaza' ? (d2 < 60 ? Surface.Flagstone : Surface.Cobble)
        : kind === 'pass' ? (side < 4 ? Surface.Dirt : Surface.Rock)
        : kind === 'prism' ? Surface.CrystalGround
        : kind === 'rift' ? Surface.Rock : Surface.Flagstone;
    }
    if (kind === 'pass') {
      for (const side of [-6.5, 6.5]) for (const along of [-3, 0, 3]) {
        const x = p.x + side * c + along * s, z = p.z - side * s + along * c;
        place(g, rng, 'Boulder_C', x, z, yaw + PI / 2, 1.25, { nodeId: p.nodeId, keepOk: 2, tol: 1, shrink: 0.7 });
      }
    } else if (kind === 'prism') {
      for (let i = 0; i < 3; i++) {
        const { x, z } = arenaPoint(p, i * TAU / 3, 6.7);
        place(g, rng, 'Crystal_M_B', x, z, yaw, 1, { nodeId: p.nodeId, keepOk: 2, tol: 1, noColliders: true, overlap: true });
      }
    }
  }
}
