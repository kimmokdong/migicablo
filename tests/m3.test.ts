// Casting model v2 — milestone M3 (2026-12-11): first-tier evolutions for the other seven base spells. Each keeps its
// base cell / mana class / slot (cell checks for all ten in m2.test.ts); one focused test per signature mechanic; caps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { BASE_SPELLS, CAST_PROFILES, EVOLUTIONS, FUSIONS, SPELLS, SPELL_IDS } from '../src/data/spells';
import { BEHAVIOURS } from '../src/sim/spells/behaviours/index';
import { evolveSpell } from '../src/sim/spells/index';
import { killEnemy } from '../src/sim/deaths';
import { statusColumns } from '../src/sim/statuses';

function mk(seed: string, character = 'emberPilgrim', extra: Array<{ id: string; level: number }> = []): Sim {
  return createSim({ seed, characterId: character, difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
/** Spawn `type` at (x,z) and return its id. */
function spawn(sim: Sim, x: number, z: number, type = 'geode'): number {
  sim.dev.spawnEnemy(type, x, z);
  return sim.enemies.id[sim.enemies.count - 1];
}
function idx(sim: Sim, id: number): number { const e = sim.enemies; for (let i = 0; i < e.count; i++) if (e.id[i] === id) return i; return -1; }
function pin(sim: Sim, id: number, x: number, z: number): void { const i = idx(sim, id); if (i >= 0) { sim.enemies.x[i] = x; sim.enemies.z[i] = z; sim.enemies.hp[i] = 1e6; } }
/** Let freshly spawned enemies finish their spawn state. */
function settle(sim: Sim, hold?: () => void): void { run(sim, inp(0), 60, hold); }

test('M3: every base spell has exactly one tier-1 evolution; evolving keeps the slot position and its auto flag', () => {
  const bases = BASE_SPELLS.map(d => d.id);
  for (const b of bases) assert.equal(EVOLUTIONS.filter(e => e.from === b).length, 1, b);
  for (const { from, to } of EVOLUTIONS) {
    const character = from === 'fireball' ? 'frostArchivist' : 'emberPilgrim';
    const starter = character === 'emberPilgrim' ? 'fireball' : 'frostLances';
    const fillers = bases.filter(id => id !== from && id !== starter).slice(0, 2);
    const sim = mk(`m3-slot-${to}`, character, [...fillers.map(id => ({ id, level: 1 })), { id: from, level: 5 }]);
    run(sim, inp(0), 1);
    assert.equal(sim.player.spells[3].id, from);
    assert.equal(sim.player.spells[3].auto, true);
    assert.ok(evolveSpell(sim.ctx, from, to), `${from} → ${to}`);
    run(sim, inp(0), 1);
    const v = sim.player.spells[3];
    assert.equal(v.id, to);
    assert.equal(v.auto, true, `${to} keeps the auto flag`);
    assert.equal(v.input, CAST_PROFILES[from].input);
    assert.equal(v.aim, CAST_PROFILES[from].aim);
  }
});

test('M3: no obtainable path to an unregistered spell', () => {
  const reachable = new Set<string>([...BASE_SPELLS.map(d => d.id), ...EVOLUTIONS.map(e => e.to), ...Object.values(FUSIONS).map(f => f.result)]);
  for (const id of reachable) {
    assert.ok(Object.hasOwn(SPELLS, id), `${id} has a SpellDef`);
    assert.ok(BEHAVIOURS[SPELLS[id].kind], `${id} has a behaviour`);
    assert.ok(CAST_PROFILES[id], `${id} has a cast profile`);
  }
  for (const id of SPELL_IDS) assert.ok(reachable.has(id), `${id} is in SPELLS but cannot be obtained`);
  for (const id of ['thunderstorm', 'absoluteZero', 'supernova', 'eternalGlacier']) assert.equal(Object.hasOwn(SPELLS, id), false, id);
});

test('greatTsunami: the wall reaches its end and a backwash runs back toward the caster', () => {
  const sim = mk('m3-tsunami', 'emberPilgrim', [{ id: 'greatTsunami', level: 1 }]);
  const p = sim.ctx.player;
  settle(sim);
  let back = null as null | { dx: number; dz: number };
  let primaryDz = 0;
  let crashes = 0;
  const fronts = new Set<number>(), returns = new Set<number>();
  for (let k = 0; k < 60 * 4; k++) {
    const ev = run(sim, inp(k === 0 ? 2 : 0, p.x, p.z + 20), 1);
    crashes += ev.filter(e => e.t === 'burst' && e.kind === 'tsunamiBreak').length;
    for (const f of sim.fx) {
      if (f.kind !== 'tidalWave' || f.spellId !== 'greatTsunami') continue;
      if (f.data[2] === 0) { primaryDz = f.dz; fronts.add(f.id); }
      if (f.data[2] === 2) { back = { dx: f.dx, dz: f.dz }; returns.add(f.id); }
    }
  }
  assert.ok(back, 'backwash spawned');
  assert.ok(primaryDz > 0.9 && back.dz < -0.9, `backwash travels back (${primaryDz} / ${back.dz})`);
  assert.deepEqual([fronts.size, crashes, returns.size], [1, 1, 1], '물벽, 붕괴, 역류가 한 번씩 일어남');
  assert.ok(sim.fx.some(f => f.kind === 'puddle'), 'puddles in the wake');
});

test('plagueSpores: clouds spore enemies; a spored death bursts into a cloud; burst clouds are capped', () => {
  const sim = mk('m3-spores', 'emberPilgrim', [{ id: 'plagueSpores', level: 1 }]);
  const p = sim.ctx.player;
  const ids: number[] = [];
  for (let k = 0; k < 10; k++) ids.push(spawn(sim, p.x + (k % 5) * 0.6 - 1.2, p.z + Math.floor(k / 5) * 0.6 - 0.3));
  const hold = () => ids.forEach((id, k) => pin(sim, id, p.x + (k % 5) * 0.6 - 1.2, p.z + Math.floor(k / 5) * 0.6 - 0.3));
  settle(sim, hold);
  const events = run(sim, inp(2), 60, hold);
  const drift = events.find(e => e.t === 'chain' && e.kind === 'sporeDrift');
  assert.ok(drift?.t === 'chain' && drift.points.length >= 6 && drift.points.length <= 18);
  assert.equal(drift.points.length % 3, 0);
  const c = statusColumns(sim.ctx.enemies);
  const spored = ids.filter(id => c.sporeT[idx(sim, id)] > sim.time);
  assert.ok(spored.length >= 5, `spored ${spored.length}`);
  const ev: SimEvent[] = [];
  for (const id of spored) { killEnemy(sim.ctx, idx(sim, id), null, { noDrop: true }); ev.push(...sim.drainEvents()); }
  const bursts = ev.filter(e => e.t === 'burst' && e.kind === 'sporeBurst').length;
  const cap = SPELLS.plagueSpores.levels[0].burstCap;
  assert.ok(bursts >= 1, 'a spored death bursts');
  assert.ok(bursts <= cap, `bursts ${bursts} ≤ cap ${cap}`);
  const clouds = sim.ctx.fx.active.filter(f => f.alive && f.spellId === 'plagueSpores' && f.beh === 'miasmaCloud' && f.n[6] === 1);
  assert.ok(clouds.length >= 1 && clouds.length <= cap, `burst clouds ${clouds.length}`);
  assert.ok(sim.ctx.env.objs.some(o => o.alive && o.kind === 'poisonCloud'), 'burst clouds are poison-cloud world objects (fire can ignite them)');
});

test('감염된 적의 사망 지점에서 이웃에게 포자가 날아가고 새 구름이 실제로 감염시킨다', () => {
  const sim = mk('spore-relay', 'emberPilgrim', [{ id: 'plagueSpores', level: 1 }]);
  const { x, z } = sim.ctx.player;
  const src = spawn(sim, x, z + 7), dst = spawn(sim, x + 1.5, z + 7);
  settle(sim, () => { pin(sim, src, x, z+7); pin(sim, dst, x+1.5, z+7); });
  const e = statusColumns(sim.ctx.enemies);
  e.sporeT[idx(sim, src)] = sim.time + 1;
  killEnemy(sim.ctx, idx(sim, src), null, { noDrop: true });
  const events = run(sim, inp(0), 42, () => pin(sim, dst, x+1.5, z+7));
  const flights = events.filter(ev => ev.t === 'chain' && ev.kind === 'sporeDrift');
  assert.equal(flights.length, 1, '한 구름에서 갱신마다 궤적을 중복 생성하지 않는다');
  const drift = flights[0];
  assert.ok(drift.t === 'chain');
  assert.ok(Math.abs(drift.points[0] - x) < 0.1 && Math.abs(drift.points[3] - x - 1.5) < 0.1);
  assert.ok(e.sporeT[idx(sim, dst)] > sim.time);
});

test('역병 포자로 진화해도 자취 구름의 맥동과 만료 폭발이 유지된다', () => {
  const sim = mk('m3-spore-pulse', 'emberPilgrim', [{ id: 'plagueSpores', level: 1 }]);
  const events = run(sim, inp(2), 60 * 6);
  for (const kind of ['miasmaPulse', 'miasmaBurst']) {
    assert.ok(events.some(e => e.t === 'burst' && e.kind === kind), kind);
  }
});

test('eyeOfStorm: the storm grows and throws blades outward', () => {
  const sim = mk('m3-eye', 'emberPilgrim', [{ id: 'eyeOfStorm', level: 1 }]);
  run(sim, inp(2), 20);
  const storm = sim.fx.find(f => f.kind === 'galeStorm' && f.spellId === 'eyeOfStorm');
  assert.ok(storm, 'storm alive');
  const r0 = storm.radius;
  let blades = 0;
  for (let k = 0; k < 60 * 3; k++) { run(sim, inp(0), 1); blades = Math.max(blades, sim.fx.filter(f => f.kind === 'stormBlade').length); }
  const r1 = sim.fx.find(f => f.kind === 'galeStorm' && f.spellId === 'eyeOfStorm')?.radius ?? 0;
  assert.ok(r1 > r0 * 1.1, `storm grows ${r0} → ${r1}`);
  assert.ok(blades >= 6, `thrown blades ${blades}`);
});

test('대지 송곳 5레벨은 네 번째 시전에만 조준점을 중심으로 십자 4방향에 송곳이 솟는다', () => {
  const sim = mk('m3-spire-cross', 'emberPilgrim', [{ id: 'stoneSpires', level: 5 }]);
  settle(sim);
  const { x, z } = sim.ctx.player, cz = z + 6;
  for (let cast = 1; cast <= 5; cast++) {
    sim.ctx.player.mana = 1e4;
    run(sim, inp(2, x, cz), 1);
    const spires = sim.fx.filter(f => f.kind === 'stoneSpire');
    assert.equal(spires.length, cast === 4 ? 29 : 9, `시전 ${cast}회`);
    if (cast === 4) {
      const outer = spires.filter(f => Math.hypot(f.x - x, f.z - cz) > 5);
      for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const arm = outer.filter(f => Math.abs(f.dx - dx) < 0.001 && Math.abs(f.dz - dz) < 0.001);
        assert.equal(arm.length, 5);
      }
    }
    run(sim, inp(0), 95);
  }
});

test('tectonicShift: centre + fault line from the aim point; rubble at the line ends, capped at 6', () => {
  const sim = mk('m3-tect', 'emberPilgrim', [{ id: 'tectonicShift', level: 1 }]);
  const p = sim.ctx.player;
  run(sim, inp(2, p.x, p.z + 8), 25);
  const spires = sim.fx.filter(f => f.kind === 'stoneSpire' && f.spellId === 'tectonicShift');
  assert.ok(spires.length >= 7, `centre + line spires ${spires.length}`);
  // the fault line runs along the aim direction through the aim point (x ≈ player x); the complete form adds a ring and
  // a cross line (2026-12-12), so only part of the spires are on it
  assert.ok(spires.filter(f => Math.abs(f.x - p.x) < 0.5).length >= 5, 'a line along the aim');
  run(sim, inp(0), 60);
  const rubble = () => sim.ctx.env.objs.filter(o => o.alive && o.dynamic && o.kind === 'rubble').length;
  assert.ok(rubble() >= 2, `the line ends leave rubble (${rubble()})`);
  sim.ctx.player.mana = 1e4; sim.ctx.mods.manaRegen = 1e4;
  for (let k = 0; k < 6; k++) run(sim, inp(2, p.x + (k % 2 ? 4 : -4), p.z + 6 + k), 70);
  assert.equal(rubble(), 6, 'rubble cap');
});
test('지각 변동은 매 네 번째 시전에만 대각선 단층이 뻗고, 겹친 송곳은 본진과 여진에 한 번씩만 맞는다', () => {
  const sim = mk('m3-tect-star', 'emberPilgrim', [{ id: 'tectonicShift', level: 1 }]);
  const { x, z } = sim.ctx.player, cz = z + 6;
  const outer = spawn(sim, x + 7, cz + 7), inner = spawn(sim, x + 3.1, cz);
  const hold = () => { pin(sim, outer, x + 7, cz + 7); pin(sim, inner, x + 3.1, cz); };
  settle(sim, hold);
  for (let cast = 1; cast <= 5; cast++) {
    sim.ctx.player.mana = 1e4;
    const ev = run(sim, inp(2, x, cz), 1, hold);
    const tel = sim.fx.find(f => f.kind === 'spireTelegraph');
    assert.ok(tel);
    assert.equal(tel.data[2], cast === 4 ? 8 : 4);
    if (cast === 4) assert.ok(tel.data[10] > 10.2, '기본 5레벨보다 긴 대각선');
    ev.push(...run(sim, inp(0), 118, hold));
    const hits = (id: number) => ev.filter(e => e.t === 'hit' && e.enemy === id && e.element === 'earth').length;
    assert.equal(hits(inner), 2);
    assert.equal(hits(outer), cast === 4 ? 2 : 0);
  }
});

test('sanctumPrisms: the held beam splits at a prism into 3 (Lv3: 5) beams; purge kept', () => {
  for (const [lv, n] of [[1, 5]] as const) {   // one complete form (2026-12-12): 5 beams
    const sim = mk(`m3-prism-${lv}`, 'emberPilgrim', [{ id: 'sanctumPrisms', level: lv }]);
    const p = sim.ctx.player;
    const id = spawn(sim, p.x, p.z + 8);
    settle(sim, () => pin(sim, id, p.x, p.z + 8));
    const ev = run(sim, inp(2, p.x, p.z + 8), 40, () => pin(sim, id, p.x, p.z + 8));
    const beams = sim.fx.filter(f => f.kind === 'prismRay' && f.spellId === 'sanctumPrisms' && f.phase === 1);
    assert.equal(beams.length, n, `Lv${lv} beams`);
    assert.ok(sim.fx.some(f => f.kind === 'sanctumPrism'), 'prism node');
    const pp = SPELLS.sanctumPrisms.levels[lv - 1].prismAt;
    assert.ok(beams.every(b => Math.abs(Math.hypot(b.x - p.x, b.z - p.z) - pp) < 0.3), 'beams start at the prism');
    assert.ok(ev.some(e => e.t === 'hit' && (e as { spellId?: string }).spellId === 'sanctumPrisms') || (sim.ctx.stats.damageBySpell.sanctumPrisms ?? 0) > 0, 'it hits');
    assert.ok(sim.player.spells[1].manaPerSec! > 0, 'channel: mana per second');
  }
});

test('voidVeil: enemies in the held field are blinded (stop chasing); deaths inside raise capped shades', () => {
  const sim = mk('m3-veil', 'emberPilgrim', [{ id: 'voidVeil', level: 1 }]);
  const p = sim.ctx.player;
  const ids: number[] = [];
  for (let k = 0; k < 8; k++) ids.push(spawn(sim, p.x + (k % 4) - 1.5, p.z + 8 + Math.floor(k / 4)));
  const hold = () => ids.forEach((id, k) => { const i = idx(sim, id); if (i >= 0) { sim.enemies.hp[i] = 1e6; if (k > 0) { sim.enemies.x[i] = p.x + (k % 4) - 1.5; sim.enemies.z[i] = p.z + 8 + Math.floor(k / 4); } } });
  settle(sim, hold);
  run(sim, inp(2, p.x, p.z + 8.5), 40, hold);
  const c = statusColumns(sim.ctx.enemies);
  const i0 = idx(sim, ids[0]);
  assert.ok(c.blindT[i0] > sim.time, 'blinded inside the field');
  // a blinded enemy does not head for the player (the non-pinned enemy 0 is free to move)
  const z0 = sim.enemies.z[i0];
  run(sim, inp(2, p.x, p.z + 8.5), 30, hold);
  const toward = z0 - sim.enemies.z[idx(sim, ids[0])];
  assert.ok(toward < 0.8, `blinded enemy moved ${toward} m toward the player in 0.5 s`);
  const ev: SimEvent[] = [];
  for (const id of ids.slice(1)) { killEnemy(sim.ctx, idx(sim, id), null, { noDrop: true }); ev.push(...sim.drainEvents()); }
  const shades = sim.fx.filter(f => f.kind === 'voidShade').length;
  assert.ok(shades >= 1, 'shades rise');
  assert.ok(shades <= SPELLS.voidVeil.levels[0].shades, `shade cap (${shades})`);
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'shadeRise'));
});

test('singularity: orbiting debris while it pulls; Lv3 flings it outward at the implosion', () => {
  const sim = mk('m3-sing', 'emberPilgrim', [{ id: 'singularity', level: 3 }]);
  const p = sim.ctx.player;
  run(sim, inp(2, p.x, p.z + 8), 60);
  const orbit = sim.ctx.fx.active.filter(f => f.alive && f.beh === 'orbitDebris');
  assert.equal(orbit.length, SPELLS.singularity.levels[0].orbit, 'orbiting debris');
  const well = sim.fx.find(f => f.kind === 'gravityWell' && f.spellId === 'singularity');
  assert.ok(well && orbit.every(o => Math.abs(Math.hypot(o.x - well.x, o.z - well.z) - o.data[1]) < 0.2), 'on the orbit');
  let flung = 0;
  let implode = false;
  for (let k = 0; k < 60 * 4 && !flung; k++) {
    const ev = run(sim, inp(0), 1);
    if (ev.some(e => e.t === 'burst' && e.kind === 'gravityImplode')) implode = true;
    flung = sim.ctx.fx.active.filter(f => f.alive && f.spellId === 'singularity' && f.beh === 'debrisShard').length;
  }
  assert.ok(implode, 'implosion');
  assert.ok(flung >= 1, 'debris flung outward');
});
