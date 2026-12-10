# Performance Report

Test machine: AMD Radeon RX 6750 XT, Chrome (ANGLE / Direct3D 11), 1600×900, High preset, production build (`vite preview`).
Method: `node tools/capture/capture.mjs --url … --perf 4000 --novsync true` — vsync is disabled so the frame time is the real
cost, not a multiple of the display refresh interval. `window.__perf()` also reports CPU time for update/render and, in the game
scene, per-section timings (`sim`, `sync`, `vfx`, `audio`, `ui`, `misc`). Layers can be switched off with `&hide=ui,vfx,…`.

## Findings so far (2026-12-10)

| Problem | Evidence | Fix | Result |
|---|---|---|---|
| Grass drawn as one mesh for the whole world | 167,868 tufts = 3.36 M of 5.0 M triangles in a generated world | 24 m buckets, frustum culling + 95 m distance cut-off | 6.3 M → 1.8 M triangles |
| Props never culled | one InstancedMesh per module spanning the whole map | 48 m region buckets (tight bounding spheres; also culls in the shadow pass) | included above |
| Idle VFX particle pools cost ~13 ms | hiding the two particle meshes: 20.9 → 7.2 ms; a trivial shader reading all 10 instance attributes was still slow, reading one attribute was fast | pools now pack live particles at the front and draw only `[0, hi)`. Cause: ANGLE/D3D11 re-streams a large **dynamic** instance buffer on every draw | idle game frame 20.9 → 5.8 ms |
| Additive sprites wrote alpha 1 into the HDR buffer | pale squares around pickups | additive layers output alpha 0 (premultiplied ONE/ONE) | fixed |

| 6 pooled VFX point lights shaded on every pixel | hiding the light group in combat: 15.0 → 9.6 ms | `patchLights()` — the point-light loop skips the BRDF when `directLight.visible` is false (zero intensity or out of range) | combat 15.0 → 12.4 ms |
| Partial uploads into one 32k-instance dynamic buffer | same build with a 2k pool: 12.4 → 6.9 ms, p95 32 → 8.7 ms | particle pools are now lists of 2,048-instance pages; only pages holding live particles are drawn or uploaded | frame trace: p50 6.8 / p90 9.6 / p95 11 ms |
| Weeds on cobble / dirt / rock | read as black specks from the gameplay camera | grass tufts only on Grass surfaces | cleaner ground; grass now costs 0.8 ms (6.5 vs 5.7 ms without) |

## Current numbers (after the fixes, 1600×900 High, vsync off)
- Game scene, generated world `ember-7`, no enemies: 6.5 ms (5.7 ms with grass hidden).
- Game scene at 1:00, ~43 enemies, fireball Lv2: frame trace of 600 frames p50 6.8 ms, p90 9.6 ms, p95 11 ms, 2 frames over 20 ms.
  A second 5 s sample of the same build gave avg 11.7 ms / p95 31.6 ms with one 232 ms hitch — the run-to-run spread is large,
  and the hitch pattern matches first-use shader compilation (programs 53 → 57 produced 241 ms and 471 ms frames early in a run).
- Art scene, 46 enemies: ~5.6 ms. 600 enemies: ~8.5 ms (measured before these fixes).

## Open items
- **Shader pre-warm at load** (first-use compile hitches of 100–470 ms are the worst remaining frames).
- Ribbons and decals still use one large dynamic buffer each — same risk as the particle pools; not yet measured in heavy combat.
- Shadow pass costs ~5 ms in combat (hide=shadows: 15.0 → 9.6 ms before the other fixes) — check shadow-caster culling.
- Late-run load (300+ enemies, fusions, boss) and the VFX stress scene have not been re-measured.
- Audio buffers ≈ 126 MB; pre-render takes ~5 s at load.
- Low / Medium / Ultra presets have not been measured.
