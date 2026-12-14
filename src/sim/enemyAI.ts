// [W2] Enemy behaviour roles (chaser, charger, ranged, defender, splitter, summoner, support, zone, teleporter, turret)
// + elite/mini-boss modifiers + mutation runtime effects. Sets wantVx/wantVz, attack, emits telegraphs/hostile fx,
// applies contact damage to the player.
//
// Per-role use of the AI columns (aiState / aiT / aiCd / aiX / aiZ / aiA / aiB). aiCd always = cooldown until the next
// ability (counts down while > 0). `attack` (public 0..1) = wind-up progress, 1 during the strike, 0 idle.
// | behaviour            | aiState                               | aiT                 | aiX,aiZ            | aiA        | aiB          |
// |----------------------|---------------------------------------|---------------------|--------------------|------------|--------------|
// | chaser / splitter    | 0                                     | –                   | –                  | –          | –            |
// | charger (dartling,   | 0 approach · 1 wind-up · 2 dash ·     | state timer         | dash dir (unit)    | –          | –            |
// |  sentinel)           | 3 recover                             |                     |                    |            |              |
// | ranged (hexwisp)     | 0 move/strafe · 1 aim                 | aim timer           | aim dir (unit)     | –          | strafe sign  |
// | defender (bulwark,   | 0                                     | –                   | –                  | –          | –            |
// |  geode)              |                                       |                     |                    |            |              |
// | warden (mini-boss)   | 0 chase · 1 ring · 2 aim · 3 dash · 4 rupture | state timer | dash dir (unit)    | next move  | combo stage  |
// | summoner (broodrift) | 0 move · 1 summon wind-up             | wind-up timer       | summon centre      | –          | strafe sign  |
// | support (bloomwisp,  | 0 (pulses on aiCd)                    | –                   | –                  | –          | strafe sign  |
// |  prismCore)          |                                       |                     |                    |            |              |
// | zone (devourer)      | 0 (drops a voidPool on aiCd)          | –                   | –                  | –          | –            |
// | teleporter (blinker) | 0 chase · 1 blink wind-up             | wind-up timer       | blink destination  | –          | –            |
// | turret (ringOrb)     | 0 drift · 1 beam wind-up · 2 firing   | state timer         | beam dir (unit)    | –          | strafe sign  |
// | boss                 | untouched here — boss.ts drives wantV                                                          |
//
// Disabled = frozenT > 0 || staggerT > 0 (W3 expresses shock micro-stuns as short staggerT pulses): no movement, no
// contact damage, any wind-up is cancelled (state → 0 / charger → recover) and its owner-bound telegraph dies unstruck.
// Charger wind-ups are additionally cancelled by slows (slowMul < ENEMY_AI.minWindupSlow) and knockback
// (|kx,kz| > ENEMY_AI.minKnockbackInterrupt).
//
// Bulwark frontal shield (EF.Shielded, maintained here; the damage rule is applied by W3's combat):
//   while EF.Shielded is set and the hit ORIGIN (HitSpec.originX/Z, else the player position) lies within ±60° of the
//   enemy's facing (yaw; facing vector = (sin yaw, cos yaw)), the hit deals ×0.25 — unless spec.purge or the hit is a
//   lightning chain jump. The flag is cleared while the bulwark is disabled (frozen/staggered) and set again after.
//   This AI writes yaw = direction to the player every step for defenders/turrets/wind-ups.

import { ENEMY_AI, ENEMY_INDEX, ENEMY_TYPES, MUTATION_PARAMS } from '../data/enemies';
import { BALANCE } from '../data/balance';
import { HOSTILE, OBJECTIVES } from '../data/director';
import { MutationFlag } from '../data/defs';
import { EnemyState } from './api';
import type { SimCtx } from './ctx';
import { EF } from './enemyStore';
import { enemyColumns, spawnEnemyOfType, type EnemyW2 } from './director';
import { sampleFlow } from './flowfield';
import { damagePlayer } from './player';
import { alliesOf, allyAggro } from './allies';
import { groundY, isWalkable, lineOfSight } from './worldQuery';
import { Walk, walkAt, type Poi } from '../world/types';
import {
  DK_CONTACT, DK_PROJECTILE, FU_BEAM, FU_BOLT, FU_RING, FU_SUMMON, spawnSupportLink, spawnTelegraph, spawnZone,
} from './hostile';

const B_CHASE = 0, B_CHARGE = 1, B_RANGED = 2, B_DEFEND = 3, B_SUMMON = 4, B_HEAL = 5, B_PRISM = 6, B_ZONE = 7,
  B_BLINK = 8, B_TURRET = 9, B_WARDEN = 10, B_BOSS = 11;

const BEH = new Uint8Array(ENEMY_TYPES.length);
for (const d of ENEMY_TYPES) {
  BEH[d.index] = d.id === 'warden' ? B_WARDEN : d.id === 'prismCore' ? B_PRISM : d.id === 'bloomwisp' ? B_HEAL :
    d.role === 'charger' ? B_CHARGE : d.role === 'ranged' ? B_RANGED : d.role === 'defender' ? B_DEFEND :
    d.role === 'summoner' ? B_SUMMON : d.role === 'support' ? B_HEAL : d.role === 'zone' ? B_ZONE :
    d.role === 'teleporter' ? B_BLINK : d.role === 'turret' ? B_TURRET : d.role === 'boss' ? B_BOSS : B_CHASE;
}

const PR = BALANCE.playerRadius;
const S1 = 1 << 1, S12 = (1 << 1) | (1 << 2);
const MP = MUTATION_PARAMS;

/** Player move-speed multiplier from hostile effects (frostCore chill). W1's player movement should multiply by it. */
export function playerSlowMul(ctx: SimCtx): number {
  return ctx.director.playerChillT > 0 ? 1 - HOSTILE.playerChillSlow : 1;
}

const BLIND_DRIFT = 0.35;          // M3: blinded enemies drift at this fraction of their speed
function setWant(e: EnemyW2, i: number, vx: number, vz: number): void { e.wantVx[i] = vx; e.wantVz[i] = vz; }

/** Seek the player: ground enemies follow the flow field when available, floating ones (or fallback) go direct. */
function chase(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number): void {
  if (!floating && sampleFlow(ctx, e.x[i], e.z[i], ctx.tmp2)) setWant(e, i, ctx.tmp2.x * spd, ctx.tmp2.z * spd);
  else setWant(e, i, ux * spd, uz * spd);
}

/** Keep a distance band [near, far] from the player, strafing inside it. */
function band(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number, near: number, far: number): void {
  if (dist > far) { chase(ctx, e, i, floating, spd, ux, uz); return; }
  if (e.aiB[i] === 0) e.aiB[i] = ctx.rng.ai.sign();
  else if ((ctx.tick + i) % 15 === 0 && ctx.rng.ai.chance(0.12)) e.aiB[i] = -e.aiB[i];
  const side = e.aiB[i] * spd * ENEMY_AI.strafeSpeed;
  const radial = dist < near ? -spd * ENEMY_AI.strafeRadial : 0;
  setWant(e, i, -uz * side + ux * radial, ux * side + uz * radial);
}

/** M5c Fear: run away from the player; turn up to ±120° around walls / edges so a fleeing enemy never leaves walkable
 *  ground or pins itself on a wall. */
const FLEE_TRY = [0, 0.6, -0.6, 1.2, -1.2, 2.1, -2.1];
function flee(ctx: SimCtx, e: EnemyW2, i: number, spd: number, pdx: number, pdz: number): void {
  const l = Math.hypot(pdx, pdz) || 1;
  const ax = -pdx / l, az = -pdz / l;
  for (const a of FLEE_TRY) {
    const c = Math.cos(a), s = Math.sin(a);
    const vx = ax * c + az * s, vz = -ax * s + az * c;
    if (walkAt(ctx.world, e.x[i] + vx * 1.5, e.z[i] + vz * 1.5) === Walk.Open) { setWant(e, i, vx * spd, vz * spd); e.yaw[i] = Math.atan2(vx, vz); return; }
  }
  setWant(e, i, 0, 0);
}

function cancelWindup(e: EnemyW2, i: number, beh: number): void {
  e.attack[i] = 0;
  if (beh === B_CHARGE) {
    if (e.aiState[i] === 1) { e.aiState[i] = 3; e.aiT[i] = ENEMY_TYPES[e.type[i]].params.recovery * 0.6; }
  } else if (e.aiState[i] !== 0) {
    e.aiState[i] = 0;
    if (beh === B_WARDEN) e.aiB[i] = 0;
    if (e.aiCd[i] < 0.6) e.aiCd[i] = 0.6;
  }
}

export function updateEnemyAI(ctx: SimCtx): void {
  const e = enemyColumns(ctx.enemies);
  const dt = ctx.dt, now = ctx.time, tick = ctx.tick;
  const px = ctx.player.x, pz = ctx.player.z;
  const dir = ctx.director;
  if (dir.playerChillT > 0) dir.playerChillT -= dt;
  let contactChecked = !ctx.player.alive;
  const n = e.count;
  // M3 voidVeil: blinded enemies (status column blindT = expiry time) lose the player — slow drift along their facing,
  // no wind-ups, no contact damage. Bosses ignore it.
  const blindT = (ctx.enemies as unknown as { blindT?: Float32Array }).blindT;
  const stasisT = (ctx.enemies as unknown as { stasisT?: Float32Array }).stasisT;
  // M5c: Fear (flee the player), Dazzle (half attack speed), slick ice (velocity carries), allied units (taunt)
  const sx = ctx.enemies as unknown as { fearT: Float32Array; dazzleT: Float32Array; slickT: Float32Array; graveUntil: Float32Array };
  const fearT = sx.fearT, dazzleT = sx.dazzleT, slickT = sx.slickT;
  const allies = alliesOf(ctx);

  for (let i = 0; i < n; i++) {
    const st = e.state[i];
    if (st === EnemyState.Dying) continue;
    if (st === EnemyState.Spawning || (e.flags[i] & (EF.Falling | EF.Sunk))) { e.wantVx[i] = 0; e.wantVz[i] = 0; e.attack[i] = 0; continue; }
    // M5b stasisHex: time stopped — no movement, no attacks, no contact damage
    if (stasisT && stasisT[i] > 0) {
      setWant(e, i, 0, 0); e.attack[i] = 0;
      if (e.type[i] === ENEMY_INDEX.warden) cancelWindup(e, i, B_WARDEN);
      continue;
    }
    const t = e.type[i], def = ENEMY_TYPES[t], beh = BEH[t], p = def.params;
    // 손아귀에 끌려 들어간 적은 공격과 접촉 피해만 멈추고, 다른 주문의 표적으로는 남는다.
    if (sx.graveUntil?.[i] > now) {
      setWant(e, i, 0, 0); cancelWindup(e, i, beh); continue;
    }
    if (e.guardPoi[i]) {
      const home = ctx.world.pois[e.guardPoi[i] - 1];
      if ((px - home.x) ** 2 + (pz - home.z) ** 2 > OBJECTIVES.guardLeash ** 2) {
        setWant(e, i, 0, 0); cancelWindup(e, i, beh); continue;
      }
    }
    const floating = (e.flags[i] & EF.Floating) !== 0;
    if (e.aiCd[i] > 0) e.aiCd[i] -= dazzleT && dazzleT[i] > 0 ? dt * 0.5 : dt;

    // M5c: an enemy taunted by an allied unit walks straight at it instead of the player
    const ally = allies.length && beh !== B_BOSS ? allyAggro(ctx, i, allies) : null;
    const fl = floating || ally !== null;
    const pdx = px - e.x[i], pdz = pz - e.z[i], pd2 = pdx * pdx + pdz * pdz;
    const dx = ally ? ally.x - e.x[i] : pdx, dz = ally ? ally.z - e.z[i] : pdz;
    const d2 = dx * dx + dz * dz, dist = Math.sqrt(d2);
    const inv = dist > 1e-4 ? 1 / dist : 0, ux = dx * inv, uz = dz * inv;

    // last walkable ground point (fell-off XP drop), staggered every 4 steps
    if (!floating && ((tick + i) & 3) === 0 && walkAt(ctx.world, e.x[i], e.z[i]) === Walk.Open) { e.safeX[i] = e.x[i]; e.safeZ[i] = e.z[i]; }

    const aura = e.auraUntil[i] > now ? MP.empowering.multiplier : 1;
    e.dmgMul[i] = e.baseDamage[i] * aura;
    const spd = e.speed[i] * aura;
    const mut = e.mutation[i];

    if (mut) mutationTick(ctx, e, i, mut);

    // dev `dummies` (spell gallery only; undefined in a normal run): stand still, never attack — knockback / pull still move it
    if (ctx.dev.dummies && beh !== B_BOSS && !ctx.enemies.ally?.[i]) { setWant(e, i, 0, 0); cancelWindup(e, i, beh); continue; }
    const disabled = e.frozenT[i] > 0 || e.staggerT[i] > 0;
    if (disabled) {
      if (beh !== B_BOSS) setWant(e, i, 0, 0);
      cancelWindup(e, i, beh);
      if (beh === B_DEFEND && p.frontalShield) e.flags[i] &= ~EF.Shielded;
      continue;
    }

    if (blindT && blindT[i] > now && beh !== B_BOSS) {
      const a = e.yaw[i] + Math.sin(now * 1.7 + i) * 0.8;
      setWant(e, i, Math.sin(a) * spd * BLIND_DRIFT, Math.cos(a) * spd * BLIND_DRIFT);
      cancelWindup(e, i, beh);
      if (beh === B_DEFEND && p.frontalShield) e.flags[i] &= ~EF.Shielded;
      continue;
    }

    // M5c wailingGale: Terrified enemies flee the player at 70 % speed (never off walkable ground), no attacks / contact
    if (fearT && fearT[i] > 0 && beh !== B_BOSS) {
      flee(ctx, e, i, spd * 0.7, pdx, pdz);
      cancelWindup(e, i, beh);
      if (beh === B_DEFEND && p.frontalShield) e.flags[i] &= ~EF.Shielded;
      continue;
    }

    switch (beh) {
      case B_CHASE: chase(ctx, e, i, fl, spd, ux, uz); break;
      case B_DEFEND:
        // shield bash (bulwark, params.bash): a 0.45 s telegraphCone wind-up in front, then the contact damage lands
        // only on whoever is still inside the cone. Replaces its untelegraphed passive contact damage.
        if (p.bash && e.aiState[i] === 1) {
          setWant(e, i, 0, 0);
          e.aiT[i] -= dt;
          if (e.aiT[i] <= 0) { e.aiState[i] = 0; e.aiCd[i] = p.bashCooldown; }
        } else {
          chase(ctx, e, i, fl, spd, ux, uz);
          if (p.bash && e.aiCd[i] <= 0 && dist <= e.radius[i] + PR + p.bashReach) {
            e.aiState[i] = 1; e.aiT[i] = p.bashWarn;
            setWant(e, i, 0, 0);
            const fy = e.yaw[i];
            const tf = spawnTelegraph(ctx, {
              kind: 'telegraphCone', x: e.x[i], z: e.z[i], dx: Math.sin(fy), dz: Math.cos(fy),
              radius: e.radius[i] + p.bashReach, length: e.radius[i] + p.bashReach, warn: p.bashWarn,
              dmg: e.contactDmg[i] * e.dmgMul[i], dmgKind: DK_CONTACT, ownerIdx: i, ownerStates: 1 << 1,
            });
            if (tf) tf.data[0] = p.bashHalfAngle;
          }
        }
        if (p.frontalShield) {
          e.flags[i] |= EF.Shielded;
          // the shield turns toward the player at most turnRate rad/s (flanking by dashing around it works)
          if (dist > 1e-4) {
            const want = Math.atan2(ux, uz);
            if (!p.turnRate) e.yaw[i] = want;
            else {
              let dy = want - e.yaw[i];
              dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
              const mx = p.turnRate * ctx.dt;
              e.yaw[i] += dy > mx ? mx : dy < -mx ? -mx : dy;
            }
          }
        }
        break;
      case B_CHARGE: charger(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_RANGED: ranged(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_WARDEN: warden(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_SUMMON: summoner(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_HEAL:
      case B_PRISM: support(ctx, e, i, beh, floating, spd, ux, uz, dist); break;
      case B_ZONE:
        chase(ctx, e, i, fl, spd, ux, uz);
        if (e.aiCd[i] <= 0) {
          e.aiCd[i] = p.cooldown;
          spawnZone(ctx, 'voidPool', e.x[i], e.z[i], p.radius, p.life, p.warning, p.damage * e.dmgMul[i], 'dark', e.id[i]);
        }
        break;
      case B_BLINK: blinker(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_TURRET: turret(ctx, e, i, fl, spd, ux, uz, dist); break;
      case B_BOSS: break;
    }

    // contact damage: at most one damagePlayer call per step (player invulnerability gates the rest anyway)
    if (!contactChecked && !(beh===B_BOSS && ctx.boss.strike) && !(beh === B_DEFEND && p.bash)) {
      const r = e.radius[i] + PR + 0.05;
      if (pd2 < r * r) {
        contactChecked = true;
        if (damagePlayer(ctx, e.contactDmg[i] * e.dmgMul[i], undefined, e.x[i], e.z[i], 'contact', e.id[i], ENEMY_TYPES[e.type[i]].id) && (mut & MutationFlag.frostCore)) {
          dir.playerChillT = Math.max(dir.playerChillT, MP.frostCore.duration);
        }
      }
    }
  }

  // M5c frozenTide slick ice: steering keeps only 20 % (the velocity carries)
  if (slickT) for (let i = 0; i < n; i++) {
    if (slickT[i] <= 0 || e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
    e.wantVx[i] = 0.8 * e.vx[i] + 0.2 * e.wantVx[i]; e.wantVz[i] = 0.8 * e.vz[i] + 0.2 * e.wantVz[i];
  }

  // empowering auras (brute-force scan, staggered; few emitters)
  for (let i = 0; i < n; i++) {
    if (!(e.mutation[i] & MutationFlag.empowering) || e.state[i] !== EnemyState.Alive || ((tick + i) % 12) !== 0) continue;
    const r2 = MP.empowering.radius * MP.empowering.radius, x = e.x[i], z = e.z[i], until = now + 0.3;
    for (let j = 0; j < e.count; j++) {
      if (j === i || e.state[j] !== EnemyState.Alive) continue;
      const ax = e.x[j] - x, az = e.z[j] - z;
      if (ax * ax + az * az <= r2) e.auraUntil[j] = until;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
function charger(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params, dt = ctx.dt;
  switch (e.aiState[i]) {
    case 0:
      chase(ctx, e, i, floating, spd, ux, uz);
      if (e.aiCd[i] <= 0 && dist <= p.range && dist > 1.5) {
        e.aiState[i] = 1; e.aiT[i] = p.warning; e.aiX[i] = ux; e.aiZ[i] = uz;
        e.yaw[i] = Math.atan2(ux, uz);
        spawnTelegraph(ctx, {
          kind: 'telegraphLine', x: e.x[i], z: e.z[i], dx: ux, dz: uz, radius: e.radius[i], length: p.distance,
          warn: p.warning, ownerIdx: i, ownerStates: S1, dmgKind: DK_CONTACT,
        });
        if (p.slamRadius) {
          const ex = e.x[i] + ux * p.distance, ez = e.z[i] + uz * p.distance;
          spawnTelegraph(ctx, {
            kind: 'telegraphCircle', x: ex, z: ez, radius: p.slamRadius, warn: p.warning + p.distance / p.dashSpeed,
            dmg: p.slamDamage * e.dmgMul[i], dmgKind: DK_CONTACT, ownerIdx: i, ownerStates: S12,
          });
        }
      }
      break;
    case 1: {
      setWant(e, i, 0, 0);
      const k2 = e.kx[i] * e.kx[i] + e.kz[i] * e.kz[i];
      if (e.slowMul[i] < ENEMY_AI.minWindupSlow || k2 > ENEMY_AI.minKnockbackInterrupt ** 2) { cancelWindup(e, i, B_CHARGE); break; }
      e.aiT[i] -= dt;
      e.attack[i] = Math.min(1, 1 - e.aiT[i] / p.warning);
      if (e.aiT[i] <= 0) { e.aiState[i] = 2; e.aiT[i] = p.distance / p.dashSpeed; e.attack[i] = 1; }
      break;
    }
    case 2:
      setWant(e, i, e.aiX[i] * p.dashSpeed, e.aiZ[i] * p.dashSpeed);
      e.yaw[i] = Math.atan2(e.aiX[i], e.aiZ[i]);
      e.aiT[i] -= dt;
      if (e.aiT[i] <= 0) { e.aiState[i] = 3; e.aiT[i] = p.recovery; }
      break;
    default:
      setWant(e, i, 0, 0);
      e.attack[i] = Math.max(0, e.attack[i] - dt * 3);
      e.aiT[i] -= dt;
      if (e.aiT[i] <= 0) { e.aiState[i] = 0; e.aiCd[i] = p.cooldown; e.attack[i] = 0; }
  }
}

function ranged(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params;
  if (e.aiState[i] === 1) {
    setWant(e, i, 0, 0);
    e.yaw[i] = Math.atan2(e.aiX[i], e.aiZ[i]);
    e.aiT[i] -= ctx.dt;
    e.attack[i] = Math.min(1, 1 - e.aiT[i] / p.warning);
    if (e.aiT[i] <= 0) { e.aiState[i] = 0; e.attack[i] = 0; e.aiCd[i] = p.cooldown * ctx.rng.ai.range(0.85, 1.15); }
    return;
  }
  band(ctx, e, i, floating, spd, ux, uz, dist, p.near, p.range);
  // throttled decision (every 0.25 s, staggered by index)
  if (e.aiCd[i] > 0 || dist > p.range + 2 || ((ctx.tick + i) % 15) !== 0) return;
  if (!lineOfSight(ctx, e.x[i], e.z[i], ctx.player.x, ctx.player.z)) return;
  e.aiState[i] = 1; e.aiT[i] = p.warning; e.aiX[i] = ux; e.aiZ[i] = uz;
  spawnTelegraph(ctx, {
    kind: 'telegraphLine', x: e.x[i], y: e.y[i] + 0.9 * e.scale[i], z: e.z[i], dx: ux, dz: uz, radius: p.boltRadius,
    length: p.boltSpeed * p.boltLife, warn: p.warning, ownerIdx: i, ownerStates: S1, dmgKind: DK_PROJECTILE,
    follow: FU_BOLT, followLife: p.boltLife, followDmg: p.damage * e.dmgMul[i], followExtra: p.boltSpeed, element: 'dark',
  });
}

const W_RING = 1, W_AIM = 2, W_DASH = 3, W_RUPTURE = 4, W_SEAL = 5;
const W_ROTATION = [W_RING, W_AIM, W_RING, W_RUPTURE] as const;

// 감시자의 원형 공격 차례만 전장별로 바꾼다. 파괴·결빙으로 표적이 사라져도 그 차례를 소모한다.
function sealAttack(ctx: SimCtx, e: EnemyW2, i: number, poi: Poi): void {
  const { kind, yaw } = poi.arena!;
  const base = { ownerIdx: i, ownerStates: 1 << W_SEAL, dmgKind: DK_CONTACT };
  const x = e.x[i], z = e.z[i], dmg = ENEMY_TYPES[e.type[i]].params.damage * e.dmgMul[i];
  let warn = 1.1;
  if (kind === 'plaza') {
    const count = Math.min(3, 5 - e.summonCount[i]);
    for (let j = 0; j < count; j++) {
      const a = yaw + (j * 2 + e.aiA[i] / 2) * Math.PI / 3;
      const sx = poi.x + Math.sin(a) * 7.5, sz = poi.z + Math.cos(a) * 7.5;
      if (!isWalkable(ctx, sx, sz, false)) continue;
      spawnTelegraph(ctx, { ...base, kind: 'telegraphCircle', x: sx, z: sz, radius: 1.3, warn, follow: FU_SUMMON });
    }
  } else if (kind === 'pass') {
    warn = 0.85;
    spawnTelegraph(ctx, { ...base, kind: 'telegraphCircle', x, z, radius: 4.2, warn, dmg, element: 'earth' });
  } else {
    let targets = 0;
    for (let j = 0; j < ctx.env.count; j++) {
      const o = ctx.env.objs[j];
      if (o.dynamic || !o.alive || o.consumed > 0 || (o.x - poi.x) ** 2 + (o.z - poi.z) ** 2 > 81) continue;
      if (kind === 'flood' && o.kind === 'puddle' && o.stateKind !== 'puddleFreeze') {
        warn = 0.95 + targets++ * 0.28;
        spawnTelegraph(ctx, { ...base, kind: 'telegraphCircle', x: o.x, z: o.z, radius: o.r, warn,
          dmg: dmg * 0.8, element: 'water', sourceEnv: j });
      } else if (kind === 'prism' && o.kind === 'crystal') {
        // 두 구간 모두 예고 시점의 위치로 고정한다.
        const beam = (ax: number, az: number, bx: number, bz: number, extra: number) => {
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.01) return;
          spawnTelegraph(ctx, { ...base, kind: 'telegraphLine', x: ax, z: az, dx: (bx - ax) / len, dz: (bz - az) / len,
            radius: 0.6, length: len + extra, warn, follow: FU_BEAM, followLife: 0.3, followDmg: dmg * 0.75,
            element: 'light', sourceEnv: j });
        };
        beam(x, z, o.x, o.z, 0);
        beam(o.x, o.z, ctx.player.x, ctx.player.z, 4);
        if (++targets === 2) break;
      }
    }
  }
  e.aiState[i] = W_SEAL; e.aiT[i] = e.aiX[i] = warn;
}

// aiB: 첫 공격 전/연계 종료(0), 연계 가능(1), 후속 공격 대기·시전 중(2).
function warden(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params, state = e.aiState[i], seal = (e.flags[i] & EF.Seal) !== 0;
  const ruptureTime = p.ruptureWarning + 2 * p.ruptureInterval;
  const k = e.sealPoi[i] - 1;
  const poi = k >= 0 && ctx.pois.progress[k] < OBJECTIVES.sealSeconds ? ctx.world.pois[k] : undefined;
  const signature = W_ROTATION[e.aiA[i]] === W_RING && poi?.arena &&
    (ctx.player.x - poi.x) ** 2 + (ctx.player.z - poi.z) ** 2 <= 14 ** 2 ? poi.arena.kind : undefined;
  if (state !== 0) {
    if (state === W_DASH) {
      // 일반 이동 판정으로 벽·절벽·감속을 적용한다. 돌진 피해도 기존 접촉 피해 한 종류만 쓴다.
      const speed = Math.min(p.dashSpeed, e.aiT[i] * p.dashSpeed / ctx.dt);
      setWant(e, i, e.aiX[i] * speed, e.aiZ[i] * speed);
    } else {
      setWant(e, i, 0, 0);
      if (state === W_AIM && e.kx[i] ** 2 + e.kz[i] ** 2 > ENEMY_AI.minKnockbackInterrupt ** 2) {
        cancelWindup(e, i, B_WARDEN);
        return;
      }
      const duration = state === W_SEAL ? e.aiX[i] : state === W_RING ? p.warning : state === W_AIM ? p.chargeWarning : ruptureTime;
      e.attack[i] = Math.min(1, 1 - (e.aiT[i] - ctx.dt) / duration);
    }
    e.aiT[i] -= ctx.dt;
    if (e.aiT[i] > 1e-6) return;
    if (state === W_AIM) {
      e.aiState[i] = W_DASH; e.aiT[i] = p.distance / p.dashSpeed;
      return;
    }
    if (state === W_DASH && signature === 'pass') {
      setWant(e, i, 0, 0);
      sealAttack(ctx, e, i, poi!);
      return;
    }
    e.aiState[i] = 0; e.attack[i] = 0;
    e.aiA[i] = (e.aiA[i] + 1) % W_ROTATION.length;
    e.aiB[i] = e.aiB[i] === 2 ? 0 : 1;
    e.aiCd[i] = seal ? p.sealCooldown : p.cooldown;
    return;
  }

  // 회복 중 절반을 넘겨 깎아도 연계한다. 두 번째 공격 뒤에는 반드시 정상 재사용 시간을 둔다.
  if (e.aiB[i] === 1 && e.hp[i] <= e.maxHp[i] * p.comboHp) {
    e.aiB[i] = 2;
    e.aiCd[i] = Math.min(e.aiCd[i], seal ? p.sealComboDelay : p.comboDelay);
  }
  if (e.aiCd[i] > 0 || dist > p.range) {
    chase(ctx, e, i, floating, spd, ux, uz);
    return;
  }
  setWant(e, i, 0, 0);
  if (dist > 1e-4) e.yaw[i] = Math.atan2(ux, uz);
  const move = signature === 'pass' ? W_AIM : W_ROTATION[e.aiA[i]];
  if (signature && signature !== 'rift' && !(signature === 'pass' && dist > e.radius[i] + PR)) {
    sealAttack(ctx, e, i, poi!);
    return;
  }
  if (move === W_RING) {
    e.aiState[i] = W_RING; e.aiT[i] = p.warning;
    const f = spawnTelegraph(ctx, {
      kind: 'telegraphRing', x: e.x[i], z: e.z[i], radius: p.radius, warn: p.warning, ownerIdx: i, ownerStates: S1,
      dmgKind: DK_CONTACT, follow: FU_RING, followLife: p.life, followDmg: p.damage * e.dmgMul[i] * (signature === 'rift' ? 0.8 : 1),
      element: signature === 'rift' ? 'wind' : 'earth', followExtra: signature === 'rift' ? 2.6 : 0,
    });
    if (f) f.data[0] = p.width;
  } else if (move === W_AIM && dist > e.radius[i] + PR) {
    // 예고한 방향을 고정한다. 예고를 생성하지 못한 경우 보이지 않는 돌진을 금지한다.
    const line = spawnTelegraph(ctx, {
      kind: 'telegraphLine', x: e.x[i], z: e.z[i], dx: ux, dz: uz, radius: e.radius[i], length: p.distance,
      warn: p.chargeWarning, ownerIdx: i, ownerStates: 1 << W_AIM, dmgKind: DK_CONTACT,
    });
    if (!line) { e.aiCd[i] = 0.5; return; }
    e.aiState[i] = W_AIM; e.aiT[i] = p.chargeWarning; e.aiX[i] = ux; e.aiZ[i] = uz;
  } else {
    // 밀착 시에도 즉시 돌진하지 않는다. 시전 시점의 표적과 양옆을 한꺼번에 예고한다.
    e.aiState[i] = W_RUPTURE; e.aiT[i] = ruptureTime;
    const x = e.x[i] + ux * dist, z = e.z[i] + uz * dist;
    const sideX = dist > 1e-4 ? -uz : 1, sideZ = dist > 1e-4 ? ux : 0;
    for (let j = 0; j < 3; j++) {
      const offset = j === 0 ? 0 : j === 1 ? p.ruptureSpacing : -p.ruptureSpacing;
      spawnTelegraph(ctx, {
        kind: 'telegraphCircle', x: x + sideX * offset, z: z + sideZ * offset, radius: p.ruptureRadius,
        warn: p.ruptureWarning + j * p.ruptureInterval, ownerIdx: i, ownerStates: 1 << W_RUPTURE,
        dmgKind: DK_CONTACT, dmg: p.damage * e.dmgMul[i], element: 'earth',
      });
    }
  }
}

function summoner(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params;
  if (e.aiState[i] === 1) {
    setWant(e, i, 0, 0);
    e.aiT[i] -= ctx.dt;
    e.attack[i] = Math.min(1, 1 - e.aiT[i] / p.warning);
    if (e.aiT[i] > 0) return;
    e.aiState[i] = 0; e.attack[i] = 0; e.aiCd[i] = p.cooldown;
    const want = Math.min(p.children, p.cap - e.summonCount[i]);
    const rng = ctx.rng.ai, cx = e.aiX[i], cz = e.aiZ[i];
    for (let k = 0; k < want; k++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(0, p.radius * 0.7);
      const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      const type = rng.chance(0.3) && ctx.time >= ENEMY_TYPES[ENEMY_INDEX.blinker].unlockTime ? ENEMY_INDEX.blinker : ENEMY_INDEX.shardling;
      if (!isWalkable(ctx, x, z, false)) continue;
      const c = spawnEnemyOfType(ctx, type, x, z, { flags: EF.Summoned | EF.NoXp | (e.flags[i] & EF.Seal) });
      if (c < 0) break;
      e.summonParentId[c] = e.id[i]; e.summonParentHint[c] = i;
      e.summonCount[i]++;
    }
    ctx.events.push({ t: 'burst', kind: 'riftSummon', x: cx, y: groundY(ctx, cx, cz), z: cz, radius: p.radius, elements: [], power: 1, hostile: true });
    return;
  }
  band(ctx, e, i, floating, spd * 0.8, ux, uz, dist, 8, 12);
  if (e.aiCd[i] <= 0 && dist <= p.range && e.summonCount[i] < p.cap) {
    const cx = e.x[i] + ux * 3, cz = e.z[i] + uz * 3;
    e.aiState[i] = 1; e.aiT[i] = p.warning; e.aiX[i] = cx; e.aiZ[i] = cz;
    spawnTelegraph(ctx, { kind: 'telegraphCircle', x: cx, z: cz, radius: p.radius, warn: p.warning, ownerIdx: i, ownerStates: S1 });
  }
}

function support(ctx: SimCtx, e: EnemyW2, i: number, beh: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params;
  band(ctx, e, i, floating, spd, ux, uz, dist, Math.max(3, p.range - 2), p.range + 2);
  if (e.aiCd[i] > 0) return;
  e.aiCd[i] = p.interval;
  const r2 = p.radius * p.radius, x = e.x[i], z = e.z[i];
  let links = 0;
  for (let j = 0; j < e.count; j++) {
    if (e.state[j] !== EnemyState.Alive || (e.flags[j] & EF.Boss)) continue;
    const ax = e.x[j] - x, az = e.z[j] - z;
    if (ax * ax + az * az > r2) continue;
    if (beh === B_HEAL) {
      const h = e.hp[j] + e.maxHp[j] * p.healRate * p.interval;
      e.hp[j] = h > e.maxHp[j] ? e.maxHp[j] : h;
    } else if (j !== i) {
      const s = e.maxHp[j] * p.shield;
      if (e.shield[j] < s) e.shield[j] = s;
      if (links < HOSTILE.linkMax && spawnSupportLink(ctx, i, j)) links++;
    }
  }
  if (beh === B_PRISM) e.attack[i] = 1; else e.attack[i] = 0;
}

function blinker(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params;
  if (e.aiState[i] === 1) {
    setWant(e, i, 0, 0);
    e.aiT[i] -= ctx.dt;
    e.attack[i] = Math.min(1, 1 - e.aiT[i] / p.warning);
    if (e.aiT[i] > 0) return;
    const ox = e.x[i], oz = e.z[i];
    ctx.events.push({ t: 'burst', kind: 'blinkOut', x: ox, y: e.y[i], z: oz, radius: e.radius[i], elements: [], power: 1, hostile: true });
    e.x[i] = e.aiX[i]; e.z[i] = e.aiZ[i]; e.y[i] = groundY(ctx, e.x[i], e.z[i]) + e.hoverY[i];
    e.vx[i] = 0; e.vz[i] = 0;
    ctx.events.push({ t: 'burst', kind: 'blinkIn', x: e.x[i], y: e.y[i], z: e.z[i], radius: p.radius, elements: [], power: 1, hostile: true });
    e.aiState[i] = 0; e.attack[i] = 0; e.aiCd[i] = p.cooldown;
    return;
  }
  chase(ctx, e, i, floating, spd, ux, uz);
  if (e.aiCd[i] > 0 || dist > p.range || dist < 2.5) return;
  let tx: number, tz: number;
  if (dist > p.distance + 3) { tx = e.x[i] + ux * p.distance; tz = e.z[i] + uz * p.distance; }
  else {
    const a = ctx.rng.ai.range(0, Math.PI * 2), r = ctx.rng.ai.range(2.5, 3.5);
    tx = ctx.player.x + Math.sin(a) * r; tz = ctx.player.z + Math.cos(a) * r;
  }
  if (!isWalkable(ctx, tx, tz, floating)) { e.aiCd[i] = 0.5; return; }
  e.aiState[i] = 1; e.aiT[i] = p.warning; e.aiX[i] = tx; e.aiZ[i] = tz;
  spawnTelegraph(ctx, {
    kind: 'telegraphCircle', x: tx, z: tz, radius: p.radius, warn: p.warning, dmg: p.damage * e.dmgMul[i],
    dmgKind: DK_CONTACT, ownerIdx: i, ownerStates: S1, element: 'dark',
  });
}

function turret(ctx: SimCtx, e: EnemyW2, i: number, floating: boolean, spd: number, ux: number, uz: number, dist: number): void {
  const p = ENEMY_TYPES[e.type[i]].params;
  const s = e.aiState[i];
  if (s === 1 || s === 2) {
    setWant(e, i, 0, 0);
    e.yaw[i] = Math.atan2(e.aiX[i], e.aiZ[i]);
    e.aiT[i] -= ctx.dt;
    e.attack[i] = s === 2 ? 1 : Math.min(1, 1 - e.aiT[i] / p.warning);
    if (e.aiT[i] > 0) return;
    if (s === 1) { e.aiState[i] = 2; e.aiT[i] = p.life; }
    else { e.aiState[i] = 0; e.attack[i] = 0; e.aiCd[i] = p.cooldown; }
    return;
  }
  band(ctx, e, i, floating, spd, ux, uz, dist, 9, p.range - 4);
  if (dist > 1e-4) e.yaw[i] = Math.atan2(ux, uz);
  if (e.aiCd[i] > 0 || dist > p.range || ((ctx.tick + i) % 15) !== 0) return;
  e.aiState[i] = 1; e.aiT[i] = p.warning; e.aiX[i] = ux; e.aiZ[i] = uz;
  spawnTelegraph(ctx, {
    kind: 'telegraphLine', x: e.x[i], y: e.y[i] + 0.6 * e.scale[i], z: e.z[i], dx: ux, dz: uz, radius: p.radius,
    length: p.length, warn: p.warning, ownerIdx: i, ownerStates: S12, dmgKind: DK_PROJECTILE,
    follow: FU_BEAM, followLife: p.life, followDmg: p.damage * e.dmgMul[i], element: 'lightning',
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Mutation runtime effects (fireCore / corrosiveHull trails, shielded regen, splitting). Death effects live in deaths.ts.
function mutationTick(ctx: SimCtx, e: EnemyW2, i: number, mut: number): void {
  if (mut & (MutationFlag.fireCore | MutationFlag.corrosiveHull)) {
    e.trailCd[i] -= ctx.dt;
    if (e.trailCd[i] <= 0) {
      const fire = (mut & MutationFlag.fireCore) !== 0, mp = fire ? MP.fireCore : MP.corrosiveHull;
      e.trailCd[i] = mp.cooldown;
      if (e.wantVx[i] * e.wantVx[i] + e.wantVz[i] * e.wantVz[i] > 0.25) {
        spawnZone(ctx, fire ? 'emberZone' : 'acidPool', e.x[i], e.z[i], mp.radius, mp.life, ENEMY_AI.trailWarn,
          mp.damage * e.dmgMul[i], fire ? 'fire' : 'poison', e.id[i]);
      }
    }
  }
  if (mut & MutationFlag.shielded) {
    if (e.hp[i] < e.lastHp[i] - 1e-4 || e.shield[i] < e.lastShield[i] - 1e-4) e.shieldQuiet[i] = 0;
    else e.shieldQuiet[i] += ctx.dt;
    if (e.shieldQuiet[i] >= MP.shielded.delay && e.shield[i] < e.shieldAmount[i]) e.shield[i] = e.shieldAmount[i];
    e.lastHp[i] = e.hp[i]; e.lastShield[i] = e.shield[i];
  }
  if ((mut & MutationFlag.splitting) && !e.splitDone[i] && e.hp[i] > 0 && e.hp[i] <= e.maxHp[i] * MP.splitting.threshold) {
    e.splitDone[i] = 1;
    const k = ENEMY_AI.cloneScale;
    e.scale[i] *= k; e.radius[i] *= k; e.xp[i] *= ENEMY_AI.cloneXp; e.maxHp[i] *= ENEMY_AI.cloneHp;
    if (e.hp[i] > e.maxHp[i]) e.hp[i] = e.maxHp[i];
    const clones = Math.max(1, MP.splitting.children - 1);
    for (let c = 0; c < clones; c++) {
      const a = ctx.rng.ai.range(0, Math.PI * 2);
      const x = e.x[i] + Math.sin(a) * ENEMY_AI.splitRadius * 0.5, z = e.z[i] + Math.cos(a) * ENEMY_AI.splitRadius * 0.5;
      const floating = (e.flags[i] & EF.Floating) !== 0;
      if (!isWalkable(ctx, x, z, floating)) continue;
      const j = spawnEnemyOfType(ctx, e.type[i], x, z, {
        mutation: mut & ~MutationFlag.splitting, elite: e.elite[i], flags: e.flags[i] & (EF.NoXp | EF.Summoned | EF.Seal),
      });
      if (j < 0) break;
      e.splitDone[j] = 1;
      e.scale[j] = e.scale[i]; e.radius[j] = e.radius[i]; e.xp[j] = e.xp[i];
      e.maxHp[j] = e.maxHp[i]; e.hp[j] = e.hp[i]; e.lastHp[j] = e.hp[i];
      e.state[j] = EnemyState.Alive; e.stateTime[j] = 0;
    }
    ctx.events.push({ t: 'burst', kind: 'mutationSplit', x: e.x[i], y: e.y[i], z: e.z[i], radius: e.radius[i] * 2, elements: [], power: 1, hostile: true });
  }
}
