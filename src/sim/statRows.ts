import { chainMasteryBonus, isLaunch, isProjectile, shotCount, spreadPower } from '../data/spellTraits';
// Stat preview (2026-12-11; docs/FX_CONTRACT.md §9.3): the numbers the level-up cards and the pause screen show — spell
// stat rows (base from the level table, effective after the character / passives / relics / world), per-level tables,
// card previews (before / after), player stats and the run record.
//
// READ-ONLY: nothing here writes to the sim (no ctx field, no RNG draw, no event). Hypothetical loadouts (a passive one
// level higher, a relic added) are aggregated into scratch Mods objects.
//
// ONE SOURCE OF TRUTH — every effective number goes through the code the sim itself runs:
//   modifiers   mods.ts aggregateMods / modSources            (recomputeMods uses aggregateMods)
//   cast scalars spells/common.ts castScalars                  (beginCast: area / duration / extra / pierce / chains / speed)
//   which param scales how  data/spells/scaling.ts             (GENERATED from the behaviour sources by
//                                                               tools/sim/genSpellScaling.ts; a test fails when stale)
//   cooldown    spells/index.ts cooldownValue                  (cooldownFor)
//   mana        spells/index.ts manaValue                      (manaCostOf / channelDrain)
//   reticle     spells/index.ts reticleAoe                     (SpellSlotView.aoe)
//   damage      combat.ts computeHitDamage + tierBoost         (hitEnemy) on a neutral target: no resistance / weakness,
//               no armor, no status vulnerability, no crit (crit chance / damage are player rows)
// Not modelled (see §9.3): per-spell weather / time-of-day terms written inside a behaviour, numeric constants without a
// level param, enemy-dependent factors.
import type { Mods, SimCtx } from './ctx';
import type {
  CardPreview, OfferCard, RunRecord, SpellLevelTable, SpellRecord, SpellStats, StatKind, StatMod, StatRow, StatUnit,
} from './api';
import type { SpellDef } from '../data/defs';
import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../data/elements';
import { CAST_PROFILES, MANA, SPELLS, type CastProfile } from '../data/spells';
import { PARAM_SCALING, type ParamScale } from '../data/spells/scaling';
import { DPS_REF } from '../data/spells/dpsRef';
import { BALANCE } from '../data/balance';
import { COMBAT } from '../data/reactions';
import { DIRECTOR, difficultyXpMultiplier } from '../data/director';
import { MANA_PHASE } from '../data/environment';
import { PASSIVES } from '../data/passives';
import { RELICS, RELIC_GRANTS, RELIC_MAX_HP_MULTIPLIERS } from '../data/relics';
import { aggregateMods, createMods, modSources, type ModLoadout, type ModSource } from './mods';
import { castScalars } from './spells/common';
import { autoSlotCount, cooldownValue, manaValue, reticleAoe } from './spells/index';
import { computeHitDamage, tierBoost } from './combat';
import { manaPhaseElement, phaseDamageMul, weatherMul } from './environment';
import { fuseLosesRapid, OFFER_TUNING } from './offers';

// ---------------------------------------------------------------------------------------------------------------
// Loadouts

interface Loadout extends ModLoadout {
  mods: Mods;
  sources: ModSource[];
  maxHpMul: number;                    // aggregateMods result (relic multipliers × curse)
}
function loadout(ctx: SimCtx, lo: ModLoadout): Loadout {
  const mods = createMods();
  const maxHpMul = aggregateMods(ctx, lo, mods);
  return { ...lo, mods, sources: modSources(ctx, lo), maxHpMul };
}
function currentLoadout(ctx: SimCtx): Loadout {
  const o = ctx.offers;
  return loadout(ctx, { passives: o.passives.map(p => ({ id: p.id, level: p.level })), relics: o.relics.map(r => ({ id: r.id })), maxHpMultiplier: o.maxHpMultiplier });
}

/** One StatMod per source whose patch has `field` (op as given). */
function fromSources(lo: Loadout, field: keyof Mods & string, op: StatMod['op'], scale = 1): StatMod[] {
  const out: StatMod[] = [];
  for (const s of lo.sources) {
    const v = (s.patch as Record<string, unknown>)[field];
    if (typeof v !== 'number' || v === 0) continue;
    out.push(mod(s, op, v * scale));
  }
  return out;
}
function mod(s: ModSource, op: StatMod['op'], amount: number): StatMod {
  const m: StatMod = { source: s.source, id: s.id, op, amount };
  if (s.level !== undefined) m.level = s.level;
  return m;
}
/** Sources that grant rule `flag`. */
function ruleSources(lo: Loadout, flag: string): ModSource[] {
  return lo.sources.filter(s => s.patch.rules?.includes(flag));
}

// ---------------------------------------------------------------------------------------------------------------
// Row kinds (display hints)

const EXCLUDED = new Set(['cd', 'pw', 'split']);
const PRIMARY = new Set(['dmg', 'count', 'pierce', 'chains', 'radius', 'width', 'reach', 'length', 'life', 'dur', 'speed',
  'cooldown', 'manaCost', 'manaPerSec', 'aoe', 'tick']);
const COUNT_KEYS = new Set(['count', 'discs', 'ravens', 'skimmers', 'runes', 'vents', 'shards', 'bolts', 'comets', 'columns',
  'corridors', 'hands', 'heads', 'mirages', 'thralls', 'rays', 'planets', 'pylons', 'tethers', 'shades', 'frags', 'seeds',
  'arms', 'leaps', 'lines', 'rails', 'mirrors', 'pits', 'bombs', 'segments', 'throwN', 'hexN', 'passes', 'bounces', 'hits',
  'maxPits', 'cells', 'deathCells', 'chargeStacks', 'seedHops', 'spores', 'cap', 'stackCap', 'burstCap', 'perCap', 'arcMax', 'beams', 'wraiths', 'echoChain']);
const STATUS_KEYS = new Set(['burn', 'chill', 'poison', 'wet', 'curse', 'slow', 'stacks', 'burstStacks', 'deathStacks',
  'seed', 'fear', 'root', 'blind', 'stasis', 'shardChill', 'heat']);
const CHANCE_KEYS = new Set(['sprout', 'fork', 'restrike', 'falloff', 'exec', 'hpPct', 'mul', 'share', 'amp']);

function kindOf(key: string, sc: ParamScale | undefined, values: number[]): StatKind {
  switch (sc?.mod) {
    case 'extra': return 'count';
    case 'pierce': return 'pierce';
    case 'chains': return 'chains';
    case 'speed': return 'speed';
    case 'dur': return 'duration';
    case 'area': case 'areaSqrt': return /(radius|R$|core|corona|horizon|dilation|current)/.test(key) ? 'radius' : 'size';
  }
  if (key === 'risePerStack' || key === 'perStack') return 'percent';
  if (key === 'backDmg') return 'number';
  if (sc?.damage) return /[Dd]ps$/.test(key) ? 'dps' : 'damage';
  if (/[Dd]ps$/.test(key)) return 'dps';
  if (/[Dd]mg$/.test(key)) return 'damage';
  if (key === 'pierce' || /Pierce$/.test(key)) return 'pierce';
  if (key === 'chains') return 'chains';
  if (COUNT_KEYS.has(key)) return 'count';
  if (STATUS_KEYS.has(key)) return 'status';
  if (CHANCE_KEYS.has(key)) return 'chance';
  if (/^(life|dur|linger|pillar|pool|residue|overload)$|Life$|Dur$/.test(key)) return 'duration';
  if (/^(tick|period|interval|delay|charge|tele|lag)$|Every$|At$/.test(key)) return 'interval';
  if (/^(radius)$|R$|Radius$/.test(key)) return 'radius';
  if (/^(reach|width|length|out|depth|thick|spacing|range|travel|carry|backCarry|backwash)$|Len$|Range$/.test(key)) return 'size';
  if (/speed|Speed|drift|spin/.test(key)) return 'speed';
  if (values.length && values.every(v => v === 0 || v === 1)) return 'flag';
  return 'number';
}
const UNIT: Record<StatKind, StatUnit> = {
  damage: '', dps: '/s', count: '', pierce: '', chains: '', radius: 'm', size: 'm', duration: 's', interval: 's',
  cooldown: 's', mana: '', manaPerSec: '/s', speed: 'm/s', chance: '%', status: '', flag: '', percent: '%', number: '',
};
function row(key: string, kind: StatKind, base: number, value: number, mods: StatMod[], extra?: Partial<StatRow>): StatRow {
  const r: StatRow = { key, kind, unit: UNIT[kind], base, value, mods };
  if (PRIMARY.has(key)) r.primary = true;
  return Object.assign(r, extra);
}

// ---------------------------------------------------------------------------------------------------------------
// Spell rows

const S = { area: 1, dur: 1, extra: 0, pierce: 0, chains: 0, speed: 1 };
const PART = [new Float32Array(1), new Float32Array(2)];
const BONUS = [new Float32Array(1), new Float32Array(2)];
const SPLIT = [new Float32Array(1), new Float32Array(2)];

/** Effective damage of `amount` dealt by `def` at `level` (neutral target, no crit) — combat.ts computeHitDamage with the
 *  same multipliers hitEnemy builds for a hit of this spell (damage %, element %, split, mana phase, pw, tier boost). */
function damageValue(ctx: SimCtx, lo: Loadout, def: SpellDef, level: number, amount: number): number {
  const n = Math.min(2, Math.max(1, def.elements.length));
  const part = PART[n - 1], bonus = BONUS[n - 1], split = SPLIT[n - 1];
  const sp = def.levels[level - 1]?.split ?? 0.5;
  let phase = 1;
  for (let p = 0; p < n; p++) {
    const el = def.elements[p];
    part[p] = 1;
    bonus[p] = lo.mods.elemDamage[ELEMENTS[el].index];
    split[p] = n === 2 ? (p === 0 ? sp : 1 - sp) : 1;
    phase = Math.max(phase, phaseDamageMul(ctx, el));
  }
  const pw = def.levels[level - 1]?.pw;
  const spellMul = (pw ? pw : 1) + tierBoost(lo.mods, def);
  return computeHitDamage({
    amount, partMul: part, partBonus: bonus, partSplit: n === 2 ? split : undefined,
    damageMod: lo.mods.damage + (lo.mods.rules.has('chainMastery') ? chainMasteryBonus(def.id) : 0),
    statusMul: 1, envMul: phase, spellMul, armor: 0, takenMul: 1, critRoll: 1,
  }).damage;
}
function damageMods(ctx: SimCtx, lo: Loadout, def: SpellDef, level: number): StatMod[] {
  const out = fromSources(lo, 'damage', 'pct');
  const mastery = chainMasteryBonus(def.id);
  if (mastery) for (const s of ruleSources(lo, 'chainMastery')) out.push(mod(s, 'pct', mastery));
  const sp = def.levels[level - 1]?.split ?? 0.5;
  def.elements.forEach((el, p) => {
    const share = def.elements.length === 2 ? (p === 0 ? sp : 1 - sp) : 1;
    for (const s of lo.sources) {
      const v = s.patch.elemDamage?.[el];
      if (v) out.push(mod(s, 'pct', v * share));
    }
  });
  const pw = def.levels[level - 1]?.pw;
  if (pw && pw !== 1) out.push({ source: 'spell', id: 'pw', op: 'mul', amount: pw });
  for (const flag of ['evolveBoost', 'fusionBoost']) {
    const t = def.tier;
    if (flag === 'evolveBoost' ? t === 1 || t === 2 : t === 3 || t === 4) for (const s of ruleSources(lo, flag)) out.push(mod(s, 'pct', COMBAT.tierBoost));
  }
  let phase = 1;
  for (const el of def.elements) phase = Math.max(phase, phaseDamageMul(ctx, el));
  if (phase !== 1) out.push({ source: 'world', id: 'manaPhase', op: 'mul', amount: phase });
  return out;
}

function profileFor(id: string): CastProfile {
  return CAST_PROFILES[id] ?? { input: 'tap', aim: 'direction', shape: 'line', castType: 'aimed', range: 12, aoe: 0, mana: [0], anchor: '', prototype: false };
}

function spellStatsFor(ctx: SimCtx, lo: Loadout, def: SpellDef, levelIn: number): SpellStats {
  const level = Math.max(1, Math.min(def.maxLevel, Math.floor(levelIn)));
  const lv = def.levels[level - 1];
  const prof = profileFor(def.id);
  const m = lo.mods;
  castScalars(m, S);
  const rows: StatRow[] = [];
  // ---- cooldown (a channel has none: it is held, mana per second)
  if (prof.input !== 'channel') {
    const v = cooldownValue(ctx, m, def, level);
    const mods = fromSources(lo, 'cooldown', 'pct', -1);
    const phase = manaPhaseElement(ctx) === def.elements[0] ? MANA_PHASE.cooldown : 1;
    if (phase !== 1) mods.push({ source: 'world', id: 'manaPhase', op: 'mul', amount: phase });
    const dev = ctx.env ? ctx.env.deviceCast : 1;
    if (dev !== 1) mods.push({ source: 'world', id: 'device', op: 'mul', amount: dev });
    const raw = lo.sources.reduce((a, s) => a + (s.patch.cooldown ?? 0), 0);
    rows.push(row('cooldown', 'cooldown', lv.cd, v, mods, raw > 0.6 + 1e-9 ? { capped: true } : undefined));
  }
  // ---- mana
  const rawCost = lo.sources.reduce((a, s) => a + (s.patch.manaCost ?? 0), 0);
  const costCapped = rawCost > MANA.costCap + 1e-9 ? { capped: true } : undefined;
  const costBase = prof.mana[Math.min(prof.mana.length, level) - 1] ?? 0;
  if (prof.input === 'channel') {
    rows.push(row('manaPerSec', 'manaPerSec', costBase, manaValue(prof, level, m), fromSources(lo, 'manaCost', 'pct', -1), costCapped));
    rows.push(row('manaToStart', 'mana', MANA.channelMin, MANA.channelMin, []));
  } else {
    rows.push(row('manaCost', 'mana', costBase, manaValue(prof, level, m), costBase > 0 ? fromSources(lo, 'manaCost', 'pct', -1) : [], costBase > 0 ? costCapped : undefined));
  }
  rows.push(row('range', 'size', prof.range, prof.range, []));
  const aoeBase = reticleAoe(prof, def, level, null);
  if (aoeBase > 0) rows.push(row('aoe', 'radius', aoeBase, reticleAoe(prof, def, level, m), fromSources(lo, 'area', 'pct')));
  // ---- level params the behaviour reads (data/spells/scaling.ts)
  const sc = PARAM_SCALING[def.kind] ?? {};
  const launch = shotCount(def.id, lv);
  const spread = spreadPower(m.chains);
  const keys: string[] = [];
  for (const k of Object.keys(lv)) if (!EXCLUDED.has(k) && sc[k] && !keys.includes(k)) keys.push(k);
  for (const k of Object.keys(sc)) if (!EXCLUDED.has(k) && !keys.includes(k) && sc[k].def !== undefined && !sc[k].from && !(k in lv)) keys.push(k);
  for (const k of keys) {
    // 기본 해일에서는 진화 전용 역류·붕괴의 기본값을 표시하지 않는다.
    if (def.kind === 'tidalWave' && !lv.backwash && (k.startsWith('back') || k === 'breaker')) continue;
    const p = sc[k];
    const rayCount = launch > 0 && ['beams','rays','rails'].includes(k);
    const base = rayCount ? launch : k in lv ? lv[k] : (p.def as number);
    const kind = kindOf(k, p, def.levels.map(l => l[k] ?? p.def ?? 0));
    let value = base, mods: StatMod[] = [], extra: Partial<StatRow> | undefined;
    if (k === 'backDmg' || k === 'crash' || k === 'breaker') extra = { unit: 'x' };
    if (rayCount) {
      value = base * (1 + S.extra); mods = fromSources(lo,'projectiles','pct');
    } else if ((def.id === 'blackFlame' && k === 'leapR') || (def.id === 'plagueSpores' && k === 'burstR')) {
      value = base * (S.area + 0.25 * spread);
      mods = fromSources(lo,'area','pct').concat(fromSources(lo,'chains','pct').map(v => ({...v,amount:v.amount * 0.25})));
    } else if ((def.id === 'blackFlame' && k === 'leaps') || (def.id === 'plagueSpores' && k === 'burstCap') ||
               (def.id === 'plagueFlood' && k === 'deathCells') || (def.id === 'fungalColony' && k === 'sprout')) {
      value = base + (k === 'sprout' ? 0.15 * spread : Math.floor(spread * (k === 'leaps' ? 1 : 4)));
      if (value !== base) mods = fromSources(lo,'chains','pct').map(v => ({...v,op:'add',amount:(value-base)*v.amount/m.chains}));
    } else if (k === 'puddleR' && def.id === 'stormDeluge' && m.rules.has('rainCore')) {
      value = base * Math.sqrt(S.area);
      mods = fromSources(lo, 'area', 'pct');
    } else if (k === 'falloff' && (def.id === 'chainLightning' || def.id === 'arcLash') && m.rules.has('chainMastery')) {
      value = (1 + base) / 2;
      mods = ruleSources(lo, 'chainMastery').map(s => mod(s, 'add', value - base));
    } else if ((def.id === 'eyeOfStorm' || def.id === 'galeBlades') && k === 'radius') {
      value = base * (def.id === 'eyeOfStorm' ? Math.sqrt(S.area) : S.area);
      mods = fromSources(lo,'area','pct');
    } else if (def.id === 'hellfire' && k === 'radius') {
      value = base * S.area * Math.sqrt(1+m.projectileWidth);
      mods = fromSources(lo,'area','pct').concat(fromSources(lo,'projectileWidth','pct'));
    } else if (k === 'width' && ['prismRay','sanctumPrisms','flashRail'].includes(def.id)) {
      value = base * S.area * (1 + m.projectileWidth);
      mods = fromSources(lo,'area','pct').concat(fromSources(lo,'projectileWidth','pct'));
    } else if (k === 'width' && (def.id === 'frostLances' || def.id === 'glacierLances')) {
      value = base * (1 + m.projectileWidth); mods = fromSources(lo, 'projectileWidth', 'pct');
    } else switch (p.mod) {
      case 'area': value = base * S.area; mods = fromSources(lo, 'area', 'pct'); break;
      case 'areaSqrt': value = base * Math.sqrt(S.area); mods = fromSources(lo, 'area', 'pct'); break;
      case 'dur': value = base * S.dur; mods = fromSources(lo, 'duration', 'pct'); break;
      case 'speed': if (isProjectile(def.id)) { value = base * S.speed; mods = fromSources(lo, 'projSpeed', 'pct'); } break;
      case 'extra': if (isProjectile(def.id) && ['count','skimmers','discs'].includes(k)) {
        value = base * (1 + S.extra); mods = fromSources(lo, 'projectiles', 'pct');
      } break;
      case 'pierce': value = base * (1 + S.pierce); mods = fromSources(lo, 'pierce', 'pct'); break;
      case 'chains': value = base * (1 + S.chains); mods = fromSources(lo, 'chains', 'pct'); break;
      default:
        if (p.damage) { value = damageValue(ctx, lo, def, level, base); mods = damageMods(ctx, lo, def, level); }
        else if (k === 'burn') { value = base * (1 + m.statusPotency); mods = fromSources(lo, 'statusPotency', 'pct'); }
    }
    // a param both scaled and dealt as damage (rare): apply the damage multiplier on top
    if (p.mod && p.damage) { value = damageValue(ctx, lo, def, level, value); mods = mods.concat(damageMods(ctx, lo, def, level)); }
    rows.push(row(k, kind, base, value, mods, extra));
  }
  if (launch && !rows.some(r => ['count','discs','skimmers','beams','rays','rails'].includes(r.key))) {
    rows.push(row('count', 'count', launch, launch * (1 + S.extra), fromSources(lo,'projectiles','pct')));
  }
  // ---- per-cast total (combat v3 UI request): `dmg` is per projectile / bolt when the spell has a `count` (or
  // `bolts`) that changes with level — dmg × count, so a level-up that adds a projectile never reads as a downgrade
  const dmgRow = rows.find(r => r.key === 'dmg');
  for (const ck of ['count', 'bolts', 'skimmers', 'discs']) {
    const cRow = rows.find(r => r.key === ck);
    if (!dmgRow || !cRow || !def.levels.some(l => (l[ck] ?? 1) !== (def.levels[0][ck] ?? 1)) && cRow.value === cRow.base) continue;
    // galeBlades / eyeOfStorm: `count` is the number of visible blades and each hit deals dmg × count / 3 (one hit
    // per enemy per `rehit` s) — the per-cast row is that per-hit value, not dmg × count (fixed 2026-12-12)
    const per = def.kind === 'galeBlades' || def.kind === 'eyeOfStorm' ? 1 / 3 : 1;
    const weight = isLaunch(def.id) ? cRow.base + (cRow.value - cRow.base) * .65 : cRow.value;
    rows.push(row('dmgPerCast', 'damage', dmgRow.base * cRow.base * per, dmgRow.value * weight * per, dmgRow.mods.concat(cRow.mods)));
    break;
  }
  // ---- sustained damage per second (2026-12-12, FX_CONTRACT §9.10): the spell's MEASURED damage per second in the
  // reference fight (dpsRef.ts, written offline by tools/sim/writeDpsRef.ts — never simulated at runtime) × the live
  // damage multiplier of this loadout (passives, relics, element bonus, world phase). Same cadence-honest number for
  // every cell; omitted for control-tagged forms and spells without a reference.
  const ref = DPS_REF[def.id]?.[level - 1];
  if (ref !== undefined && ref > 0 && !def.tags?.includes('control')) {
    const pw = def.levels[level - 1]?.pw ?? 1;
    rows.push(row('dpsSustained', 'damage', ref, ref * damageValue(ctx, lo, def, level, 1) / pw, damageMods(ctx, lo, def, level)));
  }
  // ---- statuses the spell applies: duration multiplier (applyStatus) and, for Burn / Poison, the potency multiplier
  for (const st of def.statuses) {
    let dur = 1 + m.statusDuration;
    const mods = fromSources(lo, 'statusDuration', 'pct');
    const rule = st === 'burn' ? 'burnDuration' : st === 'chill' ? 'longChill' : st === 'shock' ? 'longShock' : '';
    const ruleMul = st === 'burn' ? 1.15 : 1.2;
    if (rule) for (const s of ruleSources(lo, rule)) { dur *= ruleMul; mods.push(mod(s, 'mul', ruleMul)); }
    if (st === 'burn') { const w = weatherMul(ctx, 'burnDuration'); if (w !== 1) { dur *= w; mods.push({ source: 'world', id: 'weather', op: 'mul', amount: w }); } }
    rows.push(row(`statusDuration.${st}`, 'status', 1, dur, mods, { unit: 'x' }));
    if (st === 'burn' || st === 'poison') {
      let pot = 1 + m.statusPotency;
      const pm = fromSources(lo, 'statusPotency', 'pct');
      if (st === 'burn') { const w = weatherMul(ctx, 'burnDps'); if (w !== 1) { pot *= w; pm.push({ source: 'world', id: 'weather', op: 'mul', amount: w }); } }
      rows.push(row(`statusPotency.${st}`, 'status', 1, pot, pm, { unit: 'x' }));
    }
  }
  return {
    id: def.id, level, maxLevel: def.maxLevel, tier: def.tier, elements: def.elements, input: prof.input, aim: prof.aim,
    rows, lines: [...(def.levelLines[level - 1] ?? [`${def.i18n}.lv${level}`])],
  };
}

function ownedLevel(ctx: SimCtx, id: string): number {
  const s = ctx.spells.slots.find(x => x.id === id);
  return s ? s.level : 0;
}

export function spellStats(ctx: SimCtx, id: string, level?: number): SpellStats | null {
  if (!Object.hasOwn(SPELLS, id)) return null;
  return spellStatsFor(ctx, currentLoadout(ctx), SPELLS[id], level ?? (ownedLevel(ctx, id) || 1));
}

export function spellLevelTable(ctx: SimCtx, id: string): SpellLevelTable | null {
  if (!Object.hasOwn(SPELLS, id)) return null;
  const def = SPELLS[id], lo = currentLoadout(ctx);
  const levels: SpellLevelTable['levels'] = [];
  for (let l = 1; l <= def.maxLevel; l++) {
    const stats = spellStatsFor(ctx, lo, def, l);
    const prev = levels[l - 2]?.stats;
    const changed = prev ? stats.rows.filter(r => { const q = prev.rows.find(x => x.key === r.key); return !q || q.base !== r.base; }).map(r => r.key) : [];
    levels.push({ level: l, stats, changed });
  }
  return { id, maxLevel: def.maxLevel, ownedLevel: ownedLevel(ctx, id), levels };
}

// ---------------------------------------------------------------------------------------------------------------
// Player rows

function playerRowsFor(ctx: SimCtx, lo: Loadout, opts?: { grant?: { rerolls?: number; banishes?: number; shards?: number }; heal?: number }): StatRow[] {
  const m = lo.mods, pl = ctx.player, rows: StatRow[] = [];
  const pct = (key: string, field: keyof Mods & string, base = 0, extra?: Partial<StatRow>) =>
    rows.push(row(key, 'percent', base, base + (m[field] as number), fromSources(lo, field, 'pct'), extra));
  const sum = (field: string) => lo.sources.reduce((a, s) => a + ((s.patch as Record<string, number | undefined>)[field] ?? 0), 0);
  // ---- spell power
  pct('damage', 'damage');
  rows.push(row('cooldownReduction', 'percent', 0, m.cooldown, fromSources(lo, 'cooldown', 'pct'), sum('cooldown') > 0.6 + 1e-9 ? { capped: true } : undefined));
  pct('area', 'area'); pct('duration', 'duration'); pct('projSpeed', 'projSpeed');
  pct('projectiles','projectiles'); pct('projectileWidth','projectileWidth'); pct('pierce','pierce'); pct('chains','chains');
  rows.push(row('critChance', 'percent', COMBAT.critChance, Math.min(1, COMBAT.critChance + m.critChance), fromSources(lo, 'critChance', 'pct')));
  rows.push(row('critDamage', 'number', COMBAT.critMul, COMBAT.critMul + m.critMul, fromSources(lo, 'critMul', 'add'), { unit: 'x' }));
  pct('statusPotency', 'statusPotency'); pct('statusDuration', 'statusDuration'); pct('reactionPotency', 'reactionPotency');
  for (const el of ELEMENT_IDS) {
    const v = m.elemDamage[ELEMENTS[el].index];
    const mods: StatMod[] = [];
    for (const s of lo.sources) { const a = s.patch.elemDamage?.[el]; if (a) mods.push(mod(s, 'pct', a)); }
    if (v !== 0 || mods.length) rows.push(row(`elemDamage.${el}`, 'percent', 0, v, mods));
  }
  // ---- survival
  const flatHp = lo.sources.reduce((a, s) => a + (s.patch.maxHp ?? 0), 0);
  const maxHp = Math.max(1, (pl.baseMaxHp + flatHp) * lo.maxHpMul);
  const hpMods = fromSources(lo, 'maxHp', 'add');
  for (const r of lo.relics) { const k = RELIC_MAX_HP_MULTIPLIERS[r.id]; if (k !== undefined) hpMods.push({ source: 'relic', id: r.id, op: 'mul', amount: k }); }
  if (lo.maxHpMultiplier !== 1) hpMods.push({ source: 'curse', id: 'maxHp', op: 'mul', amount: lo.maxHpMultiplier });
  rows.push(row('maxHp', 'number', pl.baseMaxHp, maxHp, hpMods, { primary: true }));
  const ratio = pl.maxHp > 0 ? pl.hp / pl.maxHp : 1;
  const hpNow = Math.min(maxHp, maxHp * Math.min(1, Math.max(0, ratio)) + (opts?.heal ?? 0) * maxHp);
  rows.push(row('hp', 'number', pl.hp, hpNow, [], { primary: true }));
  const diffRegen = DIRECTOR.difficulties[ctx.cfg.difficulty]?.regen ?? 0;
  const regenMods = fromSources(lo, 'regen', 'add');
  rows.push(row('regen', 'number', diffRegen, diffRegen + m.regen, regenMods, { unit: '/s' }));
  const armor = Math.min(BALANCE.maxArmor, Math.max(0, BALANCE.playerArmor + m.armor));
  rows.push(row('armor', 'percent', BALANCE.playerArmor, armor, fromSources(lo, 'armor', 'pct'), sum('armor') > BALANCE.maxArmor + 1e-9 ? { capped: true } : undefined));
  rows.push(row('shield', 'number', pl.shield, Math.min(pl.shield, maxHp * BALANCE.maxShieldFraction), []));
  rows.push(row('maxShield', 'number', pl.baseMaxHp * BALANCE.maxShieldFraction, maxHp * BALANCE.maxShieldFraction, []));
  rows.push(row('shieldOnKill', 'number', 0, m.shieldOnKill, fromSources(lo, 'shieldOnKill', 'add')));
  pct('lifesteal', 'lifesteal');
  // ---- movement
  rows.push(row('moveSpeed', 'speed', pl.baseMoveSpeed, pl.baseMoveSpeed * (1 + m.moveSpeed), fromSources(lo, 'moveSpeed', 'pct'), { primary: true }));
  rows.push(row('dashCooldown', 'cooldown', BALANCE.dashCooldown,
    BALANCE.dashCooldown * (1 - Math.min(BALANCE.dashCooldownCap, Math.max(0, m.dashCooldown))), fromSources(lo, 'dashCooldown', 'pct', -1)));
  rows.push(row('dashCharges', 'count', 1, 1 + m.dashCharges, fromSources(lo, 'dashCharges', 'add')));
  // ---- mana
  rows.push(row('maxMana', 'number', MANA.max, Math.max(1, MANA.max + m.maxMana), fromSources(lo, 'maxMana', 'add'), { primary: true }));
  rows.push(row('manaRegen', 'number', MANA.regen, Math.max(0, MANA.regen + m.manaRegen), fromSources(lo, 'manaRegen', 'add'), { unit: '/s' }));
  rows.push(row('manaCostReduction', 'percent', 0, m.manaCost, fromSources(lo, 'manaCost', 'pct'), sum('manaCost') > MANA.costCap + 1e-9 ? { capped: true } : undefined));
  // ---- progression / offers
  rows.push(row('pickupRadius', 'radius', BALANCE.pickupRadius, BALANCE.pickupRadius * (1 + m.pickupRadius), fromSources(lo, 'pickupRadius', 'pct')));
  pct('xpGain', 'xpGain');
  const xpRate = difficultyXpMultiplier(ctx.cfg.difficulty);
  const xpSources: StatMod[] = [];
  if (xpRate > 1) xpSources.push({ source: 'difficulty', id: 'xp', op: 'pct', amount: xpRate - 1 });
  rows.push(row('difficultyXp', 'number', 1, xpRate, xpSources, { unit: 'x' }));
  rows.push(row('luck', 'number', 0, m.luck, fromSources(lo, 'luck', 'add')));
  rows.push(row('offerCards', 'count', OFFER_TUNING.baseCards, OFFER_TUNING.baseCards + Math.max(0, Math.floor(m.offerCards)), fromSources(lo, 'offerCards', 'add')));
  const g = opts?.grant;
  const res = (key: string, now: number, add?: number) =>
    rows.push(row(key, 'count', now, now + (add ?? 0), add ? [{ source: 'grant', id: key, op: 'add', amount: add }] : []));
  res('rerolls', pl.rerolls, g?.rerolls); res('banishes', pl.banishes, g?.banishes);
  res('shards', pl.shards, g?.shards);
  const autoBase = ctx.cfg.difficulty === 0 ? 1 : 0;
  const auto = autoSlotCount(ctx, lo.passives);
  rows.push(row('autoSlots', 'count', autoBase, auto, auto !== autoBase ? [{ source: 'passive', id: 'autoCast', op: 'add', amount: auto - autoBase }] : []));
  // ---- rule flags (relic / passive / character traits): 1 while owned
  const flags = new Set<string>();
  for (const s of lo.sources) for (const f of s.patch.rules ?? []) flags.add(f);
  for (const f of [...flags].sort()) rows.push(row(`rule.${f}`, 'flag', 0, 1, ruleSources(lo, f).map(s => mod(s, 'add', 1))));
  return rows;
}

export function playerStats(ctx: SimCtx): StatRow[] { return playerRowsFor(ctx, currentLoadout(ctx)); }

// ---------------------------------------------------------------------------------------------------------------
// Card preview

function rowsDiffer(a: SpellStats, b: SpellStats): boolean {
  if (a.rows.length !== b.rows.length) return true;
  return a.rows.some((r, k) => r.key !== b.rows[k].key || Math.abs(r.value - b.rows[k].value) > 1e-9 || r.base !== b.rows[k].base);
}
function changedKeys(before: StatRow[], after: StatRow[]): string[] {
  const out: string[] = [];
  for (const r of after) { const q = before.find(x => x.key === r.key); if (!q || Math.abs(q.value - r.value) > 1e-9) out.push(r.key); }
  for (const q of before) if (!after.some(r => r.key === q.key)) out.push(q.key);
  return out;
}

export function previewCard(ctx: SimCtx, cardIn: string | OfferCard): CardPreview | null {
  const card = typeof cardIn === 'string' ? ctx.offers.pending?.cards.find(c => c.key === cardIn) : cardIn;
  if (!card) return null;
  const lo0 = currentLoadout(ctx);
  const out: CardPreview = { cardKey: card.key, kind: card.kind, id: card.id };
  const owned = (id: string) => ctx.spells.slots.find(s => s.id === id);
  const statsOf = (id: string, lv: number, lo = lo0) => spellStatsFor(ctx, lo, SPELLS[id], lv);
  switch (card.kind) {
    case 'newSpell':
    case 'spellLevel': {
      if (!Object.hasOwn(SPELLS, card.id)) return null;
      const cur = owned(card.id);
      out.spell = { id: card.id, before: cur ? statsOf(card.id, cur.level) : null, after: statsOf(card.id, card.toLevel || (cur ? cur.level + 1 : 1)) };
      return out;
    }
    case 'evolve': case 'fuse': case 'legendary': case 'replaceSpell': {
      if (!Object.hasOwn(SPELLS, card.id)) return null;
      out.spell = { id: card.id, before: null, after: statsOf(card.id, card.kind === 'replaceSpell' ? card.toLevel : 1) };
      out.consumed = (card.consumes ?? []).filter(id => Object.hasOwn(SPELLS, id)).map(id => statsOf(id, owned(id)?.level ?? SPELLS[id].maxLevel));
      if (card.kind === 'fuse' || card.kind === 'legendary') {
        out.losesRapid = fuseLosesRapid(card.consumes ?? [], card.id, ctx.spells.slots.map(s => s.id));
        out.freesSlot = (card.consumes?.length ?? 0) >= 2;
      }
      return out;
    }
    case 'newPassive': case 'passiveLevel': case 'relic': case 'special': {
      let lo1 = lo0;
      let opts: Parameters<typeof playerRowsFor>[2];
      if (card.kind === 'newPassive' || card.kind === 'passiveLevel') {
        if (!Object.hasOwn(PASSIVES, card.id)) return null;
        const has = lo0.passives.some(p => p.id === card.id);
        const passives = has ? lo0.passives.map(p => p.id === card.id ? { id: p.id, level: Math.min(PASSIVES[p.id].maxLevel, p.level + 1) } : p)
          : [...lo0.passives, { id: card.id, level: 1 }];
        lo1 = loadout(ctx, { passives, relics: lo0.relics, maxHpMultiplier: lo0.maxHpMultiplier });
      } else if (card.kind === 'relic') {
        if (!Object.hasOwn(RELICS, card.id)) return null;
        const inPending = ctx.offers.pending?.cards.some(c => c.key === card.key) ?? false;
        const curse = inPending && ctx.offers.active?.curseCost === 'maxHp' ? OFFER_TUNING.curseMaxHpMultiplier : 1;
        const relics = lo0.relics.some(r => r.id === card.id) ? lo0.relics : [...lo0.relics, { id: card.id }];
        lo1 = loadout(ctx, { passives: lo0.passives, relics, maxHpMultiplier: lo0.maxHpMultiplier * curse });
        const gr = RELIC_GRANTS[card.id];
        if (gr) opts = { grant: { ...gr } };
      } else {
        if (card.id === 'heal') opts = { heal: OFFER_TUNING.specialHeal };
        else if (card.id === 'reroll') opts = { grant: { rerolls: OFFER_TUNING.specialRerolls } };
        else if (card.id === 'shards') opts = { grant: { shards: OFFER_TUNING.specialShards } };
      }
      out.affected = [];
      for (const s of ctx.spells.slots) {
        const before = statsOf(s.id, s.level, lo0), after = statsOf(s.id, s.level, lo1);
        if (rowsDiffer(before, after)) out.affected.push({ id: s.id, before, after });
      }
      const before = playerRowsFor(ctx, lo0), after = playerRowsFor(ctx, lo1, opts);
      out.player = { before, after, changed: changedKeys(before, after) };
      return out;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Run record

export function runRecord(ctx: SimCtx): RunRecord {
  const st = ctx.stats, t = ctx.time;
  const dmg = st.damageBySpell, hits = st.hitsBySpell ?? {}, kills = st.killsBySpell ?? {};
  const spells: SpellRecord[] = ctx.spells.slots.map((s, k) => {
    const ownedFor = Math.max(0, t - s.acquiredAt);
    const d = dmg[s.id] ?? 0;
    return {
      id: s.id, slot: k, level: s.level, tier: s.def.tier, ownedFor, damage: d, dps: ownedFor > 0 ? d / ownedFor : 0,
      casts: s.castCount, hits: hits[s.id] ?? 0, kills: kills[s.id] ?? 0,
      statuses: { ...(st.statusesBySpell?.[s.id] ?? {}) }, reactions: { ...(st.reactionsBySpell?.[s.id] ?? {}) },
    };
  });
  const ownedIds = new Set(ctx.spells.slots.map(s => s.id));
  const other = Object.keys(dmg).filter(id => !ownedIds.has(id)).sort()
    .map(id => ({ id, damage: dmg[id], hits: hits[id] ?? 0, kills: kills[id] ?? 0 }));
  const total = Object.values(dmg).reduce((a, b) => a + b, 0);
  return { time: t, level: ctx.player.level, kills: st.kills, damage: total, spells, other };
}

export type { ElementId };
