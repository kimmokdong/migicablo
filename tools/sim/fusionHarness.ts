// Casting model v2 — milestone M5 (2026-12-11): the forced fusion path, shared by tests/fusions.test.ts and the sheet
// tools/sim/fusions.ts. For one registered recipe: two Lv5 base parents → a catalyst crucible → the fuse card → (raise to
// the asked fusion level) → play against waves for N seconds while holding the fused spell's button, aiming at the nearest
// enemy → stop, idle until every effect has ended. Every registered fusion is covered automatically (FUSIONS ∩ SPELLS).
// Deterministic: arena world, no director spawns, fixed wave pattern, the sim's own seeded streams.
import { createSim, simHash, type Sim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { EnemyState, type InputState, type SimEvent } from '../../src/sim/api';
import { BASE_SPELL_BY_ELEMENT, CAST_PROFILES, FUSIONS, SPELLS } from '../../src/data/spells/index';
import type { FusionDef } from '../../src/data/defs';
import { fuseLosesRapid } from '../../src/sim/offers';
import { grantSpell } from '../../src/sim/spells/index';

export type ManaClass = '0' | 'low' | 'mid' | 'high';
/** Mana classes (SPELL_DATABASE §0.6): per cast for tap / sustained, per second for channels. */
export function manaClass(m: number): ManaClass { return m <= 0 ? '0' : m < 14 ? 'low' : m < 28 ? 'mid' : 'high'; }

/** Every recipe whose result is registered (has a SpellDef). */
export function registeredFusions(): FusionDef[] {
  return Object.values(FUSIONS).filter(r => Object.hasOwn(SPELLS, r.result)).sort((a, b) => a.result.localeCompare(b.result));
}

export interface FusionRun {
  id: string; nameKo: string; level: number; parents: [string, string];
  input: string; aim: string; manaClass: ManaClass; cost: number;          // cost per cast (tap / sustained) or per second (channel)
  casts: number; manaSpent: number; damage: number; dmgPerMana: number; kills: number;
  peakEntities: number;                                                      // live fx of this spell + dynamic world objects
  leftoverFx: number; leftoverEnv: number;                                   // after the idle tail (0 / baseline expected)
  hash: string;
  failures: string[];
}

export interface FusionOpts { seconds?: number; idle?: number; seedTag?: string }

/** M5c: per-fusion harness hints. `move`: the player walks a slow circle while casting (movement-linked spells such as
 *  duneWake only work while the player moves); every check stays the same. */
export const HARNESS_HINTS: Readonly<Record<string, { move?: boolean }>> = { duneWake: { move: true } };

const WAVE_EVERY = 5;          // s
const WAVE: Array<[string, number]> = [['geode', 6], ['wisp', 2]];

function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function finite(...v: number[]): boolean { for (const x of v) if (!Number.isFinite(x)) return false; return true; }

/** A sim whose 7-element pool holds both parents' elements (crucible cards outside the pool are never offered). */
function simFor(id: string, parents: [string, string], tag: string): Sim {
  let sim!: Sim;
  for (let n = 0; n < 60; n++) {
    const seed = `fuse-${id}${tag}-${n}`;
    sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed),
      dev: { noSpawn: true, invincible: true, startSpells: parents.map(p => ({ id: p, level: 5 })) } });
    if (parents.every(p => sim.ctx.offers.pool.includes(SPELLS[p].elements[0]))) return sim;
  }
  return sim;
}

export function runForcedFusion(recipe: FusionDef, level: number, opts: FusionOpts = {}): FusionRun {
  const id = recipe.result;
  const def = SPELLS[id];
  const parents: [string, string] = [BASE_SPELL_BY_ELEMENT[recipe.a]!, BASE_SPELL_BY_ELEMENT[recipe.b]!];
  const prof = CAST_PROFILES[id];
  const channel = prof.input === 'channel';
  const cost = prof.mana[Math.min(level, prof.mana.length) - 1] ?? 0;
  const out: FusionRun = {
    id, nameKo: def?.nameKo ?? id, level, parents, input: prof.input, aim: prof.aim, manaClass: manaClass(cost), cost,
    casts: 0, manaSpent: 0, damage: 0, dmgPerMana: 0, kills: 0, peakEntities: 0, leftoverFx: 0, leftoverEnv: 0, hash: '',
    failures: [],
  };
  const fail = (m: string) => { if (out.failures.length < 8) out.failures.push(m); };
  try {
    const sim = simFor(id, parents, opts.seedTag ?? '');
    const ctx = sim.ctx;
    const drain = (): SimEvent[] => { const ev = sim.drainEvents(); while (sim.pendingOffer) sim.skipOffer(); return ev; };
    sim.step(inp(0)); drain();
    const before = sim.player.spells.length;
    const envBase = ctx.env.objs.filter(o => o.alive && o.dynamic).length;
    ctx.player.catalysts = 1;
    if (!sim.useCatalyst()) { fail('crucible did not open'); return out; }
    const card = sim.pendingOffer?.cards.find(c => (c.kind === 'fuse' || c.kind === 'legendary') && c.id === id);
    if (!card) { fail(`no fuse card for ${id} (cards: ${sim.pendingOffer?.cards.map(c => c.key).join(', ')})`); return out; }
    if ([...(card.consumes ?? [])].sort().join() !== [...parents].sort().join()) fail(`card consumes ${card.consumes} ≠ parents ${parents}`);
    const expectLoss = parents.some(p => CAST_PROFILES[p].input === 'rapid') && prof.input !== 'rapid';
    if (fuseLosesRapid(card.consumes ?? [], id) !== expectLoss) fail(`rapid-loss rule ${!expectLoss} ≠ expected ${expectLoss}`);
    sim.chooseOffer(card.key);
    drain();
    if (sim.player.spells.length !== before - 1) fail(`slots ${before} → ${sim.player.spells.length} (one should be freed)`);
    if (parents.some(p => sim.player.spells.some(v => v.id === p))) fail('a parent is still owned');
    let k = sim.player.spells.findIndex(v => v.id === id);
    if (k < 0) { fail('fused spell not in a slot'); return out; }
    if (level > 1) grantSpell(ctx, id, level);
    drain();
    const view = () => sim.player.spells[k];
    if (view().level !== level) fail(`level ${view().level} ≠ ${level}`);
    if (view().input !== prof.input || view().aim !== prof.aim) fail(`slot cell ${view().input}×${view().aim} ≠ profile ${prof.input}×${prof.aim}`);
    const slotCost = channel ? view().manaPerSec ?? 0 : view().manaCost ?? 0;
    if (manaClass(slotCost) !== out.manaClass) fail(`slot mana ${slotCost} is ${manaClass(slotCost)}, profile class ${out.manaClass}`);

    const p = ctx.player;
    const kills0 = sim.stats.kills;
    const steps = Math.round((opts.seconds ?? 120) * 60);
    const drops: number[] = [];
    let chanSteps = 0, chanSpent = 0, wave = 0;
    for (let s = 0; s < steps; s++) {
      if (s % (WAVE_EVERY * 60) === 0) {
        // a pack 7 m away, at an angle that turns every wave (direction / point aims get exercised all around)
        const a = wave++ * 2.3;
        const cx = p.x + Math.sin(a) * 7, cz = p.z + Math.cos(a) * 7;
        let q = 0;
        for (const [type, n] of WAVE) for (let j = 0; j < n; j++, q++) sim.dev.spawnEnemy(type, cx + (q % 4) * 1.2 - 1.8, cz + Math.floor(q / 4) * 1.2);
      }
      const e = sim.enemies;
      let near = -1, bd = Infinity;
      for (let i = 0; i < e.count; i++) {
        if (e.state[i] !== EnemyState.Alive) continue;
        const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z);
        if (d < bd) { bd = d; near = i; }
      }
      const tx = near >= 0 ? e.x[near] : p.x, tz = near >= 0 ? e.z[near] : p.z + 6;
      const m0 = p.mana, g0 = sim.stats.manaGained ?? 0;
      const wasActive = (view()?.active ?? 0) > 0;
      const mv = HARNESS_HINTS[id]?.move ? s / 60 * 0.6 : NaN;
      const ci = inp(1 << k, tx, tz);
      if (!Number.isNaN(mv)) { ci.moveX = Math.sin(mv); ci.moveZ = Math.cos(mv); }
      sim.step(ci);
      const ev = drain();
      k = sim.player.spells.findIndex(v => v.id === id);
      if (k < 0) { fail('fused spell vanished'); break; }
      const gained = (sim.stats.manaGained ?? 0) - g0;   // refunds of this step (reactions, kills) do not lower the spend
      const cast = ev.filter(x => x.t === 'cast' && (x as { spellId?: string }).spellId === id).length;
      out.casts += cast;
      if (channel) {
        if (wasActive && (view().active ?? 0) > 0) { chanSteps++; chanSpent += m0 - p.mana + gained + p.manaRegen * ctx.dt; }
      } else if (cast > 0) drops.push(m0 - p.mana + gained);
      // NaN guards
      if (!finite(p.x, p.z, p.mana, p.hp)) { fail(`player state not finite at ${s}`); break; }
      let live = 0;
      for (const f of ctx.fx.active) {
        if (!f.alive || f.spellId !== id) continue;
        live++;
        if (!finite(f.x, f.y, f.z, f.radius, f.power)) { fail(`fx ${f.kind} not finite at ${s}`); break; }
      }
      for (let i = 0; i < e.count; i++) if (e.state[i] === EnemyState.Alive && !finite(e.x[i], e.z[i], e.hp[i])) { fail(`enemy ${i} not finite at ${s}`); break; }
      live += ctx.env.objs.filter(o => o.alive && o.dynamic).length;
      if (live > out.peakEntities) out.peakEntities = live;
      if (out.failures.length >= 4) break;
    }
    // ---- mana per cast / per second matches the class
    const cur = channel ? view().manaPerSec ?? 0 : view().manaCost ?? 0;
    if (channel) {
      out.manaSpent = chanSpent;
      const perSec = chanSteps > 0 ? chanSpent / (chanSteps * ctx.dt) : 0;
      if (chanSteps < 60) fail(`channelled only ${chanSteps} steps`);
      else if (Math.abs(perSec - cur) > cur * 0.1) fail(`channel drains ${perSec.toFixed(1)}/s, cost ${cur}/s`);
    } else {
      out.manaSpent = drops.reduce((a, b) => a + Math.max(0, b), 0);
      if (cur <= 0) {
        // rapid (class 0): a cast never costs mana (regen of the step may show as a tiny negative drop)
        if (drops.some(d => d > 0.5)) fail(`a 0-mana cast spent ${Math.max(...drops).toFixed(1)}`);
      } else {
        if (drops.some(d => d > cur * 1.05)) fail(`a cast spent ${Math.max(...drops).toFixed(1)} > cost ${cur}`);
        const med = [...drops].sort((a, b) => a - b)[Math.floor(drops.length / 2)] ?? 0;
        if (drops.length && med < cur * 0.9) fail(`median spend ${med.toFixed(1)} < cost ${cur}`);
      }
    }
    if (out.casts < 2) fail(`casts ${out.casts} < 2`);
    out.damage = Math.round(sim.stats.damageBySpell[id] ?? 0);
    if (!(out.damage > 0)) fail('no damage');
    out.kills = sim.stats.kills - kills0;
    out.dmgPerMana = out.manaSpent > 0 ? Math.round(out.damage / out.manaSpent * 10) / 10 : 0;
    // ---- idle tail: every effect of the spell must end, dynamic world objects return to the baseline
    const idle = Math.round((opts.idle ?? 40) * 60);
    for (let s = 0; s < idle; s++) { sim.step(inp(0)); drain(); }
    out.leftoverFx = ctx.fx.active.filter(f => f.alive && f.spellId === id).length;
    out.leftoverEnv = ctx.env.objs.filter(o => o.alive && o.dynamic).length - envBase;
    if (out.leftoverFx > 0) fail(`${out.leftoverFx} fx of ${id} still alive after ${opts.idle ?? 40} s idle (${[...new Set(ctx.fx.active.filter(f => f.alive && f.spellId === id).map(f => f.kind))].join(', ')})`);
    if (out.leftoverEnv > 0) fail(`${out.leftoverEnv} dynamic world objects above baseline after idle`);
    out.hash = simHash(sim);
  } catch (err) {
    fail(`exception: ${(err as Error).stack?.split('\n').slice(0, 3).join(' | ') ?? err}`);
  }
  return out;
}
