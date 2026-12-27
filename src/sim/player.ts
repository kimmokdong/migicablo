// [W1] Player: movement (acceleration), world collision with sliding, dash (charges, i-frames), damage intake
// (armor, shield, brief invulnerability), regen (hp, mana), XP/level, mana gains.
// Casting model v2 (2026-12-11): there is no ultimate (원소 폭주 removed); ultCharge / ultActive stay 0.
import { playerSlowMul } from './enemyAI';
import { MANA } from '../data/spells/cast';
import { DIRECTOR, difficultyXpMultiplier } from '../data/director';
import type { SimCtx, PlayerRt, Vec2 } from './ctx';
import type { InputState, ManaSource } from './api';
import type { ElementId } from '../data/elements';
import type { CharacterDef } from '../data/defs';
import { BALANCE, xpNext } from '../data/balance';
import { Walk, walkAt } from '../world/types';
import { groundY, moveCircle, resolveCircle } from './worldQuery';
import { nearestEnemy } from './spatial';

/** W1-private player fields (not part of the PlayerRt contract). */
interface PlayerW1 extends PlayerRt {
  faceX: number; faceZ: number;          // last non-zero move direction
  dashSpeed: number;
  runEndSent: boolean;
}
const P = (p: PlayerRt) => p as PlayerW1;

const tmpA: Vec2 = { x: 0, z: 0 };

export function createPlayer(ctx: SimCtx, ch: CharacterDef): PlayerRt {
  const start = ctx.world.pois.find(p => p.kind === 'start');
  let x = start ? start.x : 0, z = start ? start.z : 0;
  if (walkAt(ctx.world, x, z) !== Walk.Open) {
    // fall back to the nearest open cell centre (spiral search)
    const found = nearestOpen(ctx, x, z);
    x = found.x; z = found.z;
  }
  const hp = ch.baseHp > 0 ? ch.baseHp : BALANCE.playerHp;
  const speed = ch.moveSpeed > 0 ? ch.moveSpeed : BALANCE.playerSpeed;
  const p: PlayerW1 = {
    x, y: groundY(ctx, x, z), z, vx: 0, vz: 0, yaw: 0,
    hp, maxHp: hp, shield: 0,
    level: 1, xp: 0, xpNext: xpNext(1),
    dashCooldown: 0, dashCooldownMax: BALANCE.dashCooldown, dashing: 0,
    ultCharge: 0, ultActive: 0,
    invuln: 0, alive: true, chilled: 0,
    mana: MANA.max, maxMana: MANA.max, manaRegen: MANA.regen, faceAimT: 0, faceAimX: 0, faceAimZ: 1, channelT: 0, autoSlots: 0,
    castPulse: 0,
    aimX: 0, aimZ: 1,
    spells: [], passives: [], relics: [],
    rerolls: 0, banishes: 0, shards: 0,
    baseMaxHp: hp, baseMoveSpeed: speed, moveSpeed: speed,
    pickupRadius: BALANCE.pickupRadius, armor: BALANCE.playerArmor,
    dashCharges: 1, dashChargesMax: 1,
    dashT: 0, dashDirX: 0, dashDirZ: 1,
    pushT: 0, pushVx: 0, pushVz: 0,
    contactInvT: 0, pendingLevelUps: 0, regenAcc: 0,
    lastSafeX: x, lastSafeZ: z, damageTaken: 0, standingStillT: 0,
    spellViews: [], passiveViews: [], relicViews: [],
    faceX: 0, faceZ: 1, dashSpeed: BALANCE.dashDistance / BALANCE.dashDuration,
    runEndSent: false,
  };
  p.spells = p.spellViews; p.passives = p.passiveViews; p.relics = p.relicViews;
  return p;
}

function nearestOpen(ctx: SimCtx, x: number, z: number): Vec2 {
  for (let r = 1; r < 64; r++) {
    for (let k = 0; k < 8 * r; k++) {
      const a = (k / (8 * r)) * Math.PI * 2;
      const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (walkAt(ctx.world, px, pz) === Walk.Open) {
        const w = ctx.world, half = (w.cells * w.cell) / 2;
        return { x: (Math.floor((px + half) / w.cell) + 0.5) * w.cell - half, z: (Math.floor((pz + half) / w.cell) + 0.5) * w.cell - half };
      }
    }
  }
  return { x, z };
}

export function updatePlayer(ctx: SimCtx, input: InputState): void {
  const p = P(ctx.player), m = ctx.mods, dt = ctx.dt;
  if (!p.alive) { p.vx = 0; p.vz = 0; p.dashing = 0; return; }

  // ---- derived stats (W4's recomputeMods also sets these; keep them consistent every step)
  const targetMax = Math.max(1, p.baseMaxHp + m.maxHp);
  if (Math.abs(targetMax - p.maxHp) > 1e-6) {
    const ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    p.maxHp = targetMax; p.hp = Math.min(targetMax, Math.max(0, ratio * targetMax));
  }
  const chillMul = playerSlowMul(ctx);
  p.chilled = chillMul < 1 ? 1 : 0;   // 0..1 flag for HUD/VFX (the actual slow is HOSTILE.playerChillSlow)
  p.moveSpeed = p.baseMoveSpeed * (1 + m.moveSpeed) * chillMul * (p.channelT > 0 ? MANA.channelSlow : 1);
  p.pickupRadius = BALANCE.pickupRadius * (1 + m.pickupRadius);
  p.armor = Math.min(BALANCE.maxArmor, BALANCE.playerArmor + m.armor);
  p.dashChargesMax = Math.max(1, 1 + Math.floor(m.dashCharges));
  if (p.dashCharges > p.dashChargesMax) p.dashCharges = p.dashChargesMax;
  p.dashCooldownMax = BALANCE.dashCooldown * (1 - Math.min(BALANCE.dashCooldownCap, Math.max(0, m.dashCooldown)));

  // ---- timers
  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
  if (p.contactInvT > 0) p.contactInvT = Math.max(0, p.contactInvT - dt);
  if (p.castPulse > 0) p.castPulse = Math.max(0, p.castPulse - dt / BALANCE.castPulseDuration);
  p.ultCharge = 0; p.ultActive = 0;       // deprecated (no ultimate)

  if (p.faceAimT > 0) p.faceAimT = Math.max(0, p.faceAimT - dt);
  if (p.channelT > 0) p.channelT = Math.max(0, p.channelT - dt);

  // ---- regen (hp, mana)
  const regen = m.regen + (DIRECTOR.difficulties[ctx.cfg.difficulty]?.regen ?? 0);   // difficulty 0: base regen
  if (regen > 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + regen * dt);
  p.maxMana = Math.max(1, MANA.max + m.maxMana);
  p.manaRegen = Math.max(0, MANA.regen + m.manaRegen);
  if (p.mana > p.maxMana) p.mana = p.maxMana;
  if (p.mana < p.maxMana) {
    const before = p.mana;
    p.mana = Math.min(p.maxMana, p.mana + p.manaRegen * dt);
    const mi = ctx.stats?.manaIn;
    if (mi && p.manaRegen > 0) { const g = p.mana - before, base = g * Math.min(1, MANA.regen / p.manaRegen); mi.regen += base; mi.passive += g - base; }
  }

  // ---- dash recharge
  if (p.dashCharges < p.dashChargesMax) {
    if (p.dashCooldown <= 0) p.dashCooldown = p.dashCooldownMax;
    p.dashCooldown -= dt;
    if (p.dashCooldown <= 0) {
      p.dashCharges++;
      p.dashCooldown = p.dashCharges < p.dashChargesMax ? p.dashCooldownMax : 0;
    }
  } else p.dashCooldown = 0;

  const ix = input.moveX, iz = input.moveZ;
  const ilen = Math.hypot(ix, iz);
  if (ilen > 1e-4) { p.faceX = ix / ilen; p.faceZ = iz / ilen; }

  // ---- dash start
  if (input.dash && p.dashT <= 0 && p.dashCharges >= 1) {
    let dx: number, dz: number;
    if (ilen > 1e-4) { dx = ix / ilen; dz = iz / ilen; }
    else { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); }
    p.dashDirX = dx; p.dashDirZ = dz;
    p.dashT = BALANCE.dashDuration;
    p.dashSpeed = BALANCE.dashDistance / BALANCE.dashDuration;
    p.dashCharges--;
    if (p.dashCooldown <= 0) p.dashCooldown = p.dashCooldownMax;
    p.invuln = Math.max(p.invuln, BALANCE.dashInvuln);
    ctx.events.push({ t: 'dash', x: p.x, z: p.z, dx, dz });
    const hs = ctx.hooks.onDash;
    for (let k = 0; k < hs.length; k++) hs[k](ctx);
  }

  const r = BALANCE.playerRadius;
  const ox = p.x, oz = p.z;
  if (p.dashT > 0) {
    // ---- dashing: fixed velocity, stops at walls / void edges
    const step = Math.min(p.dashT, dt);
    p.dashT -= dt;
    const blocked = moveCircle(ctx, p.x, p.z, p.dashDirX * p.dashSpeed * step, p.dashDirZ * p.dashSpeed * step, r, false, false, false, tmpA);
    p.x = tmpA.x; p.z = tmpA.z;
    p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt;
    if (blocked && Math.hypot(p.x - ox, p.z - oz) < p.dashSpeed * step * 0.3) p.dashT = 0;
    if (p.dashT <= 0) {
      p.dashT = 0;
      // exit with normal run speed in the dash direction
      p.vx = p.dashDirX * p.moveSpeed * Math.min(1, ilen); p.vz = p.dashDirZ * p.moveSpeed * Math.min(1, ilen);
    }
    p.dashing = p.dashT / BALANCE.dashDuration;
  } else {
    // ---- acceleration-based run
    const max = p.moveSpeed;
    const wx = ix * max, wz = iz * max;
    const ddx = wx - p.vx, ddz = wz - p.vz;
    const dl = Math.hypot(ddx, ddz);
    const maxDv = (ilen > 1e-4 ? BALANCE.acceleration : BALANCE.deceleration) * dt;
    if (dl <= maxDv) { p.vx = wx; p.vz = wz; }
    else { p.vx += (ddx / dl) * maxDv; p.vz += (ddz / dl) * maxDv; }
    if (p.vx !== 0 || p.vz !== 0) {
      const blocked = moveCircle(ctx, p.x, p.z, p.vx * dt, p.vz * dt, r, false, false, false, tmpA);
      p.x = tmpA.x; p.z = tmpA.z;
      if (blocked) { p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt; }
    }
    p.dashing = 0;
  }

  // 절벽 충격파도 보행과 같은 벽과 가장자리 판정을 따른다. 대시로 밀림을 끊을 수 있다.
  if (p.dashing) p.pushT = 0;
  if (p.pushT > 0) {
    const step = Math.min(dt, p.pushT);
    moveCircle(ctx, p.x, p.z, p.pushVx * step, p.pushVz * step, r, false, false, false, tmpA);
    p.x = tmpA.x; p.z = tmpA.z; p.pushT -= step;
  }

  // 결정 결계는 대시와 넉백에도 같은 경계를 쓴다. 벽을 따라 옆으로 이동할 수 있다.
  const b = ctx.boss;
  if (b.active) {
    const dx = p.x - b.coreX, dz = p.z - b.coreZ, d = Math.hypot(dx, dz);
    if (d > b.radius - r) {
      const k = (b.radius - r) / d;
      resolveCircle(ctx, b.coreX + dx * k, b.coreZ + dz * k, r, false, false, tmpA);
      if (Math.hypot(tmpA.x - b.coreX, tmpA.z - b.coreZ) <= b.radius) { p.x = tmpA.x; p.z = tmpA.z; }
      else { p.x = ox; p.z = oz; }
    }
  }

  // ---- safety: never stand in Void/Blocked (e.g. after a dev teleport)
  if (walkAt(ctx.world, p.x, p.z) === Walk.Open) { p.lastSafeX = p.x; p.lastSafeZ = p.z; }
  else {
    resolveCircle(ctx, p.x, p.z, r, false, false, tmpA);
    if (walkAt(ctx.world, tmpA.x, tmpA.z) === Walk.Open) { p.x = tmpA.x; p.z = tmpA.z; }
    else { p.x = p.lastSafeX; p.z = p.lastSafeZ; p.vx = 0; p.vz = 0; }
  }
  p.y = groundY(ctx, p.x, p.z);

  const speed = Math.hypot(p.vx, p.vz);
  if (speed < 0.1 && p.dashT <= 0) p.standingStillT += dt; else p.standingStillT = 0;

  // ---- aim: direction to the input aim point (manual casting); without one, nearest enemy within aimRange
  //      (grid reflects the previous step), else last move direction
  const ci = ctx.cast;
  const ni = ci && ci.hasAim ? -1 : nearestEnemy(ctx, p.x, p.z, BALANCE.aimRange);
  if (ci && ci.hasAim) {
    const ax = ci.aimX - p.x, az = ci.aimZ - p.z, al = Math.hypot(ax, az);
    if (al > 1e-3) { p.aimX = ax / al; p.aimZ = az / al; }
  } else if (ni >= 0) {
    const ax = ctx.enemies.x[ni] - p.x, az = ctx.enemies.z[ni] - p.z, al = Math.hypot(ax, az);
    if (al > 1e-4) { p.aimX = ax / al; p.aimZ = az / al; } else { p.aimX = p.faceX; p.aimZ = p.faceZ; }
  } else { p.aimX = p.faceX; p.aimZ = p.faceZ; }

  // ---- facing
  if (p.dashT > 0) p.yaw = Math.atan2(p.dashDirX, p.dashDirZ);
  else if (p.faceAimT > 0) p.yaw = Math.atan2(p.faceAimX, p.faceAimZ);      // ~0.35 s after a cast: face the cast
  else if (speed > 0.5) p.yaw = Math.atan2(p.vx, p.vz);
  else p.yaw = Math.atan2(p.aimX, p.aimZ);
  // (input.ultimate is ignored: casting model v2 has no ultimate)
}

/** Apply damage to the player. Returns true if damage was taken (false: dash i-frames / invuln / dev invincible). */
export function damagePlayer(ctx: SimCtx, amount: number, element: ElementId | undefined, srcX: number, srcZ: number, kind: 'contact' | 'projectile' | 'zone' | 'boss',
  owner = -1, source = 'unknown', attack: string = kind): boolean {
  const p = P(ctx.player);
  if (!p.alive || !(amount > 0)) return false;
  if (ctx.dev.invincible || p.invuln > 0 || p.dashT > 0) return false;
  const armor = Math.min(BALANCE.maxArmor, Math.max(0, BALANCE.playerArmor + ctx.mods.armor));
  const dmg = amount * (1 - armor) * ((p.wardUntil ?? 0) > ctx.time ? 0.8 : 1);   // M5c Sanctuary: −20 %
  const absorbed = Math.min(p.shield, dmg);
  ctx.hooks.onDamageProbe?.(ctx, Math.min(p.hp, dmg - absorbed), kind, owner, source, attack);
  p.shield -= absorbed;
  p.hp -= dmg - absorbed;
  p.damageTaken += dmg;
  p.invuln = Math.max(p.invuln, BALANCE.hitInvuln);
  p.contactInvT = BALANCE.hitInvuln;
  ctx.events.push({ t: 'playerHit', amount: dmg, absorbed, x: srcX, z: srcZ, element });
  const hs = ctx.hooks.onPlayerHit;
  for (let k = 0; k < hs.length; k++) hs[k](ctx, dmg);
  if (p.hp <= 0) {
    ctx.stats.fatalHit = { source, attack, kind, damage: dmg - absorbed };
    p.hp = 0;
    p.alive = false;
    p.vx = 0; p.vz = 0; p.dashT = 0; p.dashing = 0;
    ctx.progress.runOver = true;
    ctx.progress.victory = false;
    if (!p.runEndSent) { p.runEndSent = true; ctx.events.push({ t: 'runEnd', victory: false }); }
  }
  return true;
}

export function healPlayer(ctx: SimCtx, amount: number): void {
  const p = ctx.player;
  if (!p.alive || !(amount > 0)) return;
  const add = Math.min(amount, p.maxHp - p.hp);
  if (add <= 0) return;
  p.hp += add;
  ctx.events.push({ t: 'playerHeal', amount: add });
}

export function addShield(ctx: SimCtx, amount: number): void {
  const p = ctx.player;
  if (!p.alive || !(amount > 0)) return;
  p.shield = Math.min(p.maxHp * BALANCE.maxShieldFraction, p.shield + amount);
}

/** 난이도 배율과 연구·각인·유물의 합산 보너스를 곱한다. 안내와 실제 수집이 같은 계산식을 쓴다. */
export function xpWithBonuses(ctx: SimCtx, amount: number): number {
  return amount * difficultyXpMultiplier(ctx.cfg.difficulty) * (1 + ctx.mods.xpGain);
}

export function addXp(ctx: SimCtx, amount: number): void {
  const p = ctx.player;
  if (!p.alive || !(amount > 0)) return;
  p.xp += xpWithBonuses(ctx, amount);
  let guard = 0;
  while (p.xp >= p.xpNext && guard++ < 100) {
    p.xp -= p.xpNext;
    p.level++;
    p.xpNext = xpNext(p.level);
    p.pendingLevelUps++;
    ctx.stats.level = p.level;
    ctx.events.push({ t: 'levelUp', level: p.level });
    const hs = ctx.hooks.onLevelUp;
    for (let k = 0; k < hs.length; k++) hs[k](ctx, p.level);
  }
}

/** Restore mana (casting model v2 recovery sources: rapid hits, reactions, kills). Clamped to maxMana. */
export function gainMana(ctx: SimCtx, amount: number, source: ManaSource = 'other'): void {
  const p = ctx.player;
  if (!p || !p.alive || !(amount > 0) || p.mana === undefined) return;
  const before = p.mana;
  p.mana = Math.min(p.maxMana, p.mana + amount);
  ctx.stats.manaGained = (ctx.stats.manaGained ?? 0) + (p.mana - before);
  const mi = ctx.stats.manaIn; if (mi) mi[source] += p.mana - before;
}
