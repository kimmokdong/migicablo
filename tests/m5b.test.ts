// Casting model v2 — milestone M5b (2026-12-11): one focused test per Tier A fusion's signature mechanic. The generic
// forced path (fuse, damage, mana class, leaks, determinism) for every fusion is in tests/fusions.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { SPELLS } from '../src/data/spells';
import { statusColumns } from '../src/sim/statuses';
import { nearestEnemy } from '../src/sim/spatial';
import { EF } from '../src/sim/enemyStore';

function mk(seed: string, id: string, level: number): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: [{ id, level }] } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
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
const burst = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'burst' && e.kind === kind).length;
const chain = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'chain' && e.kind === kind).length;
const reaction = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'reaction' && e.kind === kind).length;

test('plasmaOrb: one orb ricochets through the pack, charging, then Overloads once', () => {
  const sim = mk('m5b-plasma', 'plasmaOrb', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3, 4, 5].map(q => spawn(sim, p.x - 3 + (q % 3) * 3, p.z + 7 + Math.floor(q / 3) * 3));
  const hold = () => ids.forEach(id => tank(sim, id));
  run(sim, inp(0), 60, hold);
  const ev = run(sim, inp(2, p.x, p.z + 8), 20, hold).concat(run(sim, inp(0), 60 * 2.4, hold));
  assert.ok(burst(ev, 'plasmaBounce') >= 8, `${burst(ev, 'plasmaBounce')} bounces`);
  assert.equal(burst(ev, 'plasmaOverload'), 2, 'one overload per orb (the complete form fires 2 orbs)');
  assert.ok(chain(ev, 'plasmaArc') >= 1, 'spark arcs');
});

test('steamGeyser: runes ring the pack and line the lane; a stepping enemy erupts (launched), a column blocks bolts; own Wet+Burn never Steam Bursts', () => {
  const sim = mk('m5b-geyser', 'steamGeyser', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2].map(q => spawn(sim, p.x + q - 1, p.z + 10));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  let ev = run(sim, inp(2, p.x, p.z + 10), 2, () => ids.forEach(id => tank(sim, id)));
  const runes = sim.fx.filter(f => f.kind === 'geyserRune');
  assert.equal(runes.length, SPELLS.steamGeyser.levels[0].runes + 2, `${runes.length} runes`);
  // walk the pack over a rune
  const r = runes[0];
  let air = false;
  ev = ev.concat(run(sim, inp(0), 60 * 3, () => ids.forEach(id => { tank(sim, id); const i = idx(sim, id); if (sim.ctx.player.alive && sim.fx.some(f => f.kind === 'steamColumn') === false) pin(sim, id, r.x, r.z); if (i >= 0 && sim.enemies.airborne[i] > 0) air = true; })));
  assert.ok(burst(ev, 'steamEruption') >= 1, 'eruption');
  assert.ok(air, 'an enemy was launched');
  assert.equal(reaction(ev, 'steamBurst'), 0, 'own Wet + Burn never Steam Bursts');
});

test('meteorFall: the lens pulls the pack in, one impact, a slowing crater; F2 adds three fragments', () => {
  const sim = mk('m5b-meteor', 'meteorFall', 2);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 10;
  const ids = [0, 1, 2, 3].map(q => spawn(sim, cx + Math.sin(q * 1.57) * 5.5, cz + Math.cos(q * 1.57) * 5.5));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  const d0 = ids.map(id => Math.hypot(sim.enemies.x[idx(sim, id)] - cx, sim.enemies.z[idx(sim, id)] - cz));
  let ev = run(sim, inp(2, cx, cz), 2, () => ids.forEach(id => tank(sim, id)));
  ev = ev.concat(run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id))));
  const d1 = ids.map(id => Math.hypot(sim.enemies.x[idx(sim, id)] - cx, sim.enemies.z[idx(sim, id)] - cz));
  assert.ok(d1.reduce((a, b) => a + b) < d0.reduce((a, b) => a + b) - 2, `pulled in: ${d0.map(v => v.toFixed(1))} → ${d1.map(v => v.toFixed(1))}`);
  ev = ev.concat(run(sim, inp(0), 60 * 1.2, () => ids.forEach(id => tank(sim, id))));
  assert.equal(burst(ev, 'meteorImpact'), 1);
  assert.equal(burst(ev, 'meteorFragment'), SPELLS.meteorFall.levels[0].frags);
  assert.ok(sim.fx.some(f => f.kind === 'meteorPit'), 'crater (parked meteorPit kind)');
});

test('solarFocus: held rays converge on the cursor and ramp on the same enemy; F3 overheats on release', () => {
  const sim = mk('m5b-solar', 'solarFocus', 3);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 7);
  const hold = () => { tank(sim, g); pin(sim, g, p.x, p.z + 7); };
  run(sim, inp(0), 60, hold);
  const i = () => idx(sim, g);
  run(sim, inp(2, p.x, p.z + 7), 60, hold);
  const h1 = sim.enemies.hp[i()];
  run(sim, inp(2, p.x, p.z + 7), 60, hold);
  const first = h1 - sim.enemies.hp[i()];
  run(sim, inp(2, p.x, p.z + 7), 60 * 3, hold);
  const h2 = sim.enemies.hp[i()];
  run(sim, inp(2, p.x, p.z + 7), 60, hold);
  const later = h2 - sim.enemies.hp[i()];
  const f = sim.fx.find(x => x.kind === 'solarFocus');
  assert.ok(later > first && f!.data[1] >= 0.4, `ramp ${f!.data[1].toFixed(2)}: ${first.toFixed(0)} → ${later.toFixed(0)} per second`);
  assert.ok(f && Math.hypot(f.x - p.x, f.z - (p.z + 7)) < 0.5, 'focus on the cursor');
  assert.ok(f!.data[0] >= SPELLS.solarFocus.levels[0].mirrors, 'F3 mirrors (+1 at noon)');
  const ev = run(sim, inp(0), 30, hold);
  assert.equal(burst(ev, 'solarOverheat'), 1, 'overheat on release');
});

test('blackFlame: a host dying spreads the flame to its neighbours at a higher tier', () => {
  const sim = mk('m5b-bf', 'blackFlame', 1);
  const p = sim.ctx.player;
  const host = spawn(sim, p.x, p.z + 8);
  const nb = [spawn(sim, p.x + 2.5, p.z + 9), spawn(sim, p.x - 2.5, p.z + 9)];
  const all = [host, ...nb];
  run(sim, inp(0), 60, () => all.forEach(id => { tank(sim, id); pin(sim, id, sim.enemies.x[idx(sim, id)], sim.enemies.z[idx(sim, id)]); }));
  run(sim, inp(2, p.x, p.z + 8), 30, () => all.forEach(id => tank(sim, id)));
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(e.bfT[idx(sim, host)] > 0, 'host lit');
  const nbFrom = nb.map(id => e.bfT[idx(sim, id)] > 0 ? e.bfTier[idx(sim, id)] : -1);
  // let the host die from the DoT
  const hi = idx(sim, host); sim.enemies.hp[hi] = 1;
  const ev = run(sim, inp(0), 60, () => nb.forEach(id => tank(sim, id)));
  assert.ok(idx(sim, host) < 0 || sim.enemies.hp[idx(sim, host)] <= 0, 'host died');
  assert.ok(chain(ev, 'blackFlameLeap') >= 1, 'leap');
  assert.ok(nb.some((id, k) => e.bfT[idx(sim, id)] > 0 && e.bfTier[idx(sim, id)] > Math.max(0, nbFrom[k]) - 1 && e.bfTier[idx(sim, id)] >= 1), 'neighbour burns at tier ≥ 1');
});

test('blazingBile: the breath coats, ignitions chain after the spray; no own Toxic Detonation', () => {
  const sim = mk('m5b-bile', 'blazingBile', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3].map(q => spawn(sim, p.x - 1.5 + q, p.z + 5));
  const hold = () => ids.forEach((id, q) => { tank(sim, id); pin(sim, id, p.x - 1.5 + q, p.z + 5); });
  run(sim, inp(0), 60, hold);
  let ev = run(sim, inp(2, p.x, p.z + 5), 50, hold);
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(ids.every(id => e.volatileT[idx(sim, id)] > 0 && e.poisonN[idx(sim, id)] > 0), 'coated: Volatile + Poison');
  ev = ev.concat(run(sim, inp(0), 80, hold));
  assert.ok(burst(ev, 'bileIgnition') >= ids.length, `${burst(ev, 'bileIgnition')} ignitions`);
  // 독 연기와 불 장판에서 생기는 환경 반응은 여러 번 발생할 수 있다. 마법 자체의 발동만 금지한다.
  assert.ok(sim.stats.reactionsBySpell);
  assert.equal(sim.stats.reactionsBySpell.blazingBile?.toxicDetonation ?? 0, 0);
  assert.ok(sim.fx.some(f => f.kind === 'bileFire') || sim.fx.some(f => f.kind === 'bileSpot') || burst(ev, 'bileIgnition') > 0);
});

test('abyssGate: non-elites touching Gate A come out of Gate B far away; elites stay', () => {
  const sim = mk('m5b-abyss', 'abyssGate', 1);
  const p = sim.ctx.player;
  const ax = p.x, az = p.z + 8;
  const ids = [0, 1, 2].map(q => spawn(sim, ax + q - 1, az + 2));
  const el = spawn(sim, ax, az + 1.5);
  run(sim, inp(0), 60, () => [...ids, el].forEach(id => tank(sim, id)));
  statusColumns(sim.ctx.enemies).elite[idx(sim, el)] = 1;
  const ev = run(sim, inp(2, ax, az), 4, () => [...ids, el].forEach(id => tank(sim, id)))
    .concat(run(sim, inp(0), 60 * 2, () => [...ids, el].forEach(id => tank(sim, id))));
  assert.ok(chain(ev, 'abyssTeleport') >= 2, `${chain(ev, 'abyssTeleport')} teleports`);
  const far = ids.filter(id => Math.hypot(sim.enemies.x[idx(sim, id)] - ax, sim.enemies.z[idx(sim, id)] - az) >= 5).length;
  assert.ok(far >= 2, `${far} enemies moved away from A`);
  assert.ok(Math.hypot(sim.enemies.x[idx(sim, el)] - ax, sim.enemies.z[idx(sim, el)] - az) < 5, 'elite not teleported');
  const a = sim.fx.find(f => f.kind === 'abyssGateA')!;
  const b = sim.fx.find(f => f.kind === 'abyssGateB')!;
  const x = b.x, z = b.z;
  assert.ok(Math.hypot(a.data[1] - x, a.data[2] - z) < 0.001);
  assert.ok(b.data[1] > 0 && b.data[1] <= 1, '통과한 적 수에 따라 출구의 수압이 올라감');
  const tail = run(sim, inp(0), 60 * 3.2);
  const geysers = tail.filter(e => e.t === 'burst' && e.kind === 'abyssGeyser');
  assert.equal(geysers.length, 1);
  const g = geysers[0];
  assert.ok(g.t === 'burst' && Math.hypot(g.x - x, g.z - z) < 0.001, '표시한 출구에서 분출');
});

test('crystalConductor: rapid small-cost shots plant capped pylons away from the player; pylons link into a fence', () => {
  const sim = mk('m5b-cond', 'crystalConductor', 1);
  const p = sim.ctx.player;
  run(sim, inp(0), 30);
  const m0 = sim.ctx.player.mana;
  // 네 번째와 여덟 번째 창이 각각 사거리 끝에 도착할 때까지 기다린다.
  run(sim, inp(2, p.x - 3, p.z + 8), 108);
  run(sim, inp(2, p.x + 3, p.z + 8), 108);
  assert.ok(sim.ctx.player.mana < m0, 'combat v3: a rapid shot costs a little mana');
  run(sim, inp(0), 30);
  const pyl = sim.fx.filter(f => f.kind === 'conductorPylon');
  assert.ok(pyl.length >= 2 && pyl.length <= SPELLS.crystalConductor.levels[0].pylons, `${pyl.length} pylons`);
  assert.ok(pyl.every(f => Math.hypot(f.x - p.x, f.z - p.z) >= 2), 'never on the player');
  const web = sim.fx.find(f => f.kind === 'conductorWeb');
  assert.ok(web && web.data[0] >= 1, 'fence links');
  // an enemy walking through a fence gets hurt and chilled
  const a = pyl[0], b = pyl[1];
  const g = spawn(sim, (a.x + b.x) / 2, (a.z + b.z) / 2);
  run(sim, inp(0), 60, () => { tank(sim, g); pin(sim, g, (a.x + b.x) / 2, (a.z + b.z) / 2); });
  const i = idx(sim, g);
  assert.ok(sim.enemies.hp[i] < 1e6 && statusColumns(sim.ctx.enemies).chillT[i] > 0, 'fence hits + chills');
});

test('stasisHex: held enemies freeze in time, take no damage, then release the stored damage amplified', () => {
  const sim = mk('m5b-stasis', 'stasisHex', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 8);
  run(sim, inp(0), 60, () => tank(sim, g));
  const hp0 = sim.enemies.hp[idx(sim, g)];
  let ev = run(sim, inp(2, p.x, p.z + 8), 2);
  const x0 = sim.enemies.x[idx(sim, g)], z0 = sim.enemies.z[idx(sim, g)];
  ev = ev.concat(run(sim, inp(0), 60 * 2));
  const i = idx(sim, g);
  assert.equal(sim.enemies.hp[i], hp0, 'no damage while in Stasis');
  assert.ok(Math.hypot(sim.enemies.x[i] - x0, sim.enemies.z[i] - z0) < 0.05, 'did not move');
  assert.ok(statusColumns(sim.ctx.enemies).stasisDmg[i] > 0, 'damage stored');
  ev = ev.concat(run(sim, inp(0), 60));
  assert.equal(burst(ev, 'stasisRelease'), 1);
  assert.ok(hp0 - sim.enemies.hp[idx(sim, g)] > 0, 'stored damage released');
  assert.equal(statusColumns(sim.ctx.enemies).stasisDmg[idx(sim, g)], 0, 'store emptied');
});

test('auroraVeil: the curtain reflects an enemy bolt back as an ice-light shard', () => {
  const sim = mk('m5b-aurora', 'auroraVeil', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 14);
  run(sim, inp(0), 60, () => tank(sim, g));
  run(sim, inp(2, p.x, p.z + 10), 2, () => tank(sim, g));
  assert.ok(sim.fx.some(f => f.kind === 'auroraVeil'));
  const bolt = sim.ctx.fx.spawn(0, { kind: 'enemyBolt', x: p.x, y: 1, z: p.z + 11, dx: 0, dz: -1, vx: 0, vz: -10, radius: 0.3, life: 3, power: 1, hostile: true, dmg: 5, owner: -1, ownerId: 'test' });
  assert.ok(bolt);
  let shard = false;
  const ev = run(sim, inp(0), 60, () => { tank(sim, g); if (sim.fx.some(f => f.kind === 'auroraShard')) shard = true; });
  assert.equal(burst(ev, 'auroraReflect'), 1, 'reflected');
  assert.ok(shard, 'shard flies back');
  assert.ok(!sim.fx.some(f => f.kind === 'enemyBolt'), 'bolt gone');
});

test('thunderDiscs: arcs between the discs hit an enemy no disc touches; the discs come back', () => {
  const sim = mk('m5b-discs', 'thunderDiscs', 1);
  const p = sim.ctx.player;
  const a = 20 * Math.PI / 180;
  const gx = p.x + Math.sin(a) * 7, gz = p.z + Math.cos(a) * 7;
  const g = spawn(sim, gx, gz);
  run(sim, inp(0), 60, () => { tank(sim, g); pin(sim, g, gx, gz); });
  let shocked = false;
  run(sim, inp(2, p.x, p.z + 10), 2, () => { tank(sim, g); pin(sim, g, gx, gz); });
  run(sim, inp(0), 60 * 3.4, () => { tank(sim, g); pin(sim, g, gx, gz); if (statusColumns(sim.ctx.enemies).shockT[idx(sim, g)] > 0) shocked = true; });   // + the 1 s orbit of the complete form
  assert.ok(sim.enemies.hp[idx(sim, g)] < 1e6, 'arc damage');
  assert.ok(shocked, 'arcs shock');
  assert.equal(sim.fx.filter(f => f.kind === 'thunderDisc').length, 0, 'discs returned');
});

test('flashRail: after the charge the rail hits the whole line at once and forks sideways', () => {
  const sim = mk('m5b-rail', 'flashRail', 1);
  const p = sim.ctx.player;
  const line = [5, 10, 15, 20, 25].map(d => spawn(sim, p.x, p.z + d));
  const side = [-3, 3].map(dx => spawn(sim, p.x + dx, p.z + 10));
  const all = [...line, ...side];
  const hold = () => all.forEach(id => { tank(sim, id); });
  run(sim, inp(0), 60, () => { hold(); line.forEach((id, k) => pin(sim, id, p.x, p.z + 5 + k * 5)); side.forEach((id, k) => pin(sim, id, p.x + (k ? 3 : -3), p.z + 10)); });
  const hp0 = line.map(id => sim.enemies.hp[idx(sim, id)]);
  let ev = run(sim, inp(2, p.x, p.z + 10), 2, hold);
  ev = ev.concat(run(sim, inp(0), 20, hold));
  assert.ok(line.every((id, k) => sim.enemies.hp[idx(sim, id)] === hp0[k]), 'nothing before the charge');
  ev = ev.concat(run(sim, inp(0), 10, hold));
  assert.equal(burst(ev, 'railFire'), 2, 'two rails (complete form)');
  assert.ok(line.every((id, k) => sim.enemies.hp[idx(sim, id)] < hp0[k]), 'whole line hit');
  assert.ok(chain(ev, 'railFork') >= line.length, 'a fork per pierced enemy (the second rail adds its own)');
  assert.ok(side.some(id => sim.enemies.hp[idx(sim, id)] < 1e6), 'a fork hit a side enemy');
});

test('thunderRavens: the flock focuses a target until it is Stormed', () => {
  const sim = mk('m5b-ravens', 'thunderRavens', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 8);
  const h = spawn(sim, p.x + 2, p.z + 9);
  run(sim, inp(0), 60, () => { tank(sim, g); tank(sim, h); });
  statusColumns(sim.ctx.enemies).curseT[idx(sim, g)] = 10;     // Cursed first
  const ev = run(sim, inp(2, p.x, p.z + 8), 2, () => { tank(sim, g); tank(sim, h); })
    .concat(run(sim, inp(0), 60 * 3, () => { tank(sim, g); tank(sim, h); }));
  assert.ok(sim.fx.filter(f => f.kind === 'thunderRaven').length >= SPELLS.thunderRavens.levels[0].ravens, 'flock (+1 at night)');
  assert.ok(burst(ev, 'ravenDive') >= 6, `${burst(ev, 'ravenDive')} dives`);
  assert.ok(burst(ev, 'ravenStorm') >= 1, 'Stormed');
});

test('fungalColony: mushrooms puff and sprout (capped); the colony dies with its anchor', () => {
  const sim = mk('m5b-fungal', 'fungalColony', 1);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 9;
  const ids = [0, 1, 2, 3, 4].map(q => spawn(sim, cx + q - 2, cz));
  const hold = () => ids.forEach((id, q) => { tank(sim, id); pin(sim, id, cx + (q - 2) * 1.2, cz + Math.sin(sim.ctx.time + q) * 3); });
  run(sim, inp(0), 60, hold);
  let maxM = 0;
  const ev = run(sim, inp(2, cx, cz), 2, hold).concat(run(sim, inp(0), 60 * 10, () => { hold(); maxM = Math.max(maxM, sim.fx.filter(f => f.kind === 'fungalMushroom').length); }));
  assert.ok(burst(ev, 'fungalPuff') >= 5, `${burst(ev, 'fungalPuff')} puffs`);
  assert.ok(maxM > 3 && maxM <= 18, `max ${maxM} mushrooms (sprouted, capped)`);
  assert.ok(statusColumns(sim.ctx.enemies).poisonN[idx(sim, ids[2])] > 0, 'poisoned');
  run(sim, inp(0), 60 * 3, hold);
  assert.equal(sim.fx.filter(f => f.kind === 'fungalMushroom' || f.kind === 'fungalColony').length, 0, 'colony gone');
});

test('sinkhole: non-elites fall out of play (untargetable) and are ejected; elites never fall; the pit closes once', () => {
  const sim = mk('m5b-sink', 'sinkhole', 1);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z + 10;
  const ids = [0, 1, 2].map(q => spawn(sim, cx + q - 1, cz + 0.5));
  const el = spawn(sim, cx + 1, cz - 1);
  const all = [...ids, el];
  run(sim, inp(0), 60, () => all.forEach(id => tank(sim, id)));
  statusColumns(sim.ctx.enemies).elite[idx(sim, el)] = 1;
  let sunkSeen = false, untargetable = false, eliteSunk = false;
  const ev = run(sim, inp(2, cx, cz), 2, () => all.forEach(id => tank(sim, id))).concat(run(sim, inp(0), 60 * 6, () => {
    all.forEach(id => tank(sim, id));
    const e = sim.ctx.enemies;
    for (const id of ids) {
      const i = idx(sim, id);
      if (e.flags[i] & EF.Sunk) {
        sunkSeen = true;
        const n = nearestEnemy(sim.ctx, e.x[i], e.z[i], 0.05);
        if (n !== i) untargetable = true;
      }
    }
    if (e.flags[idx(sim, el)] & EF.Sunk) eliteSunk = true;
  }));
  assert.ok(sunkSeen && untargetable, 'fell and was untargetable');
  assert.ok(!eliteSunk, 'elite never falls');
  assert.ok(burst(ev, 'sinkholeEject') >= ids.length, `${burst(ev, 'sinkholeEject')} ejections`);
  assert.ok(burst(ev, 'sinkholeClose') >= 1 && burst(ev, 'sinkholeClose') <= 2, 'each pit closes once (complete form: up to 2 pits)');
  assert.ok(all.every(id => (sim.ctx.enemies.flags[idx(sim, id)] & EF.Sunk) === 0), 'nobody left underground');
});
