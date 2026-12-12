// Fifth pass (2026-12-12): every spell, held at the REAL Calamity (hovering, EF.Boss, status diminishing returns,
// pinned at its core, patterns and summons off), must deal damage to it. Before this test six spells did exactly 0 to
// the one boss of the game (ground triggers / pools skipped it because it hovers, a condenser and a comet that never
// reached a lone target) — bugs a player would hit too. tools/sim/bossDummy.ts is the measurement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells';
import { bossDummy } from '../tools/sim/bossDummy';

/** Spells allowed to deal 0 to a lone boss, with the reason (control / ally-only by design). Empty on purpose: every
 *  spell has a damage path against the boss today; add an entry only with a written reason. */
const ALLOW_ZERO: Record<string, string> = {};

test('every spell deals damage to the boss dummy within 10 s', () => {
  const zero: string[] = [];
  for (const id of Object.keys(SPELLS)) {
    if (ALLOW_ZERO[id]) continue;
    const r = bossDummy(id, { seconds: 10 });
    if (!(r.dmg > 0)) zero.push(`${id} (casts ${r.casts}, hits ${r.hits})`);
  }
  assert.deepEqual(zero, [], `no damage to the boss: ${zero.join(', ')}`);
});
