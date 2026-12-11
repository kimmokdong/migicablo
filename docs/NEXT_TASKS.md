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

## Casting model v2 — built 2026-12-11 (M1), not yet played by a person
Done and checked (tsc clean, `npm test` 67/67, bot runs on seeds v1–v4, screen captures):
- Sim: input models rapid / tap / channel / sustained and aims direction / point / none (`src/data/spells/cast.ts`,
  `src/sim/spells/index.ts`); `target` cast type and the ultimate removed; auto slots are earned, slot-bound and behave
  like a held button (passive `autoCast` Lv1–2, +1 on difficulty 0, from slot 5 backwards; guaranteed offer within the
  first 4 level-ups); characters start with their element's base spell (`emberBolt` removed); mana gains (combat v3, 2026-12-12:
  regeneration, passives and reactions only — a reaction refunds 3 per enemy it affected, ≤ 9/s; no hit or kill refund), `maxMana` / `manaRegen` / `manaCost` mods, passive `manaFlow`.
- Base 10 re-cut: `prismRay` channel × direction, `umbralField` channel × point, `galeBlades` sustained × none,
  `miasma` movement trail, `gravityWell` long cooldown, `tidalWave` long-cooldown sweeping wall, `chainLightning` along
  the aim line. Sustained cooldown starts when the effect ends; channelling does not block other casts.
- UI: ultimate removed everywhere; HUD slot states (per-second cost, remaining time ring, auto marker), reticle from
  aim + shape, card tags input · aim · cost, "연사형 소실" on fuse cards, pause auto button only on auto rows.
- VFX: bespoke visuals for `tidalWave`, `prismRay`, `umbralField`, `galeStorm` / `galeBlade` / `cyclone`,
  `miasmaTrail` / `miasmaCloud`, `puddle`, chain-lightning miss. Two framework bugs fixed on the way (pooled ribbon /
  decal colour arrays were shared → white lightning; effect-mesh shaders were not pre-warmed).
- Manual regenerated: §3 / §7 / §8 describe the built model, §17 keeps only what is not built.
Open after M1:
- **All numbers are placeholders.** In bot runs the channels (`prismRay`, `umbralField`) and `miasma` do very little
  damage because 6 mana/s cannot sustain them; `tidalWave` and `hellfire` dominate. Balance only after identities.
- Evolved / fused spells are only CLASSIFIED into the grid; the three evolutions break "evolution keeps its cell"
  (chainLightning rapid → thunderstorm sustained, with no warning on the evolve card). Re-author per §0.6.
- A bot with a channel in an auto slot drains its mana forever (the bot switches that slot off); check how this feels
  for a person.
- Card footer pattern label for `galeBlades` still says '투사체' (`spellPatternId` in `src/ui/icons.ts`).
- Echo-cast relic does not apply to sustained effects. Gamepad untested.

## Casting model v2 — M2 + M3 built 2026-12-11 (sim, visuals, UI, icons)
- M2: evolutions re-authored in their base cell — `hellfire`, `glacierLances` 빙하 창, `arcLash` 뇌격 사슬; `stormDeluge`
  is sustained × none; old behaviours parked in `src/sim/spells/parked/`. Fusion accessibility: partner weight from Lv3,
  altar `replaceSpell` card with five full slots. Contract `FX_CONTRACT.md` §9.2.1.
- M3: tier-1 evolutions for the other seven elements, all in their base cell — `greatTsunami` 대해일 (backwash),
  `plagueSpores` 역병 포자 (spored enemies burst into clouds), `eyeOfStorm` 폭풍의 눈 (growing storm throws blades),
  `tectonicShift` 지각 변동 (fault line, ring, X), `sanctumPrisms` 성광의 프리즘 (beam splits at a prism), `voidVeil`
  공허의 장막 (blind + allied shades), `singularity` 특이점 (orbiting debris, fling). Contract §9.2.2.
- Presentation done for all of the above (bespoke VFX, cards, codex, painted icons for all 24 obtainable spells).
  Enemy hit flash / status tints reworked in `src/render/enemies.ts` (no more white blobs). Lightning frame spikes fixed
  (ribbon pool uploads dirty slots only).
- Open: no fusion ever happened in a bot run (bots evolve first) — `stormDeluge` and the replace card are verified by
  unit tests and forced offers only; `voidVeil` / `singularity` never picked by a bot. No per-enemy marker for spored /
  blinded enemies (needs a snapshot field). Weak visuals: tsunami backwash on bright ground, tectonicShift Lv3 density,
  singularity ring brightness, stormDeluge rain on bright ground, hellfire pit light washing out enemies.
  All numbers placeholders; damage share is very uneven (hellfire ≫ eyeOfStorm / plagueSpores).

## Fusion reachability — USER DECISION 2026-12-11: conditions stay as they are
**The user decided: do not change the fusion conditions (two un-evolved Lv5 base spells). Build all 45 fusions and test
them; for testing, use a bot that never picks evolution (`--cards no-evolve`) so every run can fuse.** The options listed
below are NOT to be implemented; they are kept only as the record of what was measured.
Measured (`tools/sim/run.ts` prints a `mastery:` line per run): with a bot that evolves on mastery, a fusion was eligible
for 0 s in 8 of 8 runs. A fusion needs two un-evolved Lv5 base spells; the evolve card arrives 1 s after mastery and
spells master 0:30–6 min apart. Also only 4 of 45 recipes exist and off-pool elements are filtered, so 3 of 12 runs never
owned a recipe pair. The bots now hold the evolution while a recipe partner is owned (they fuse via a catalyst crucible
1–5 min later) — on seed m4a the fusing build did worse than the evolving one.
Options (none chosen): (1) author more recipes — the main lever; (2) fuse with one Lv5 parent + a partner at Lv3+;
(3) show "evolving closes fusion with X" on the evolve card (information only); (4) allow fusing a tier-II evolution
(contradicts "evolved spells cannot fuse").
M4 + M5 built: **all 45 fusions exist** in the v2 model (batches A / B / C = Tier S / A / B; contracts `FX_CONTRACT.md`
§9.2.3–§9.2.6). Shared additions: enemy states Sunk, Stasis, Fear, Root, Corrode, Irradiate, Dazzle, Hex, Black Flame,
Ionized; allied units (`src/sim/allies.ts`: golem, thralls, decoys — fx entities, never enemy-store entries).
Testing: `npx tsx tools/sim/fusions.ts` (forced fuse → 2 min per fusion at F1 and F3; 90 runs, 0 failures) and
`--cards no-evolve` bots. 17 of 45 fusions have appeared in a bot run. Placeholder numbers; several fusions are weak
(toxicCurrent, toxicCondensate F1 need another poison source), and three `no-evolve` objective runs died at 11–12 min
after picking weak fusions.
Presentation status (2026-12-11 night): every one of the 65 spells has bespoke VFX and a painted icon.
- VFX: Tier S (12), Tier A (15) and Tier B (18, `src/vfx/spells/fusionsC1–C3.ts`) all had a polish pass. Still modest:
  cometOrbit (head reads as a bright ball), mirage (decoys small next to a swarm), mudGolem (lumpy), vacuumCorridor
  inflow on bright ground, solarFocus (long beam lines), magmaEruption lava rivers (straight stalks).
- Allies (golem, thralls, decoys) are drawn by the VFX layer from primitives with an HP bar.
- Enemy renderer draws black flame / stasis / fear / root / corrode / irradiate / dazzle / hex on the body and hides
  sunk enemies. Hovering marks (`src/vfx/core/marks.ts`, one draw call; `game.ts` passes `sim.enemies` to `vfx.sync`):
  hex sigil, dazzle glint, irradiate trefoil above the head, root ring at the feet. Only irradiate was seen from a real
  cast; the others were forced in the capture harness.
- A few spells show one-off 57–75 ms hitches on first use (tidalLock, rimeSkimmer, cometOrbit, toxicCondensate,
  graveGrasp, mirage, sinkhole) — probably shader / geometry first-use; not investigated.
- Icons: rule from the user — the icon must show what the spell does (`docs/game/art-spec.md`; briefs
  `codex-brief-ui-art-fusions-*.md`). Dim at real size: frozenTide, thunderRavens, flashRail, duneWake, wailingGale.
- Never captured: several end-of-life moments (monolith topple, golem collapse, thrall expiry burst, tidalLock crest).
- Dev note: `dev.killAll()` on hexed enemies raises no thralls (natural deaths do).

## Next milestones (in this order unless the user says otherwise)
1. (done) Evolution lines tier 1 for all ten elements. Apex tier (III) is not designed in detail yet.
2. (done) Fusion accessibility. Next for fusions: re-author the three classified-only fusions (infernoTornado,
   emSingularity, thermalShock) and add fusions that reuse the parked behaviours; make bots able to reach a fusion.
3. World as spell material: first make the existing `WORLD_REACTIONS` visible (briefing / HUD / card lines name the
   phenomenon; VFX pass on every env state — **their on-screen readability has not been checked**), then one signature
   phenomenon per weather.
4. World laws: data table of laws, seal offer of 1-of-3 (reuses the offer screen), env / reaction hooks per law.
On hold (user): wards removing boss patterns. **Balance (mana, cooldowns, passives) only after identities are settled.**
Known text / data mismatches: character unlocks are never granted (no code writes `unlockedCharacters`);
shards have no sink.

## UI art (user decision 2026-12-11: Codex image generation is allowed for UI quality)
Direction chosen by the user from three candidates: **A frames (thin gold filigree) + B icons (rich painted)**.
Spec and verification: `docs/game/art-spec.md`; briefs: `docs/game/codex-brief-ui-art*.md`; raw files `tools/ui/raw/`,
alpha keying `tools/ui/key_alpha.py`, shipped files `public/assets/ui/`. `codex exec` must be run with `< /dev/null`
(it otherwise waits on stdin forever when started in the background). Later batches: evolved / fused spell icons
(after their redesign), passive and relic icons, portraits, element crests, title art.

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
