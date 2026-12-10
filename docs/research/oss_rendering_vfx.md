# Open-source rendering / VFX survey for Magica

Date: 2026-12-10. Scope: three.js + TypeScript + Vite, desktop browsers, 1080p60 on a mid-range GPU (dev: Radeon RX 6750 XT), hundreds of enemies, spell VFX as the top priority.

Project decision already taken (and confirmed by this survey): **three 0.187.0 `WebGLRenderer` + pmndrs `postprocessing` 6.39.6**, GLSL shaders.

## How to read this report

- **Verified today** means read from the npm registry, the GitHub API, a repo's raw `LICENSE` / `README` / `CHANGELOG` / `package.json`, or the three.js `r187` git tree on 2026-12-10.
- **Not verified** means it comes from prior knowledge and was not re-checked or benchmarked today. Those items are marked `(unverified)`.
- Nothing was installed and no frame-time benchmark was run. Every performance statement below is an expectation to be measured, not a result.
- Star counts are from the GitHub API today. Bundle sizes are bundlephobia's whole-package min / gzip figures (tree-shaking will reduce them).

---

## 1. three.js and the renderer choice

### Current state (verified)

| Item | Value |
|---|---|
| Latest stable | **r187** = npm `three@0.187.0`, published 2026-10-30. `@types/three@0.187.0` same day. r188 is in development (the migration guide already has a "187 → 188" section). |
| Repo | https://github.com/mrdoob/three.js — about 120.8k stars, MIT, pushed today |
| `WebGPURenderer` | Described in its own source docs as "the new alternative of `WebGLRenderer`"; tries a WebGPU backend, falls back to a WebGL 2 backend. Shaders are TSL node materials. `ShaderMaterial` / `onBeforeCompile` GLSL is not its model. |
| `WebGLRenderer` | Still shipped and still receiving features in r187: `FrustumArray` support, `setEffects()` (built-in post effects, requires a HalfFloat/Float output buffer), `setNodesHandler()` + `three/addons/tsl/WebGLNodesHandler.js` (run TSL node materials inside `WebGLRenderer`, with listed limitations: no MRT, no transmission, no VSM, no WebGPU post stack). |
| WebGPU in browsers (caniuse today) | About 88% global. Chrome/Edge 113+ on by default. Safari: iOS 26+ supported, macOS 26+ listed as partial. Firefox: not uniformly on by default across platforms. |

### API churn in the WebGPU/TSL path (verified from the migration guide, r180–r188)

Almost every release renames or removes something on the WebGPU side: `PostProcessing` → `RenderPipeline` (r183), `TiledLighting` removed in favour of `ClusteredLighting` (r185), `AnamorphicNode` removed (r185), `PCFSoftShadowMap` removed from `WebGPURenderer` (r186), `TRAAPassNode` → `TRAANode` (r179), light registration API changed (r187), TSL renames (`PI2` → `TWO_PI`, `label()` → `setName()`, `directionToColor()` → `packNormalToRGB()`).

Changes that touch the WebGL path we use:

- r182: `PCFSoftShadowMap` deprecated with `WebGLRenderer`; use `PCFShadowMap` (now soft).
- r183: `Clock` deprecated in favour of `Timer`; `Sky` lost legacy gamma correction.
- r186: `Sky` `up` uniform removed (+Y up assumed); `LightProbeGrid` renamed `LightProbeGridWebGL`.
- r187: PMREM is now cube-render-target based, `CubeUVReflectionMapping` and the `cube_uv_reflection_fragment` chunk were removed (this broke libraries that copied three's physical shader; three.quarks 0.18.0 has an explicit fix).
- r178: `MultiplyBlending` / `SubtractiveBlending` require `premultipliedAlpha = true` (matters for "dark" VFX).
- Upcoming r188: `LightProbe` deprecated and stops lighting scenes; `AmbientLight` / `HemisphereLight` gain specular; multi-bounce AO weakens `aoMap` on bright surfaces. Expect a re-tune of ambient lighting when upgrading.

### Recommendation: `WebGLRenderer`

Reasons, in order of weight:

1. The whole post/VFX ecosystem we want is WebGL-only: pmndrs `postprocessing` (README documents `WebGLRenderer` only), `n8ao` (README: "not yet compatible with WebGPU"), `troika-three-text` (patches materials), `three-good-godrays`, `meshline`, `three-custom-shader-material`.
2. GLSL has the largest reference corpus and a stable language. TSL changes names every release, which is a real cost when shaders are written by an AI worker whose knowledge lags.
3. WebGL 2 runs everywhere; no dual-backend test matrix.
4. What we give up: compute-shader particles, MRT-based selective bloom, `ClusteredLighting` (many real point lights). Sections 2, 3 and 5 give the WebGL substitutes.

Keep the door open: write VFX as data (parameters + shader modules) so a later TSL port is mechanical, and use the official TSL examples as technique references now.

### Official examples worth studying (all present in the r187 tree, verified)

Code is MIT. Textures under `examples/textures` are third-party with mixed licenses: do not ship them; generate our own noise and gradient textures.

| Topic | Example | Use for us |
|---|---|---|
| Tornado | `webgpu_tsl_vfx_tornado` | Twisted cylinders + scrolling noise + emissive/dark layers. Port to GLSL. |
| Flames | `webgpu_tsl_vfx_flames` | Mesh flame with gradient + noise erosion. Port to GLSL. |
| Linked particles | `webgpu_tsl_vfx_linkedparticles` | Ribbon/trail linking idea. |
| Volumetric fire | `webgpu_volume_fire`, `webgl_volume_cloud`, `webgl_volume_perlin` | Raymarching reference; too costly for bulk use. |
| GPGPU particles | `webgpu_compute_particles`, `webgpu_tsl_compute_attractors_particles` (WebGPU); `webgl_gpgpu_birds`, `webgl_gpgpu_protoplanet` (WebGL, `GPUComputationRenderer`) | The WebGL ones are directly usable for attractor swarms (gravity). |
| Soft particles | `webgpu_particles_soft` | Depth-fade formula. |
| Volumetric light | `webgpu_volume_lighting`, `webgl_postprocessing_godrays` | Light shafts. |
| Sky / water | `webgl_shaders_sky`, `webgl_shaders_ocean`, `webgl_gpgpu_water`; addons `Sky.js`, `Water.js`, `Water2.js` | Dusk sky base, flow-map water. |
| Instancing | `webgl_instancing_performance`, `webgl_instancing_dynamic`, `webgl_mesh_batch`, `webgl_batch_lod_bvh` | Enemy crowds, debris. |
| Shadows | `webgl_shadowmap_csm` (`three/addons/csm/CSM.js`), `webgl_shadowmap_pcss`, `webgl_shadow_contact` | See section 5. |
| Light probes | `webgl_lightprobes_sponza`, `webgl_lightprobes_complex` (`LightProbeGridWebGL`) | Dynamic objects in baked scenes. |
| Decals | `webgl_decals` (`DecalGeometry`) | Static decals only. |
| Selective bloom | `webgl_postprocessing_unreal_bloom_selective` | Shows the double-render approach we are avoiding. |

**Lightning addons are gone.** `LightningStrike.js` and `LightningStorm.js` exist at tag r152 and return 404 from r153 onward. They are not in r187. Sources still available under MIT: the r152 file (https://github.com/mrdoob/three.js/blob/r152/examples/jsm/geometries/LightningStrike.js) and `three-stdlib` (`src/geometries/LightningStrike.js`, `src/objects/LightningStorm.js`).

---

## 2. Particle / VFX engines

Target: about 50k particles, trails/ribbons, soft particles, texture sheets, mesh particles.

| Library | Repo | Stars | Latest (date) | License | three support | TS | Trails | Soft | Sheets | Mesh | Size min / gzip | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **three.quarks** | https://github.com/Alchemist0823/three.quarks | 1.45k | 0.18.0 (2026-11-17) | MIT | peer `>=0.182.0`, built against 0.187; WebGL + `three.quarks/webgpu` | Written in TS | Yes | Yes (WebGL needs a depth pre-pass + `setDepthTexture`) | Yes, with frame blending | Yes, lit | 161 kB / 39 kB | **ADOPT** |
| three-nebula | https://github.com/creativelifeform/three-nebula | 1.26k | 13.3.0 (2026-09-19) | MIT (`LICENSE.md`) | peer `>=0.122 <1`, tested on 0.185.1; optional `three-nebula/webgpu` | Types shipped | Not in README | Not in README | Sprites | Yes | 83 kB / 24 kB | REJECT |
| @newkrok/three-particles | https://github.com/NewKrok/three-particles | 48 | 3.0.0 (2026-04-25) | MIT | peer `^0.182.0` (for a 0.x version this excludes 0.187) | Types shipped | Yes (CPU only) | Yes | Yes | Yes | 79 kB / 24 kB | REJECT now, ADAPT ideas |
| wawa-vfx (`wawa-vfx-vanilla`) | https://github.com/wass08/wawa-vfx | 159 | 1.2.10 (2025-09-23) | MIT | peer `>=0.159` | Types shipped | No (stretch billboards only) | No | No (square/circular appearance) | Yes | 29 kB / 6.6 kB | ADAPT technique |
| quarks.nodes | same monorepo | — | 0.15.2 | MIT | Experimental node VFX with WebGPU compute | — | — | — | — | — | — | Ignore for now |

### Notes

**three.quarks (ADOPT).** The only candidate that covers every required feature on `WebGLRenderer`, is current with r187 (changelog: "Fix lit mesh particles on three.js r187+"), and has an editor (https://quarks.art/create), JSON effect loading, sub-emitters, force fields, orbital motion and a Unity Shuriken importer. 0.18.0 also moved all per-instance data into one interleaved buffer (changelog claims batch fill 1.1–2.7× faster).

Limits to plan around:

- Simulation is on the CPU in JavaScript, with 48–64 bytes uploaded per particle per frame. 50k live particles means roughly 3 MB of buffer upload per frame plus behaviour evaluation. Whether that fits a 16.6 ms frame next to hundreds of enemies is **not verified**; run the repo's `benchmark.html` and our own test before committing to a budget.
- Soft particles on WebGL need a scene depth texture. We need one anyway for distortion, water foam and decals, so share it.
- Licenses of the example textures and sample effect JSON in `packages/quarks.examples` were not checked. Do not ship them; author our own.

**Bulk particles: write our own stateless GPU layer (ADAPT from wawa-vfx).** For embers, sparks, dust, rain of shards and similar, use one `InstancedBufferGeometry` quad per effect family with per-instance spawn attributes (origin, velocity, birth time, lifetime, seed, size, colour) and compute position, size, colour and sheet frame in the vertex shader from `uTime - birth`. The CPU only writes a particle when it spawns (ring buffer), so 50k–200k particles cost almost no CPU. wawa-vfx is a small, readable MIT reference for this instanced-attribute design, and it exposes GLSL shader hooks. It lacks trails, soft particles and sprite sheets and has had no release for over a year, so use it as reference rather than dependency.

**Stateful swarms (gravity wells, homing motes):** `GPUComputationRenderer` from `three/addons/misc/` (WebGL FBO ping-pong) as in `webgl_gpgpu_protoplanet`.

**three-nebula (REJECT).** Maintained again and typed, but no trail/ribbon or soft-particle feature is documented, and its batched single-draw renderer is the WebGPU entry point. No advantage over three.quarks for us.

**@newkrok/three-particles (REJECT now).** Feature list is strong (instanced, trail, mesh, soft, WebGPU compute "50K-350K+"), but the peer range pins three 0.182.x, the GPU compute path needs `WebGPURenderer`, and it is a single-maintainer project with 48 stars.

---

## 3. Post-processing

| Library | Repo | Stars | Latest (date) | License | three support | TS | Verdict |
|---|---|---|---|---|---|---|---|
| **postprocessing** (pmndrs) | https://github.com/pmndrs/postprocessing | 3.05k | 6.39.6 (2026-11-01) | Zlib | peer `>=0.168.0 <0.188.0`; WebGL | Types shipped | **ADOPT** |
| postprocessing v7 | same | — | 7.0.0-beta.16 (2026-02-19) | Zlib | requires `>=0.179 <0.184` | — | Do not use (excludes r187) |
| **n8ao** | https://github.com/N8python/n8ao | 531 | 2.1.1 (2026-12-05) | Repo `LICENSE` is CC0-1.0; npm field says ISC (both permissive) | peer three `>=0.137`, postprocessing `>=6.30.0`; WebGL only | No types in package | ADOPT as optional quality tier |
| three-good-godrays | https://github.com/Ameobea/three-good-godrays | 240 | 0.12.2 (2026-11-05) | Zlib-style text in `LICENSE` (npm license field empty) | peer three `>=0.125 <0.188`, postprocessing `^6.33.4` | `.d.ts` shipped | Optional, for the hero sun shafts only |
| realism-effects | https://github.com/0beqz/realism-effects | 1.76k | 1.1.2 (2023-05-12); last push 2024-02 | MIT | peer three `>=0.148`, postprocessing `>=6.30.1` | No | REJECT (stale; SSGI/TRAA are beyond our frame budget anyway) |
| three.js `EffectComposer` addons | in three | — | r187 | MIT | WebGL | via @types/three | REJECT as the main pipeline; fine as reference |
| three.js TSL `RenderPipeline` | in three | — | r187 | MIT | `WebGPURenderer` only | — | Not applicable |
| `WebGLRenderer.setEffects()` | in three | — | r187 | MIT | WebGL | — | Watch; too new to build on |
| @takram/three-clouds / three-atmosphere | https://github.com/takram-design-engineering/three-geospatial | 1.81k | 0.7.6 / 0.19.1 (2026-05-06) | MIT | peers require React / R3F | Yes | REJECT for a vanilla project; technique reference |

### Why pmndrs `postprocessing`

`EffectPass` merges any set of effects into one full-screen shader, so bloom compositing, tone mapping, LUT, vignette and colour tweaks cost one pass instead of one pass each. It has the effects we need out of the box (bloom with mipmap blur, selective bloom, god rays, SMAA, LUT, tone mapping, depth of field, shock wave, chromatic aberration, outline) and a documented custom `Effect` API (https://github.com/pmndrs/postprocessing/wiki/Custom-Effects). Whole-package size is 327 kB min / 113 kB gzip.

### Recommended pipeline (selective bloom + screen-space distortion)

Setup: `new EffectComposer(renderer, { frameBufferType: HalfFloatType })`, renderer created with `antialias: false, stencil: false, depth: false`, `renderer.toneMapping = NoToneMapping` (all from the library README).

1. `RenderPass(scene, camera)` — HDR scene colour + depth.
2. **Distortion buffer** (custom): render only "distorter" objects (shockwave rings, heat-haze quads, black-hole lens discs, wind streaks) on a dedicated layer into a half-resolution RG half-float target, depth-tested against scene depth. They write a screen-space UV offset.
3. `EffectPass(DistortionEffect)` — a custom `Effect` using `mainUv(inout vec2 uv)` that adds the offset from the distortion buffer, optionally with per-channel offsets for chromatic fringing. One pass handles any number of simultaneous shockwaves, lenses and haze sources.
4. `EffectPass(BloomEffect { mipmapBlur: true, luminanceThreshold ≈ 1.0 }, optional GodRaysEffect)`.
5. `EffectPass(ToneMappingEffect, LUT3DEffect, VignetteEffect, SMAAEffect)` — exact ordering and whether SMAA should sit in its own final pass needs a visual check `(unverified)`.

**Selective bloom by HDR intensity, not by object selection.** With half-float buffers and a luminance threshold near 1.0, only materials that output colour above 1.0 bloom. VFX materials write HDR colour (`toneMapped = false`, colour multiplied by an intensity uniform); the environment stays below the threshold. This costs nothing extra. `SelectiveBloomEffect` works by object selection and extra rendering of the selection, which scales badly with hundreds of small VFX objects; keep it for special cases only `(cost comparison unverified)`.

**Why a distortion buffer instead of `ShockWaveEffect`.** The stock `ShockWaveEffect` models one wave per effect instance. A survivors-like will have many overlapping waves. The buffer approach also gives heat haze, gravitational lensing and water refraction from the same pass. Use `ShockWaveEffect`'s shader (Zlib) as the reference for the ring profile.

**AO.** Prefer baked AO on the static ruins. `N8AOPostPass` with `halfRes = true` is a "High" quality option; set `transparencyAware = false`, because the README states transparency support renders all transparent objects twice, which is the wrong trade for a particle-heavy game. n8ao is large (233 kB min / 107 kB gzip), so load it lazily.

---

## 4. Shader techniques and references

License rule of thumb: **Shadertoy shaders are CC BY-NC-SA 3.0 by default** unless the author states otherwise in the shader. That is non-commercial and share-alike, so never paste Shadertoy code; re-implement the idea, or use only shaders with an explicit permissive header. Blog tutorials usually do not license their snippets either: read for method, write our own code.

| Technique | Best open reference | License / status | Verdict |
|---|---|---|---|
| Stylized mesh fire / flames | three.js `webgpu_tsl_vfx_flames`; method write-up: https://simonschreibt.de/gat/stylized-vfx-in-rime/ | MIT (code); article is method only | ADAPT (port TSL → GLSL) |
| Volumetric fire | three.js `webgpu_volume_fire`; https://github.com/mattatz/THREE.Fire (169 stars, last push 2020) | MIT; THREE.Fire uses an old three API | ADAPT for one hero effect at most |
| Tornado / vortex mesh | three.js `webgpu_tsl_vfx_tornado` | MIT | ADAPT |
| Procedural lightning | three.js r152 `LightningStrike.js` / `three-stdlib` | MIT | ADAPT (see cookbook) |
| Black-hole lensing (post) | https://github.com/ebruneton/black_hole_shader (physically based) | BSD-3-Clause | ADAPT the idea; far more physical than we need |
| Black-hole lensing (ray traced) | https://github.com/oseiskar/black-hole | No LICENSE file found at repo root | Reference only, do not copy |
| Shockwave distortion | postprocessing `ShockWaveEffect` (https://github.com/pmndrs/postprocessing/blob/main/src/effects/ShockWaveEffect.js) | Zlib | ADAPT into the distortion buffer |
| Dissolve | https://tympanus.net/codrops/2025/02/17/implementing-a-dissolve-effect-with-shaders-and-particles-in-three-js/ | Tutorial; code license not checked | ADAPT method (noise threshold + emissive edge band + edge particles) |
| Stylized water, depth foam | https://roystan.net/articles/toon-water/ ; https://halisavakis.com/my-take-on-shaders-stylized-water-shader/ ; three.js `Water2.js` (flow map) | Tutorials (Unity) are method only; `Water2.js` MIT | ADAPT |
| Depth-based effects in general | https://www.cyanilux.com/tutorials/depth/ | Method | Read first |
| God rays, screen-space | postprocessing `GodRaysEffect`; GPU Gems 3 ch. 13 (https://developer.nvidia.com/gpugems/gpugems3/part-ii-light-and-shadows/chapter-13-volumetric-light-scattering-post-process) | Zlib | ADOPT |
| God rays, shadow-map raymarch | three-good-godrays; method: https://blog.maximeheckel.com/posts/shaping-light-volumetric-lighting-with-post-processing-and-raymarching/ | Zlib-style | Optional |
| Height / distance fog | https://iquilezles.org/articles/fog/ | Method | ADAPT via a `fog_fragment` chunk override |
| Sky + layered clouds | three.js `Sky.js`; method: https://blog.maximeheckel.com/posts/real-time-cloudscapes-with-volumetric-raymarching/ ; drei-vanilla `Cloud` | MIT; article method only | `Sky.js` ADOPT; clouds as 2–3 scrolling-noise shells (ADAPT); raymarched clouds REJECT on cost |
| Triplanar stone | Ben Golus, "Normal Mapping for a Triplanar Shader" (https://bgolus.medium.com/normal-mapping-for-a-triplanar-shader-10bf39dca05a) | Method | ADAPT |
| Crystal refraction, accurate | drei `MeshRefractionMaterial` (https://github.com/pmndrs/drei/blob/master/src/core/MeshRefractionMaterial.tsx); three-mesh-bvh `diamond` example; https://github.com/N8python/diamonds | MIT (all three) | ADAPT for a single hero crystal; BVH tracing per fragment is too costly for many shards `(unverified)` |
| Crystal refraction, cheap | https://blog.maximeheckel.com/posts/refraction-dispersion-and-other-shader-light-effects/ | Method | ADAPT: `refract()` into the env cubemap or scene-colour copy, 3 IOR samples for dispersion, fresnel rim |
| Trails / ribbons | `three.meshline` 2.0.0 (https://github.com/spite/THREE.MeshLine, 2.35k stars, 2026-10-13, MIT, three `>=0.155`, tested r186, has `advance()` for trails, no TS types); `meshline` 3.3.1 (https://github.com/pmndrs/meshline, 385 stars, 2024-06-03, MIT, typed, 13 kB / 3.7 kB, not confirmed on r187) | MIT | ADAPT: write a small typed ribbon class using the same screen-space expansion; particle trails come from three.quarks |
| Trails (other) | https://github.com/mkkellogg/TrailRendererJS | No LICENSE file found | REJECT |
| Magic-circle SDF | https://iquilezles.org/articles/distfunctions2d/ | Method; check the license header of any specific shader copied | ADAPT |
| Ground-projected decals | Method: https://www.ronja-tutorials.com/post/054-unlit-dynamic-decals/ ; three.js `DecalGeometry` | Method; MIT | ADAPT (depth-reconstructed box decals); on flat arena floors use plain quads with polygon offset |
| Fake glow / rim | https://github.com/ektogamat/fake-glow-material-threejs (138 stars) | MIT | ADAPT |
| GLSL noise | https://github.com/stegu/webgl-noise (Ashima / Gustavson) | MIT | ADOPT (copy with header); prefer baked tileable noise textures in hot fragment shaders |
| LYGIA shader library | https://github.com/patriciogonzalezvivo/lygia (3.57k stars) | **Prosperity (non-commercial) + Patron license** | REJECT unless the project buys a patron license |
| Extending lit materials with GLSL | `three-custom-shader-material` 6.4.0 (https://github.com/FarazzShaikh/THREE-CustomShaderMaterial, 1.38k stars, 2025-10-12, MIT, vanilla entry, React peers optional) | MIT | Optional; **test on r187 first** (r187 removed shader chunks, and its last release predates that) |
| Sprite textures | Kenney Particle Pack (https://kenney.nl/assets/particle-pack) | CC0 | ADOPT as placeholders / base shapes |

Vanilla ports of drei helpers: https://github.com/pmndrs/drei-vanilla (`@pmndrs/vanilla` 1.25.0, 624 stars, MIT, peer three `>=0.137`, last release 2025-09). It contains `MeshTransmissionMaterial`, `Caustics`, `Cloud`, `Sparkles`, `Trail`, `SpotLight` (volumetric cone), `MeshReflectorMaterial`. It does **not** contain `MeshRefractionMaterial`. Treat it as source to read and copy from (MIT), not as a pinned dependency, since it has not been confirmed on r187.

---

## 5. Shadows and lighting at scale

Constraints of forward `WebGLRenderer`: every active light adds per-fragment work to every lit material, and changing the number of lights or shadow-casters recompiles programs (a visible hitch). `ClusteredLighting` exists in r187 but only for `WebGPURenderer`.

| Need | Recommendation | Reference |
|---|---|---|
| Sun (dusk key light) shadow | One `DirectionalLight`, one 2048² shadow map, `PCFShadowMap` (soft since r182), shadow camera fitted to the gameplay area around the player and snapped to texels. | `webgl_shadowmap`, `webgl_shadowmap_pcss` |
| CSM | `three/addons/csm/CSM.js` works on WebGL, but each cascade re-renders casters and it patches materials, which conflicts with custom shaders. Use only if the camera ever shows a long view distance. | `webgl_shadowmap_csm` |
| Enemy shadows | Hundreds of skinned casters in the shadow pass is the most likely frame-time sink. Use instanced blob-shadow quads (or one instanced decal batch) for the horde; real shadows for the player, bosses and static ruins. | `webgl_shadow_contact` for the look |
| Static ruins | Bake lightmaps + AO in Blender (Cycles), export glTF with a second UV set, compress to KTX2. Re-check `aoMap` strength after any upgrade to r188. | three docs on `lightMap` / `aoMap` |
| Dynamic objects in baked light | `scene.environment` from a dusk HDRI plus a `HemisphereLight`. If position-dependent bounce is needed, `LightProbeGridWebGL` (r186+). Avoid `LightProbe` (deprecated in r188). | `webgl_lightprobes_sponza` |
| Spell flashes | A fixed pool of 4–8 shadowless `PointLight`s that always stay in the scene (intensity 0 when idle) so the light count never changes. Assign them to the brightest current events. | — |
| Everything else that "glows" | Fake it: additive radial-gradient ground quads/decals in HDR, emissive billboards, and bloom. This is what makes dozens of simultaneous spells affordable. | fake-glow-material (MIT) |
| Volumetric shafts | `GodRaysEffect` for the sun disc; optional three-good-godrays for one shadow-mapped light. | section 3 |

Crowd rendering (adjacent to this survey): core `InstancedMesh` / `BatchedMesh` first. `@three.ez/instanced-mesh` 0.3.16 (https://github.com/agargaro/instanced-mesh, 489 stars, MIT, peer three `>=0.159`, 1.0.0-beta.1 available) adds per-instance culling, sorting, LOD, per-instance uniforms and instanced skinning; evaluate it when the enemy renderer is designed. Vertex-animation textures baked in Blender are the usual way to animate hundreds of instanced enemies.

---

## 6. Text and UI

| Option | Details | Verdict |
|---|---|---|
| `troika-three-text` 0.54.0 | https://github.com/protectwise/troika (2.01k stars, 2026-11-25, MIT, peer three `>=0.125`, 129 kB / 47 kB). SDF text generated at runtime in a worker, outlines, any material. Exports `BatchedText` (verified in 0.54.0's index). No bundled `.d.ts` in the package. Default font loads Roboto from a CDN: self-host a font instead (for Korean, an OFL font such as Noto Sans KR or Pretendard) and call `preloadFont`. WebGL only. | ADOPT for in-world text (boss names, spell names, pickups) |
| Custom instanced digit atlas | One `InstancedMesh` of quads, one MSDF/bitmap atlas with digits and a few symbols, per-instance UV offset, colour, scale and birth time; motion and fade in the vertex shader. | **Use for damage numbers.** Hundreds of numbers per second become one draw call and bloom/depth behave like any other VFX. |
| DOM / canvas pooling | Crisp and easy to style, but no bloom or depth, and layout cost grows with count. | HUD, menus and all Korean UI text. Not for damage numbers at horde scale. |
| `@pmndrs/uikit` 1.0.78 | https://github.com/pmndrs/uikit (3.28k stars, MIT-style text in `LICENSE`, npm field "SEE LICENSE"). In-canvas flexbox UI. | Not needed |
| `three-mesh-ui` 6.5.4 | Last release 2023-03. | REJECT (stale) |

---

## Comparison table (summary)

| Area | Candidate | Version | License | Works with three 0.187 WebGL | Verdict |
|---|---|---|---|---|---|
| Core | three | 0.187.0 | MIT | — | ADOPT, `WebGLRenderer` |
| Particles | three.quarks | 0.18.0 | MIT | Yes (built against 0.187) | ADOPT |
| Particles | three-nebula | 13.3.0 | MIT | Peer range allows; tested 0.185.1 | REJECT |
| Particles | @newkrok/three-particles | 3.0.0 | MIT | Peer `^0.182.0` excludes it | REJECT now |
| Particles | wawa-vfx-vanilla | 1.2.10 | MIT | Peer allows; stale | ADAPT technique |
| Post | postprocessing | 6.39.6 | Zlib | Yes (peer `<0.188`) | ADOPT |
| Post | n8ao | 2.1.1 | CC0 / ISC | Peer allows | Optional |
| Post | three-good-godrays | 0.12.2 | Zlib-style | Yes (peer `<0.188`) | Optional |
| Post | realism-effects | 1.1.2 | MIT | Unmaintained | REJECT |
| Post | three `EffectComposer` | r187 | MIT | Yes | REJECT as main pipeline |
| Ribbons | three.meshline | 2.0.0 | MIT | Tested r186, untyped | ADAPT |
| Ribbons | meshline | 3.3.1 | MIT | Not confirmed | ADAPT / fallback |
| Materials | three-custom-shader-material | 6.4.0 | MIT | Not confirmed on r187 | Optional after a test |
| Helpers | @pmndrs/vanilla | 1.25.0 | MIT | Not confirmed | Read and copy |
| Shader lib | lygia | 1.4.1 | Prosperity / Patron | — | REJECT |
| Noise | stegu/webgl-noise | — | MIT | — | ADOPT (copy) |
| Text | troika-three-text | 0.54.0 | MIT | Peer allows | ADOPT |
| Crowds | @three.ez/instanced-mesh | 0.3.16 | MIT | Peer allows | Evaluate later |
| Build | vite-plugin-glsl | 1.6.4 | MIT | — | ADOPT (`#include` for `.glsl`) |

---

## Recommended stack

Pin exact versions (no `^`), because three and its add-ons break on minor releases.

Already in `package.json` (confirmed): `three@0.187.0`, `postprocessing@6.39.6`, `vite@8.4.2`, `typescript@7.0.2`.

Add now:

| Package | Version | Purpose |
|---|---|---|
| `@types/three` | `0.187.0` | Types matching the pinned three |
| `three.quarks` | `0.18.0` | Authored particle effects, trails, mesh particles, sprite sheets (brings `quarks.core@0.18.0`) |
| `troika-three-text` | `0.54.0` | In-world SDF text |
| `vite-plugin-glsl` | `1.6.4` | `.glsl` imports with `#include` |

Add when the feature is built (optional tier):

| Package | Version | Purpose |
|---|---|---|
| `n8ao` | `2.1.1` | Half-res AO for the High preset, lazily loaded |
| `three-good-godrays` | `0.12.2` | Shadow-mapped sun shafts through the ruins |
| `three-custom-shader-material` | `6.4.0` | Lit materials with custom GLSL, only after it passes a test on r187 |
| `lil-gui` | `0.21.0` | VFX tuning panel (dev only) |
| `stats-gl` | `4.2.3` | GPU/CPU frame timing (dev only) |

Write ourselves (small, typed, in-repo): stateless instanced GPU particle layer, ribbon/trail class, distortion buffer + `DistortionEffect`, ground decal/quad system, damage-number atlas renderer, height fog chunk, lightning generator.

Upgrade policy: stay on r187 until `postprocessing` and `three-good-godrays` raise their `<0.188` upper bounds, then upgrade all three together and re-tune ambient light and AO (r188 lighting changes).

---

## Technique cookbook (10 elements)

Shared building blocks used below: **HDR emissive + threshold bloom**, the **distortion buffer**, **soft particles** (shared depth texture), **ground quads/decals**, the **pooled point lights**, and tileable noise textures we generate ourselves.

### Fire (fire tornado, fireballs, burning ground)

1. **Mesh flame / tornado shell**: stacked twisted cylinders or teardrops, two scrolling noise layers, alpha erosion by height, colour from a gradient ramp in HDR. Reference: three.js [`webgpu_tsl_vfx_tornado`](https://threejs.org/examples/webgpu_tsl_vfx_tornado.html) and [`webgpu_tsl_vfx_flames`](https://threejs.org/examples/webgpu_tsl_vfx_flames.html) (MIT, port to GLSL); art method: [Stylized VFX in RiME](https://simonschreibt.de/gat/stylized-vfx-in-rime/).
2. **Particles**: three.quarks sprite-sheet flames and smoke (soft), plus the stateless GPU layer for embers. Reference: [three.quarks demo](https://demo.quarks.art/).
3. **Heat haze**: noise-scrolling quads written to the distortion buffer. Reference: [postprocessing custom effects](https://github.com/pmndrs/postprocessing/wiki/Custom-Effects).
4. **Light**: one pooled point light flicker plus an additive ground glow quad and a scorch decal.

### Water (waves, orbs, geysers)

1. **Surface / puddle shader**: depth-difference foam line, two scrolling normal layers, colour by depth. Reference: [Roystan toon water](https://roystan.net/articles/toon-water/) (method), three.js [`Water2.js`](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/objects/Water2.js) for flow maps (MIT).
2. **Water bodies in the air (orbs, whips)**: fresnel shell + refraction through the distortion buffer. Reference: [refraction and dispersion article](https://blog.maximeheckel.com/posts/refraction-dispersion-and-other-shader-light-effects/).
3. **Splashes**: three.quarks stretched billboards and mesh droplets; ripple rings as ground quads.
4. **Whips / streams**: ribbon with a scrolling flow texture. Reference: [three.meshline](https://github.com/spite/THREE.MeshLine) (MIT).

### Ice (crystals growing, frost nova)

1. **Crystal meshes**: instanced shards whose growth is driven in the vertex shader (scale along the axis plus a height clip), with a slight per-instance delay.
2. **Cheap refraction material**: `refract()` into the environment map with three IOR samples for dispersion, strong fresnel, HDR edge sparkle. Reference: [refraction and dispersion article](https://blog.maximeheckel.com/posts/refraction-dispersion-and-other-shader-light-effects/); for one hero crystal, drei [`MeshRefractionMaterial`](https://github.com/pmndrs/drei/blob/master/src/core/MeshRefractionMaterial.tsx) / [N8python/diamonds](https://github.com/N8python/diamonds) (MIT).
3. **Frost on the ground**: decal/quad with a radial erosion mask that spreads outward. Reference: [dynamic decals](https://www.ronja-tutorials.com/post/054-unlit-dynamic-decals/) (method).
4. **Particles**: cold mist (soft billboards) and glinting shards (mesh particles) in three.quarks.

### Lightning (chain lightning, strikes)

1. **Bolt geometry**: midpoint-displacement polyline regenerated every 50–80 ms, with 1–2 levels of branches, rendered as a camera-facing ribbon with a white-hot HDR core and coloured falloff. Reference: three.js r152 [`LightningStrike.js`](https://github.com/mrdoob/three.js/blob/r152/examples/jsm/geometries/LightningStrike.js) (MIT; also in three-stdlib) for the subdivision logic; [three.meshline](https://github.com/spite/THREE.MeshLine) for the ribbon expansion.
2. **Chain logic**: one bolt per hop between targets, with staggered start times of a few frames.
3. **Impact**: spark burst from the stateless GPU layer and a small ring in the distortion buffer.
4. **Flash**: pooled point light for 2–3 frames and a brief exposure bump; bloom does the rest.

### Poison (clouds, pools)

1. **Cloud volume**: many soft, slowly rotating sprite-sheet billboards with depth fade. Reference: three.quarks soft particles; three.js [`webgpu_particles_soft`](https://threejs.org/examples/webgpu_particles_soft.html) for the fade formula; drei-vanilla [`Cloud`](https://github.com/pmndrs/drei-vanilla) for billboard cloud layout.
2. **Ground pool**: quad/decal with scrolling noise, a bubbling mask and an emissive rim.
3. **Bubbles and drips**: mesh particles with a pop sub-emitter.
4. **Readability**: a clear rim-coloured boundary ring on the ground so the damaging area reads at a glance; a mild green tint via pooled light or ground glow.

### Wind (gusts, blades, cyclones)

1. **Vortex mesh**: the tornado shell with low opacity and a brighter edge. Reference: [`webgpu_tsl_vfx_tornado`](https://threejs.org/examples/webgpu_tsl_vfx_tornado.html).
2. **Streak ribbons**: curved ribbons with a scrolling alpha texture that taper at both ends. Reference: [three.meshline](https://github.com/spite/THREE.MeshLine).
3. **Refraction**: the same shapes written faintly into the distortion buffer so wind is visible over any background.
4. **Debris**: leaves and dust in the stateless GPU layer with a curl-like swirl computed in the vertex shader. Noise source: [stegu/webgl-noise](https://github.com/stegu/webgl-noise) (MIT).

### Earth (ground cracks, rock spikes, quakes)

1. **Cracks**: ground quad/decal with a crack mask revealed by an animated threshold, emissive inner glow and a parallax-offset dark interior. Reference: [dynamic decals](https://www.ronja-tutorials.com/post/054-unlit-dynamic-decals/); three.js [`webgl_decals`](https://threejs.org/examples/webgl_decals.html) for static decals.
2. **Rock spikes**: instanced meshes that rise with an overshoot curve, using a triplanar stone material. Reference: [Ben Golus triplanar normal mapping](https://bgolus.medium.com/normal-mapping-for-a-triplanar-shader-10bf39dca05a).
3. **Debris and dust**: three.quarks mesh particles for rocks, soft billboards for dust.
4. **Impact feel**: camera shake and a low, wide ring in the distortion buffer.

### Light (beams, prisms, holy bursts)

1. **Beam mesh**: cylinder or crossed quads with fresnel edge falloff, scrolling noise along the length and an HDR core.
2. **Refraction / prism split**: one beam entering a crystal and several spectrally tinted ribbons leaving it; dispersion look from the [refraction and dispersion article](https://blog.maximeheckel.com/posts/refraction-dispersion-and-other-shader-light-effects/).
3. **Shafts**: [`GodRaysEffect`](https://github.com/pmndrs/postprocessing/blob/main/src/effects/GodRaysEffect.js) from a bright source mesh; method: [GPU Gems 3 ch. 13](https://developer.nvidia.com/gpugems/gpugems3/part-ii-light-and-shadows/chapter-13-volumetric-light-scattering-post-process); volumetric cones from drei-vanilla `SpotLight`.
4. **Sparkle**: star-shaped additive sprites and dust motes; three.js `Lensflare` addon for a single hero flare.

### Dark (void bolts, curses, shadow tendrils)

1. **Dissolve / erosion**: noise-threshold dissolve with a thin HDR purple edge on enemies and projectiles. Reference: [Codrops dissolve tutorial](https://tympanus.net/codrops/2025/02/17/implementing-a-dissolve-effect-with-shaders-and-particles-in-three-js/) (method).
2. **Light-absorbing particles**: normal-blended dark smoke and premultiplied subtractive/multiply sprites (note the r178 `premultipliedAlpha` requirement), outlined by a bright rim so they stay readable at dusk. Rim reference: [fake-glow-material](https://github.com/ektogamat/fake-glow-material-threejs) (MIT).
3. **Tendrils**: ribbons with a noise-displaced path and an eroded alpha edge.
4. **Screen response**: a short local desaturation/vignette pulse via `HueSaturationEffect` / `VignetteEffect` uniforms.

### Gravity (black hole, singularity, implosion)

1. **Lensing**: a lens disc written to the distortion buffer that pulls UVs toward the centre with strength falling off with distance, plus chromatic fringing near the rim, and an opaque black sphere for the horizon. Reference for the physics and look: [ebruneton/black_hole_shader](https://github.com/ebruneton/black_hole_shader) (BSD-3); effect plumbing: [postprocessing custom effects](https://github.com/pmndrs/postprocessing/wiki/Custom-Effects).
2. **Accretion disc**: flat ring mesh in polar coordinates with swirling noise and an HDR inner edge.
3. **Infalling matter**: spiral particles using three.quarks orbital/force behaviours, or `GPUComputationRenderer` attractors for a dense swarm. Reference: three.js [`webgl_gpgpu_protoplanet`](https://threejs.org/examples/webgl_gpgpu_protoplanet.html).
4. **Collapse**: an expanding ring in the distortion buffer (profile from [`ShockWaveEffect`](https://github.com/pmndrs/postprocessing/blob/main/src/effects/ShockWaveEffect.js), Zlib) and a one-frame flash.

### Shared: magic circles

Quad on the ground with layered polar-coordinate SDF rings, polygons and tick marks rotating at different speeds, with rune glyphs from a small atlas; additive HDR. Reference: [iq 2D distance functions](https://iquilezles.org/articles/distfunctions2d/).

---

## Top risks and open questions

1. **CPU particle ceiling.** three.quarks simulates on the CPU. The 50k target is unmeasured; the plan depends on the stateless GPU layer carrying bulk counts. Benchmark early with enemies on screen.
2. **Overdraw, not particle count, is the likely GPU limit** at 1080p with stacked additive/soft particles and a half-float pipeline. Budget per-effect screen coverage and consider rendering large soft particles at half resolution.
3. **Version lock.** `postprocessing` and `three-good-godrays` cap three at `<0.188`; r188 changes ambient lighting and deprecates `LightProbe`. Upgrades must be deliberate and joint.
4. **Dynamic lights on forward WebGL.** Without clustered lighting, real lights must stay in a small fixed pool; changing light counts causes shader recompiles and hitches.
5. **Shader compile stalls.** Many unique VFX materials compile on first use. Pre-warm with `renderer.compileAsync()` during loading.
6. **License traps.** Shadertoy (CC BY-NC-SA by default), LYGIA (non-commercial unless patron), repos with no LICENSE file (TrailRendererJS, oseiskar/black-hole, goodGodRays), and third-party textures in three.js and three.quarks examples.
7. **Unconfirmed on r187:** `three-custom-shader-material` 6.4.0, `meshline` 3.3.1, `@pmndrs/vanilla` 1.25.0. Test before relying on any of them.
8. **Typing gaps.** `troika-three-text`, `n8ao` and `three.meshline` ship no bundled `.d.ts`; a small local declaration file may be needed.
9. **Pipeline details to validate visually:** effect ordering for SMAA versus tone mapping, and whether distortion should run before or after bloom.
