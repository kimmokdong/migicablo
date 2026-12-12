// Combat v3 measurement (docs/game/combat-v3-mana-reactions.md §5). One command, a table per policy:
//   npx tsx tools/sim/combatV3.ts [--seeds a,b,c] [--minutes 8] [--policies mono-fire,mixed-fire,...] [--json out.json]
// Policies (movement: kite; cards: the `balanced` scores with an element filter):
//   mono-<el>   the character of that element; only spells of that one element are ever taken (so only they are cast)
//   mixed-<el>  that character + up to 2 partner elements chosen for reactions with it; casting is reaction-aware
//   fuse-<el> (fuse-seeking: two parents to Lv5, then fuse; fills up to 4 spells) · nospike-<el> · late-<el> ·
//   noplan-<el> (a new player: always the FIRST offered card, no reroll) · pair-<partner>
// Boss option overrides (measurement only): --boss-hp × · --enrage s · --enrage-dmg /min · --p1-dmg × (phase 1) · --adds −N
//   --cal 'key=v;key=a/b/c' overrides any numeric CALAMITY or DIRECTOR field (fourth pass), e.g. --cal 'hpMul=1.3;enrageAfter=150'
// CV_TRACE=1 prints every pick, when a fusion first becomes eligible and per-spell casts / hits / damage per cast.
//               (bots.ts CAST_OPTS.reacts: aim mana spells where they would react, those spells go first)
// Columns: survival, kills, mana spent, kills per 100 mana, time < 20 % mana, held-rapid fire share (steps where a held
// rapid slot was off cooldown and actually cast — i.e. mana was not the blocker; cadence = casts ÷ (held seconds ÷
// cooldown), meaningful when the slot is held continuously, can exceed 100 % when it is held in bursts), damage shares (reactions, DoTs, top spell), mana income by source,
// time-to-kill medians (first player damage → death) of trash (base HP < 40) / mid / elite, and how many different
// elements hit an enemy before it died (share of kills with 1 / 2 / 3+).
import { createSim, type Sim } from '../../src/sim/sim';
import { EnemyState, type InputState, type OfferCard, type SpellSlotView, type SimApi } from '../../src/sim/api';
import { makeArenaWorld } from '../../src/world/testWorld';
import { CHARACTERS } from '../../src/data/characters';
import { ENEMY_TYPES } from '../../src/data/enemies';
import { DIRECTOR, CALAMITY } from '../../src/data/director';
import { REACTIONS, REACTION_PARAMS } from '../../src/data/reactions';
import { SPELLS, FUSIONS, CAST_PROFILES } from '../../src/data/spells/index';
import { pairKey } from '../../src/data/elements';
import type { ElementId } from '../../src/data/elements';
import { statusColumns } from '../../src/sim/statuses';
import { createBot, botInput, botObserve, createCardBot, scoreCard, wantsCatalyst, CAST_OPTS, REROLL_THRESHOLD } from './bots';

// ---- args
const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = arg('--seeds', 'cv-a,cv-b,cv-c').split(',');
const MINUTES = Number(arg('--minutes', '8'));
const POLICIES = arg('--policies', 'mono-fire,mono-ice,mono-lightning,mixed-fire,mixed-ice,mixed-lightning').split(',');
const JSON_OUT = arg('--json', '');
const DIFF = Number(arg('--difficulty', '1')) as 0 | 1 | 2;     // 1 = normal (0 = 순례)
const HURT = process.argv.includes('--hurt');
// --capacity: kill CAPACITY instead of survival — the player cannot die and the director's alive target is × 2.5, so
// kills are not capped by how many enemies spawn (at normal density every build clears the field and kills per mana
// then only measures thrift)
const CAPACITY = process.argv.includes('--capacity');
const LATE = Number(arg('--late', '11'));                         // late-<el>: no evolve / fuse before this minute
const BOSS_AT = Number(arg('--boss', '0'));                       // trigger the Calamity at this minute (0 = never)
const T1 = Number(arg('--t1', '7')), T2 = Number(arg('--t2', '13'));   // expected spike windows (minutes) for --spikes
const INVINCIBLE = CAPACITY;
// boss option overrides (measurement only, the game data is untouched): --boss-hp ×max HP · --enrage s · --enrage-dmg
// per minute (CALAMITY.enrageDamage) · --p1-dmg × pattern damage in phase 1 only · --adds −N adds per summon
const BOSS_HP = Number(arg('--boss-hp', '1')), BOSS_P1 = Number(arg('--p1-dmg', '1')), BOSS_ADDS = Number(arg('--adds', '0'));
if (argv.includes('--enrage')) CALAMITY.enrageAfter = Number(arg('--enrage', '240'));
if (argv.includes('--enrage-dmg')) CALAMITY.enrageDamage = Number(arg('--enrage-dmg', '0.6'));
if (BOSS_ADDS) CALAMITY.summonBase = Math.max(1, CALAMITY.summonBase - BOSS_ADDS);
// --cal k=v;k=v — override any numeric CALAMITY / DIRECTOR(boss*) field for a measurement (arrays as a/b/c)
for (const kv of arg('--cal', '').split(';').filter(Boolean)) {
  const [k, v] = kv.split('='); const val = v.includes('/') ? v.split('/').map(Number) : Number(v);
  if (k in CALAMITY) (CALAMITY as Record<string, unknown>)[k] = val;
  else if (k in DIRECTOR) (DIRECTOR as Record<string, unknown>)[k] = val;
  else throw new Error(`--cal: unknown key ${k}`);
}
if (CAPACITY) { const a = DIRECTOR.alive as unknown as number[]; for (let k = 0; k < a.length; k++) a[k] = Math.round(a[k] * 2.5); }
const HURT_BY: Record<string, number> = {};

/** Reaction partners per character element, best first (REACTIONS: the partner's hit or status reacts with ours). */
const PARTNERS: Record<string, ElementId[]> = {
  fire: ['water', 'lightning', 'wind', 'poison', 'ice'],
  ice: ['water', 'lightning', 'earth', 'fire', 'wind'],
  lightning: ['water', 'fire', 'gravity', 'ice', 'poison'],
};

// ---- status → reaction test (mirror of reactions.ts hasStatus; read-only)
type Cols = ReturnType<typeof statusColumns>;
function hasStatus(e: Cols, i: number, st: string): boolean {
  switch (st) {
    case 'freeze': return e.frozenT[i] > 0;
    case 'poison': return e.poisonN[i] > 0;
    case 'poison3': return e.poisonN[i] >= REACTION_PARAMS.toxicDetonation.minStacks;
    case 'wet': return e.wetT[i] > 0;
    case 'burn': return e.burnT[i] > 0;
    case 'curse': return e.curseT[i] > 0;
    case 'airborne': return e.airT[i] > 0;
    case 'shock': return e.shockT[i] > 0;
    case 'chill2OrFreeze': return e.chillAmt[i] >= 2 || e.frozenT[i] > 0;
    case 'groundedPull': return e.pullT[i] > 0 || e.groundedT[i] > 0;
  }
  return false;
}
function reactsNow(sim: SimApi, v: SpellSlotView, i: number): boolean {
  const e = statusColumns((sim as Sim).ctx.enemies);
  for (const r of REACTIONS) {
    if (r.element === 'heavy') { if (!v.elements.includes('earth')) continue; }
    else if (!v.elements.includes(r.element)) continue;
    if (r.id === 'evaporate') continue;           // a hit multiplier only, not worth steering for
    if (hasStatus(e, i, r.status)) return true;
  }
  return false;
}

// ---- one run
interface Row {
  policy: string; seed: string; survived: number; died: boolean; kills: number; manaSpent: number; kpm: number;
  lowMana: number; rapidFire: number; rapidHeldSteps: number; rapidCadence: number;
  dmgTotal: number; shareReaction: number; shareDot: number; topSpell: string; shareTop: number;
  manaIn: Record<string, number>; bossHurt: Record<string, number>; bossDmg: Record<string, number>; bossCast: string; bossPhaseEnd: number; bossDeath: Record<string, number> | null; bossFight: number; ttkT: Array<[number, string, number]>; bossTtk: number; bossStart: number; offerLog: Array<{ t: number; lv: number; reason: string; kinds: string[] }>; picks: Array<{ t: number; reason: string; kind: string }>; ttk: { trash: number[]; mid: number[]; elite: number[] }; elems: number[];
  spells: string[]; reactions: number; crowd: number; wardBreaks: number;
}

function median(a: number[]): number { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }

function run(policy0: string, seed: string): Row {
  let policy = policy0;
  // pair-<partner>: 재의 순례자 (fire) + exactly that one partner element (put into the run's element pool if the seed
  // left it out — measurement only); otherwise mono-<el> / mixed-<el> as before
  // fuse-<el>: like mixed, but it plays for a fusion — two spells to Lv5, never evolves, takes the fuse card first
  // nospike-<el>: mixed, never takes an evolve / fuse card · late-<el>: mixed, refuses them before --late minutes
  // noplan-<el>: a new player without a plan — always the FIRST offered card (no reroll, no banish), casting as mixed
  const fuseSeek = policy.startsWith('fuse-'), noSpike = policy.startsWith('nospike-'), late = policy.startsWith('late-');
  const noPlan = policy.startsWith('noplan-');
  if (fuseSeek || noSpike || late || noPlan) policy = 'mixed-' + policy.slice(policy.indexOf('-') + 1);
  const [mode0, el0] = policy.split('-') as ['mono' | 'mixed' | 'pair', ElementId];
  const pairWith = mode0 === 'pair' ? el0 : null;
  const mode: 'mono' | 'mixed' = mode0 === 'pair' ? 'mixed' : mode0;
  const el: ElementId = mode0 === 'pair' ? 'fire' : el0;
  const ch = Object.values(CHARACTERS).find(c => c.element === el);
  if (!ch) throw new Error(`no character for ${el}`);
  const sim = createSim({ seed, characterId: ch.id, difficulty: DIFF, world: makeArenaWorld(seed), dev: INVINCIBLE ? { invincible: true } : undefined });
  const mb = createBot(sim, 'kite', seed), cb = createCardBot('balanced', seed);
  CAST_OPTS.reacts = mode === 'mixed' ? reactsNow : null;
  const allowed = new Set<ElementId>([el]);
  const pool = sim.ctx.offers.pool;
  // the two best partners the run offers (a third partner element would only spread the level-ups thinner)
  if (pairWith && !pool.includes(pairWith)) pool.push(pairWith);
  const partners = pairWith ? [pairWith] : mode === 'mixed' ? PARTNERS[el].filter(p => pool.includes(p)).slice(0, 2) : [];
  // fuse-seek: the parents are the two highest-level spells of different elements whose pair has a fusion
  // (third pass) the parents are fixed: the first two base spells in slot order (the starter + the first partner taken)
  const fuseParents = (): string[] => {
    const sp = sim.player.spells.filter(v => v.tier === 0);
    for (let j = 1; j < sp.length; j++) if (sp[j].elements[0] !== sp[0].elements[0] && FUSIONS[pairKey(sp[0].elements[0], sp[j].elements[0])]) return [sp[0].id, sp[j].id];
    return sp.slice(0, 2).map(v => v.id);
  };
  const elementsOk = (els: readonly ElementId[]): boolean => {
    if (mode === 'mono') return els.every(x => x === el);
    // fuse-seek: the second spell (the other fusion parent) is a reaction partner as for mixed; fillers after it may be any element
    if (fuseSeek && sim.player.spells.length >= 2) return els.every(x => pool.includes(x));
    for (const x of els) if (!allowed.has(x)) {
      if (allowed.size >= 3 || !partners.includes(x)) return false;
    }
    return true;
  };
  const spellCard = (c: OfferCard) => c.kind === 'newSpell' || c.kind === 'spellLevel' || c.kind === 'evolve' || c.kind === 'fuse' || c.kind === 'legendary' || c.kind === 'replaceSpell';
  const score = (c: OfferCard) => {
    if (spellCard(c) && !elementsOk(c.elements)) return -Infinity;
    let s = scoreCard(cb, sim, c);
    // mixed: a new partner spell is the point of the policy (first partners preferred)
    if (mode === 'mixed' && c.kind === 'newSpell' && c.elements.some(x => !allowed.has(x)) && partners.includes(c.elements[0])) s += 30 - partners.indexOf(c.elements[0]) * 3;
    // mixed, like a sensible player: the starter + one primer + one detonator — no 4th spell; level-ups go into those.
    // fuse-seek (third pass): the two fusion parents get the level-ups, but the player keeps up to 4 spells — it fills
    // the other slots (any element) so the fusion, which merges two slots, never leaves it with one Lv1 spell
    if (mode === 'mixed' && c.kind === 'newSpell' && sim.player.spells.length >= (fuseSeek ? 4 : 3)) return -Infinity;
    if (fuseSeek && c.kind === 'spellLevel') {
      // parents first; a filler's level-up only once both parents are mastered (before that a passive beats it)
      const par = fuseParents(), done = par.length === 2 && par.every(id => sim.player.spells.find(v => v.id === id)?.mastered);
      s += par.includes(c.id) ? 25 : done ? -5 : -50;
    }
    if (mode === 'mixed' && (c.kind === 'spellLevel' || c.kind === 'evolve' || c.kind === 'fuse')) s += 15;
    const spike = c.kind === 'evolve' || c.kind === 'fuse' || c.kind === 'legendary';
    if (spike && (noSpike || (late && sim.time < LATE * 60))) return -Infinity;
    if (fuseSeek) { if (c.kind === 'evolve') return -Infinity; if (c.kind === 'fuse') s += 80; if (c.kind === 'spellLevel') s += 10; }
    return s;
  };
  const resolve = () => {
    for (let attempt = 0; attempt < 3 && sim.pendingOffer; attempt++) {
      const o = sim.pendingOffer;
      if (attempt === 0) offerLog.push({ t: sim.time, lv: sim.player.level, reason: o.reason, kinds: o.cards.map(c => c.kind === 'special' ? `special:${c.id}` : c.kind) });
      let best: OfferCard | null = null, bs = -Infinity;
      if (noPlan) { best = o.cards[0] ?? null; bs = best ? 0 : -Infinity; }
      else for (const c of o.cards) { const s = score(c); if (s > bs) { bs = s; best = c; } }
      if (!noPlan && (bs < REROLL_THRESHOLD || !best) && o.canReroll && sim.player.rerolls > 0 && attempt < 2) { const r0 = sim.player.rerolls; sim.rerollOffer(); if (sim.player.rerolls < r0) continue; }
      if (!best || bs === -Infinity) { sim.skipOffer(); return; }
      if (spellCard(best)) for (const x of best.elements) allowed.add(x);
      picks.push({ t: sim.time, reason: o.reason, kind: best.kind === 'special' ? `special:${best.id}` : best.kind });
      if (process.env.CV_TRACE) console.log(`  [${(sim.time / 60).toFixed(1)}m Lv${sim.player.level}] ${o.reason} pick ${best.kind}:${best.id} of [${o.cards.map(c => `${c.kind}:${c.id}=${score(c) === -Infinity ? 'x' : Math.round(score(c))}`).join(' ')}] | ${sim.player.spells.map(v => v.id + v.level).join(' ')}`);
      sim.chooseOffer(best.key);
      if (sim.pendingOffer === o) sim.skipOffer();
      return;
    }
    if (sim.pendingOffer) sim.skipOffer();
  };

  const offerLog: Array<{ t: number; lv: number; reason: string; kinds: string[] }> = [];
  const picks: Array<{ t: number; reason: string; kind: string }> = [];
  // per-enemy probe: first player damage time, distinct elements
  const first = new Map<number, { t: number; mask: number; cls: 'trash' | 'mid' | 'elite' }>();
  const ELI: Record<string, number> = {};
  const elBit = (x: string) => 1 << (ELI[x] ??= Object.keys(ELI).length);
  const ttk = { trash: [] as number[], mid: [] as number[], elite: [] as number[] };
  const elems = [0, 0, 0, 0];
  const ttkT: Array<[number, string, number]> = [];
  let bossT0 = -1, bossTtk = NaN, bossPhase = 1, bossDmgMul0 = -1;
  const bossHurt: Record<string, number> = {};
  const bossDmg: Record<string, number> = {};
  const hitsBy: Record<string, { n: number; d: number; casts: number }> = {};
  const bossRecent: Array<[number, string, number]> = [];
  // fifth pass: what the bot does in the fight — casts per spell, held-button steps per slot, low-mana share, distance
  const bossCasts: Record<string, number> = {}, bossHeld: Record<string, number> = {}; let bossSteps = 0, bossLow = 0, bossDist = 0;
  const ctx = sim.ctx;
  (ctx.hooks.onHit ??= []).push((c, i, spec, amount) => {
    if (spec.world || !(amount > 0)) return;
    if (spec.spellId && !spec.reaction && !spec.dot) { const h = (hitsBy[spec.spellId] ??= { n: 0, d: 0, casts: 0 }); h.n++; h.d += amount; }
    if (bossT0 >= 0 && c.enemies.elite[i] === 3) {     // damage to the boss by source (spell, or the reaction)
      const k = spec.reaction ? `rx:${REACTIONS[spec.fromReaction ?? 0]?.id ?? '?'}` : spec.dot ? `dot:${spec.spellId ?? '?'}` : (spec.spellId ?? '?');
      bossDmg[k] = (bossDmg[k] ?? 0) + amount;
    }
    const id = c.enemies.id[i];
    let r = first.get(id);
    if (!r) {
      const t = ENEMY_TYPES[c.enemies.type[i]];
      const cls = c.enemies.elite[i] > 0 ? 'elite' : (t.tier ?? (t.hp < 40 ? 'trash' : 'mid')) === 'trash' ? 'trash' : 'mid';
      r = { t: c.time, mask: 0, cls }; first.set(id, r);
    }
    for (const x of spec.elements) r.mask |= elBit(x);
  });
  ctx.hooks.onKill.push((c, i) => {
    if (c.enemies.elite[i] === 3 && bossT0 >= 0 && !Number.isFinite(bossTtk)) bossTtk = c.time - bossT0;
    const r = first.get(c.enemies.id[i]);
    if (!r) return;
    first.delete(c.enemies.id[i]);
    if (c.enemies.elite[i] === 3) return;
    ttk[r.cls].push(c.time - r.t);
    ttkT.push([c.time, r.cls, c.time - r.t]);
    let n = 0; for (let m = r.mask; m; m &= m - 1) n++;
    elems[Math.min(3, n)]++;
  });

  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  const steps = Math.round(MINUTES * 3600);
  let fuseSeen = false;
  let low = 0, n = 0, heldReady = 0, heldFired = 0, heldSec = 0, heldCasts = 0, crowdN = 0, crowdSum = 0;
  for (let k = 0; k < steps; k++) {
    if (process.env.CV_TRACE && k % 60 === 0 && !fuseSeen && sim.growthOptions!().some(g => g.fuse?.length)) { fuseSeen = true; console.log(`  [${(sim.time / 60).toFixed(1)}m] fusion eligible: ${sim.growthOptions!().flatMap(g => g.fuse ?? []).map(f => f.result).join(',')}`); }
    if (sim.pendingOffer) resolve();
    if (BOSS_AT > 0 && bossT0 < 0 && sim.time >= BOSS_AT * 60) {
      sim.dev.triggerBoss(); bossT0 = sim.time;
    }
    if (bossT0 >= 0 && sim.ctx.boss.active) {
      if (bossDmgMul0 < 0) {         // first step with the boss spawned (startBoss may be deferred): apply the overrides once
        bossDmgMul0 = sim.ctx.boss.dmgMul;
        const e = sim.ctx.enemies;
        if (BOSS_HP !== 1) for (let i = 0; i < e.count; i++) if (e.elite[i] === 3) { e.maxHp[i] *= BOSS_HP; e.hp[i] *= BOSS_HP; }
      }
      if (BOSS_P1 !== 1) sim.ctx.boss.dmgMul = bossDmgMul0 * (sim.ctx.boss.phase === 1 ? BOSS_P1 : 1);
    }
    if (sim.player.catalysts > 0 && !sim.pendingOffer && (noPlan || wantsCatalyst(cb, sim))) sim.useCatalyst();
    if (sim.ctx.progress.runOver || !sim.player.alive) break;
    botInput(mb, sim, input);
    // held rapid slots: seconds held and casts made (cadence share = casts / (held seconds / cooldown))
    const slots = ctx.spells.slots, views = sim.player.spells;
    const c0 = slots.map(s => s.castCount), ready = slots.map(s => s.cooldown - ctx.dt <= 0);
    const cb0 = bossT0 >= 0 && sim.ctx.boss.active ? slots.map(s => s.castCount) : null;
    sim.step(input);
    if (cb0) {
      bossSteps++;
      if (ctx.player.mana < ctx.player.maxMana * 0.2) bossLow++;
      const e = ctx.enemies; for (let i = 0; i < e.count; i++) if (e.elite[i] === 3) { bossDist += Math.hypot(e.x[i] - ctx.player.x, e.z[i] - ctx.player.z); break; }
      for (let s = 0; s < slots.length && s < cb0.length; s++) {
        const id = slots[s].id;
        bossCasts[id] = (bossCasts[id] ?? 0) + slots[s].castCount - cb0[s];
        if (((input.cast ?? 0) & (1 << s)) !== 0) bossHeld[id] = (bossHeld[id] ?? 0) + 1;
      }
    }
    for (let s = 0; s < slots.length && s < c0.length; s++) {
      if (views[s]?.input !== 'rapid' || !slots[s]) continue;
      const held = ((input.cast ?? 0) & (1 << s)) !== 0 || (ctx.spells.autoOn[s] && views[s].auto);
      if (!held) continue;
      heldSec += ctx.dt / Math.max(0.05, slots[s].cooldownMax); heldCasts += slots[s].castCount - c0[s];
      if (ready[s]) { heldReady++; if (slots[s].castCount > c0[s]) heldFired++; }
    }
    const evs = sim.drainEvents();
    for (const ev of evs) if (ev.t === 'reaction' && ev.kind !== 'wardBreak') { crowdN++; crowdSum += ev.count ?? 1; }
    // boss fight: who hurts the player (pattern fx at the hit's source point, else the nearest enemy), per phase
    if (bossT0 >= 0) for (const ev of evs) {
      if (ev.t === 'boss' && ev.phase) bossPhase = ev.phase;
      if (ev.t !== 'playerHit') continue;
      let src = 'other';
      const f = ctx.fx.active.find(q => q.alive && q.hostile && Math.abs(q.x - ev.x) < 0.6 && Math.abs(q.z - ev.z) < 0.6);
      if (f) src = f.kind;
      else {
        const e = ctx.enemies; let best = -1, bd = 1e9;
        for (let i = 0; i < e.count; i++) { if (e.state[i] !== EnemyState.Alive) continue; const d = Math.hypot(e.x[i] - ev.x, e.z[i] - ev.z); if (d < bd) { bd = d; best = i; } }
        if (best >= 0 && bd < 2) src = e.elite[best] === 3 ? 'boss body' : `add:${ENEMY_TYPES[e.type[best]].id}`;
      }
      const key = `P${bossPhase} ${src}`;
      bossHurt[key] = (bossHurt[key] ?? 0) + ev.amount;
      bossRecent.push([sim.time, src, ev.amount]);
    }
    if (HURT) for (const ev of evs) if (ev.t === 'playerHit') {       // --hurt: who hurts the player (nearest enemy)
      const e = ctx.enemies; let best = -1, bd = 1e9;
      for (let i = 0; i < e.count; i++) { if (e.state[i] !== EnemyState.Alive) continue; const d = Math.hypot(e.x[i] - ev.x, e.z[i] - ev.z); if (d < bd) { bd = d; best = i; } }
      const key = best < 0 ? '?' : `${e.elite[best] ? 'E:' : ''}${ENEMY_TYPES[e.type[best]].id}${bd > 3 ? '(far)' : ''}`;
      HURT_BY[key] = (HURT_BY[key] ?? 0) + ev.amount;
    }
    botObserve(mb, evs);
    const p = sim.player;
    n++; if ((p.mana ?? 0) < (p.maxMana ?? 100) * 0.2) low++;
  }
  CAST_OPTS.reacts = null;
  const st = sim.stats;
  if (process.env.CV_TRACE) for (const sl of sim.ctx.spells.slots) {
    const h = hitsBy[sl.id] ?? { n: 0, d: 0, casts: 0 };
    console.log(`  [end] ${sl.id}${sl.level}: casts ${sl.castCount} hits ${h.n} (${(h.n / Math.max(1, sl.castCount)).toFixed(2)}/cast) dmg ${Math.round(sl.damageDealt)} (${Math.round(sl.damageDealt / Math.max(1, sl.castCount))}/cast) mana ${CAST_PROFILES[sl.id]?.mana.at(-1)}`);
  }
  let total = 0, top = '', topD = 0;
  for (const [k, v] of Object.entries(st.damageBySpell)) { total += v; if (k !== 'dot' && k !== 'world' && k !== 'reaction' && v > topD) { topD = v; top = k; } }
  const spent = st.manaSpent ?? 0;
  let reactions = 0; for (const v of Object.values(st.reactionCounts)) reactions += v;
  return {
    policy: policy0, seed, survived: sim.time, died: !sim.player.alive, kills: st.kills, manaSpent: spent, kpm: spent > 0 ? st.kills / spent * 100 : Infinity,
    lowMana: low / Math.max(1, n), rapidFire: heldReady ? heldFired / heldReady : NaN, rapidHeldSteps: heldReady, rapidCadence: heldSec ? heldCasts / heldSec : NaN,
    dmgTotal: total, shareReaction: (st.damageReaction ?? 0) / Math.max(1, total), shareDot: (st.damageDot ?? 0) / Math.max(1, total), topSpell: top, shareTop: topD / Math.max(1, total),
    manaIn: { ...(st.manaIn ?? {}) }, offerLog, picks, ttkT, bossTtk, bossStart: bossT0, bossHurt, bossDmg, bossPhaseEnd: bossPhase,
    bossCast: bossSteps ? `${Object.keys(bossCasts).map(k => `${k} ${bossCasts[k]}c/${Math.round(100 * (bossHeld[k] ?? 0) / bossSteps)}%held`).join(' · ')} | mana<20% ${Math.round(100 * bossLow / bossSteps)}% | dist ${(bossDist / bossSteps).toFixed(1)} m` : '',
    bossDeath: !sim.player.alive && bossT0 >= 0 ? (() => { const o: Record<string, number> = {}; for (const [t, k, a] of bossRecent) if (t >= sim.time - 6) o[k] = (o[k] ?? 0) + a; return o; })() : null,
    bossFight: bossT0 >= 0 ? (Number.isFinite(bossTtk) ? bossTtk : sim.time - bossT0) : NaN, ttk, elems, spells: sim.player.spells.map(v => `${v.id}${v.level}`), reactions, crowd: crowdN ? crowdSum / crowdN : NaN, wardBreaks: st.reactionCounts.wardBreak ?? 0,
  };
}

// ---- table
const pct = (v: number) => Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—';
const f1 = (v: number) => Number.isFinite(v) ? v.toFixed(1) : '—';
const rows: Row[] = [];
for (const pol of POLICIES) for (const seed of SEEDS) { rows.push(run(pol, seed)); }
const mean = (a: number[]) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
console.log(`combat v3 measurement — ${MINUTES} min, seeds ${SEEDS.join(',')}, movement kite, difficulty ${DIFF}${CAPACITY ? ', CAPACITY (invincible, alive ×2.5)' : ''}`);
console.log('policy           surv  died kills  spent  k/100m  <20%m rapidOK cadence  react  dot  top(spell)            in/s: regen pass  hit kill react | TTK s trash mid elite | elems 1/2/3+  reactions crowd wardBrk');
for (const pol of POLICIES) {
  const rs = rows.filter(r => r.policy === pol);
  const sumIn = (k: string) => mean(rs.map(r => (r.manaIn[k] ?? 0) / Math.max(1, r.survived)));
  const tt = (k: 'trash' | 'mid' | 'elite') => median(rs.flatMap(r => r.ttk[k]));
  const el = [1, 2, 3].map(j => rs.reduce((s, r) => s + r.elems[j], 0));
  const elT = el.reduce((a, b) => a + b, 0) || 1;
  const tops = new Map<string, number>(); for (const r of rs) tops.set(r.topSpell, (tops.get(r.topSpell) ?? 0) + 1);
  const topName = [...tops.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  console.log([
    pol.padEnd(15), f1(mean(rs.map(r => r.survived)) / 60).padStart(5) + 'm', `${rs.filter(r => r.died).length}/${rs.length}`.padStart(4),
    String(Math.round(mean(rs.map(r => r.kills)))).padStart(5), String(Math.round(mean(rs.map(r => r.manaSpent)))).padStart(6),
    f1(mean(rs.map(r => r.kpm))).padStart(7), pct(mean(rs.map(r => r.lowMana))).padStart(6), pct(mean(rs.map(r => r.rapidFire))).padStart(7), pct(mean(rs.map(r => r.rapidCadence))).padStart(7),
    pct(mean(rs.map(r => r.shareReaction))).padStart(6), pct(mean(rs.map(r => r.shareDot))).padStart(4),
    `${pct(mean(rs.map(r => r.shareTop)))} ${topName}`.padEnd(21),
    '     ' + ['regen', 'passive', 'hit', 'kill', 'reaction'].map(k => f1(sumIn(k)).padStart(4)).join(' '),
    '|', [tt('trash'), tt('mid'), tt('elite')].map(v => f1(v).padStart(4)).join(' '),
    '|', el.map(v => pct(v / elT)).join('/'), '  ', String(Math.round(mean(rs.map(r => r.reactions)))), f1(mean(rs.map(r => r.crowd))), String(Math.round(mean(rs.map(r => r.wardBreaks)))),
  ].join(' '));
}
if (HURT) console.log('\ndamage taken by nearest enemy type:', Object.entries(HURT_BY).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${Math.round(v)}`).join(' · '));
console.log('\nper run: policy seed | spells at the end');
for (const r of rows) console.log(`  ${r.policy} ${r.seed} ${r.died ? `died ${f1(r.survived / 60)}m` : 'alive'} | ${r.spells.join(' ')}`);
if (process.argv.includes('--spikes')) {
  // pick pacing (first / second evolve-or-fuse pick), TTK of trash / mid before T1, T1–T2, after T2, boss TTK
  console.log(`\nspikes (T1 ${T1} min, T2 ${T2} min): policy | 1st spike min (median; per seed) | 2nd spike | TTK trash <T1 / T1–T2 / >T2 | TTK mid same | boss TTK s (median; per seed) | deaths`);
  const win = (r: Row, cls: string, a: number, b: number) => r.ttkT.filter(([t, c]) => c === cls && t >= a * 60 && t < b * 60).map(x => x[2]);
  for (const pol of POLICIES) {
    const rs = rows.filter(r => r.policy === pol);
    const sp = rs.map(r => r.picks.filter(p => p.kind === 'evolve' || p.kind === 'fuse' || p.kind === 'legendary').map(p => p.t / 60));
    const s1 = sp.map(x => x[0] ?? NaN), s2 = sp.map(x => x[1] ?? NaN);
    const tt = (cls: string) => [[0, T1], [T1, T2], [T2, 999]].map(([a, b]) => f1(median(rs.flatMap(r => win(r, cls, a, b))))).join(' / ');
    const bt = rs.map(r => r.bossTtk);
    // TTK in the 90 s before / after each run's first and second spike (trash and mid pooled with their medians)
    const around = (k: 0 | 1, cls: string) => {
      const pre: number[] = [], post: number[] = [];
      rs.forEach((r, j) => { const t = sp[j][k]; if (t === undefined) return; pre.push(...win(r, cls, t - 1.5, t)); post.push(...win(r, cls, t, t + 1.5)); });
      return `${f1(median(pre))}→${f1(median(post))}`;
    };
    console.log(`  ${pol.padEnd(14)} ${f1(median(s1.filter(Number.isFinite)))} (${s1.map(f1).join(' ')}) | ${f1(median(s2.filter(Number.isFinite)))} (${s2.map(f1).join(' ')}) | ${tt('trash')} | ${tt('mid')} | ${f1(median(bt.filter(Number.isFinite)))} (${bt.map(v => Number.isFinite(v) ? f1(v) : '—').join(' ')}) | ${rs.filter(r => r.died).length}/${rs.length} | around spikes (90 s before→after) 1st trash ${around(0, 'trash')} mid ${around(0, 'mid')} · 2nd trash ${around(1, 'trash')} mid ${around(1, 'mid')} | deaths at ${rs.filter(r => r.died).map(r => f1(r.survived / 60)).join(' ') || '—'}`);
  }
}
if (BOSS_AT > 0) {
  // boss detail: fight length vs the enrage clock (CALAMITY.enrageAfter s of pattern time ≈ fight time), damage taken by
  // source per phase, and for each death the last 6 s by source
  console.log(`\nboss detail (triggered at ${BOSS_AT} min; enrage after ${CALAMITY.enrageAfter} s of fight):`);
  for (const r of rows) {
    const top = Object.entries(r.bossHurt).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${Math.round(v)}`).join(' · ');
    const death = r.bossDeath ? ` | DIED in phase ${r.bossPhaseEnd}; last 6 s: ${Object.entries(r.bossDeath).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v)}`).join(' · ')}` : '';
    const tot = Object.values(r.bossDmg).reduce((a, b) => a + b, 0) || 1;
    const dealt = Object.entries(r.bossDmg).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${Math.round(v / tot * 100)}%`).join(' · ');
    console.log(`  ${r.policy} ${r.seed}: boss damage by source: ${dealt}`);
    if (r.bossCast) console.log(`  ${r.policy} ${r.seed}: in the fight: ${r.bossCast}`);
    console.log(`  ${r.policy} ${r.seed}: ${Number.isFinite(r.bossTtk) ? `killed in ${f1(r.bossTtk)} s` : `not killed (${f1(r.bossFight)} s, phase ${r.bossPhaseEnd})`} | hurt: ${top}${death}`);
  }
}
if (process.argv.includes('--offers')) {
  // offer starvation: level-up offers, when the first filler card appears, and what the picks went into
  console.log('\noffers (level-ups only): policy | level-ups | first filler min / player Lv | filler share of cards | picks: spells / passives / relic-type / filler / skipped');
  for (const pol of POLICIES) {
    const rs = rows.filter(r => r.policy === pol);
    const lu = rs.map(r => r.offerLog.filter(o => o.reason === 'levelUp'));
    const firstF = rs.map(r => r.offerLog.find(o => o.reason === 'levelUp' && o.kinds.some(k => k.startsWith('special:'))));
    const cards = lu.flat().flatMap(o => o.kinds), fill = cards.filter(k => k.startsWith('special:')).length;
    const kindOf = (k: string) => ['newSpell', 'spellLevel', 'evolve', 'fuse', 'legendary', 'replaceSpell'].includes(k) ? 'spell' : k.startsWith('newPassive') || k.startsWith('passiveLevel') ? 'passive' : k.startsWith('special:') ? 'filler' : 'relic';
    const pk = { spell: 0, passive: 0, relic: 0, filler: 0 } as Record<string, number>;
    for (const r of rs) for (const p of r.picks) if (p.reason === 'levelUp') pk[kindOf(p.kind)]++;
    const nLU = mean(lu.map(x => x.length)), nPick = (k: string) => f1(pk[k] / rs.length);
    const skipped = mean(rs.map((r, k) => lu[k].length - r.picks.filter(p => p.reason === 'levelUp').length));
    console.log(`  ${pol.padEnd(14)} ${f1(nLU)} | ${firstF.map(o => o ? `${f1(o.t / 60)}m/Lv${o.lv}` : 'none').join(' ')} | ${pct(fill / Math.max(1, cards.length))} | ${nPick('spell')} / ${nPick('passive')} / ${nPick('relic')} / ${nPick('filler')} / ${f1(skipped)}`);
  }
}
if (JSON_OUT) (await import('node:fs')).writeFileSync(JSON_OUT, JSON.stringify(rows, null, 1));
