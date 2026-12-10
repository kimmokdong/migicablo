// [W3] Damage formula tests (pure computeHitDamage).
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHitDamage, type HitCalcArgs } from '../src/sim/combat';
import { HitFlag } from '../src/sim/api';

function calc(a: Partial<HitCalcArgs>): { damage: number; flags: number } {
  const r = computeHitDamage({ amount: 100, partMul: [1], critRoll: 1, ...a });
  return { damage: r.damage, flags: r.flags };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test('neutral hit deals the base amount', () => {
  near(calc({}).damage, 100);
});

test('weakness ×1.25 and resistance ×0.75 set flags', () => {
  const w = calc({ partMul: [1.25] });
  near(w.damage, 125);
  assert.ok(w.flags & HitFlag.Weak);
  const r = calc({ partMul: [0.75] });
  near(r.damage, 75);
  assert.ok(r.flags & HitFlag.Resist);
});

test('split-element fusion: each half checks its own multiplier', () => {
  const r = calc({ partMul: [1.25, 1] });
  near(r.damage, 50 * 1.25 + 50);
  assert.ok(r.flags & HitFlag.Weak);
  const both = calc({ partMul: [1.25, 0.75] });
  near(both.damage, 100);
  assert.ok(both.flags & HitFlag.Weak && both.flags & HitFlag.Resist);
});

test('floating enemies take ×0.5 from groundOnly hits unless grounded (airborne/pulled)', () => {
  near(calc({ groundOnly: true, floating: true }).damage, 50);
  near(calc({ groundOnly: true, floating: true, grounded: true }).damage, 100);
  near(calc({ groundOnly: true, floating: false }).damage, 100);
  near(calc({ groundOnly: false, floating: true }).damage, 100);
});

test('frontal shield ×0.25 unless purge', () => {
  near(calc({ frontal: true }).damage, 25);
  near(calc({ frontal: true, purge: true }).damage, 100);
});

test('crit applies on direct hits, never on DoT', () => {
  const c = calc({ critRoll: 0, critChance: 0.05, critMul: 1.5 });
  near(c.damage, 150);
  assert.ok(c.flags & HitFlag.Crit);
  const d = calc({ critRoll: 0, critChance: 1, critMul: 1.5, dot: true });
  near(d.damage, 100);
  assert.equal(d.flags & HitFlag.Crit, 0);
  assert.ok(d.flags & HitFlag.Dot);
  const nc = calc({ critRoll: 0, critChance: 1, noCrit: true });
  near(nc.damage, 100);
});

test('mods, curse, armor and takenMul multiply', () => {
  near(calc({ damageMod: 0.2, partBonus: [0.1] }).damage, 130);
  near(calc({ statusMul: 1.2 }).damage, 120);
  near(calc({ armor: 0.25 }).damage, 75);
  near(calc({ takenMul: 0.8 }).damage, 80);
});

test('fusion split ratio: 60/40 parts each take their own multiplier', () => {
  const r = calc({ partMul: [1.25, 0.75], partSplit: [0.6, 0.4] });
  near(r.damage, 60 * 1.25 + 40 * 0.75);
  assert.ok(r.flags & HitFlag.Weak && r.flags & HitFlag.Resist);
});
