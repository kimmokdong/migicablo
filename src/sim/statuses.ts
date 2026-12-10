// [W3] Status application & ticking (burn, wet, chill→freeze, shock, poison stacks/contagion, curse, stagger, airborne, pull).
// Authoritative timers live in EnemyRt internals; public 0..1 intensities + slowMul are derived every step.
// DoTs (burn, poison) tick every COMBAT.dotInterval through hitEnemy({dot:true}); the tick phase is staggered by index.
// Extra SoA columns (burnSrc/poisonSrc/curseSrc: interned spell-id index + 1) attribute DoT damage to the spell.
import type { SimCtx } from './ctx';
import type { StatusId } from '../data/defs';
import { MutationFlag, REACTION_N } from '../data/defs';
import type { ElementId } from '../data/elements';
import { COMBAT, STATUS } from '../data/reactions';
import { SIM_DT, EnemyState } from './api';
import { EF, type EnemyRt } from './enemyStore';
import { hitEnemy, type HitSpec } from './combat';
import { weatherMul, resonanceAmt } from './environment';
import { nearestEnemy, queryCircle } from './spatial';

// ---------------------------------------------------------------------------------------------------------------
// Extra columns + source interning

export interface StatusColumns { burnSrc: Uint8Array; poisonSrc: Uint8Array; curseSrc: Uint8Array }
export function statusColumns(store: EnemyRt): EnemyRt & StatusColumns {
  if ('burnSrc' in store) return store as EnemyRt & StatusColumns;
  const cols: StatusColumns = {
    burnSrc: new Uint8Array(store.capacity), poisonSrc: new Uint8Array(store.capacity), curseSrc: new Uint8Array(store.capacity),
  };
  return Object.assign(store, cols);
}

/** Intern a spell id for status attribution (1-based, 0 = none). */
export function statusSourceIndex(ctx: SimCtx, spellId: string): number {
  if (!spellId) return 0;
  const names = ctx.spells.srcNames;
  const k = names.indexOf(spellId);
  if (k >= 0) return k + 1;
  if (names.length >= 254) return 0;
  names.push(spellId);
  return names.length;
}
export function statusSourceName(ctx: SimCtx, idx: number): string {
  return idx > 0 ? ctx.spells.srcNames[idx - 1] ?? '' : '';
}

let curSrc = 0;
/** Set the spell source used by subsequent applyStatus calls; returns the previous value (restore it after). */
export function setStatusSource(src: number): number { const p = curSrc; curSrc = src; return p; }

// ---------------------------------------------------------------------------------------------------------------

const CONDUCT_SPECS: HitSpec[] = [0, 1, 2, 3].map(() => ({ amount: 0, elements: ['lightning'] as ElementId[], spellId: '', slot: -1 }));
const LIGHTNING: ElementId[] = ['lightning'];

function emitStatus(ctx: SimCtx, i: number, status: string): void {
  const e = ctx.enemies;
  ctx.events.push({ t: 'status', enemy: e.id[i], status, x: e.x[i], y: e.y[i] + 1, z: e.z[i] });
  const sc = ctx.stats?.statusCounts;
  if (sc) sc[status] = (sc[status] ?? 0) + 1;
}

function freezeThreshold(ctx: SimCtx): number {
  let t = ctx.mods?.rules.has('fastFreeze') ? STATUS.chill.fastFreezeAt : STATUS.chill.freezeAt;
  t -= resonanceAmt(ctx, 'ice', 'chillThreshold');
  return Math.max(0.4, t);
}

export function applyStatus(ctx: SimCtx, i: number, status: StatusId, power: number, duration: number, depth: number): void {
  const e = statusColumns(ctx.enemies);
  if (i < 0 || i >= e.count || e.state[i] !== EnemyState.Alive) return;
  const mods = ctx.mods;
  const boss = (e.flags[i] & EF.Boss) !== 0;
  let dur = duration * (1 + (mods ? mods.statusDuration : 0));
  const potency = 1 + (mods ? mods.statusPotency : 0);
  if (boss && status !== 'purge' && status !== 'pull') {
    dur /= 1 + e.statusDR[i];
    e.statusDR[i] = Math.min(COMBAT.bossDRCap, e.statusDR[i] + COMBAT.bossDRGain);
  }
  let isNew = false;
  switch (status) {
    case 'burn': {
      dur *= weatherMul(ctx, 'burnDuration') * (mods?.rules.has('burnDuration') ? 1.15 : 1);
      const dps = power * potency * weatherMul(ctx, 'burnDps');
      isNew = e.burnT[i] <= 0;
      e.burnDps[i] = isNew ? Math.min(STATUS.burn.cap, dps) : Math.min(STATUS.burn.cap, Math.max(e.burnDps[i], dps) + dps * STATUS.burn.stackGain);
      if (dur > e.burnT[i]) e.burnT[i] = dur;
      if (curSrc) e.burnSrc[i] = curSrc;
      break;
    }
    case 'wet': {
      dur *= weatherMul(ctx, 'wetDuration');
      isNew = e.wetT[i] <= 0;
      if (dur > e.wetT[i]) e.wetT[i] = dur;
      break;
    }
    case 'chill': {
      if (mods?.rules.has('longChill')) dur *= 1.2;
      if (dur > e.chillT[i]) e.chillT[i] = dur;
      if (e.frozenT[i] > 0) break;
      isNew = e.chillAmt[i] <= 0;
      e.chillAmt[i] += power * potency * weatherMul(ctx, 'chill');
      if (e.chillAmt[i] >= freezeThreshold(ctx)) {
        if (boss) e.chillAmt[i] = 1;
        else { e.chillAmt[i] = 0; applyStatus(ctx, i, 'freeze', 1, STATUS.freeze.duration, depth); isNew = false; }
      }
      break;
    }
    case 'freeze': {
      if (boss) { e.chillAmt[i] = 1; if (e.chillT[i] < dur) e.chillT[i] = dur; break; }
      if (e.elite[i] > 0) dur *= STATUS.freeze.eliteMul;
      isNew = e.frozenT[i] <= 0;
      if (dur > e.frozenT[i]) e.frozenT[i] = dur;
      e.chillAmt[i] = 0;
      break;
    }
    case 'shock': {
      if (mods?.rules.has('longShock')) dur *= 1.2;
      isNew = e.shockT[i] <= 0;
      if (dur > e.shockT[i]) e.shockT[i] = dur;
      if (!boss && e.staggerT[i] < STATUS.shock.stun) e.staggerT[i] = STATUS.shock.stun;
      // short chance-based conduct to one neighbour (conductive hull always conducts)
      if (depth < COMBAT.maxDepth) {
        const conductive = (e.mutation[i] & MutationFlag.conductiveHull) !== 0;
        if (conductive || ctx.rng.combat.next() < STATUS.shock.chance) {
          const j = nearestEnemy(ctx, e.x[i], e.z[i], STATUS.shock.radius, e.id[i]);
          if (j >= 0) {
            ctx.events.push({ t: 'chain', kind: 'conduct', points: [e.x[i], e.y[i] + 1, e.z[i], e.x[j], e.y[j] + 1, e.z[j]], elements: LIGHTNING, power: 0.5 });
            const s = CONDUCT_SPECS[Math.min(3, depth + 1)];
            s.amount = STATUS.shock.conductDmg * potency; s.depth = depth + 1; s.noCrit = true; s.reaction = true;
            s.spellId = statusSourceName(ctx, curSrc); s.slot = -1;
            s.status = s.depth < COMBAT.maxDepth ? 'shock' : undefined;
            hitEnemy(ctx, j, s);
          }
        }
      }
      break;
    }
    case 'poison': {
      isNew = e.poisonN[i] <= 0;
      e.poisonN[i] = Math.min(STATUS.poison.maxStacks, e.poisonN[i] + Math.max(1, Math.round(power)));
      e.poisonDps[i] = STATUS.poison.perStackDps * potency;
      if (dur > e.poisonT[i]) e.poisonT[i] = dur;
      if (curSrc) e.poisonSrc[i] = curSrc;
      break;
    }
    case 'curse': {
      const amt = power + resonanceAmt(ctx, 'dark', 'curse');
      isNew = e.curseT[i] <= 0;
      e.curseAmt[i] = isNew ? amt : Math.max(e.curseAmt[i], amt);
      if (dur > e.curseT[i]) e.curseT[i] = dur;
      if (curSrc) e.curseSrc[i] = curSrc;
      break;
    }
    case 'stagger': {
      dur += resonanceAmt(ctx, 'earth', 'stagger');
      if (boss) dur *= 0.25;
      isNew = e.staggerT[i] <= 0;
      if (dur > e.staggerT[i]) e.staggerT[i] = dur;
      break;
    }
    case 'airborne': {
      if (boss) break;
      dur = Math.min(STATUS.airborne.max, Math.max(STATUS.airborne.min, dur)) * weatherMul(ctx, 'airborneDuration');
      if ((e.mass[i] || 1) >= 2 || e.elite[i] > 0) dur *= 0.5;
      isNew = e.airT[i] <= 0;
      if (dur > e.airT[i]) e.airT[i] = dur;
      break;
    }
    case 'pull': {
      if (dur > e.pullT[i]) e.pullT[i] = dur;
      e.pullStr[i] = power;
      break;
    }
    case 'purge': {
      const had = e.shield[i] > 0;
      e.shield[i] = 0;
      // strip empowering buffs: restore the base outgoing damage multiplier if W2 keeps one
      const ex = e as EnemyRt & { baseDamage?: Float32Array };
      if (ex.baseDamage && ex.baseDamage[i] > 0 && e.dmgMul[i] > ex.baseDamage[i]) { e.dmgMul[i] = ex.baseDamage[i]; isNew = true; }
      if (had) isNew = true;
      break;
    }
  }
  if (isNew) emitStatus(ctx, i, status);
}

/** Pull helper for spells: pull enemy i toward (x,z) at `str` m/s for `dur` s (mass-scaled, bosses immune). */
export function applyPull(ctx: SimCtx, i: number, x: number, z: number, str: number, dur: number): void {
  const e = ctx.enemies;
  if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss) !== 0) return;
  const mass = Math.max(1, e.mass[i] || 1);
  const s = str / mass * (e.elite[i] > 0 ? 0.4 : 1);
  if (e.pullT[i] > 0 && e.pullStr[i] > s) return;  // keep the stronger pull this step
  e.pullX[i] = x; e.pullZ[i] = z; e.pullStr[i] = s;
  if (e.pullT[i] < dur) e.pullT[i] = dur;
}

// ---------------------------------------------------------------------------------------------------------------
// Per-step update

const DOT: HitSpec = { amount: 0, elements: ['fire'], spellId: '', slot: -1, dot: true, noCrit: true };
const FIRE: ElementId[] = ['fire'];
const POISON: ElementId[] = ['poison'];
const DOT_STEPS = Math.max(1, Math.round(COMBAT.dotInterval / SIM_DT));

export function updateStatuses(ctx: SimCtx): void {
  const e = statusColumns(ctx.enemies);
  const dt = ctx.dt;
  const tick = ctx.tick;
  const decay = STATUS.chill.decay * dt;
  for (let i = 0; i < e.count; i++) {
    const st = e.state[i];
    if (st !== EnemyState.Alive) {
      if (st === EnemyState.Spawning) e.slowMul[i] = 1;
      continue;
    }
    // reaction ICDs
    const base = i * REACTION_N;
    for (let r = 0; r < REACTION_N; r++) if (e.icd[base + r] > 0) e.icd[base + r] -= dt;
    if (e.statusDR[i] > 0) e.statusDR[i] = Math.max(0, e.statusDR[i] - COMBAT.bossDRDecay * dt);
    // timers
    if (e.burnT[i] > 0) { e.burnT[i] -= dt; if (e.burnT[i] <= 0) { e.burnT[i] = 0; e.burnDps[i] = 0; } }
    if (e.wetT[i] > 0) { e.wetT[i] -= dt; if (e.wetT[i] < 0) e.wetT[i] = 0; }
    if (e.chillT[i] > 0) { e.chillT[i] -= dt; if (e.chillT[i] < 0) e.chillT[i] = 0; }
    else if (e.chillAmt[i] > 0) { e.chillAmt[i] -= decay; if (e.chillAmt[i] < 0) e.chillAmt[i] = 0; }
    if (e.frozenT[i] > 0) { e.frozenT[i] -= dt; if (e.frozenT[i] < 0) e.frozenT[i] = 0; }
    if (e.shockT[i] > 0) { e.shockT[i] -= dt; if (e.shockT[i] < 0) e.shockT[i] = 0; }
    if (e.poisonT[i] > 0) { e.poisonT[i] -= dt; if (e.poisonT[i] <= 0) { e.poisonT[i] = 0; e.poisonN[i] = 0; } }
    if (e.curseT[i] > 0) { e.curseT[i] -= dt; if (e.curseT[i] <= 0) { e.curseT[i] = 0; e.curseAmt[i] = 0; } }
    if (e.staggerT[i] > 0) { e.staggerT[i] -= dt; if (e.staggerT[i] < 0) e.staggerT[i] = 0; }
    if (e.airT[i] > 0) { e.airT[i] -= dt; if (e.airT[i] < 0) e.airT[i] = 0; }
    if (e.pullT[i] > 0) { e.pullT[i] -= dt; if (e.pullT[i] <= 0) { e.pullT[i] = 0; e.pullStr[i] = 0; } }
    // DoT ticks (phase staggered by index)
    if ((tick + i * 7) % DOT_STEPS === 0) {
      if (e.burnT[i] > 0 && e.burnDps[i] > 0) {
        DOT.amount = e.burnDps[i] * COMBAT.dotInterval; DOT.elements = FIRE;
        DOT.spellId = statusSourceName(ctx, e.burnSrc[i]); DOT.slot = -1;
        hitEnemy(ctx, i, DOT);
      }
      if (e.state[i] === EnemyState.Alive && e.poisonN[i] > 0) {
        DOT.amount = e.poisonN[i] * e.poisonDps[i] * COMBAT.dotInterval; DOT.elements = POISON;
        DOT.spellId = statusSourceName(ctx, e.poisonSrc[i]); DOT.slot = -1;
        hitEnemy(ctx, i, DOT);
      }
      if (e.state[i] !== EnemyState.Alive) continue;
    }
    // public intensities
    e.burn[i] = e.burnT[i] > 0 ? Math.min(1, 0.35 + e.burnDps[i] / 12) * Math.min(1, e.burnT[i] / 0.4) : 0;
    e.wet[i] = e.wetT[i] > 0 ? Math.min(1, e.wetT[i] / 0.6) : 0;
    e.chill[i] = Math.min(1, e.chillAmt[i]);
    e.frozen[i] = e.frozenT[i] > 0 ? Math.min(1, e.frozenT[i] / 0.25) : 0;
    e.shock[i] = e.shockT[i] > 0 ? Math.min(1, e.shockT[i] / 0.5) : 0;
    e.poison[i] = e.poisonN[i] > 0 ? Math.min(1, e.poisonN[i] / STATUS.poison.maxStacks) : 0;
    e.curse[i] = e.curseT[i] > 0 ? Math.min(1, e.curseT[i] / 0.4) : 0;
    e.airborne[i] = e.airT[i] > 0 ? Math.min(1, e.airT[i] / 0.3) : 0;
    // movement multiplier
    if (e.frozenT[i] > 0 || e.staggerT[i] > 0 || e.airT[i] > 0) e.slowMul[i] = 0;
    else e.slowMul[i] = 1 - Math.min(1, e.chillAmt[i]) * STATUS.chill.maxSlow;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Death spreads (registered by combat.installCombatHooks)

const QD = new Int32Array(2048);

function slotParams(ctx: SimCtx, spellId: string): Readonly<Record<string, number>> | null {
  if (!spellId) return null;
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) {
    const s = slots[k];
    if (s.id === spellId) return s.def.levels[s.level - 1];
  }
  return null;
}

export function onKillSpread(ctx: SimCtx, i: number, _element: ElementId | null): void {
  const e = statusColumns(ctx.enemies);
  const x = e.x[i], z = e.z[i];
  const prevSrc = curSrc;
  // burn spreads on death: fireball Lv4+ / hellfire (params.spread), fire resonance, or relic rule burnSpreadsOnDeath
  // (single implementation here — deaths.ts must not duplicate it)
  if (e.burnT[i] > 0 && e.burnDps[i] > 0) {
    const src = statusSourceName(ctx, e.burnSrc[i]);
    const p = slotParams(ctx, src);
    if ((p && p.spread) || resonanceAmt(ctx, 'fire', 'spread') > 0 || ctx.mods?.rules.has('burnSpreadsOnDeath')) {
      const n = queryCircle(ctx, x, z, STATUS.burn.spreadRadius, QD);
      let c = 0;
      curSrc = e.burnSrc[i];
      for (let j = 0; j < n && c < STATUS.burn.spreadTargets; j++) {
        const k = QD[j];
        if (k === i || e.burnT[k] > 0) continue;
        applyStatus(ctx, k, 'burn', e.burnDps[i], STATUS.burn.duration, 1);
        c++;
      }
    }
  }
  // poison contagion: half the stacks (miasma contagion 2 → all) to enemies within 3 m
  if (e.poisonN[i] >= 1) {
    const src = statusSourceName(ctx, e.poisonSrc[i]);
    const p = slotParams(ctx, src);
    const mul = p && p.contagion ? p.contagion : 1;
    const stacks = Math.floor(e.poisonN[i] * 0.5 * mul);
    if (stacks >= 1) {
      const n = queryCircle(ctx, x, z, STATUS.poison.radius, QD);
      curSrc = e.poisonSrc[i];
      for (let j = 0; j < n; j++) {
        const k = QD[j];
        if (k === i) continue;
        applyStatus(ctx, k, 'poison', stacks, STATUS.poison.duration, 1);
      }
    }
  }
  // umbralField Lv4+: cursed enemies dying release a dark bolt to a neighbour
  if (e.curseT[i] > 0) {
    const src = statusSourceName(ctx, e.curseSrc[i]);
    const p = slotParams(ctx, src);
    if (p && p.deathBolt) {
      const j = nearestEnemy(ctx, x, z, 7, e.id[i]);
      if (j >= 0) {
        let slot = -1; const slots = ctx.spells.slots;
        for (let k = 0; k < slots.length; k++) if (slots[k].id === src) slot = k;
        const s = slot >= 0 ? slots[slot] : null;
        const f = ctx.fx.spawn(ctx.rng.combat.next(), {
          kind: 'darkBolt', beh: 'darkBolt', spellId: src, elements: DARK, level: s?.level ?? 1, tier: 0,
          x, y: 1.1, z, life: 1.5, radius: 0.35, owner: slot, dmg: p.dmg * 1.5, params: p,
        });
        if (f) { f.targetId = e.id[j]; f.targetIdx = j; }
      }
    }
  }
  curSrc = prevSrc;
}
const DARK: ElementId[] = ['dark'];
