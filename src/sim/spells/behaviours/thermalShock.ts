// [W3] thermalShock 열충격 (fire+ice fusion, tier 3) — alternating hot/cold pulse field around a target point. Hot
// pulses burn, cold pulses chill (→ freeze); a fire-carrying pulse on a frozen target fires the thermalShock reaction.
// L2 bigger/longer, L3 pulses travel outward as rings (fx 'thermalWave') instead of hitting instantly.
// fx 'thermalShock': radius = field radius; data[0] = current/last pulse temperature (1 hot, -1 cold), data[1] = pulse
// flash 0..1. Each instant pulse also emits burst 'thermalPulseHot' / 'thermalPulseCold'.
// fx 'thermalWave': expanding ring from the field centre; radius = current ring radius, data[0] = 1 hot / -1 cold,
// data[1] = max radius, length = ring thickness.
import { type FxRt } from '../../fx';
import type { SimCtx } from '../../ctx';
import type { HitSpec } from '../../combat';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, hitRing, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const FIRE: ['fire'] = ['fire'];
const ICE: ['ice'] = ['ice'];
const WAVE_T = 0.5;

export const thermalShock: SpellBehaviour = {
  kind: 'thermalShock',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'thermalShock', x: t.x, y: 0, z: t.z, radius: p.radius * CAST.area, life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.tickT = 0.1; f.data[0] = -1;
  },
};

function pulseSpec(f: FxRt, hot: boolean): HitSpec {
  const p = f.params;
  const s = fxSpec(f);
  // the hot pulse carries the fusion's fire+ice damage (fire element → thermalShock reaction on frozen targets);
  // the cold pulse is ice-heavy
  s.elements = hot ? f.elements : ICE;
  if (hot) { s.status = 'burn'; s.statusPower = p?.burn ?? 4.5; s.statusDur = 3; }
  else { s.status = 'chill'; s.statusPower = p?.chill ?? 0.62; s.statusDur = 3; }
  return s;
}

function pulse(ctx: SimCtx, f: FxRt, hot: boolean): void {
  f.data[0] = hot ? 1 : -1; f.data[1] = 1;
  if (f.params?.waves) {
    const c = spawnChildFx(ctx, f, { kind: 'thermalWave', x: f.x, y: 0.2, z: f.z, radius: 0.3, length: 1.2, life: WAVE_T, dmg: f.dmg, phase: 1 });
    if (c) { c.data[0] = hot ? 1 : -1; c.data[1] = f.radius; }
    return;
  }
  ctx.events.push({ t: 'burst', kind: hot ? 'thermalPulseHot' : 'thermalPulseCold', x: f.x, y: f.y + 0.3, z: f.z, radius: f.radius, elements: hot ? FIRE : ICE, power: 0.8 });
  hitCircle(ctx, f.x, f.z, f.radius, pulseSpec(f, hot), null);
  worldReaction(ctx, f.x, f.z, f.radius, hot ? 'fire' : 'ice', f.depth);
}

registerSpellFx('thermalShock', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.3, 0.5);
  if (f.data[1] > 0) f.data[1] = Math.max(0, f.data[1] - ctx.dt * 3);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += f.params?.tick ?? 0.65;
  pulse(ctx, f, f.data[0] < 0);   // alternate: last was cold → hot
});

registerSpellFx('thermalWave', (ctx, f) => {
  const prev = f.radius;
  f.radius = 0.3 + (f.data[1] - 0.3) * Math.min(1, f.age / (f.life * 0.9));
  f.power = envelope(f.age, f.life, 0, 0.12);
  const hot = f.data[0] > 0;
  const s = pulseSpec(f, hot);
  hitRing(ctx, f.x, f.z, Math.min(prev, f.radius) - f.length, f.radius, 0, 1, -2, s, f);
  if (f.age + ctx.dt >= f.life) worldReaction(ctx, f.x, f.z, f.data[1], hot ? 'fire' : 'ice', f.depth);
});
