// [W3] tidalWave 해일 — CASTING MODEL v2 (2026-12-11): tap × direction, limited by its long cooldown (≈7 s, low mana).
// A wide wall of water launched along the aim: the wall front (half-width `width`, depth `thick`) travels `reach` m at
// `speed` m/s. Every enemy it meets is hit once (dmg + Wet; [G] = floaters take 50 % unless `tall`) and is SWEPT along
// with the wall for up to `carry` m (its knockback velocity along the travel direction is held at the wall speed ×
// mass factor: elite ×0.33, mini-boss ×0.15, boss 0) — a swept ground enemy pushed over a Void edge falls (movement.ts
// knockFallSpeed rule). A puddle is left every `puddleEvery` m of travel (alternating sides, r `puddleR`,
// `puddleLife` s). Water world reactions along the front every 0.15 s. Lv5: a `second` wave follows 0.6 s later, and the
// wall is `tall` (floaters take full damage). Weather `waterSize` scales the wall width.
// fx 'tidalWave' (beh 'tidalWave'): x,z = CENTRE of the wall front (moves); dx,dz = travel direction; radius = wall
//   half-width; length = wall depth; data[0] = distance travelled, data[1] = reach, data[2] = 1 for the second wave.
//   n[0..1] origin, n[2] speed, n[3] reach, n[4] carry m, n[5] next puddle distance, n[6] puddle side, n[7] dur mult,
//   n[8] second wave pending delay (s, primary only), n[9] tall flag. Hit memory: hitIds / hitTimes = first contact time.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import { fxCanHit, FX_HIT_MEMORY, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { queryCapsule } from '../../spatial';
import { worldReaction, spawnPuddle, weatherMul } from '../../environment';
import { CAST, queueWaves, waveDue, spawnExtraWave, fxSpec, hitCapsule, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, registerSpellFx } from '../common';

const Q = new Int32Array(2048);
const START = 1;                 // the wall starts 1 m in front of the player

export function wave(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, dx: number, dz: number, second: boolean): FxRt | null {
  const pl = ctx.player;
  const size = CAST.area * weatherMul(ctx, 'waterSize');
  const reach = p.reach ?? 18;
  const speed = (p.speed ?? 11);
  const f = spawnSpellFx(ctx, slot, {
    kind: 'tidalWave', beh: 'tidalWave', x: pl.x + dx * START, z: pl.z + dz * START, dx, dz,
    radius: (p.width ?? 2.5) * size, length: p.thick ?? 1.4, life: (reach - START) / speed + 0.2, dmg: p.dmg, hitEvery: 0,
  });
  if (!f) return null;
  f.n[0] = pl.x; f.n[1] = pl.z; f.n[2] = speed; f.n[3] = reach; f.n[4] = p.carry ?? 4;
  f.n[5] = Math.min(reach, (p.puddleEvery ?? 6) * 0.5); f.n[6] = 1; f.n[7] = CAST.dur;
  f.n[8] = !second && p.second ? p.second : 0; f.n[9] = p.tall ? 1 : 0;
  f.data[0] = START; f.data[1] = reach; f.data[2] = second ? 1 : 0;
  if (!second) queueWaves(f);
  return f;
}

export const tidalWave: SpellBehaviour = {
  kind: 'tidalWave',
  cast(ctx, slot, p, t) {
    wave(ctx, slot, p, t.dx, t.dz, false);
  },
};

registerSpellFx('tidalWave', (ctx, f) => {
  const p = f.params!;
  const e = ctx.enemies;
  const speed = f.n[2], reach = f.n[3];
  // second wave (Lv5): spawned from the same origin `second` s after the first
  const bonus = waveDue(f);
  if (bonus || (f.n[8] > 0 && f.age >= f.n[8])) {
    if (!bonus) f.n[8] = 0;
    // 분열 물벽은 시전 위치 2m 뒤부터 옆구리를 훑고 원래 물벽과 같은 지점에서 멈춘다.
    const shift = bonus ? START + 2 : 0;
    const ox = f.n[0] - f.dx * shift, oz = f.n[1] - f.dz * shift;
    const g = (bonus ? spawnExtraWave : spawnChildFx)(ctx, f, {
      kind: 'tidalWave', beh: 'tidalWave', x: ox + f.dx * START, z: oz + f.dz * START, dx: f.dx, dz: f.dz,
      radius: f.radius * (bonus ? 1.25 : 1), length: f.length, life: (reach + shift - START) / speed + 0.2, dmg: f.dmg, hitEvery: 0,
    });
    if (g) {
      for (let k = 0; k < 8; k++) g.n[k] = f.n[k];
      g.n[0] = ox; g.n[1] = oz; g.n[3] = reach + shift;
      g.n[5] = bonus ? g.n[3] + 1 : Math.min(reach, (p.puddleEvery ?? 6) * 0.5); g.n[8] = 0; g.n[9] = f.n[9];
      g.data[0] = START; g.data[1] = g.n[3]; g.data[2] = 1;
    }
  }
  const d = Math.min(reach, START + speed * f.age);
  // 기본 해일의 두 번째 파도와 달리, 최대 사거리에서 한 번만 부서지고 돌아온다.
  const breaks = p.backwash && f.data[2] === 0 && !f.n[10] && d >= reach - 1e-6;
  f.x = f.n[0] + f.dx * d; f.z = f.n[1] + f.dz * d;
  f.power = envelope(f.age, f.life, 0.08, 0.2);
  const moving = d < reach - 1e-6;
  // wall front: a capsule across the travel direction, depth = length
  const px = f.dz, pz = -f.dx;                  // perpendicular
  const hw = f.radius;
  const n = queryCapsule(ctx, f.x - px * hw, f.z - pz * hw, f.x + px * hw, f.z + pz * hw, f.length * 0.5 + 0.2, Q);
  const s = fxSpec(f);
  s.status = 'wet'; s.statusPower = 1; s.statusDur = p.wet ?? 4;
  if (f.n[9]) s.groundOnly = false;
  s.originX = f.x - f.dx; s.originZ = f.z - f.dz;
  const carryT = f.n[4] / Math.max(0.1, speed);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    // first contact: damage + Wet (once per wave)
    const first = fxCanHit(f, e.id[i], ctx.time);
    // fifth pass (greatTsunami `crash`): the wall BREAKS on a body it cannot carry (boss / elite) — ×crash on that hit
    const crash = p.crash ?? (f.spellId === 'tidalWave' && (e.flags[i] & EF.Boss) ? 1.45 : 0);
    if (first && crash && ((e.flags[i] & EF.Boss) !== 0 || e.elite[i] > 0)) { const a = s.amount; s.amount = a * crash; hitEnemy(ctx, i, s); s.amount = a; }
    else if (first) hitEnemy(ctx, i, s);
    if (!moving || e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss) !== 0) continue;
    // sweep: carried with the wall for `carry` m after the first contact
    const since = contactAge(f, e.id[i], ctx.time);
    if (since > carryT) continue;
    const m = (e.elite[i] === 1 ? 0.33 : e.elite[i] === 2 ? 0.15 : 1) / Math.max(1, e.mass[i] || 1);
    const want = speed * m;
    const along = e.kx[i] * f.dx + e.kz[i] * f.dz;
    if (along < want) { e.kx[i] += (want - along) * f.dx; e.kz[i] += (want - along) * f.dz; }
  }
  if (breaks) {
    f.n[10] = 1;
    f.data[3] = 1;
    const impact = fxSpec(f, f.dmg * (p.breaker ?? 1));
    impact.groundOnly = false;
    impact.status = 'wet'; impact.statusDur = p.wet ?? 4; impact.statusPower = 1;
    hitCapsule(ctx, f.x - px * hw, f.z - pz * hw, f.x + px * hw, f.z + pz * hw, f.length, impact, null);
    ctx.events.push({ t: 'burst', kind: 'tsunamiBreak', x: f.x, y: f.y, z: f.z,
      radius: hw, dx: f.dx, dz: f.dz, elements: f.elements, power: 1 });
    backwash(ctx, f, p);
  }
  // puddles in the wake
  const every = p.puddleEvery ?? 6;
  while (f.n[5] <= d && f.n[5] < reach + 1e-6) {
    const side = f.n[6];
    const off = hw * 0.45 * side;
    const back = Math.max(0, f.n[5] - f.length);
    spawnPuddle(ctx, f.n[0] + f.dx * back + px * off, f.n[1] + f.dz * back + pz * off, p.puddleR ?? 1.6, (p.puddleLife ?? 7) * (f.n[7] || 1));
    f.n[6] = -side;
    f.n[5] += every;
  }
  f.tickT -= ctx.dt;
  if (f.tickT <= 0 && moving) {
    f.tickT += 0.15;
    worldReaction(ctx, f.x, f.z, Math.max(1.5, hw), 'water', f.depth);
  }
});

function backwash(ctx: SimCtx, f: FxRt, p: Readonly<Record<string, number>>): void {
  const reach = f.n[3], speed = f.n[2];
  const ex = f.n[0] + f.dx * reach, ez = f.n[1] + f.dz * reach;
  const len = p.backwash ?? 8;
  const g = spawnChildFx(ctx, f, {
    kind: 'tidalWave', beh: 'tidalWave', x: ex, z: ez, dx: -f.dx, dz: -f.dz, radius: f.radius, length: f.length,
    life: (len - START) / speed + 0.2, dmg: f.dmg * (p.backDmg ?? 0.5), hitEvery: 0,
  });
  if (!g) return;
  g.n[0] = ex + f.dx * START; g.n[1] = ez + f.dz * START; g.n[2] = speed; g.n[3] = len; g.n[4] = p.backCarry ?? 4;
  g.n[5] = p.backPuddles ? Math.min(len, (p.puddleEvery ?? 6) * 0.5) : 1e9; g.n[6] = 1; g.n[7] = f.n[7]; g.n[8] = 0; g.n[9] = f.n[9];
  g.n[10] = 1;
  g.data[0] = START; g.data[1] = len; g.data[2] = 2;
}

/** Seconds since the first contact with enemy `id` (hit memory written by fxCanHit; Infinity if unknown). */
function contactAge(f: FxRt, id: number, now: number): number {
  const n = f.hitN < FX_HIT_MEMORY ? f.hitN : FX_HIT_MEMORY;
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) return now - f.hitTimes[k];
  return Infinity;
}
