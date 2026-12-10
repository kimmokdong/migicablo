# NEXT TASKS

Last update: 2026-12-11 03:20. Current state and verified numbers: `docs/CURRENT_STATE.md`. QA findings: `docs/QA_REPORT.md`.

> **User decisions that gate the plan**
> - 2026-12-11 — control redesign (box at the top of `docs/GAME_DESIGN.md`): manual casting on LMB / RMB / Q / E / R, mana,
>   per-slot auto-cast, fewer enemies. **The control prototype is the user's first hands-on playtest.**
> - 2026-12-10 — the user plays right after Phase 2 and again after Phase 4. Do not start the Phase 4 content push
>   (all 45 fusions, legendaries, bespoke VFX for every spell) before the first playtest feedback is in.
> - Pace: quality over speed, few agents at a time, verify with captures. Ground: clean, large patterns, no grass / flowers.

## Waiting on the user
The control prototype is built and served (`npm run build` + `npm run preview` → http://127.0.0.1:4173/). Questions the
playtest should answer:
1. Does aiming + casting feel right (Diablo-like), and is 5 manual slots too many buttons?
2. Is per-slot auto-cast useful or does it make manual casting pointless? (Bots: "everything on auto" survives at least as
   well as greedy manual play.)
3. Mana: are the two classes (free rapid spells / mana-limited big spells) readable and interesting?
4. Density and pace on 순례 (difficulty 0): too quiet, right, or still a horde?
5. Readability: telegraphs, damage numbers, shadows, the player under effects.

## Done since the hand-off (2026-12-11 03:10)
- Boss winnable on difficulty 0 (bot: 3 wins / 6 seeds), bots dodge telegraphs, bulwark shield bash telegraph,
  `castFail` reasons `noTarget` / `invalid` shown over the slot. Release build refreshed.
- Boss notes for later: untelegraphed body contact, phase-3 double patterns vs one dash charge, sweep beam only
  answerable by dashing through, ringOrb beams stacking with boss patterns.

## After the playtest (order to be confirmed with the feedback)
1. Widen the manual design from 4 prototype spells to every base spell, then evolutions and the first fusions
   (cast type, mana class, level-by-level behaviour, card text). Generic-profile outliers (prismRay) go away here.
2. Bespoke VFX for the spells that still use the generic fallback (after their manual behaviour is final).
3. Boss fight on screen: patterns readable, phase changes, intro camera; then difficulty 1 / 2 separation.
4. Player animation while aiming (strafe / backpedal), cast poses per cast type.
5. World art: emptier regions of generated worlds, dark crevices beside raised paths, bridge decks.
6. Audio audition with the user (levels measured only: peak 0.25, RMS 0.035, no clipping).
7. Meta and content: codex, unlocks, tutorial hints for manual casting, quality presets measured, remaining docs
   (BALANCE_REPORT, ENEMY_DATABASE, ASSET_PIPELINE, SPELL_DATABASE cast columns), 17 required captures, rubric self-score.

## Seen in captures, not fixed yet (art pass after the spell redesign)
- Late game with five Lv5 spells: gravity-well circles, generic zone rings and level-up pillars overlap into a bright
  wash around the player (`captures/white_before.png`, `captures/boss_gen.png`). Needs a per-spell brightness budget.
- Eclipse time-of-day is very dark red at the gameplay camera (`captures/white_after.png`).
- Camera pulls in during the boss fight (`zoomBoost = 6` means farther, check the sign / feel with the user).

## Known gaps (not bugs)
- Gamepad: mapped (RT / RB / LT / LB / X = slots, right stick aims) but never tested on a real pad; no rebinding for it.
- No touch controls; portrait layouts overlap.
- Esc does nothing while a level-up card screen is open.
