# World Generation

`generateWorld(seed, opts?)` in `src/world/index.ts` rebuilds the one floating world for each run from a seed. It is pure
TypeScript with no three.js, DOM, `Math.random` or `Date`. Every random choice comes from named `RngStreams`, and the trig
functions come from `generator/dmath.ts`, so the same seed always gives the same world, byte for byte
(`worldHash` in `index.ts`; covered by `tests/world.test.ts`).

## Pipeline

| Stage | File | What it does |
|---|---|---|
| a. Pattern blend | `generator/patterns.ts` | Picks a dominant pattern (weight 0.5–0.8), a secondary one and sometimes a trace, from `centralPlaza`, `openRuins`, `splitIsles`, `canyon`, `crystalDense`. Their presets are blended into `PatternParams`: node count, islands, margin, elevation and noise amplitude, ridges, densities, bridge preference, link width, kind weights. The outline (`round`, `elongated`, `crescent`, `ring`, `clusters`) comes from the dominant pattern's preferences. Params are rolled from the public seed, so re-rolls keep the same pattern. |
| b. Layout graph | `generator/layout.ts` | Makes the outline SDF, then runs a per-pattern site template: a hub plaza; an island sampler with bridgeable gaps; 2–3 canyon lanes with cross links and rock spines; or Poisson fill. Then it builds the graph: Gabriel candidates → MST → loops (`loopRatio`, no crossings, no links that graze another node) → join leftover components → 2-connectivity repair (no cut vertex where the geometry allows). Next come islands (template hints, or cuts on the widest tree edges), node kinds (weighted plus constraints, with a temple guaranteed), and elevations: island base plus kind offset, relaxed so every linked or touching pair stays within a slope budget. Finally it sets link kinds: bridge or causeway between islands; stairs, ramp or ground within an island. Stairs use the manifest step (rise 2, run 4) scaled to the height difference. |
| c. Field raster | `generator/raster.ts` | Domain warp on a 4 m lattice. Land is a smooth union per island (`smax`, K = 7) with a hard max between islands; causeways are stamped with reduced warp so their width stays true. Coast detail noise follows. Each bridge finds its two coasts and gets a deck strip; a span that is too short or too long becomes a causeway. Height uses the node floor, then Shepard blending (p = 4, 34 m falloff) over the nearby nodes and links (16 m block culling). Filler undulation and canyon ridges come from lattice noise. A crease-relaxation blur skips node floors, stairs, bridge decks and ridges. Cells get region, surface (flagstone, cobble paths, crystal ground, rock on coasts, ridges and steep slopes) and walk (Open where land > 0.6; Blocked on ridges or slope > 0.75, except on stairs). |
| d. Set pieces | `generator/dressing.ts`, `placer.ts`, `catalogue*.ts` | Every module comes from `catalogue.gen.ts`, which `tools/world/gen_catalogue.ts` builds from the three env manifests. A module missing from the manifests is skipped. Corridors are marked first (`keep`: links ≥ 5 m, bridges ≥ 3 m). Then come stair chains, bridge chains (BridgeEnd ×2 + Bridge_A segments) and recipes per node kind. Filler dressing, coast dressing (cliff chunks, roots, IslandUnder per island, float rocks, distant isles) come last. `place()` rejects overlaps (occupancy grid), props on corridor or deck cells, and colliders on keep cells. It also rejects tall props south (+Z, camera side) of arenas. Colliders come from the manifest (`collider[s]`, rotated with three.js yaw). |
| e. POIs | `generator/pois.ts` | Start, then core (far, with a data arena). Five seals come from scoring 320 random 5-subsets. The score covers: nearest path distance 60–110 m, farthest ≥ 180 m when a landmark lies ≥ 190 m away, kind and island variety, sectors, and a spawn-ring check. Then: an early chest within 40 m, secret, guarded and normal chests (6–9 in total), 3–4 altars that use pool elements, crucibles (far and guarded), cursed altars, springs, tablets, resonance crystals and secret nodes. Each POI clears a keep disc, and its module is placed via `place()`. |
| f. Env objects | `generator/envobjects.ts` | Crystal, rubble, brazier and conduit objects bound to props, plus objects sampled from surfaces (puddle, heat vent, spore pod, dry brush, mana conduit). Weather scales the counts. Cap: 200. |
| g. Rolls | `generator/rolls.ts` | Environment: time of day and weather weighted by the dominant pattern, with exclusions; resonance; wind; exactly one telegraphed shift (at seal 2, or at 600–780 s). The element pool is identical to the sim's `buildElementPool` (`${seed}/pool`, 7 elements). Ecology must meet two rules: no element is resisted by all three families, and every pool element has a family that does not resist it. 25% of runs are "aligned", and mutations follow the affinity and its exclusions. The calamity has a type, an aspect, 2 patterns, 2 wards, and summons drawn from the ecology families. |

## Validation and repair (`src/world/validate.ts`)

Hard rules:

- reach (start → every POI);
- start clearance ≥ 12 m;
- seal ring ≥ 78% open;
- ≥ 5 combat discs (r 9);
- link width (5 m corridors, 3.5 m bridge decks);
- chokepoints (≥ 3 seals with 2 vertex-disjoint routes, or a wide route);
- seal distances;
- early reward ≤ 40 m;
- seal variety;
- POI counts;
- spawn rings;
- camera occlusion ≤ 8%;
- budgets (≤ 2500 props, ≤ 1500 colliders);
- walkable area 18k–45k m².

Soft rules (reported only): props floating or buried, overlaps, island sanity.

Repair escalation, all deterministic:

1. Local repair: remove the offending props and re-validate.
2. Stage re-roll: up to 3 variants of the POI and dressing stages on the same raster.
3. `seed#1…#6`: a full layout re-roll with the same pattern params.
4. `fallback-0…3`: a forced centralPlaza/openRuins blend.

`world.meta` records the attempt, variant, fallback flag, first-pass flag and repair log.

<!-- RESULTS:BEGIN (generated by tools/world/validate_seeds.ts --count 1000) -->
| Metric | Value |
|---|---|
| Seeds | 1000 (`seed-0…seed-999`) |
| Pass rate after repair / re-roll | **100.0%** |
| First-attempt pass (no repair, no re-roll) | 93.1% |
| Fallback layouts used | 0.3% |
| Attempt histogram (full re-rolls) | {"0":939,"1":48,"2":7,"3":1,"4":1,"6":1,"7":3} |
| Stage-variant histogram | {"0":993,"1":6,"2":1} |
| First-attempt failure reasons | {"seal-dist":126,"area":109,"poi-count":75,"spawn":12,"seal-variety":9,"choke":3,"start-clear":2,"combat":2} |
| Generation time p50 / p95 / p99 / max (ms, Node) | 87.5 / 269.2 / 646.5 / 1498.6 |
| Dominant pattern distribution | {"canyon":198,"centralPlaza":194,"crystalDense":194,"openRuins":209,"splitIsles":205} |
| Outline distribution | {"clusters":23,"crescent":186,"elongated":286,"ring":127,"round":378} |
| Island count distribution | {"1":483,"2":175,"3":111,"4":47,"5":64,"6":86,"7":34} |
| Walkable area min / p50 / max (m²) | 18069 / 25698 / 36979 |
| Nearest seal path distance min / p50 / max (m) | 60 / 82 / 110 |
| Farthest seal path distance min / p50 / max (m) | 103 / 183 / 345 |
| Props p50 / max · colliders p50 / max | 544 / 752 · 185 / 328 |
| Bridges per world | {"0":505,"1":80,"2":94,"3":65,"4":75,"5":46,"6":31,"7":40,"8":35,"9":17,"10":6,"11":2,"12":3,"13":1} |
| Stair links per world | {"0":170,"1":74,"2":92,"3":70,"4":77,"5":92,"6":85,"7":78,"8":66,"9":57,"10":55,"11":34,"12":24,"13":8,"14":10,"15":5,"16":2,"17":1} |
| Camera occlusion p50 / max | 2.3% / 4.3% |
| Deterministic (10-seed hash re-check) | yes |
<!-- RESULTS:END -->

## Tools

| Command | Output |
|---|---|
| `npx tsx tools/world/validate_seeds.ts --count 1000 [--raw]` | `tools/world/out/report.json` and the table above. `--raw` = first attempt only, no repair. |
| `npx tsx tools/world/render_maps.ts --sheet 12 [--name X] [--raw]` | `tools/world/out/maps/map_<seed>.png` plus the 12-seed contact sheet `sheet_<name>.png` |
| `npx tsx tools/world/render_maps.ts --seeds a,b --scale 3` | Large single maps with node id/kind labels |
| `npx tsx tools/world/gen_catalogue.ts` | Regenerates `src/world/generator/catalogue.gen.ts` from the manifests. Re-run after an art pack changes. |
| `npm test` (`tests/world.test.ts`) | Determinism, seed variety, validation pass, land/walk contract, POIs on Open cells |
| `?scene=world&seed=<s>[&view=game\|overview\|seal0..4\|core][&dev=1]` | In-engine preview (`src/scenes/worldPreview.ts`). `dev=1` shows the pattern, rolls and gen time. `window.__dev.view('seal2')`. |

## Contract additions (`src/world/types.ts`, additive only)

- `WorldData.elementPool?: ElementId[]`: the 7-element run pool, identical to the sim's `buildElementPool`.
- `WorldData.meta?: WorldGenMeta`: `genVersion`, `attemptSeed`, `attempt`, `stageVariant`, `fallback`, `firstPass`,
  `repairLog`, `dominant`, `secondary`, `outline`, `metrics`.

## Known limits

- Bridge deck strips are `land > 0` (the contract requires walkable cells to be land), so the terrain renderer draws a thin
  land ribbon with cliff skirts under each bridge. A renderer-side "no skirt under bridge decks" mask would fix it; the
  generator already knows the deck cells.
- `openRuins` and `centralPlaza` read similarly on the map when neither one dominates strongly. Canyon, splitIsles and
  crystalDense are clearly distinct.
- Seal distances are path distances on the cell grid. A few layouts have no node in the 60–110 m band, and the re-roll
  then does the work. This is the largest share of first-attempt failures.
