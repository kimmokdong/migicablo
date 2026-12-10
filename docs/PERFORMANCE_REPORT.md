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

## Current numbers
- Art scene, 46 enemies: ~5.6 ms (vsync-limited 180 fps). 600 enemies: ~8.5 ms.
- Game scene, generated world `ember-7`, no enemies: 5.8 ms.
- Game scene at 2:30, ~76 enemies, light VFX: avg 13.8 ms, p95 32 ms — **not good enough yet**; under investigation.

## Open items
- Find the combat-time cost (candidates: DOM/HUD compositing, damage-number canvas, enemy shadows, point lights).
- Frame spikes (p95 ≫ p50).
- VFX stress (12 tornadoes + 40 fireballs) was 9.26 ms before the particle fix; re-measure.
- Audio buffers ≈ 126 MB; pre-render takes ~5 s at load.
- Low / Medium / Ultra presets have not been measured.
