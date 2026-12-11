// voidVeil 공허의 장막 — umbralField evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as umbralField: channel × point, mana PER SECOND, no cooldown. The held dark field (umbralField machinery:
// follows the cursor, Curse + drain, dark world reactions) now BLINDS the enemies inside (`blind` s after each tick:
// enemyAI makes them lose the player — they drift slowly, cannot start attacks or deal contact damage; bosses are
// immune), and every enemy that dies inside rises as a SHADE (fx 'voidShade') that hunts the nearest enemy for
// `shadeLife` s, striking for `shadeDmg` + Curse every 0.5 s; at most `shades` alive. ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: field r3.6, blind 1 s, shades cap 2.
// Lv2: −25 % move speed inside, shades cap 4.
// Lv3: a shade bursts when it fades (r2, `shadeBurst` + Curse), field r4.2.
// fx 'umbralField' (as umbralField, spellId 'voidVeil'); fx 'voidShade' (new): x,z = shade position (moves at 7 m/s),
//   y offset 0.9, radius 0.5, dx,dz = heading, targetId = hunted enemy, data[0] = strike flash 1 → 0.
//   Bursts: 'shadeRise' (r1, at the corpse) and Lv3 'shadeBurst' (r2).
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { registerDeathWatch } from '../../statuses';
import { nearestEnemy, queryCircle } from '../../spatial';
import { fxSpec, type SpellBehaviour, registerSpellFx, envelope, Y_OFF, gy } from '../common';
import { umbralField } from './umbralField';

const ID = 'voidVeil';
const SHADE_SPEED = 7, SHADE_RANGE = 12, SHADE_HIT = 0.5, BURST_R = 2;
const QV = new Int32Array(512);

export const voidVeil: SpellBehaviour = {
  kind: ID,
  cast(ctx, slot, p, t) { umbralField.cast(ctx, slot, p, t); },
  steer(ctx, slot, f, t, k) { umbralField.steer!(ctx, slot, f, t, k); },
};

registerDeathWatch((ctx, i, depth) => {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const a = ctx.fx.active;
  let field: FxRt | null = null, alive = 0;
  for (let k = 0; k < a.length; k++) {
    const f = a[k];
    if (!f.alive || f.spellId !== ID) continue;
    if (f.kind === 'voidShade') { alive++; continue; }
    if (field || f.kind !== 'umbralField' || f.phase === 2 || !f.params?.shades) continue;
    const dx = x - f.x, dz = z - f.z;
    if (dx * dx + dz * dz <= f.radius * f.radius) field = f;
  }
  if (!field || alive >= (field.params!.shades ?? 2)) return;
  const p = field.params!;
  const s = ctx.fx.spawn(ctx.rng.combat.next(), {
    kind: 'voidShade', beh: 'voidShade', spellId: ID, elements: field.elements, level: field.level, tier: field.tier,
    x, y: gy(ctx, x, z) + 0.9, z, radius: 0.5, life: p.shadeLife ?? 4, owner: field.owner, ownerId: field.ownerId,
    dmg: p.shadeDmg ?? 10, depth: Math.min(2, depth), params: p,
  });
  if (!s) return;
  s.n[Y_OFF] = 0.9; s.targetId = -1; s.tickT = 0.2;
  ctx.events.push({ t: 'burst', kind: 'shadeRise', x, y: gy(ctx, x, z) + 0.5, z, radius: 1, elements: field.elements, power: 0.6 });
});

registerSpellFx('voidShade', (ctx, f) => {
  const e = ctx.enemies;
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - ctx.dt * 4);
  // Lv3: burst as it fades
  if (f.age >= f.life && f.params?.shadeBurst) {
    ctx.events.push({ t: 'burst', kind: 'shadeBurst', x: f.x, y: f.y, z: f.z, radius: BURST_R, elements: f.elements, power: 0.8 });
    const s = fxSpec(f, f.params.shadeBurst);
    s.noCrit = true; s.status = 'curse'; s.statusPower = f.params.curse ?? 0.15; s.statusDur = 2; s.originX = f.x; s.originZ = f.z;
    const n = queryCircle(ctx, f.x, f.z, BURST_R, QV);
    for (let j = 0; j < n; j++) if (e.state[QV[j]] === EnemyState.Alive) hitEnemy(ctx, QV[j], s);
    return;
  }
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0 || e.state[i] !== EnemyState.Alive) {
    i = nearestEnemy(ctx, f.x, f.z, SHADE_RANGE);
    if (i < 0) return;
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
  if (l > 1e-3) { f.dx = dx / l; f.dz = dz / l; }
  const reach = e.radius[i] + 0.6;
  if (l > reach) { const st = Math.min(l - reach * 0.8, SHADE_SPEED * ctx.dt); f.x += f.dx * st; f.z += f.dz * st; }
  f.tickT -= ctx.dt;
  if (f.tickT > 0 || l > reach + 0.3) return;
  f.tickT = SHADE_HIT;
  f.data[0] = 1;
  const s = fxSpec(f);
  s.status = 'curse'; s.statusPower = f.params?.curse ?? 0.15; s.statusDur = 2; s.originX = f.x; s.originZ = f.z;
  hitEnemy(ctx, i, s);
});
