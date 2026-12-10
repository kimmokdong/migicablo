# Environment System

> Sections other than **World generation** belong to the environment and sim teams (runtime weather, shifts, hazards,
> env-object behaviour). This file was started by the world-generation lead; extend it freely.

## World generation

The generator rolls every per-run environment value once, deterministically from the seed, and writes it into
`WorldData`. The sim and the renderer only read these values. Full pipeline: `docs/WORLD_GENERATION.md`.

### Rolled per run (`src/world/generator/rolls.ts`)

| Field | Rule |
|---|---|
| `environment.timeOfDay`, `weather` | Weighted by the dominant layout pattern (e.g. crystalDense favours crystalResonance; canyon favours heatWave and gale). Excluded pairs are re-rolled. |
| `environment.resonance` | One element, biased by the pattern. The ecology avoids making it the affinity. |
| `environment.wind` | Direction and strength. |
| `environment.shift` | **Exactly one** telegraphed change per run: `atSeal: 2` (60%) or `atTime: 600–780 s`. It always has a `weather`, taken from a table of follow-ups for the start weather. 20% of shifts also set `timeOfDay: 'eclipse'`. |
| `elementPool` | 7 elements, computed exactly like the sim's `buildElementPool(seed, charElement, resonance)` (`Rng(seed + '/pool')`). |
| `ecology.dominant` / `minor` | Enemy families (crystal, wisp, guardian, rift, construct). R1: no element is resisted by all three. R2: every pool element has a family that does not resist it. 25% of runs are "aligned" with the resonance. |
| `ecology.mutations` | Follow the affinity pair; mutually exclusive pairs (fireCore/frostCore, conductiveHull/corrosiveHull, swift/heavy, splitting/volatile) never appear together. Picks span tiers 1–3. Passed to `rollMutation` as `allowedIds`. |
| `calamity` | Type (shatteredGuardian, rampantSun, dimensionalCollapse, elementalEngine), aspect, 2 attack patterns, 2 wards; `summons` is one of the ecology families. |

### Placed in the world (`src/world/generator/envobjects.ts`)

Env objects bound to props: crystal clusters, rubble, braziers, mana conduits. Objects sampled from the surface:
puddles on low cobble or flagstone, heat vents on rock, spore pods on grass, dry brush, conduits on rune ground.
Weather scales the counts (rain → more puddles, heatWave → more vents and dry brush, and so on). The cap is 200, and
every object stands on an Open cell. The `EnvTag` masks on each object follow `src/data/environment.ts`.

### Guarantees

These hold by construction and are asserted in `tests/world.test.ts`:

- A shift always exists and carries `weather`.
- The element pool has 7 entries.
- Every POI and env object stands on an Open cell.

`validateWorld` checks that every POI can be reached from the start. R1 and R2 are enforced inside `rollEcology`.
