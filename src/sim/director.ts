// [W2] Spawn credits, roster weights, scripted packs and stat construction.
import type { Rng } from '../core/rng';
import { BALANCE } from '../data/balance';
import { MutationFlag, type EnemyDef, type EnemyFamily } from '../data/defs';
import { CALAMITY, DIRECTOR as D, OBJECTIVES, sealHpMultiplier } from '../data/director';
import { ENEMY_INDEX, ENEMY_TYPES, INNATE, MUTATION_PARAMS, rollMutation } from '../data/enemies';
import { pickWard } from './reactions';
import { Walk, walkAt } from '../world/types';
import { EnemyState } from './api';
import type { SimCtx, Vec2 } from './ctx';
import { allocEnemy, EF, type EnemyRt } from './enemyStore';
import { groundY, isWalkable, randomWalkableNear } from './worldQuery';

// 추가 봉인의 불안정은 필드에만 적용한다. 저주받은 제단의 대가는 그대로 남긴다.
export function bossInstability(p: SimCtx['progress']): number {
  const optional = Math.max(0, p.sealsActivated - p.sealsRequired);
  return Math.max(0, p.instability - optional);
}

export type SpawnOptions = { mutation?: number; elite?: number; flags?: number };
export interface DirectorRt {
  budget: number;
  nextWave: number;
  surgeIndex: number;
  surgeWarned: boolean;
  nextElite: number;
  nextPack: number;
  wardenIndex: number;
  lastSealWardenAt: number;            // sim time a seal wave last spawned a warden (−∞ none) → skips a scheduled warden
  warned: boolean;
  nextWraithWave: number;
  wraithWave: number;
  playerChillT: number;                // frostCore contact chill on the player (s) — read via enemyAI.playerSlowMul
}

/** Extra W2-private SoA columns. They are attached to the enemy store BEFORE the first allocation (createDirector),
 *  so enemyStore's per-index array cache picks them up and alloc/swap-remove keep them in sync. */
export interface EnemyColumns {
  baseDamage: Float32Array;            // dmgMul before the empowering aura
  lastHp: Float32Array; lastShield: Float32Array;   // previous-step values (hit detection for the shielded mutation)
  shieldQuiet: Float32Array;           // seconds since last hit
  shieldAmount: Float32Array;          // shielded mutation full shield value
  trailCd: Float32Array;               // fireCore / corrosiveHull trail timer
  splitDone: Uint8Array;               // splitting mutation already triggered
  auraUntil: Float32Array;             // sim time until which an empowering aura buffs this enemy
  summonCount: Uint8Array;             // broodrift: alive children
  sealPoi: Uint16Array;                // 전장 감시자의 봉인 인덱스 + 1 (0은 일반 감시자)
  summonParentId: Uint32Array; summonParentHint: Int32Array;
  safeX: Float32Array; safeZ: Float32Array;          // last walkable ground position (fell-off XP drop point)
}
export type EnemyW2 = EnemyRt & EnemyColumns;

export function enemyColumns(store: EnemyRt): EnemyW2 {
  if ('baseDamage' in store) return store as EnemyW2;
  const floats = () => new Float32Array(store.capacity);
  const columns: EnemyColumns = {
    baseDamage: floats(), lastHp: floats(), lastShield: floats(), shieldQuiet: floats(), shieldAmount: floats(),
    trailCd: floats(), splitDone: new Uint8Array(store.capacity), auraUntil: floats(),
    summonCount: new Uint8Array(store.capacity), summonParentId: new Uint32Array(store.capacity),
    sealPoi: new Uint16Array(store.capacity),
    summonParentHint: new Int32Array(store.capacity), safeX: floats(), safeZ: floats(),
  };
  return Object.assign(store, columns);
}

export function createDirector(ctx: SimCtx): DirectorRt {
  enemyColumns(ctx.enemies);
  return {
    budget: D.startCredits, nextWave: D.waveFirst, nextElite: D.eliteFirst, surgeIndex: 0, surgeWarned: false,
    nextPack: D.difficulties[ctx.cfg.difficulty]?.opening?.firstPack ?? 1, wardenIndex: 0,
    lastSealWardenAt: -1e9, warned: false, nextWraithWave: D.collapseAt, wraithWave: 0, playerChillT: 0,
  };
}

function ramp(minute: number, { startMinute, endMinute }: typeof D.hpRamp, from: number, to: number): number {
  if (minute <= startMinute) return from;
  if (minute >= endMinute) return to;
  return from + (to - from) * (minute - startMinute) / (endMinute - startMinute);
}

function curve(values: readonly number[], minute: number): number {
  const i = Math.min(values.length - 1, Math.floor(minute));
  return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * (minute - i);
}

function validCell(ctx: SimCtx, type: number, x: number, z: number): boolean {
  const floating = ENEMY_TYPES[type].floating;
  const walk = walkAt(ctx.world, x, z);
  return (walk === Walk.Open || (floating && walk !== Walk.Void)) && isWalkable(ctx, x, z, floating);
}

export function pickEnemyType(ctx: SimCtx, rng: Rng, family?: string, minUnlocked = 0, allow?: (def: EnemyDef) => boolean): number {
  const time = Math.max(ctx.time, minUnlocked);
  const { dominant, minor } = ctx.world.ecology;
  const useFallback = dominant.length === 0 && minor.length === 0;
  const main = useFallback ? D.fallbackDominant : dominant;
  const side = useFallback ? D.fallbackMinor : minor;

  const unlock = D.difficulties[ctx.cfg.difficulty]?.unlock ?? 1;
  // Normalise inside each family so adding a new role does not dilute the ecology weights.
  let selected = -1;
  let total = 0;
  for (const def of ENEMY_TYPES) {
    if (def.noSpawn || def.unlockTime * unlock > time || (allow && !allow(def))) continue;
    const weight = family === undefined
      ? (main.includes(def.family) ? D.dominantWeight : side.includes(def.family) ? D.minorWeight : 0)
      : Number(def.family === family);
    if (!weight) continue;

    let familyTotal = 0;
    for (const other of ENEMY_TYPES) {
      if (!other.noSpawn && other.family === def.family && other.unlockTime * unlock <= time && (!allow || allow(other))) familyTotal += other.spawnWeight;
    }
    const adjusted = weight * def.spawnWeight / familyTotal;
    total += adjusted;
    if (selected < 0 || rng.next() * total < adjusted) selected = def.index;
  }
  return selected;
}

function spawnHeading(ctx: SimCtx): number {
  const p = ctx.player;
  const rng = ctx.rng.spawn;
  return p.vx * p.vx + p.vz * p.vz >= D.minMotion ** 2 && rng.chance(D.forwardChance)
    ? Math.atan2(p.vx, p.vz) + rng.range(-D.forwardHalfArc, D.forwardHalfArc)
    : rng.range(-Math.PI, Math.PI);
}

function ringPosition(ctx: SimCtx, type: number, out: Vec2, arc?: number, halfArc: number = D.waveHalfArc): boolean {
  const rng = ctx.rng.spawn;
  const p = ctx.player;
  for (let attempt = 0; attempt < D.attempts; attempt++) {
    const yaw = arc === undefined ? spawnHeading(ctx) : arc + rng.range(-halfArc, halfArc) * (attempt < 3 ? 1 : 3);
    const radius = rng.range(D.rMin, D.rMax);
    const x = p.x + Math.sin(yaw) * radius;
    const z = p.z + Math.cos(yaw) * radius;
    if (!validCell(ctx, type, x, z)) continue;
    out.x = x;
    out.z = z;
    return true;
  }
  return false;
}

function ringSpawn(ctx: SimCtx, type: number, opts?: SpawnOptions, arc?: number, halfArc?: number): number {
  if (!ringPosition(ctx, type, ctx.tmp, arc, halfArc)) return -1;
  return spawnEnemyOfType(ctx, type, ctx.tmp.x, ctx.tmp.z, opts);
}

export function spawnEnemyNear(
  ctx: SimCtx, rng: Rng, type: number, x: number, z: number, min: number, max: number, opts?: SpawnOptions,
  yaw?: number,
): number {
  const def = ENEMY_TYPES[type];
  // 봉인별 진입로를 우선하되 바위·절벽에 막히면 기존의 안전한 원형 탐색으로 돌아간다.
  if (def && yaw !== undefined) {
    for (let i = 0; i < 12; i++) {
      const a = yaw + rng.range(-0.12, 0.12) * (i < 8 ? 1 : 3), r = rng.range(min, max);
      const sx = x + Math.sin(a) * r, sz = z + Math.cos(a) * r;
      if (validCell(ctx, type, sx, sz)) return spawnEnemyOfType(ctx, type, sx, sz, opts);
    }
  }
  if (!def || !randomWalkableNear(ctx, rng, x, z, min, max, def.floating, ctx.tmp)) return -1;
  if (!validCell(ctx, type, ctx.tmp.x, ctx.tmp.z)) return -1;
  return spawnEnemyOfType(ctx, type, ctx.tmp.x, ctx.tmp.z, opts);
}

function normalType(ctx: SimCtx, family?: string): number {
  const rng = ctx.rng.spawn;
  const type = pickEnemyType(ctx, rng, family);
  if (type >= 0) return type;
  return family === 'wisp' ? ENEMY_INDEX.wisp : ENEMY_INDEX.shardling;
}

function spawnRegular(ctx: SimCtx, type: number, arc?: number, halfArc?: number): number {
  const instability = ctx.progress.instability;
  if (!ctx.rng.spawn.chance(D.mutationChance + instability * D.mutationChancePerInstability)) {
    return ringSpawn(ctx, type, undefined, arc, halfArc);
  }
  const mutation = rollMutation(ctx.rng.spawn, ctx.world.ecology.mutations, 1 + instability, 1);
  return ringSpawn(ctx, type, { mutation }, arc, halfArc);
}

export function updateDirector(ctx: SimCtx): void {
  const s = ctx.director;
  const p = ctx.progress;
  if (ctx.dev.noSpawn || ctx.cfg.dev?.noSpawn || p.runOver || p.bossActive) return;
  if (!s.warned && ctx.time >= D.collapseWarningAt && !p.bossActive && !p.bossDefeated) {
    s.warned = true;
    ctx.events.push({ t: 'announce', key: 'announce.collapseWarning' });
  }
  if (!p.collapse && ctx.time >= D.collapseAt && !p.bossActive && !p.bossDefeated) {
    p.collapse = true;
    s.nextWraithWave = ctx.time;
    ctx.events.push({ t: 'announce', key: 'announce.collapseStart' });
  }

  const e = enemyColumns(ctx.enemies);
  let alive = 0;
  for (let i = 0; i < e.count; i++) {
    if (e.state[i] === EnemyState.Dying) continue;
    const home = e.guardPoi[i] ? ctx.world.pois[e.guardPoi[i] - 1] : undefined;
    const away = home && (ctx.player.x - home.x) ** 2 + (ctx.player.z - home.z) ** 2 > OBJECTIVES.guardLeash ** 2;
    if (!away) alive++;
    if (e.flags[i] & (EF.Falling | EF.Seal | EF.Sunk)) continue;
    if (home) {
      // 수호자는 플레이어를 따라 다른 구역에 재배치하지 않는다. 이탈 시 체력과 소속을 유지하고 복귀한다.
      const leash = away ? OBJECTIVES.guardRange + 1 : OBJECTIVES.guardLeash;
      if ((e.x[i] - home.x) ** 2 + (e.z[i] - home.z) ** 2 <= leash ** 2) continue;
      if (!randomWalkableNear(ctx, ctx.rng.poi, home.x, home.z, 3, OBJECTIVES.guardRange, ENEMY_TYPES[e.type[i]].floating, ctx.tmp)) continue;
    } else {
      if (e.elite[i]) continue;
      const dx = e.x[i] - ctx.player.x, dz = e.z[i] - ctx.player.z;
      if (dx * dx + dz * dz <= D.recycleDistance ** 2 || !ringPosition(ctx, e.type[i], ctx.tmp)) continue;
    }
    const x = ctx.tmp.x;
    const z = ctx.tmp.z;
    e.x[i] = e.safeX[i] = x;
    e.z[i] = e.safeZ[i] = z;
    e.y[i] = groundY(ctx, x, z) + e.hoverY[i];
    e.vx[i] = e.vz[i] = e.wantVx[i] = e.wantVz[i] = e.kx[i] = e.kz[i] = 0;
    e.aiState[i] = e.aiT[i] = e.attack[i] = 0;
    e.state[i] = EnemyState.Spawning;
    e.stateTime[i] = 0;
  }
  const cap = Math.min(D.cap, BALANCE.maxAliveEnemies);
  const room = cap - 1; // A scripted Calamity can always enter at the core.
  const minute = ctx.time / D.minute;
  const bossFamily = p.bossActive ? ctx.world.calamity.summons || D.bossSummonFallback : undefined;

  if (p.collapse && !p.bossActive && ctx.time + 1e-8 >= s.nextWraithWave) {
    s.nextWraithWave = ctx.time + D.collapseWaveInterval;
    const size = Math.min(D.collapseWaveMax, D.collapseWaveStartSize + s.wraithWave++ * D.collapseWaveGrowth);
    const arc = spawnHeading(ctx);
    for (let j = 0; j < size && alive < room; j++) {
      if (ringSpawn(ctx, ENEMY_INDEX.collapseWraith, { flags: EF.NoXp }, arc) >= 0) alive++;
    }
  }

  if (!p.bossActive && ctx.time >= s.nextElite && alive < room) {
    const mutation = rollMutation(ctx.rng.spawn, ctx.world.ecology.mutations, 1 + p.instability, p.instability >= D.eliteSecondMutationAt ? 2 : 1);
    if (ringSpawn(ctx, normalType(ctx), { elite: 1, mutation }) >= 0) {
      s.nextElite = ctx.time + ctx.rng.spawn.range(D.eliteIntervalMin, D.eliteIntervalMax);
      alive++;
    }
  }

  if (s.wardenIndex < D.wardenAt.length && !p.bossActive && ctx.time >= D.wardenAt[s.wardenIndex] && alive < room) {
    if (ctx.time - s.lastSealWardenAt < D.wardenSealSkipWindow) s.wardenIndex++;   // a seal already brought one
    else if (ringSpawn(ctx, ENEMY_INDEX.warden, { elite: 2 }) >= 0) {
      s.wardenIndex++;
      alive++;
    }
  }

  const rate = p.bossActive ? D.bossBudget : p.collapse ? D.collapseBudget + s.wraithWave * D.collapseBudgetGrowth : 1;
  s.budget = Math.min(D.creditCap, s.budget + curve(D.creditsPerSecond, minute) * rate *
    (1 + p.instability * D.instabilityBudget) * D.difficulties[ctx.cfg.difficulty].budget * ctx.dt);
  const { opening, lateDensity } = D.difficulties[ctx.cfg.difficulty];
  const density = p.bossActive ? D.bossBudget : ramp(minute, D.densityRamp, 1, lateDensity);
  const target0 = Math.min(room - (p.bossActive ? 0 : D.collapseSlots), Math.ceil(curve(D.alive, minute) * density));
  const inOpening = !!opening && ctx.time < opening.until;
  const target = inOpening ? Math.min(target0, opening!.alive) : target0;
  // 정기 웨이브 한 번을 예고된 공세로 대체한다. 시간 건너뛰기나 보스전에는 밀린 공세를 쌓지 않는다.
  const surge = D.surges[s.surgeIndex];
  if (surge && !p.bossActive && !p.bossDefeated && !s.surgeWarned && ctx.time >= surge.at - D.surgeWarning && ctx.time < surge.at) {
    ctx.events.push({ t: 'announce', key: 'announce.surge' });
    s.surgeWarned = true;
  }
  const due = surge && ctx.time >= surge.at;
  const attack = due && s.surgeWarned && !p.bossActive && !p.bossDefeated && ctx.time < surge.at + 1;
  if (due) { s.surgeIndex++; s.surgeWarned = false; }
  if (attack || (ctx.time >= s.nextWave && !inOpening)) {
    s.nextWave = ctx.time + D.waveInterval;
    const limit = Math.min(room, target + (attack ? surge.size : D.waveOverflow));
    if (alive < (attack ? limit : target)) {
      const arc = spawnHeading(ctx);
      const family = bossFamily ?? ENEMY_TYPES[normalType(ctx)].family;
      const size = attack ? surge.size : Math.min(D.waveMaxSize, Math.floor(D.waveStartSize + minute * D.waveSizePerMinute));
      for (let j = 0; j < size && alive < limit; j++) {
        if (spawnRegular(ctx, normalType(ctx, family), arc) >= 0) {
          alive++;
          s.budget = Math.max(0, s.budget - 1);
        }
      }
      s.nextPack = Math.max(s.nextPack, ctx.time + D.packEvery[0]);    // breathing room after a wave
    }
  }

  // packs: one family from one direction, every packEvery s while under the alive target
  if (ctx.time >= s.nextPack && alive < target && s.budget >= 1) {
    const rng = ctx.rng.spawn;
    // breathing room shrinks with the deficit: a near-full field waits 6–8 s, a half-empty one only packEveryHungry s
    const deficit = (target - alive) / Math.max(1, target);
    const hunger = Math.min(1, deficit * 2);
    s.nextPack = ctx.time + rng.range(D.packEvery[0], D.packEvery[1]) * (1 - hunger) + D.packEveryHungry * hunger;
    const arc = spawnHeading(ctx);
    const family = bossFamily ?? ENEMY_TYPES[normalType(ctx)].family;
    const base = Math.floor(D.packSize + minute * D.packSizePerMinute);
    const size = Math.min(D.packMaxSize, Math.max(base, Math.ceil((target - alive) * 0.5)), target - alive + 2);
    for (let j = 0; j < size && s.budget >= 1; j++) {
      if (spawnRegular(ctx, normalType(ctx, family), arc, D.packHalfArc) < 0) continue;
      alive++;
      s.budget--;
    }
  }
  // the very start: fill up to the target immediately-ish (one pack per second) so the first fight is not empty
  if (!opening && ctx.time < 20 && alive < Math.min(target, 6) && s.budget >= 1 && ctx.tick % 60 === 0) {
    if (spawnRegular(ctx, normalType(ctx, bossFamily)) >= 0) s.budget--;
  }
}

/** XP multiplier for enemies spawned at `minute` (manual-casting density). */
export function xpScale(minute: number): number { return Math.min(D.xpMax, D.xpBase + D.xpQuad * minute * minute); }

/** Spawn one enemy of ENEMY_TYPES[typeIdx] at (x,z) with full stat scaling. Returns index or -1. */
export function spawnEnemyOfType(ctx: SimCtx, typeIdx: number, x: number, z: number, opts?: SpawnOptions): number {
  const def = ENEMY_TYPES[typeIdx];
  if (!def || !Number.isFinite(x) || !Number.isFinite(z)) return -1;
  const e = enemyColumns(ctx.enemies);
  const elite = opts?.elite ?? 0;
  const boss = elite === 3 || (opts?.flags !== undefined && (opts.flags & EF.Boss) !== 0);
  const cap = Math.min(D.cap, BALANCE.maxAliveEnemies) - Number(!boss && !ctx.progress.bossActive);
  if (e.count >= cap) {
    let alive = 0;
    for (let j = 0; j < e.count; j++) {
      if (e.state[j] !== EnemyState.Dying && ++alive >= cap) return -1;
    }
  }
  const i = allocEnemy(e);
  if (i < 0) return -1;
  const mutation = opts?.mutation ?? 0;
  const diff = D.difficulties[ctx.cfg.difficulty];
  const minute = (boss ? Math.max(CALAMITY.hpScaleTime, ctx.time) : ctx.time) / D.minute;
  const instability = 1 + (boss ? bossInstability(ctx.progress) : ctx.progress.instability) * D.instabilityStats;
  const speedTime = 1 + D.speedPerMinute * minute;
  // Collapse (세계 붕괴): every enemy spawned after collapseAt gets exponential pressure (hp & damage) so that
  // stalling the boss is never a safe strategy (GAME_DESIGN §3: "forces the boss or death").
  const collapseMin = ctx.progress.collapse && !boss ? Math.max(0, ctx.time - D.collapseAt) / D.minute : 0;
  const collapseMul = Math.pow(D.collapsePressure, collapseMin);
  const hpTime = (1 + D.hpPerMinute * minute + D.hpPerMinuteSquared * minute * minute) * collapseMul;
  const swift = (mutation & MutationFlag.swift) !== 0;
  const heavy = (mutation & MutationFlag.heavy) !== 0;
  const mp = MUTATION_PARAMS;
  // 현재 체력과 최대 체력에만 적용한다. 저주로 인한 불안정은 봉인 횟수에 포함하지 않는다.
  const seals = ctx.progress.sealsActivated;
  let hpPressure = instability;
  if (typeIdx === ENEMY_INDEX.warden) hpPressure = (instability + seals * D.wardenHpPerSeal) * sealHpMultiplier('warden', seals);
  else if (elite === 1) hpPressure *= D.eliteHp * sealHpMultiplier('elite', seals);
  const scale = (elite === 1 ? D.eliteScale : 1) * (heavy ? mp.heavy.scale : 1);

  e.type[i] = typeIdx;
  e.mutation[i] = mutation;
  e.elite[i] = elite;
  e.flags[i] = (opts?.flags ?? 0) | (def.floating ? EF.Floating : 0) |
    (def.family === 'collapse' ? EF.NoXp : 0) | (boss ? EF.Boss : 0) | (def.params.frontalShield ? EF.Shielded : 0);
  e.x[i] = e.safeX[i] = x;
  e.z[i] = e.safeZ[i] = z;
  e.hoverY[i] = def.hoverHeight;
  e.y[i] = groundY(ctx, x, z) + def.hoverHeight;
  e.yaw[i] = Math.atan2(ctx.player.x - x, ctx.player.z - z);
  e.scale[i] = def.scale * scale;
  e.radius[i] = def.radius * scale;
  const hpMultiplier = ramp(minute, D.hpRamp, diff.startHp, diff.hp);
  e.hp[i] = def.hp * hpMultiplier * hpPressure * hpTime * (swift ? mp.swift.hp : 1) * (heavy ? mp.heavy.hp : 1);
  e.maxHp[i] = e.lastHp[i] = e.hp[i];
  e.shield[i] = (mutation & MutationFlag.shielded) !== 0 ? e.maxHp[i] * mp.shielded.shield : 0;
  e.shieldAmount[i] = e.lastShield[i] = e.shield[i];
  e.speed[i] = def.speed * speedTime * (swift ? mp.swift.speed : 1) * (heavy ? mp.heavy.speed : 1);
  e.contactDmg[i] = def.contactDamage;
  e.dmgMul[i] = diff.damage * instability * (1 + D.damagePerMinute * minute) * (elite === 1 ? D.eliteDamage : 1) * collapseMul *
    (diff.opening && ctx.time < diff.opening.until && !boss ? diff.opening.damage : 1);
  e.baseDamage[i] = e.dmgMul[i];
  e.armor[i] = def.armor;
  e.mass[i] = def.mass * (heavy ? mp.heavy.mass : 1);
  e.xp[i] = (e.flags[i] & EF.NoXp) !== 0 ? 0 : def.xp * xpScale(ctx.time / D.minute) * (elite === 1 ? D.eliteHp : 1);
  const cooldown = (e.flags[i] & EF.Seal) && def.params.sealCooldown ? def.params.sealCooldown : def.params.cooldown;
  e.aiCd[i] = cooldown ? cooldown * 0.25 + (e.id[i] % 19) / 20 : 0;
  e.trailCd[i] = (e.id[i] % 19) / 20;
  // combat v3: elites wear an elemental ward; some normal enemies arrive pre-primed (innate status)
  const pool = ctx.offers?.pool ?? [];
  if ((elite === 1 || elite === 2) && !boss) e.ward[i] = pickWard(pool, ctx.rng.spawn);
  else if (!elite && !boss && (e.flags[i] & EF.NoXp) === 0 && ctx.time >= INNATE.from && ctx.rng.spawn.next() < INNATE.chance) {
    e.innate[i] = INNATE.kinds[Math.floor(ctx.rng.spawn.next() * INNATE.kinds.length)];
    e.innateT[i] = INNATE.reprime;                                    // primed on its first status step
  }
  ctx.hooks.onSpawnProbe?.(ctx, i);
  return i;
}
