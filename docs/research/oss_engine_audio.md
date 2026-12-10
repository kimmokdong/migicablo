# Engine / performance / audio technology research

Research date: 2026-12-10. Scope: 3D magic survivors-like roguelite, desktop browsers, Three.js + TypeScript + Vite, single-player, client-only, static hosting. Load target: 300-600 enemies late game (stress 1000), ~5000 projectiles/pickups, 1080p60 on a mid-range gaming PC.

## 0. How to read this report

**Decisions already fixed by the coordinator (not re-litigated here):** three 0.187 with `WebGLRenderer`, Vite 8, TypeScript 7, plain DOM + CSS UI, Playwright 1.65 driving installed Chrome, hand-rolled struct-of-arrays simulation separated from rendering.

**Provenance of the facts below**

- Versions, publish dates and npm license fields: read from the npm registry on 2026-12-10.
- Stars, last push, archived flag, license: read from the GitHub API on 2026-12-10. The license there is GitHub's detection of the repo's LICENSE file. I opened the license file directly only for idb-keyval (Apache-2.0 confirmed).
- **stats-gl has no LICENSE file that GitHub detects** (API returns null, `LICENSE` on `main` is a 404); its `package.json` says MIT. It is a dev-only tool here, so the risk is low, but it should not be shipped in the production bundle.
- Benchmark numbers quoted from noctjs/ecs-benchmark are old (Node 17, library versions unstated). They show the shape of the difference, not current absolute figures.
- **Every timing or budget figure marked "estimate" is my reasoning, not a measurement.** Nothing was installed or run for this report. Section 10 lists the micro-benchmarks that should replace those estimates.
- Not checked: star counts for TypeScript and Vitest, the ZzFXM npm version, the exact Rolldown option name for manual chunk groups, and Playwright's current default Chromium argument list.

Verdict key: **ADOPT** = use as a dependency. **ADAPT** = take the idea or use it in a limited/optional role. **REJECT** = do not use.

---

## 1. Entity architecture

### Library records

| Library | Repo | Stars | Latest version (published) | Last push | License | Verdict |
|---|---|---|---|---|---|---|
| bitECS | https://github.com/NateTheGreatt/bitECS | ~1.55k | 0.4.0 (2025-12-06) | 2026-08-24 | MPL-2.0 | REJECT as dependency, ADAPT ideas |
| miniplex | https://github.com/hmans/miniplex | ~1.07k | 2.0.0 (2023-07-16) | 2026-04-05 | MIT | REJECT |
| becsy | https://github.com/LastOliveGames/becsy | ~300 | @lastolivegames/becsy 0.16.1 (2026-10-02) | 2026-10-02 | MIT | REJECT |
| Hand-rolled SoA + pools | n/a | n/a | n/a | n/a | n/a | **ADOPT** (already decided) |

**bitECS 0.4.0.** A full TypeScript rewrite. Components are now plain objects that you allocate yourself (`const Position = { x: [], y: [] }`); the library supplies entity IDs, queries (`query(world, [A, B])`, `Not/Or`, `asBuffer` returning a `Uint32Array`), observers, relations and prefabs. `addComponent` argument order changed to `(world, eid, component)`; the old API lives under `bitecs/legacy`. Reasons to reject as a dependency:
- In 0.4 you bring your own stores, so what the library adds is entity bookkeeping and queries. With three fixed archetypes (enemy, projectile, pickup) we need neither.
- MPL-2.0 is file-level copyleft. It is usable, but it is the only non-permissive license in the candidate set.
- One global entity index means sparse component arrays unless we add our own dense packing, which is the thing we wanted the library to do.

**miniplex 2.0.0.** Entities are plain JS objects in arrays. Pleasant API, but object-per-entity means GC pressure and pointer chasing, and there has been no release since July 2023.

**becsy 0.16.1.** Typed-buffer-backed, designed for multithreading, still 0.x after years, small community. Too much framework for a single-threaded loop.

**Benchmark shape** (noctjs/ecs-benchmark README, Node 17, ops/s): bitecs `packed_5` 335k / `simple_iter` 116k; miniplex 109k / 36k; becsy 103k / 28k. SoA iteration is roughly 3x the object-based libraries. A hand-rolled dense SoA loop has no query step at all, so it is at or above the bitecs figure. On churn (`entity_cycle`, `add_remove`) bitecs is slow (1.6k / 2.3k ops/s), which matters for a game that spawns and kills thousands of projectiles per second; a pool with swap-remove is O(1).

### Recommendation

One pool per archetype, fixed capacity, dense `[0, count)` range, swap-remove on death, generation counter for stable handles. No generic ECS.

```ts
// sim/pools/enemies.ts — no imports from three, DOM or Web Audio
export const MAX_ENEMIES = 1536;          // stress target 1000 + headroom

export interface EnemyPool {
  count: number;
  // hot: touched every tick by movement / separation / collision
  x: Float32Array;  z: Float32Array;       // position on the ground plane
  px: Float32Array; pz: Float32Array;      // previous tick position (render interpolation)
  vx: Float32Array; vz: Float32Array;
  radius: Float32Array;
  speed: Float32Array;
  // warm
  hp: Float32Array;
  type: Uint8Array;                        // index into EnemyDef table
  flags: Uint16Array;                      // bit0 flying, bit1 elite, bit2 boss, bit3 ignoresSeparation ...
  status: Uint8Array;                      // bit0 burn, bit1 freeze, bit2 shock, bit3 curse
  statusT: Float32Array;                   // MAX_ENEMIES * 4, remaining seconds per status
  // presentation inputs written by the sim, read by the renderer
  flash: Float32Array;                     // 1 on hit, decays in sim time
  dissolve: Float32Array;                  // 0..1 during death, entity is removed at 1
  yaw: Float32Array;
  seed: Float32Array;                      // per-entity phase for procedural animation
  // identity
  id: Uint32Array;                         // stable id = (generation << 16) | slot
  slotOfId: Int32Array;                    // id slot -> dense index, -1 if dead
}
```

Rules:
- **Swap-remove** in a dedicated "reap" step at the end of the tick, never mid-system. Anything that stores a reference to another entity stores the stable `id` and validates the generation on use (homing projectiles, chain lightning, DoT sources).
- **Projectiles** (cap 4096): `x, z, y, vx, vz, radius, damage, ttl, pierceLeft, type, ownerSpell, hitMask`. For pierce, keep a small ring of the last 8 enemy ids hit per projectile (`Uint32Array(cap * 8)`) so the same enemy is not hit twice.
- **Pickups** (cap 6144): `x, z, value, type, state (idle / magnetised), seed`. When the cap is reached, new XP is folded into the nearest existing gem (or one "overflow" gem), which keeps both sim and draw cost bounded.
- **Damage numbers, particles, decals** are presentation pools owned by the render layer, fed by sim events. They are not sim state.
- Definitions (`EnemyDef`, `SpellDef`) are plain readonly tables indexed by `type`. Behaviour is a `switch` on a small behaviour enum inside one loop per system, not a callback per entity.
- No allocation inside the tick. Scratch buffers are module-level typed arrays.

Memory: the enemy pool above is about 1536 x ~70 bytes, roughly 110 kB. All pools together stay under 1 MB.

---

## 2. Rendering many animated enemies

### Library and technique records

| Option | Repo | Stars | Latest (published) | License | Verdict for enemies |
|---|---|---|---|---|---|
| `InstancedBufferGeometry` + custom instanced attributes (three core) | https://github.com/mrdoob/three.js | ~120.8k | three 0.187.0 (r187, 30 Oct 2026) | MIT | **ADOPT** |
| `THREE.InstancedMesh` (three core) | same | same | same | MIT | ADAPT (fine for static props; carries a 16-float matrix we do not need) |
| `THREE.BatchedMesh` (three core) | same | same | same | MIT | REJECT for enemies, ADAPT for static scenery |
| InstancedMesh2 | https://github.com/agargaro/instanced-mesh | ~490 | @three.ez/instanced-mesh 0.3.16 (2026-07-26), peer three >=0.159 | MIT | REJECT for enemies, optional for static props |
| OpenVAT (Blender add-on) | https://github.com/sharpen3d/openvat | ~290 | Blender extension | GPL-3.0 (tool) | ADAPT later, only if an enemy needs authored deformation |
| three-vat | https://github.com/manthrax/three-vat | 3 | n/a | none listed | REJECT |
| Instanced skinned mesh (InstancedMesh2 `initSkeleton`/`setBonesAt`, others) | see above | | | | REJECT (no skeletons in this game) |

Notes:
- **InstancedMesh2** adds per-instance frustum culling, BVH, LOD, shadow LOD, per-instance uniforms, sorting and skinning. Its BVH is documented as best for mostly static instances. Our enemies all move every tick and the survivors camera sees nearly every live enemy, so its main features buy little. The repo is very active (several merged PRs in December 2026), and the released 0.3.16 is the `WebGLRenderer` line; a `WebGPURenderer` version was announced in October 2026 and I found no release of it. Good fallback if we later want thousands of static decorations with culling and LOD.
- **BatchedMesh** is meant for many different geometries sharing one material (multi-draw). It supports per-instance colour but not arbitrary per-instance attributes, so the hit-flash/dissolve/status channel would need a side data texture. r187 still lists BatchedMesh bug fixes (matrix memory leak, draw ranges). Use it only for static scenery variety.
- **VAT.** The technique is sound (positions per frame in a texture, sampled in the vertex shader), but our four enemy families can all be animated analytically, which costs no texture memory and no bake step. OpenVAT is GPL-3.0; that covers the add-on and its sample decoder shaders, so if we ever use it we write our own decoder rather than copying theirs.

### Recommended approach: rigid parts, procedural vertex-shader animation, one draw call per enemy archetype

The enemy designs (crystal swarms, orbs with rings, golems made of floating parts, void blobs) are rigid pieces plus simple motion. That is the cheapest possible case.

**Geometry.** For each archetype, merge all parts into one `BufferGeometry` at load, adding per-vertex attributes:
- `aPart` (uint8): part index, 0-7.
- `aPivot` (vec3): the part's rest pivot, so each part can rotate about its own centre.

**Per-part motion parameters** are uniforms: `uPartOrbit[8]` (radius, angular speed, phase offset, tilt), `uPartBob[8]` (amplitude, frequency, phase offset), `uPartSpin[8]` (axis xyz, speed). The vertex shader builds the part transform from `aPart`, the uniforms, and per-instance phase. Examples:
- Crystal swarm: 5-7 shards orbiting a centre with individual bob; shards fan outward during the attack windup.
- Orb with rings: sphere plus 2 torus parts spinning on different axes.
- Golem: torso, head, two fists, two feet; fists and feet bob in opposite phase scaled by movement speed, which reads as a walk cycle with no skeleton.
- Void blob: one part, vertex displacement along the normal with 2-3 summed sines of position and time; normals recomputed from the analytic derivative or left soft (acceptable on a dark, emissive material).

**Per-instance data**, one `InstancedInterleavedBuffer` per archetype (12 floats per instance):

| Attribute | Contents |
|---|---|
| `iPosYaw` vec4 | x, y, z, yaw (y from the heightfield, plus hover offset for flyers) |
| `iAnim` vec4 | scale, phase seed, locomotion speed 0..1, attack/windup 0..1 |
| `iFx` vec4 | hit flash 0..1, dissolve 0..1, status bits as a float (burn/freeze/shock/curse), palette index (elemental variant) |

No `instanceMatrix`: the shader composes translation + yaw + uniform scale. Per frame, the render layer walks the enemy pool once, buckets by `type`, writes interpolated values (`mix(prev, cur, alpha)`) into each archetype's buffer, sets `geometry.instanceCount`, and marks the buffer for upload with an update range covering only the live instances. At 1000 enemies that is 12k floats, 48 kB per frame in total.

**Material.** `MeshLambertMaterial` (or a toon variant) patched once per archetype through `onBeforeCompile`, with a fixed `customProgramCacheKey`. Patching a built-in material keeps fog, lights and tone mapping consistent with the rest of the scene. A raw `ShaderMaterial` is the alternative if the look is fully stylised/unlit. Fragment-stage effects:
- **Hit flash:** `color = mix(color, vec3(1.0), flash)`; add a little emissive so it survives tone mapping. The sim sets `flash = 1` on damage and decays it over ~90 ms.
- **Dissolve:** `if (noise(worldPos * k + seed) < dissolve) discard;` plus an emissive rim where `noise - dissolve < 0.05`. `discard` keeps the mesh in the opaque pass, so no sorting and no blending cost.
- **Freeze / burn / shock / curse:** decode the status bits; freeze = desaturate and add blue-white fresnel rim, and the vertex shader multiplies animation speed by 0 so the enemy visibly stops; burn = orange emissive flicker driven by time and seed.
- **Elemental variant:** `uPalette[16]` (vec3 pairs: base and emissive) indexed by the palette index. One geometry and one program serve every colour variant.

**Draw-call budget (estimate).** 10-15 enemy archetypes on screen = 10-15 draws. Plus one each for blob shadows, gems, projectiles per material, particles, damage numbers, ground, scenery batches. Target under 100 draw calls and under 1M triangles per frame. Enemy triangle budget: 150-400 triangles per enemy, so 1000 enemies is at most 400k triangles.

**Shadows.** Do not render enemies into a shadow map: a depth pass would need a matching `customDepthMaterial` with the same vertex animation and doubles the enemy draw cost. Use one instanced, soft, dark blob quad per enemy on the ground (one draw call, drawn after the ground with depth write off). Reserve a real shadow map for the player and bosses if wanted.

**Frustum culling and LOD.**
- Set `frustumCulled = false` on instanced enemy meshes. Three culls an instanced mesh by one bounding sphere for the whole batch, which is either wrong or useless here.
- The sim already keeps enemies near the player (despawn or reposition beyond a ring), so nearly every live enemy is on screen. A cheap optional filter: when filling the instance buffer, skip instances outside the camera's ground-plane footprint expanded by a margin (a 2D rectangle test per enemy).
- Geometry LOD is not needed at these triangle counts. The useful LOD is **animation and effect LOD**: above ~700 visible enemies, drop the blob-shadow for the farthest ones and cap secondary particle emission.
- Fill-rate from additive spell effects is the real GPU risk, not enemy vertices. See section 8 for dynamic resolution.

**Other instanced batches (same pattern, all one draw call each):**
- XP gems: `iPos` vec3 + `iSeed`; spin, bob and sparkle in the shader. 6k instances is trivial.
- Projectiles: camera-facing quads or small meshes, per-instance `pos, dir, size, colour, age`.
- Particles: CPU pool in typed arrays for now (cap ~8k), additive, soft, one atlas. Budget by spell, not globally unlimited.
- Damage numbers: see section 6.

---

## 3. Spatial partitioning, collision, pathfinding

### Library records

| Library | Repo | Stars | Latest (published) | License | Verdict |
|---|---|---|---|---|---|
| rbush | https://github.com/mourner/rbush | ~2.8k | 4.0.1 (2024-08-21) | MIT | REJECT |
| flatbush | https://github.com/mourner/flatbush | ~1.6k | 4.9.0 (2026-11-26) | ISC | REJECT (optional for static, irregular obstacles) |
| detect-collisions | https://github.com/Prozi/detect-collisions | ~260 | 10.10.2025 (2025-10-02) | MIT | REJECT |
| Rapier JS | https://github.com/dimforge/rapier.js (archived; bindings moved into https://github.com/dimforge/rapier, ~6.3k stars) | ~700 | @dimforge/rapier3d-compat 0.21.0 (2026-09-25) | Apache-2.0 | REJECT |
| cannon-es | https://github.com/pmndrs/cannon-es | ~2.1k | 0.20.0 (2022-08-12), last push 2024-01 | MIT | REJECT (unmaintained) |
| Jolt (JoltPhysics.js) | https://github.com/jrouwe/JoltPhysics.js | ~600 | jolt-physics 1.1.2 (2026-11-21) | MIT | REJECT |
| Hand-rolled uniform grid | n/a | | | | **ADOPT** |

Why not the libraries:
- **rbush** is a dynamic R-tree of JS objects. With every enemy moving every tick, a full grid rebuild is cheaper than tree maintenance, and the tree allocates.
- **flatbush** is a static packed R-tree in typed arrays with a fast bulk build. It would be a reasonable index for static obstacles of very mixed sizes. Our obstacles live on the same tile grid as the flow field, so a tile bitmap already answers "is this blocked".
- **detect-collisions** does polygon SAT on a BVH with object-based bodies. We only need circles.
- **Physics engines.** The coordinator's guess is right: not justified. Enemies are kinematic agents that steer and softly push apart; projectiles are circles moving in straight lines or simple curves. Nothing needs a constraint solver, stacking, or continuous rigid-body dynamics. A WASM engine adds a large binary, an async init, a JS-to-WASM call per body per tick, a second copy of all positions, and a determinism story we do not control (Rapier ships a separate `-deterministic` build for that reason). If one feature later needs real physics (for example ragdoll debris), keep it cosmetic and isolated.

### Uniform grid in typed arrays (counting-sort build)

The world is a bounded arena or a window that follows the player. Use a dense grid; if the world becomes unbounded, hash the cell coordinate (`((cx * 73856093) ^ (cz * 19349663)) & (N - 1)`) into the same structure.

```ts
// sim/spatial/grid.ts
export interface Grid {
  cellSize: number; invCell: number;
  cols: number; rows: number; originX: number; originZ: number;
  cellStart: Uint32Array;   // cols*rows + 1 ; prefix sums
  items: Uint16Array;       // dense entity indices sorted by cell
  cellOf: Uint32Array;      // scratch: cell index per entity
}
// build: (1) cellOf[i] = cell of entity i, count per cell
//        (2) prefix-sum counts into cellStart
//        (3) scatter i into items[cellStart[c] + cursor[c]++]
```

- Rebuild from scratch every tick. Two linear passes; no per-cell arrays, no allocation.
- **Cell size** = the diameter of the largest common enemy (about 2x the common radius, e.g. 2.0 m). Then any overlap partner of a normal enemy is in the 3x3 neighbourhood.
- **Large bodies** (bosses, radius above half a cell) go in a short separate list that every query also checks by brute force. This keeps the cell size small.
- Entities are inserted by centre only.
- Size example: a 128 m x 128 m window at 2 m cells = 4096 cells; `cellStart` 16 kB.

**Queries**
- `queryCircle(x, z, r, out: Uint16Array): number` iterates the cells overlapped by the circle's AABB and distance-tests candidates. Used by AoE, explosions, auras, chain-lightning target search, nearest-enemy targeting (expanding ring search with early exit).
- **Projectile vs enemy:** each projectile queries the cells under its swept circle for this tick. If `speed * dt` exceeds a cell, sub-step or walk the cells along the segment. Estimate: 4000 projectiles x about 9 cells x a few enemies each is on the order of 10^5 distance tests per tick, well under 1 ms.
- **Player vs pickups:** no grid. One loop over the pickup pool comparing squared distance to the magnet radius is ~6k comparisons per tick. Gem merging (when near the cap) runs at 2 Hz and can use a coarse grid.
- **Enemy vs player:** direct loop over enemies; no grid needed.

**Crowd separation (soft circle vs circle)**
- Iterate each cell against itself and its 4 "forward" neighbours (E, SW, S, SE) so every pair is visited once.
- For an overlapping pair, push each apart along the centre line by `overlap * 0.5 * stiffness` (stiffness 0.3-0.5), weighted by inverse mass so elites and bosses shove fodder aside. This is positional correction, not impulses, so it cannot explode.
- Cap accumulated push per enemy per tick (for example 0.5 x radius) to avoid jitter in dense packs. Identical positions get a deterministic nudge derived from the two indices.
- Flyers and ghosts skip separation via a flag.
- Run at 30 Hz (every other tick) or alternate halves of the grid per tick. The crowd reads the same.
- Estimate: 1000 enemies with about 6-10 neighbours each is roughly 10^4 pair tests, a few tenths of a millisecond.
- Boid alignment/cohesion are not needed; seek (flow field) + separation gives the survivors look. Add a small tangential component when blocked by a neighbour so the horde wraps around the player instead of queueing.

### Flow field toward the player

- **Grid:** 1 m tiles in a window around the player (e.g. 128 x 128), re-centred when the player moves more than about 16 tiles from the centre. Tile data: `cost: Uint8Array` (255 = blocked, 1 = open, 2-8 = slow terrain), `height: Float32Array` (or a sampled heightfield).
- **Height:** an edge between two tiles is impassable for walkers when the height step exceeds the walkable step (e.g. 0.6 m), and costs extra in proportion to slope below that. Flyers ignore the field and seek directly.
- **Integration field:** shortest-path distance from the player's tile. With uniform costs use BFS over a ring buffer in an `Int32Array`. With weighted terrain use Dial's bucket queue (costs are small integers), which stays O(n) and allocation-free. 8-connected, no cutting corners past blocked diagonals. Store in `Uint16Array`.
- **Direction field:** per tile, the unit vector toward the lowest-distance neighbour, stored as two `Int8Array`s (or one byte angle). Enemies sample it with bilinear interpolation of the four surrounding tiles, which removes the 8-direction look.
- **Update rate:** recompute when the player enters a new tile, limited to 5-10 Hz. Estimate: 16k tiles of BFS is a few tenths of a millisecond; time-slice across ticks if a larger window is used.
- **Close range:** within about 3 tiles and with clear line of sight (a short Bresenham test on the cost grid), steer straight at the player; this avoids grid artefacts where they are most visible.
- **Outside the window:** direct seek, or teleport/respawn the enemy onto the spawn ring.
- **Static obstacles vs enemies:** resolve by testing the target tile and sliding along the blocked axis. Circle-vs-tile is enough; no polygon collision.
- **Simulation is 2D** (x, z). `y` is derived for rendering from the heightfield plus a hover offset. Projectile hits may add a height-band check for flyers vs ground spells.

---

## 4. Game loop, determinism, headless simulation

### Fixed timestep

- Sim tick is a constant `DT = 1/60`. `requestAnimationFrame` accumulates real elapsed time (clamped to 100 ms) into an accumulator; while `acc >= DT`, run `sim.step(input)`. Cap at 4 steps per frame and drop the remainder to avoid a spiral of death.
- Render with `alpha = acc / DT` and interpolate positions from the `px/pz` arrays. This is what keeps motion smooth on 120/144 Hz displays.
- `dt` passed to systems is always the constant. All time-based effects below change **how many ticks run**, never the size of a tick. That is the property that keeps the sim deterministic.

### Pause, hit-stop, time scale

| Feature | Mechanism |
|---|---|
| Pause (menu, level-up choice, tab hidden) | Stop accumulating. Render keeps drawing the last interpolated state; UI and menu audio stay live. Auto-pause on `visibilitychange`. |
| Hit-stop | A real-time counter (e.g. 40-80 ms on big hits). While it is positive, accumulate nothing. Camera shake, flash and particles run on the presentation clock, so the freeze has life in it. Rate-limit it (at most one per ~250 ms) or a horde game stutters permanently. |
| Slow motion / time scale | `acc += realDt * timeScale`. Ticks stay `DT`. |
| Fast-forward (debug, headless) | Run N ticks per frame, or in headless mode run with no frame at all. |

Two clocks: `sim.tick` (integer, the only time the sim may read) and a presentation clock (real seconds) for UI, VFX-only animation and audio.

### Determinism rules

1. **Seeded PRNG only.** A small integer generator (sfc32, mulberry32 or xoshiro128**), about 15 lines, no dependency. Separate streams derived from the run seed: `spawn`, `loot`, `combat` (crits, spread), `levelup` (choice rolls). Cosmetic randomness (particle jitter, sound variation) uses a different, non-sim generator so that changing visuals never changes outcomes.
2. No `Math.random`, `Date.now`, `performance.now` inside `sim/`. Enforce with a lint rule or a grep check in CI.
3. Iteration order is index order over dense pools. Swap-remove is deterministic as long as reaping happens in one place in a fixed order.
4. Input is a per-tick struct (`moveX, moveZ, aimX, aimZ, buttons`), quantised (e.g. to int8). The run is fully defined by `(buildVersion, seed, input log, choices)`.
5. Floating point: `+ - * / Math.sqrt` are exactly specified by IEEE 754 and identical everywhere. `Math.sin/cos/atan2/pow/exp` are not guaranteed bit-identical across JS engines or versions. Node and Chrome both use V8, so headless-vs-browser agreement is likely on matching versions, but for replays that must survive browser updates use a lookup-table `sin/cos` and avoid `pow/exp` in sim code. Storing state in `Float32Array` rounds deterministically.
6. A state hash (FNV-1a over the hot typed arrays) every N ticks, logged in dev builds, makes divergence between browser and headless runs detectable on the tick it happens.

### Headless fast simulation for balance testing

Architectural constraints that make it possible:
- `src/sim/**` imports nothing from `three`, the DOM, Web Audio, or `src/render|audio|ui`. It may import `src/content/**` (pure data tables) and `src/shared/**` (math, PRNG).
- The sim communicates outward only through (a) its typed-array state, which the renderer reads, and (b) an **event queue** written during the tick (`hit`, `kill`, `pickup`, `cast`, `levelUp`, `playerHurt`, ... as fixed-width records in typed arrays). Render, audio and UI consume and clear it once per frame. Headless runs either ignore it or aggregate it into statistics.
- The sim never waits on assets. Collision radii, heights and the obstacle map are data, not derived from loaded meshes.
- Level-up choices and other "UI decisions" enter the sim as input records, so a bot can supply them.
- Public surface: `createSim(seed, config)`, `sim.step(input)`, `sim.state`, `sim.events`, `sim.hash()`.

Running it:
- **Node:** current Node LTS runs erasable-syntax TypeScript directly, so with `erasableSyntaxOnly` on (no `enum`, no `namespace`, no parameter properties) a `node scripts/balance.ts --seeds 200 --build fire-crit` needs no extra tooling. Verify against the Node version in use; `vitest` covers the test side in any case.
- **Web Worker:** the same module in a worker pool gives an in-browser balance page and keeps the main thread free.
- **Bot policy:** a pure function `(state) -> input`. Start simple: move away from the local enemy-density gradient, bias toward gem clusters, pick upgrades by a weighted table per build archetype.
- **Outputs per run:** survival time, level curve, DPS by spell, damage taken by source, kills per minute, peak entity counts, and per-system tick time. Aggregate over 100+ seeds per build.
- Expectation (estimate): with no rendering, a 20-minute run (72k ticks) should finish in seconds, not minutes. Measure it early; it is also the cheapest performance regression test for sim code.

---

## 5. Audio

### Library records

| Library | Repo | Stars | Latest (published) | License | Verdict |
|---|---|---|---|---|---|
| Web Audio API (native) | n/a | | | | **ADOPT** |
| Tone.js | https://github.com/Tonejs/Tone.js | ~15.0k | tone 15.1.22 (2025-04-27) | MIT | REJECT as dependency, ADAPT its scheduling ideas |
| howler.js | https://github.com/goldfire/howler.js | ~25.5k | howler 2.2.4 (2023-09-19) | MIT | REJECT |
| ZzFX | https://github.com/KilledByAPixel/ZzFX | ~830 | zzfx 1.4.0 (2026-10-01) | MIT | ADAPT (placeholder blips during prototyping only) |
| ZzFXM | https://github.com/keithclark/ZzFXM | ~470 | npm version not checked; last push 2023-12 | MIT | REJECT |
| jsfxr | https://github.com/chr15m/jsfxr | ~490 | jsfxr 1.4.1 (2026-05-05) | Unlicense (repo); npm field empty | REJECT |
| Elementary Audio | https://github.com/elemaudio/elementary | ~530 | @elemaudio/core 4.0.1 (2024-12-10), web-renderer 4.0.3 | MIT | REJECT |

- **Tone.js** is a full synth/transport framework. It would work, but it is a large dependency for what amounts to about 800 lines of our own code, it wraps every node in its own object model, and its last npm release is April 2025. Its lookahead `Transport` design is worth copying.
- **howler.js** plays audio files. We have none; if we add a few recorded samples later, `decodeAudioData` + `AudioBufferSourceNode` is ten lines.
- **ZzFX / jsfxr / sfxr variants** generate one oscillator plus noise with an envelope: recognisably 8-bit. That is the sound the brief says to avoid. ZzFX is fine as a temporary stand-in because it is under 1 kB.
- **ZzFXM** is a tracker player on top of ZzFX: chiptune by construction.
- **Elementary** is a functional DSP graph running in an AudioWorklet (WASM). Powerful, but it adds a runtime, and the packages have not been published since December 2024. Reconsider only if native nodes prove too limiting.

### Engine design (pure Web Audio)

**Routing**

```
voice -> voiceGain -> StereoPanner -> categoryBus (sfx | ui | ambience)
                                   \-> reverbSend(short | long) -> Convolver -> reverbReturn
musicLayer[n] -> layerGain -> musicBus -> duckGain
all buses -> master preGain -> DynamicsCompressor (glue) -> DynamicsCompressor (limiter) -> destination
```

- Glue compressor: threshold about -18 dB, ratio 3-4, attack 5 ms, release 250 ms.
- Limiter stage: threshold -3 dB, knee 0, ratio 20, attack 1 ms, release 100 ms. `DynamicsCompressorNode` is not a true brick-wall limiter and applies its own make-up gain, so keep bus levels conservative (peaks near -6 dBFS before it). A small AudioWorklet limiter can replace it later if needed.
- Volume sliders map to the bus gains with a squared or dB curve, not linear.

**The key performance decision: render SFX offline, play them as buffers.** A rich sound built live costs 8-20 nodes per voice. A horde game triggers hundreds of hits per second. So:
1. Each SFX is a **recipe**: a function `(ctx: BaseAudioContext, variant, rng) => void` that builds a node graph.
2. At load (behind the loading screen, after the first user gesture), render each recipe 3-5 times with different seeds in an `OfflineAudioContext` into `AudioBuffer`s. Offline rendering runs far faster than real time.
3. At play time a voice is `AudioBufferSourceNode -> Gain -> StereoPanner`, with random variant, `detune` of about +/-80 cents and gain +/-2 dB. That is cheap enough for dozens of simultaneous voices.
4. The same recipe code can run live for the few sounds that need continuous control (a channelled beam, a boss charge-up).

**Synthesis techniques for rich, non-chiptune sound**

| Technique | How | Used for |
|---|---|---|
| Layered transients | 2-10 ms noise click through a band-pass, plus a sine "thump" swept 160 -> 50 Hz over 80 ms, plus body, plus tail | every impact; the transient is what makes hits read through a dense mix |
| Filtered noise | white/pink/brown noise buffers into `BiquadFilter` (band-pass or low-pass) with enveloped cutoff and Q | fire, wind, whooshes, debris, hats |
| FM | modulator `OscillatorNode` -> `Gain` (index) -> carrier `frequency`; envelope the index, not only the amplitude; inharmonic ratios (1:1.41, 1:2.76, 1:5.4) for bells and glass, integer ratios for plucks and bass | ice, arcane chimes, pickups, level-up |
| Detuned stacks | 3-7 saw/triangle oscillators +/-5-15 cents into a resonant low-pass sweep | void/dark spells, pads |
| Waveshaping | `WaveShaperNode` with a tanh curve, 2x oversample | lightning crackle, boss roars, grit on bass |
| Comb / short feedback delay | `DelayNode` 1-10 ms with feedback gain 0.6-0.9 | metallic zaps, resonant "energy" tone |
| Granular | pre-render a source buffer, then schedule 20-60 grains of 5-40 ms with random offset, pitch (+/-1 octave) and pan over 100-300 ms, each with a short fade window | ice shatter, crystal swarm death, magical shimmer |
| Convolution reverb | `ConvolverNode` with a generated impulse response (below) | space and tail for everything |
| Chorus / stereo width | two modulated `DelayNode`s (10-25 ms, LFO 0.3-0.8 Hz), opposite pans | pads, arcane sustains |

**Generated impulse responses.** Fill a stereo buffer with seeded noise multiplied by an exponential decay (`exp(-6.9 * t / T60)`), with independent noise per channel for width. Darken the tail by rendering the noise through a low-pass whose cutoff falls over time (do this in an `OfflineAudioContext`). Add 10-20 ms of pre-delay and 4-6 discrete early taps. Keep two: a short room (T60 about 0.4 s) for combat and a long cavern/hall (2-2.5 s) for pads, level-up and boss events. Convolver cost grows with IR length, so stop at two convolvers and about 2.5 s.

**Example recipes**
- Fireball cast: brown-noise whoosh through a band-pass sweeping 300 -> 2000 Hz (150 ms), an FM "ignite" pop, low sine bloom at 90 Hz. Impact: noise burst through a low-pass with fast decay, sub thump, a few random crackle impulses, long reverb send.
- Ice shard: inharmonic FM bell partials with 120 ms decay, a high-passed (6 kHz) noise shimmer, granular shatter on kill.
- Lightning: 30 ms high-passed noise through the waveshaper, comb filter at 2-4 ms for the zap pitch, delayed sub boom, short reverb.
- Void/arcane: reverse-envelope swell of detuned saws through a rising low-pass, chorus, long reverb; a pitched-down FM hit at the end.
- XP gem pickup: triangle/sine pluck. Pitch climbs a pentatonic ladder in the current music key with the pickup streak and resets after about 0.6 s of no pickups. Retrigger limit about 40 ms.
- Level-up: arpeggiated chord in the music key, shimmer through the long reverb, music ducked.

**Variation, voice limiting, priority**
- Random variant + detune + gain on every trigger; never play the identical buffer at identical pitch twice in a row.
- Per-sound limits: max concurrent instances (e.g. enemy hit 4, enemy death 4, gem 2) and a minimum retrigger interval (30-60 ms).
- **Aggregation:** the audio layer reads the sim event queue once per frame. N identical events in one frame become one voice with gain scaled by about `1 + 0.15 * log2(N)` and a slight pitch lift. This is the single most effective control for a horde game.
- Global cap of about 32-40 voices. Priority classes: player hurt / level-up / boss telegraph > player spell casts > impacts and deaths > pickups > ambience. When full, steal the oldest voice of the lowest class with a 5-10 ms fade to avoid clicks.
- Envelope hygiene: never jump a gain; use `setTargetAtTime` or ramps. `exponentialRampToValueAtTime` cannot reach 0, so ramp to 0.0001 and then stop the node.

**Spatialisation.** `StereoPannerNode` with `pan = clamp(dxOnScreen / halfViewWidth, -1, 1) * 0.7`, plus manual distance gain and a gentle distance low-pass for far events. Do not use `PannerNode` with HRTF: it is expensive per voice and a top-down camera gains nothing from it.

**Sidechain ducking.** Web Audio's compressor has no external sidechain input, so duck by automation: on a big event, `duckGain.gain.setTargetAtTime(0.45, t, 0.015)` then back to 1 with a 0.25-0.4 s time constant. For a "pumping" feel, apply a small scheduled dip to the pad layer on every kick.

### Procedural adaptive music

**Scheduler.** The standard two-clock pattern: a 25 ms timer looks ahead 100-200 ms and schedules notes on `ctx.currentTime`. Musical time (bar, beat, sixteenth) is derived from the audio clock, never from frames. Hidden tabs throttle timers to about 1 s, so pause music with the game on `visibilitychange`.

**Material.** One tempo per stage (roughly 96-126 BPM), one mode per stage (Dorian or Aeolian for normal play, Phrygian or Locrian colour for bosses). A seeded generator picks a 4-8 bar chord cycle from a small Markov table over modal degrees and derives bass and arpeggio patterns from it (Euclidean rhythms give varied but coherent percussion and ostinato patterns). The seed can be the run seed, so each run has its own theme while the cosmetic PRNG stays separate from sim streams.

**Layers (vertical remixing)**

| Layer | Content | Enters at intensity |
|---|---|---|
| L0 pad | 3-voice detuned triangle/saw chords, slow low-pass LFO, long reverb | 0.0 (always) |
| L1 pulse | sub bass on roots, soft side-chained to the kick | 0.15 |
| L2 percussion A | synth kick (sine drop), filtered-noise hat, sparse | 0.3 |
| L3 ostinato | FM pluck arpeggio on chord tones, 8ths then 16ths | 0.45 |
| L4 percussion B | toms/taiko-style filtered noise + low sine, fills at bar ends | 0.6 |
| L5 lead / choir stab | sparse modal motif, brighter filter | 0.8 |
| Boss overlay | mode swap, tempo-locked low brass-like saws, replaces L5 | boss alive |

- `intensity` (0..1) comes from sim statistics sampled at about 4 Hz: enemies within N metres, recent damage taken, elite/boss presence, run time. Slew-limit it (2-4 s up, 6-8 s down) so the music does not flap.
- Layer gains follow equal-power curves of intensity and move continuously. Pattern changes (density, chord cycle, mode swap) are quantised to the next bar.
- Level-up menu and pause: low-pass the music bus to about 600 Hz and drop 6 dB instead of stopping it.

**Implementation choice: hybrid.** Pre-render one-shot drum hits and pluck/bass notes (a few pitches, repitched with `playbackRate`) offline and schedule them like a sampler; synthesise only the pad live (a handful of oscillators). Full pre-rendered loop stems are simpler to schedule but cost memory: an 8-bar stereo stem at 110 BPM is about 17.5 s x 48 kHz x 2 channels x 4 bytes, roughly 6.7 MB each, since `AudioBuffer` is always float32.

### Autoplay policy

- Create the `AudioContext` (`latencyHint: 'interactive'`) lazily, inside the handler of the first `pointerdown`/`keydown` — the title screen's start button is the natural place. Then `await ctx.resume()`.
- Treat the context as possibly suspended at any time: check `ctx.state` before scheduling, listen to `statechange`, and re-arm a one-shot gesture listener if it is not `running`.
- `visibilitychange` hidden: `ctx.suspend()`; visible: `resume()`.
- Start the offline SFX render after the gesture so the loading bar covers it.
- For automated tests, Chrome's `--autoplay-policy=no-user-gesture-required` removes the gesture requirement.

---

## 6. UI over the WebGL canvas

### Library records

| Library | Repo | Stars | Latest (published) | License | Verdict |
|---|---|---|---|---|---|
| Plain DOM + CSS | n/a | | | | **ADOPT** (already decided) |
| Preact | https://github.com/preactjs/preact | ~39.0k | 11.3.0 (2026-12-05) | MIT | REJECT (fallback if menus outgrow hand-written DOM) |
| Solid | https://github.com/solidjs/solid | ~37.1k | solid-js 2.0.5 (2026-12-06) | MIT | REJECT |
| Svelte | https://github.com/sveltejs/svelte | ~90.3k | 5.60.2 (2026-12-04) | MIT | REJECT |
| Lit | https://github.com/lit/lit | ~21.9k | 3.3.3 (2026-05-14) | BSD-3-Clause | REJECT |
| troika-three-text | https://github.com/protectwise/troika | ~2.0k | 0.54.0 (2026-11-25) | MIT | REJECT for damage numbers |

The menu surface of a survivors-like is small (title, character/meta shop, level-up cards, pause, results, settings). A framework adds a build plugin and a runtime for perhaps ten screens. A 100-line helper (`h(tag, props, children)`, a tiny store with `subscribe`, a screen stack) covers it.

### i18n (Korean default, English later)

- Flat key dictionaries as TypeScript modules: `ko.ts` is the source of truth; `en.ts` is typed as `Record<keyof typeof ko, string>`, so a missing translation is a compile error.
- `t(key, params?)` with `{name}` interpolation. Numbers through `Intl.NumberFormat(locale)`. English plurals through `Intl.PluralRules` when English arrives; Korean needs none.
- Game content (spell names, descriptions) is keyed by content id: `spell.fireball.name`. No user-facing string literals in sim or content tables.
- Static elements carry `data-i18n="key"`; a language switch re-applies all of them and re-renders the current screen.
- Korean typography: `word-break: keep-all; overflow-wrap: anywhere;` and a `line-height` of about 1.5. Start with a system stack (`"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif`) to avoid shipping a multi-megabyte font. If a brand font is wanted, self-host a subset WOFF2 (the 2350 common syllables plus Latin) under an OFL license; never load it from a CDN.
- Never bake text into textures. Damage numbers are digits only, so they are locale-independent.
- Leave room in layouts: English strings run noticeably longer than Korean.

### DOM performance rules

- Split the HUD into values with different rates: HP/XP bars every frame at most, timers once per second, kill count and gold at 5-10 Hz.
- Write only on change: cache the last written value per element and compare first.
- Bars use `transform: scaleX()` on a fixed-width element, never `width`.
- Update text through a dedicated text node (`node.nodeValue = s`), not `innerHTML`.
- Never read layout (`getBoundingClientRect`, `offsetWidth`) inside the frame loop.
- HUD root: `pointer-events: none`, `contain: layout paint`. Interactive menus sit in a separate layer.
- Avoid `backdrop-filter` and large semi-transparent blurred panels over the live canvas; they force extra composition every frame. Use them only on paused screens.
- Anything that follows a world position and exists in more than a handful (enemy health bars, damage numbers) belongs in WebGL, not DOM.

### Damage numbers

| Option | Verdict | Reason |
|---|---|---|
| DOM elements, pooled | REJECT above ~30-50 visible | each is a composited, styled element moved every frame; hundreds cause style/layout cost on the main thread |
| 2D canvas overlay | ADAPT (acceptable fallback) | one extra full-screen canvas composited each frame; `fillText` for hundreds of strings is measurable |
| troika-three-text | REJECT | built for high-quality arbitrary text; per-text mesh and async SDF generation are the wrong shape for hundreds of short-lived numbers |
| **Instanced glyph quads from a digit atlas** | **ADOPT** | one draw call, no per-number objects |

Design: at boot, draw `0-9`, `.`, `k`, `m`, `!`, `+`, `-` with a thick outline to a 2D canvas using the UI font and upload it as one texture (a plain bitmap atlas at 2x size is enough for a fixed-size number; SDF is optional). Each number occupies up to 6 glyph instances with attributes `worldPos, glyphIndex, digitOffset, colour, birthTime, style`. The vertex shader does the billboard, the pop-scale, the rise and the fade from `uTime - birthTime`, so the CPU writes each number once at spawn into a ring buffer and never touches it again. Pool 512 numbers (3072 glyph instances).

Readability rules matter more than throughput: merge damage to the same enemy within a ~100 ms window into one number, cap spawns per frame, shrink and fade faster above a density threshold, and reserve big/coloured styles for crits and kills. Offer an option to turn numbers off.

---

## 7. Persistence

| Option | Repo | Stars | Latest | License | Verdict |
|---|---|---|---|---|---|
| `localStorage` + versioned JSON | n/a | | | | **ADOPT** |
| idb-keyval | https://github.com/jakearchibald/idb-keyval | ~3.3k | 6.3.0 (2026-07-08) | Apache-2.0 (LICENCE file read) | ADAPT later, only for large data |

Meta-progression, settings and statistics are a few kilobytes of JSON. `localStorage` is synchronous, universally available, and trivially inspectable. IndexedDB is only worth its async API if we store input logs for replays or anything in the megabyte range; add idb-keyval then, and call `navigator.storage.persist()`.

Design:
- One key, namespaced: `magica:save`. On GitHub Pages every project under `user.github.io` shares one origin and therefore one `localStorage`, so the prefix is required, not cosmetic.
- Envelope: `{ v: number, savedAt: number, data: {...} }`.
- Migrations: an ordered array of pure functions `migrations[v]: (old) => next`. On load, run from the stored `v` to current. Before migrating, copy the raw string to `magica:save.bak.v<old>`.
- Validate after parse with a hand-written guard that fills defaults for missing fields; a corrupt or future-version save falls back to the backup, then to a fresh save, and tells the player.
- Write on discrete events (run end, purchase, settings change) and on `visibilitychange` hidden / `pagehide`. Never write per frame. Wrap in `try/catch` for quota and private-mode errors.
- Export/import as a text code (JSON -> base64) so players can back up or move saves between hosts.
- A mid-run save is optional. If wanted, deterministic sim makes it cheap: store `seed + input log + choices` and re-simulate headlessly on resume, or serialise the typed-array pools directly.

---

## 8. Performance tooling

### Library records

| Tool | Repo | Stars | Latest (published) | License | Verdict |
|---|---|---|---|---|---|
| stats-gl | https://github.com/RenaudRohlinger/stats-gl | ~290 | 4.2.3 (2026-07-10) | MIT per package.json; no LICENSE file detected in repo | ADOPT as dev-only |
| three-perf | https://github.com/TheoTheDev/three-perf | ~60 | 1.0.11 (2025-06-09) | MIT | REJECT |
| `renderer.info` (three core) | | | | MIT | ADOPT |
| Playwright | https://github.com/microsoft/playwright | ~102k | 1.65.2 | Apache-2.0 | ADOPT (already decided) |

**stats-gl** usage: `const stats = new Stats({ trackGPU: true }); stats.init(renderer); ... stats.update()` after `renderer.render`. Load it through a dynamic `import()` behind a debug flag so it is not in the production bundle.

**`renderer.info`:** `render.calls`, `render.triangles`, `memory.geometries`, `memory.textures`, `programs.length`. With more than one render pass per frame set `renderer.info.autoReset = false` and call `renderer.info.reset()` once per frame. Watch for `programs` growing during play (shader compile hitches) and `memory.*` growing between runs (leaks).

**Own instrumentation (the part that matters most):**
- Wrap each sim system and each render-prep step in `performance.now()` pairs writing into ring buffers; also emit `performance.mark/measure` so they appear as named spans in the Chrome Performance panel.
- Expose a snapshot for automation: `window.__perf = { frameMs: {p50, p95, p99, max}, simMs, renderPrepMs, gpuMs, drawCalls, triangles, enemies, projectiles, pickups, particles, renderScale }`.
- Report percentiles and the count of frames over 16.7 ms and over 33 ms, not average FPS.

**GPU timer queries:** `EXT_disjoint_timer_query_webgl2` (`TIME_ELAPSED_EXT` around the frame; read the result a few frames later; discard when `GPU_DISJOINT_EXT` is set). It is not available everywhere, so every consumer needs a fallback. This is what stats-gl uses for its GPU panel when available.

**Chrome tracing:** the DevTools Performance panel for interactive work; from Playwright (Chromium only) `await browser.startTracing(page, { path: 'trace.json' })` / `stopTracing()` for a file that opens in the Performance panel or Perfetto.

### Dynamic resolution scaling

- With vsync, `requestAnimationFrame` intervals are quantised to the refresh period, so frame interval alone cannot show headroom. Drive the controller from **GPU time** (timer query) when available, otherwise from CPU frame work time plus missed-frame count.
- Controller: exponential moving average over ~30 frames. If over budget (for example more than 3 frames over 16.7 ms in the last 30) step the scale down; if comfortably under (below ~11 ms GPU for 2 s) step up. Use fixed steps (1.0, 0.85, 0.7, 0.6) with at least 2 s between changes to avoid oscillation.
- Apply by rendering the 3D scene into a render target sized for the maximum scale and changing only the viewport/scissor, then upscaling in the final blit. Calling `renderer.setPixelRatio()` works too, but reallocates the drawing buffer and hitches.
- Base pixel ratio: `min(devicePixelRatio, 1.5)`; UI stays at native resolution because it is DOM.
- Before lowering resolution, shed cheaper load in order: particle count per effect, blob shadows on distant enemies, post-processing quality.

### Playwright-driven capture on Windows with a real GPU

Launch (installed Chrome, headed):

```ts
import { chromium } from 'playwright';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: [
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--use-angle=d3d11',                     // Windows default backend; state it explicitly
    '--enable-gpu-rasterization',
    '--force_high_performance_gpu',          // laptops with two GPUs
    '--window-size=1920,1080',
    '--force-device-scale-factor=1',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
    // benchmarking only, to measure throughput above the refresh rate:
    // '--disable-gpu-vsync', '--disable-frame-rate-limit',
  ],
});
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
```

Notes on the flags:
- Headed mode with the installed browser normally gets hardware acceleration without any flags; the flags make the intent explicit and remove blocklist surprises. Headless Chrome disables the GPU by default and reports software WebGL, which is why headed is the right choice here.
- The three `--disable-*background*` flags matter: an occluded or unfocused window is throttled and produces meaningless frame times. The Windows session must be unlocked and the window not minimised.
- Uncapped-frame-rate flags give throughput numbers for comparison between builds. Player-facing numbers should be taken with vsync on.
- I did not verify Playwright 1.65's default argument list. If the verification below reports a software renderer, inspect the actual command line at `chrome://version` and remove the offending default with `ignoreDefaultArgs`.

**Verify that hardware acceleration is really active (make this a hard assertion in the perf script):**

```ts
const info = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
  };
});
if (!info || /swiftshader|llvmpipe|basic render|warp|software/i.test(info.renderer)) {
  throw new Error('Software rendering: ' + JSON.stringify(info));
}
```

1. A hardware result looks like `ANGLE (NVIDIA, NVIDIA GeForce ... Direct3D11 vs_5_0 ps_5_0, D3D11)`. `SwiftShader`, `Microsoft Basic Render Driver` or a WARP display type means software.
2. `getContext(..., { failIfMajorPerformanceCaveat: true })` returning null is a second signal.
3. Open `chrome://gpu` in a page and save its text: the feature status list should say "Hardware accelerated" for WebGL and WebGL2, and it shows the active GPU and ANGLE backend. Store it next to each perf report.
4. On a dual-GPU machine, check that the renderer string names the discrete GPU. Also pass `powerPreference: 'high-performance'` to `WebGLRenderer`.
5. Record the renderer string, Chrome version, resolution and build hash in every report so numbers are comparable.

**Automated scenario:** the game accepts URL parameters such as `?seed=123&scenario=stress1000&bot=1&autostart=1`. The script waits for `window.__game.ready`, lets the scenario run N seconds, reads `window.__perf`, takes `page.screenshot()` at fixed sim ticks (deterministic sim means the same tick shows the same scene, so screenshots are comparable across builds), and writes a JSON report.

**Video:** `browser.newContext({ recordVideo: { dir: 'videos/', size: { width: 1920, height: 1080 } } })`; the file is finalised on `context.close()`, path from `page.video().path()`. Without `size`, the video is scaled down to fit 800x800. Playwright's recording is a low-frame-rate screencast and the capture itself costs frame time, so **do not measure performance while recording**: run a perf pass and a separate video pass. For a clean 60 fps capture, use the deterministic sim: step exactly one tick per frame, screenshot each frame, and encode the image sequence offline.

---

## 9. Build and deploy

| Tool | Repo | Stars | Latest | License | Verdict |
|---|---|---|---|---|---|
| Vite | https://github.com/vitejs/vite | ~84.6k | 8.4.2 (Node ^20.19 or >=22.12; Rolldown-based) | MIT | ADOPT (decided) |
| TypeScript | https://github.com/microsoft/TypeScript | not checked | 7.0.2 | Apache-2.0 | ADOPT (decided) |
| Vitest | https://github.com/vitest-dev/vitest | not checked | 5.1.2 (Node ^22.12, ^24 or >=26; peer vite ^6.4, ^7 or ^8) | MIT | ADOPT (dev) |
| glTF-Transform CLI | https://github.com/donmccurdy/glTF-Transform | ~2.1k | @gltf-transform/cli 4.5.1 | MIT | ADOPT (dev, asset pipeline) |
| meshoptimizer | https://github.com/zeux/meshoptimizer | ~9.4k | decoder ships inside three | MIT | ADOPT via three's bundled copy |

**Node:** Vitest 5 requires Node 22.12 or newer, which also satisfies Vite 8. Pin Node 22 LTS or 24 in `.nvmrc`/`engines`.

### Vite config

```ts
// vite.config.ts
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',                       // relative URLs: works at /, /repo/ on GitHub Pages, and Netlify subpaths
  build: {
    target: 'es2022',               // desktop evergreen only (Vite's default is 'baseline-widely-available')
    sourcemap: true,
    assetsInlineLimit: 4096,        // default; small assets inlined as data URLs
    chunkSizeWarningLimit: 900,
    // manual chunk groups go under build.rolldownOptions (build.rollupOptions is a deprecated alias in Vite 8)
  },
});
```

- `base: './'` is valid because this is a single-page app with no client-side routing: every asset URL is resolved relative to `index.html`.
- **Hashing:** everything imported from source (`import url from './x.glb?url'`, `new URL('./x.ktx2', import.meta.url)`, CSS `url()`) is emitted to `assets/` with a content hash. Files in `public/` are copied as-is with no hash, so keep `public/` for things that must keep a fixed name.
- **Code splitting:** dynamic `import()` for debug tooling (stats-gl, tweak panels), the balance/benchmark page, and any heavy optional screen. Keep `three` in its own chunk so game-code changes do not invalidate it. Import three addons by exact path (`three/addons/loaders/GLTFLoader.js`) so tree-shaking works. I did not verify the exact Rolldown option for manual chunk groups; check the Rolldown reference when writing the config.
- **No CDN:** all code, WASM, fonts and textures are local. Add a build check that fails if `dist/` contains `http://` or `https://` URLs outside license comments and source maps.
- **GitHub Pages:** add an empty `public/.nojekyll`. Pages serves with a short cache; hashed filenames make that safe. **Netlify:** a `public/_headers` file can set `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` and `no-cache` for `index.html`.
- Test the built output from a nested path locally (`vite preview` is not enough for subpath testing; serve `dist/` under `/some/sub/path/`) and under Playwright before each deploy.

### glTF, meshopt, KTX2 loader wiring

```ts
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const ktx2 = new KTX2Loader()
  .setTranscoderPath(new URL('./basis/', document.baseURI).href)   // public/basis/ copied from three
  .detectSupport(renderer);

const gltf = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setKTX2Loader(ktx2);
```

- **Meshopt decoder:** a single JS module with its WASM embedded; nothing to copy.
- **Basis transcoder:** `basis_transcoder.js` + `basis_transcoder.wasm` are loaded at runtime by path, which a bundler will not discover. Copy `node_modules/three/examples/jsm/libs/basis/` into `public/basis/` with a small `prebuild`/`predev` script so the files always match the installed three version (a mismatch between three and transcoder versions is a known source of load errors). Point the path at the folder.
- **Asset pipeline:** `gltf-transform optimize in.glb out.glb --compress meshopt` for geometry. KTX2 texture compression through the CLI needs the KTX-Software tools installed; use it when textures are large enough to matter for GPU memory, and WebP otherwise. Since the enemies are mostly flat-coloured procedural parts, wire the KTX2 loader lazily (create it only when a KTX2 asset is first requested).
- Do not use Draco: meshopt decodes faster and its decoder is already in three.
- In the sim, never depend on loaded meshes. Collision radii and heights come from content tables.

---

## 10. Estimates that must be replaced by measurements

Write these as tiny benchmarks in the first week; they decide whether the budgets in section 11 hold.

1. Headless sim, 1000 enemies + 4000 projectiles + 5000 pickups: average and p99 tick time in Node. Budget: under 3 ms.
2. Grid build + separation alone at 1000 and 2000 enemies.
3. Flow-field recompute for the chosen window size.
4. Instance-buffer fill + upload for 1000 enemies across 12 archetypes, in the browser.
5. GPU frame time at 1080p for the stress scene, enemies only, then with the heaviest spell combination. This is where the real risk is (overdraw).
6. Offline render time of the full SFX set at load.
7. Audio: main-thread cost of 40 concurrent buffer voices while the stress scene runs.

---

## Recommended architecture

### Module list

```
src/
  shared/      math helpers, PRNG (sfc32 streams), LUT sin/cos, FNV hash, typed-array utils
  content/     pure data: EnemyDef, SpellDef, upgrade tables, wave scripts, i18n keys (no logic)
  sim/         NO imports from three / DOM / Web Audio
    world.ts        createSim(seed, config), step(input), hash()
    pools/          enemies.ts, projectiles.ts, pickups.ts, player.ts   (SoA typed arrays)
    spatial/        grid.ts (uniform grid), flowfield.ts, tilemap.ts (cost + height)
    systems/        input, spawn, steer, separate, move, cast, projectile, collide,
                    damage/status, death/loot, pickup, progression, reap
    events.ts       fixed-width event queue (typed arrays)
  render/      three.js only; reads sim state + events, never writes sim state
    renderer.ts     WebGLRenderer, render-scale target, resize
    enemies.ts      per-archetype merged geometry + instanced interleaved buffer + patched material
    instanced/      gems, projectiles, blobShadows, particles, damageNumbers
    environment.ts  ground, static props
    camera.ts, vfx.ts (event-driven effects), post.ts
  audio/       Web Audio only; reads sim events + intensity
    engine.ts       context lifecycle, buses, compressor/limiter, reverb IR generation
    recipes/        SFX recipes (pure functions of BaseAudioContext)
    voices.ts       buffer cache, voice pool, priority, aggregation, panning
    music.ts        lookahead scheduler, generator, layers, intensity mapping, ducking
  ui/          plain DOM + CSS: screens, hud, i18n (ko default), settings
  persist/     save envelope, migrations, export/import
  app/         main loop (fixed timestep), clocks, pause/hit-stop/time-scale, boot, debug flags
  dev/         perf HUD, stats-gl loader, window.__perf / window.__game hooks   (dynamic import)
scripts/       balance.ts (headless runs), perf.ts (Playwright capture), copy-basis.mjs
tests/         vitest: sim determinism (hash per seed), grid, flow field, migrations
```

Dependency direction: `app -> {sim, render, audio, ui, persist}`; `render/audio/ui -> sim (read-only types and state)`; `sim -> {content, shared}` only.

### Data-oriented layouts

- **Enemies:** SoA pool, capacity 1536 (section 1).
- **Projectiles:** SoA pool, capacity 4096, with an 8-entry hit-history ring per projectile.
- **Pickups:** SoA pool, capacity 6144, overflow folded into existing gems.
- **Grid:** `cellStart: Uint32Array(cells + 1)`, `items: Uint16Array(MAX_ENEMIES)`, rebuilt each tick.
- **Flow field:** `cost: Uint8Array`, `dist: Uint16Array`, `dirX/dirZ: Int8Array`, 128 x 128 window at 1 m.
- **Events:** `type: Uint8Array`, `a/b: Int32Array`, `x/z/v: Float32Array`, capacity 4096 per frame, overflow counted and dropped (cosmetic only).
- **Render instance buffers:** one `InstancedInterleavedBuffer` per enemy archetype (12 floats per instance); one each for gems, projectiles, blob shadows, particles, damage-number glyphs.
- **Audio:** `Map<soundId, AudioBuffer[]>` variants; fixed voice table of 40 entries with priority and start time.

### Update order per frame

```
rAF(now):
  1. clocks: realDt (clamped 100 ms); hit-stop countdown; if not paused and not in hit-stop: acc += realDt * timeScale
  2. while acc >= DT and steps < 4:  sim.step(input)          // DT = 1/60, constant
        a. apply input record (movement, aim, queued choices)
        b. spawn director (waves, elites, bosses)
        c. grid build (enemies)
        d. steering: flow-field sample / direct seek -> desired velocity
        e. separation (reduced rate) -> position correction
        f. integrate enemies; tile collision slide; store prev positions
        g. player move; spell cooldowns -> cast -> spawn projectiles / AoE
        h. integrate projectiles; projectile vs enemy via grid; AoE queries
        i. apply damage, status ticks, knockback; emit hit events
        j. enemy vs player contact damage
        k. deaths -> loot/gem spawn, kill events; pickup magnet + collect; XP / level-up request
        l. reap dead entities (swap-remove), tick++
  3. alpha = acc / DT
  4. consume sim events once: VFX spawns, damage numbers, audio triggers (aggregated), HUD dirty flags
  5. render prep: camera; fill instance buffers with interpolated state; presentation-only animation (particles, numbers)
  6. renderer.render (scene -> scaled target -> blit); perf sampling; dynamic-resolution controller
  7. HUD writes for dirty values (rate-limited)
  audio music scheduler runs on its own 25 ms timer against the audio clock
```

### What runs at reduced rates

| System | Rate |
|---|---|
| Sim tick (movement, projectiles, collision, damage) | 60 Hz fixed |
| Crowd separation | 30 Hz (alternate ticks or alternate grid halves) |
| Flow-field recompute | on player tile change, max 5-10 Hz, time-sliced if large |
| Enemy target/behaviour decisions (ranged attack choice, retarget) | 10 Hz, staggered by entity index |
| Status-effect damage ticks (burn, poison) | 4 Hz, batched |
| Spawn director | 10 Hz |
| Gem merge / pickup compaction | 2 Hz |
| Music intensity sampling | 4 Hz, then slew-limited |
| HUD text (timer, kills, gold) | 1-10 Hz, on change only |
| Dynamic resolution controller | evaluates every ~0.5 s, changes at most every 2 s |
| Autosave | on events only (run end, purchase, settings, tab hidden) |
| State hash (dev) | every 60 ticks |

### Budgets at the stress target (estimates, to be validated per section 10)

| Item | Budget per 16.7 ms frame |
|---|---|
| Sim tick, 1000 enemies + 4000 projectiles | <= 3 ms |
| Render prep (buffer fill, VFX, numbers) | <= 2 ms |
| three.js render submit (< 100 draw calls) | <= 2 ms |
| UI + audio triggering | <= 0.5 ms |
| GPU frame | <= 10 ms at 1080p; dynamic resolution above that |

---

## Pinned dependency list

Runtime (shipped to players):

| npm package | Version | License | Role |
|---|---|---|---|
| `three` | 0.187.0 | MIT | renderer, loaders, bundled meshopt decoder and basis transcoder |

Development only (not in the production bundle):

| npm package | Version | License | Role |
|---|---|---|---|
| `vite` | 8.4.2 | MIT | dev server and build |
| `typescript` | 7.0.2 | Apache-2.0 | type checking |
| `@types/three` | 0.187.0 | MIT | types for three |
| `vitest` | 5.1.2 | MIT | sim/unit tests, determinism tests (needs Node >= 22.12) |
| `playwright` | 1.65.2 | Apache-2.0 | automated screenshots, perf capture, video (installed Chrome via `channel: 'chrome'`) |
| `stats-gl` | 4.2.3 | MIT per package.json (no LICENSE file detected in repo) | dev perf overlay, loaded by dynamic import behind a debug flag |
| `@gltf-transform/cli` | 4.5.1 | MIT | asset optimisation (meshopt, texture compression) |

Deliberately not included: any ECS library, any physics engine, any spatial-index library, any audio library, any UI framework, any i18n library, any PRNG package (about 15 lines in `shared/`), `troika-three-text`, `@three.ez/instanced-mesh`.

Add only if the need appears:

| npm package | Version | License | Trigger |
|---|---|---|---|
| `idb-keyval` | 6.3.0 | Apache-2.0 | storing replays/input logs or saves beyond ~1 MB |
| `@three.ez/instanced-mesh` | 0.3.16 | MIT | thousands of static scenery instances needing per-instance culling and LOD |
| `flatbush` | 4.9.0 | ISC | static obstacles that stop fitting the tile grid |

Pin exact versions (no `^`), commit the lockfile, and copy `three`'s `examples/jsm/libs/basis/` into `public/basis/` from the installed version at build time.

## Sources

- npm registry metadata for every package above (https://registry.npmjs.org), read 2026-12-10
- GitHub repository metadata for every repo above, read 2026-12-10
- bitECS 0.4.0 release notes: https://cdn.jsdelivr.net/npm/bitecs@0.4.0/docs/RELEASE_NOTES_0.4.0.md
- ECS benchmark: https://github.com/noctjs/ecs-benchmark
- InstancedMesh2 README and issue #40 (WebGPU status): https://github.com/agargaro/instanced-mesh , https://github.com/agargaro/instanced-mesh/issues/40
- three.js releases (r186, r187): https://github.com/mrdoob/three.js/releases
- OpenVAT: https://github.com/sharpen3d/openvat ; three-vat: https://github.com/manthrax/three-vat
- Playwright video docs: https://playwright.dev/docs/videos
- Chrome headless GPU guidance: https://developer.chrome.com/blog/supercharge-web-ai-testing
- Vite build options: https://vite.dev/config/build-options
- stats-gl README: https://github.com/RenaudRohlinger/stats-gl
- three.js KTX2Loader docs: https://threejs.org/docs/pages/KTX2Loader.html
- idb-keyval licence file: https://github.com/jakearchibald/idb-keyval/blob/main/LICENCE
