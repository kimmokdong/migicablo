# NEXT TASKS

> **User decision (2026-12-10):** the user will play the game themself **as soon as Phase 2 is finished** (one full run works
> from title to results), and again after Phase 4. Do not start the Phase 4 content push before that first playtest.
> Phase 2 exit checklist: (1) menu path title → character → difficulty → briefing → run clicked through, (2) seals → core →
> boss → results reached on screen, (3) no blocking bugs, (4) tell the user how to launch it (`npm run build` + `npm run preview`).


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
