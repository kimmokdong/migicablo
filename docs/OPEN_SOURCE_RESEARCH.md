# Open-source research: decision record

Status date: 2026-12-10. Sources: `docs/research/oss_rendering_vfx.md`, `oss_worldgen_blender.md`, `oss_engine_audio.md`,
`reference_games.md`, `docs/TECHNICAL_DESIGN.md`, `package.json`, `package-lock.json`, and a grep of `src/` and `tools/`.

## How verdicts were assigned

| Verdict | Meaning here |
|---|---|
| ADOPTED | Listed in `package.json` **and** imported somewhere in `src/` (import grep verified). |
| ADOPTED AS TECHNIQUE | Idea or algorithm re-implemented in this repo; no third-party code copied. Where it lives is given. |
| REJECTED | Evaluated and not used. If the research report had recommended it but the repo went another way, the row says so. |
| DEFERRED | Not used today; may be revisited, or the feature it serves does not exist in the repo yet. |

Licences are those stated in the research reports (which read the upstream repos) unless the row says "verified in node_modules".
Research-report licences were not re-checked online for this record; only the three shipped packages and the dev tools were
re-read from `node_modules` (see `THIRD_PARTY_NOTICES.md`).

**The only runtime dependencies are `three`, `postprocessing` and `n8ao`.** Everything else below that is marked adopted as
technique is original code in this repo.

Reality check against the research reports (things that surprised us):

- The research recommended `three.quarks`, `troika-three-text`, `vite-plugin-glsl`, `stats-gl`, `@gltf-transform/cli`, `vitest`
  and `Sky.js`. **None of them is in `package.json` or imported in `src/`.** The repo implemented its own particle, ribbon, decal and
  sky layers instead, so they are recorded as REJECTED (superseded) or DEFERRED, not ADOPTED.
- `src/audio`, a world generator (`src/world/generator`), a damage-number layer and the `npm run assets` entry point
  (`tools/blender/build_all.mjs` is referenced by `package.json` but the file does not exist) are not in the repo yet.

## 1. Rendering and post-processing

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| three (`WebGLRenderer`) | Core 3D engine | MIT (verified) | ADOPTED | Most widely used engine; WebGL path keeps custom GLSL and pmndrs postprocessing working. | `src/render/*`, `src/vfx/core/*`, `src/scenes/art.ts` (package 0.187.0) |
| three `GLTFLoader` (addon) | Loads GLB models | MIT (part of three) | ADOPTED | Needed for Blender GLB output. | `src/render/assets.ts` |
| three `WebGPURenderer` / TSL | New renderer path with node materials | MIT | REJECTED | API churn in r180-r188; pmndrs postprocessing and GLSL need WebGL. | n/a (`docs/TECHNICAL_DESIGN.md` section 1) |
| postprocessing (pmndrs) | EffectComposer, bloom, tone mapping, SMAA, custom effects | Zlib (verified) | ADOPTED | HDR half-float chain, mipmap bloom, easy custom `Effect`s. | `src/render/engine.ts` (6.39.6) |
| n8ao | Screen-space ambient occlusion pass | CC0-1.0 file; `package.json` says ISC (verified) | ADOPTED | Cheap half-res AO for medium/high/ultra presets. | `src/render/engine.ts`, typings in `src/types/n8ao.d.ts` (2.1.1) |
| three-good-godrays | Shadow-mapped light shafts | Zlib-style (report) | DEFERRED | Optional extra; not installed. | none |
| postprocessing `GodRaysEffect` | Screen-space god rays | Zlib | DEFERRED | Recommended in the report but not wired; no god-ray code in `src/`. | none |
| realism-effects | SSGI / TRAA | MIT | REJECTED | Stale (last release 2023) and beyond the frame budget. | none |
| three `EffectComposer` addons | Built-in post chain | MIT | REJECTED | postprocessing is the main pipeline. | none |
| `WebGLRenderer.setEffects()` | New built-in post effects | MIT | REJECTED | Too new to build on. | none |
| @takram/three-clouds, three-atmosphere | Geospatial sky/clouds | MIT | REJECTED | Require React/R3F; used as technique reference only. | none |
| three `Sky.js` addon | Preetham-style sky shader | MIT | REJECTED | Report said ADOPT, but the repo wrote its own dome shader with time-of-day presets. | own code: `src/render/sky.ts` |
| Layered scrolling-noise clouds | Cheap cloud shells | method | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Avoids raymarching cost. | `src/render/cloudsea.ts`, `src/render/sky.ts` |
| Height/distance fog via `fog_fragment` override | Consistent fog in every material | method (iquilezles.org article) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | One shared fog function injected after `#include <fog_fragment>`. | `src/render/materials.ts`, `enemies.ts`, `grass.ts`, `globals.ts` (`FOG_GLSL`) |
| Triplanar stone mapping | World-space texturing without UVs | method (Ben Golus article) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Stone/rock need no UV unwrap. | `src/render/materials.ts` |
| Single directional sun + PCF soft shadow, hemisphere fill | Shadows and ambient light | three built-ins | ADOPTED | Standard three features, no extra library. | `src/render/engine.ts` |
| Fixed light pool (shadowless point lights) | Spell flashes without shader recompiles | method | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Light count never changes at runtime. | `src/vfx/core/lights.ts` |
| three-custom-shader-material | Lit materials with custom GLSL | MIT | REJECTED | Not needed; `onBeforeCompile`-style string patches are used. | none |

## 2. VFX

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| three.quarks | Particle/VFX engine with trails | MIT | REJECTED | Report said ADOPT; repo is not using it (not in `package.json`). A stateless GPU quad layer was written instead. | own code: `src/vfx/core/particles.ts` |
| three-nebula | Particle engine | MIT | REJECTED | Heavier than needed; peer range tested only to 0.185. | none |
| @newkrok/three-particles | Particle engine | MIT | REJECTED | Peer `^0.182.0` excludes three 0.187. | none |
| wawa-vfx | Particle helper | MIT | REJECTED | Stale, no trails. | none (technique ideas only) |
| Stateless instanced-quad particles (spawn params evaluated in the vertex shader) | Many particles in one draw call | method | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Zero per-frame allocation. | `src/vfx/core/particles.ts` |
| three.meshline / meshline | Ribbons and trails | MIT | REJECTED | Own ribbon layer written; no third-party import. | own code: `src/vfx/core/ribbons.ts` |
| Procedural lightning (midpoint displacement, forks) | Bolts on top of ribbons | method (three `LightningStrike` as reference) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Re-jittered every few frames, ribbon based. | `src/vfx/core/lightning.ts` |
| Ground-conforming decals | Sigils, scorch, frost, telegraphs | method (Ronja tutorial; three `DecalGeometry` as reference) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Pooled instanced quads sampling a height texture, polygon offset. | `src/vfx/core/decals.ts` |
| Screen distortion (shockwave, heat haze, lensing) | UV offsets from a low-res buffer | method (postprocessing `ShockWaveEffect` as reference) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Custom `Effect` reading a distortion render target. | `src/render/engine.ts` (`DistortionEffect`), `src/vfx/core/screen.ts` |
| Stylised mesh flames / tornado (three TSL examples) | Mesh VFX with noise erosion | MIT | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Same method (scrolling noise, twist, erosion with a hot edge) written as one GLSL surface shader; no TSL code in the repo and no comment crediting the examples. | `src/vfx/core/meshfx.ts` |
| GLSL value noise / fBM | Noise in shaders | `stegu/webgl-noise` is MIT (report) | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Report said "copy with header"; the repo ships its own short hash + value noise (`aaHash`, `aaNoise`, `aaFbm`). See attribution notes below. | `src/render/globals.ts` (`NOISE_GLSL`) |
| LYGIA shader library | GLSL function library | Prosperity (non-commercial) + Patron | REJECTED | Non-commercial licence incompatible with shipping. | none |
| Kenney Particle Pack | CC0 sprite textures | CC0 | REJECTED | Would be a third-party asset; particle sprites are generated by `tools/textures/sets/vfx_particles.mjs`. | none |
| black_hole_shader (ebruneton) | Physical black-hole lensing | BSD-3-Clause | REJECTED | Too physical; only the lensing idea is used (gravitational lens in the distortion buffer). | none |
| oseiskar/black-hole, TrailRendererJS | Lensing / trails | no LICENSE file | REJECTED | No licence means no permission. | none |
| fake-glow-material | Rim/glow shader | MIT | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Additive HDR glow quads plus bloom. | `src/vfx/core/lights.ts`, `decals.ts` |
| troika-three-text | SDF 3D text | MIT | REJECTED | Research verdict flipped between reports (ADOPT in rendering, REJECT for damage numbers in engine report); not installed. | none |
| Instanced digit atlas for damage numbers | One draw call for hundreds of numbers | method | DEFERRED | Planned; no damage-number layer found in `src/` (only an i18n entry and `dom.ts`). | none |

## 3. World generation

Only `src/world/types.ts`, `artWorld.ts` and `testWorld.ts` exist. The generator described in the research is not
implemented yet, so every generation technique below is DEFERRED unless marked otherwise.

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| Graph-first socket assembly of island modules | Controlled topology | method | DEFERRED | Chosen design in the research; no generator code yet. | none |
| Wave Function Collapse | Local tile coherence | method (DeBroglie reference, MIT) | REJECTED | No global guarantees; not the macro layout. | none |
| Poisson-disk sampling (Bridson) + Delaunay | Site placement and candidate edges | method | DEFERRED | Own implementation planned. | none |
| delaunator | Delaunay triangulation | ISC | DEFERRED | "Worth it" in the report; not installed. | none |
| simplex-noise | Seeded noise | MIT | DEFERRED | Not installed. | none |
| poisson-disk-sampling, seedrandom, alea, pure-rand, rbush, gl-matrix, d3-delaunay | Misc. helpers | MIT / ISC | REJECTED | Hand-rolled equivalents are smaller. | none |
| three-mesh-bvh | Precise raycasts | MIT | DEFERRED | Optional; baked height grids are used instead. | none |
| three-bvh-csg | Runtime booleans | MIT | REJECTED | Booleans belong in Blender. | none |
| recast-navigation-js, navcat, three-pathfinding, yuka | Navmesh/agents | MIT | REJECTED | A shared flow field is far cheaper for 500+ chasers. | none |
| Flow field (Dial/bucket Dijkstra on a 1 m grid) | One shared path field to the player | method | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Per-enemy cost is one array read. | `src/sim/flowfield.ts` |
| Seeded PRNG streams (xmur3 hash + sfc32) | Deterministic named streams | public-domain algorithms | ADOPTED AS TECHNIQUE (re-implemented, no code copied) | Replaces seedrandom/alea. See attribution notes. | `src/core/rng.ts`, `src/vfx/core/rng.ts` |
| rapier.js, cannon-es, Jolt | Rigid-body physics | Apache-2.0 / MIT / MIT | REJECTED | No rigid-body physics needed. | none |

## 4. Blender pipeline

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| Blender 5.2.2 LTS (headless, `bpy`) | Procedural modelling, previews, GLB export | GPL (tool); output not covered | ADOPTED AS TECHNIQUE (tool used offline, nothing redistributed) | Not an npm package; run via `blender --background`. | `tools/blender/*.py`, `tools/blender/lib/aa_*.py` |
| Khronos glTF-Blender-IO | GLB exporter bundled in Blender | Apache-2.0 | ADOPTED AS TECHNIQUE (tool used offline) | `export_format="GLB"` call. | `tools/blender/lib/aa_common.py` |
| Blender bundled Geometry Nodes essentials | Scatter/array node groups | CC0 | REJECTED | Models are built with `bmesh` and modifiers in the scripts instead. | none |
| Extra Mesh Objects, A.N.T. Landscape | GPL add-ons | GPL | REJECTED | Not installed; recipes written in-house. | none |
| Infinigen | Procedural nature | BSD-3-Clause | REJECTED | Targets older Blender; reading only. | none |
| Poly Haven, ambientCG | CC0 PBR textures | CC0 | REJECTED | "Everything script-made" rule. | none |
| OpenVAT, three-vat | Vertex animation textures | GPL-3.0 / none listed | REJECTED | Enemies use rigid parts animated in the vertex shader. | none |
| @gltf-transform/cli | GLB optimise, meshopt, KTX2 | MIT | DEFERRED | Recommended as a dev tool; not installed (no `ktx` CLI). | none |
| meshoptimizer decoder | Compressed geometry | MIT | DEFERRED | Ships inside three; not wired (no `MeshoptDecoder` in `src/`). | none |
| Procedural PBR texture generator | Albedo/normal/ORM/height PNGs | original | ADOPTED AS TECHNIQUE (original code) | Node-only, uses `node:zlib` for PNG. | `tools/textures/gen.mjs`, `tools/textures/lib/*`, `tools/textures/sets/*` |

## 5. Engine and tooling

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| Hand-rolled struct-of-arrays entity store | Entities without objects | n/a | ADOPTED AS TECHNIQUE (original code) | No ECS library. | `src/sim/enemyStore.ts`, `src/sim/pickups.ts` |
| bitECS, miniplex, becsy | ECS libraries | MPL-2.0 / MIT / MIT | REJECTED | Hand-rolled arrays fit better. | none |
| Uniform spatial grid (counting sort) | Neighbour queries | method | ADOPTED AS TECHNIQUE (original code) | Separation, projectile hits, AoE. | `src/sim/spatial.ts` |
| Instanced enemy rendering (rigid parts + vertex-shader animation) | One draw per archetype | three built-ins | ADOPTED AS TECHNIQUE (original code) | Hundreds of enemies cheaply. | `src/render/enemies.ts` |
| InstancedMesh2, BatchedMesh | Instancing helpers | MIT | REJECTED | Not needed for enemies (instanced props/grass use three's `InstancedMesh`). | `src/render/props.ts`, `grass.ts` use core `InstancedMesh` |
| rbush, flatbush, detect-collisions | Spatial indexes | MIT / ISC | REJECTED | Uniform grid is enough. | none |
| TypeScript 7.0.2 | Type checker | Apache-2.0 (verified) | ADOPTED (dev) | Strict typing; in `devDependencies`. | `tsconfig.json`, `npm run typecheck` |
| Vite 8.4.2 | Bundler and dev server | MIT (verified) | ADOPTED (dev) | Static relative-path build. | `vite.config.ts` |
| Playwright 1.65.2 | Capture and QA automation | Apache-2.0 (verified) | ADOPTED (dev) | Real-GPU captures. | `tools/capture/capture.mjs` |
| tsx 4.23.15 | Run TypeScript in Node | MIT (verified) | ADOPTED (dev) | Runs `node:test` tests and the headless sim. | `package.json` scripts, `tests/*.test.ts`, `tools/sim/run.ts` |
| @types/three 0.187.0 | Type declarations | MIT (verified) | ADOPTED (dev) | Matches the pinned three. | type checking only |
| Vitest | Test runner | MIT | REJECTED | Report said ADOPT, but the repo uses `tsx --test` (`node:test`). | none |
| stats-gl, three-perf, lil-gui | Frame timing / tweak panel | MIT | DEFERRED | Not installed; `renderer.info` is a three built-in. | none |
| vite-plugin-glsl | `#include` in `.glsl` files | MIT | REJECTED | Shaders are TypeScript template strings. | none |
| idb-keyval, localStorage | Persistence | Apache-2.0 / n/a | DEFERRED | `src/core/save` is not present yet. | none |
| Preact, Solid, Svelte, Lit | UI frameworks | MIT / BSD-3 | REJECTED | Plain DOM + CSS. | `src/ui/dom.ts` is the hand-written helper |
| @pmndrs/uikit, three-mesh-ui | In-canvas UI | MIT-style / stale | REJECTED | Not needed. | none |
| three `EffectComposer` addons | see section 1 | MIT | REJECTED | see section 1 | none |

## 6. Audio

No `src/audio` directory and no `AudioContext` usage exists in `src/` or `tools/` today. The design decision is made;
the implementation is not.

| Name | What it does | Licence | Verdict | Reason | Used in |
|---|---|---|---|---|---|
| Web Audio API (native, synthesised SFX and adaptive music) | Sound without files | browser API | DEFERRED | Decided in `docs/TECHNICAL_DESIGN.md`; module not written. | none |
| Tone.js | Audio framework | MIT | REJECTED | Native Web Audio is enough; scheduling ideas only. | none |
| howler.js | Audio file playback | MIT | REJECTED | No audio files are used. | none |
| ZzFX / ZzFXM | Tiny synth | MIT | REJECTED | Prototype blips only; not installed. | none |
| jsfxr | sfxr port | Unlicense (repo), npm field empty | REJECTED | Unclear packaging licence. | none |
| Elementary Audio | DSP framework | MIT | REJECTED | Extra dependency for no gain. | none |

## 7. Reference games

`docs/research/reference_games.md` studies the designs of existing games (BALL x PIT and others) for mechanics only. No code,
art, audio, names, or text from those games is used; the research is design inspiration. Nothing from it appears in
`src/` or `public/`.

## 8. Attribution search results

A search of `src/`, `tools/`, `vite.config.ts` and `index.html` for "adapted from", "based on", "ported from", "inspired by",
"after the paper", ShaderToy, iquilezles, GPU Gems, Ashima, Gustavson, stegu, bridson, LightningStrike and similar found
**no comment that credits a specific third-party algorithm or source file.** The only relevant statement is in
`src/vfx/core/glsl.ts`: "original code; standard techniques only".

Honest caveats (not proven copying, but worth a human check before a public release):

- `aaHash` and `aaHash3` in `src/render/globals.ts` use the multiplier 0.1031, the same form as the widely circulated
  "hash without sine" shader hashes. Their origin is **unverified**; they may be independently written variations.
  If kept, credit the original author or replace the constants with a fresh hash.
- `src/core/rng.ts` uses an xmur3-style string hash and sfc32, both published public-domain algorithms. No copied text
  was checked against the originals (unverified).
- `src/vfx/core/lightning.ts` implements midpoint displacement, a generic technique; the research report named three's
  `LightningStrike.js` only as a reference.

## 9. Rules followed

- **No runtime CDN or network:** `index.html` contains no `http` references; a grep of `src/` and `index.html` for
  cdn / unpkg / jsdelivr / googleapis found nothing. Vite builds with `base: './'`. Capture tooling talks only to a local dev server.
- **No external AI asset services:** models come from Blender Python scripts, textures from the Node generator, audio is
  to be synthesised. Nothing was downloaded or generated by an outside service.
- **No paid assets:** no purchased packs, add-ons or libraries. The only shipped libraries are free (MIT, Zlib, CC0).
- **No third-party assets:** no CC0 downloads either (Kenney, Poly Haven and ambientCG were considered and rejected).
- **Concept image reference only:** `docs/reference/concept_dusk_ruins.webp` is mentioned only in `docs/ART_DIRECTION.md` and
  `docs/CURRENT_STATE.md`. A grep for `concept_dusk` and `reference/` in `src/`, `index.html` and `public/` returned no matches,
  and `public/` holds only `assets/models` and `assets/textures`.
- **New runtime dependency rule:** per `docs/TECHNICAL_DESIGN.md`, any new runtime dependency must be added to this file and
  to `THIRD_PARTY_NOTICES.md`.
