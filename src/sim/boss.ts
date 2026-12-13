// [W2] Calamity v1: shatteredGuardian (부서진 세계의 수호자), 3 phases, telegraphed patterns, runEnd.
//
// Spawned at the core POI (spawnEnemyOfType, elite 3, EF.Boss). HP = def.hp (= 60 × a 30-hp elite ×4) × the normal
// spawn scaling evaluated at max(time, 20:00) × (1 + CALAMITY.wardHp × unremoved wards). Phases by hp fraction:
// 1 (100–66%), 2 (66–33%), 3 (33–0%) → `boss {stage:'phase'}`. Patterns (all telegraphed, see hostile.ts):
//   sweep     telegraphCone (length 28, data[0] = half-angle, data[1] = sweep sign) → sweepBeam rotating over 2.5 s
//   ring      telegraphRing (radius = max ring radius, data gaps) → ringShock expanding 0 → radius, width 1.5, 2–3 gaps
//   fragments 8–16 telegraphCircle (r 2.5, 1.2 s) → fragmentFall impacts
//   summon    telegraphCircle (r 7) → summons a calamity.summons family pack (EF.Summoned | EF.NoXp)
// Pattern interval per phase CALAMITY.interval; phase 3 fires two patterns at once. The boss hovers slowly toward the
// player but is leashed to CALAMITY.leash m around the core. Status diminishing returns on the boss are applied by W3's
// statuses (reads EF.Boss and EnemyRt.statusDR). Defeat → `boss {stage:'defeated'}`, victory, `runEnd {victory:true}`.

import { CALAMITY, DIRECTOR as D } from '../data/director';
import { ENEMY_INDEX } from '../data/enemies';
import type { SimCtx } from './ctx';
import { groundY } from './worldQuery';
import { EnemyState } from './api';
import { bossInstability, enemyColumns, pickEnemyType, spawnEnemyNear, spawnEnemyOfType } from './director';
import { DYING_TIME, EF, resolveEnemy } from './enemyStore';
import { clearHostileFx, DK_BOSS, FU_FRAGMENT, FU_RING, FU_SWEEP, spawnTelegraph } from './hostile';

export interface BossRt {
  active: boolean;
  fightT: number;                      // seconds of pattern time elapsed (enrage clock)
  enraged: boolean;
  pending: boolean;                    // startBoss requested but the spawn failed (retried each step)
  defeated: boolean;
  enemyId: number; hint: number;
  phase: number;
  coreX: number; coreZ: number;
  introT: number; patternT: number; cycle: number;
  summonT: number; summonX: number; summonZ: number; summonN: number;
  dmgMul: number;
  order: string[];                     // pattern cycle (world.calamity.patterns first)
}

/** Worldgen pattern ids → boss pattern ids. */
const PATTERN_ALIAS: Record<string, string> = {
  sweepBeam: 'sweep', ringShock: 'ring', fragmentRain: 'fragments', summonWave: 'summon',
};

export function createBoss(ctx: SimCtx): BossRt {
  const known = CALAMITY.patterns;
  const order: string[] = [];
  for (const raw of ctx.world.calamity?.patterns ?? []) {
    const pat = PATTERN_ALIAS[raw] ?? raw;
    if (known.includes(pat) && !order.includes(pat)) order.push(pat);
  }
  for (const pat of known) if (!order.includes(pat)) order.push(pat);
  return {
    active: false, fightT: 0, enraged: false, pending: false, defeated: false, enemyId: 0, hint: -1, phase: 1, coreX: 0, coreZ: 0,
    introT: 0, patternT: 0, cycle: 0, summonT: 0, summonX: 0, summonZ: 0, summonN: 0, dmgMul: 1, order,
  };
}

/** `at` (playtest panel only, sim.dev.triggerBoss(x, z)): fight centre instead of the core. */
export function startBoss(ctx: SimCtx, at?: { x: number; z: number }): void {
  const b = ctx.boss;
  if (b.active || b.defeated || ctx.progress.bossDefeated) return;
  const core = ctx.pois.coreIdx >= 0 ? ctx.world.pois[ctx.pois.coreIdx] : undefined;
  b.coreX = at ? at.x : core ? core.x : ctx.player.x + Math.sin(ctx.player.yaw) * 10;
  b.coreZ = at ? at.z : core ? core.z : ctx.player.z + Math.cos(ctx.player.yaw) * 10;
  const i = spawnEnemyOfType(ctx, ENEMY_INDEX.shatteredGuardian, b.coreX, b.coreZ, { elite: 3, flags: EF.Boss });
  if (i < 0) { b.pending = true; return; }
  b.pending = false;
  const e = enemyColumns(ctx.enemies), p = ctx.progress, cal = ctx.world.calamity;
  const wards = cal.wards.length > 0 ? Math.max(0, Math.min(CALAMITY.wardSlots, cal.wards.length) - p.wardsRemoved) : 0;
  e.maxHp[i] *= (1 + CALAMITY.wardHp * wards) * (D.difficulties[ctx.cfg.difficulty].bossHp ?? 1) * CALAMITY.hpMul;
  e.hp[i] = e.lastHp[i] = e.maxHp[i];
  b.active = true; b.enemyId = e.id[i]; b.hint = i; b.phase = 1; b.cycle = 0;
  b.introT = CALAMITY.intro; b.patternT = CALAMITY.intro + 1; b.summonT = 0;
  b.dmgMul = D.difficulties[ctx.cfg.difficulty].damage * (1 + bossInstability(p) * CALAMITY.instabilityDamage);
  p.bossActive = true;
  ctx.stats.timeline.push({ time: ctx.time, type: 'boss', id: 'shatteredGuardian' });
  ctx.events.push({ t: 'boss', stage: 'intro', phase: 1 });
  ctx.events.push({ t: 'announce', key: 'announce.bossIntro', params: { calamity: cal.type || 'shatteredGuardian', aspect: cal.aspect, wards } });
}

export function updateBoss(ctx: SimCtx): void {
  const b = ctx.boss;
  if (b.pending && !b.active) startBoss(ctx);
  if (!b.active) return;
  const e = enemyColumns(ctx.enemies), dt = ctx.dt;
  const i = resolveEnemy(e, b.enemyId, b.hint);
  if (i < 0) { defeat(ctx); return; }
  b.hint = i;

  // phases
  const frac = e.hp[i] / Math.max(1, e.maxHp[i]);
  const want = frac <= CALAMITY.phaseThreeAt ? 3 : frac <= CALAMITY.phaseTwoAt ? 2 : 1;
  if (want > b.phase) {
    b.phase = want;
    b.patternT = Math.min(b.patternT, 1.5);
    ctx.events.push({ t: 'boss', stage: 'phase', phase: want });
    ctx.events.push({ t: 'announce', key: 'announce.bossPhase', params: { phase: want } });
  }

  // movement: hover toward the player, leashed to the core
  if (e.state[i] === EnemyState.Alive) {
    let tx = ctx.player.x, tz = ctx.player.z;
    const cx = tx - b.coreX, cz = tz - b.coreZ, cd = Math.sqrt(cx * cx + cz * cz);
    if (cd > CALAMITY.leash) { tx = b.coreX + cx / cd * CALAMITY.leash; tz = b.coreZ + cz / cd * CALAMITY.leash; }
    const mx = tx - e.x[i], mz = tz - e.z[i], md = Math.sqrt(mx * mx + mz * mz);
    const sp = b.introT > 0 || md < 0.5 ? 0 : CALAMITY.moveSpeed;
    e.wantVx[i] = md > 1e-4 ? mx / md * sp : 0; e.wantVz[i] = md > 1e-4 ? mz / md * sp : 0;
    const px = ctx.player.x - e.x[i], pz = ctx.player.z - e.z[i];
    if (px * px + pz * pz > 1e-6) e.yaw[i] = Math.atan2(px, pz);
  }
  if (b.introT > 0) { b.introT -= dt; return; }

  // delayed summon
  if (b.summonT > 0) {
    b.summonT -= dt;
    if (b.summonT <= 0) summonPack(ctx);
  }

  b.patternT -= dt;
  e.attack[i] = b.patternT < 1 ? Math.max(0, 1 - b.patternT) : 0;
  if (b.patternT > 0) return;
  // Enrage (anti-stalemate): after CALAMITY.enrageAfter seconds of fight, patterns come faster and hit harder,
  // growing every minute, and phase 3's double pattern is used regardless of phase.
  b.fightT += CALAMITY.interval[b.phase - 1];
  const enrage = Math.max(0, b.fightT - enrageAt(ctx)) / 60;
  if (enrage > 0 && !b.enraged) { b.enraged = true; ctx.events.push({ t: 'announce', key: 'announce.bossEnrage' }); }
  b.patternT = CALAMITY.interval[b.phase - 1] * (D.difficulties[ctx.cfg.difficulty].bossInterval ?? 1) / (1 + CALAMITY.enrageSpeed * enrage);
  const count = b.phase >= 3 || enrage > 0 ? 2 : 1;
  for (let k = 0; k < count; k++) runPattern(ctx, i, b.order[b.cycle++ % b.order.length]);
}

function dmg(ctx: SimCtx, base: number): number {
  const b = ctx.boss;
  const enrage = Math.max(0, b.fightT - enrageAt(ctx)) / 60;
  return base * b.dmgMul * (CALAMITY.phaseDamage[b.phase - 1] ?? 1) * (1 + CALAMITY.phaseDamageGrowth * (b.phase - 1)) * (1 + CALAMITY.enrageDamage * enrage);
}

function runPattern(ctx: SimCtx, i: number, pat: string): void {
  const e = ctx.enemies, b = ctx.boss, rng = ctx.rng.boss, C = CALAMITY;
  const bx = e.x[i], bz = e.z[i], px = ctx.player.x, pz = ctx.player.z;
  const toP = Math.atan2(px - bx, pz - bz);
  switch (pat) {
    case 'sweep': {
      const f = spawnTelegraph(ctx, {
        kind: 'telegraphCone', x: bx, z: bz, dx: Math.sin(toP), dz: Math.cos(toP), radius: C.sweepLength, length: C.sweepLength,
        warn: C.sweepWarn, dmgKind: DK_BOSS, follow: FU_SWEEP, followLife: C.sweepLife, followDmg: dmg(ctx, C.sweepDamage),
        followExtra: C.sweepBeamHalfWidth, ownerId: 'shatteredGuardian',
      });
      if (f) { f.data[0] = C.sweepAngle / 2; f.data[1] = rng.sign(); }
      break;
    }
    case 'ring': {
      const f = spawnTelegraph(ctx, {
        kind: 'telegraphRing', x: bx, z: bz, radius: C.ringLength, warn: C.ringWarn, dmgKind: DK_BOSS,
        follow: FU_RING, followLife: C.ringLife, followDmg: dmg(ctx, C.ringDamage), ownerId: 'shatteredGuardian',
      });
      if (f) {
        const gaps = C.ringGapsPhase[b.phase - 1];
        const off = rng.range(0, Math.PI * 2);
        f.data[0] = C.ringWidth; f.data[1] = C.ringGapHalf; f.data[2] = gaps;
        for (let g = 0; g < gaps; g++) f.data[3 + g] = wrap(off + (g / gaps) * Math.PI * 2 + rng.range(-0.3, 0.3));
      }
      break;
    }
    case 'fragments': {
      const n = Math.min(16, C.fragmentsBase + C.fragmentsGrowth * (b.phase - 1));
      const lx = px + ctx.player.vx * C.fragmentsWarn, lz = pz + ctx.player.vz * C.fragmentsWarn;
      for (let k = 0; k < n; k++) {
        const lead = k < C.fragmentsLead;
        const a = rng.range(0, Math.PI * 2), r = lead ? rng.range(0, 3) : rng.range(2, C.fragmentsSpread);
        const x = (lead ? lx : px) + Math.sin(a) * r, z = (lead ? lz : pz) + Math.cos(a) * r;
        spawnTelegraph(ctx, {
          kind: 'telegraphCircle', x, z, radius: C.fragmentsRadius, warn: C.fragmentsWarn + k * 0.04, dmgKind: DK_BOSS,
          follow: FU_FRAGMENT, followDmg: dmg(ctx, C.fragmentsDamage), ownerId: 'shatteredGuardian',
        });
      }
      break;
    }
    default: { // summon
      b.summonX = bx + Math.sin(toP) * 4; b.summonZ = bz + Math.cos(toP) * 4;
      b.summonN = C.summonBase + C.summonGrowth * (b.phase - 1);
      b.summonT = C.summonWarn;
      spawnTelegraph(ctx, { kind: 'telegraphCircle', x: b.summonX, z: b.summonZ, radius: C.summonRadius, warn: C.summonWarn, ownerId: 'shatteredGuardian' });
    }
  }
}

/** Enrage start (s of fight): CALAMITY.enrageAfter × the difficulty's bossEnrage (fourth pass). */
function enrageAt(ctx: SimCtx): number { return CALAMITY.enrageAfter * (D.difficulties[ctx.cfg.difficulty].bossEnrage ?? 1); }

function wrap(a: number): number { a %= Math.PI * 2; return a < 0 ? a + Math.PI * 2 : a; }

function summonPack(ctx: SimCtx): void {
  const b = ctx.boss, rng = ctx.rng.boss;
  const fam = ctx.world.calamity.summons || D.bossSummonFallback;
  const e = enemyColumns(ctx.enemies);
  let alive = 0;
  for (let j = 0; j < e.count; j++) if ((e.flags[j] & EF.Summoned) && e.state[j] !== EnemyState.Dying) alive++;
  const n = Math.min(b.summonN, Math.max(0, CALAMITY.summonCap - alive));   // tops the adds up, never piles them on
  for (let k = 0; k < n; k++) {
    let type = pickEnemyType(ctx, rng, fam, Math.max(ctx.time, 600));
    if (type < 0) type = ENEMY_INDEX.shardling;
    const j = spawnEnemyNear(ctx, rng, type, b.summonX, b.summonZ, 0.5, CALAMITY.summonRadius * 0.8, { flags: EF.Summoned | EF.NoXp });
    if (j < 0) continue;
    e.hp[j] *= CALAMITY.summonHp; e.maxHp[j] = e.lastHp[j] = e.hp[j];
    e.dmgMul[j] *= CALAMITY.summonDamage; e.baseDamage[j] = e.dmgMul[j];
  }
  ctx.events.push({ t: 'burst', kind: 'riftSummon', x: b.summonX, y: groundY(ctx, b.summonX, b.summonZ), z: b.summonZ, radius: CALAMITY.summonRadius, elements: [], power: 1, hostile: true });
}

/** Playtest panel only (sim.dev.dismissBoss): end the fight WITHOUT a victory — the boss leaves (no kill event, no
 *  drops, no runEnd), its hostile effects are cleared and it can be summoned again. */
export function devDismissBoss(ctx: SimCtx): void {
  const b = ctx.boss;
  if (!b.active && !b.pending) return;
  const e = enemyColumns(ctx.enemies), i = resolveEnemy(e, b.enemyId, b.hint);
  if (i >= 0) { e.state[i] = EnemyState.Dying; e.stateTime[i] = DYING_TIME; e.deathElement[i] = 255; }
  b.active = false; b.pending = false; b.fightT = 0; b.enraged = false;
  ctx.progress.bossActive = false;
  clearHostileFx(ctx);
}

function defeat(ctx: SimCtx): void {
  const b = ctx.boss, p = ctx.progress;
  b.active = false; b.defeated = true;
  p.bossActive = false; p.bossDefeated = true; p.victory = true; p.runOver = true;
  clearHostileFx(ctx);
  ctx.stats.timeline.push({ time: ctx.time, type: 'bossDefeated', id: 'shatteredGuardian' });
  ctx.events.push({ t: 'boss', stage: 'defeated', phase: b.phase });
  ctx.events.push({ t: 'announce', key: 'announce.victory' });
  ctx.events.push({ t: 'runEnd', victory: true });
}
