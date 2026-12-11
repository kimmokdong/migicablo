// [W2] Kill bookkeeping: state → Dying, kill event, XP/heal/catalyst drops (elite catalyst pity), mana gain, stats,
// mutation death effects (splitting, volatile), splitter children, then ctx.hooks.onKill.
//
// killEnemy is the ONLY way an enemy dies (combat calls it at hp ≤ 0, movement calls it with {fell:true} when the fall
// timer ends, dev killAll may call it with {noDrop:true}). Idempotent: a Dying enemy is ignored.
// Drops (skipped for EF.NoXp or opts.noDrop):
//   XP gem value = enemy xp (PickupKind.XpBig for elite ≥ 1, else Xp) at the death point, or at the last walkable
//   ground point (safeX/safeZ) for enemies that fell off. Heal orb: LOOT.healChance (loot stream), value =
//   LOOT.healFraction (fraction of player max HP — W1's pickup applies it). Elites (elite 1/2): catalyst with pity
//   (chance = catalystChance + catalystGrowth × elites-without-drop; guaranteed when progress.eliteCatalystPity ≥
//   catalystGuarantee s), shards (elite 1: LOOT.eliteShards, mini-boss: LOOT.wardenShards).
// Mana: every kill restores MANA.kill (also for NoXp enemies). (The ultimate charge was removed, casting model v2.)
// Death effects (always, also for NoXp): volatile → volatileBlast telegraph; fireCore → emberZone; corrosiveHull →
// acidPool; splitter role → children splitterlings (inherit NoXp/Summoned/Seal flags; none when the parent fell).

import { LOOT } from '../data/director';
import { ENEMY_AI, ENEMY_INDEX, ENEMY_TYPES, MUTATION_PARAMS } from '../data/enemies';
import { ELEMENT_IDS, ELEMENTS, type ElementId } from '../data/elements';
import { MutationFlag } from '../data/defs';
import { EnemyState, PickupKind } from './api';
import type { SimCtx } from './ctx';
import { enemyColumns, spawnEnemyOfType } from './director';
import { EF, markDying, resolveEnemy } from './enemyStore';
import { spawnTelegraph, spawnZone, DK_ZONE } from './hostile';
import { spawnPickup } from './pickups';
import { gainMana } from './player';
import { MANA } from '../data/spells/cast';
import { isWalkable } from './worldQuery';

/** `erased` (M5a eventHorizon): the body is erased — drops and XP as usual, but no death effects (no split, no volatile). */
export function killEnemy(ctx: SimCtx, i: number, element: ElementId | null, opts?: { noDrop?: boolean; fell?: boolean; erased?: boolean }): void {
  const e = enemyColumns(ctx.enemies);
  if (i < 0 || i >= e.count || e.state[i] === EnemyState.Dying) return;
  const def = ENEMY_TYPES[e.type[i]];
  const fell = opts?.fell === true;
  const flags = e.flags[i], elite = e.elite[i], mut = e.mutation[i];
  const killEl: ElementId = element ?? (e.lastEl[i] >= 0 ? ELEMENT_IDS[e.lastEl[i]] : 'light');
  markDying(e, i, element ? ELEMENTS[element].index : -1);

  let x = e.x[i], z = e.z[i];
  if (fell && !(flags & EF.Floating)) { x = e.safeX[i]; z = e.safeZ[i]; }
  if (fell) e.flags[i] |= EF.Falling;

  ctx.events.push({ t: 'kill', enemyType: e.type[i], x: e.x[i], y: e.y[i], z: e.z[i], element: killEl, elite, radius: e.radius[i] });
  const st = ctx.stats;
  st.kills++;
  st.killsByFamily[def.family] = (st.killsByFamily[def.family] ?? 0) + 1;

  // ---- drops
  const loot = ctx.rng.loot;
  if (!opts?.noDrop && !(flags & EF.NoXp)) {
    if (e.xp[i] > 0) spawnPickup(ctx, elite ? PickupKind.XpBig : PickupKind.Xp, x, z, e.xp[i]);
    if (loot.chance(LOOT.healChance)) spawnPickup(ctx, PickupKind.Heal, x + 0.4, z, LOOT.healFraction);
    if (elite === 1 || elite === 2) {
      const d = ctx.director, p = ctx.progress;
      const chance = (LOOT.catalystChance + LOOT.catalystGrowth * d.catalystMisses) * (ctx.mods.rules.has('eliteCatalystUp') ? 1.5 : 1);
      if (p.eliteCatalystPity >= LOOT.catalystGuarantee || loot.chance(chance)) {
        spawnPickup(ctx, PickupKind.Catalyst, x - 0.4, z, 1);
        d.catalystMisses = 0; p.eliteCatalystPity = 0;
      } else d.catalystMisses++;
      spawnPickup(ctx, PickupKind.Shard, x, z + 0.4, elite === 2 ? LOOT.wardenShards : LOOT.eliteShards);
    }
  }
  gainMana(ctx, MANA.kill);                    // casting model v2: every kill restores a little mana (replaces ult charge)

  // ---- summoner bookkeeping
  if (flags & EF.Summoned) {
    const pi = resolveEnemy(e, e.summonParentId[i], e.summonParentHint[i]);
    if (pi >= 0 && e.summonCount[pi] > 0) e.summonCount[pi]--;
  }

  // ---- death effects (positions at the corpse; skipped when the body fell into the void or was erased)
  if (!fell && !opts?.erased) {
    const dm = e.dmgMul[i];
    if (mut & MutationFlag.volatile) {
      const m = MUTATION_PARAMS.volatile;
      spawnTelegraph(ctx, { kind: 'volatileBlast', x, z, radius: m.radius, warn: m.warning, dmg: m.damage * dm, dmgKind: DK_ZONE, ownerId: def.id });
    }
    if (mut & MutationFlag.fireCore) {
      const m = MUTATION_PARAMS.fireCore;
      spawnZone(ctx, 'emberZone', x, z, m.deathRadius, m.life, m.deathWarning, m.damage * dm, 'fire', e.id[i]);
    }
    if (mut & MutationFlag.corrosiveHull) {
      const m = MUTATION_PARAMS.corrosiveHull;
      spawnZone(ctx, 'acidPool', x, z, m.radius * 1.3, m.life, m.deathWarning, m.damage * dm, 'poison', e.id[i]);
    }
    if (def.role === 'splitter' && def.params.children) {
      const childFlags = flags & (EF.NoXp | EF.Summoned | EF.Seal);
      const n = def.params.children;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + loot.range(0, 0.8);
        const cx = x + Math.sin(a) * ENEMY_AI.splitRadius * 0.5, cz = z + Math.cos(a) * ENEMY_AI.splitRadius * 0.5;
        const px = isWalkable(ctx, cx, cz, false) ? cx : x, pz = px === cx ? cz : z;
        const c = spawnEnemyOfType(ctx, ENEMY_INDEX.splitterling, px, pz, { flags: childFlags, mutation: mut & ~(MutationFlag.splitting | MutationFlag.volatile) });
        if (c < 0) break;
        e.state[c] = EnemyState.Alive;           // children burst out immediately
        e.kx[c] = Math.sin(a) * 4; e.kz[c] = Math.cos(a) * 4;
      }
    }
  }

  const hooks = ctx.hooks.onKill;
  for (let k = 0; k < hooks.length; k++) hooks[k](ctx, i, element);
}

/** No hooks needed: deaths are driven by explicit killEnemy calls. */
export function installDeathHooks(_ctx: SimCtx): void {}
