# NEXT TASKS

Last update: 2026-12-11 09:00. Current state and verified numbers: `docs/CURRENT_STATE.md`. QA findings: `docs/QA_REPORT.md`.

> **User decisions that gate the plan**
> - 2026-12-11 — control redesign (box at the top of `docs/GAME_DESIGN.md`): manual casting on LMB / RMB / Q / E / R, mana,
>   per-slot auto-cast, fewer enemies. **The control prototype is the user's first hands-on playtest.**
> - 2026-12-11 (later) — **casting model v2** (second box at the top of `docs/GAME_DESIGN.md`, `docs/SPELL_DATABASE.md` §0.6):
>   input model × aim grid (연사 / 단발 / 집중 / 지속 × 방향 / 지점 / 조준 없음), no auto-target, evolution stays in its cell,
>   no ultimate, auto-cast earned through the 2-level passive "자동 술식" (slot-bound, behaves like a held button, no guards),
>   fusion accessibility (partner weight from Lv3, spell replacement at 원소 제단), world reactions as the headline
>   identity (show + grow), seal reward = choose a 세계 법칙 instead of a relic.
>   **Design only — not implemented.** Items listed there as "Open" need the user's answer before building.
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

## Done since the hand-off (2026-12-11 02:50)
- Boss winnable on difficulty 0 (bot: 3 wins / 6 seeds), bots dodge telegraphs, bulwark shield bash telegraph,
  `castFail` reasons `noTarget` / `invalid` shown over the slot. Release build refreshed.
- Boss notes for later: untelegraphed body contact, phase-3 double patterns vs one dash charge, sweep beam only
  answerable by dashing through, ringOrb beams stacking with boss patterns.

## Casting model v2 — implementation order (not started)
1. Sim: input models `channel` (held, mana/s, min mana to start) and `sustained` (one press, N s; no re-cast while active
   for 조준 없음, instance cap otherwise); remove cast type `target`; remove the ultimate (`ultCharge`, `F`, HUD meter,
   weather / relic references); auto slots = held button (drop `usefulAt` guard and `MANA.autoReserve`), slot-bound,
   unlocked by passive `autoCast` Lv1–2 (+1 on difficulty 0), from slot 5 backwards.
2. Data: `prismRay` → channel × direction; `galeBlades` → sustained × none; `chainLightning` → direction aim; instance caps
   for `miasma` / `umbralField` / `gravityWell`; mana classes per §0.6.
3. UI: slot shows drain per second (channel) / remaining duration (sustained) / auto-capable marker; card tags for the
   four input models and three aims; "연사형 소실" line on fusion cards; pause screen auto toggle limited to unlocked slots.
4. Docs / manual: move manual §17 into §3 / §7 / §8 once built; `FX_CONTRACT.md` §9.1.
5. Then re-author the evolution lines (§0.6 table) and continue with fusions.
6. Fusion accessibility: `weightFusePartner` from Lv3 (`src/sim/offers.ts`); altar "replace" option when slots are full.
7. World as spell material: first make the existing `WORLD_REACTIONS` visible (briefing / HUD / card lines name the
   phenomenon; VFX pass on every env state — **their on-screen readability has not been checked**), then one signature
   phenomenon per weather.
8. World laws: data table of laws, seal offer of 1-of-3 (reuses the offer screen), env / reaction hooks per law.
9. Starter: remove `emberBolt`; `CHARACTERS[*].startSpell` = the element's base spell (emberPilgrim → `fireball`); drop the
   "slot 0 must be a 0-mana rapid spell" rule in `src/data/defs.ts`.
10. Mana economy: +mana on a rapid cast that hits, on a reaction (≤ 3/s), on a kill (to confirm); mana stats in
    `ModValues`; a mana passive. `tidalWave`: long-cooldown sweeping wave (carry enemies, puddles in its wake).
11. Base-spell re-cut (§0.6 grid): `miasma` → movement trail (sustained, no aim); `umbralField` → channel at the cursor
    point with capped drain; `gravityWell` / `galeBlades` on long cooldowns; sustained cooldown starts at effect end;
    channelling does not block other casts. `stoneSpires` unchanged. Then re-author the poison and dark evolution lines.
On hold (user): wards removing boss patterns. **Balance (mana, cooldowns, passives) only after identities are settled.**
Known text / data mismatches found while reviewing the manual (2026-12-11): character unlocks are never granted (no code
writes `unlockedCharacters`); `emSingularity` is missing from `REACTION_EXCLUSIONS` (magnetize); the "연사" card tag is
cooldown-based, not mana-based; shards have no sink.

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
