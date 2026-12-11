// [W5] Headless bot runner + perf/balance instrumentation.
// Usage:
//   npx tsx tools/sim/run.ts --seed a --bot objective --cards balanced --minutes 25 [--runs k] [--quiet] [--out file]
//   npx tsx tools/sim/run.ts --perf-enemies 450 [--seconds 60]
//   npx tsx tools/sim/run.ts --determinism [--seed s --bot b --cards c --minutes n]
//   npx tsx tools/sim/run.ts --matrix [--seconds 60]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSim, simHash, type Sim } from '../../src/sim/sim';
import { EnemyState, type InputState, type SimEvent } from '../../src/sim/api';
import { makeArenaWorld } from '../../src/world/testWorld';
import { generateWorld } from '../../src/world/index';
const WORLD_KIND = process.argv.includes('--world') ? process.argv[process.argv.indexOf('--world') + 1] : 'arena';
const GOD = process.argv.includes('--god');
// --autocast: every slot toggled to auto, no buttons held (the bot still aims) — "everything on auto" comparison
const AUTOCAST = process.argv.includes('--autocast');
import { BASE_SPELLS, FUSIONS, SPELLS } from '../../src/data/spells/index';
import { eligibleFusions } from '../../src/sim/spells/index';
import { pairKey } from '../../src/data/elements';
import { Rng } from '../../src/core/rng';
import {
  createBot, botInput, botObserve, createCardBot, resolveOffer, wantsCatalyst,
  MOVEMENT_POLICIES, CARD_POLICIES, type MovementPolicy, type CardPolicy,
} from './bots';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'out');
const STEPS_PER_S = 60;

// ---- CLI -------------------------------------------------------------------------------------------------------
interface Args {
  seed: string; bot: MovementPolicy; cards: CardPolicy; minutes: number; runs: number; quiet: boolean; out: string | null;
  perfEnemies: number; determinism: boolean; matrix: boolean; seconds: number; character: string; difficulty: 0 | 1 | 2;
}
function parseArgs(argv: string[]): Args {
  const a: Args = {
    seed: 'a', bot: 'objective', cards: 'balanced', minutes: 25, runs: 1, quiet: false, out: null,
    perfEnemies: 0, determinism: false, matrix: false, seconds: 60, character: 'emberPilgrim', difficulty: 0,
  };
  let minutesGiven = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    switch (k) {
      case '--seed': a.seed = v; i++; break;
      case '--bot': if (!MOVEMENT_POLICIES.includes(v as MovementPolicy)) fail(`--bot must be ${MOVEMENT_POLICIES.join('|')}`); a.bot = v as MovementPolicy; i++; break;
      case '--cards': if (!CARD_POLICIES.includes(v as CardPolicy)) fail(`--cards must be ${CARD_POLICIES.join('|')}`); a.cards = v as CardPolicy; i++; break;
      case '--minutes': a.minutes = Number(v); minutesGiven = true; i++; break;
      case '--runs': a.runs = Math.max(1, Math.floor(Number(v))); i++; break;
      case '--quiet': a.quiet = true; break;
      case '--out': a.out = v; i++; break;
      case '--perf-enemies': a.perfEnemies = Math.floor(Number(v)); i++; break;
      case '--determinism': a.determinism = true; break;
      case '--matrix': a.matrix = true; break;
      case '--seconds': a.seconds = Number(v); i++; break;
      case '--character': a.character = v; i++; break;
      case '--difficulty': a.difficulty = Number(v) as 0 | 1 | 2; i++; break;
      case '--world': i++; break;   // read at module level (WORLD_KIND)
      case '--god': break;          // read at module level (GOD)
      case '--autocast': break;     // read at module level (AUTOCAST)
      default: fail(`unknown argument ${k}`);
    }
  }
  if (a.determinism && !minutesGiven) a.minutes = 5;
  return a;
}
function fail(msg: string): never { console.error(msg); process.exit(2); }

// ---- step timing -----------------------------------------------------------------------------------------------
class StepTimer {
  samples: number[] = [];
  time<T>(fn: () => T): T {
    const t0 = process.hrtime.bigint();
    const r = fn();
    this.samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    return r;
  }
  summary(): { avg: number; p95: number; max: number; n: number } {
    const s = this.samples.slice().sort((x, y) => x - y);
    if (!s.length) return { avg: 0, p95: 0, max: 0, n: 0 };
    let sum = 0; for (const v of s) sum += v;
    return { avg: sum / s.length, p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))], max: s[s.length - 1], n: s.length };
  }
}
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function aliveCount(sim: Sim): number {
  const e = sim.enemies; let n = 0;
  for (let i = 0; i < e.count; i++) if (e.state[i] !== EnemyState.Dying && !(e.ally && e.ally[i])) n++;
  return n;
}

// ---- full bot run ----------------------------------------------------------------------------------------------
export interface RunResult {
  seed: string; bot: MovementPolicy; cards: CardPolicy; minutes: number;
  timeSurvived: number; cause: 'death' | 'victory' | 'timeout'; finalLevel: number; kills: number; killsPerMin: number;
  levelAtMinute: number[]; aliveAvg: number; aliveMax: number; alivePerMinute: Array<{ avg: number; max: number }>;
  seals: number[]; bossStart: number | null; bossEnd: number | null;
  spellTimeline: Array<{ time: number; spellId: string; change: string }>;
  dps: Record<string, { damage: number; owned: number; dps: number }>;
  step: { avg: number; p95: number; max: number; n: number }; eventsDropped: number; hash: string;
  offers: number; catalystsUsed: number; lastHits: Array<{ time: number; amount: number; element?: string }>;
  hpAtMinute: number[];
  lowManaShare: number;            // share of steps with mana < 20 % of max (manual casting)
  castFails: number;
  mastery: MasteryLog;
}
/** M4: why fusions do / do not happen. */
export interface MasteryLog {
  masteredAt: Array<{ time: number; id: string }>;                    // base spell reached Lv5
  recipePairAt: number | null;                                         // first time two OWNED base spells form a recipe (any level)
  fuseEligibleSeconds: number;                                         // seconds with ≥ 1 eligible fusion
  firstFuseEligible: number | null;
  offersWithFuse: Array<{ time: number; reason: string; picked: string }>;   // offers that showed a fuse card, and what was picked
  offersWithEvolve: number;
  evolvedBeforeFusable: string[];                                      // evolved base spells that were part of an owned recipe pair
  evolveDodged?: { rerolls: number; skips: number };                  // no-evolve bot: evolve-only offers rerolled / skipped
}

export function runBot(seed: string, bot: MovementPolicy, cards: CardPolicy, minutes: number, character = 'emberPilgrim', difficulty: 0 | 1 | 2 = 0): RunResult {
  // --world gen: the real procedurally generated world (default: the flat test arena the bots were first tuned on)
  const world = WORLD_KIND === 'gen' ? generateWorld(seed) : makeArenaWorld(seed);
  const sim = createSim({ seed, characterId: character, difficulty, world, dev: GOD ? { invincible: true } : undefined });
  const mb = createBot(sim, bot, seed), cb = createCardBot(cards, seed);
  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  const timer = new StepTimer();
  const maxSteps = Math.round(minutes * 60 * STEPS_PER_S);
  const levelAtMinute: number[] = [], hpAtMinute: number[] = [];
  const alivePerMinute: Array<{ avg: number; max: number }> = [];
  let minSum = 0, minN = 0, minMax = 0, allSum = 0, allN = 0, allMax = 0, lowMana = 0, manaN = 0, castFails = 0;
  const seals: number[] = [];
  let bossStart: number | null = null, bossEnd: number | null = null, victory = false, offers = 0, catalystsUsed = 0;
  const spellTimeline: RunResult['spellTimeline'] = [];
  const owned = new Map<string, { from: number; total: number; active: boolean }>();
  const lastHits: RunResult['lastHits'] = [];
  const idle = bot === 'idle';
  const mlog: MasteryLog = { masteredAt: [], recipePairAt: null, fuseEligibleSeconds: 0, firstFuseEligible: null, offersWithFuse: [], offersWithEvolve: 0, evolvedBeforeFusable: [] };
  const recipeIds = (): Set<string> => {
    const base = sim.ctx.spells.slots.filter(sl => sl.def.tier === 0);
    const out = new Set<string>();
    for (let i = 0; i < base.length; i++) for (let j = i + 1; j < base.length; j++) {
      const ea = base[i].def.elements[0], eb = base[j].def.elements[0];
      if (ea === eb) continue;
      if (FUSIONS[pairKey(ea, eb)]) { out.add(base[i].id); out.add(base[j].id); }
    }
    return out;
  };

  const trackOwnership = () => {
    const ids = new Set(sim.player.spells.map(s => s.id));
    for (const id of ids) { const o = owned.get(id); if (!o) owned.set(id, { from: sim.time, total: 0, active: true }); else if (!o.active) { o.active = true; o.from = sim.time; } }
    for (const [id, o] of owned) if (o.active && !ids.has(id)) { o.active = false; o.total += sim.time - o.from; }
  };
  const onEvents = (evs: SimEvent[]) => {
    botObserve(mb, evs);
    for (const e of evs) {
      if (e.t === 'seal' && e.stage === 'done') seals.push(r2(sim.time));
      else if (e.t === 'boss' && e.stage === 'intro') bossStart = r2(sim.time);
      else if (e.t === 'boss' && e.stage === 'defeated') bossEnd = r2(sim.time);
      else if (e.t === 'runEnd') victory = e.victory;
      else if (e.t === 'spellChange' && e.change === 'master') mlog.masteredAt.push({ time: r2(sim.time), id: e.spellId });
      if (e.t === 'spellChange' && (e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary' || e.change === 'new' || e.change === 'master')) {
        spellTimeline.push({ time: r2(sim.time), spellId: e.spellId, change: e.change });
      } else if (e.t === 'castFail') castFails++;
      else if (e.t === 'playerHit') { lastHits.push({ time: r2(sim.time), amount: r2(e.amount), element: e.element }); if (lastHits.length > 8) lastHits.shift(); }
    }
  };
  trackOwnership();
  onEvents(sim.drainEvents());

  let step = 0, guard = 0;
  while (step < maxSteps) {
    if (sim.pendingOffer) {
      offers++;
      const before = sim.pendingOffer;
      const hasFuse = before.cards.some(c => c.kind === 'fuse');
      if (before.cards.some(c => c.kind === 'evolve')) mlog.offersWithEvolve++;
      const pairs = recipeIds();
      const slotsBefore = sim.player.spells.map(v => v.id);
      resolveOffer(cb, sim, idle);
      const evs = sim.drainEvents();
      const ch = evs.find(e => e.t === 'spellChange' && e.change !== 'master') as { change?: string; spellId?: string } | undefined;
      if (hasFuse) mlog.offersWithFuse.push({ time: r2(sim.time), reason: before.reason, picked: ch ? `${ch.change}:${ch.spellId}` : 'other (passive/relic/special/skip)' });
      for (const e of evs) if (e.t === 'spellChange' && e.change === 'evolve') {
        const from = slotsBefore.find(id => !sim.player.spells.some(v => v.id === id));
        if (from && pairs.has(from)) mlog.evolvedBeforeFusable.push(`${mmss(sim.time)} ${from}`);
      }
      onEvents(evs);
      trackOwnership();
      if (sim.pendingOffer === before) { if (++guard > 5) throw new Error(`offer ${before.id} (${before.reason}) could not be resolved`); }
      else guard = 0;
      continue;
    }
    if (!sim.player.alive || sim.ctx.progress.runOver) break;
    if (!idle && sim.player.catalysts > 0 && step % 60 === 0 && wantsCatalyst(cb, sim)) { if (sim.useCatalyst()) { catalystsUsed++; continue; } }
    botInput(mb, sim, input);
    if (AUTOCAST) { input.cast = 0; const sv = sim.player.spells; for (let k = 0; k < sv.length; k++) if (!sv[k].auto) sim.setAutoCast?.(k, true); }
    timer.time(() => sim.step(input));
    step++;
    onEvents(sim.drainEvents());
    if (step % 30 === 0) trackOwnership();
    manaN++; if ((sim.player.mana ?? 100) < 0.2 * (sim.player.maxMana ?? 100)) lowMana++;
    if (step % STEPS_PER_S === 0) {
      if (mlog.recipePairAt === null && recipeIds().size > 0) mlog.recipePairAt = r2(sim.time);
      if (eligibleFusions(sim.ctx).length > 0) { mlog.fuseEligibleSeconds++; if (mlog.firstFuseEligible === null) mlog.firstFuseEligible = r2(sim.time); }
      const a = aliveCount(sim);
      minSum += a; minN++; if (a > minMax) minMax = a;
      allSum += a; allN++; if (a > allMax) allMax = a;
      if (step % (60 * STEPS_PER_S) === 0) {
        levelAtMinute.push(sim.player.level); hpAtMinute.push(Math.round(sim.player.hp));
        alivePerMinute.push({ avg: r2(minSum / Math.max(1, minN)), max: minMax }); minSum = 0; minN = 0; minMax = 0;
      }
    }
  }
  trackOwnership();
  for (const o of owned.values()) if (o.active) { o.active = false; o.total += sim.time - o.from; }
  if (minN > 0) alivePerMinute.push({ avg: r2(minSum / minN), max: minMax });

  const dps: RunResult['dps'] = {};
  const dmg = sim.stats.damageBySpell;
  for (const [id, o] of owned) {
    const view = sim.player.spells.find(s => s.id === id);
    const damage = Math.max(dmg[id] ?? 0, view?.damageDealt ?? 0);
    dps[id] = { damage: Math.round(damage), owned: r2(o.total), dps: r2(o.total > 0 ? damage / o.total : 0) };
  }
  const t = sim.time;
  return {
    seed, bot, cards, minutes, timeSurvived: r2(t),
    cause: victory ? 'victory' : !sim.player.alive ? 'death' : 'timeout',
    finalLevel: sim.player.level, kills: sim.stats.kills, killsPerMin: r2(sim.stats.kills / Math.max(1e-9, t / 60)),
    levelAtMinute, hpAtMinute, aliveAvg: r2(allSum / Math.max(1, allN)), aliveMax: allMax, alivePerMinute,
    seals, bossStart, bossEnd, spellTimeline, dps, step: roundStep(timer.summary()),
    eventsDropped: sim.ctx.events.dropped, hash: simHash(sim), offers, catalystsUsed, lastHits,
    lowManaShare: r3(lowMana / Math.max(1, manaN)), castFails, mastery: { ...mlog, evolveDodged: { ...cb.evolveDodged } },
  };
}
function roundStep(s: { avg: number; p95: number; max: number; n: number }) { return { avg: r3(s.avg), p95: r3(s.p95), max: r3(s.max), n: s.n }; }

function printRun(r: RunResult, quiet: boolean): void {
  const lvl = (m: number) => (r.levelAtMinute[m - 1] ?? '-');
  console.log(`== run seed=${r.seed} bot=${r.bot} cards=${r.cards} minutes=${r.minutes}`);
  console.log(`survived ${mmss(r.timeSurvived)} (${r.timeSurvived}s) cause=${r.cause} finalLevel=${r.finalLevel} kills=${r.kills} kills/min=${r.killsPerMin}`);
  console.log(`level @5/10/15/20 min: ${lvl(5)}/${lvl(10)}/${lvl(15)}/${lvl(20)}`);
  if (!quiet) {
    console.log(`level per minute: ${r.levelAtMinute.join(' ')}`);
    console.log(`hp per minute:    ${r.hpAtMinute.join(' ')}`);
    console.log(`alive per minute (avg/max): ${r.alivePerMinute.map(a => `${Math.round(a.avg)}/${a.max}`).join(' ')}`);
  }
  console.log(`alive enemies avg=${r.aliveAvg} max=${r.aliveMax}; mana<20% share=${r.lowManaShare}; castFail=${r.castFails}`);
  console.log(`seals at: ${r.seals.length ? r.seals.map(mmss).join(', ') : 'none'}; boss start=${r.bossStart === null ? '-' : mmss(r.bossStart)} end=${r.bossEnd === null ? '-' : mmss(r.bossEnd)}`);
  const evo = r.spellTimeline.filter(e => e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary');
  console.log(`evolutions/fusions: ${evo.length ? evo.map(e => `${mmss(e.time)} ${e.change} ${e.spellId}`).join(', ') : 'none'}`);
  if (!quiet) console.log(`spell timeline: ${r.spellTimeline.map(e => `${mmss(e.time)} ${e.change}:${e.spellId}`).join(', ')}`);
  console.log(`DPS per spell: ${Object.entries(r.dps).sort((a, b) => b[1].dps - a[1].dps).map(([id, d]) => `${id}=${d.dps} (${d.damage} over ${Math.round(d.owned)}s)`).join(', ')}`);
  const m = r.mastery;
  console.log(`mastery: mastered ${m.masteredAt.map(x => `${mmss(x.time)} ${x.id}`).join(', ') || 'none'}; recipe pair owned from ${m.recipePairAt === null ? '-' : mmss(m.recipePairAt)}; fuse eligible ${m.fuseEligibleSeconds}s (first ${m.firstFuseEligible === null ? '-' : mmss(m.firstFuseEligible)}); offers with evolve ${m.offersWithEvolve}, with fuse ${m.offersWithFuse.length}${m.offersWithFuse.length ? ' [' + m.offersWithFuse.map(o => `${mmss(o.time)} ${o.reason} → ${o.picked}`).join('; ') + ']' : ''}; evolved a recipe parent: ${m.evolvedBeforeFusable.join(', ') || 'none'}; evolve-only offers rerolled ${m.evolveDodged?.rerolls ?? 0} / skipped ${m.evolveDodged?.skips ?? 0}`);
  console.log(`step ms avg=${r.step.avg} p95=${r.step.p95} max=${r.step.max} (n=${r.step.n}); events dropped=${r.eventsDropped}; offers=${r.offers}; catalysts used=${r.catalystsUsed}`);
  if (r.cause === 'death' && !quiet) console.log(`last hits: ${r.lastHits.map(h => `${mmss(h.time)} ${h.amount}${h.element ? ' ' + h.element : ''}`).join(', ')}`);
  console.log(`hash=${r.hash}`);
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 1));
  console.log(`wrote ${file}`);
}

// ---- perf scenario ---------------------------------------------------------------------------------------------
const PERF_TYPES = ['shardling', 'wisp', 'dartling', 'geode', 'hexwisp', 'splitter', 'sentinel', 'blinker', 'bulwark', 'ringOrb'];
const PERF_BUILD: Array<[string, number | 'max']> = [['hellfire', 'max'], ['infernoTornado', 'max'], ['chainLightning', 'max'], ['frostLances', 'max'], ['miasma', 'max']];

function perfScenario(target: number, seconds: number) {
  const seed = 'perf';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { invincible: true, noSpawn: true } });
  sim.dev.setInvincible(true);
  sim.dev.setTime(900);
  for (const s of sim.player.spells.slice()) sim.dev.removeSpell(s.id);
  for (const [id, lv] of PERF_BUILD) {
    if (!SPELLS[id]) { console.log(`perf: spell ${id} missing, skipped`); continue; }
    sim.dev.grantSpell(id, lv === 'max' ? SPELLS[id].maxLevel : lv);
  }
  sim.dev.setLevel(40);
  const rng = new Rng('perf/spawn');
  const px = sim.player.x, pz = sim.player.z, w = sim.config.world;
  const refill = () => {
    let n = aliveCount(sim), tries = 0;
    while (n < target && tries < target * 2) {
      tries++;
      const a = rng.range(0, Math.PI * 2), r = rng.range(4, 26);
      const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r;
      const ci = Math.floor((z + (w.cells * w.cell) / 2) / w.cell) * w.cells + Math.floor((x + (w.cells * w.cell) / 2) / w.cell);
      if (w.walk[ci] !== 1) continue;
      const before = sim.enemies.count;
      sim.dev.spawnEnemy(PERF_TYPES[Math.floor(rng.next() * PERF_TYPES.length)], x, z);
      if (sim.enemies.count === before) break;   // cap reached
      n++;
    }
  };
  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  const timer = new StepTimer();
  let aliveSum = 0, aliveMin = Infinity, aliveMax = 0, fxMax = 0, kills0 = sim.stats.kills;
  const steps = Math.round(seconds * STEPS_PER_S);
  refill();
  for (let s = 0; s < steps; s++) {
    while (sim.pendingOffer) sim.skipOffer();
    refill();
    const a = aliveCount(sim); aliveSum += a; if (a < aliveMin) aliveMin = a; if (a > aliveMax) aliveMax = a;
    // slow circle so spells keep re-targeting (still at ~450 enemies around)
    const ang = s * 0.004; input.moveX = Math.cos(ang) * 0.3; input.moveZ = Math.sin(ang) * 0.3;
    timer.time(() => sim.step(input));
    sim.drainEvents();
    if (sim.fx.length > fxMax) fxMax = sim.fx.length;
  }
  const st = roundStep(timer.summary());
  const res = {
    scenario: 'perf', targetEnemies: target, seconds, build: sim.player.spells.map(s => `${s.id}@${s.level}`),
    aliveAvg: r2(aliveSum / steps), aliveMin, aliveMax, fxMax, kills: sim.stats.kills - kills0, step: st,
    eventsDropped: sim.ctx.events.dropped, hash: simHash(sim),
  };
  console.log(`== perf scenario: ${target} enemies, ${seconds}s, build ${res.build.join(', ')}`);
  console.log(`alive avg=${res.aliveAvg} min=${aliveMin} max=${aliveMax}; fx max=${fxMax}; kills=${res.kills}; events dropped=${res.eventsDropped}`);
  console.log(`step ms avg=${st.avg} p95=${st.p95} max=${st.max} (n=${st.n})`);
  return res;
}

// ---- DPS matrix ------------------------------------------------------------------------------------------------
const MATRIX_CROWD = 60, MATRIX_TIME = 300, MATRIX_TYPE = 'shardling';
function matrixCell(spellId: string, level: number, seconds: number): { dps: number; damage: number; kills: number } {
  const seed = 'matrix';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { invincible: true, noSpawn: true } });
  sim.dev.setInvincible(true);
  sim.dev.setTime(MATRIX_TIME);
  for (const s of sim.player.spells.slice()) sim.dev.removeSpell(s.id);
  sim.dev.grantSpell(spellId, level);
  const px = sim.player.x, pz = sim.player.z, w = sim.config.world;
  // fixed crowd slots: golden-angle spiral 3..11 m
  const slots: Array<[number, number]> = [];
  for (let k = 0; slots.length < MATRIX_CROWD && k < MATRIX_CROWD * 4; k++) {
    const a = k * 2.399963, r = 3 + 8 * Math.sqrt((k + 0.5) / MATRIX_CROWD);
    const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r;
    const ci = Math.floor((z + (w.cells * w.cell) / 2) / w.cell) * w.cells + Math.floor((x + (w.cells * w.cell) / 2) / w.cell);
    if (w.walk[ci] === 1) slots.push([x, z]);
  }
  let slotK = 0;
  const refill = () => {
    let n = aliveCount(sim), guard = 0;
    while (n < MATRIX_CROWD && guard++ < MATRIX_CROWD) { const [x, z] = slots[slotK++ % slots.length]; sim.dev.spawnEnemy(MATRIX_TYPE, x, z); n++; }
  };
  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  const steps = Math.round(seconds * STEPS_PER_S), k0 = sim.stats.kills;
  refill();
  for (let s = 0; s < steps; s++) {
    while (sim.pendingOffer) sim.skipOffer();
    if (s % 15 === 0) refill();
    sim.step(input);
    sim.drainEvents();
  }
  const view = sim.player.spells.find(v => v.id === spellId);
  const damage = Math.max(view?.damageDealt ?? 0, sim.stats.damageBySpell[spellId] ?? 0);
  return { dps: r2(damage / seconds), damage: Math.round(damage), kills: sim.stats.kills - k0 };
}

function median(v: number[]): number { const s = v.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

function runMatrix(seconds: number) {
  const levels = [1, 3, 5];
  const rows: Array<{ spell: string; level: number; dps: number; damage: number; kills: number; ratio: number; flag: string }> = [];
  console.log(`== DPS matrix: ${MATRIX_CROWD} ${MATRIX_TYPE} @${mmss(MATRIX_TIME)} HP scaling, invincible, noSpawn, ${seconds}s per cell`);
  for (const lv of levels) {
    const cells = BASE_SPELLS.map(d => ({ spell: d.id, level: lv, ...matrixCell(d.id, Math.min(lv, d.maxLevel), seconds) }));
    const med = median(cells.map(c => c.dps));
    for (const c of cells) {
      const ratio = med > 0 ? r2(c.dps / med) : 0;
      const flag = ratio > 1.6 ? 'HIGH' : ratio < 0.6 ? 'LOW' : '';
      rows.push({ ...c, ratio, flag });
    }
    console.log(`-- Lv${lv} (median ${r2(med)})`);
    for (const r of rows.filter(r => r.level === lv)) {
      console.log(`  ${r.spell.padEnd(15)} dps=${String(r.dps).padStart(8)} ratio=${r.ratio.toFixed(2)} kills=${String(r.kills).padStart(4)}${r.flag ? '  <-- ' + r.flag : ''}`);
    }
  }
  return { scenario: 'matrix', crowd: MATRIX_CROWD, type: MATRIX_TYPE, atTime: MATRIX_TIME, seconds, rows };
}

// ---- main ------------------------------------------------------------------------------------------------------
function main(): void {
  const a = parseArgs(process.argv.slice(2));
  if (a.perfEnemies > 0) {
    const res = perfScenario(a.perfEnemies, a.seconds);
    writeJson(a.out ?? join(OUT_DIR, `perf_${a.perfEnemies}.json`), res);
    return;
  }
  if (a.matrix) {
    const res = runMatrix(a.seconds);
    writeJson(a.out ?? join(OUT_DIR, 'matrix.json'), res);
    return;
  }
  if (a.determinism) {
    console.log(`== determinism: seed=${a.seed} bot=${a.bot} cards=${a.cards} minutes=${a.minutes} (x2)`);
    const r1 = runBot(a.seed, a.bot, a.cards, a.minutes, a.character, a.difficulty);
    const r2_ = runBot(a.seed, a.bot, a.cards, a.minutes, a.character, a.difficulty);
    const same = r1.hash === r2_.hash && r1.timeSurvived === r2_.timeSurvived && r1.kills === r2_.kills;
    console.log(`run1 hash=${r1.hash} t=${r1.timeSurvived} kills=${r1.kills} level=${r1.finalLevel}`);
    console.log(`run2 hash=${r2_.hash} t=${r2_.timeSurvived} kills=${r2_.kills} level=${r2_.finalLevel}`);
    console.log(same ? 'DETERMINISM OK' : 'DETERMINISM FAILED');
    if (!same) process.exit(1);
    return;
  }
  const results: RunResult[] = [];
  for (let k = 0; k < a.runs; k++) {
    const seed = a.runs > 1 ? `${a.seed}${k}` : a.seed;
    const r = runBot(seed, a.bot, a.cards, a.minutes, a.character, a.difficulty);
    printRun(r, a.quiet);
    results.push(r);
    if (a.runs > 1 || !a.out) writeJson(join(OUT_DIR, `${seed}_${a.bot}_${a.cards}.json`), r);
  }
  if (a.out) writeJson(a.out, a.runs > 1 ? results : results[0]);
  if (a.runs > 1) {
    const avg = (f: (r: RunResult) => number) => r2(results.reduce((s, r) => s + f(r), 0) / results.length);
    console.log(`== ${a.runs} runs: survived avg=${avg(r => r.timeSurvived)}s, kills/min avg=${avg(r => r.killsPerMin)}, victories=${results.filter(r => r.cause === 'victory').length}, deaths=${results.filter(r => r.cause === 'death').length}`);
  }
}

main();
