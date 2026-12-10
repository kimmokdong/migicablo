# NEXT TASKS

> **User decision (2026-12-11): control redesign** — see the box at the top of docs/GAME_DESIGN.md. The first playtest is now the
> manual-casting control prototype (sim: cast input + mana + density; game scene: mouse aim + reticle; HUD: keys, cooldowns, mana).
>
> **User decision (2026-12-10):** the user will play the game themself **as soon as Phase 2 is finished** (one full run works
> from title to results), and again after Phase 4. Do not start the Phase 4 content push before that first playtest.
> Phase 2 exit checklist: (1) menu path title → character → difficulty → briefing → run clicked through, (2) seals → core →
> boss → results reached on screen, (3) no blocking bugs, (4) tell the user how to launch it (`npm run build` + `npm run preview`).

## Phase 2 exit — status 2026-12-10 22:25 (verified on the production preview, port 4173)
Verified on screen:
- Menu path title → character → difficulty → briefing → run (keyboard Enter), Korean seed names, briefing data.
- Arena world, bot at 4× (`&world=arena&bot=objective&speed=4&god=1`): seals 3/3, core open, collapse banner at 20:00.
- Boss start (`sim.dev.triggerBoss()`): boss HP bar + name in the HUD. `sim.dev.killAll()` → victory screen
  ("WORLD RESTORED 세계 정화", shards +60, 결과 분석 / 같은 세계 재도전 / 새 세계로 / 타이틀로). "새 세계로" starts a new run.
- Generated world: a seal device starts and emits progress (headless `tools/sim/diag_seal.ts`).

NOT verified yet:
- A seal **completed** in a generated world; the boss fight actually played (boss model/patterns on screen); defeat screen.
- Bot balance on generated worlds — every bot number so far is from the flat arena (`tools/sim/run.ts` now has `--world gen`).
  The objective bot abandons a seal after ~1.5 s in generated worlds (bot logic, tuned for the arena).

Fix before the user's first playtest (found in the bot runs, see captures/bot_run_03.png, captures/bot_arena.png):
1. Hostile telegraphs are solid saturated red shapes that cover the screen late-game → thin outline + faint fill.
2. Damage-number flood late-game → merge/limit per enemy, hide DoT ticks below a threshold.
3. Frozen / cold-snap enemies render as blown-out white blobs → cap frost whitening and emissive.
4. Dusk cloud sea / void reads as a flat peach plane; dusk + rain and dawn worlds are murky and empty at the gameplay camera.
5. Shader pre-warm at load (100–470 ms hitches on first use of an effect).
6. ~~Dev params in the release build~~ DONE 2026-12-11: `npm run build` = release (URL params ignored, test scenes / autopilot / window.__dev
   compiled out via `__DEV_TOOLS__`); `npm run build:qa` = QA build with dev tools (use this one for captures). The "프로토타입 빌드" label is still shown.
   Items 1–3 and 5 above are implemented (telegraph fill, merged damage numbers, hit-flash / frozen look, shader pre-warm) but only item 5 is verified on screen.


1. Integrate VFX system into the game scene (`layers.vfx`), verify the five showcase spells + hits/kills/telegraphs in play.
2. Integrate UI (`GameUI`) — HUD, offer screen, title → briefing → run → results flow; remove the temporary text HUD.
3. Integrate audio (`AudioDirector`) — events, loops, adaptive music.
4. Switch the game to `generateWorld(seed)`; run the 1000-seed validation; capture 6+ seeds.
5. Enemy pack 2 + boss model in-engine; mutation tints; elite/boss presentation; boss intro camera.
6. Balance pass with the headless bot (contact damage, XP curve to ~38 picks, time-to-first-fusion 8–10 min).
7. Remaining spell VFX (45 fusions via parametric archetypes + bespoke for S-tier, evolutions, legendaries).
8. Environment system in play: weather/time-of-day shift, world reactions (puddles, crystals, vents…), resonance.
9. Meta: codex, unlocks, save/load, settings (graphics presets), tutorial hints, accessibility options.
10. QA: independent playtest agents, stress scene, performance report, 17 required captures, production build, deployment docs.
