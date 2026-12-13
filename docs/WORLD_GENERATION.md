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
| e. POIs | `generator/pois.ts` | Start, then core (far, with a data arena). Five seals come from scoring 320 random 5-subsets. The score covers: nearest path distance 60–110 m, farthest ≥ 180 m when a landmark lies ≥ 190 m away, kind and island variety, sectors, and a spawn-ring check. 시작 반경 40m 안에는 보행 거리 30~40m인 고대 보관함 하나만 둔다. 첫 상자와 비밀 구역까지 합쳐 일반 보관함 2~3개, 수호된 보관함 1~2개, 서로 다른 원소의 제단 2개, 저주받은 제단 0~1개, 도가니 0~2개(50%·40%·10%), 마력 샘 1~2개, 석판과 공명 수정 각각 2~3개를 둔다. 재배치할 때도 시드로 정한 수량을 유지한다. Each POI clears a keep disc, and its module is placed via `place()`. |
| f. Env objects | `generator/envobjects.ts` | Crystal, rubble, brazier and conduit objects bound to props, plus objects sampled from surfaces (puddle, heat vent, spore pod, dry brush, mana conduit). Weather scales the counts. Cap: 200. |
| g. Rolls | `generator/rolls.ts` | Environment: time of day and weather weighted by the dominant pattern, with exclusions; resonance; wind; exactly one telegraphed shift (at seal 2, or at 600–780 s). The element pool is identical to the sim's `buildElementPool` (`${seed}/pool`, 7 elements). Ecology must meet two rules: no element is resisted by all three families, and every pool element has a family that does not resist it. 25% of runs are "aligned", and mutations follow the affinity and its exclusions. The calamity has a type, an aspect, 2 patterns, 2 wards, and summons drawn from the ecology families. |

## 봉인별 전장 (생성 버전 4)

`src/world/generator/sealArenas.ts`는 봉인 위치를 정한 뒤 통로 방향에 맞춰 바위 협곡과 바람 절벽의 자리를 먼저 고른다. 나머지 세 자리는 독립된 시드 난수로 배정한다. 각 봉인의 `arena.kind`와 `arena.yaw`를 지형 생성과 봉인 증원이 공유한다. 선호 방향이 막히면 주변에서 안전한 위치를 다시 찾는다.

| 봉인 | 지형과 전투 | 공략 예시 |
|---|---|---|
| 회랑 광장 | 열린 석조 광장에 세 방향으로 진입한다. 무리마다 빈 방향이 바뀐다. | 광역기나 장판으로 중심부를 지킨다. |
| 바람 절벽 | 장치 한쪽에 낭떠러지가 생긴다. 장치에서 12m 이내에 있는 적에게 가하는 타격 넉백이 2배가 된다. | 양쪽에서 오는 지상 적을 벼랑 쪽으로 밀어낸다. |
| 침수 유적 | 물웅덩이 네 곳을 따라 증원 방향이 바뀐다. | 번개로 옆 웅덩이까지 감전시키거나 얼음으로 이동을 늦춘다. |
| 수정 정원 | 세 방향에 반응하는 수정이 하나씩 놓인다. | 빛을 굴절시키거나 번개로 충전하고 대지 강타로 깨뜨린다. |
| 바위 협곡 | 바위 여섯 개가 두 줄로 놓인다. 양쪽 입구에서 번갈아 증원된다. | 적을 한 줄로 모아 관통 주문으로 공격한다. |

일시정지 화면의 봉인 공략은 미니맵 기준 방향과 직선거리, 현재 보유한 추천 주문을 표시한다. `src/ui/sealGuide.ts`에서 주문 태그와 실제 환경 반응을 기준으로 추천한다. 특정 주문이 없어도 가동할 수 있다. 봉인 5개 중 필수 3개, 반경 9m, 방어 시간 25초는 유지한다.

### 봉인 방어 몬스터

`src/data/sealPacks.ts`의 편성표를 미니맵, 일시정지 공략표와 `src/sim/sealEnemies.ts`가 공유한다. 가동 직후 감시자 한 마리와 정예 호위 두 마리가 등장하고 2.5초마다 일반 증원이 합류한다. 주변 필드의 몬스터는 기존 규칙을 따른다.

| 봉인 | 정예 호위 | 일반 증원의 특징 |
|---|---|---|
| 회랑 광장 | 마력 정령, 파편충 | 소형 추적형이 세 방향에서 접근하고 돌진 파편과 저주 정령이 섞인다. |
| 바람 절벽 | 돌진 파편, 파편충 | 가벼운 지상형 위주로 몰려오며 무거운 정동석이 간간이 나타난다. |
| 침수 유적 | 분열체, 파편충 | 분열체와 지상 추적형이 물길로 들어오며 개화 정령이 회복을 돕는다. |
| 수정 정원 | 정동석, 저주 정령 | 방어형과 원거리형이 함께 등장한다. 후반에는 고리 구체나 프리즘 핵도 나올 수 있다. |
| 바위 협곡 | 돌진 파편 2마리 | 양쪽에서 번갈아 돌진하며 방벽 수호자가 길을 막는다. |

증원 10회에 걸쳐 총 30자리 중 18자리는 전장 고유 편성, 9자리는 지형에 맞는 월드 생태계, 3자리는 무작위 특수 적에 배정한다. 적이 해금되지 않았거나 적합한 계열이 없으면 기본 추적형으로 채운다. 봉인에서 소환한 지원형이 남아 있으면 새 지원형도 추적형으로 교체한다. 분열로 태어나는 적과 적 상한에 따른 생성 실패 때문에 실제 마릿수는 달라질 수 있다.

정예 호위와 홀수 번째 증원의 선두는 기존 정예 호위처럼 최소 240초를 기준으로 해금 여부를 판정한다. 난이도별 해금 배율은 유지한다. 나머지 자리의 해금과 모든 적의 능력치 계산에는 실제 경과 시간을 쓴다. 봉인 밖에 나갔다 돌아오면 중단한 차수에서 이어진다.

### 감시자의 전장 기술

봉인 방어 중 플레이어가 장치에서 14m 이내에 있으면 해당 감시자의 첫 번째와 세 번째 공격이 바뀐다. 두 번째 돌진과 네 번째 대지 붕괴는 공통이다. 예고 중 감시자를 처치하면 아직 발동하지 않은 공격이 취소된다.

| 전장 | 예고와 대응 |
|---|---|
| 회랑 광장 | 세 방향에 파편충을 소환한다. 동시에 최대 다섯 마리까지 유지하며 소환된 파편충은 경험치를 주지 않는다. |
| 바람 절벽 | 충격파에 맞으면 최대 2.6m 밀린다. 대시로 밀림을 끊을 수 있고 플레이어는 절벽 끝에서 멈춘다. |
| 침수 유적 | 웅덩이마다 0.28초 간격으로 폭발한다. 예고 중 얼린 물은 폭발하지 않는다. |
| 수정 정원 | 사용 가능한 수정 최대 두 개를 거쳐 예고 당시의 위치를 노린다. 예고 중 수정을 깨면 해당 경로의 광선이 사라진다. |
| 바위 협곡 | 돌진이 끝난 지점에서 0.85초 뒤 반경 4.2m를 강타한다. 이미 밀착했다면 제자리에서 강타를 예고한다. |

### 처치와 보상

낙사는 처치 수에 한 번 반영되며 지상 적의 경험치 수정은 마지막 안전 지점에 떨어진다. 허공이나 장애물, 시작점과 연결되지 않은 섬에 생긴 보상은 평소 흡수 거리와 관계없이 즉시 플레이어를 향해 이동한다. 봉인 해제 시 남은 경험치 수정을 모두 끌어당기는 효과도 유지한다.

`node --import tsx tools/sim/sealTrial.ts 4 1`로 시드 네 개와 난이도 1에서 두 가지 주문 조합을 비교할 수 있다. 자동 조작은 대시 없이 봉인 안을 돌며 체력을 계속 회복하므로 누적 피해량은 생존율과 다르다.

## Validation and repair (`src/world/validate.ts`)

Hard rules:

- reach (start → every POI);
- start clearance ≥ 12 m;
- seal ring ≥ 78% open;
- ≥ 5 combat discs (r 9);
- link width (5 m corridors, 3.5 m bridge decks);
- chokepoints (≥ 3 seals with 2 vertex-disjoint routes, or a wide route);
- seal distances;
- 첫 일반 보관함까지 실제 보행 거리 30~40m, 시작 반경 40m 안의 보상은 이 상자 하나뿐이다.
- 모든 보상 사이는 최소 25m, 수호된 보관함·원소 제단·마력 샘·저주받은 제단·도가니 사이는 최소 45m, 저주받은 제단과 도가니끼리는 최소 70m다. 석판과 공명 수정을 제외한 주요 보상은 지형 구역당 하나만 둔다.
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
| First-attempt pass (no repair, no re-roll) | 87.9% |
| Fallback layouts used | 0.3% |
| Attempt histogram (full re-rolls) | {"0":898,"1":72,"2":18,"3":4,"4":3,"5":1,"6":1,"7":3} |
| Stage-variant histogram | {"0":979,"1":15,"2":6} |
| First-attempt failure reasons | {"poi-count":388,"early-reward":250,"area":162,"seal-dist":141,"spawn":12,"seal-variety":9,"choke":5,"combat":1,"reach":1,"start-clear":1} |
| Generation time p50 / p95 / p99 / max (ms, Node) | 83.1 / 412.8 / 991.3 / 2127 |
| Dominant pattern distribution | {"canyon":198,"centralPlaza":194,"crystalDense":194,"openRuins":209,"splitIsles":205} |
| Outline distribution | {"clusters":23,"crescent":186,"elongated":286,"ring":127,"round":378} |
| Island count distribution | {"1":488,"2":174,"3":108,"4":49,"5":63,"6":86,"7":32} |
| Walkable area min / p50 / max (m²) | 18067 / 25745 / 36972 |
| Nearest seal path distance min / p50 / max (m) | 61 / 82 / 110 |
| Farthest seal path distance min / p50 / max (m) | 85 / 181 / 343 |
| Props p50 / max · colliders p50 / max | 543 / 730 · 185 / 334 |
| Bridges per world | {"0":510,"1":77,"2":94,"3":62,"4":72,"5":48,"6":29,"7":45,"8":36,"9":15,"10":6,"11":2,"12":3,"13":1} |
| Stair links per world | {"0":169,"1":72,"2":96,"3":73,"4":73,"5":87,"6":84,"7":80,"8":67,"9":58,"10":54,"11":35,"12":25,"13":8,"14":10,"15":6,"16":2,"17":1} |
| Camera occlusion p50 / max | 2.4% / 4.4% |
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
