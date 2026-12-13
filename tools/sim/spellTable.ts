// Spell VALUE harness (combat v3, 2026-12-12) — measures, never tunes.
//   npx tsx tools/sim/spellTable.ts --shard i/n --json part_i.json        (measure; shards run in parallel)
//   npx tsx tools/sim/spellTable.ts --merge a.json,b.json [--out tools/sim/out/spellTable.md]
//   npx tsx tools/sim/spellTable.ts --only fireball,miasma                  (quick look, prints the report)
//   npx tsx tools/sim/spellTable.ts --sanity id,id,… [--minutes 6]          (harness vs full bot runs)
//   npx tsx tools/sim/spellTable.ts --single [--out …] [--seconds 20]          (fifth pass: one large target — the real boss
//       pinned, patterns off; alone and with a small add trickle; dps, damage per mana, % of the tier median)
//
// Why this replaced the pinned table (now tools/sim/out/spellTable_pinned.md): dummies that never move or die made
// pulls / fear / knockback / traps / trails worthless, let a spell loop reactions on its own statuses forever, and
// measured every spell alone although the shipping character always holds 화염구. Here (one run = 30 s):
//  · real enemies of the current tiers (trash + mid wave, minute 5 stats, normal difficulty) spawn 15 m away in packs
//    and WALK at the player; the pack is refilled to S 4 / M 10 / L 20 alive; an elite case (one elite at a time);
//  · the player kites on a fixed deterministic circle (r 9 m) — or stands still in one case; never dies (HP pool 1e6)
//    so the damage it takes is measured; player level fixed at 10 (reaction power scales with it);
//  · aim = the centroid of the enemies within 3 m of the nearest enemy (what a player points at);
//  · value = enemy HP removed with overkill clipped (+ kills), per mana and per second; mana unlimited (refilled) or
//    regen-limited (starts full, base regen); allies / summons / delayed releases count through the HP they remove;
//  · control as its own columns: enemy-seconds disabled (freeze, stun / stagger, root, fear, airborne, stasis, sunk)
//    and slow-weighted enemy-seconds (Σ (1 − speed multiplier)), per mana — never turned into damage;
//  · team: the spell together with 화염구 (same level band) vs 화염구 alone, and — when fire has no reaction with the
//    spell — with a complementary base spell instead; spells that need a precondition get it supplied by a partner;
//  · reaction ownership is in force (a spell never detonates its own statuses), so solo numbers hold no self-reactions;
//  · 3 seeds for the main cells, median + spread, cells with spread > 35 % are marked ≈ (unreliable).
// The combined VERDICT is written at the top of the report.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSim, type Sim } from '../../src/sim/sim';
import { EnemyState, HitFlag, type InputState, type SimEvent } from '../../src/sim/api';
import { makeArenaWorld } from '../../src/world/testWorld';
import { SPELLS, SPELL_IDS, CAST_PROFILES, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT, spellMakesHeavy } from '../../src/data/spells';
import { REACTIONS, REACTION_PRIMERS } from '../../src/data/reactions';
import type { ElementId } from '../../src/data/elements';
import { createBot, botInput } from './bots';
import { bossDummy } from './bossDummy';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const DT = 1 / 60;
/** Dismiss every pending offer. A seal's world-law offer cannot be skipped (2026-12-12), so its first card is taken —
 *  `skipOffer` alone would loop forever on it. */
function clearOffers(sim: Sim): void {
  for (let guard = 0; sim.pendingOffer && guard < 64; guard++) {
    const o = sim.pendingOffer;
    if (o.canSkip) sim.skipOffer(); else if (o.cards.length) sim.chooseOffer(o.cards[0].key); else break;
  }
}
const SECONDS = 30;
const PACK = { S: 4, M: 10, L: 20, E: 1 } as const;
type Pack = keyof typeof PACK;
const WAVE = ['shardling', 'wisp', 'geode', 'dartling', 'shardling', 'splitter', 'wisp', 'bulwark', 'shardling', 'geode'];
const ELITES = ['sentinel', 'geode', 'bulwark'];
const SEEDS = ['a', 'b', 'c'];
const PLAYER_LEVEL = 10;
/** Spawn distance: far enough that traps / walls / trails matter, near enough that a strong build is not starved
 *  (the pack is topped up every 0.1 s, so kills are not capped by supply; the measured average alive is reported). */
const SPAWN_D = 10;
/** Spells that only work on something another spell provides: measured cold AND with the provider as partner. */
const PRECONDITION: Record<string, { partner: string; what: string }> = {
  toxicCondensate: { partner: 'miasma', what: 'Poison stacks / clouds to inhale' },
  toxicCurrent: { partner: 'miasma', what: 'Poisoned enemies to jump between' },
};

// ---- tiny deterministic RNG (tool side only)
function rng(seed: string): () => number {
  let h = 2166136261;
  for (let k = 0; k < seed.length; k++) h = Math.imul(h ^ seed.charCodeAt(k), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

export interface ArenaOut {
  hp: number; kills: number; spent: number; aliveAvg: number; casts: number; dmg: number; rxDmg: number; rxMana: number;
  disabled: number; slowed: number; taken: number; seconds: number; failMana?: number; failInvalid?: number; rxKinds?: Record<string, number>;
}
interface ArenaOpts {
  spells: Array<{ id: string; level: number }>; hold: string[]; pack: Pack; move: 'kite' | 'still'; mana: 'unl' | 'regen';
  seed: string; seconds?: number; hpMul?: number; real?: boolean;
  observe?: (sim: Sim, events: readonly SimEvent[]) => void;
}
/** Enemy toughness (× max HP) so the pack is not emptied faster than it arrives: with minute-5 HP a strong Lv5 / evolved
 *  / fused spell killed the topped-up pack as fast as it walked in, so stronger spells measured the SAME (supply cap,
 *  loophole found 2026-12-12). Env SV_HP overrides. Reported per run as aliveAvg.
 *  ×8 → ×24 (second pass, 2026-12-12): at ×8 the fused tier still saturated — tripling every damage key of a fusion
 *  raised its measured damage only ~40 %, and ×24 measured fusions 1.3–2.3× higher but bases only 1.2–1.45× (overkill). */
export const HP_MUL = Number(process.env.SV_HP ?? 24);

export function arena(o: ArenaOpts): ArenaOut {
  const extra = o.spells.filter(s => s.id !== 'fireball');
  const sim: Sim = createSim({ seed: `sv-${o.seed}`, characterId: 'emberPilgrim', difficulty: 1, world: makeArenaWorld('sv-arena'),
    dev: { noSpawn: true, invincible: false, startSpells: extra } });
  const fb = o.spells.find(s => s.id === 'fireball');
  const fbSlot = sim.ctx.spells.slots.find(s => s.id === 'fireball');
  if (fb && fbSlot) fbSlot.level = fb.level;
  // real: the second arena — minute-10 HP (×1), a 20-enemy pack topped up every 2 steps from 6 m: overkill and kill
  // thresholds count as in play (the ×8 arena under-penalises big hits on trash)
  sim.dev.setTime(o.real ? 600 : 300);
  const p = sim.ctx.player;
  const cx = p.x, cz = p.z;
  const R = rng(`${o.seed}-${o.pack}`);
  const e = sim.ctx.enemies;
  let mask = 0;
  for (const id of o.hold) { const k = sim.player.spells.findIndex(v => v.id === id); if (k < 0) throw new Error(`${id} not owned`); mask |= 1 << k; }
  const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: mask, targetX: cx, targetZ: cz + 5 };
  const out: ArenaOut = { hp: 0, kills: 0, spent: 0, aliveAvg: 0, casts: 0, dmg: 0, rxDmg: 0, rxMana: 0, disabled: 0, slowed: 0, taken: 0, seconds: o.seconds ?? SECONDS };
  const want = o.real ? PACK.L : PACK[o.pack];
  let wave = 0, theta = 0;
  const snapId: number[] = [], snapHp: number[] = [];
  const st = e as unknown as Record<string, Float32Array>;
  const spent0 = sim.stats.manaSpent ?? 0, rx0 = sim.stats.manaIn?.reaction ?? 0;
  const steps = Math.round(out.seconds / DT);
  for (let k = 0; k < steps; k++) {
    // refill the pack (a group arrives together from one direction)
    let alive = 0;
    for (let i = 0; i < e.count; i++) if (e.state[i] === EnemyState.Alive || e.state[i] === EnemyState.Spawning) alive++;
    if (alive < want && k % (o.real ? 2 : 6) === 0) {
      const a = R() * Math.PI * 2, d = o.real ? 6 : SPAWN_D;
      const gx = p.x + Math.cos(a) * d, gz = p.z + Math.sin(a) * d;
      for (let n = alive; n < want; n++) {
        const jx = (R() - 0.5) * 4, jz = (R() - 0.5) * 4;
        if (o.pack === 'E') {
          sim.dev.spawnEnemy(ELITES[wave++ % ELITES.length], gx + jx, gz + jz, { elite: 1 });
          (e as unknown as { ward: Uint8Array }).ward[e.count - 1] = 0;          // neutral elite (no ward)
        } else sim.dev.spawnEnemy(WAVE[wave++ % WAVE.length], gx + jx, gz + jz);
        const j = e.count - 1, m = o.hpMul ?? (o.real ? 1 : HP_MUL);
        e.maxHp[j] *= m; e.hp[j] *= m;
      }
    }
    // player: kite on a circle / stand
    if (o.move === 'kite') {
      theta += DT * 0.55;
      const tx = cx + Math.cos(theta) * 9, tz = cz + Math.sin(theta) * 9;
      const dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz) || 1;
      inp.moveX = dx / l; inp.moveZ = dz / l;
    }
    // aim: the cluster around the nearest enemy
    let ni = -1, nd = 1e9;
    for (let i = 0; i < e.count; i++) { if (e.state[i] !== EnemyState.Alive) continue; const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z); if (d < nd) { nd = d; ni = i; } }
    if (ni >= 0) {
      let sx = 0, sz = 0, c = 0;
      for (let i = 0; i < e.count; i++) if (e.state[i] === EnemyState.Alive && Math.hypot(e.x[i] - e.x[ni], e.z[i] - e.z[ni]) <= 3) { sx += e.x[i]; sz += e.z[i]; c++; }
      inp.targetX = sx / c; inp.targetZ = sz / c;
    }
    // snapshot HP (overkill clipping)
    snapId.length = 0; snapHp.length = 0;
    for (let i = 0; i < e.count; i++) if (e.state[i] === EnemyState.Alive) { snapId.push(e.id[i]); snapHp.push(e.hp[i]); }
    if (o.mana === 'unl') p.mana = p.maxMana;
    p.level = PLAYER_LEVEL; p.xp = 0;
    // the player must not die: `p.maxHp = 1e6` at the start is undone by the per-step stat refresh, so before this fix a
    // weak spell's run ENDED when the pack reached the player (the sanctumPrisms "cliff", 2026-12-12) — refill every step
    p.hp = p.maxHp;
    const hp0 = p.hp;
    sim.step(inp);
    clearOffers(sim);
    if (p.hp < hp0) out.taken += hp0 - p.hp;
    for (let s = 0; s < snapId.length; s++) {
      const i = e.id.indexOf(snapId[s]);
      if (i >= 0 && i < e.count && e.state[i] === EnemyState.Alive) { const d = snapHp[s] - e.hp[i]; if (d > 0) out.hp += d; }
      else { out.hp += snapHp[s]; out.kills++; }
    }
    const events = sim.drainEvents();
    o.observe?.(sim, events);
    for (const ev of events) {
      if (ev.t === 'hit') { out.dmg += ev.amount; if (ev.flags & HitFlag.Reaction) out.rxDmg += ev.amount; }
      else if (ev.t === 'cast' && o.hold.includes(ev.spellId)) out.casts++;
      else if (ev.t === 'reaction') { const rk = (out.rxKinds ??= {}); rk[ev.kind] = (rk[ev.kind] ?? 0) + (ev.count ?? 1); }
      else if (ev.t === 'castFail') { if (ev.reason === 'mana') out.failMana = (out.failMana ?? 0) + 1; else out.failInvalid = (out.failInvalid ?? 0) + 1; }
    }
    for (let i = 0; i < e.count; i++) if (e.state[i] === EnemyState.Alive) out.aliveAvg += 1 / steps;
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] !== EnemyState.Alive) continue;
      const dis = e.frozenT[i] > 0 || st.staggerT[i] > 0 || st.rootT[i] > 0 || st.fearT[i] > 0 || st.airT[i] > 0 || st.stasisT[i] > 0 || st.sunkT[i] > 0;
      if (dis) out.disabled += DT; else out.slowed += Math.max(0, 1 - (st.slowMul[i] ?? 1)) * DT;
    }
  }
  out.spent = (sim.stats.manaSpent ?? 0) - spent0;
  out.rxMana = (sim.stats.manaIn?.reaction ?? 0) - rx0;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Per spell-level measurement

export type Cell = { med: number; lo: number; hi: number; n: number };
function cell(v: number[]): Cell {
  const s = v.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { med: NaN, lo: NaN, hi: NaN, n: 0 };
  return { med: s[Math.floor(s.length / 2)], lo: s[0], hi: s[s.length - 1], n: s.length };
}
const per = (a: number, b: number) => (b > 0 ? a / b : NaN);
/** Main judgement mode: a realistic mana BUDGET — the pool starts full (100), base regeneration + reaction refunds,
 *  BUDGET_S seconds — so a cheap spell and a costly one are compared by what they actually deliver per second, and two
 *  spells held together share one pool. Unlimited-mana runs give the per-mana efficiency columns. */
const BUDGET_S = 45;

/** Value of a held set of spells (one spell, or a build of several) in the budget mode, 3 seeds, + the same next to
 *  화염구 (marginal: (set + 화염구) − 화염구 alone, same budget). */
export interface Val { rxKinds?: Record<string, number>; ids: string[]; pairPs: Cell; pairPsCl: Cell; hps: Cell; kps: Cell; ctrlPs: number; slowPs: number; teamPs: Cell; teamPsCl: Cell; hpsReal: Cell; rxShare: number; rxManaPs: number; spentPs: number; takenPrevPs: number }
/** T is measured against TWO fixed partners — 화염구 and 연쇄 번개 at the same band — and a set is not judged against a
 *  partner of its own line (a fire set has no "next to 화염구" value: that is the yardstick distortion closed 2026-12-12). */
export const LINES = { fb: ['fireball', 'hellfire'], cl: ['chainLightning', 'arcLash'] } as const;
const alone2 = new Map<string, ArenaOut[]>();
function partnerAlone(id: string, level: number): ArenaOut[] {
  const k = `${id}@${level}`;
  let v = alone2.get(k);
  if (!v) { v = SEEDS.map(s => arena({ spells: [{ id, level }], hold: [id], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S })); alone2.set(k, v); }
  return v;
}
const fbCache = new Map<string, ArenaOut[]>();
function fbAlone(level: number): ArenaOut[] {
  const k = `fb@${level}`;
  let v = fbCache.get(k);
  if (!v) { v = SEEDS.map(s => arena({ spells: [{ id: 'fireball', level }], hold: ['fireball'], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S })); fbCache.set(k, v); }
  return v;
}
export function value(spells: Array<{ id: string; level: number }>, fbLevel: number): Val {
  const ids = spells.map(s => s.id);
  const runs = SEEDS.map(s => arena({ spells, hold: ids, pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S }));
  const withFb = ids.includes('fireball') ? runs
    : SEEDS.map(s => arena({ spells: [...spells, { id: 'fireball', level: fbLevel }], hold: [...ids, 'fireball'], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S }));
  const fb = fbAlone(fbLevel);
  const T = BUDGET_S, n = runs.length;
  const clLv = fbLevel > 1 ? SPELLS.chainLightning.maxLevel : 1;
  const hasCl = ids.includes('chainLightning');
  const withCl = hasCl ? runs : SEEDS.map(s => arena({ spells: [...spells, { id: 'chainLightning', level: clLv }], hold: [...ids, 'chainLightning'], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S }));
  const cl = partnerAlone('chainLightning', clLv);
  const real = SEEDS.map(s => arena({ spells, hold: ids, pack: 'L', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S, real: true }));
  const sum = (a: ArenaOut[], f: (r: ArenaOut) => number) => a.reduce((t, r) => t + f(r), 0);
  return {
    ids, teamPsCl: cell(withCl.map((r, k) => (r.hp - cl[k].hp) / T)), hpsReal: cell(real.map(r => r.hp / T)),
    pairPs: cell(withFb.map(r => r.hp / T)), pairPsCl: cell(withCl.map(r => r.hp / T)),
    rxKinds: (() => { const o: Record<string, number> = {}; for (const r of runs) for (const [k, c] of Object.entries(r.rxKinds ?? {})) o[k] = (o[k] ?? 0) + c / (n * T); return o; })(),
    hps: cell(runs.map(r => r.hp / T)), kps: cell(runs.map(r => r.kills / T)),
    ctrlPs: sum(runs, r => r.disabled) / (n * T), slowPs: sum(runs, r => r.slowed) / (n * T),
    // what the set ADDS to a character holding 화염구: a set that already holds it is compared with 화염구 alone too, so a
    // fireball pair is not credited with fireball's own damage twice (harness loophole closed 2026-12-12)
    teamPs: cell(withFb.map((r, k) => (r.hp - fb[k].hp) / T)),
    rxShare: per(sum(withFb, r => r.rxDmg), sum(withFb, r => r.dmg)), rxManaPs: sum(withFb, r => r.rxMana) / (n * T),
    spentPs: sum(runs, r => r.spent) / (n * T),
    takenPrevPs: (sum(fb, r => r.taken) - sum(withFb, r => r.taken)) / (n * T),
  };
}

export interface Meas {
  id: string; level: number; band: 'first' | 'mid' | 'last'; tier: number; input: string; aim: string; elements: string[];
  cd: number; manaPerCast: number; casts: number;
  val: Val;                                        // budget mode (the verdict)
  val2?: { partner: string; why: string; teamPs: Cell; rxShare: number };   // with a complementary / precondition partner
  hpm: Cell; kpm: Cell; ctrlPm: number; slowPm: number; manaPerSec: number;   // unlimited mana, M pack: efficiency
  hpmS: number; hpmL: number; hpmStill: number; elitePs: number; elitePm: number; rxSolo: number;
  primes: string[]; detonates: string[]; note: string;
}

function reactsWith(id: string, el: ElementId): boolean {
  const d = SPELLS[id];
  const base = BASE_SPELL_BY_ELEMENT[el];
  const mine = new Set<string>(d.statuses);
  const theirs = new Set<string>(base ? SPELLS[base].statuses : []);
  for (const r of REACTIONS) {
    const needs = (s: Set<string>) => r.status === 'chill2OrFreeze' ? s.has('chill') || s.has('freeze') : r.status === 'poison3' ? s.has('poison')
      : r.status === 'groundedPull' ? s.has('pull') : s.has(r.status);
    const trig = (els: readonly string[]) => r.element === 'heavy' ? els.includes('earth') : els.includes(r.element);
    if (needs(mine) && trig([el])) return true;
    if (needs(theirs) && trig(d.elements)) return true;
  }
  return false;
}
const PARTNER_ORDER: ElementId[] = ['water', 'lightning', 'ice', 'poison', 'earth', 'gravity', 'wind', 'light', 'dark'];

function reactionsOf(id: string): { primes: string[]; detonates: string[] } {
  const d = SPELLS[id];
  const s = new Set<string>(d.statuses);
  const primes: string[] = [], detonates: string[] = [];
  for (const r of REACTIONS) {
    const ok = r.status === 'chill2OrFreeze' ? s.has('chill') || s.has('freeze') : r.status === 'poison3' ? s.has('poison')
      : r.status === 'groundedPull' ? s.has('pull') : s.has(r.status);
    if (ok) primes.push(r.id);
    if (r.element === 'heavy' ? spellMakesHeavy(id) : d.elements.includes(r.element as ElementId)) detonates.push(r.id);
  }
  void REACTION_PRIMERS;
  return { primes, detonates };
}

function measure(id: string, level: number): Meas {
  const d = SPELLS[id], prof = CAST_PROFILES[id];
  const band: Meas['band'] = level >= d.maxLevel ? 'last' : level === 1 ? 'first' : 'mid';
  const me = [{ id, level }];
  const fbLv = band === 'first' ? 1 : SPELLS.fireball.maxLevel;
  const val = value(me, fbLv);
  const unl = SEEDS.map(s => arena({ spells: me, hold: [id], pack: 'M', move: 'kite', mana: 'unl', seed: s }));
  const S = arena({ spells: me, hold: [id], pack: 'S', move: 'kite', mana: 'unl', seed: 'a' });
  const L = arena({ spells: me, hold: [id], pack: 'L', move: 'kite', mana: 'unl', seed: 'a' });
  const still = arena({ spells: me, hold: [id], pack: 'M', move: 'still', mana: 'unl', seed: 'a' });
  const el = arena({ spells: me, hold: [id], pack: 'E', move: 'kite', mana: 'unl', seed: 'a' });
  const sum = (f: (r: ArenaOut) => number) => unl.reduce((t, r) => t + f(r), 0);
  // a second partner: the precondition provider, or a complementary element when fire has no reaction with it
  let val2: Meas['val2'];
  const pre = PRECONDITION[id];
  const fireReacts = id === 'fireball' || reactsWith(id, 'fire');
  let partner = pre?.partner, why = pre ? `precondition: ${pre.what}` : '';
  if (!partner && !fireReacts) {
    const el2 = PARTNER_ORDER.find(x => !d.elements.includes(x) && BASE_SPELL_BY_ELEMENT[x] && reactsWith(id, x));
    if (el2) { partner = BASE_SPELL_BY_ELEMENT[el2]!; why = `fire has no reaction with it; ${el2} does`; }
  }
  if (partner && partner !== id) {
    const pLv = band === 'first' ? 1 : SPELLS[partner].maxLevel;
    const alone = SEEDS.map(s => arena({ spells: [{ id: partner!, level: pLv }], hold: [partner!], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S }));
    const both = SEEDS.map(s => arena({ spells: [...me, { id: partner!, level: pLv }], hold: [id, partner!], pack: 'M', move: 'kite', mana: 'regen', seed: s, seconds: BUDGET_S }));
    val2 = { partner, why, teamPs: cell(both.map((r, k) => (r.hp - alone[k].hp) / BUDGET_S)),
      rxShare: per(both.reduce((t, r) => t + r.rxDmg, 0), both.reduce((t, r) => t + r.dmg, 0)) };
  }
  const { primes, detonates } = reactionsOf(id);
  let note = '';
  if (unl[0].casts === 0) note = 'never cast';
  else if (sum(r => r.hp) < 1 && sum(r => r.disabled + r.slowed) > 1) note = 'control only';
  else if (sum(r => r.hp) < 1 && sum(r => r.spent) > 0) note = 'COSTS MANA, NOTHING MEASURABLE';
  else if (sum(r => r.spent) <= 0) note = 'NO MANA CHARGED';
  const spentAll = sum(r => r.spent);
  return {
    id, level, band, tier: d.tier, input: prof.input, aim: prof.aim, elements: d.elements, cd: d.levels[level - 1].cd,
    manaPerCast: per(spentAll, sum(r => r.casts)), casts: sum(r => r.casts) / unl.length,
    val, val2,
    hpm: cell(unl.map(r => per(r.hp, r.spent))), kpm: cell(unl.map(r => per(r.kills * 100, r.spent))),
    ctrlPm: per(sum(r => r.disabled), spentAll), slowPm: per(sum(r => r.slowed), spentAll), manaPerSec: spentAll / (unl.length * SECONDS),
    hpmS: per(S.hp, S.spent), hpmL: per(L.hp, L.spent), hpmStill: per(still.hp, still.spent),
    elitePs: el.hp / SECONDS, elitePm: per(el.hp, el.spent), rxSolo: per(sum(r => r.rxDmg), sum(r => r.dmg)),
    primes, detonates, note,
  };
}

// ---- builds at equal investment (fusions): picks and slots of each path
export interface BuildVal { key: string; spells: Array<{ id: string; level: number }>; val: Val }
/** Picks of each path, from the CURRENT level structure (base max level, evolved / fused max level): evolution =
 *  base to max + evolve + evolved levels; fusion = both bases to max + fuse (+ fused levels). With today's rows: 8 / 11 /
 *  13 / 10 / 16; with single-form evolved / fused spells it becomes 6 / 11 / 11 / 10 / 12. */
export function picks(fusionId: string, evoId: string | undefined, baseA: string, baseB: string) {
  const b = (id: string) => SPELLS[id].maxLevel;
  const evo = evoId ? b(baseA) + 1 + (b(evoId) - 1) : NaN;
  const fus1 = b(baseA) + b(baseB) + 1, fusL = fus1 + (b(fusionId) - 1);
  return { fus1, fusL, basePair: b(baseA) + b(baseB), evo, evoPair: NaN as number };
}
export function buildsForFusions(only?: string[]): BuildVal[] {
  const out: BuildVal[] = [];
  const evoOf = (b?: string) => EVOLUTIONS.find(x => x.from === b)?.to;
  for (const f of Object.values(FUSIONS)) {
    if (only && !only.includes(f.result)) continue;
    const ba = BASE_SPELL_BY_ELEMENT[f.a]!, bb = BASE_SPELL_BY_ELEMENT[f.b]!;
    const ea = evoOf(ba), eb = evoOf(bb);
    const fbLv = SPELLS.fireball.maxLevel;
    const pair = [{ id: ba, level: SPELLS[ba].maxLevel }, { id: bb, level: SPELLS[bb].maxLevel }];
    out.push({ key: `${f.result}:basePair`, spells: pair, val: value(pair, fbLv) });
    if (ea && eb) {
      const ep = [{ id: ea, level: SPELLS[ea].maxLevel }, { id: eb, level: SPELLS[eb].maxLevel }];
      out.push({ key: `${f.result}:evoPair`, spells: ep, val: value(ep, fbLv) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Report

const f0 = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '—');
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '—');
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const pc = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
export const medOf = (a: number[]) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const TIER: Record<number, string> = { 0: 'base', 1: 'evolved', 2: 'tier 2', 3: 'fused' };
export const unreliable = (c: Cell) => c.n >= 2 && Number.isFinite(c.med) && c.med > 0 && (c.hi - c.lo) / c.med > 0.35;
const show = (c: Cell, d = f1) => `${d(c.med)}${unreliable(c) ? ' ≈' : ''}`;

export const VERDICT = {
  wD: 0.55, wC: 0.2, wT: 0.25, capC: 3,
  text: 'V = 0.55 × D + 0.20 × min(3, C) + 0.25 × T, measured with a realistic mana BUDGET (pool 100 at the start, base ' +
    'regeneration + reaction refunds, 45 s, kiting, a 10-enemy pack of minute-5 trash + mid that keeps arriving), each part ÷ its ' +
    'median over the BASE spells at Lv5 (1.0 = a median Lv5 base spell): D = enemy HP removed per second ' +
    '(overkill clipped); C = (enemy-seconds disabled + 0.5 × slow-weighted enemy-seconds) per second; T = HP per second of the TEAM (the set + a fixed ' +
    'partner on one shared budget: reactions, set-up and mana competition included), the mean over 화염구 and 연쇄 번개 at the same ' +
    'band, each ÷ the median base-Lv5 team with that partner — a set is never judged next to a partner of its own line (화염구 / ' +
    '지옥불, 연쇄 번개 / 뇌격 사슬). The precondition partner is a separate column. V real-HP = the same with D from a second arena at minute-10 HP (×1, 20 enemies topped ' +
    'up every 2 steps from 6 m), where overkill counts; ⚖ = the two arenas disagree by > 1.5×. ' +
    'Builds of several spells (fusion parents held together) are measured the same way and normalised by the same medians.',
};
type Norm = { mD: number; mC: number; mT: number; mT2: number; mDr: number };
export function norms(rows: Meas[]): Norm {
  // the reference is the BASE spells at their last level (Lv5): a fixed yardstick that does not move when evolved /
  // fused spells are retuned (V 1.0 = a median Lv5 base spell)
  const last = rows.filter(r => r.tier === 0 && r.band === 'last');
  return {
    mD: medOf(last.map(r => r.val.hps.med)), mC: medOf(last.map(r => r.val.ctrlPs + 0.5 * r.val.slowPs)),
    // T is the TEAM total (set + partner, one budget) ÷ the median base-Lv5 team with the same partner: the marginal
    // (team − partner alone) was ill-conditioned once the arena player stopped dying (mostly mana redistribution)
    mT: medOf(last.filter(r => r.id !== 'fireball').map(r => r.val.pairPs?.med)),
    mT2: medOf(last.filter(r => r.id !== 'chainLightning').map(r => r.val.pairPsCl?.med)),
    mDr: medOf(last.map(r => r.val.hpsReal?.med)),
  };
}
export type Verdict = { V: number; D: number; C: number; T: number; Vr: number; Dr: number };
export function vOf(v: Val, n: Norm, team2?: number): Verdict {
  const D = (v.hps.med || 0) / n.mD, C = (v.ctrlPs + 0.5 * v.slowPs) / n.mC;
  const ids = v.ids ?? [];
  const parts: number[] = [];
  if (!ids.some(id => (LINES.fb as readonly string[]).includes(id))) parts.push((v.pairPs?.med || 0) / n.mT);
  if (v.pairPsCl && !ids.some(id => (LINES.cl as readonly string[]).includes(id))) parts.push((v.pairPsCl.med || 0) / n.mT2);
  const T = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  void team2;   // the precondition partner is reported in its own column (team2), not folded into T any more
  const Dr = (v.hpsReal?.med || 0) / n.mDr;
  const cv = VERDICT.wC * Math.min(VERDICT.capC, C) + VERDICT.wT * T;
  return { V: VERDICT.wD * D + cv, D, C, T, Vr: VERDICT.wD * Dr + cv, Dr };
}
export function verdicts(rows: Meas[]): Map<Meas, Verdict> {
  const n = norms(rows);
  const out = new Map<Meas, Verdict>();
  for (const r of rows) out.set(r, vOf(r.val, n, r.val2?.teamPs.med));
  return out;
}

export function report(rows: Meas[], builds: BuildVal[] = []): string {
  const V = verdicts(rows), N = norms(rows);
  const L: string[] = [];
  L.push('# Spell value table (combat v3) — measured', '');
  L.push('`npx tsx tools/sim/spellTable.ts` (method in the header of that file). Fire character, normal difficulty, minute-5');
  L.push('enemies walking at a kiting player, reaction ownership in force (a spell never detonates its own statuses).', '');
  L.push(`**Combined verdict.** ${VERDICT.text}`, '');
  L.push('Columns — budget mode (the verdict): hp/s, k/s (kills), ctrl/s · slow/s, +화염구 = HP/s added next to 화염구, team2 = the same');
  L.push('with the named partner, rx = reaction share of the damage with 화염구, mana/s spent. Efficiency (unlimited mana): hp/m');
  L.push('(median of 3 seeds; ≈ = spread > 35 %, unreliable), S / L / still = hp/m at 4 / 20 enemies / standing player, elite hp/s ·');
  L.push('hp/m (one elite at a time), ctrl/m. prevented = player damage taken per s with 화염구 alone − with the spell added. Flags');
  L.push('▲ / ▼ = V > 1.8× / < 1/1.8 of the group median (cell × tier, same band).', '');
  for (const band of (rows.some(r => r.band === 'mid') ? ['first', 'mid', 'last'] : ['first', 'last']) as Array<Meas['band']>) {
    const set = rows.filter(r => r.band === band || (band === 'last' && SPELLS[r.id].maxLevel === 1));
    L.push(`## ${band === 'first' ? 'Level 1' : band === 'mid' ? 'Middle levels' : 'Last level'}`, '');
    for (const input of ['rapid', 'tap', 'channel', 'sustained']) for (const t of [0, 1, 2, 3]) {
      const g = set.filter(r => r.input === input && r.tier === t);
      if (!g.length) continue;
      const m = medOf(g.map(r => V.get(r)!.V));
      L.push(`### ${input} · ${TIER[t]} — median V ${f2(m)}`, '');
      L.push('| spell | lv | el | V (D/C/T) | V real-HP | hp/s | k/s | ctrl/s · slow/s | +화염구 | team2 | rx | mana/s | hp/m | S / L / still | elite hp/s · hp/m | ctrl/m | prevented | flag |');
      L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const r of g.sort((x, y) => V.get(y)!.V - V.get(x)!.V)) {
        const v = V.get(r)!;
        const arenaFlag = v.Vr / v.V > 1.5 || v.Vr / v.V < 1 / 1.5 ? '⚖ arenas disagree' : '';
        const flag = [v.V > m * 1.8 ? '▲' : v.V < m / 1.8 ? '▼' : '', arenaFlag, r.note].filter(Boolean).join(' ');
        const t2 = r.val2 ? `${show(r.val2.teamPs, f0)} (${r.val2.partner})` : '';
        L.push(`| ${r.id} | ${r.level} | ${r.elements.join('+')} | ${f2(v.V)} (${f2(v.D)}/${f2(v.C)}/${f2(v.T)}) | ${f2(v.Vr)} | ${show(r.val.hps, f0)} | ${show(r.val.kps, f2)} | ${f2(r.val.ctrlPs)} · ${f2(r.val.slowPs)} | ${show(r.val.teamPs, f0)} | ${t2} | ${pc(r.val.rxShare)} | ${f1(r.val.spentPs)} | ${show(r.hpm)} | ${f1(r.hpmS)} / ${f1(r.hpmL)} / ${f1(r.hpmStill)} | ${f0(r.elitePs)} · ${f1(r.elitePm)} | ${f2(r.ctrlPm)} | ${f1(r.val.takenPrevPs)} | ${flag} |`);
      }
      L.push('');
    }
  }
  L.push('## Group medians of V', '', '| cell | band | base | evolved | fused | fused ÷ evolved |', '|---|---|---|---|---|---|');
  for (const band of ['first', 'last'] as const) for (const input of ['rapid', 'tap', 'channel', 'sustained']) {
    const g = (t: number) => medOf(rows.filter(r => r.band === band && r.input === input && r.tier === t).map(r => V.get(r)!.V));
    L.push(`| ${input} | ${band} | ${f2(g(0))} | ${f2(g(1))} | ${f2(g(3))} | ${f2(g(3) / g(1))} |`);
  }
  L.push('');
  if (builds.length) L.push(fusionInvestment(rows, builds, N, V));
  return L.join('\n');
}

/** Power-spike targets (user 2026-12-12: "융합하면 뽕맛 확 올라야" — evolved / fused spells are single forms and big
 *  jumps). evo: evolved ÷ its Lv5 base 1.6–1.9 · bp: fusion ÷ both Lv5 parents held together (reacting) 1.5–1.8 ·
 *  ep: fusion ÷ both parents' evolutions held together 0.9–1.05 · fusion ÷ the better single evolution: reported only. */
export const TARGETS = { evo: [1.6, 1.9], single: [1.4, Infinity], bp: [1.5, 1.8], ep: [0.9, 1.1] } as const;
// second pass (coordinator 2026-12-12): priority a ÷ better evolution ≥ 1.4 · b ÷ base pair 1.5–1.8 · c ÷ evo pair
// 0.9–1.1 (up to ~1.25 where a forces it) · d spread inside the fused tier 0.8–1.3× its median
export function fusionInvestment(rows: Meas[], builds: BuildVal[], N: Norm, V: Map<Meas, { V: number }>): string {
  const L: string[] = ['## Power spikes — evolutions and fusions (targets 1–4)', ''];
  L.push('Picks from the current level structure (`picks()`): base Lv5 = 5 picks; evolution = 5 + 1 = 6 picks, 1 slot; fusion =');
  L.push('5 + 5 + 1 = 11 picks, 1 slot (frees one); two evolutions kept = 12 picks, 2 slots; two Lv5 parents = 10 picks, 2 slots.');
  L.push('Pairs share one mana budget and react with each other (own-status rule applies per spell). ✓ in band · ↑ above · ↓ below.', '');
  const get = (id: string | undefined) => rows.find(r => r.id === id && r.level === SPELLS[r.id].maxLevel);
  const evoOf = (b?: string) => EVOLUTIONS.find(x => x.from === b)?.to;
  const mark = (x: number, [lo, hi]: readonly number[]) => !Number.isFinite(x) ? '—' : x < lo ? `${f2(x)} ↓` : x > hi ? `${f2(x)} ↑` : `${f2(x)} ✓`;
  L.push('### 1 · evolution ÷ its Lv5 base (1.6–1.9)', '', '| evolution | base | V evo | V base Lv5 | 4 |', '|---|---|---|---|---|');
  for (const e of EVOLUTIONS) {
    const a = get(e.from), b = get(e.to);
    if (!a || !b) continue;
    L.push(`| ${e.to} | ${e.from} | ${f2(V.get(b)!.V)} | ${f2(V.get(a)!.V)} | ${mark(V.get(b)!.V / V.get(a)!.V, TARGETS.evo)} |`);
  }
  L.push('', '### a–d · fusions (a: ÷ better evo ≥ 1.4 · b: ÷ base pair 1.5–1.8 · c: ÷ evo pair 0.9–1.1 · d: ÷ fused median 0.8–1.3)', '');
  L.push('| fusion | V | base pair (10 picks) | evo pair (12) | better evo (6) | b: ÷ base pair | c: ÷ evo pair | a: ÷ better evo | d: ÷ fused median | per pick ×10: fusion / evo pair / evo | per slot: fusion / evo pair / evo |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  const fusedMed = medOf(Object.values(FUSIONS).map(f => get(f.result)).filter(Boolean).map(r => V.get(r!)!.V));
  for (const f of Object.values(FUSIONS)) {
    const F = get(f.result);
    if (!F) continue;
    const ba = BASE_SPELL_BY_ELEMENT[f.a]!, bb = BASE_SPELL_BY_ELEMENT[f.b]!;
    const ea = get(evoOf(ba)), eb = get(evoOf(bb));
    const vE = Math.max(ea ? V.get(ea)!.V : 0, eb ? V.get(eb)!.V : 0), best = ea && eb ? (V.get(ea)!.V >= V.get(eb)!.V ? ea.id : eb.id) : ea?.id ?? eb?.id;
    const bp = builds.find(b => b.key === `${f.result}:basePair`), ep = builds.find(b => b.key === `${f.result}:evoPair`);
    const vBP = bp ? vOf(bp.val, N).V : NaN, vEP = ep ? vOf(ep.val, N).V : NaN;
    const v = V.get(F)!.V;
    const pk = picks(f.result, evoOf(ba), ba, bb), pkB = picks(f.result, evoOf(bb), bb, ba);
    L.push(`| ${f.result} | ${f2(v)} | ${f2(vBP)} | ${f2(vEP)} | ${f2(vE)} (${best}) | ${mark(v / vBP, TARGETS.bp)} | ${mark(v / vEP, TARGETS.ep)} | ${mark(v / vE, TARGETS.single)} | ${mark(v / fusedMed, [0.8, 1.3])} | ${f2(v / pk.fusL * 10)} / ${f2(vEP / (pk.evo + pkB.evo) * 10)} / ${f2(vE / Math.min(pk.evo, pkB.evo) * 10)} | ${f2(v)} / ${f2(vEP / 2)} / ${f2(vE)} |`);
  }
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
// Sanity check: harness ranking vs full bot runs (fire character holding 화염구 + the spell at its last level)

function sanity(ids: string[], minutes: number): string {
  const L: string[] = ['## Sanity check: harness vs full bot runs', ''];
  L.push(`Full runs: 재의 순례자 with 화염구 Lv5 + the spell at its last level, no other picks, normal difficulty, real director, kite bot,`);
  L.push(`${minutes} min, invincible (2 seeds). Compared: the harness budget-mode HP/s of the pair (spell + 화염구 Lv5) vs the bot`);
  L.push('run\'s kills per minute (the bot is mana-limited like the budget mode) — and kills per 100 mana for reference.', '');
  L.push('| spell | harness pair hp/s | bot kills / min | bot kills / 100 mana | bot spell share of damage |', '|---|---|---|---|---|');
  const res: Array<{ id: string; h: number; b: number }> = [];
  for (const id of ids) {
    const lv = SPELLS[id].maxLevel;
    const h = value(id === 'fireball' ? [{ id, level: lv }] : [{ id, level: lv }, { id: 'fireball', level: SPELLS.fireball.maxLevel }], SPELLS.fireball.maxLevel).hps.med;
    let kills = 0, spent = 0, share = 0;
    for (const seed of ['sa', 'sb']) {
      const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 1, world: makeArenaWorld(seed), dev: { invincible: true, startSpells: id === 'fireball' ? [] : [{ id, level: lv }] } });
      const fbs = sim.ctx.spells.slots.find(s => s.id === 'fireball'); if (fbs) fbs.level = SPELLS.fireball.maxLevel;
      const bot = createBot(sim, 'kite', seed);
      const steps = Math.round(minutes * 60 / DT);
      for (let k = 0; k < steps; k++) { sim.step(botInput(bot, sim)); clearOffers(sim); sim.drainEvents(); }
      kills += sim.stats.kills; spent += sim.stats.manaSpent ?? 0;
      const tot = sim.player.spells.reduce((x, v) => x + v.damageDealt, 0);
      share += (sim.player.spells.find(v => v.id === id)?.damageDealt ?? 0) / Math.max(1, tot) / 2;
    }
    res.push({ id, h, b: kills / (2 * minutes) });
    L.push(`| ${id} | ${f0(h)} | ${f1(kills / (2 * minutes))} | ${f2(kills / spent * 100)} | ${pc(share)} |`);
    console.log(`sanity ${id}: harness ${f0(h)} bot ${f1(kills / (2 * minutes))}/min ${f2(kills / spent * 100)}/100m share ${pc(share)}`);
  }
  const rank = (a: number[]) => { const s = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length); s.forEach(([, i], k) => (r[i] = k)); return r as number[]; };
  const rh = rank(res.map(r => r.h)), rb = rank(res.map(r => r.b)), n = res.length;
  const rho = 1 - 6 * rh.reduce((t, v, i) => t + (v - rb[i]) ** 2, 0) / (n * (n * n - 1));
  L.push('', `Spearman rank correlation harness vs bot: **${f2(rho)}** (1 = same order).`, '');
  return L.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
/** --levels first,last (default) · all · or explicit numbers "1,2" (clamped to each spell's max level) — so the harness
 *  measures any level structure (e.g. single-form evolved / fused spells). */
function levelsOf(id: string): number[] {
  const max = SPELLS[id].maxLevel, want = arg('--levels', 'first,last');
  if (want === 'all') return Array.from({ length: max }, (_, k) => k + 1);
  const out = new Set<number>();
  for (const t of want.split(',')) out.add(t === 'first' ? 1 : t === 'last' ? max : Math.min(max, Math.max(1, Number(t))));
  return [...out].sort((a, b) => a - b);
}
const MERGE = arg('--merge', '');
const SANITY = arg('--sanity', '');
const MAIN = !!process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (!MAIN) { /* imported (tests / scratch): no run */ } else if (process.argv.includes('--single')) {
  const txt = singleTarget(Number(arg('--seconds', '20')), arg('--only', ''));
  mkdirSync('tools/sim/out', { recursive: true });
  writeFileSync(arg('--out', 'tools/sim/out/spellTable_single.md'), txt);
  console.log(txt);
} else if (SANITY) {
  const txt = sanity(SANITY.split(','), Number(arg('--minutes', '6')));
  mkdirSync('tools/sim/out', { recursive: true });
  writeFileSync(arg('--out', 'tools/sim/out/spellTable_sanity.md'), txt);
  console.log(txt);
} else if (process.argv.includes('--builds')) {
  // fusion parent pairs (base Lv5 pair, evolution Lv3 pair), sharded like the spells
  const [si, sn] = arg('--shard', '0/1').split('/').map(Number);
  const ids = Object.values(FUSIONS).map(f => f.result).filter((_, k) => k % sn === si);
  const b = buildsForFusions(ids);
  writeFileSync(arg('--json', 'builds.json'), JSON.stringify(b));
  console.log(`builds: ${b.length}`);
} else if (MERGE) {
  const all = MERGE.split(',').flatMap(f => JSON.parse(readFileSync(f, 'utf8')) as Array<Meas | BuildVal>);
  const rows = all.filter((x): x is Meas => 'band' in x), builds = all.filter((x): x is BuildVal => 'key' in x);
  const out = arg('--out', 'tools/sim/out/spellTable.md');
  mkdirSync('tools/sim/out', { recursive: true });
  writeFileSync(out, report(rows, builds));
  console.log(`wrote ${out} (${rows.length} measurements)`);
} else {
  const only = arg('--only', '');
  const [si, sn] = arg('--shard', '0/1').split('/').map(Number);
  const ids = (only ? only.split(',') : SPELL_IDS).filter((_, k) => only || k % sn === si);
  const rows: Meas[] = [];
  for (const id of ids) {
    if (!CAST_PROFILES[id]) continue;
    for (const lv of levelsOf(id)) {
      const t0 = Date.now();
      try { rows.push(measure(id, lv)); } catch (err) { console.error(`${id} lv${lv}: ${(err as Error).stack}`); continue; }
      const r = rows[rows.length - 1];
      console.log(`${id} lv${lv}: hp/s ${show(r.val.hps, f0)} +fb ${show(r.val.teamPs, f0)} ctrl/s ${f2(r.val.ctrlPs)} hp/m ${show(r.hpm)} rx ${pc(r.val.rxShare)} ${r.note} [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
    }
  }
  const json = arg('--json', '');
  if (json) writeFileSync(json, JSON.stringify(rows));
  else console.log(report(rows));
}

// ---- fifth pass (2026-12-12): single-target / boss column ----------------------------------------------------------
// Every spell at its last level, held at the real Calamity (pinned at its core, patterns and summons off, 7 m away, mana
// refilled), alone and with a small add trickle (a shardling next to it every 2 s: kill refunds and reaction partners).
// dps = damage to the boss per second; dmg/mana = per mana spent. ratio = dps ÷ the median of its tier (base / evolved /
// fused) — < 0.5 is flagged: that form does next to nothing to the one boss of the game.
function singleTarget(seconds: number, only: string): string {
  const ids = only ? only.split(',') : SPELL_IDS.filter(id => CAST_PROFILES[id]);
  type R = { id: string; tier: number; dps: number; dpm: number; dpsA: number; dpmA: number };
  const rows: R[] = [];
  for (const id of ids) {
    const a = bossDummy(id, { seconds }), b = bossDummy(id, { seconds, adds: true });
    rows.push({ id, tier: SPELLS[id].tier, dps: a.dps, dpm: a.mana > 0 ? a.dmg / a.mana : 0, dpsA: b.dps, dpmA: b.mana > 0 ? b.dmg / b.mana : 0 });
  }
  const group = (t: number) => t === 0 ? 'base' : t === 1 ? 'evolved' : 'fused';
  const med = (xs: number[]) => { const v = xs.slice().sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : 0; };
  const meds: Record<string, number> = {};
  for (const g of ['base', 'evolved', 'fused']) meds[g] = med(rows.filter(r => group(r.tier) === g).map(r => Math.max(r.dps, r.dpsA)));
  const out: string[] = ['## Single target (the boss, pinned) — fifth pass', '',
    `${seconds} s per case, last level, 7 m, mana refilled. ratio = best of the two dps ÷ tier median ` +
    `(base ${meds.base.toFixed(0)} · evolved ${meds.evolved.toFixed(0)} · fused ${meds.fused.toFixed(0)} dps). ▼ = below 0.5.`, '',
    '| spell | tier | dps | dmg / mana | dps + adds | dmg / mana + adds | ratio |', '|---|---|---|---|---|---|---|'];
  for (const r of rows.sort((x, y) => x.tier - y.tier || Math.max(y.dps, y.dpsA) - Math.max(x.dps, x.dpsA))) {
    const ratio = Math.max(r.dps, r.dpsA) / Math.max(1, meds[group(r.tier)]);
    out.push(`| ${r.id} | ${group(r.tier)} | ${r.dps.toFixed(0)} | ${r.dpm.toFixed(1)} | ${r.dpsA.toFixed(0)} | ${r.dpmA.toFixed(1)} | ${ratio.toFixed(2)}${ratio < 0.5 ? ' ▼' : ''} |`);
  }
  return out.join('\n') + '\n';
}
