# Procedural world generation + Blender 5.2 headless asset pipeline — research report

Project: 3D magic survivors-like roguelite, desktop browsers, Three.js + TypeScript + Vite.
World: "The Shattered Sanctuary" (floating islands, temple ruins, plazas, bridges, canyons, crystal fields at dusk), re-assembled every run from script-authored Blender modules.
Date: 2026-12-10. Target DCC: Blender 5.2 LTS, headless, Python only, GLB out.

## 0. How to read this report (evidence levels)

| Tag | Meaning |
|---|---|
| **[V]** | Verified today by running a probe script in the locally installed **Blender 5.2.2 LTS** (`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`, Python 3.13.13, Windows 11, Radeon RX 6750 XT) with `--background --factory-startup`. Probes wrote only to a temp dir. |
| **[W]** | Confirmed on the web today (GitHub API numbers as of 2026-12-10, three.js `GLTFLoader.js` on the `dev` branch, release pages). |
| **[K]** | Established knowledge, not re-fetched today. Web search hit a usage limit part-way through, and `developer.blender.org` / `docs.blender.org` returned HTTP 403 to the fetcher, so the Blender section leans on local probes instead of release-note text. |
| **[E]** | Engineering estimate. Must be measured in the project before it is relied on. |

Things I could not confirm are listed in section F.

---

## A. Procedural level generation

### A.1 What the map has to satisfy

- 250–400 m across, top-down / high third-person camera, hundreds of enemies converging on the player.
- Runs must differ in layout, elevation, chokepoints, landmarks, seal-device / altar / chest locations, and spawn zones.
- Visual quality comes from authored modules, so the generator decides *where things go*, not *what they look like*.
- Survivors-like combat needs wide kiting space and loops. A dead end with 300 enemies behind the player is a generation bug, not a design feature.

### A.2 Approaches compared

| Approach | What it gives | Problems for this game | Verdict |
|---|---|---|---|
| **Graph-first + socket assembly** (nodes = plazas / temples / crystal fields, edges = bridges / stairs / corridors) | Direct control of topology: loops, dead ends, distances between objectives, landmark placement. Validation is cheap at graph level before any geometry is placed. | Needs a geometric realisation step (snap nodes to modules, fit connectors). | **Use as the backbone.** |
| **Wave Function Collapse** (tile adjacency constraints) | Locally coherent detail from a small rule set. | See A.3. No global guarantees, contradictions, heavy adjacency authoring, hard to steer gameplay metrics. | Not for macro layout. Optional later for micro dressing only. |
| **Poisson-disk + Delaunay / Voronoi** | Evenly spread, non-overlapping island sites; Delaunay gives a natural "who could be bridged to whom" candidate edge set. | By itself has no gameplay structure. | **Use as the site + candidate-edge generator feeding the graph.** |
| **Heightfield terrain** (noise → mesh) | Continuous elevation, cheap variety. | Looks generic; conflicts with authored-module quality; floating islands are not a heightfield. | Do not use for visuals. **Use a composite heightfield only as the logic layer** (walkability, height sampling, occlusion). |
| **Structural pattern presets** | Runs feel different at first glance (hub plaza vs archipelago vs canyons). | Needs per-pattern parameters and masks. | **Use as the top-level variety driver.** |

### A.3 WFC failure modes (why it is not the backbone)

1. **Contradictions.** Propagation can reach a cell with no legal tile. Needs backtracking or restart; restart rates grow quickly with grid size and tile-set constraints [K].
2. **No global structure.** WFC only enforces local adjacency. Connectivity, loop count, "seal devices at least 60 m apart" need extra global constraints (path constraints as in DeBroglie / Tessera) which raise the contradiction rate [K].
3. **Authoring cost.** Every module needs adjacency data per face and per height level. With elevation and 90° rotations, a 30-module set means hundreds of pair rules to keep correct.
4. **Homogeneity.** Output is statistically uniform; no landmarks or pacing unless seeded by hand.
5. **Metrics are indirect.** Combat space and chokepoint width cannot be set, only checked afterwards.
6. **Determinism traps.** Lowest-entropy cell selection with ties must use a stable, explicit tie-break; float entropy sums accumulate differently if iteration order changes.

If WFC is ever added, restrict it to a small bounded job (dressing an 8×8 cell ruin footprint), pre-collapse the border, cap attempts, and fall back to plain weighted scatter on failure.

### A.4 Structural patterns

Each pattern is a parameter preset plus a site-density mask. One primary pattern covers about 65% of the domain, one secondary covers the rest (split by a straight line through the map centre at a seeded angle taken from a fixed table).

| Pattern | Sites | Graph shape | Elevation | Signature |
|---|---|---|---|---|
| Central Plaza | 1 XL hub + 5–7 medium around at 80–120 m | hub-and-spoke plus outer ring | hub low, rim +2..+6 m | big open fights in the middle |
| Split Islands | 10–14 small/medium | MST + 35% extra edges | high variance, many stairs | bridge hopping, many loops |
| Canyon Corridors | 2–3 long mesas + corridor floors | parallel lanes with cross links | lanes low, rims +4..+8 m | long sight lines, wide lanes |
| Open Plain | 1–2 giant composite islands | few edges, internal ruin clusters | nearly flat | maximum kiting space |
| Crystal-Dense | 60%+ crystal-field nodes | MST + 25% extra edges | mild | soft obstacles, glowing landmarks |

### A.5 Recommended algorithm (summary)

"Pattern-templated graph-first layout, grid-snapped socket assembly, composite-grid validation, staged repair." The full numbered version with data structures is in section G.1. The logic in brief:

1. Seed → independent PRNG streams.
2. Choose pattern(s) → density mask.
3. Variable-radius Poisson-disk sites inside the mask.
4. Delaunay → candidate edges → MST + loop edges → graph.
5. Assign roles (start, seals, altar, chests, landmark, crystal fields, spawn zones) from graph metrics.
6. Assign elevation levels with per-edge step limits.
7. Realise: snap nodes to the 4 m module grid, pick island modules, fit connectors between docks.
8. Composite per-module baked grids into world grids (walk, height, occluder).
9. Validate. Repair locally, then re-roll a stage, then re-roll everything, then fall back to a known-good seed.
10. Place props and POIs on validated free cells; emit a `WorldPlan`.

The generator is pure TypeScript with no three.js import. It reads only a module manifest (JSON) and produces a `WorldPlan` (JSON). A separate builder turns the plan into instanced meshes. This lets the generator run in Node for bulk seed testing.

### A.6 Validation rules

All rules run on the composite grids (1 m cells) or on the graph. Numbers are starting values [E] to tune.

| # | Rule | Method | Threshold |
|---|---|---|---|
| V1 | Reachability | 8-neighbour flood fill from the start cell; a step is legal if `|Δh| ≤ 0.6 m` or the cell is a stair/ramp cell | 100% of POIs and spawn anchors reached; ≥ 97% of walkable cells reached; unreached pockets are re-marked non-walkable |
| V2 | Clearance | Integer chamfer distance transform (3–4 weights) on the walk mask | bridges and corridors: clearance ≥ 2.5 m (5 m clear width); stairs ≥ 3 m |
| V3 | Minimum combat space | Clearance map + connected area | each combat node contains a disc of radius ≥ 9 m and ≥ 250 m² with clearance ≥ 2 m; total walkable area within 18,000–45,000 m² |
| V4 | No forced chokepoints | Graph: Tarjan bridge-finding. Grid: second flood fill using only cells with clearance ≥ 2.5 m | start, all seals and the altar lie in one 2-edge-connected component; dead ends allowed only for chest nodes one hop deep; the "wide agent" fill still connects all mandatory POIs |
| V5 | Camera occlusion | For each walkable cell, march toward the camera in the grid (fixed camera yaw) and test `occluderTop − groundH > distance · tan(pitch)` | ≤ 8% of walkable cells occluded; no connected occluded patch > 40 m²; 0 occluded cells within 6 m of a POI |
| V6 | Elevation sanity | Per-edge check | ramp/stair slope ≤ 30°; total height range ≤ 24 m |
| V7 | POI spacing | Path distance from the flow-field BFS | seals pairwise ≥ 60 m; start→nearest seal ≥ 40 m; chest ≥ 20 m from start; every walkable cell has a spawn anchor at 30–60 m path distance |
| V8 | Single walkable layer | During compositing | no world cell receives two walkable heights (no bridge over a walkway); arches may span walkable cells because their tops are not walkable |
| V9 | Budgets | Sum from manifest | static triangles, instance count, unique materials within the budgets in G.3 |

V5 only limits the damage. Runtime still needs occluder fading (dither or alpha) for tall modules between camera and player.

### A.7 Repair and regeneration

Order of escalation, all deterministic:

1. **Local repair** (no re-roll): add a connector between the nearest free docks of two disconnected components; swap a narrow connector for the wide variant; delete or swap an occluding prop; move a POI to the next candidate cell; fill unreachable pockets.
2. **Stage re-roll**: re-run one stage with sub-seed `hash(seed, stageName, attempt)`. Later stages re-run; earlier stages are untouched.
3. **Full re-roll**: `attempt += 1`, all streams derive from `(seed, attempt)`.
4. **Fallback**: after 8 attempts load a seed from a shipped list of pre-validated seeds for that pattern. The player never sees a failure.

`(seed, attempt)` is part of the run record, so a replay or shared seed reproduces the same map. Props are placed after validation, and never on "keep-clear" cells (a 3 m wide band along shortest paths between mandatory POIs), so props cannot invalidate a validated layout.

Offline gate: run 10,000 seeds per pattern in Node, record first-attempt pass rate, attempts histogram, and metric distributions. Suggested CI thresholds [E]: first-attempt pass ≥ 90%, fallback use ≤ 0.1%.

### A.8 Seeded PRNG and cross-browser determinism

**Generator.** `sfc32` seeded from a string by `cyrb128` (or `xmur3`). Both are a few lines, public domain (bryc/code), use only 32-bit integer operations, and need no dependency [K]. `xoshiro128**` is equally good. `mulberry32` is acceptable for throwaway cosmetic use but has a 2^32 period and a 32-bit state. `Math.random` cannot be seeded.

```ts
export function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0, k; i < str.length; i++) {
    k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function sfc32(a: number, b: number, c: number, d: number) {
  const next = (): number => {            // returns uint32
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 15; i++) next();    // warm-up
  return next;
}

export const makeStream = (seed: string, name: string, attempt = 0) =>
  sfc32(...cyrb128(`${seed}|${attempt}|${name}`));
```

**Streams.** One stream per subsystem, derived by name: `pattern`, `sites`, `graph`, `roles`, `elevation`, `modules`, `connectors`, `props`, `loot`, `spawns`. Per-node sub-streams for local content: `props|node:7`. Adding a draw in one subsystem then cannot shift another. Runtime randomness (combat rolls, VFX jitter) uses separate generators that never touch world streams.

**Rules that keep output identical across Chromium, Firefox and WebKit:**

1. `+ − × ÷` and `Math.sqrt` are exactly rounded by IEEE-754 and are safe. `Math.sin`, `cos`, `tan`, `atan2`, `exp`, `log`, `pow`, `hypot` are implementation-defined in the last bits and differ between engines. Do not use them in generation. This also rules out the classic `fract(sin(x) * 43758.5453)` hash.
2. Rotations: use only multiples of 90° (integer swaps and sign flips). If more angles are needed later, use a hard-coded table of `[cos, sin]` literals.
3. Do integer work where possible: grid coordinates, heights in centimetres, weights as integers. Compare distances squared.
4. Random integers come straight from the uint32 (`next() % n` or multiply-shift); floats only as `next() / 4294967296`.
5. `Array.prototype.sort` is stable since ES2019, but comparators must be total and consistent. Always tie-break on a unique integer id. Never return a boolean from a comparator.
6. Iterate arrays, or `Map`/`Set` (insertion order). Avoid iterating plain objects whose keys can look like integers (they are visited in numeric order, not insertion order).
7. No time budgets inside generation ("stop after 5 ms"). Use iteration caps.
8. No random draws inside async callbacks, loaders, or anything ordered by network or frame timing.
9. Shuffle with your own Fisher–Yates on the stream.
10. Normalise the seed string before hashing (trim, NFC, upper-case).
11. Stamp `genVersion` into the run record. Any change to generator code or to the module manifest changes the mapping from seed to world.
12. Library check: `simplex-noise` builds its permutation table from the random function you pass and then uses only arithmetic; `delaunator` uses robust orientation predicates and arithmetic. Both are deterministic for identical input [K]. Feed them integer or grid-snapped coordinates.
13. Test: a golden file of `hash(WorldPlan)` for about 200 seeds, run under Playwright in all three engines and in Node.

---

## B. Navigation and collision for 500–1000 enemies

### B.1 Options

| Option | Fit for "everyone chases one player" | Cost | Verdict |
|---|---|---|---|
| **Flow field / Dijkstra map on a 2.5D grid** | Ideal. One shared field serves every agent; per-agent cost is one array lookup. | One BFS/Dijkstra over walkable cells per player cell change. | **Recommended.** |
| Navmesh + crowd (recast-navigation-js, WASM Detour crowd) | Built for individual goals and multi-level geometry. | Per-agent corridor and local avoidance, JS↔WASM calls, navmesh build per generated map, extra wasm payload. Practical crowd sizes are in the low hundreds [K]. | Not for the horde. |
| navcat (pure JS successor by the same author) [W] | Same model without the interop cost. | Still per-agent path state. | Same verdict; keep in mind for a future boss with real pathing. |
| three-pathfinding (A* on a prebuilt navmesh) | No crowd, no avoidance; one A* per agent per repath. | Scales badly at 500+. | No. |
| Steering only (seek + separation + obstacle avoidance) | Fails on concave layouts, gaps between islands, canyon walls. | Cheap. | Only as the local layer on top of the flow field, and for flying enemies. |

### B.2 Recommended design

**Grids** (world, 1 m cells, typed arrays, built once per run by compositing module grids):

- `walk: Uint8Array` (0 void, 1 walkable, 2 solid, 3 stair/ramp)
- `height: Float32Array` (deck height in metres)
- `clear: Uint8Array` (clearance in 0.25 m units, from the distance transform)
- `occl: Uint8Array` (tallest occluder above deck, 0.25 m units)

A 400 × 400 m map is 160,000 cells. Rule V8 guarantees one walkable height per cell, which is what makes a 2.5D grid valid.

**Field.** `dist: Uint16Array` = path distance to the player, Dijkstra with 8 neighbours and integer costs 10/14 (Dial's bucket queue, or plain BFS with a ring buffer if 4-neighbour is acceptable), no diagonal corner cutting, optional extra cost for low-clearance cells so enemies spread across wide routes. Agents read the direction as the downhill neighbour, or better the gradient from bilinear sampling of `dist` for smooth movement.

- Recompute only when the player enters a new cell, at most about 8 times per second. Expected cost for 160k cells is a few milliseconds [E]; if it shows in profiles, time-slice it, limit it to a radius around the player, or move it to a Worker and swap buffers.
- Large enemies (radius > 1 m): a second field over cells with `clear ≥ radius`, computed only while such enemies are alive.
- Other targets (seal device defence waves): one cached static field per target.
- Flying enemies ignore the field: seek + separation.

**Agents.** Structure-of-arrays in typed arrays (`x, z, vx, vz, radius, type, state`), no per-agent objects, no allocation in the loop.

- Separation: uniform spatial hash with 2 m buckets rebuilt each frame by counting sort; each agent checks its own and adjacent buckets with a neighbour cap (for example 6). Stagger: half the agents update separation each frame.
- World collision: move on X then Z; reject a component if the target cell is not walkable for that radius (slide along walls). No physics engine.
- Height: `y = bilinear(height, x, z)`. No raycasts for ground contact.
- Line of sight for ranged enemies: grid DDA against `occl`.
- Far agents (off screen, > 60 m): update at half or third rate.

At 1000 agents this is roughly 1000 field lookups, a few thousand neighbour tests, and 2000 grid reads per frame, which is far inside a 60 fps budget on desktop [E]. The real limit is rendering: draw enemies as `InstancedMesh` per enemy type with rigid-part or vertex-animation-texture animation, not as 1000 `SkinnedMesh` objects.

### B.3 Height sampling: baked grids vs BVH raycasts

| | Baked per-module grids, composited | three-mesh-bvh raycasts at runtime |
|---|---|---|
| Cost per query | array read | BVH traversal (fast, but orders of magnitude slower than an array read) |
| Available to the generator and to Node tests | yes | no (needs geometry loaded) |
| Precision | 1 m cells, bilinear | exact triangle |
| Use | agents, validation, spawn placement, player ground height | precise picks: mouse-to-ground aim on stairs, camera-occlusion fade tests, projectile vs ornate geometry if the grid is too coarse |

Bake the grids in Blender per module (`mathutils.bvhtree.BVHTree.FromObject` + downward `ray_cast` at 0.5 m spacing, reduced to 1 m cells; `BVHTree` API present in 5.2 [V]) and store them in the module manifest. Add three-mesh-bvh only when a precise query is actually needed.

---

## C. Open-source libraries

Stars and last push from the GitHub API on 2026-12-10 [W].

| Library | Repo | Stars | Last push | License | Verdict |
|---|---|---|---|---|---|
| three.js | https://github.com/mrdoob/three.js | ~120.8k | 2026-12-10 | MIT | Required. |
| three-mesh-bvh | https://github.com/gkjohnson/three-mesh-bvh | ~3.6k | 2026-12-09 | MIT | **Worth it, but optional.** Add when precise raycasts are needed (B.3). |
| three-bvh-csg | https://github.com/gkjohnson/three-bvh-csg | ~970 | 2026-11-24 | MIT | Skip. Booleans belong in Blender at authoring time. |
| recast-navigation-js | https://github.com/isaac-mason/recast-navigation-js | ~450 | 2026-10-30 | MIT | Skip for the horde (B.1). |
| navcat | https://github.com/isaac-mason/navcat | ~310 | 2026-12-02 | MIT | Skip now; candidate if individual pathing is ever needed. |
| three-pathfinding | https://github.com/donmccurdy/three-pathfinding | ~1.4k | 2026-10-06 | MIT | Skip. |
| yuka | https://github.com/Mugen87/yuka | ~1.5k | 2026-12-03 | MIT | Skip. Object-per-agent design does not fit 1000 agents. |
| simplex-noise | https://github.com/jwagner/simplex-noise.js | ~1.9k | 2024-07-26 | MIT | **Worth it.** Tiny, accepts a custom PRNG. Stable, so the old last-push date is not a concern. |
| delaunator | https://github.com/mapbox/delaunator | ~2.7k | 2026-10-31 | ISC | **Worth it.** Candidate edges for the graph. |
| d3-delaunay | https://github.com/d3/d3-delaunay | ~670 | 2026-11-04 | ISC | Skip unless Voronoi cell polygons are needed; it wraps delaunator. |
| poisson-disk-sampling | https://github.com/kchapelier/poisson-disk-sampling | ~255 | 2022-10-10 | MIT | Skip. Bridson's algorithm is about 60 lines; own code keeps integer/grid control for determinism. |
| seedrandom | https://github.com/davidbau/seedrandom | ~2.1k | 2024-04-25 | MIT per package metadata [K]; GitHub API reports no detected license | Skip. Hand-rolled sfc32 is smaller and faster. |
| alea (node-alea) | https://github.com/coverslide/node-alea | ~100 | 2022-03-09 | MIT | Skip. |
| pure-rand | https://github.com/dubzzz/pure-rand | ~120 | 2026-12-10 | MIT | Skip at runtime. Fine for property-based tests (it is what fast-check uses). |
| rbush | https://github.com/mourner/rbush | ~2.8k | 2026-11-26 | MIT | Skip. Dynamic R-tree not needed; agents use a uniform hash. |
| flatbush | https://github.com/mourner/flatbush | ~1.6k | 2026-12-03 | ISC | Optional. Static prop/occluder queries; a uniform grid also works. |
| gl-matrix | https://github.com/toji/gl-matrix | ~5.7k | 2026-07-13 | MIT | Skip. three.js math plus typed arrays is enough. |
| glTF-Transform | https://github.com/donmccurdy/glTF-Transform | ~2.1k | 2026-12-10 | MIT | **Worth it (build-time dev dependency).** Texture resize/KTX2, dedup, prune, inspect. |
| meshoptimizer | https://github.com/zeux/meshoptimizer | ~9.4k | 2026-12-08 | MIT | Used indirectly (decoder ships in three.js examples; encoder inside Blender's exporter and glTF-Transform). |
| glTF-Blender-IO | https://github.com/KhronosGroup/glTF-Blender-IO | ~1.7k | 2026-12-10 | Apache-2.0 | Bundled in Blender (`io_scene_gltf2`, reports "Khronos glTF Blender I/O v5.2.40") [V]. |
| DeBroglie (C# WFC, reference) | https://github.com/BorisTheBrave/DeBroglie | ~540 | 2025-12-21 | MIT | Reading material for WFC constraints only. |
| rapier.js | https://github.com/dimforge/rapier.js | ~700 | 2026-07-12 | Apache-2.0 | Skip. No rigid-body physics needed. |

**Minimal set.** Runtime: `three`, `delaunator`, `simplex-noise`; later `three-mesh-bvh` if needed. Build-time: `@gltf-transform/cli`. Everything else (PRNG, Poisson-disk, flood fill, distance transform, flow field, spatial hash) is short, deterministic, project-owned code.

---

## D. Blender 5.2 headless Python pipeline

### D.1 Running scripts robustly

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" `
  --background --factory-startup --python-exit-code 1 `
  --python tools\blender\build_asset.py -- --asset pillar_intact_a --out assets\build --seed 1234
```

- `--factory-startup` ignores user preferences and third-party add-ons, so every machine behaves the same. The glTF exporter and Cycles are still enabled under factory settings [V].
- `--python-exit-code 1` makes an uncaught Python exception produce a non-zero process exit. Without it Blender exits 0 after a script error. It must come before `--python` (arguments are processed in order) [V: flag accepted; exit 0 on success].
- Script arguments go after `--`: `argv = sys.argv[sys.argv.index("--") + 1:]`, then `argparse` [V].
- First line of work: `bpy.ops.wm.read_factory_settings(use_empty=True)` for an empty scene [V].
- Prefer the data API (`bpy.data`, `bmesh`, `obj.modifiers.new`) over `bpy.ops`. Operators need context (active object, selection, mode). Where operators are unavoidable (`uv.smart_project`, `object.bake`, `export_scene.gltf`, `render.render`), set `view_layer.objects.active` and selection explicitly right before the call.
- Apply modifiers without operators: `bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))` [V].
- One asset per process. Start-up plus a small build is a few seconds; a full probe (6 bakes at 512², 6 GLB exports, 3 renders) took about 20 s wall time here [V]. Processes can run in parallel.
- Determinism: `rng = random.Random(seed)`; never the global `random`; set every modifier/texture seed explicitly.
- Each run writes `<asset>.report.json` (triangle count, bounds, socket list, texture sizes, warnings, timings). The calling agent checks exit code **and** report presence **and** output file sizes, because some exporter problems are only logged as warnings.
- Cycles GPU in background: preferences are reset by `--factory-startup`, so enable devices in the script. On this PC: `prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "HIP"; prefs.refresh_devices(); [setattr(d, "use", True) for d in prefs.devices]; scene.cycles.device = "GPU"` [V]. For small bakes the GPU was not faster (512² AO, 64 samples: CPU 2.06 s, GPU 2.47 s) [V]. Use CPU for bakes up to 1024² and keep the pipeline hardware-independent.

### D.2 API changes that break 4.x-era scripts (state in 5.2.2)

| Area | Old (breaks) | Current in 5.2.2 | Evidence |
|---|---|---|---|
| EEVEE engine id | `'BLENDER_EEVEE_NEXT'` (4.2–4.5) | `'BLENDER_EEVEE'`. Valid engines: `BLENDER_EEVEE`, `BLENDER_WORKBENCH`, `CYCLES`. The old id raises `TypeError: enum "BLENDER_EEVEE_NEXT" not found`. | [V] |
| Legacy EEVEE settings | `scene.eevee.use_ssr`, `use_gtao`, `use_bloom`, `Material.shadow_method` | Gone. Use `scene.eevee.use_raytracing`, `use_shadows`, `taa_render_samples`, `Material.surface_render_method`, `use_transparent_shadow`. Bloom is a compositor effect. | [V] property lists |
| Python | 3.11 | 3.13.13 | [V] |
| `bgl` | `import bgl` | Module no longer exists. Use `gpu`. | [V] |
| Principled BSDF inputs | `"Subsurface"`, `"Specular"`, `"Transmission"`, `"Clearcoat"`, `"Sheen"`, `"Emission"` | `"Subsurface Weight"`, `"Specular IOR Level"`, `"Transmission Weight"`, `"Coat Weight"`, `"Sheen Weight"`, `"Emission Color"`, `"Emission Strength"`; also `"Diffuse Roughness"`, `"Thin Film Thickness"`, `"Thin Film IOR"`, `"Thin Wall"`. Unchanged: `"Base Color"`, `"Metallic"`, `"Roughness"`, `"IOR"`, `"Alpha"`, `"Normal"`. | [V] |
| `Fac` sockets | `noise.outputs["Fac"]`, `ramp.inputs["Fac"]` | Named `"Factor"` on Noise Texture output and Color Ramp input. Index access (`outputs[0]`) survives both. | [V] |
| Musgrave node | `ShaderNodeTexMusgrave` | Removed; use `ShaderNodeTexNoise` (fBM/ridged types). `ShaderNodeMixRGB` still exists as legacy; prefer `ShaderNodeMix` with `data_type='RGBA'`. | [V] existence |
| `use_nodes` | `mat.use_nodes = True`, `world.use_nodes = True` | New materials and worlds already have a node tree (Principled + Output; Background + Output). Setting `use_nodes` prints `DeprecationWarning: 'Material.use_nodes' is expected to be removed in Blender 6.0`. Find nodes by `node.type`, not by name. | [V] |
| Mesh smoothing | `mesh.use_auto_smooth`, `auto_smooth_angle`, `calc_normals`, `calc_normals_split` | Removed. Use `mesh.set_sharp_from_angle(angle=...)` after setting `polygon.use_smooth`, or the bundled "Smooth by Angle" node group. `calc_tangents` remains. | [V] |
| Vertex colours | `mesh.vertex_colors` | Legacy alias still present; use `mesh.color_attributes.new(name, 'BYTE_COLOR' or 'FLOAT_COLOR', 'CORNER' or 'POINT')`, `.active_color`, `.render_color_index`. | [V] |
| Boolean modifier solver | `solver = 'FAST'` | Enum is `FLOAT`, `EXACT`, `MANIFOLD`. | [V] |
| `uv.lightmap_pack` | `PREF_IMG_PX_SIZE=...` | Argument removed (`TypeError: keyword "PREF_IMG_PX_SIZE" unrecognized`). Remaining: `PREF_CONTEXT`, `PREF_PACK_IN_ONE`, `PREF_NEW_UVLAYER`, `PREF_BOX_DIV`, `PREF_MARGIN_DIV`. | [V] |
| `uv.smart_project` | degrees for `angle_limit` (pre-2.9 habit) | Radians. Args: `angle_limit`, `margin_method`, `rotate_method`, `island_margin`, `area_weight`, `correct_aspect`, `scale_to_bounds`. `uv.unwrap` has `method='MINIMUM_STRETCH'`. `uv.cube_project(cube_size=...)` exists. | [V] |
| Actions | `action.fcurves`, `action.groups`, `action.id_root` | Removed in 5.0. Actions are layered and slotted: `action.slots`, `action.layers[...].strips[...].channelbag(slot)`. See D.6. | [V] |
| Animation binding | `obj.animation_data.action = act` only | Also assign `animation_data.action_slot`. NLA strips have `strip.action_slot`. Helpers in `bpy_extras.anim_utils`: `action_ensure_channelbag_for_slot`, `action_get_channelbag_for_slot`, `action_get_first_suitable_slot`. | [V] |
| Geometry Nodes group interface | `group.inputs.new(...)`, `group.outputs.new(...)` | `group.interface.new_socket(name, in_out='INPUT' or 'OUTPUT', socket_type='NodeSocketFloat')`, `interface.new_panel(...)` (since 4.0). | [V] |
| Geometry Nodes modifier inputs | `mod["Socket_2"] = 5.0` | Raises `id properties not supported for this type` in 5.2. Working form: `mod.properties.inputs["Socket_2"]["value"] = 5.0` (each input is a group with keys `value`, `type`, `attribute_name`). Assigning a bare value (`mod.properties.inputs["Socket_2"] = 5.0`) does not raise but silently resets the input to its default. | [V] (evaluated vertex count changed only with the `["value"]` form). Check the 5.2 release notes for the officially documented spelling. |
| Compositor | `scene.node_tree`, `scene.use_nodes` | `scene.node_tree` is gone; `scene.compositing_node_group` holds the compositor group. | [V] existence |
| glTF export | `export_format` omitted | The RNA default is empty. Always pass `export_format='GLB'`. | [V] |
| Custom properties | — | `obj["key"] = value` still works on objects, meshes and materials and exports to `extras`, including nested lists and dicts. | [V] |
| Default view transform | Filmic / Standard | `AgX`. For asset previews that should match albedo values, set `scene.view_settings.view_transform = 'Standard'`. | [V] |

One unexplained observation: in one probe, a mesh produced by `new_from_object` from an object with a Boolean modifier ended up with `materials[0] is None` after `materials.append(mat)`; a simpler repeat worked. Defensive pattern: after baking modifiers, call `mesh.materials.clear()` and then append the intended materials, and assert `all(m is not None for m in mesh.materials)`.

### D.3 Procedural modelling recipes

All recipes use `bmesh` for base shapes, modifiers for weathering, then `new_from_object` to freeze the result. Triangle budgets are in G.3.

**Weathered stone block / pillar**
1. `bmesh.ops.create_cube` → scale to block size; `bmesh.ops.bevel(geom=edges, offset=0.03–0.08, segments=2, affect='EDGES')` [V].
2. Subdivide enough for displacement (`bmesh.ops.subdivide_edges(cuts=2..4, use_grid_fill=True)`) [V].
3. `DISPLACE` modifier with a `CLOUDS` or `VORONOI` texture, `texture_coords='GLOBAL'`, strength 2–8% of block size; offset texture space by a seeded vector so each variant differs [V].
4. Chips: 2–6 low-poly icospheres/wedges at seeded positions on edges and corners → `BOOLEAN` `DIFFERENCE`, `solver='EXACT'` (or `'MANIFOLD'` for watertight input) [V].
5. `DECIMATE` (`COLLAPSE`) to hit the budget; `set_sharp_from_angle(angle=0.6)`.
6. Pillar: drum stack. Each drum is a cylinder with 12–16 segments, fluting by scaling alternate verts inward, slightly offset/rotated per drum from the RNG, one bevelled gap between drums; capital and base as lathe profiles (`SCREW` modifier or `bmesh.ops.spin`). Broken variant: Boolean with a tilted, displaced plane-box; fallen variant: reuse drums rotated onto the ground.

**Ruined arch / wall**
- Build from the block generator: lay courses on a grid with seeded size jitter and missing-block probability rising toward the top and the ends; voussoirs for arches are wedge blocks placed along a semicircle. Use a rational or table-based parametrisation only if identical output across machines matters; Blender-side trig is fine because GLBs are built once and shipped.
- Merge by distance, decimate, keep 2–3 material slots (stone, moss/dirt, emissive glyph).
- Author collision as 2–4 boxes per wall rather than the visual mesh.

**Floating island chunk with rocky underside**
1. Top outline: seeded noisy polygon inside the footprint (radius modulated by 2–3 octaves of `mathutils.noise`), keeping dock positions on the footprint edge flat and at exact grid positions.
2. Top surface: fill, inset a rim, keep the walkable area flat (deck at Z = 0) with at most ±0.15 m undulation so the height grid stays simple.
3. Underside: extrude down in 4–6 rings, scaling each ring inward with a profile curve (inverted cone with bulges), then displace with large-scale Voronoi + small-scale noise; add 3–6 hanging stalactite spikes (cones, displaced) and Boolean-union them.
4. Cliff band: a 1–2 m vertical strip under the rim with strata (displace along Z with a banded texture).
5. Optional: remesh (`REMESH` `VOXEL`) then decimate for a unified rocky silhouette before UVs.
6. Vertex colours: R = baked AO, G = top-ness mask (`normal.z`) for grass/moss tint, B = edge wear.

**Crystal cluster**
- Each crystal: a 5–7 sided prism with a pointed cap (`bmesh.ops.create_cone` with `radius2=0`, joined to a prism), random lean ≤ 25°, heights from a power-law distribution, 5–15 crystals around a rock base.
- Flat shading (hard edges everywhere). No textures: an emissive colour, a vertical gradient in vertex colours, and a custom Fresnel shader in three.js keyed by an `extras` tag. Avoid real transmission (D.4).

**Golem of floating stone parts**
- 8–12 rock parts from the block generator (torso, head, shoulders, forearms, fists, hips, feet), each a separate island of one mesh.
- One armature; each part is weighted 100% to one bone (rigid skinning). This exports as one skinned mesh and one draw call, where separate animated objects would cost one draw call each.
- Glowing core: small emissive icosphere on its own bone; rune strips as a second material with emission.
- Idle = bone bob with phase offsets; walk/attack = keyed bones (D.6).

**Robed hooded mage with simple armature**
- Body under the robe is not needed. Robe: lathe profile (`bmesh.ops.spin` of a hand-defined silhouette curve) with 16–20 radial segments, front opening by deleting/offsetting a strip, hem with seeded wave.
- Hood: half-sphere scaled and pulled forward, joined to the collar ring; a dark inner face plane with two emissive eyes reads well from a top-down camera.
- Sleeves: tapered cylinders bent at the elbow; simple mitten hands; staff as a separate child object attached to a hand bone.
- Cloth feel without simulation: 4–6 extra bones around the hem and one for the hood tip, with weights falling off upward; animate them with delayed sine offsets in the clips. Optionally run the `CLOTH` modifier once for a drape pose and apply it, but do not export simulation.
- Armature about 20–25 bones: root, hips, spine ×2, neck, head, hood tip, shoulder/upper arm/forearm/hand ×2, robe ×4–6, staff. Automatic weights via `parent_set(type='ARMATURE_AUTO')` is an operator that needs context; computing weights in the script from bone distance is more reliable headless.

**Ring-based magical constructs (seal device, spawn rift)**
- Rings: torus or a custom profile swept by the `SCREW` modifier; glyph bands as inset faces on the ring with an emissive material slot.
- Nest 2–4 rings on different axes. Either export them as separate child nodes with `extras: {"spin": [ax, ay, az, rpm]}` and rotate them in three.js (free, no animation data), or bake clips if the motion is more complex.

**Geometry Nodes from Python.** Works headless: create the group, declare sockets through `group.interface`, add nodes by `bl_idname`, link, attach with `obj.modifiers.new(name, 'NODES')`, set inputs as in D.2, freeze with `new_from_object` [V]. Blender 5.2 bundles CC0 node-group assets that can be appended from `datafiles/assets/nodes/geometry_nodes_essentials.blend`: "Scatter on Surface", "Array", "Instance on Elements", "Randomize Transforms", "Displace Geometry", "Smooth by Angle", "Curve to Tube" and others [V]. For this project plain `bmesh` code is easier to debug than node graphs built in code; use Geometry Nodes mainly for scattering.

### D.4 Getting good PBR materials into glTF

**What exports.** Only Image Texture nodes (and constant values) wired into a Principled BSDF export. Procedural shader nodes do not. So: author procedurally, bake to images, build a second "export" material from the baked images.

**Bake recipe (Cycles, all calls verified in 5.2.2):**

```python
scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"
scene.cycles.samples = 16; scene.cycles.use_denoising = False

def bake(obj, kind, size, colorspace, **kw):
    mat = obj.data.materials[0]; nt = mat.node_tree
    img = bpy.data.images.new(f"{obj.name}_{kind}", size, size, alpha=False)
    img.colorspace_settings.name = colorspace            # "sRGB" or "Non-Color"
    node = nt.nodes.new("ShaderNodeTexImage"); node.image = img
    for n in nt.nodes: n.select = False
    node.select = True; nt.nodes.active = node           # bake target = active image node
    for o in bpy.context.selected_objects: o.select_set(False)
    bpy.context.view_layer.objects.active = obj; obj.select_set(True)
    bpy.ops.object.bake(type=kind, margin=8, use_clear=True, **kw)
    img.filepath_raw = out_png; img.file_format = "PNG"; img.save()
    nt.nodes.remove(node)

bake(obj, "DIFFUSE",   1024, "sRGB",      pass_filter={"COLOR"})     # albedo only, no lighting
bake(obj, "ROUGHNESS", 1024, "Non-Color")
bake(obj, "NORMAL",    1024, "Non-Color", normal_space="TANGENT")    # includes Bump node detail
bake(obj, "AO",        1024, "Non-Color")                             # raise samples to 64
bake(obj, "EMIT",      1024, "sRGB")
```

- Bake types available: `COMBINED, AO, SHADOW, POSITION, NORMAL, UV, ROUGHNESS, EMIT, ENVIRONMENT, DIFFUSE, GLOSSY, TRANSMISSION` [V]. There is no metallic type. Keep metallic as a per-material constant, or route the metallic value into Emission and bake `EMIT`.
- A `DIFFUSE` colour bake of a metallic surface is black. Set Metallic to 0 during the albedo bake.
- If an object has several materials, every material needs its own selected, active image node.
- Measured on this PC at 512²: DIFFUSE/ROUGHNESS/NORMAL/EMIT about 0.5 s each at 16 samples; AO 2.1 s at 64 samples [V].
- High-to-low: `use_selected_to_active=True, cage_extrusion=0.02..0.05, max_ray_distance=...` with the high-poly selected and the low-poly active.
- Normal maps: Blender's tangent-space convention (+Y up) matches glTF.

**UVs.** `bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)` then `bpy.ops.uv.pack_islands(margin=0.01)` in Edit Mode with all faces selected [V]. For tiling textures on blocky stone use `uv.cube_project(cube_size=...)` so texel density is uniform. For a second UV set (unique AO): `mesh.uv_layers.new(name="UV_AO")`, make it active, `uv.lightmap_pack(PREF_CONTEXT='ALL_FACES', PREF_PACK_IN_ONE=True, PREF_MARGIN_DIV=0.2)` [V].

**Ambient occlusion into glTF.** Create a node group named exactly `glTF Material Output` with a float input `Occlusion`, add it to the material, and wire the AO image into it. The exporter then writes `occlusionTexture`, and it merges AO and roughness into one ORM image automatically (the probe produced one image `bake_AO-bake_ROUGHNESS` referenced by both `occlusionTexture` and `metallicRoughnessTexture`) [V]. Packing R=AO, G=roughness, B=metallic yourself with numpy (`img.pixels.foreach_get/set`) avoids the exporter warning about differing samplers and gives full control.

**Vertex-colour AO** (no texture cost): add a `BYTE_COLOR`/`CORNER` attribute, make it active and render-active, then `bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")` [V: values 0.47–1.0 on the test block]. Export with `export_vertex_color='ACTIVE'` → `COLOR_0` [V]. three.js multiplies base colour by `COLOR_0` automatically when the attribute is present [K], so baked AO darkening works with stock materials. Needs enough vertices near creases to look good.

**Recommended material strategy (quality per megabyte):**

1. **Shared tiling sets** for environment: 3–4 sets (sanctuary stone, dark cliff rock, moss/grass top, trim/glyph strip), each base colour + normal + ORM at 1024² (2048² for the main stone if budget allows). Baked from procedural shaders on a plane. Seamless tiling from Cycles noise: drive a 4D Noise Texture with torus coordinates `(cos 2πu, sin 2πu, cos 2πv)` and `W = sin 2πv`; Brick Texture tiles when its scale is an integer.
2. **Per-module vertex colours** for uniqueness: R = AO, G = moss/dirt mask, B = wear. Geometry (bevels, chips, displacement) carries the silhouette detail.
3. **Unique bakes only for hero assets**: mage, golem, seal device, altar, statue (1024², emissive where needed).
4. **Trim sheet** for carved bands, glyph strips, step edges: one 1024 × 256 strip atlas; UVs of trim faces mapped to rows by script.

**Texel density.** With a camera about 20–25 m away showing about 35 m of ground across a 1080p screen, one metre covers about 55 pixels [E]. 128 px/m for environment and 256 px/m for characters is already above what the camera resolves; going higher wastes memory.

**Budgets.** GPU texture memory target ≤ 256 MB total [E]. A 1024² texture with mips is about 1.4 MB as BC7/ASTC-4x4 (UASTC transcode) and about 0.7 MB as BC1/ETC (ETC1S transcode), versus 5.6 MB uncompressed RGBA. PNG and WebP both decode to uncompressed RGBA on the GPU, so they save download size only.

**glTF material extensions.** Supported by the three.js `GLTFLoader` (`dev` branch, checked today [W]): `KHR_materials_clearcoat`, `_diffuse_roughness`, `_dispersion`, `_ior`, `_sheen`, `_specular`, `_transmission`, `_iridescence`, `_anisotropy`, `_unlit`, `_volume`, `_emissive_strength`, `EXT_materials_bump`, `KHR_texture_basisu`, `KHR_texture_transform`, `KHR_mesh_quantization`, `KHR_lights_punctual`, `KHR_draco_mesh_compression`, `EXT_meshopt_compression`, `KHR_meshopt_compression`, `EXT_texture_webp`, `EXT_texture_avif`, `EXT_mesh_gpu_instancing`. `KHR_animation_pointer` and `KHR_materials_variants` need separately registered plugins.

What Blender 5.2.2 actually wrote from a Principled BSDF in the probe [V]: `KHR_materials_emissive_strength` (Emission Strength 5 → `emissiveStrength: 5`), `KHR_materials_clearcoat`, `KHR_materials_sheen`, `KHR_materials_transmission`, `KHR_materials_ior`. Thin Film Thickness 400 did **not** produce `KHR_materials_iridescence` in that test.

Advice:
- Use core metal/rough PBR plus `KHR_materials_emissive_strength`. Emissive strength above 1 gives bloom something to key on.
- Avoid transmission and volume for crystals. In three.js, transmissive materials trigger an extra scene render pass and cost far more than opaque ones [K]. Use an opaque or additive custom Fresnel/emissive shader selected by an `extras` tag (`material_class: "crystal"`).
- Clearcoat, sheen, iridescence, anisotropy switch three.js to `MeshPhysicalMaterial`, which is more expensive per pixel than `MeshStandardMaterial` [K]. Reserve for a few hero objects, or skip.
- `KHR_texture_transform` is useful for sharing one tiling set at different scales without changing UVs.

### D.5 GLB export

**Exporter options that matter (names and defaults verified in 5.2.2):**

| Option | Default | Use |
|---|---|---|
| `export_format` | (empty) | `'GLB'` — always pass |
| `use_selection` | False | True: select the module root and its children |
| `export_apply` | False | True (apply modifiers) |
| `export_yup` | True | keep |
| `export_extras` | False | **True** (custom properties → `extras`) |
| `export_materials` | `'EXPORT'` | `'EXPORT'`; `'NONE'` for collision/debug GLBs |
| `export_image_format` | `'AUTO'` | `'AUTO'` (PNG/JPEG) when glTF-Transform will convert; `'WEBP'` for a no-extra-tool path |
| `export_vertex_color` | `'MATERIAL'` | `'ACTIVE'` (or `'NAME'` + `export_vertex_color_name`). The default only exports colours used by the material |
| `export_all_vertex_colors` | True | keep; set False to export only `COLOR_0` |
| `export_tangents` | False | keep False; three.js derives tangents in the shader for normal maps |
| `export_animations` | True | True for characters and animated props; False for static modules |
| `export_animation_mode` | `'ACTIONS'` | `'NLA_TRACKS'` (one glTF animation per NLA track). Others: `ACTIVE_ACTIONS`, `BROADCAST`, `SCENE` |
| `export_force_sampling` | True | keep |
| `export_optimize_animation_size` | True | keep |
| `export_def_bones` | False | True to drop control bones |
| `export_skins` | True | keep |
| `export_meshopt_compression_enable` | False | built-in meshopt; `export_meshopt_extension` = `EXT_meshopt_compression` (default) or `KHR_meshopt_compression` |
| `export_draco_mesh_compression_enable` | False | built-in Draco, with quantisation options |
| `export_use_gltfpack` | False | calls an external gltfpack binary; not needed |
| `export_gpu_instances` | False | see instancing below |
| `export_cameras`, `export_lights` | False | keep False |

**Draco vs meshopt.** Probe on a small scene (same content): 399 KB plain, 343 KB meshopt, 313 KB Draco (textures dominate) [V]. Draco compresses geometry harder but needs a larger WASM decoder, decodes slower, and does not cover animation; meshopt decodes very fast with a small decoder (shipped in three.js examples) and also compresses animation and morph data [K]. **Recommendation: meshopt**, with the HTTP server's Brotli/gzip on top. The modules are small; decode speed and simplicity matter more than the last 10%.

**Textures.** Two workable paths:

- *Path A, no extra tools:* Blender writes WebP directly (`export_image_format='WEBP'`, extension `EXT_texture_webp`). The probe went from 399 KB (PNG) to 121 KB (WebP) for three 512² maps [V]. Small download, but full RGBA in GPU memory.
- *Path B, KTX2/Basis:* export PNG from Blender, then glTF-Transform. Cuts GPU memory 4–8×. Requires the KTX-Software `ktx` CLI on PATH (an install the user has to approve) and the Basis transcoder files from three.js at runtime.

```powershell
# Inspect (triangles, textures, extensions)
npx @gltf-transform/cli inspect assets\build\pillar_intact_a.glb

# Path B, explicit steps (keeps node names, extras, sockets intact)
npx @gltf-transform/cli dedup  in.glb t1.glb
npx @gltf-transform/cli prune  t1.glb t2.glb
npx @gltf-transform/cli resize t2.glb t3.glb --width 1024 --height 1024
npx @gltf-transform/cli etc1s  t3.glb t4.glb --slots "{baseColorTexture,emissiveTexture}"
npx @gltf-transform/cli uastc  t4.glb t5.glb --slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 4 --rdo --zstd 18
npx @gltf-transform/cli meshopt t5.glb out.glb
```

CLI flag names are from memory [K]; confirm with `npx @gltf-transform/cli <command> --help` before scripting. Do **not** use the all-in-one `optimize` command with defaults on modules: its join, flatten, instance, palette and simplify steps can merge meshes and remove the socket empties, node names and `COL_` nodes the generator depends on. If `optimize` is used, switch those steps off explicitly. `prune` can also drop empty leaf nodes; check that socket nodes survive (the manifest in G.2 makes the runtime independent of them anyway).

three.js side: `loader.setMeshoptDecoder(MeshoptDecoder)` and, for Path B, `loader.setKTX2Loader(new KTX2Loader().setTranscoderPath(...).detectSupport(renderer))`.

**Instancing.** `export_gpu_instances=True` did not emit `EXT_mesh_gpu_instancing` for linked-duplicate objects; they export as separate nodes sharing one mesh index [V]. Exporting Geometry Nodes instances with `export_gpu_instances=True` together with `export_animation_mode='NLA_TRACKS'` raised `AttributeError: 'NoneType' object has no attribute 'animation_data'` inside the exporter in 5.2.2 [V]. Since placement is decided by the runtime generator anyway, instancing is a runtime concern: the builder groups placements by (geometry, material) into `InstancedMesh` or `BatchedMesh`. Do not rely on the extension.

**Custom properties as extras.** With `export_extras=True`, object, mesh and material custom properties export as `extras` on nodes, meshes and materials; nested lists and dicts survive [V]. three.js exposes them as `userData` [K].

**Sockets.** Empties export as plain transform nodes with their extras [V: `SOCKET_bridge_N` with `{"socket_type": "bridge_4m", "width": 4.0, "tags": [...]}`]. Blender +Y becomes glTF −Z and Blender +Z becomes glTF +Y. Fix the facing convention once (G.3) and test it with a dedicated axis-test module.

**Collision.** Author `COL_*` (solid) and `WALK_*` (walkable) helper meshes in the module scene. The build script rasterises them into the manifest grids and exports them only into an optional `*.debug.glb`. The shipped render GLB contains visual meshes only. Runtime collision and navigation use the grids (section B), so no collision mesh parsing is needed in the game.

**Animation.** Verified sequence in 5.2.2 for clips built from code:

```python
act = bpy.data.actions.new("Idle")
slot = act.slots.new(id_type="OBJECT", name=arm_obj.name)
layer = act.layers.new("Layer"); strip = layer.strips.new(type="KEYFRAME")
bag = strip.channelbag(slot, ensure=True)
fc = bag.fcurves.new('pose.bones["spine"].rotation_quaternion', index=1, group_name="spine")
fc.keyframe_points.insert(1, 0.0); fc.keyframe_points.insert(15, 0.2); fc.keyframe_points.insert(30, 0.0)

arm_obj.animation_data_create()
track = arm_obj.animation_data.nla_tracks.new(); track.name = "Idle"
nla_strip = track.strips.new("Idle", 1, act); nla_strip.action_slot = slot
```

Export with `export_animation_mode='NLA_TRACKS'` gave glTF animations named after the tracks (`Idle`, `Cast`) [V]. `pose_bone.keyframe_insert(...)` also works when the action and slot are assigned to `animation_data` first [V].

### D.6 Preview thumbnails for agent inspection

Measured in `--background` on this Windows 11 PC (512², simple scene) [V]:

| Engine | Works headless here | Time | Notes |
|---|---|---|---|
| `BLENDER_EEVEE` | Yes (OpenGL 4.6 context on the Radeon) | 6.7–11.7 s for the first render (shader compilation), about 1.1 s when warm | Closest to a real-time look. Needs a GPU context; expect failure in a GPU-less or service session. A render-farm article claims the 5.2 manual lists headless Windows as unsupported for this; not confirmed. |
| `CYCLES` (CPU, 32 samples) | Yes | 0.5–2.6 s | No GPU needed, identical on any machine. |
| `BLENDER_WORKBENCH` | Yes | 0.06 s | Flat studio shading; good for silhouette and scale checks. |

Recommendation: **Cycles CPU (32–64 samples, denoise on) as the default thumbnail engine**, because it cannot fail for GPU reasons and has no shader-compile delay; EEVEE optional; Workbench for a fast silhouette sheet. Guard every render: after `bpy.ops.render.render(write_still=True)`, reload the PNG and reject it if the file is missing, mean luminance < 0.01, or min == max; then fall through EEVEE → Cycles → Workbench.

Thumbnail content per asset: (1) three-quarter view, (2) gameplay camera angle (about 55° pitch), (3) underside for islands, plus a 1.8 m reference capsule for scale; 768² each; `view_transform='Standard'`; world colour set through the existing Background node.

Second inspection stage, more trustworthy than any Blender render: load the **exported GLB** in a small Vite asset-viewer page using the game's own lighting and tone mapping, and screenshot it with the browser tool. This catches export-only problems (missing textures, flipped normals, wrong vertex-colour export, socket orientation).

---

## E. Blender add-ons, node resources and licences

**Licence position** [K, standard Blender Foundation FAQ position; not legal advice]:

- Blender is GPL. Python code that uses the `bpy` API is treated as GPL-bound **when it is distributed**. Private pipeline scripts carry no obligation. If the repository with the build scripts is published, license those scripts GPL-compatible. The game's TypeScript code is unaffected.
- **Output is not covered.** Meshes, textures, renders and exported GLB files made with Blender or with a GPL add-on belong to their author and can ship under any licence.
- The exception is **bundled asset data**. If a generator copies data shipped with an add-on (preset meshes, textures, node groups) into the output, that data's own licence applies. Blender's own bundled assets (`datafiles/assets`) are CC0 [V: licence file], so the Geometry Nodes essentials are safe to use.
- Add-ons on extensions.blender.org must be GPL-compatible; third-party marketplace add-ons and node packs often have separate asset licences that restrict redistribution. Read each one.

**Resources** (not installed or tested; installing extensions was out of scope):

| Resource | Licence | Use |
|---|---|---|
| Blender bundled Geometry Nodes essentials (Scatter on Surface, Array, Instance on Elements, Randomize Transforms, Displace Geometry, Smooth by Angle) | CC0 [V] | Scattering and arrays without writing node graphs |
| Extra Mesh Objects extension (includes a Rock Generator) | GPL add-on [K] | Reference for rock generation; output unrestricted. It is no longer bundled, so it would need installing. The recipe in D.3 replaces it. |
| A.N.T. Landscape extension | GPL add-on [K] | Noise landscapes; reference for island tops |
| Infinigen (https://github.com/princeton-vl/infinigen) | BSD-3-Clause [K] | Large procedural-nature codebase with rocks, boulders, terrain; read for techniques. Targets an older Blender version, so do not expect it to run on 5.2. |
| Poly Haven, ambientCG | CC0 [K] | PBR textures, only if the "everything script-made" rule is relaxed for texture sources |

For this project the practical choice is to own the generators (D.3), using only `bmesh`, modifiers, and the CC0 bundled node groups. No third-party add-on is required.

---

## F. Open items and risks

1. **Grid look.** Snapping islands to a 4 m grid with 90° rotations is what makes determinism and socket mating simple. Irregular silhouettes and a camera yawed 45° to the grid hide it; if it still reads as a grid, add diagonal connector modules or table-based rotations later.
2. **Geometry Nodes modifier input API in 5.2.** The working call was found by probing. Confirm against the official 5.2 release notes, or avoid setting modifier inputs at all by putting values in the node group's socket defaults.
3. **KTX2 path needs the `ktx` CLI.** Until installing it is approved, use Path A (WebP + meshopt from Blender).
4. **glTF-Transform flags** are from memory. Check `--help`, and never run `optimize` with defaults on modules.
5. **Exporter instancing** is unreliable in 5.2.2 (crash with NLA mode). Instance at runtime.
6. **Iridescence did not export** from Thin Film inputs in the probe. Crystal look should come from a three.js shader.
7. **EEVEE headless** worked here, in an interactive session with a GPU. Keep the Cycles fallback.
8. **Flow-field and agent costs are estimates.** Build a 1000-agent benchmark scene early.
9. **Bake cost at scale.** About 0.5–2 s per 512² map here; 1024² AO at 64 samples will be several seconds per asset. Fine for 30–40 assets, but cache by script hash.
10. **Material slot anomaly** after Boolean + `new_from_object` (D.2). Use the defensive clear-and-append pattern.
11. Web coverage was partial (search quota, blender.org 403). WFC, flow-field and licence statements are from established knowledge, not re-read today.

---

## G.1 Recommended world generation pipeline

**Constants.** Module grid `G = 4 m`. Nav cell `C = 1 m`. Elevation level `L = 2 m`. Map domain 400 × 400 m = 100 × 100 G = 400 × 400 cells. Rotations: multiples of 90° only.

**Stages**

1. **Seed and streams.** `runSeed` (normalised string) + `attempt` → named `sfc32` streams (A.8).
2. **Pattern selection.** `pattern` stream picks primary and secondary pattern from weighted integer tables; produces `PatternParams` (node count range, loop ratio, size mix, elevation variance, crystal ratio) and a density mask on the G grid.
3. **Site placement.** Variable-radius Poisson-disk (Bridson) on the G grid inside the mask. Each site gets a size class S/M/L/XL from the pattern's mix; spacing = sum of the two footprint half-sizes + connector length range (8–24 m). Pattern anchors (hub, mesa lines) are placed first as fixed sites. Output: 8–16 `Site`s with integer G coordinates.
4. **Graph.** Delaunay (delaunator) over site centres → candidate edges. Drop edges longer than 2.2× the median or crossing another site's footprint. Kruskal MST with seeded integer weights, then add back `loopRatio` of the remaining candidates (shortest first with seeded jitter). Run Tarjan bridge-finding; add candidates until the main component is 2-edge-connected, except permitted chest spurs.
5. **Roles.** BFS hop and length distances from candidate starts. Choose `start` (high degree, central), `landmark` (farthest), `seal ×N` (maximise minimum pairwise path distance, different angular sectors), `altar` (mid distance, large node), `chest ×M` (spurs or low-traffic nodes), `crystal` and `ruin` themes for the rest per pattern ratio, `spawnZone` candidates on every node except start.
6. **Elevation.** Levels as integers (× L). Start at 0; propagate over a BFS tree with seeded deltas in {−1, 0, +1, +2} bounded by `maxLevelsForLength(edge)` (one level per 4 m of stair run); then relax non-tree edges until every edge satisfies the bound. Pattern overrides (canyon lanes low, rims high).
7. **Module realisation.** For each node pick an island module by size class, theme tag and weight; pick rotation (0/90/180/270) and mirror to best align its docks with its graph edges (score = sum of dock-direction dot edge-direction, integer arithmetic). Snap so mating docks share a grid line. For each edge choose the dock pair, then build the connector chain: `END + n × SEG (+ STAIR pieces for level difference) + END`, axis-aligned, with one optional L-bend through a 8 × 8 m junction pad. If no chain fits, shift the smaller island by ±1 G along the edge axis (bounded tries), else drop the edge and let validation decide.
8. **Composite grids.** Stamp each placed module's baked grids (rotated by index remapping) into world `walk`, `height`, `occl`. Enforce V8 while stamping. Compute `clear` by distance transform.
9. **Validate and repair.** Rules V1–V9 (A.6), escalation per A.7.
10. **POIs and props.** Using per-node streams: place POI modules on `poi` sockets (seal device, altar, chest) checking clear radius on the grid; mark keep-clear bands (shortest paths between mandatory POIs, 3 m wide); fill `prop_*` sockets and free cells with ruins, pillars, crystals and rubble by theme with integer weights, never on keep-clear cells, tall occluders only where V5 stays satisfied; stamp solid props into `walk`/`occl`; recompute `clear`; re-run V1, V2 and V5 (cheap) and remove offending props.
11. **Spawn zones and metadata.** Final spawn anchors (cells with clearance ≥ 2 m, tagged by node), per-cell region ids (node or connector), precomputed static fields for seal devices.
12. **Emit `WorldPlan`** and a hash of it (for determinism tests and bug reports).

**Data structures**

```ts
type Rot = 0 | 1 | 2 | 3;                       // × 90°

interface ModuleDef {                           // from modules.json (built by the Blender pipeline)
  id: string; category: 'island' | 'connector' | 'structure' | 'poi' | 'prop' | 'crystal' | 'deco';
  glb: string; version: number;
  footprint: [w: number, d: number];            // metres, multiples of G for islands/connectors
  levels: number;                               // height change entry→exit in L units (stairs), else 0
  tags: string[]; weight: number; maxPerMap?: number;
  sockets: SocketDef[];
  grid: { w: number; d: number; walk: string; height: string; occl: string }; // base64 Uint8/Int16(cm)/Uint8
  tris: number; occluder: boolean;
}
interface SocketDef {
  kind: 'dock' | 'poi' | 'prop_s' | 'prop_m' | 'prop_l' | 'spawn' | 'landmark' | 'light' | 'vfx';
  pos: [x: number, y: number, z: number];       // metres, module space
  dir: 0 | 1 | 2 | 3;                           // outward facing: N, E, S, W
  width?: number; radius?: number; tags?: string[];
}

interface WorldGraph { nodes: GNode[]; edges: GEdge[]; }
interface GNode { id: number; gx: number; gz: number; size: 'S' | 'M' | 'L' | 'XL';
                  role: 'start' | 'seal' | 'altar' | 'chest' | 'landmark' | 'combat';
                  theme: 'plaza' | 'temple' | 'crystal' | 'canyon' | 'plain'; level: number; }
interface GEdge { id: number; a: number; b: number; kind: 'bridge' | 'stairs' | 'corridor'; loop: boolean; }

interface Placement { module: string; x: number; y: number; z: number; rot: Rot; mirror: boolean;
                      node?: number; edge?: number; tags?: string[]; }

interface WorldGrids { w: number; d: number; cell: number;
  walk: Uint8Array; height: Float32Array; clear: Uint8Array; occl: Uint8Array; region: Uint16Array; }

interface WorldPlan {
  genVersion: number; seed: string; attempt: number; patterns: [string, string];
  graph: WorldGraph; placements: Placement[];
  pois: { kind: 'seal' | 'altar' | 'chest' | 'start'; x: number; z: number; node: number }[];
  spawnZones: { x: number; z: number; radius: number; node: number }[];
  grids: WorldGrids;
  metrics: { walkArea: number; minBridgeClear: number; occludedPct: number; loops: number; attempts: number };
  hash: string;
}
```

---

## G.2 Recommended Blender → GLB pipeline (Blender 5.2)

**Layout**

```
tools/blender/
  build_asset.py        # entry: one asset per process
  lib/ (gen_stone.py, gen_island.py, gen_crystal.py, gen_character.py, bake.py, sockets.py, grids.py, export.py, preview.py)
  assets.json           # asset id → generator, parameters, seed, budgets
assets/build/<id>/      # <id>.glb, <id>.report.json, <id>_thumb_*.png, textures/*.png
public/assets/modules/  # optimised GLBs + modules.json
```

**Steps**

1. **Launch** (one process per asset; non-zero exit on any exception):
   ```powershell
   & "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python-exit-code 1 --python tools\blender\build_asset.py -- --asset isl_m_a --out assets\build --seed 1234
   ```
2. **Reset and parse.** `argv = sys.argv[sys.argv.index("--")+1:]`; `bpy.ops.wm.read_factory_settings(use_empty=True)`; `rng = random.Random(seed)`.
3. **Generate geometry** with `bmesh` + modifiers (D.3). Freeze: `mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))`; `obj.modifiers.clear(); obj.data = mesh`. Shade: `p.use_smooth = True` for all polygons, then `mesh.set_sharp_from_angle(angle=0.6)`.
4. **Check budgets.** `mesh.calc_loop_triangles(); len(mesh.loop_triangles)` against `assets.json`; add a `DECIMATE` (`decimate_type='COLLAPSE'`, `ratio`) pass and re-freeze if over.
5. **UVs.** Active + selected object → `bpy.ops.object.mode_set(mode='EDIT')`, `bpy.ops.mesh.select_all(action='SELECT')`, then `bpy.ops.uv.cube_project(cube_size=texel_size)` for tiling-set assets or `bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)` + `bpy.ops.uv.pack_islands(margin=0.01)` for unique bakes → `mode_set(mode='OBJECT')`.
6. **Materials.**
   - Tiling-set assets: assign the shared export material (image textures from the pre-baked set). `mesh.materials.clear(); mesh.materials.append(mat)`.
   - Unique assets: build the procedural material (find nodes by `node.type`; sockets `"Base Color"`, `"Roughness"`, `"Metallic"`, `"Normal"`, `"Emission Color"`, `"Emission Strength"`; noise/ramp sockets by index), bake with the function in D.4 (`DIFFUSE` + `pass_filter={'COLOR'}`, `ROUGHNESS`, `NORMAL` tangent, `AO`, `EMIT`), pack ORM with numpy, then create the export material: Image Texture nodes → Principled inputs, Normal Map node for the normal, and a `glTF Material Output` group with an `Occlusion` input for AO.
7. **Vertex colours.** `ca = mesh.color_attributes.new("Col", 'BYTE_COLOR', 'CORNER')`; `mesh.color_attributes.active_color = ca`; set `render_color_index`; `bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')`; write masks into G/B channels from code (`normal.z`, curvature).
8. **Sockets and metadata.** Root object custom properties: `module_id`, `category`, `footprint`, `tags`, `weight`, `occluder`, `version`. For each socket: `e = bpy.data.objects.new("SOCKET_dock_0", None)`; set location, rotation; `e["socket"] = "dock"; e["width"] = 8.0; e["dir"] = 0`; link to the collection; `e.parent = root`.
9. **Grids.** From `WALK_*` and `COL_*` helper meshes (or the visual mesh for islands): `bvh = mathutils.bvhtree.BVHTree.FromObject(obj, depsgraph)`; for each 0.5 m sample `bvh.ray_cast((x, y, top), (0, 0, -1))` → walkable if hit normal Z > 0.7 and no `COL_` hit above; reduce 2 × 2 samples to one 1 m cell (walkable if ≥ 3 of 4 hit; height = mean in cm); occluder height from the visual mesh's top hit minus deck. Encode as base64 into the report.
10. **Animation** (characters and animated props only): build actions with slots, layers, strips and channelbags; one NLA track per clip (D.5).
11. **Export.**
    ```python
    for o in bpy.context.selected_objects: o.select_set(False)
    root.select_set(True); [c.select_set(True) for c in root.children_recursive]
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=glb_path, export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True, export_extras=True,
        export_materials='EXPORT', export_image_format='AUTO',      # 'WEBP' for Path A
        export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_tangents=False, export_cameras=False, export_lights=False,
        export_animations=has_anim, export_animation_mode='NLA_TRACKS',
        export_skins=True, export_def_bones=True,
        export_meshopt_compression_enable=False)                    # True for Path A
    ```
    Exclude `COL_*`/`WALK_*` helpers from the selection; export them separately to `<id>.debug.glb` with `export_materials='NONE'` if wanted.
12. **Verify the GLB in-process.** Parse the JSON chunk (12-byte header, then chunk length/type, then JSON) and assert: expected node names, `extras` present on root and sockets, expected attributes (`TEXCOORD_0`, `COLOR_0`, `JOINTS_0`), animation names, `extensionsUsed` within the allowed list (`KHR_materials_emissive_strength`, compression, texture format).
13. **Thumbnails.** Camera framed from the bounding box; sun light + Background colour; `scene.view_settings.view_transform = 'Standard'`; `scene.render.engine = 'CYCLES'`, `scene.cycles.samples = 48`, `scene.cycles.device = 'CPU'`; `scene.render.filepath = ...; bpy.ops.render.render(write_still=True)` for each view; validate pixels; fall back per D.6.
14. **Report.** Write `<id>.report.json` (triangles, bounds, sockets, grids, texture list and sizes, extensions, timings, warnings). Print a final sentinel line.
15. **Optimise** (Node, outside Blender):
    - Path A: nothing further; copy the GLB.
    - Path B: the explicit glTF-Transform chain in D.5 (`dedup`, `prune`, `resize`, `etc1s`, `uastc`, `meshopt`), then `inspect`, then re-check that root extras survived.
16. **Manifest.** A Node script merges all `report.json` files into `public/assets/modules/modules.json` (`ModuleDef[]`, G.1) and bumps `genVersion` when any grid, socket or footprint changes.
17. **Visual acceptance.** The agent reads the thumbnails, then opens the Vite asset-viewer page for the final GLB under game lighting and screenshots it (gameplay angle and close-up). Only then is the asset marked accepted in `assets.json`.

---

## G.3 Module catalogue proposal

**Grid and conventions**

- Module grid `G = 4 m`. Island and connector footprints are even multiples of G, so the module centre lies on a grid node and 90° rotations stay on the grid. Props use the 1 m nav grid.
- Elevation level `L = 2 m`. Deck (walkable reference plane) at local Z = 0. Module "north" = Blender +Y (glTF −Z).
- Origin: footprint centre at deck height.
- Names: `MOD_<category>_<name>_<variant>` for roots; `SOCKET_<kind>_<n>` for empties; `COL_*`, `WALK_*` for helpers.
- **Dock sockets:** on the footprint edge, at grid-line positions, local +Y pointing outward, +Z up; extras `{socket:"dock", width:8, dir:0..3, tags:[...]}`. Two docks mate when positions coincide, directions are opposite, widths and levels are equal. Standard dock width 8 m (6 m clear between parapets); 12 m for grand stairs.
- **Other sockets:** `poi` (needs `radius` clear), `prop_s/m/l` (anchor + radius 1/2/3 m), `spawn` (centre + radius), `landmark`, `light`, `vfx`.
- Tall modules (> 3 m above deck) carry `occluder: true`.
- Every island keeps ≥ 60% of its footprint walkable and at least one disc of radius ≥ 6 m (S), 9 m (M and larger).

**Modules** (triangles are per module after decimation; "shared" = tiling sets + vertex colours, no unique textures)

| # | Module | Footprint (m) | Height | Sockets | Tris | Textures |
|---|---|---|---|---|---|---|
| 1 | `ISL_S_A`, `ISL_S_B` small island | 16 × 16 | underside −8 | 4 docks, 1 poi, 4 prop, 1 spawn | 3–4k | shared |
| 2 | `ISL_M_A`, `ISL_M_B` medium island | 24 × 24 | underside −12 | 4–6 docks, 1 poi, 8 prop, 2 spawn | 5–6k | shared |
| 3 | `ISL_L_A` large plaza base | 40 × 40 | underside −16 | 8 docks, 2 poi, 14 prop, 3 spawn, 1 landmark | 8–10k | shared + trim |
| 4 | `ISL_XL_HUB` central plaza | 56 × 56 | underside −20 | 8–12 docks, 3 poi, 20 prop, 1 landmark | 12–15k | shared + trim |
| 5 | `ISL_LONG_A` mesa | 16 × 40 | underside −12 | 6 docks, 1 poi, 8 prop, 2 spawn | 6k | shared |
| 6 | `ISL_CRYSTAL_M` crystal field base | 24 × 24 | underside −12 | 4 docks, 1 poi, 12 crystal prop, 2 spawn | 6k | shared |
| 7 | `ISL_CANYON_FLOOR` corridor with walls | 16 × 32 | walls +6 | 2 end docks, 2 side docks, 6 prop, 1 spawn | 6k | shared |
| 8 | `BR_STONE_SEG` bridge segment | 8 × 8 | parapet +1 | 2 docks | 600–900 | shared + trim |
| 9 | `BR_STONE_END` abutment | 8 × 4 | — | 2 docks | 500 | shared + trim |
| 10 | `BR_BROKEN_SEG` damaged-rail variant | 8 × 8 | — | 2 docks | 900 | shared |
| 11 | `BR_ARCH_LONG` arched bridge | 8 × 16 | arch below deck | 2 docks | 1.5k | shared + trim |
| 12 | `BR_JUNCTION` pad for L/T bends | 8 × 8 | — | 4 docks | 700 | shared |
| 13 | `STAIR_2M` | 8 × 4 | +1 level | 2 docks | 700 | shared + trim |
| 14 | `STAIR_4M_GRAND` | 12 × 8 | +2 levels | 2 docks (12 m) | 1.5k | shared + trim |
| 15 | `RAMP_ROCK` natural ramp | 8 × 8 | +1 level | 2 docks | 900 | shared |
| 16 | `TEMPLE_GATE` landmark arch | 16 × 8 | +10, occluder | landmark, 2 light | 5k | shared + trim + emissive glyph |
| 17 | `TEMPLE_SHRINE_RUIN` colonnade + dais | 16 × 16 | +8, occluder | 1 poi, 4 prop, 2 light | 8k | shared + trim |
| 18 | `COLONNADE_SEG` | 8 × 4 | +6, occluder | — | 2k | shared |
| 19 | `WALL_RUIN_A/B/C` | 8 × 2 | +2..+4 | — | 800–1.2k | shared |
| 20 | `WALL_RUIN_CORNER` | 4 × 4 | +3 | — | 800 | shared |
| 21 | `ARCH_RUIN` (4 m passable opening) | 8 × 2 | +6, occluder | — | 1.5k | shared |
| 22 | `PILLAR_INTACT`, `PILLAR_BROKEN`, `PILLAR_FALLEN` | 2 × 2, 2 × 2, 2 × 6 | +6 / +2.5 / +1.2 | — | 300–600 | shared |
| 23 | `RUBBLE_S`, `RUBBLE_M` | 2 × 2, 4 × 4 | +1 | — | 200–500 | shared |
| 24 | `STATUE_GUARDIAN` landmark | 4 × 4 | +7, occluder | landmark, vfx | 4k | unique 1024 |
| 25 | `SEAL_DEVICE` (rings, animated or spin extras) | 6 × 6, clear radius 8 | +4 | vfx ×3, light | 4–6k | unique 1024 + emissive |
| 26 | `ALTAR` on dais | 8 × 8 (altar 4 × 2) | +1.5 | vfx, light | 3k | unique 1024 + emissive |
| 27 | `CHEST` (lid clip) | 2 × 2 | +1 | vfx | 800 | unique 512 |
| 28 | `SPAWN_RIFT` (non-blocking ring) | 4 × 4 | — | vfx | 400 | emissive, no texture |
| 29 | `CRYSTAL_CLUSTER_S/M/L` | 2 × 2, 4 × 4, 6 × 6 | +1.5 / +3 / +6 | light (L only) | 150 / 400 / 900 | none (vertex colour + shader) |
| 30 | `CRYSTAL_SHARD_FLOAT` deco | 1 × 1, non-blocking | — | — | 60 | none |
| 31 | `ROCK_FLOAT_S/M/L` sky debris | off-grid | — | — | 100–400 | shared |
| 32 | `ISLAND_BACKDROP_A/B` unreachable silhouettes | off-grid, 60–120 m | — | — | 1–2k | shared, fogged |
| 33 | `BRAZIER`, `BANNER`, `GLYPH_FLOOR` dressing | 1 × 1 to 4 × 4, non-blocking or 1-cell | +0..+2 | light | 100–400 | trim + emissive |

**Characters**

| Asset | Size | Tris | Textures | Rig / clips |
|---|---|---|---|---|
| Mage (player) | 1.8 m | 6–9k | 1024² base + normal + ORM, emissive | 20–25 bones incl. 4–6 robe bones; idle, run, cast, hit, death |
| Golem (elite) | 3 m | 4–6k | 1024² | 8–12 rigid parts, one skinned mesh; idle, walk, slam, death |
| Horde enemies (×3–4 types) | 1–1.5 m | 600–1,200 | 256–512² or vertex colour only | rigid-part or vertex-animation-texture animation for instancing |

**Scene budgets** [E, desktop mid-range GPU, to be validated by benchmark]

- Static world: ≤ 450k triangles total per map; ≤ 150 draw calls after instancing/batching.
- Visible at once including enemies and VFX: ≤ 800k triangles, ≤ 300 draw calls.
- Textures: 4 shared sets at 1024² (main stone optionally 2048²), 1 trim sheet, 6–8 unique 1024² sets; ≤ 256 MB GPU without KTX2, well under 100 MB with it.
- Lights: one directional (dusk sun) with shadows, hemisphere/environment light; emissive + bloom for crystals, braziers and glyphs; at most 4–6 dynamic point lights near the player.

---

## Sources

Checked today:
- GitHub REST API (`api.github.com/repos/<owner>/<repo>`) for every repository in section C.
- three.js GLTFLoader source: https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/jsm/loaders/GLTFLoader.js
- Blender 5.2 LTS release page (released 2026-07-14): https://www.blender.org/releases/5-2/
- Blender Python API change log and release notes (search snippets only; pages returned 403): https://docs.blender.org/api/5.2/change_log.html , https://developer.blender.org/docs/release_notes/5.2/python_api/ , https://developer.blender.org/docs/release_notes/5.0/python_api/
- Blender glTF add-on manual (search snippets only): https://docs.blender.org/manual/en/5.2/addons/import_export/scene_gltf2.html
- recast-navigation-js and navcat READMEs (search snippets): https://github.com/isaac-mason/recast-navigation-js , https://github.com/isaac-mason/navcat
- iRender article on headless EEVEE (secondary, unconfirmed claim): https://irendering.net/eevee-next-headless-dilemma-cloud-render-farm-guide/
- Local probes of Blender 5.2.2 LTS (API names, bake, export, render timings).

Known references, not re-read today:
- bryc, PRNGs and hashes in JavaScript: https://github.com/bryc/code/blob/master/jshash/PRNGs.md
- R. Bridson, "Fast Poisson Disk Sampling in Arbitrary Dimensions" (SIGGRAPH 2007)
- Red Blob Games, flow-field pathfinding for tower defence: https://www.redblobgames.com/pathfinding/tower-defense/
- E. Emerson, "Crowd Pathfinding and Steering Using Flow Field Tiles", Game AI Pro (2013)
- Boris the Brave, "Wave Function Collapse tips and tricks": https://www.boristhebrave.com/2020/02/08/wave-function-collapse-tips-and-tricks/
- Blender licence FAQ: https://www.blender.org/about/license/
