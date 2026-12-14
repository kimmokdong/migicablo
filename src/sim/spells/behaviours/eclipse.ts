// eclipse 일식 (Light 50 / Dark 50, SPELL_DATABASE §3.1 #12) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × POINT. §0.6's index lists "sustained × none (breathing annulus)", but §3.1 places a hovering disc on
// a pack (Densest) and F2 makes it drift toward the Strongest — a disc that follows the player would keep its umbra
// on the player's own position, so the disc is placed at the cursor (deliberate cell change, reported). Anchor
// 'eclipse'; cooldown after. Mana MID: a long, slow-ticking debuff zone whose payoff is the timed Flare; neither
// parent is rapid. ALL NUMBERS ARE PLACEHOLDERS.
// The disc projects an annulus: UMBRA (inner, 100 % Dark: `umbraDmg` + Curse per 0.5 s) whose radius BREATHES between
// 1.5 and 4.5 m (period 4 s), and CORONA (umbra edge → r6, 100 % Light: `coronaDmg` + Purge per 0.5 s). At full size
// (TOTALITY, every 4 s) every Cursed enemy within r6 takes an ECLIPSE FLARE: `flare` + 2 % max HP (elite 1 %, boss
// 0.3 %), Light, consuming its Curse (per-target ICD 1.5 s). This replaces the generic Purging Flare for this spell
// (REACTION_EXCLUSIONS). Light + dark world reactions on the disc every 0.5 s (mana devices flip).
// F1: one disc, 8 s. F2: the disc drifts toward the Strongest enemy within 12 m at 1.5 m/s.
// F3: TWO discs orbiting each other 3 m apart with opposite breathing → a totality every 2 s.
// Time of day 일식: radii +1 m. 한낮: corona +20 %. 푸른 밤 / 별밤: umbra +20 %.
// fx 'eclipse' (anchor): x,z = disc centre, y offset 2, radius = corona outer r, length = current umbra r;
//   data[0] = breathing 0..1 (1 = totality), data[1] = totality flash 1 → 0, data[2] = disc index (0/1).
//   Burst 'eclipseTotality' (r = corona); chain 'eclipseFlare' (disc → each flared enemy).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { fxCanHit } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const PERIOD = 4, UMIN = 1.5, UMAX = 4.5, ORBIT = 1.5;
const LIGHT: ['light'] = ['light'];
const DARK: ['dark'] = ['dark'];
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QE = new Int32Array(1024);

export const eclipse: SpellBehaviour = {
  kind: 'eclipse',
  cast(ctx, slot, p, t) {
    const n = p.twin ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const f = spawnSpellFx(ctx, slot, { kind: 'eclipse', x: t.x, y: 2, z: t.z, radius: (p.corona ?? 6) * Math.sqrt(CAST.area), length: UMIN, life: (p.life ?? 8) * CAST.dur, dmg: p.umbraDmg ?? 20, phase: 1, hitEvery: 1.5 });
      if (!f) continue;
      f.data[2] = k; f.n[0] = t.x; f.n[1] = t.z; f.n[2] = k * Math.PI; f.tickT = 0.5; f.n[3] = 0;
    }
  },
};

function strongest(ctx: SimCtx, x: number, z: number, r: number): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, x, z, r, QE);
  let best = -1, hp = -1;
  for (let j = 0; j < n; j++) { const i = QE[j]; if (e.state[i] === EnemyState.Alive && e.hp[i] + e.shield[i] > hp) { hp = e.hp[i] + e.shield[i]; best = i; } }
  return best;
}

function totality(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  f.data[1] = 1;
  ctx.events.push({ t: 'burst', kind: 'eclipseTotality', x: f.x, y: f.y, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, f.radius, QE);
  const pts: number[] = [];
  for (let j = 0; j < n; j++) {
    const i = QE[j];
    if (e.state[i] !== EnemyState.Alive || e.curseT[i] <= 0 || !fxCanHit(f, e.id[i], ctx.time)) continue;
    const boss = (e.flags[i] & EF.Boss) !== 0;
    const pct = boss ? 0.003 : e.elite[i] > 0 ? 0.01 : 0.02;
    e.curseT[i] = 0; e.curseAmt[i] = 0;
    Object.assign(S, fxSpec(f, (p?.flare ?? 40) + pct * e.maxHp[i]));
    S.elements = LIGHT; S.split = undefined; S.noCrit = true; S.purge = true;
    pts.push(f.x, f.y, f.z, e.x[i], e.y[i] + 1, e.z[i]);
    hitEnemy(ctx, i, S);
  }
  if (pts.length) ctx.events.push({ t: 'chain', kind: 'eclipseFlare', points: pts, elements: LIGHT, power: 1 });
}

registerSpellFx('eclipse', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  const tod = ctx.world.environment.timeOfDay;
  f.power = envelope(f.age, f.life, 0.3, 0.4);
  if (f.data[1] > 0) f.data[1] = Math.max(0, f.data[1] - dt * 3);
  // F2 drift (the shared centre n[0..1]) toward the Strongest within 12 m
  if (p?.drift) {
    const i = (ctx.tick % 30) === 0 ? strongest(ctx, f.n[0], f.n[1], 12) : -1;
    if (i >= 0) { f.n[4] = ctx.enemies.x[i]; f.n[5] = ctx.enemies.z[i]; f.n[6] = 1; }
    if (f.n[6]) {
      const dx = f.n[4] - f.n[0], dz = f.n[5] - f.n[1], l = Math.hypot(dx, dz);
      if (l > 0.3) { const st = Math.min(l, p.drift * dt); f.n[0] += dx / l * st; f.n[1] += dz / l * st; }
    }
  }
  if (p?.twin) {
    f.n[2] += dt * 0.8;
    f.x = f.n[0] + Math.sin(f.n[2]) * ORBIT; f.z = f.n[1] + Math.cos(f.n[2]) * ORBIT;
  } else { f.x = f.n[0]; f.z = f.n[1]; }
  f.n[Y_OFF] = 2;
  // breathing: disc 1 is half a period out of phase
  const ph = ((f.age / PERIOD) + (f.data[2] ? 0.5 : 0)) % 1;
  const b = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);           // 0 → 1 (totality at ph = 0.5) → 0
  const big = (tod === 'eclipse' ? 1 : 0);
  f.data[0] = b;
  f.length = (UMIN + (UMAX - UMIN) * b + big) * (tod === 'blueNight' || tod === 'starNight' ? 1.2 : 1) * Math.sqrt(CAST.area);
  f.radius = ((p?.corona ?? 6) + big) * (tod === 'noon' ? 1.2 : 1) * Math.sqrt(CAST.area);
  const tot = Math.floor((f.age / PERIOD) + (f.data[2] ? 0.5 : 0) - 0.5);
  if (tot >= 0 && tot + 1 > f.n[3]) { f.n[3] = tot + 1; totality(ctx, f); }
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, QE);
  for (let j = 0; j < n; j++) {
    const i = QE[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const d = Math.hypot(e.x[i] - f.x, e.z[i] - f.z);
    if (d <= f.length) {
      Object.assign(S, fxSpec(f, p?.umbraDmg ?? 20));
      S.elements = DARK; S.split = undefined; S.status = 'curse'; S.statusPower = 0.2; S.statusDur = 3; S.noCrit = true;
    } else {
      Object.assign(S, fxSpec(f, p?.coronaDmg ?? 14));
      S.elements = LIGHT; S.split = undefined; S.purge = true; S.status = 'purge'; S.noCrit = true;
    }
    hitEnemy(ctx, i, S);
  }
  worldReaction(ctx, f.x, f.z, f.length, 'dark', f.depth);
  worldReaction(ctx, f.x, f.z, f.radius, 'light', f.depth);
});
