// Spell balance CHECK (combat v3, 2026-12-12) — measures every spell at its first and last level, nothing is tuned here.
//   npx tsx tools/sim/spellTable.ts [--only id,id] [--shard i/n] [--json out.json]
//   npx tsx tools/sim/spellTable.ts --merge a.json,b.json [--out tools/sim/out/spellTable.md]
// Setup per measurement: 재의 순례자 (fire character), difficulty 1 (no free auto slot), no passives / relics, the
// measured spell granted at the level and ONLY its slot held (the starter fireball is never pressed), aim at the pack
// centre 7 m ahead. Dummies: `splitter` (mid tier, crystal family, no armour), pinned in place every step with HP held
// high but max HP at its spawned value (difficulty 1, minute 0) so % max-HP effects are not inflated (they never die,
// never split, never move); 1 · 3 · 8 dummies 1.6 m apart (hex cluster) and one elite (ward off).
// Damage = every player `hit` event (direct, DoT, the spell's own reactions), divided by the crystal family's element
// multiplier of the hit's element so no element is favoured by the dummy choice.
//   unlimited: mana refilled every step, 15 s → damage per cast, mana per cast / per second, damage per mana, DPS
//   regen-limited: 1 / 3 / 8 dummies, start at 0 mana, base regen only, 20 s → sustained DPS
// Statused per cast = distinct dummies carrying any status right after a cast (averaged); uptime = share of
// dummy-steps with any status (8 dummies, unlimited).
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createSim, type Sim } from '../../src/sim/sim';
import { HitFlag, type InputState, type SimEvent } from '../../src/sim/api';
import { makeArenaWorld } from '../../src/world/testWorld';
import { SPELLS, SPELL_IDS, CAST_PROFILES, EVOLUTIONS, FUSIONS, spellMakesHeavy } from '../../src/data/spells';
import { REACTIONS, REACTION_PRIMERS } from '../../src/data/reactions';
import { ENEMY_INDEX } from '../../src/data/enemies';
import { elementMul } from '../../src/sim/combat';
import { statusColumns } from '../../src/sim/statuses';
import type { ElementId } from '../../src/data/elements';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const DT = 1 / 60;
const DUMMY = 'splitter';
const OFF = 7, GAP = 1.6;

export interface Meas {
  id: string; level: number; tier: number; input: string; aim: string; elements: string[];
  casts: number; dmgPerCast: number; manaPerCast: number; manaPerSec: number; cd: number;
  dpm: [number, number, number]; dps: [number, number, number]; dpsElite: number; dpsRegen: [number, number, number];
  rxShare: number; statusedPerCast: number; uptime: number; primes: string[]; detonates: string[]; natural: 1 | 3 | 8; note: string;
}

function hex(n: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [[0, 0]];
  for (let k = 0; pts.length < n && k < 6; k++) pts.push([Math.cos(k * Math.PI / 3) * GAP, Math.sin(k * Math.PI / 3) * GAP]);
  if (pts.length < n) pts.push([0, GAP * 1.9]);
  return pts.slice(0, n);
}

interface Run { rx: number; dmg: number; casts: number; spent: number; activeT: number; statused: number; statusedSamples: number; uptime: number }

function measure(id: string, level: number, n: number, opts: { elite?: boolean; regen?: boolean; seconds: number }): Run {
  const sim: Sim = createSim({ seed: `st-${id}-${level}-${n}`, characterId: 'emberPilgrim', difficulty: 1, world: makeArenaWorld(`st-${id}`),
    dev: { noSpawn: true, invincible: true, startSpells: id === 'fireball' ? [] : [{ id, level }] } });
  if (id === 'fireball') { const sl = sim.ctx.spells.slots.find(x => x.id === 'fireball'); if (sl) sl.level = level; }
  const p = sim.ctx.player;
  // self-centred spells (aim none: orbits, auras, trails) get the pack close; the others 7 m ahead (inside every range)
  const prof = CAST_PROFILES[id];
  const off = prof.aim === 'none' ? 2.5 : Math.min(OFF, Math.max(2.5, prof.range * 0.6));
  const cx = p.x, cz = p.z + off;
  const pts = hex(n);
  for (const [dx, dz] of pts) sim.dev.spawnEnemy(DUMMY, cx + dx, cz + dz);
  const e = sim.ctx.enemies;
  const pin = () => {
    for (let i = 0; i < e.count; i++) {
      const [dx, dz] = pts[i] ?? [0, 0];
      e.x[i] = cx + dx; e.z[i] = cz + dz; e.vx[i] = 0; e.vz[i] = 0; e.kx[i] = 0; e.kz[i] = 0;
      e.hp[i] = 1e7;                     // never dies; maxHp keeps its spawned value so % max-HP effects stay true
      if (opts.elite) { e.elite[i] = 1; (e as unknown as { ward: Uint8Array }).ward[i] = 0; }
    }
    p.x = cx; p.z = cz - off; p.hp = p.maxHp;
  };
  const slot = sim.player.spells.findIndex(v => v.id === id);
  if (slot < 0) throw new Error(`${id} not granted`);
  const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 1 << slot, targetX: cx, targetZ: cz };
  const idle: InputState = { ...inp, cast: 0 };
  for (let k = 0; k < 45; k++) { pin(); sim.step(idle); while (sim.pendingOffer) sim.skipOffer(); }    // past Spawning
  sim.drainEvents();
  p.mana = opts.regen ? 0 : p.maxMana;
  const spent0 = sim.stats.manaSpent ?? 0;
  const r: Run = { rx: 0, dmg: 0, casts: 0, spent: 0, activeT: 0, statused: 0, statusedSamples: 0, uptime: 0 };
  const st = statusColumns(e);
  const any = (i: number) => st.burnT[i] > 0 || st.wetT[i] > 0 || st.chillAmt[i] > 0 || st.frozenT[i] > 0 || st.shockT[i] > 0 ||
    st.poisonN[i] > 0 || st.curseT[i] > 0 || st.airT[i] > 0 || st.staggerT[i] > 0 || st.rootT[i] > 0 || st.pullT[i] > 0 || st.dazzleT[i] > 0;
  const steps = Math.round(opts.seconds / DT);
  let up = 0, upN = 0, pendingSample = -1;
  for (let k = 0; k < steps; k++) {
    pin();
    if (!opts.regen) p.mana = p.maxMana;
    sim.step(inp);
    while (sim.pendingOffer) sim.skipOffer();
    const v = sim.player.spells[slot];
    if (v && (v.active ?? 0) > 0) r.activeT += DT;
    for (const ev of sim.drainEvents() as SimEvent[]) {
      if (ev.t === 'hit') {
        const ti = e.id.indexOf(ev.enemy);
        const m = ti >= 0 && ev.element ? elementMul(e.type[ti], ev.element) : 1;
        r.dmg += ev.amount / (m || 1);
        if (ev.flags & HitFlag.Reaction) r.rx += ev.amount / (m || 1);
      } else if (ev.t === 'cast' && ev.spellId === id) { r.casts++; pendingSample = k + 20; }
    }
    if (k === pendingSample) { let c = 0; for (let i = 0; i < e.count; i++) if (any(i)) c++; r.statused += c; r.statusedSamples++; }
    for (let i = 0; i < e.count; i++) { upN++; if (any(i)) up++; }
  }
  r.spent = (sim.stats.manaSpent ?? 0) - spent0;
  r.uptime = upN ? up / upN : 0;
  return r;
}

function reactionsOf(id: string): { primes: string[]; detonates: string[] } {
  const d = SPELLS[id];
  const statuses = new Set<string>(d.statuses);
  const primes: string[] = [], detonates: string[] = [];
  for (const r of REACTIONS) {
    const prim = REACTION_PRIMERS[r.status];
    const statusOk = r.status === 'chill2OrFreeze' ? statuses.has('chill') || statuses.has('freeze')
      : r.status === 'poison3' ? statuses.has('poison') : r.status === 'groundedPull' ? statuses.has('pull') || statuses.has('grounded')
      : r.status === 'airborne' ? statuses.has('airborne') : statuses.has(r.status);
    if (statusOk || (prim.some(el => d.elements.includes(el)) && statuses.size === 0 && false)) primes.push(r.id);
    if (r.element === 'heavy' ? spellMakesHeavy(id) : d.elements.includes(r.element as ElementId)) detonates.push(r.id);
  }
  return { primes, detonates };
}

function measureSpell(id: string, level: number): Meas {
  const d = SPELLS[id], prof = CAST_PROFILES[id];
  const U = 15, R = 20;
  const u = [1, 3, 8].map(n => measure(id, level, n, { seconds: U }));
  const el = measure(id, level, 1, { seconds: U, elite: true });
  const g = [1, 3, 8].map(n => measure(id, level, n, { seconds: R, regen: true }));
  const r8 = u[2];
  const dpm = u.map(x => (x.spent > 0 ? x.dmg / x.spent : NaN)) as [number, number, number];
  const ratio8 = u[2].dmg / Math.max(1e-6, u[0].dmg), ratio3 = u[1].dmg / Math.max(1e-6, u[0].dmg);
  const natural: 1 | 3 | 8 = ratio8 >= 2.5 ? 8 : ratio3 >= 1.5 ? 3 : 1;
  let note = '';
  if (r8.casts === 0 && r8.activeT === 0) note = 'never cast';
  else if (r8.dmg < 1 && r8.uptime > 0.05) note = 'control only (no damage)';
  else if (r8.dmg < 1 && r8.spent > 0) note = 'COSTS MANA, NOTHING MEASURABLE';
  else if (r8.spent <= 0 && r8.casts > 0) note = 'NO MANA CHARGED';
  const { primes, detonates } = reactionsOf(id);
  return {
    id, level, tier: d.tier, input: prof.input, aim: prof.aim, elements: d.elements,
    casts: r8.casts, dmgPerCast: r8.casts ? r8.dmg / r8.casts : NaN, manaPerCast: r8.casts ? r8.spent / r8.casts : NaN,
    manaPerSec: r8.spent / U, cd: d.levels[level - 1].cd,
    dpm, dps: u.map(x => x.dmg / U) as [number, number, number], dpsElite: el.dmg / U,
    dpsRegen: g.map(x => x.dmg / R) as [number, number, number],
    rxShare: r8.dmg > 0 ? r8.rx / r8.dmg : 0, statusedPerCast: r8.statusedSamples ? r8.statused / r8.statusedSamples : 0, uptime: r8.uptime, primes, detonates, natural, note,
  };
}

// ---------------------------------------------------------------------------------------------------------------
const f0 = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '—');
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '—');
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const med = (a: number[]) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const TIER: Record<number, string> = { 0: 'base', 1: 'evolved', 2: 'tier 2', 3: 'fused' };
const natDpm = (m: Meas) => m.dpm[m.natural === 1 ? 0 : m.natural === 3 ? 1 : 2];

function report(rows: Meas[]): string {
  const L: string[] = [];
  L.push('# Spell balance check (combat v3) — measured, not tuned', '');
  L.push('Generated by `npx tsx tools/sim/spellTable.ts`. Fire character, difficulty 1, no passives / relics, splitter dummies (mid tier,');
  L.push('pinned, damage ÷ the family element multiplier). dpm = damage per mana (unlimited mana, 15 s) at 1 / 3 / 8 dummies; nat =');
  L.push('natural target count (8 if 8 dummies take ≥ 2.5× one dummy, 3 if 3 take ≥ 1.5×, else 1); dps = unlimited mana; regen dps =');
  L.push('start at 0 mana, base regen only, 20 s. Outlier flags vs the median of the same cell × tier at the same level band:');
  L.push('▲ > 1.8× · ▼ < 1/1.8 on dpm at the natural count. react % = share of the damage from reactions the spell causes on its');
  L.push('own (immortal dummies keep re-priming, so a self-reacting spell loops its reaction every ICD — read those as an upper bound).', '');
  const last = rows.filter(r => r.level === SPELLS[r.id].maxLevel);
  for (const band of ['first', 'last'] as const) {
    const set = band === 'last' ? last : rows.filter(r => r.level === 1);
    L.push(`## ${band === 'first' ? 'Level 1' : 'Last level'}`, '');
    for (const input of ['rapid', 'tap', 'channel', 'sustained']) for (const t of [0, 1, 2, 3]) {
      const g = set.filter(r => r.input === input && r.tier === t);
      if (!g.length) continue;
      const m = med(g.map(natDpm));
      L.push(`### ${input} · ${TIER[t]} (median dpm at natural count ${f2(m)})`, '');
      L.push('| spell | lv | el | cd | mana/cast | mana/s | dmg/cast | dpm 1/3/8 | nat | dps 1/3/8 | elite dps | regen dps 1/3/8 | react % | statused/cast | uptime | primes | detonates | flag |');
      L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const r of g.sort((a, b) => natDpm(b) - natDpm(a))) {
        const v = natDpm(r);
        const flag = [v > m * 1.8 ? '▲' : v < m / 1.8 ? '▼' : '', r.note].filter(Boolean).join(' ');
        L.push(`| ${r.id} | ${r.level} | ${r.elements.join('+')} | ${f2(r.cd)} | ${f1(r.manaPerCast)} | ${f1(r.manaPerSec)} | ${f0(r.dmgPerCast)} | ${r.dpm.map(f2).join(' / ')} | ${r.natural} | ${r.dps.map(f0).join(' / ')} | ${f0(r.dpsElite)} | ${r.dpsRegen.map(f0).join(' / ')} | ${Math.round(r.rxShare * 100)}% | ${f1(r.statusedPerCast)} | ${Math.round(r.uptime * 100)}% | ${r.primes.join(' ')} | ${r.detonates.join(' ')} | ${flag} |`);
      }
      L.push('');
    }
  }
  // fusions vs parents (last level, dpm at the fusion's natural count)
  L.push('## Fusions vs parents (last level, damage per mana at the fusion\'s natural count)', '');
  L.push('Parents = the base spell and its evolution of each of the two elements (the spells a player fuses or keeps instead).', '');
  L.push('| fusion | dpm | parent A best (spell) | parent B best (spell) | verdict |', '|---|---|---|---|---|');
  const byId = new Map(last.map(r => [r.id, r]));
  const baseOf = (el: ElementId) => Object.values(SPELLS).find(d => d.tier === 0 && d.elements.length === 1 && d.elements[0] === el)?.id;
  const evoOf = (b?: string) => EVOLUTIONS.find(x => x.from === b)?.to;
  for (const f of Object.values(FUSIONS)) {
    const fr = byId.get(f.result); if (!fr) continue;
    const k = fr.natural === 1 ? 0 : fr.natural === 3 ? 1 : 2;
    const best = (el: ElementId) => {
      const c = [baseOf(el), evoOf(baseOf(el))].filter((x): x is string => !!x).map(x => byId.get(x)).filter((x): x is Meas => !!x);
      c.sort((a, b) => (b.dpm[k] || 0) - (a.dpm[k] || 0));
      return c[0];
    };
    const A = best(f.a), B = best(f.b);
    const fv = fr.dpm[k];
    const weaker = [A, B].filter(p => p && Number.isFinite(p.dpm[k]) && fv < p.dpm[k]).length;
    const verdict = !Number.isFinite(fv) ? (fr.note || 'no dpm') : weaker === 2 ? '**weaker than both parents**' : weaker === 1 ? 'weaker than one parent' : 'ok';
    L.push(`| ${f.result} | ${f2(fv)} | ${A ? `${f2(A.dpm[k])} (${A.id})` : '—'} | ${B ? `${f2(B.dpm[k])} (${B.id})` : '—'} | ${verdict} |`);
  }
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
const MERGE = arg('--merge', '');
if (MERGE) {
  const rows: Meas[] = MERGE.split(',').flatMap(f => JSON.parse(readFileSync(f, 'utf8')) as Meas[]);
  const out = arg('--out', 'tools/sim/out/spellTable.md');
  mkdirSync('tools/sim/out', { recursive: true });
  writeFileSync(out, report(rows));
  console.log(`wrote ${out} (${rows.length} measurements)`);
} else {
  const only = arg('--only', '');
  const [si, sn] = arg('--shard', '0/1').split('/').map(Number);
  const ids = (only ? only.split(',') : SPELL_IDS).filter((_, k) => only || k % sn === si);
  const rows: Meas[] = [];
  for (const id of ids) {
    if (!CAST_PROFILES[id]) continue;
    for (const lv of [...new Set([1, SPELLS[id].maxLevel])]) {
      try { rows.push(measureSpell(id, lv)); } catch (err) { console.error(`${id} lv${lv}: ${(err as Error).message}`); }
      const r = rows[rows.length - 1];
      if (r && r.id === id && r.level === lv) console.log(`${id} lv${lv}: casts ${r.casts} dmg/cast ${f0(r.dmgPerCast)} dpm ${r.dpm.map(f2).join('/')} rx ${Math.round(r.rxShare * 100)}% ${r.note}`);
    }
  }
  const json = arg('--json', '');
  if (json) writeFileSync(json, JSON.stringify(rows));
  else console.log(report(rows));
}
