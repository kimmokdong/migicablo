// Casting model v2 — milestone M5c (2026-12-11): one focused test per Tier B fusion's signature mechanic, plus the
// allied-unit rules (taunt, never a kill / XP, clean conversion). The generic forced path for every fusion is in
// tests/fusionSuite.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { EnemyState, type InputState, type SimEvent } from '../src/sim/api';
import { SPELLS } from '../src/data/spells';
import { statusColumns } from '../src/sim/statuses';
import { A_HP } from '../src/sim/allies';
import { Walk, walkAt } from '../src/world/types';

function mk(seed: string, id: string, level: number): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: [{ id, level }] } });
}
function inp(cast: number, tx?: number, tz?: number, mx = 0, mz = 0): InputState {
  return { moveX: mx, moveZ: mz, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
function spawn(sim: Sim, x: number, z: number, type = 'geode'): number { sim.dev.spawnEnemy(type, x, z); return sim.enemies.id[sim.enemies.count - 1]; }
function idx(sim: Sim, id: number): number { const e = sim.enemies; for (let i = 0; i < e.count; i++) if (e.id[i] === id) return i; return -1; }
function tank(sim: Sim, id: number): void { const i = idx(sim, id); if (i >= 0 && sim.enemies.maxHp[i] !== 1e6) { sim.enemies.hp[i] = 1e6; sim.enemies.maxHp[i] = 1e6; } }
function pin(sim: Sim, id: number, x: number, z: number): void { const i = idx(sim, id); if (i >= 0) { sim.enemies.x[i] = x; sim.enemies.z[i] = z; } }
const E = (sim: Sim) => statusColumns(sim.ctx.enemies);
const burst = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'burst' && e.kind === kind).length;
const chains = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'chain' && e.kind === kind) as Array<{ points: number[] }>;
const gone = (sim: Sim, id: number) => idx(sim, id) < 0 || sim.enemies.state[idx(sim, id)] !== EnemyState.Alive;
const dist = (sim: Sim, id: number, x: number, z: number) => Math.hypot(sim.enemies.x[idx(sim, id)] - x, sim.enemies.z[idx(sim, id)] - z);

test('frozenTide: the wave leaves a slick sheet (enemies lose traction); F3 cracks it at the end', () => {
  const sim = mk('m5c-tide', 'frozenTide', 3);
  const p = sim.ctx.player;
  const ids = [0, 1, 2].map(q => spawn(sim, p.x + q - 1, p.z + 6));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  let slick = false;
  let ev = run(sim, inp(2, p.x, p.z + 8), 2, () => ids.forEach(id => tank(sim, id)));
  ev = ev.concat(run(sim, inp(0), 60 * 7, () => { ids.forEach(id => tank(sim, id)); if (ids.some(id => E(sim).slickT[idx(sim, id)] > 0)) slick = true; }));
  assert.ok(slick, 'slick ice');
  assert.equal(burst(ev, 'sheetCrack'), 1);
  assert.ok(!sim.fx.some(f => f.kind === 'iceSheet'), 'sheet gone');
});

test('waterspout: the column holds non-elites in the air, then one slam scaled by the held count; elites are not lifted', () => {
  const sim = mk('m5c-spout', 'waterspout', 1);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 9;
  const ids = [0, 1, 2].map(q => spawn(sim, cx + q - 1, cz));
  const el = spawn(sim, cx, cz + 1);
  run(sim, inp(0), 60, () => [...ids, el].forEach(id => tank(sim, id)));
  E(sim).elite[idx(sim, el)] = 1;
  let lifted = 0, eliteLifted = false;
  const ev = run(sim, inp(2, cx, cz), 2).concat(run(sim, inp(0), 60 * 3.6, () => {
    [...ids, el].forEach(id => tank(sim, id));
    lifted = Math.max(lifted, ids.filter(id => sim.enemies.airborne[idx(sim, id)] > 0).length);
    if (E(sim).airT[idx(sim, el)] > 0.3) eliteLifted = true;
  }));
  assert.ok(lifted >= 2, `${lifted} held`);
  assert.ok(!eliteLifted, 'elite not held');
  assert.ok(burst(ev, 'spoutSlam') >= 1 && burst(ev, 'spoutSlam') <= 2, 'one slam per column (the complete form may raise 2)');
});

test('진흙 골렘은 첫 공격만 앞당기고 후속 공격의 간격은 유지한다', () => {
  const sim = mk('golem-first-slam', 'mudGolem', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 8);
  const hold = () => { tank(sim, g); pin(sim, g, p.x, p.z + 8); };
  run(sim, inp(0), 60, hold);
  const hits: number[] = [];
  for (let tick = 1; tick <= 160; tick++) {
    const events = run(sim, inp(tick === 1 ? 2 : 0, p.x, p.z + 6), 1, hold);
    if (burst(events, 'golemSlam')) hits.push(tick);
  }
  assert.equal(hits.length, 2);
  assert.ok(Math.abs(hits[0] - 60 * SPELLS.mudGolem.levels[0].firstSlam) <= 2);
  assert.ok(Math.abs(hits[1] - hits[0] - 90) <= 1);
});

test('mudGolem (ally): taunts nearby enemies, takes their hits, never counts as a kill, collapses into a mud pit', () => {
  const sim = mk('m5c-golem', 'mudGolem', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x + 11, p.z + 3);
  run(sim, inp(0), 60, () => tank(sim, g));
  run(sim, inp(2, p.x + 8, p.z), 2, () => tank(sim, g));
  const golem = sim.ctx.fx.active.find(f => f.alive && f.kind === 'mudGolem')!;
  assert.ok(golem, 'golem raised');
  const hp0 = golem.n[A_HP];
  run(sim, inp(0), 60 * 3, () => tank(sim, g));
  assert.equal(E(sim).aggroId[idx(sim, g)], golem.id, 'enemy targets the golem');
  assert.ok(golem.n[A_HP] < hp0, 'golem took hits');
  const kills = sim.stats.kills;
  golem.n[A_HP] = 0;
  const ev = run(sim, inp(0), 5, () => tank(sim, g));
  assert.equal(burst(ev, 'golemCollapse'), 1);
  assert.equal(sim.stats.kills, kills, 'no kill / XP for an ally');
  assert.ok(sim.fx.some(f => f.kind === 'mudPit'));
  run(sim, inp(0), 70, () => tank(sim, g));
  // the complete form splits into 2 mudlings on collapse, which taunt in turn — the dead golem itself holds no aggro
  assert.notEqual(E(sim).aggroId[idx(sim, g)], golem.id, 'aggro released from the dead golem');
});

test('rainbowLens: the wiping ray fan Dazzles an enemy touched by ≥ 4 rays in a sweep', () => {
  const sim = mk('m5c-lens', 'rainbowLens', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 7);
  run(sim, inp(0), 60, () => { tank(sim, g); pin(sim, g, p.x, p.z + 7); });
  const ev = run(sim, inp(2, p.x, p.z + 7), 70, () => { tank(sim, g); pin(sim, g, p.x, p.z + 7); });
  assert.ok(burst(ev, 'dazzle') >= 1 && E(sim).dazzleT[idx(sim, g)] > 0, 'dazzled');
  assert.ok(sim.enemies.hp[idx(sim, g)] < 1e6, 'rays hurt');
});

test('tidalLock: flow pulls in, ebb pushes out, crests on each turn; F3 roots everyone inside at the end', () => {
  const sim = mk('m5c-tidal', 'tidalLock', 3);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 9;
  const g = spawn(sim, cx + 5, cz);
  run(sim, inp(0), 60, () => tank(sim, g));
  run(sim, inp(2, cx, cz), 2, () => tank(sim, g));
  const d0 = dist(sim, g, cx, cz);
  run(sim, inp(0), 60, () => tank(sim, g));
  const dFlow = dist(sim, g, cx, cz);
  let ev = run(sim, inp(0), 60, () => tank(sim, g));
  const dEbb = dist(sim, g, cx, cz);
  assert.ok(dFlow < d0 - 1 && dEbb > dFlow + 1, `flow ${d0.toFixed(1)} → ${dFlow.toFixed(1)}, ebb → ${dEbb.toFixed(1)}`);
  let rooted = false;
  ev = ev.concat(run(sim, inp(0), 60 * 5, () => { tank(sim, g); pin(sim, g, cx + 2, cz); if (E(sim).rootT[idx(sim, g)] > 0) rooted = true; }));
  assert.ok(burst(ev, 'tidalCrest') >= 2, `${burst(ev, 'tidalCrest')} crests`);
  assert.ok(rooted, 'locked (rooted)');
});

test('rimeSkimmer: skimmers zig-zag through the pack leaving a trail; poisoned + chilled enemies Crystallize', () => {
  const sim = mk('m5c-skim', 'rimeSkimmer', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3, 4].map(q => spawn(sim, p.x - 4 + q * 2, p.z + 6 + (q % 2) * 2));
  const hold = () => ids.forEach((id, q) => { tank(sim, id); pin(sim, id, p.x - 4 + q * 2, p.z + 6 + (q % 2) * 2); });
  run(sim, inp(0), 60, hold);
  ids.forEach(id => { E(sim).poisonN[idx(sim, id)] = 8; E(sim).poisonT[idx(sim, id)] = 8; });
  const ev = run(sim, inp(2, p.x, p.z + 7), 2, hold).concat(run(sim, inp(0), 60 * 2, hold));
  assert.ok(burst(ev, 'skimPass') >= 6, `${burst(ev, 'skimPass')} passes`);
  assert.ok(burst(ev, 'crystalBurst') >= 1, 'crystallized');
});

test('cometOrbit: the comet swings between perihelion (~2 m) and aphelion (~14 m) and pulses at aphelion', () => {
  const sim = mk('m5c-comet', 'cometOrbit', 1);
  const p = sim.ctx.player;
  run(sim, inp(0), 30);
  let lo = Infinity, hi = 0;
  const ev = run(sim, inp(2), 2).concat(run(sim, inp(0), 60 * 4.5, () => {
    const c = sim.fx.find(f => f.kind === 'iceComet');
    if (c) { const d = Math.hypot(c.x - p.x, c.z - p.z); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  }));
  assert.ok(lo < 3 && hi > 12, `orbit ${lo.toFixed(1)}–${hi.toFixed(1)} m`);
  assert.ok(burst(ev, 'cometPulse') >= 1);
});

test('toxicCurrent: the bolt jumps only between poisoned enemies, converts stacks and Corrodes; an unpoisoned target is seeded', () => {
  const sim = mk('m5c-current', 'toxicCurrent', 1);
  const p = sim.ctx.player;
  const pz = [0, 1, 2, 3].map(q => spawn(sim, p.x, p.z + 5 + q * 3));
  const clean = spawn(sim, p.x + 2, p.z + 9);
  const all = [...pz, clean];
  const hold = () => { all.forEach(id => tank(sim, id)); pz.forEach((id, q) => pin(sim, id, p.x, p.z + 5 + q * 3)); pin(sim, clean, p.x + 2, p.z + 9); };
  run(sim, inp(0), 60, hold);
  pz.forEach(id => { E(sim).poisonN[idx(sim, id)] = 6; E(sim).poisonT[idx(sim, id)] = 8; });
  const ev = run(sim, inp(2, p.x, p.z + 10), 1, hold);
  const c = chains(ev, 'toxicCurrent');
  assert.equal(c.length, 2, 'the complete form fires 2 bolts');
  assert.ok(c.some(ch => ch.points.length / 3 === 1 + pz.length), 'a bolt runs player + every poisoned enemy, nobody else');
  assert.ok(pz.every(id => E(sim).corrodeT[idx(sim, id)] > 0), 'corroded');
  assert.equal(E(sim).corrodeT[idx(sim, clean)], 0, 'unpoisoned skipped');
  // a fresh, unpoisoned target is seeded
  const sim2 = mk('m5c-current2', 'toxicCurrent', 1);
  const q = spawn(sim2, sim2.ctx.player.x, sim2.ctx.player.z + 6);
  run(sim2, inp(0), 60, () => tank(sim2, q));
  const ev2 = run(sim2, inp(2, sim2.ctx.player.x, sim2.ctx.player.z + 6), 1, () => tank(sim2, q));
  assert.equal(burst(ev2, 'toxicSeed'), 1, 'one enemy: seeded once (hops need more enemies)');
  assert.ok(statusColumns(sim2.ctx.enemies).poisonN[idx(sim2, q)] >= SPELLS.toxicCurrent.levels[0].seed);
  const keepTarget = () => { tank(sim2, q); pin(sim2, q, sim2.ctx.player.x, sim2.ctx.player.z + 6); };
  run(sim2, inp(0), 60, keepTarget);
  const n = sim2.fx.find(f => f.kind === 'toxicNode');
  assert.ok(n && n.data[0] > 0 && n.data[0] < 1);
  const tail = run(sim2, inp(0), 60 * 2, keepTarget);
  assert.equal(burst(tail, 'toxicDischarge'), 1, '외딴 적도 충전이 끝나면 한 번 방전');
  assert.ok(!sim2.fx.some(f => f.kind === 'toxicNode'));
});

test('독전류는 8겹으로 포화되면 타이머보다 먼저 방전한다', () => {
  const sim = mk('current-early', 'toxicCurrent', 1);
  const { x, z } = sim.ctx.player, id = spawn(sim, x, z + 6);
  const keep = () => { tank(sim, id); pin(sim, id, x, z + 6); };
  run(sim, inp(0), 60, keep);
  run(sim, inp(2, x, z + 6), 1, keep);
  E(sim).poisonN[idx(sim, id)] = 8;
  const ev = run(sim, inp(0), 30, keep);
  assert.equal(burst(ev, 'toxicDischarge'), 1);
  assert.ok(!sim.fx.some(f => f.kind === 'toxicNode'));
});

test('독전류 방전 처치로 전염된 독은 새 자동 방전을 예약하지 않는다', () => {
  const sim = mk('current-spread', 'toxicCurrent', 1);
  const { x, z } = sim.ctx.player, id = spawn(sim, x, z + 6);
  const keep = () => { tank(sim, id); pin(sim, id, x, z + 6); };
  run(sim, inp(0), 60, keep);
  run(sim, inp(2, x, z + 6), 1, keep);
  const others = [-2, -1, 1, 2].map(dx => spawn(sim, x + dx, z + 6));
  const pinAll = () => {
    keep();
    others.forEach((o, k) => { tank(sim, o); pin(sim, o, x + [-2, -1, 1, 2][k], z + 6); });
  };
  run(sim, inp(0), 65, pinAll);
  const e = E(sim);
  e.hp[idx(sim, id)] = 1; e.poisonN[idx(sim, id)] = 8;
  const ev = run(sim, inp(0), 2);
  assert.equal(burst(ev, 'toxicNova'), 1);
  assert.equal(burst(ev, 'toxicDischarge'), 3, '처치 대상과 전염된 두 적');
  assert.ok(!sim.fx.some(f => f.kind === 'toxicNode'));
});

test('독전류는 첫 시전으로 독낭을 잇고 재시전하면 과충전 전에 방전한다', () => {
  const sim = mk('current-circuit', 'toxicCurrent', 1);
  const { x, z } = sim.ctx.player;
  const ids = [0, 1, 2].map(k => spawn(sim, x + k * 2, z + 6));
  const keep = () => ids.forEach((id, k) => { tank(sim, id); pin(sim, id, x + k * 2, z + 6); });
  run(sim, inp(0), 60, keep);
  const seed = run(sim, inp(2, x, z + 6), 2, keep);
  assert.equal(burst(seed, 'toxicSeed'), 3);
  assert.equal(burst(seed, 'toxicDischarge'), 0);
  run(sim, inp(0), 110, keep);
  assert.equal(sim.fx.filter(f => f.kind === 'toxicNode' && f.data[1]).length, 2);
  const discharge = run(sim, inp(2, x, z + 6), 1, keep);
  assert.ok(burst(discharge, 'toxicDischarge') >= 3);
  assert.ok(ids.every(id => E(sim).corrodeT[idx(sim, id)] > 0));
  assert.ok(!sim.fx.some(f => f.kind === 'toxicNode'));
});

test('telluricSurge: the ground crack forks toward new enemies and leaves electrified segments', () => {
  const sim = mk('m5c-tell', 'telluricSurge', 1);
  const p = sim.ctx.player;
  const ids = [[0, 6], [3, 9], [-3, 11], [4, 13]].map(([x, z]) => spawn(sim, p.x + x, p.z + z));
  const hold = () => ids.forEach((id, q) => { tank(sim, id); pin(sim, id, p.x + [0, 3, -3, 4][q], p.z + [6, 9, 11, 13][q]); });
  run(sim, inp(0), 60, hold);
  let maxHeads = 0;
  const ev = run(sim, inp(2, p.x, p.z + 8), 2, hold).concat(run(sim, inp(0), 90, () => { hold(); maxHeads = Math.max(maxHeads, sim.fx.filter(f => f.kind === 'telluricHead').length); }));
  assert.ok(burst(ev, 'telluricFork') >= 2 && maxHeads >= 2, `${burst(ev, 'telluricFork')} forks, ${maxHeads} heads`);
  assert.ok(ids.filter(id => sim.enemies.hp[idx(sim, id)] < 1e6).length >= 3, 'crack reached the pack');
});

test('toxicRadiance: light pulses Irradiate, poison pulses give Irradiated enemies 3 stacks', () => {
  const sim = mk('m5c-rad', 'toxicRadiance', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 4);
  run(sim, inp(0), 60, () => { tank(sim, g); pin(sim, g, p.x, p.z + 4); });
  let ev = run(sim, inp(2), 2, () => { tank(sim, g); pin(sim, g, p.x, p.z + 4); });
  ev = ev.concat(run(sim, inp(0), 60 * 0.6, () => { tank(sim, g); pin(sim, g, p.x, p.z + 4); }));
  assert.equal(burst(ev, 'radianceLight'), 1);
  assert.ok(E(sim).irradT[idx(sim, g)] > 0, 'irradiated');
  ev = run(sim, inp(0), 60 * 1.3, () => { tank(sim, g); pin(sim, g, p.x, p.z + 4); });
  assert.equal(burst(ev, 'radiancePoison'), 1);
  assert.ok(E(sim).poisonN[idx(sim, g)] >= 3, `${E(sim).poisonN[idx(sim, g)]} stacks`);
});

test('역병 노예는 직접 저주한 대상에게만 지정된 중독 중첩을 부여한다', () => {
  const sim = mk('thrall-open', 'plagueThralls', 1);
  const p = sim.ctx.player, level = SPELLS.plagueThralls.levels[0];
  const ids = Array.from({length: level.hexN + 1}, (_, i) => spawn(sim, p.x + i - 3, p.z + 8));
  const hold = () => ids.forEach((id,i) => { tank(sim, id); pin(sim, id, p.x + i - 3, p.z + 8); });
  run(sim, inp(0), 60, hold);
  run(sim, inp(2, p.x, p.z + 8), 2, hold);
  const stacks = ids.map(id => E(sim).poisonN[idx(sim, id)]);
  assert.equal(stacks.filter(n => n === level.hexStacks).length, level.hexN);
  assert.equal(stacks.filter(n => n === 0).length, 1);
});

test('plagueThralls: a hexed enemy dies once (one kill), and rises as an allied thrall; elites never rise', () => {
  const sim = mk('m5c-thrall', 'plagueThralls', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 8), el = spawn(sim, p.x + 1.5, p.z + 8), other = spawn(sim, p.x + 4, p.z + 12);
  run(sim, inp(0), 60, () => { tank(sim, el); tank(sim, other); });
  E(sim).elite[idx(sim, el)] = 1;
  run(sim, inp(2, p.x, p.z + 8), 2, () => { tank(sim, el); tank(sim, other); });
  assert.ok(E(sim).hexT[idx(sim, g)] > 0 && E(sim).hexT[idx(sim, el)] > 0, 'hexed');
  const kills = sim.stats.kills;
  sim.enemies.hp[idx(sim, g)] = 1; sim.enemies.hp[idx(sim, el)] = 1; sim.enemies.maxHp[idx(sim, el)] = 1;
  const ev = run(sim, inp(0), 70, () => tank(sim, other));
  assert.equal(ev.filter(e => e.t === 'kill').length, 2, 'two deaths, one kill event each');
  assert.equal(sim.stats.kills, kills + 2);
  assert.equal(burst(ev, 'thrallRise'), 1, 'only the non-elite rises');
  assert.equal(sim.fx.filter(f => f.kind === 'plagueThrall').length, 1);
  assert.ok(gone(sim, g) && gone(sim, el), 'both died (no lingering live entry)');
  run(sim, inp(0), 60 * 9, () => tank(sim, other));
  assert.equal(sim.fx.filter(f => f.kind === 'plagueThrall').length, 0, 'thrall expired');
  assert.equal(sim.stats.kills, kills + 2, 'the thrall never counted as a kill');
});

test('toxicCondensate: extracts half the stacks inside, then fires the core at another pack ≥ 8 m away', () => {
  const sim = mk('m5c-cond', 'toxicCondensate', 1);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 8;
  const inside = [0, 1].map(q => spawn(sim, cx + q, cz));
  const far = [0, 1, 2].map(q => spawn(sim, cx + 10 + q * 0.8, cz + 2));
  const hold = () => { [...inside, ...far].forEach(id => tank(sim, id)); far.forEach((id, q) => pin(sim, id, cx + 10 + q * 0.8, cz + 2)); };
  run(sim, inp(0), 60, hold);
  inside.forEach(id => { E(sim).poisonN[idx(sim, id)] = 10; E(sim).poisonT[idx(sim, id)] = 9; });
  const ev = run(sim, inp(2, cx, cz), 2, hold).concat(run(sim, inp(0), 60 * 3.6, hold));
  assert.equal(burst(ev, 'condenseExtract'), 1);
  assert.ok(inside.every(id => E(sim).poisonN[idx(sim, id)] <= 6), 'half extracted');
  const b = ev.find(e => e.t === 'burst' && e.kind === 'condensateBurst') as { x: number; z: number } | undefined;
  assert.ok(b && Math.hypot(b.x - cx, b.z - cz) >= 8, 'core relocated');
  assert.ok(far.some(id => E(sim).poisonN[idx(sim, id)] > 0), 'stacks redistributed');
});

test('duneWake: moving drops dunes behind the player, standing still rings them; gusts travel along the ridge', () => {
  const sim = mk('m5c-dune', 'duneWake', 1);
  const p = sim.ctx.player;
  run(sim, inp(0), 30);
  run(sim, inp(2), 2);
  run(sim, inp(0, undefined, undefined, 1, 0), 60 * 1.5);
  const trail = sim.fx.filter(f => f.kind === 'dune' && f.data[0] === 0).length;
  assert.ok(trail >= 3, `${trail} dunes from moving`);
  run(sim, inp(0), 60 * 2);
  assert.ok(sim.fx.filter(f => f.kind === 'dune' && f.data[0] === 1).length >= 2, 'ring dunes while still');
  const g = spawn(sim, p.x + 3, p.z);
  run(sim, inp(0), 50, () => tank(sim, g));
  const ev = run(sim, inp(0), 60 * 2.2, () => tank(sim, g));
  assert.ok(burst(ev, 'duneGust') >= 1, 'gusts');
  const wake = sim.fx.find(f => f.kind === 'duneWake');
  assert.ok(wake);
  // 종료 0.6초 전에는 언덕이 모이고 아직 모래 폭풍이 생기지 않아야 한다.
  run(sim, inp(0), Math.round((wake.life - wake.age - 0.6) / sim.ctx.dt), () => tank(sim, g));
  assert.ok(sim.fx.some(f => f.kind === 'dune' && f.phase === 2), '끝나기 전에 모래 언덕이 모임');
  assert.equal(sim.fx.filter(f => f.kind === 'sandstorm').length, 0);
  run(sim, inp(0), 30);
  assert.equal(sim.fx.filter(f => f.kind === 'sandstorm').length, 1);
});

test('모래 물결의 돌풍이 생성된 순서대로 지나간다', () => {
  const sim = mk('dune-gust-order', 'duneWake', 1);
  const { x, z } = sim.ctx.player;
  const id = spawn(sim, x, z + 0.6);
  const keep = () => { tank(sim, id); pin(sim, id, x, z + 0.6); };
  run(sim, inp(0), 60, keep);
  run(sim, inp(2), 1, keep);
  const frames: number[] = [];
  for (let k = 0; k < 180; k++) {
    const count = burst(run(sim, inp(0), 1, keep), 'duneGust');
    assert.ok(count <= 1);
    if (count) frames.push(k);
  }
  assert.ok(frames.length >= 3);
});

test('mirage (ally): decoys pull aggro, flash when they expire, never count as kills', () => {
  const sim = mk('m5c-mirage', 'mirage', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3].map(q => spawn(sim, p.x + 4 + q, p.z + 12));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  run(sim, inp(2, p.x + 4, p.z + 10), 2, () => ids.forEach(id => tank(sim, id)));
  const mir = sim.fx.filter(f => f.kind === 'mirageDecoy').map(f => f.id);
  assert.equal(mir.length, SPELLS.mirage.levels[0].mirages);
  let aggro = false;
  const kills = sim.stats.kills;
  const ev = run(sim, inp(0), 60 * 9, () => { ids.forEach(id => tank(sim, id)); if (ids.some(id => mir.includes(E(sim).aggroId[idx(sim, id)]))) aggro = true; });
  assert.ok(aggro, 'an enemy chose a mirage');
  assert.ok(burst(ev, 'mirageFlash') >= mir.length, 'flash on expiry');
  assert.equal(sim.fx.filter(f => f.kind === 'mirageDecoy').length, 0);
  assert.equal(sim.stats.kills, kills);
});

test('wailingGale: Terrified enemies flee (staying on walkable ground), with a re-fear immunity; bosses immune', () => {
  const sim = mk('m5c-wail', 'wailingGale', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2].map(q => spawn(sim, p.x + q - 1, p.z + 5, 'splitter'));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  const d0 = ids.map(id => dist(sim, id, p.x, p.z));
  run(sim, inp(2, p.x, p.z + 6), 2, () => ids.forEach(id => tank(sim, id)));
  assert.ok(ids.every(id => E(sim).fearT[idx(sim, id)] > 0), 'terrified');
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  assert.ok(ids.every((id, k) => dist(sim, id, p.x, p.z) > d0[k] + 1.2), 'fled');
  assert.ok(ids.every(id => walkAt(sim.ctx.world, sim.enemies.x[idx(sim, id)], sim.enemies.z[idx(sim, id)]) === Walk.Open), 'on walkable ground');
  // second wail inside the immunity: no fear
  run(sim, inp(0), 60 * 2.6, () => ids.forEach(id => tank(sim, id)));
  run(sim, inp(2, sim.enemies.x[idx(sim, ids[1])], sim.enemies.z[idx(sim, ids[1])]), 2, () => ids.forEach(id => tank(sim, id)));
  assert.ok(ids.every(id => E(sim).fearT[idx(sim, id)] === 0), 're-fear immunity');
});

test('vacuumCorridor: the line pulls enemies sideways onto it, then the boom launches them down the line', () => {
  const sim = mk('m5c-vac', 'vacuumCorridor', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x + 3, p.z + 8, 'splitter');
  run(sim, inp(0), 60, () => tank(sim, g));
  let ev = run(sim, inp(2, p.x, p.z + 10), 2, () => tank(sim, g));
  ev = ev.concat(run(sim, inp(0), 60, () => tank(sim, g)));
  const side = Math.abs(sim.enemies.x[idx(sim, g)] - p.x);
  assert.ok(side < 2, `pulled onto the line (${side.toFixed(1)} m off)`);
  const z0 = sim.enemies.z[idx(sim, g)];
  ev = ev.concat(run(sim, inp(0), 60, () => tank(sim, g)));
  assert.ok(burst(ev, 'sonicBoom') >= 1, 'boom');
  assert.ok(sim.enemies.hp[idx(sim, g)] < 1e6 && sim.enemies.z[idx(sim, g)] > z0 + 1.5, 'boomed down the line');
});

test('sanctuaryMonolith: the Sanctuary wards and heals the player, eats enemy bolts, beams nearby enemies; F3 topples', () => {
  const sim = mk('m5c-mono', 'sanctuaryMonolith', 3);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x + 6, p.z + 6);
  run(sim, inp(0), 60, () => tank(sim, g));
  let ev = run(sim, inp(2, p.x + 2, p.z + 1), 2, () => tank(sim, g));
  assert.ok((p.wardUntil ?? 0) > sim.ctx.time - 0.05, 'player warded');
  assert.equal(sim.fx.find(f => f.kind === 'sanctuaryMonolith')?.data[0], 1, '보호 중일 때 석비 문자 점등');
  sim.ctx.fx.spawn(0, { kind: 'enemyBolt', x: p.x + 4, y: 1, z: p.z + 1, dx: -1, dz: 0, vx: -2, vz: 0, radius: 0.3, life: 3, power: 1, hostile: true, dmg: 5, owner: -1, ownerId: 'test' });
  ev = ev.concat(run(sim, inp(0), 60 * 2.5, () => tank(sim, g)));
  assert.ok(!sim.fx.some(f => f.kind === 'enemyBolt'), 'bolt destroyed');
  assert.ok(chains(ev, 'monolithBeam').length >= 1, 'beams');
  ev = ev.concat(run(sim, inp(0), 60 * 8.5, () => tank(sim, g)));
  assert.equal(burst(ev, 'monolithTopple'), 1);
  assert.equal(burst(ev, 'monolithSlam'), 1, 'F2+ placement slam');
});

test('graveGrasp: hands root and curse, then drag under and execute the weak', () => {
  const sim = mk('m5c-grave', 'graveGrasp', 1);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 9;
  const strong = spawn(sim, cx, cz), weak = spawn(sim, cx + 2, cz);
  run(sim, inp(0), 60, () => tank(sim, strong));
  tank(sim, weak);   // the complete form's hit damage would kill a plain geode before the execute line matters
  const ev0 = run(sim, inp(2, cx, cz), 2, () => tank(sim, strong));
  const ev1 = run(sim, inp(0), 40, () => tank(sim, strong));
  assert.ok(E(sim).rootT[idx(sim, strong)] > 0 && E(sim).curseT[idx(sim, strong)] > 0, 'rooted + cursed');
  const wi = idx(sim, weak);
  sim.enemies.maxHp[wi] = 1e6; sim.enemies.hp[wi] = 1e5;   // survives the drag, but is under the execute line
  const ev2 = run(sim, inp(0), 60 * 2, () => tank(sim, strong));
  const si = idx(sim, strong);
  assert.ok(E(sim).graveDepth[si] > 0.95 && E(sim).rootT[si] > 0, '생존한 일반 적이 땅에 묻힌다');
  assert.equal(E(sim).sunkT[si], 0, '지반 함몰의 무적 효과는 적용하지 않는다');
  E(sim).attack[si] = 1;
  ev2.push(...run(sim, inp(0), 1));
  assert.equal(E(sim).attack[idx(sim, strong)], 0, '땅속에서 공격하지 않는다');
  ev2.push(...run(sim, inp(0), 29, () => tank(sim, strong)));
  assert.equal(E(sim).graveDepth[idx(sim, strong)], 0, '생존한 적이 다시 올라온다');
  const ev = [...ev0, ...ev1, ...ev2];
  assert.ok(burst(ev, 'handRise') >= 2 && burst(ev, 'dragUnder') >= 2);
  assert.equal(burst(ev, 'graveExecute'), 1, 'the weak one executed');
  assert.ok(gone(sim, weak) && !gone(sim, strong), 'weak executed, strong (tanked) survives');
});
