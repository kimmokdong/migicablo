import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEnemyStore, allocEnemy } from '../src/sim/enemyStore';
import { EnemyState } from '../src/sim/api';
import type { SimCtx } from '../src/sim/ctx';
import { createGrid, rebuildGrid, queryCircle, queryCapsule, queryCone, queryRing, nearestEnemy, densestPoint, strongestEnemy, randomEnemy } from '../src/sim/spatial';
import { createFlow, updateFlow, sampleFlow } from '../src/sim/flowfield';
import { resolveCircle, lineOfSight, isWalkable } from '../src/sim/worldQuery';
import { makeArenaWorld, checkArenaWorld } from '../src/world/testWorld';
import { Rng } from '../src/core/rng';
import { Walk, walkAt } from '../src/world/types';

const world = makeArenaWorld('spatial');

function makeCtx(): SimCtx {
  const ctx = {
    world, enemies: createEnemyStore(), dt: 1 / 60, tick: 0, time: 0,
    player: { x: 0, z: 0 },
    scratch: new Int32Array(2048), scratch2: new Int32Array(2048), scratch3: new Int32Array(2048),
    tmp: { x: 0, z: 0 }, tmp2: { x: 0, z: 0 },
  } as unknown as SimCtx;
  ctx.grid = createGrid(ctx);
  return ctx;
}
function add(ctx: SimCtx, x: number, z: number, r = 0.5, opts: { hp?: number; elite?: number; state?: EnemyState } = {}): number {
  const e = ctx.enemies, i = allocEnemy(e);
  e.x[i] = x; e.z[i] = z; e.radius[i] = r; e.hp[i] = opts.hp ?? 10; e.elite[i] = opts.elite ?? 0;
  e.state[i] = opts.state ?? EnemyState.Alive;
  return i;
}
const sorted = (out: Int32Array, n: number) => Array.from(out.subarray(0, n)).sort((a, b) => a - b);

test('arena world is valid', () => {
  assert.deepEqual(checkArenaWorld(world), []);
  for (const s of ['a', 'b', 'smoke', '황혼-첨탑-4821']) assert.deepEqual(checkArenaWorld(makeArenaWorld(s)), [], s);
  // determinism
  const w2 = makeArenaWorld('spatial');
  assert.deepEqual(Array.from(w2.walk), Array.from(world.walk));
  assert.deepEqual(w2.pois, world.pois);
});

test('circle includes enemy radius, skips non-alive', () => {
  const ctx = makeCtx(), out = ctx.scratch;
  const a = add(ctx, 3.4, 0, 0.5);       // edge at 2.9 → inside r=3
  const b = add(ctx, 3.6, 0, 0.5);       // edge at 3.1 → outside
  const c = add(ctx, 0, 1, 0.5, { state: EnemyState.Dying });
  const d = add(ctx, 0, -1, 0.5, { state: EnemyState.Spawning });
  const big = add(ctx, 0, 5.5, 2.8);     // large: edge at 2.7
  rebuildGrid(ctx);
  assert.deepEqual(sorted(out, queryCircle(ctx, 0, 0, 3, out)), [a, big].sort((x, y) => x - y));
  void b; void c; void d;
});

test('capsule / cone / ring', () => {
  const ctx = makeCtx(), out = ctx.scratch;
  const onLine = add(ctx, 5, 0.8, 0.4);     // dist to segment 0.8 < 0.5+0.4
  const off = add(ctx, 5, 1.5, 0.4);        // 1.5 > 0.9
  const beyond = add(ctx, 11.2, 0, 0.4);    // past end by 1.2 > 0.9
  const end = add(ctx, 10.7, 0, 0.4);       // past end by 0.7 < 0.9
  rebuildGrid(ctx);
  assert.deepEqual(sorted(out, queryCapsule(ctx, 0, 0, 10, 0, 0.5, out)), [onLine, end].sort((x, y) => x - y));
  void off; void beyond;

  const ctx2 = makeCtx();
  const front = add(ctx2, 0, 5, 0.3);
  const side = add(ctx2, 5, 0.5, 0.3);      // ~84° off → outside a 45° half-angle cone
  const edge = add(ctx2, 3.2, 3.6, 0.3);    // ~41.6° → inside
  const back = add(ctx2, 0, -3, 0.3);
  const far = add(ctx2, 0, 8.5, 0.3);
  rebuildGrid(ctx2);
  assert.deepEqual(sorted(out, queryCone(ctx2, 0, 0, 0, 1, Math.cos(Math.PI / 4), 8, out)), [front, edge].sort((x, y) => x - y));
  void side; void back; void far;

  const ctx3 = makeCtx();
  const inner = add(ctx3, 2, 0, 0.5);       // outer edge 2.5 < 3
  const touchIn = add(ctx3, 2.7, 0, 0.5);   // outer edge 3.2 ≥ 3
  const mid = add(ctx3, 0, 4, 0.5);
  const touchOut = add(ctx3, -6.3, 0, 0.5); // inner edge 5.8 ≤ 6
  const outside = add(ctx3, 0, -6.7, 0.5);
  rebuildGrid(ctx3);
  assert.deepEqual(sorted(out, queryRing(ctx3, 0, 0, 3, 6, out)), [touchIn, mid, touchOut].sort((x, y) => x - y));
  void inner; void outside;
});

test('nearest / strongest / random / densest', () => {
  const ctx = makeCtx();
  const a = add(ctx, 4, 0, 0.5, { hp: 50 });
  const b = add(ctx, 2, 2, 0.5, { hp: 5 });
  const c = add(ctx, -6, 0, 0.5, { hp: 20, elite: 1 });
  const cl: number[] = [];
  for (let k = 0; k < 6; k++) cl.push(add(ctx, 15 + (k % 3) * 0.6, 15 + Math.floor(k / 3) * 0.6, 0.4));
  rebuildGrid(ctx);
  assert.equal(nearestEnemy(ctx, 0, 0, 10), b);
  assert.equal(nearestEnemy(ctx, 0, 0, 10, ctx.enemies.id[b]), a);
  assert.equal(nearestEnemy(ctx, 0, 0, 1), -1);
  assert.equal(strongestEnemy(ctx, 0, 0, 10), c, 'elite first');
  assert.equal(strongestEnemy(ctx, 0, 0, 5), a, 'then highest hp');
  const rng = new Rng('t');
  for (let k = 0; k < 50; k++) assert.ok([a, b].includes(randomEnemy(ctx, rng, 0, 0, 5)));
  assert.equal(randomEnemy(ctx, rng, 100, 100, 5), -1);
  const out = { x: 0, z: 0 };
  const n = densestPoint(ctx, 5, 5, 30, 2, out);
  assert.equal(n, 6);
  assert.ok(Math.abs(out.x - 15.6) < 0.01 && Math.abs(out.z - 15.3) < 0.01, `${out.x},${out.z}`);
  assert.equal(densestPoint(ctx, 100, 100, 5, 2, out), 0);
});

test('grid handles many enemies consistently with brute force', () => {
  const ctx = makeCtx(), out = ctx.scratch, rng = new Rng('bulk');
  for (let k = 0; k < 450; k++) add(ctx, rng.range(-40, 40), rng.range(-40, 40), rng.range(0.3, k % 50 === 0 ? 2.5 : 0.9));
  rebuildGrid(ctx);
  const e = ctx.enemies;
  for (let t = 0; t < 30; t++) {
    const x = rng.range(-40, 40), z = rng.range(-40, 40), r = rng.range(1, 10);
    const got = sorted(out, queryCircle(ctx, x, z, r, out));
    const want: number[] = [];
    for (let i = 0; i < e.count; i++) if (Math.hypot(e.x[i] - x, e.z[i] - z) <= r + e.radius[i]) want.push(i);
    assert.deepEqual(got, want);
  }
});

test('world queries: resolveCircle keeps circles out of void, LOS, flow field', () => {
  const ctx = makeCtx();
  const out = { x: 0, z: 0 };
  // walk east from the start until we hit the coast; resolve must never end inside void
  const start = world.pois.find(p => p.kind === 'start')!;
  let x = start.x, z = start.z;
  for (let k = 0; k < 2000; k++) {
    resolveCircle(ctx, x + 0.1, z + 0.02, 0.4, false, false, out);
    x = out.x; z = out.z;
  }
  assert.equal(walkAt(world, x, z), Walk.Open);
  assert.ok(x > start.x + 30, 'moved a fair distance');
  // collider pushes out
  const c = world.colliders.find(c => c.t === 'circle');
  if (c && c.t === 'circle') {
    resolveCircle(ctx, c.x + 0.1, c.z, 0.4, false, false, out);
    assert.ok(Math.hypot(out.x - c.x, out.z - c.z) >= c.r + 0.4 - 1e-4);
    assert.equal(isWalkable(ctx, c.x, c.z, false), false);
    assert.equal(lineOfSight(ctx, c.x - 5, c.z, c.x + 5, c.z), false);
  }
  assert.equal(lineOfSight(ctx, start.x, start.z, start.x + 0.5, start.z + 0.5), true);
  // flow field: from every reachable cell near the player the direction leads closer to the player
  (ctx as unknown as { player: { x: number; z: number } }).player = { x: start.x, z: start.z };
  ctx.flow = createFlow(ctx);
  updateFlow(ctx);
  let ok = 0, tested = 0;
  for (let k = 0; k < 200; k++) {
    const px = start.x + ((k * 7) % 60) - 30, pz = start.z + ((k * 13) % 60) - 30;
    if (walkAt(world, px, pz) !== Walk.Open) continue;
    const f = { x: 0, z: 0 };
    if (!sampleFlow(ctx, px, pz, f)) continue;
    tested++;
    const d0 = Math.hypot(start.x - px, start.z - pz), d1 = Math.hypot(start.x - (px + f.x), start.z - (pz + f.z));
    if (d1 < d0 + 0.5) ok++;
    assert.ok(Math.abs(Math.hypot(f.x, f.z) - 1) < 1e-4);
  }
  assert.ok(tested > 50 && ok / tested > 0.9, `${ok}/${tested}`);
});
