// [W3] Enemy reactions (status × hit element) with per-target ICD, max targets, depth ≤ 2. Data in src/data/reactions.ts.
// One reaction per hit at most: rules are checked in priority order (REACTIONS array order); the first rule whose
// status is present, whose element is in the hit, and whose per-target ICD is ready fires.
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import { REACTION_IDS, REACTION_N, type StatusId } from '../data/defs';
import { COMBAT, REACTIONS, REACTION_PARAMS, type ReactionRule } from '../data/reactions';
import { EnemyState } from './api';
import { hitEnemy, type HitSpec } from './combat';
import { applyStatus } from './statuses';
import { queryCircle } from './spatial';
import { worldReaction } from './environment';
import type { EnemyRt } from './enemyStore';

const RULE_INDEX: number[] = REACTIONS.map(r => REACTION_IDS.indexOf(r.id));

function makeSpec(): HitSpec { return { amount: 0, elements: ['fire'], spellId: '', slot: -1 }; }
// specs per reaction depth (a reaction at depth d deals hits at depth d+1 with RS[d+1]) → never reused up-stack
const RS: HitSpec[] = [makeSpec(), makeSpec(), makeSpec(), makeSpec()];
const QR: Int32Array[] = [new Int32Array(2048), new Int32Array(2048), new Int32Array(2048), new Int32Array(2048)];

function hasStatus(e: EnemyRt, i: number, s: StatusId): boolean {
  switch (s) {
    case 'burn': return e.burnT[i] > 0;
    case 'wet': return e.wetT[i] > 0;
    case 'freeze': return e.frozenT[i] > 0;
    case 'chill': return e.chillAmt[i] > 0;
    case 'poison': return e.poisonN[i] > 0;
    case 'curse': return e.curseT[i] > 0;
    case 'airborne': return e.airT[i] > 0;
    case 'shock': return e.shockT[i] > 0;
    case 'stagger': return e.staggerT[i] > 0;
    case 'pull': return e.pullT[i] > 0;
    default: return false;
  }
}
function hasElement(spec: HitSpec, el: ElementId): boolean {
  const els = spec.elements;
  for (let k = 0; k < els.length; k++) if (els[k] === el) return true;
  return false;
}

/** Called by hitEnemy after damage for direct (non-DoT) hits with depth < maxDepth. Returns true if a reaction fired. */
export function tryReaction(ctx: SimCtx, i: number, spec: HitSpec, dealt: number): boolean {
  const e = ctx.enemies;
  const depth = spec.depth ?? 0;
  if (depth >= COMBAT.maxDepth) return false;
  const base = i * REACTION_N;
  for (let k = 0; k < REACTIONS.length; k++) {
    const r = REACTIONS[k];
    if (spec.fromReaction === k) continue;   // a reaction never re-triggers itself
    let match = hasElement(spec, r.element);
    if (!match && r.id === 'shatter') match = !!spec.shatter || !!spec.heavy || (!spec.dot && spec.amount >= COMBAT.heavyHit);
    if (!match || !hasStatus(e, i, r.status)) continue;
    const ri = RULE_INDEX[k];
    if (e.icd[base + ri] > 0) continue;
    e.icd[base + ri] = r.icd;
    fire(ctx, r, i, spec, dealt, depth + 1);
    return true;
  }
  return false;
}

function prep(ctx: SimCtx, r: ReactionRule, src: HitSpec, depth: number, amount: number): HitSpec {
  const s = RS[Math.min(3, depth)];
  s.amount = amount; s.elements = r.elements; s.spellId = src.spellId; s.slot = src.slot; s.depth = depth;
  s.groundOnly = false; s.dot = false; s.noCrit = true; s.reaction = true;
  s.status = undefined; s.statusPower = undefined; s.statusDur = undefined;
  s.status2 = undefined; s.status2Power = undefined; s.status2Dur = undefined;
  s.knock = 0; s.knockX = undefined; s.knockZ = undefined; s.originX = undefined; s.originZ = undefined;
  s.purge = false; s.heavy = false; s.shatter = false; s.lifesteal = 0;
  s.fromReaction = REACTIONS.indexOf(r);
  return s;
}

function fire(ctx: SimCtx, r: ReactionRule, i: number, src: HitSpec, _dealt: number, depth: number): void {
  const e = ctx.enemies;
  const mods = ctx.mods;
  const potency = 1 + (mods ? mods.reactionPotency : 0);
  const radius = r.radius * (mods?.rules.has('wideReactions') ? REACTION_PARAMS.wideReactions : 1);
  const amount = Math.max(r.minDmg, r.potency * src.amount) * potency;
  const x = e.x[i], y = e.y[i], z = e.z[i], id = e.id[i];
  const q = QR[Math.min(3, depth)];
  ctx.events.push({ t: 'reaction', kind: r.id, x, y: y + 1, z, radius, elements: r.elements });
  const rc = ctx.stats?.reactionCounts;
  if (rc) rc[r.id] = (rc[r.id] ?? 0) + 1;

  switch (r.id) {
    case 'electrocute': {
      const s = prep(ctx, r, src, depth, amount);
      s.status = 'shock';
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const k = q[j];
        if (k === i || e.wetT[k] <= 0) continue;
        pts.push(x, y + 1, z, e.x[k], e.y[k] + 1, e.z[k]);
        hitEnemy(ctx, k, s);
        c++;
      }
      // primary bonus
      s.amount = src.amount * REACTION_PARAMS.electrocute.primaryBonus * potency;
      if (e.state[i] === EnemyState.Alive) hitEnemy(ctx, i, s);
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'electrocute', points: pts, elements: r.elements, power: 1 });
      worldReaction(ctx, x, z, radius * 0.5, 'lightning', depth);
      break;
    }
    case 'flashFreeze': {
      e.wetT[i] = 0;
      applyStatus(ctx, i, 'freeze', 1, 1.5, depth);
      break;
    }
    case 'steamBurst': {
      e.burnT[i] = 0; e.burnDps[i] = 0;
      ctx.events.push({ t: 'burst', kind: 'steamBurst', x, y: y + 0.6, z, radius, elements: r.elements, power: 1 });
      const s = prep(ctx, r, src, depth, amount);
      s.originX = x; s.originZ = z; s.knock = 3;
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j <= r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      break;
    }
    case 'toxicBlast': {
      const stacks = e.poisonN[i];
      e.poisonN[i] = 0; e.poisonT[i] = 0;
      ctx.events.push({ t: 'burst', kind: 'toxicBlast', x, y: y + 0.6, z, radius, elements: r.elements, power: Math.min(1, stacks / 10) });
      const s = prep(ctx, r, src, depth, amount + stacks * REACTION_PARAMS.toxicBlast.perStack * potency);
      s.originX = x; s.originZ = z;
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j <= r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      break;
    }
    case 'shatter': {
      e.frozenT[i] = 0;
      const s = prep(ctx, r, src, depth, amount);
      if (e.state[i] === EnemyState.Alive) hitEnemy(ctx, i, s);
      // ice shards to the nearest neighbours
      const n = queryCircle(ctx, x, z, radius, q);
      s.amount = amount * REACTION_PARAMS.shatter.shardMul; s.status = 'chill'; s.statusPower = 0.3;
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < REACTION_PARAMS.shatter.shards; j++) {
        const k = q[j];
        if (k === i || e.id[k] === id) continue;
        pts.push(x, y + 1, z, e.x[k], e.y[k] + 1, e.z[k]);
        hitEnemy(ctx, k, s);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'iceShards', points: pts, elements: r.elements, power: 1 });
      break;
    }
    case 'purgeBurst': {
      ctx.events.push({ t: 'burst', kind: 'purgeBurst', x, y: y + 0.8, z, radius, elements: r.elements, power: 1 });
      const s = prep(ctx, r, src, depth, amount);
      s.purge = true; s.status = 'purge';
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j <= r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      break;
    }
    case 'slam': {
      e.airT[i] = 0;
      ctx.events.push({ t: 'burst', kind: 'slam', x, y: 0.1, z, radius, elements: r.elements, power: 1 });
      const s = prep(ctx, r, src, depth, amount);
      s.status = 'stagger'; s.statusDur = REACTION_PARAMS.slam.stagger; s.heavy = true;
      if (e.state[i] === EnemyState.Alive) hitEnemy(ctx, i, s);
      s.amount = amount * 0.5;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) { if (q[j] === i) continue; hitEnemy(ctx, q[j], s); c++; }
      break;
    }
    case 'wildfire': {
      // downwind: weather wind if any, else direction of the hit (origin → target)
      const env = ctx.env;
      let dx = 0, dz = 0;
      if (env && env.windStrength > 0.1) { dx = env.windX; dz = env.windZ; }
      else {
        dx = x - (src.originX ?? ctx.player.x); dz = z - (src.originZ ?? ctx.player.z);
        const l = Math.hypot(dx, dz); if (l > 1e-4) { dx /= l; dz /= l; } else { dx = 0; dz = 1; }
      }
      const s = prep(ctx, r, src, depth, amount);
      s.status = 'burn'; s.statusPower = REACTION_PARAMS.wildfire.burnDps; s.statusDur = REACTION_PARAMS.wildfire.burnDur;
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const k = q[j];
        if (k === i) continue;
        const ex = e.x[k] - x, ez = e.z[k] - z; const l = Math.hypot(ex, ez);
        if (l < 1e-4 || (ex * dx + ez * dz) / l < REACTION_PARAMS.wildfire.cone) continue;
        pts.push(x, y + 0.8, z, e.x[k], e.y[k] + 0.8, e.z[k]);
        hitEnemy(ctx, k, s);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'wildfire', points: pts, elements: r.elements, power: 1 });
      break;
    }
    case 'thermalShock': {
      e.frozenT[i] = 0; e.burnT[i] = 0; e.burnDps[i] = 0; e.chillAmt[i] = 0;
      ctx.events.push({ t: 'burst', kind: 'thermalShock', x, y: y + 0.8, z, radius, elements: r.elements, power: 1 });
      const s = prep(ctx, r, src, depth, amount);
      s.originX = x; s.originZ = z; s.knock = 4;
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j <= r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      break;
    }
  }
}
