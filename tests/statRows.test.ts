// Stat preview (2026-12-11, docs/FX_CONTRACT.md §9.3): the rows the level-up cards show must equal what the sim really
// does. Real casts are compared with the effective rows (projectile count, entity radius / life, hit damage, channel
// drain) with and without a modifier; card previews are compared with the state after actually choosing the card; the
// queries must never change the sim (state hash and RNG compared with a run that never calls them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim, simHash, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { HitFlag, type InputState, type SimEvent, type SpellStats, type StatRow } from '../src/sim/api';
import { ENEMY_TYPES } from '../src/data/enemies';
import { ELEMENT_IDS } from '../src/data/elements';
import { COMBAT } from '../src/data/reactions';
import { grantPassive, grantRelic } from '../src/sim/mods';
import { levelUpSpell } from '../src/sim/spells/index';
import { generateScaling, SCALING_FILE } from '../tools/sim/genSpellScaling';

function mk(seed: string, spells: Array<{ id: string; level: number }>): Sim {
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: spells } });
  (sim.ctx.env as { weather: string }).weather = 'clear';   // rows do not model per-spell weather terms (§9.3)
  return sim;
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { sim.step(input); ev.push(...sim.drainEvents()); }
  return ev;
}
const slotOf = (sim: Sim, id: string) => sim.ctx.spells.slots.findIndex(s => s.id === id);
const val = (s: SpellStats | null, key: string) => { const r = s?.rows.find(x => x.key === key); assert.ok(r, `row ${key}`); return r.value; };
const alive = (sim: Sim, kind: string) => sim.ctx.fx.active.filter(f => f.alive && f.kind === kind);
/** An enemy type that takes every element of `els` at ×1, has no armor and walks (no floating / ground-only penalty). */
function neutralType(els: string[]): string {
  const t = ENEMY_TYPES.find(d => !d.floating && !d.armor && d.family !== 'calamity' && !d.params?.shield && els.every(el => (d.elementMul as Record<string, number | undefined>)[el] === undefined));
  assert.ok(t, `a neutral enemy for ${els}`);
  return t.id;
}

test('scaling table is generated from the behaviour sources and up to date', () => {
  const norm = (s: string) => s.replace(/\r\n/g, '\n');
  assert.equal(norm(readFileSync(SCALING_FILE, 'utf8')), norm(generateScaling()), 'run: npx tsx tools/sim/genSpellScaling.ts');
});

test('대해일·독전류·역병의 홍수는 거리, 피해 배율, 중첩, 시간을 구분한다', () => {
  const sim = mk('spell-units', []);
  const stat = (id: string, key: string) => sim.spellStats!(id, 1)!.rows.find(r => r.key === key);
  assert.equal(stat('tidalWave', 'backwash'), undefined);
  assert.equal(stat('greatTsunami', 'backwash')?.unit, 'm');
  assert.equal(stat('greatTsunami', 'backDmg')?.unit, 'x');
  assert.equal(stat('toxicCurrent', 'chargeStacks')?.kind, 'count');
  assert.equal(stat('toxicCurrent', 'overload')?.unit, 's');
  assert.equal(stat('toxicCurrent', 'perStack')?.unit, '%');
  assert.equal(stat('toxicCurrent', 'perStack')?.value, 0.16);
  assert.equal(stat('plagueFlood', 'residue')?.unit, 's');
  assert.equal(stat('plagueFlood', 'deathCells')?.kind, 'count');
});

test('projectile (fireball): count and radius rows equal the fireballs a cast spawns, without and with modifiers', () => {
  for (const extra of [false, true]) {
    const sim = mk('st-fb', [{ id: 'fireball', level: 3 }]);
    if (extra) { grantRelic(sim.ctx, 'hollowScepter'); grantPassive(sim.ctx, 'expansion'); grantPassive(sim.ctx, 'multicast'); grantPassive(sim.ctx, 'multicast'); }
    const st = sim.spellStats!('fireball')!;
    const count = st.rows.find(r => r.key === 'count')!;
    if (extra) {
      assert.equal(count.value, count.base + 2, 'relic +1 and multicast Lv2 +1');
      assert.deepEqual(count.mods.map(m => `${m.source}:${m.id}`).sort(), ['passive:multicast', 'relic:hollowScepter']);
    } else assert.equal(count.value, count.base);
    run(sim, inp(0), 20);
    const p = sim.ctx.player;
    run(sim, inp(1 << slotOf(sim, 'fireball'), p.x, p.z + 10), 1);
    const balls = alive(sim, 'fireball');
    assert.equal(balls.length, count.value, `fireballs spawned (${extra ? 'with' : 'without'} mods)`);
    for (const b of balls) assert.ok(Math.abs(b.radius - val(st, 'radius')) < 1e-6, `radius ${b.radius} vs row ${val(st, 'radius')}`);
  }
});

test('zone (gravityWell): radius, count and life rows equal the wells a cast opens, without and with modifiers', () => {
  const lifeRow: number[] = [], lifeFx: number[] = [];
  for (const extra of [false, true]) {
    const sim = mk('st-gw', [{ id: 'gravityWell', level: 3 }]);
    if (extra) { grantPassive(sim.ctx, 'expansion'); grantPassive(sim.ctx, 'persistence'); grantRelic(sim.ctx, 'hollowScepter'); }
    const st = sim.spellStats!('gravityWell')!;
    if (extra) assert.ok(val(st, 'radius') > st.rows.find(r => r.key === 'radius')!.base, 'area applies');
    run(sim, inp(0), 20);
    const p = sim.ctx.player;
    run(sim, inp(1 << slotOf(sim, 'gravityWell'), p.x, p.z + 8), 1);
    const wells = alive(sim, 'gravityWell');
    assert.equal(wells.length, val(st, 'count'));
    for (const w of wells) assert.ok(Math.abs(w.radius - val(st, 'radius')) < 1e-6, `radius ${w.radius} vs ${val(st, 'radius')}`);
    lifeRow.push(val(st, 'life')); lifeFx.push(wells[0].life);
  }
  // the entity also lives through its throw and implosion tail (fixed): the pull time is what `life` scales
  assert.ok(Math.abs((lifeFx[1] - lifeFx[0]) - (lifeRow[1] - lifeRow[0])) < 1e-6, `life +${lifeFx[1] - lifeFx[0]} vs row +${lifeRow[1] - lifeRow[0]}`);
  assert.ok(lifeRow[1] > lifeRow[0], 'duration applies');
});

test('channel (blazingBile): reach row equals the breath, manaPerSec equals the measured drain', () => {
  for (const extra of [false, true]) {
    const sim = mk('st-bile', [{ id: 'blazingBile', level: 1 }]);
    if (extra) grantPassive(sim.ctx, 'expansion');
    const st = sim.spellStats!('blazingBile')!;
    assert.equal(st.input, 'channel');
    assert.ok(!st.rows.some(r => r.key === 'cooldown'), 'a channel has no cooldown row');
    run(sim, inp(0), 20);
    const p = sim.ctx.player;
    const bit = 1 << slotOf(sim, 'blazingBile');
    run(sim, inp(bit, p.x, p.z + 6), 2);
    const breath = alive(sim, 'bileBreath');
    assert.equal(breath.length, 1);
    assert.ok(Math.abs(breath[0].radius - val(st, 'reach')) < 1e-6, `reach ${breath[0].radius} vs ${val(st, 'reach')}`);
    const m0 = p.mana;
    run(sim, inp(bit, p.x, p.z + 6), 60);
    const drop = m0 - p.mana, expect = (val(st, 'manaPerSec') - p.manaRegen) * 60 / 60;
    assert.ok(Math.abs(drop - expect) < 0.05, `mana drop ${drop.toFixed(3)} vs (drain − regen) ${expect.toFixed(3)}`);
  }
});

test('fusion damage (telluricSurge): a hit on a neutral target deals the dmg row (crit aside), without and with damage mods', () => {
  for (const extra of [false, true]) {
    const sim = mk('st-tell', [{ id: 'telluricSurge', level: 1 }]);
    if (extra) { grantPassive(sim.ctx, 'amplifier'); grantPassive(sim.ctx, 'amplifier'); grantRelic(sim.ctx, 'fusionConvergence'); }
    const st = sim.spellStats!('telluricSurge')!;
    const dmg = st.rows.find(r => r.key === 'dmg')!;
    if (extra) {
      assert.ok(dmg.value > dmg.base * 1.3, `${dmg.value} > ${dmg.base} × 1.3`);
      assert.deepEqual(dmg.mods.filter(m => m.source !== 'spell').map(m => `${m.source}:${m.id}`), ['passive:amplifier', 'relic:fusionConvergence']);
    }
    const p = sim.ctx.player;
    sim.dev.spawnEnemy(neutralType(['lightning', 'earth']), p.x, p.z + 5);
    const id = sim.enemies.id[sim.enemies.count - 1];
    run(sim, inp(0), 40);
    const i = [...sim.enemies.id.subarray(0, sim.enemies.count)].indexOf(id);
    sim.enemies.x[i] = p.x; sim.enemies.z[i] = p.z + 5;
    const ev = run(sim, inp(1 << slotOf(sim, 'telluricSurge'), p.x, p.z + 8), 20);
    const hit = ev.find(e => e.t === 'hit' && e.enemy === id) as { amount: number; flags: number } | undefined;
    assert.ok(hit, 'the head hit the enemy');
    const crit = COMBAT.critMul + sim.ctx.mods.critMul;
    const expect = (hit.flags & HitFlag.Crit) ? dmg.value * crit : dmg.value;
    assert.ok(Math.abs(hit.amount - expect) < 1e-3, `hit ${hit.amount} vs row ${expect}`);
  }
});

test('level table: every level has rows, Lv1 has no changes, later levels list what they change', () => {
  const sim = mk('st-tab', []);
  const t = sim.spellLevelTable!('fireball')!;
  assert.equal(t.levels.length, t.maxLevel);
  assert.deepEqual(t.levels[0].changed, []);
  assert.ok(t.levels.slice(1).every(l => l.changed.length > 0));
  assert.ok(t.levels.every(l => l.stats.lines.length > 0 && l.stats.rows.some(r => r.key === 'dmg')));
  assert.equal(t.ownedLevel, 1);
});

// ---- card previews vs the real result
function rowValues(rows: StatRow[]): Record<string, number> { return Object.fromEntries(rows.map(r => [r.key, r.value])); }
function statsValues(s: SpellStats | null | undefined): Record<string, number> { return s ? rowValues(s.rows) : {}; }

function previewMatches(label: string, makeSim: () => Sim, reason: 'levelUp' | 'chest' | 'crucible'): void {
  const probe = makeSim();
  probe.dev.forceOffer(reason);
  const keys = probe.pendingOffer?.cards.map(c => c.key) ?? [];
  assert.ok(keys.length > 0, `${label}: offer opened`);
  for (const key of keys) {
    const sim = makeSim();
    sim.dev.forceOffer(reason);
    const card = sim.pendingOffer!.cards.find(c => c.key === key)!;
    const pv = sim.previewCard!(key);
    assert.ok(pv, `${label} ${key}: preview`);
    sim.chooseOffer(key);
    if (pv.spell) {
      assert.deepEqual(statsValues(pv.spell.after), statsValues(sim.spellStats!(pv.spell.id)), `${label} ${key}: spell after`);
      for (const c of pv.consumed ?? []) assert.ok(!sim.ctx.spells.slots.some(s => s.id === c.id), `${label} ${key}: ${c.id} consumed`);
    }
    if (pv.player) {
      assert.deepEqual(rowValues(pv.player.after), rowValues(sim.playerStats!()), `${label} ${key}: player after`);
      for (const a of pv.affected ?? []) assert.deepEqual(statsValues(a.after), statsValues(sim.spellStats!(a.id)), `${label} ${key}: ${a.id} after`);
      if (card.kind !== 'special') assert.ok(pv.player.changed.length > 0 || (pv.affected?.length ?? 0) > 0 || card.id === 'autoCast', `${label} ${key}: something changes`);
    }
  }
}

test('card preview: level-up cards (spells, passives) — after equals the state after choosing', () => {
  previewMatches('levelUp', () => mk('st-offer', [{ id: 'frostLances', level: 2 }]), 'levelUp');
  previewMatches('levelUp2', () => {
    const s = mk('st-offer2', [{ id: 'chainLightning', level: 1 }]);
    grantPassive(s.ctx, 'multicast'); grantPassive(s.ctx, 'expansion');
    return s;
  }, 'levelUp');
});

test('card preview: a spell-level card (any OfferCard object) — before = the owned level, after = the level after choosing', () => {
  const sim = mk('st-lvl', [{ id: 'frostLances', level: 2 }]);
  grantPassive(sim.ctx, 'multicast'); grantPassive(sim.ctx, 'multicast');
  const card = { key: 'spellLevel:frostLances', kind: 'spellLevel' as const, id: 'frostLances', elements: ['ice' as const], fromLevel: 2, toLevel: 3, rarity: 0 as const, lines: [] };
  const pv = sim.previewCard!(card)!;
  assert.deepEqual(statsValues(pv.spell!.before), statsValues(sim.spellStats!('frostLances')));
  levelUpSpell(sim.ctx, 'frostLances');
  assert.deepEqual(statsValues(pv.spell!.after), statsValues(sim.spellStats!('frostLances')));
  assert.equal(pv.spell!.after.level, 3);
});

test('card preview: relic cards — after equals the state after choosing (player rows and affected spells)', () => {
  previewMatches('chest', () => mk('st-chest', [{ id: 'gravityWell', level: 2 }]), 'chest');
  previewMatches('chest2', () => mk('st-chest2', [{ id: 'galeBlades', level: 4 }]), 'chest');
});

test('card preview: fusion / evolution cards — result rows, consumed spells, rapid loss', () => {
  const make = () => {
    const s = mk('st-fuse', [{ id: 'fireball', level: 5 }, { id: 'frostLances', level: 5 }]);
    s.ctx.offers.pool = [...ELEMENT_IDS];   // the run's element pool may lack ice: allow every recipe here
    return s;
  };
  const probe = make();
  probe.dev.forceOffer('crucible');
  const fuse = probe.pendingOffer?.cards.find(c => c.kind === 'fuse');
  assert.ok(fuse, 'a fuse card');
  const pv = probe.previewCard!(fuse.key)!;
  assert.equal(pv.consumed?.length, 2);
  assert.equal(pv.freesSlot, true);
  assert.equal(pv.losesRapid, true, 'frostLances is the rapid parent');
  previewMatches('crucible', make, 'crucible');
});

test('queries never change the sim: same hash and RNG with and without calling them every step', () => {
  const play = (query: boolean): string => {
    const sim = createSim({ seed: 'st-det', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('st-det') });
    for (let k = 0; k < 60 * 40; k++) {
      if (query && k % 7 === 0) {
        for (const s of sim.ctx.spells.slots) { sim.spellStats!(s.id); sim.spellLevelTable!(s.id); }
        sim.playerStats!(); sim.runRecord!();
      }
      sim.step({ moveX: Math.sin(k / 90), moveZ: Math.cos(k / 70), dash: false, ultimate: false, interact: false });
      while (sim.pendingOffer) {
        if (query) for (const c of sim.pendingOffer.cards) sim.previewCard!(c.key);
        sim.chooseOffer(sim.pendingOffer.cards[0].key);
      }
      sim.drainEvents();
    }
    const r = sim.ctx.rng;
    return `${simHash(sim)}|${r.combat.next()}|${r.offers.next()}|${r.ai.next()}|${r.spawn.next()}|${sim.ctx.fx.active.length}|${sim.ctx.events.drain().length}`;
  };
  assert.equal(play(true), play(false));
});

test('run record: per-spell damage, casts, hits and kills follow the real run', () => {
  const sim = mk('st-rec', [{ id: 'chainLightning', level: 2 }]);
  const p = sim.ctx.player;
  for (let k = 0; k < 6; k++) sim.dev.spawnEnemy('sentinel', p.x + k - 3, p.z + 6);
  for (let k = 0; k < 60 * 6; k++) {   // legacy input: every slot casts at the nearest enemy
    sim.step({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false });
    while (sim.pendingOffer) sim.skipOffer();
    sim.drainEvents();
  }
  const rec = sim.runRecord!();
  const fb = rec.spells.find(s => s.id === 'fireball')!;
  assert.ok(fb.casts > 0 && fb.hits > 0 && fb.damage > 0, JSON.stringify(fb));
  assert.equal(fb.damage, sim.stats.damageBySpell.fireball);
  assert.ok(Math.abs(fb.dps - fb.damage / fb.ownedFor) < 1e-9);
  const kills = rec.spells.reduce((a, s) => a + s.kills, 0) + rec.other.reduce((a, o) => a + o.kills, 0);
  assert.equal(kills, sim.stats.kills, 'every kill is credited once');
  assert.ok(Object.keys(fb.statuses).length > 0, 'fireball burns are recorded');
});
