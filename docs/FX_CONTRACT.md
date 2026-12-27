# FX_CONTRACT — sim → VFX / UI / audio contract (sim v1)

Authoritative description of everything the simulation exposes for presentation. VFX, UI and audio are implemented from
this document alone; nobody should need to read `src/sim/**`. Sources: `src/sim/api.ts` (types), the W1–W4 fragments
(`tools/sim/fx_fragments/`), every spell behaviour module, and the sim code itself. Where a fragment disagreed with the
code, this document describes the **code**; the differences are listed in §10 "Discrepancies found".

---

## 1. Purpose, how to read, global conventions

### 1.1 What the presentation layer reads
| Channel | Type | Cadence | Use |
|---|---|---|---|
| `sim.fx` | `readonly FxEntity[]` | every frame | persistent effects (projectiles, zones, beams, telegraphs, world states). One visual per `FxEntity.id`. |
| `sim.drainEvents()` | `SimEvent[]` | once per rendered frame | one-shot effects (bursts, chains, hits, kills, statuses, reactions, banners, sounds). |
| `sim.enemies` | `EnemyStore` (SoA) | every frame | enemy pose, animation drivers, status overlays. |
| `sim.pickups` | `PickupStore` (SoA) | every frame | gems / orbs. |
| `sim.player` | `PlayerState` | every frame | player pose, HUD. |
| `sim.pendingOffer` | `Offer \| null` | when non-null the sim is paused | level-up / chest / altar cards. |
| scalars | `time`, `instability`, `sealsActivated/Required`, `coreOpen`, `bossActive`, `collapseIn`, `elementPool`, `stats` | HUD | |

The sim steps at a fixed 1/60 s (`SIM_DT`). Several sim steps may happen per rendered frame; drain events once per frame
and play them all. `step()` is a no-op while an offer is pending and after `runEnd`.

### 1.2 How to read the per-kind tables
Every FxEntity kind is documented with: `x,y,z` meaning · `dx,dz` · `radius` · `length` · `phase` values · `power`
envelope · `data[i]` · `life` · movement. Fields not listed are unused (default: `dx,dz = (0,1)`, `length = 0`,
`phase = 0`, `data[] = 0`). "env(a/b)" means `power = clamp(min(age/a, (life−age)/b), 0, 1)` (fade-in a s, fade-out b s).

### 1.3 Global conventions
- **Axes / yaw.** XZ is the ground plane, +Y up. Yaw 0 faces **+Z**; `yaw = atan2(dx, dz)`; a direction for yaw `a` is
  `(sin a, cos a)`. Positive yaw rotates +Z toward +X. All angles stored in `data[]` use this convention (radians).
- **Absolute y.** Every `FxEntity.y`, `burst.y`, and every `chain.points` y is an **absolute world height**
  (terrain height + offset). Moving player-spell effects re-sample the terrain every step (they hug slopes). Points on
  enemies use `enemies.y[i] + 1` (≈ chest). Hostile telegraphs use ground height unless noted (muzzle height for
  floating shooters).
- **`radius` / `length` are gameplay truth.** They are the exact hit volume (circle radius, capsule half-width, ring
  outer radius, beam length …) after all mods (area passives, ultimate ×1.3, weather). Draw to them; never recompute
  sizes from level tables. The player's own radius (0.4 m) is added by the sim for hostile hits — do not add it.
  Projectile meshes may be visually larger than their hit radius, but zone/beam/ring edges must match.
- **`dx,dz`** is a unit XZ heading where meaningful (travel direction, beam direction, line direction).
- **`power` (0..1)** is the intensity envelope computed by the sim (fade-in/out, charge, flash). Multiply emissive,
  opacity, particle rate by it. A kind may legitimately sit at `power 0` (hidden/waiting) — render nothing then.
- **`phase`** is a per-kind discrete state (listed per kind). Detect transitions by comparing with last frame's value.
- **`level` / `tier` / `elements`.** `level` = spell level (1..5 base, 1..3 evolved/fused). `tier` 0 base, 1 evolved
  (Tier II), 3 fusion (2 apex and 4 legendary are reserved; none exist in v1). `elements` = spell elements; fusions carry
  2 — colour both. Hostile/world kinds: see §4/§3 (often `[]`).
- **`seed`** 0..1, stable per entity, for visual variation (rotation offsets, noise phase).
- **`hostile`** true = enemy/boss attack or objective danger → reserved **hostile colour language** (W2 art rule: never
  reuse player-element palettes for hostile kinds; never paint player spells in the hostile palette, including the
  `dashNova` relic and `hellfireMeteor` telegraph which are player-coloured). `sealField` is hostile until completed.
- **`spellId`** = owning spell (`''` for enemy/world). World-zone kinds have `spellId ''` and no owner.
- **Lifetimes / death tails.** The sim kills an entity when `age ≥ life` or earlier (impact, merge, consumption). It is
  then simply absent from `sim.fx`. The renderer owns a short **death tail** (dissolve, fade, ember fall-off; ≈0.1–0.4 s)
  started when an id disappears. No extra event is sent unless listed (e.g. `burst` on impact). `life = Infinity` marks
  persistent objective visuals. `life` may be **extended** at runtime (re-cast refresh, merges) — read it every frame.
- **Pooling / identity.** Key visuals by `FxEntity.id` (monotonic, never reused within a run). FxEntity objects are pooled
  inside the sim: never hold a reference across frames; diff by id. **Enemy and pickup indices are not stable**
  across steps (swap-remove, compaction). Key per-enemy visuals by `enemies.id[i]`; render pickups as per-frame instances.
- **Event volume caps.** Per step ≤ 480 events, ≤ 220 `hit`, ≤ 80 `status`. Critical events (`levelUp`, `runEnd`, `boss`,
  `seal`, `announce`, `spellChange`, `poi`, `ultimate`) are never dropped. Status events ≤ 30/s, reaction events ≤ 40 per
  reaction kind per second (damage still resolves without an event).
- **Element ids / indices** (`ELEMENT_IDS`, used by `deathElement`): 0 fire · 1 water · 2 ice · 3 lightning · 4 poison ·
  5 wind · 6 earth · 7 light · 8 dark · 9 gravity. `255` = none.

---

## 2. Player spells

General:
- `cast` event per cast: `kind` = the spell's **cast kind** (table below), `x,y,z` = player hand (`player.y + 1.2`),
  `dx,dz` = aim/target direction, `level`, `tier`, `elements`. `player.castPulse` jumps to 1. A relic (`echoCast`) may
  cast a spell twice in one step (two `cast` events).
- During the ultimate (`player.ultActive > 0`) every spell's areas are ×1.3 (already in `radius/length`) and cooldowns
  halved — expect denser casting.
- `[G]` = ground-only effect: hits only grounded enemies (draw it on the ground plane).
- Projectile counts gain `+N` from the `projectiles` stat; the Lv tables list base counts.
- "Mastered" = base spell at Lv5 (`spellChange change:'master'`); each Lv5 row is the mastery upgrade (마스터).

| Spell id | 이름 | Element | Tier | Cast kind | FxEntity kinds | Bursts | Chains |
|---|---|---|---|---|---|---|---|
| fireball | 화염구 | fire | 0 | `fireball` | fireball, fireballGreat, emberPool, fireRing | fireballExplosion, fireballGreat, kindling | — |
| tidalWave | 해일 | water | 0 | `tidalWave` | tidalWave, springTide, (world `puddle`) | — | — |
| frostLances | 서리 창 | ice | 0 | `frostLance` | frostLance, glacierSpear, iceShard, frostLine | — | — |
| chainLightning | 연쇄 번개 | lightning | 0 | `chainLightning` | skyBolt, chainEcho (invisible) | skyBolt | chainLightning, skyBolt |
| miasma | 독안개 | poison | 0 | `miasmaCloud` | miasmaVial, miasmaCloud, miasmaMini | miasmaSplash, miasmaMerge, miasmaPulse, miasmaBurst | — |
| galeBlades | 바람 칼날 | wind | 0 | `galeBlade` | galeBlade, cyclone | — | — |
| stoneSpires | 대지 송곳 | earth | 0 | `stoneSpire` | stoneSpire, stonePillar | pillarBlast | — |
| prismRay | 프리즘 광선 | light | 0 | `prismRay` | prismRay, prismShard | — | prismRefract |
| umbralField | 저주의 장 | dark | 0 | `umbralField` | umbralField, wraith | umbralCollapse, wraithHit | — |
| gravityWell | 중력장 | gravity | 0 | `gravityWell` | gravityWell, debrisShard, wellTether | gravityImplode, gravityRepulse | — |
| hellfire | 지옥불 | fire | 1 | `hellfireMeteor` | hellfireMeteor, hellfirePit, fireWall | hellfireImpact, hellfireCombust | — |
| thunderstorm | 천둥 폭풍 | lightning | 1 | `stormCloud` | stormCloud | thunderStrike, thunderclap | thunderstorm |
| absoluteZero | 절대 영도 | ice | 1 | `absoluteZeroNova` | absoluteZeroNova, coldAura | statueShatter | iceShards |
| infernoTornado | 지옥불 토네이도 | fire+wind (60/40) | 3 | `infernoTornado` | infernoTornado, tornadoTrail, emberBolt | tornadoBinary | — |
| stormDeluge | 전격 폭우 | water+lightning (30/70) | 3 | `stormDeluge` | stormDeluge, (world `puddle`) | stormTorrent | stormBolt, stormArc |
| emSingularity | 전자기 특이점 | lightning+gravity (70/30) | 3 | `emSingularity` | emSingularity | emDischarge | emTether, emSnap |
| thermalShock | 열충격 | fire+ice (50/50) | 3 | `thermalShock` | thermalShock | thermalCold, thermalHeat, thermalFracture | thermalShard |
| (ultimate) | 원소 폭주 | lightning | — | — | — | ultimateNova | — |

Evolution recipes: fireball → hellfire, chainLightning → thunderstorm, frostLances → absoluteZero. Fusion recipes (two
mastered base spells): fire+wind → infernoTornado, water+lightning → stormDeluge, lightning+gravity → emSingularity,
fire+ice → thermalShock.

### 2.1 fireball 화염구 (homing orbs → blast)
**`fireball` / `fireballGreat`** (one entity per orb)
| Field | Meaning |
|---|---|
| x,z | lerp from the launch point (player position at cast) to the current target point by `u = age/T`; the target point follows the target enemy while it lives, re-homes once to the nearest enemy ≤ 4 m when it dies, else stays. |
| y | ground + `1.3(1−u) + 0.4u + H·4u(1−u)`, arc apex H = 2.5 m (orbs with odd index 2.0 m) → a lob. In phase 1: ground + 0.6. |
| dx,dz | actual horizontal motion direction (trail orientation). |
| radius | **blast radius** (2.5 Lv1–2, 3.0 Lv3+, Great Orb 5.0; ×area). The orb body is a visual choice (≈ r0.4, Great ≈ r0.8). |
| phase | 0 flight · 1 burst (lasts 0.25 s after impact; `life` is reset to impact + 0.25). |
| power | 1 in flight; phase 1 fades 1 → 0 over 0.25 s. |
| data[0..1] | current target point x,z (impact marker). data[2] = total flight time T = clamp(dist/14, 0.2, 1.4) s. |
| life | T + 1 nominal; real end = impact + 0.25 s. |
Impact emits burst `fireballExplosion` (power 0.7) or `fireballGreat` (power 1) at ground + 0.6, `radius` = blast radius.

**`emberPool`** [G] (Lv4+, one per impact): x,y,z centre on the ground, radius 2 (×area), life 3 s (×duration), env(0.15/0.5).
Glowing cracked ground; ticks Burn every 0.5 s.

**`fireRing`** [G] (Lv5 Great Orb only): annulus, `radius` = outer radius 5 (×area), `length` = band width 0.5; hit band is
`[radius − length − 0.3, radius + 0.3]`. life 4 s, env(0.2/0.6). Draw a burning ring of fire, not a disc.

**burst `kindling`** (Lv3+): a Burning enemy dies → r2 pop at ground + 0.5, power 0.5 (≤ 8/s).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 1 orb, blast r2.5, Burn | fist-sized orb, teardrop sparks, small scorch decal |
| 2 | 2 orbs (2nd → 2nd-nearest enemy) | two orbs with intertwined trails (apex 2.5 / 2.0 m) |
| 3 | blast r3.0 + Kindling death pops | ember-flower pops on burning deaths; heat-haze shell on blast |
| 4 | 3 orbs; each impact leaves an `emberPool` r2 3 s | lingering cracked-lava decals |
| 5 마스터 "태양 핵" | every 4th cast orb #0 is `fireballGreat` (r5) leaving a `fireRing` | white-hot core, corona ribbons, shock-distortion ring, 1 pooled light per Great Orb |
If there are fewer enemies than orbs, orbs share targets; with no enemy in range orbs fly to points 1.2 m apart.

### 2.2 tidalWave 해일 (expanding wave sector [G])

분열 술식은 해일·대해일·백색 폭풍·결빙 해류의 전방 파동을 0.35초 간격으로 추가한다.
기본 파동(결빙 해류는 빙판)의 내부 n[11], n[12]가 남은 횟수와 다음 시점을 기록한다.
추가 파동도 독립된 FX로 발행하며 역류·빙판·웅덩이를 추가로 만들지 않는다.
분열로 생긴 물벽은 시전 위치 2m 뒤에서 시작해 원래 종점까지 진행하며 너비가 25% 늘어난다.
결빙 해류의 추가 물결은 부채꼴 각도만 25% 늘어난다(최대 180도). 빙판 각도는 같다.
**`tidalWave` / `springTide`**
| Field | Meaning |
|---|---|
| x,y,z | wave **origin** (player position at cast), fixed. |
| dx,dz | arc centre direction (fixed). |
| radius | current **leading-edge distance** from the origin (starts at 1 m, +12 m/s). |
| length | wave thickness 1.5 m (×area×weather). Hit band = `[radius − length, radius]` inside the arc. |
| phase | 0 outbound · 1 returning (Lv3 Undertow). |
| power | env(0.08/0.15). |
| data[0] | arc angle (rad): 70° Lv1, 110° Lv2+; `2π` for `springTide`. data[1] = current edge distance (= radius). data[2] = 0 outbound / 1 returning. |
| life | outbound time (+ return time with undertow) + 0.05. |
Return pass (Lv3+): edge shrinks from reach back to 3 m at 10 m/s, then the entity ends. Puddles (`puddle`, §3.1) spawn
when the edge first reaches max range: spread over the central 80 % of the arc at reach (spring tide: 6 on a 10 m ring).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | crescent 70°, reach 10 m, 1 puddle r1.5 (6 s) | thin foam crest, droplets |
| 2 | 110°, reach 12 m, 2 puddles | taller crest, spray sheet |
| 3 | Undertow: wave returns (phase 1) at 60 % dmg, drags sideways | visible backwash, reversed foam, wet-sheen decal |
| 4 | Twin tide: a 2nd entity in the opposite direction; 3 puddles r2 per wave | two crescents, ground ripples |
| 5 마스터 "만조" | every 3rd cast both waves are replaced by one `springTide` (360°, reach 14, no undertow), 6 puddles on a 10 m ring; puddles 8 s | full ring wall of water with foam crown, screen-edge droplet streaks, low surge |

### 2.3 frostLances 서리 창 (piercing lances)
**`frostLance`**: x,z = lance tip, starts 0.6 m ahead of the player, moves along `dx,dz` at 24 m/s (×projSpeed) for 16 m.
y = ground + 1.2 (chest height). radius 0.25 (capsule r, ×area). length 1.4 = visual body length (trailing from the tip).
power 1. Ends when range is spent or pierce runs out (then x,z snaps to the last enemy hit). No events on end — play a
small frost puff in the death tail. life = 16/speed + 0.1.

**`glacierSpear`** (Lv5, every 3rd cast, centre of the fan): same behaviour as frostLance, y offset 1.3, radius 0.8
(width 1.6), length 3, 20 m, infinite pierce. At max range it shatters into 8 `iceShard` (360°).

**`iceShard`**: small piercing shard, radius 0.2, length 0.6, 20 m/s, y = parent's height. Splinter (Lv3): 3 shards in
a 30° cone, 5 m, spawned when a lance hits a Frozen enemy or spends its pierce. Spear shatter: 8 shards, 360°, 6 m.

**`frostLine`** [G] (Lv4+, not for the spear): capsule on the ground from the lance's start point along `dx,dz` for
`length` m (= distance flown), half-width `radius` 0.4 (×area). y = ground + 0.05. life 2 s (×duration), env(0.1/0.5).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 3 lances, 15° fan, pierce 3 | slim hexagonal shards, faint frost trail |
| 2 | 5 lances, 40° fan, pierce 4 | wider fan, cyan streaks |
| 3 | Splinter → `iceShard` ×3 | shard bursts with tinkling glints |
| 4 | unlimited pierce + `frostLine` per lance | frost-creep decals painting lines |
| 5 마스터 "빙하 창" | + `glacierSpear` every 3rd cast (Freezes non-elites) → 8 shards at range | huge crystal spear, refractive core, frost ribbon, shatter flash |

### 2.4 chainLightning 연쇄 번개 (instant chains)
No projectile. Each bolt emits one **`chain` event `chainLightning`**: `points` = xyz polyline starting at the player
hand (`player.y + 1.4`) then each target chest (`enemy.y + 1`). A re-strike (no new target in range) appends the same
target again at +0.4 m height (draw a second crack on it). Forks are **separate** `chainLightning` events with 2 points
(branch start → fork target) and power 0.7. Normal power 1.
- Lv4 Overcharge: the first segment (hand → first target) is its own event with power **1.3** (thicker core); the chain
  continues in a second event starting at the first target. 0.5 s later the first target is struck again: a vertical
  `chainLightning` event from `y+6` to `y+1` above it, power 0.7. (An invisible `chainEcho` entity with power 0 exists
  for that 0.5 s — **do not render `chainEcho`**.)
- Lv5 Sky Bolt (every 5th cast, Strongest ≤ 16 m): burst `skyBolt` (r3, ground + 0.2), chain `skyBolt` from `y+16` to
  `y+0.5` over the target, and FxEntity **`skyBolt`**: x,z target, y ground, radius 3 (blast), length 16 (bolt height),
  life 0.3, power fades over the last 0.25 s (scorch star + afterglow column).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 1 bolt from Strongest, 4 targets, jump 5 m, re-strike 35 % | thin violet-white polyline, small flash per target |
| 2 | 2 bolts (2nd from Nearest) | double crack, brighter flash |
| 3 | fork 35 % per jump, jump 6 m | branching forks, residual glow on struck enemies |
| 4 | Overcharge (power 1.3 first segment + echo strike), 6 targets | thicker first core + ground scorch star |
| 5 마스터 "뇌운 낙뢰" | + Sky Bolt every 5th cast; re-strike 50 % | storm-cloud flicker above the player, vertical bolt with screen flash (cap 2 Hz) |
Extra jumps (Shocked targets, conductive hulls, Crystal Conduct, mana storm) simply lengthen the polyline.

### 2.5 miasma 독안개 (lobbed vial → drifting cloud)
**`miasmaVial`**: x,z lerp player → target point over 0.7 s; y = ground + `1.3(1−u) + 12u(1−u)` (apex ≈ 3.6 m).
dx,dz toward the target. radius 0.25. power 1. Lands at 0.7 s (killed) → burst `miasmaSplash` (r3, ground + 0.2,
power 0.6) + a `miasmaCloud`.

**`miasmaCloud` / `miasmaMini`** (cloud zone, gas: hits floaters)
| Field | Meaning |
|---|---|
| x,z | cloud centre; **drifts** 0.6 m/s toward the enemy centroid ≤ 8 m (gale weather: with the wind). Minis drift only with gale. |
| y | ground. |
| radius | cloud radius: 3 (Lv1), 3.6 (Lv2+) ×area×weather; mini 1.5. Grows on merges (+0.5, max 5). |
| phase | 1 (constant). |
| power | env(0.3/0.6). |
| data[0] | Lv5 pulse timer 0 → 1 over the 2 s pulse period (resets at each pulse); 0 below Lv5. |
| data[1] | number of clouds merged into this one (Lv4+). |
| life | 5 s ×duration×weather (mini 2.5 s); extended by merges (sum of remaining, ≤ 10 s) and by wind pushes (+1 s). |
World interactions (it is an env `poisonCloud`): fire → `gasExplosion` consumes the cloud (entity removed); wind →
`gasPush` moves it 6 m and grows it ×1.3; light → `gasBurnOff` removes it (§3).

Bursts: `miasmaMerge` (Lv4: at the midpoint, radius = merged radius, power 0.5; the absorbed cloud vanishes without
expiry burst), `miasmaPulse` (Lv5: radius = cloud r + 1, power 0.6, each 2 s), `miasmaBurst` (Lv5: on expiry, radius =
cloud r, power 1).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 1 cloud r3, 5 s | low billowing green cloud, bubbles |
| 2 | r3.6; 2 vials to clusters ≥ 6 m apart | thicker cloud, dark-olive ground stain |
| 3 | Contagion: poisoned (≥ 3 stacks) deaths spawn `miasmaMini` (cap 8) | small spore puffs on deaths |
| 4 | Merge (`miasmaMerge`), stack cap 15 | clouds visibly flow together, radius jumps |
| 5 마스터 "역병의 개화" | pulse ring every 2 s, expiry `miasmaBurst` | spore flowers in the cloud, pulse rings driven by data[0], wet pop |

### 2.6 galeBlades 바람 칼날 (boomerangs)
**`galeBlade`**
| Field | Meaning |
|---|---|
| x,z | blade position. Out: from the launch point along the launch yaw to `reach`; spiral path (Lv3+) swings the heading by `0.6·sin(π·d/reach)` rad. Back: homes on the player's **current** position at 14 m/s (spiral blades curve 0.5 rad). Orbit (Lv4+): circles the player at r2.5 for 0.8 s (one turn). |
| y | ground + 1. |
| dx,dz | actual motion direction. |
| radius | blade hit radius 0.6 (×area). |
| data[0] | path type: 0 line, 1 spiral. data[1] = pass: 0 out, 1 back, 2 orbit. |
| power | env(0.05/—) (fade-in only). |
| life | 6 s nominal; the blade ends when it reaches the player (no orbit) or the orbit completes. |
Blades crossing a Lv5 cyclone are flung at 2× speed (+50 % damage) for the rest of their path — visible from the speed.

**`cyclone`** (Lv5, every 6 s): x,z roams toward the densest cluster at 4 m/s (+wind), y ground, radius 2.5 (×area),
data[0] = spin angle (+9 rad/s), life 4 s (×duration), env(0.25/0.4). Spawns up to 8 m toward the densest point.

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 2 blades at aim ±30°, out 7 m | mint crescent blades, white streak ribbons |
| 2 | 3 blades at 120°, offset rotates 40°/cast, out 8 m | triple pinwheel |
| 3 | spiral path (data[0]=1); out+back hits lift (Airborne) | spiral ribbons, dust lifted |
| 4 | 4 blades; orbit pass (data[1]=2) | brief protective ring of blades |
| 5 마스터 "선풍" | + `cyclone` every 6 s | funnel of streak ribbons, spiral dust decal, whistling |

### 2.7 stoneSpires 대지 송곳 (eruption lines [G], heavy)
**`stoneSpire`** (one entity per spire; all spires of a line are spawned at cast time)
| Field | Meaning |
|---|---|
| x,y,z | spire centre on the ground (`1.5 + k·1.2` m from the player along the line). Lines stop at Void. |
| dx,dz | line direction. |
| radius | eruption radius 1 (×area). |
| phase | 0 pending (not yet erupted) · 1 erupting · 3 aftershock re-eruption (Lv4+). |
| power | 0.25 while pending (show at most a faint crack, or nothing); eruption: env over 0.35 s (rise 0.05, fall 0.15), then 0.15 (rubble stub) until life ends; aftershock repeats the envelope. |
| data[0] | eruption delay (s since spawn) = `index × 0.06`. data[1] = index in line. data[2] = 1 for the last spire of the line. |
| life | until its eruption (or the aftershock 0.5 s after the line completes) + 0.35 s. |
Erupt visual on the phase 0 → 1 (and 1 → 3) edge: basalt wedge thrust, dust burst.

**`stonePillar`** (Lv3+, at the last spire of each line): x,z,y ground, dx,dz line dir, radius 0.8 (obstacle), life 4 s
(×duration; ×2 with earth resonance), env(0.1/0.3). data[0] = enemy-contact count 0..3 (draw progressive cracks; breaks
at 3). Max 6 alive (oldest retired). On end: burst `pillarBlast` (r2.5 Lv5, or r2 with earth resonance; at y + 0.6)
— if neither applies, the pillar just crumbles (death tail).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 1 line × 6 spires | basalt wedges, ochre crack decal |
| 2 | 2 lines at ±20°, 7 spires | twin lines, dust bursts |
| 3 | last spire → `stonePillar` 4 s | pillars with glowing ochre seams |
| 4 | 3 lines (−25°, 0°, +25°) + aftershock (phase 3) at 50 % | second eruption with thrown debris |
| 5 마스터 "대지의 이빨" | 네 번째 시전마다 조준점을 중심으로 4방향 × 5개 송곳 추가 · 돌기둥 파괴 시 폭발 (`pillarBlast`) | 조준 방향을 따라 십자로 솟는 송곳 |

### 2.8 prismRay 프리즘 광선 (sweeping beam)
**`prismRay`** (one per beam)
| Field | Meaning |
|---|---|
| x,z | follow the player every step; y = ground + 1.3 (chest height). |
| dx,dz | current beam direction. Sweep: yaw lerps data[0] → data[1] over 0.5 s; hold: data[1]; verdict: toward the target. |
| length | beam length 14 (Lv1) / 18 (Lv2+) ×√area×weather. Verdict: `min(full, distance to target + 0.5)`. |
| radius | beam half-width 0.4 (×area). |
| phase | 0 sweep (0.5 s) · 1 hold (0.5 s) · 2 Verdict lance (Lv5 primary beam, 1.2 s). |
| power | env(0.05/0.1); verdict with no target ≤ 0.3. |
| data[0] | start yaw · data[1] end yaw · data[2] sweep progress 0..1 (1 after the sweep). |
| data[3..4] | refraction point x,z (Lv3+) · data[5] = 1 once refracted this sweep (0→1 edge = flash). |
| data[6] | Verdict ramp tick count (damage +5 %/tick) → intensify the lance with it. |
| life | 0.5 + 0.5 (hold) or 0.5 + 1.2 (verdict). |
Refraction (Lv3+, once per sweep): at the first elite/shielded enemy or crystal/ice sheet the beam touches, two
sub-beams of 8 m at the beam yaw ±30° fire **instantly** from (data[3], data[4]) — draw them as a ~0.15 s flash when
data[5] goes 0 → 1 (they are not entities).
Twin (Lv4+): a second `prismRay` mirrored (opposite arc, opposite rotation, never Verdict, life 1.0 s).

**`prismShard`** (Lv5: enemies killed by Prism burst into up to 3 homing shards): x,z homes on a target at 14 m/s,
y = ground + 1.2, radius 0.3, life 1.2 s, dx,dz motion dir; dies on impact (no burst).

**chain `prismRefract`** (light-resonance runs only): a 6 m ray from a Prism kill along player → corpse at `y+1.3`, power 0.6.

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 40° sweep, 14 m, hold 0.5 s | gold beam, geometric sigil at origin |
| 2 | 70° sweep, 18 m | longer beam, prismatic fringe |
| 3 | Refraction (data[3..5]) | rainbow-fringed split rays, lens flare at split |
| 4 | Twin Rays (2nd entity) | two beams crossing like scissors |
| 5 마스터 "광휘의 심판" | hold → Verdict lance (phase 2) on Strongest; kills → `prismShard` ×3 | thick white-gold lance, sigil ring at target, chromatic pulse |

### 2.9 umbralField 저주의 장 (curse zone)
**`umbralField`**: x,z = densest cluster (fixed), y ground, radius 3.5 (Lv1) / 4.2 (Lv2+) ×area×weather(fog etc.),
phase 1 (constant while visible), life 4 s (×duration), env(0.4/0.5). Ticks every 0.5 s (first tick at 0.4 s).
On expiry at Lv5 burst **`umbralCollapse`** (radius = field r, y + 0.4, power 1) — the field's phase-2 state is never
observable (§10); use the burst for the collapse.

**`wraith`** (Lv3+): homing ghost, x,z → nearest enemy (≤ 10 m) at 9 m/s, y = ground + 1.1, radius 0.4, life 3 s,
env(0.1/0.3), dx,dz motion dir. On impact burst `wraithHit` (r0.8 at target chest, power 0.6). Cap 6 alive. If it has
no target it lingers in place and fades.

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | 1 field r3.5, Curse | black ground pool, violet rim tendrils |
| 2 | r4.2, −20 % speed inside | rising wisps |
| 3 | deaths inside release `wraith` | ghost wisps streaking out |
| 4 | 2 fields (2nd at next densest ≥ 6 m) | — |
| 5 마스터 "망각의 수확" | Collapse burst on expiry | inverted-glow implosion, vignette darkening pulse, reversed whoosh |

### 2.10 gravityWell 중력장 (thrown singularity → pull → implosion)
**`gravityWell`**
| Field | Meaning |
|---|---|
| x,z | phase 0: lerp player → landing point over 0.5 s; then fixed at the landing point. |
| y | phase 0: ground + `1.2 + 10u(1−u)` (thrown arc); phase 1: ground + 1; phase 2/3: ground + 0.8. |
| radius | pull radius 5 (Lv1) / 6 (Lv2+) ×area×weather. |
| phase | 0 thrown (0.5 s) · 1 pull (2.5 s ×duration) · 2 implode (0.3 s) · 3 repulse (Lv5, starts 0.4 s after implosion, 0.3 s). |
| power | 0.4 in flight; pull env fade-in 0.2; implode 1 → 0 over 0.3 s; repulse envelope over 0.3 s. |
| data[0] | implosion radius 2.5 / 3 (×area×weather). data[1] = repulse radius (6 at Lv5, else 0). |
Implosion: burst `gravityImplode` (radius = data[0], at the well, power `min(1, 0.5 + enemies/16)`). Repulse: burst
`gravityRepulse` (radius = data[1], power 1).

**`debrisShard`** (Lv3+, 6 per implosion, evenly spread + seed rotation): x,z flies outward along dx,dz at 16 m/s for 6 m
(life 0.375 s), y = ground + 0.8, radius 0.35, env(0/0.1).
**`wellTether`** (Lv4+, between consecutive wells ≤ 10 m apart): capsule from well A's landing point (x,z) along dx,dz
for `length` m to well B, half-width `radius` 1, y = ground + 0.6, life = throw + pull time, env(0.6/0.2).

| Lv | Gameplay | Visual change |
|---|---|---|
| 1 | pull r5 → implosion r2.5 | indigo sphere, pink accretion ring, lensing |
| 2 | pull r6, implosion r3 | wider lensing, orbiting dust |
| 3 | implosion throws 6 `debrisShard` | debris orbits then flies out |
| 4 | 2 wells + `wellTether` | glowing tether line between wells |
| 5 마스터 "붕괴점" | repulse wave r6 (phase 3) + Crush | double shockwave (in, then out), strong lensing pulse, sub-bass thump |

### 2.11 hellfire 지옥불 (Tier II of fireball; levels II-1..II-3 = `level` 1..3)
**`hellfireMeteor`** (player palette, a friendly telegraph): x,z = impact point (fixed). y = ground + 14 while waiting
(`power 0`, meteors after the first wait `k × 0.12` s), then falls linearly to the ground over 0.5 s (`power 1`).
dx,dz = (0.35, 0.94) fixed slant hint for the trail. radius = impact radius 3 (×area) → draw the landing marker at it.
phase 0 throughout (it is removed on the impact step). life = delay + 0.55.
Impact: burst `hellfireImpact` (r = impact r, ground + 0.4) + a `hellfirePit`.

**`hellfirePit`** [G]: x,z,y ground, radius 3.5 (II-1/II-2) / 4 (II-3) ×area, phase 1, life 4 s (×duration),
env(0.2/0.5). Max 3 pits per spell (the oldest is removed early). Enemies inside build Heat → **`hellfireCombust`**
burst (r2, at enemy ground + 0.8, power 1) when they combust (≤ 10/s; II-3 chains popcorn-style).

**`fireWall`** [G] (II-2+): capsule from the new pit's centre (x,z) along dx,dz for `length` (= distance to an older
pit ≤ 9 m); half-width `radius` 0.6. y = ground + 0.05, phase 1. data[0..1] = the two pit ids (render may use them to
anchor ends). power = min(both pits' power, env(0.25/0.3)); dies with either pit.

| Lv | Gameplay | Visual change |
|---|---|---|
| II-1 | 1 meteor; pit r3.5; Heat → Combust | meteor with smoke ribbon, crater decal with emissive lava cracks, 1 pooled light per pit |
| II-2 | 2 meteors; pits ≤ 9 m joined by `fireWall` | vertical fire-curtain meshes between pits |
| II-3 | pits r4; Combust gives Heat to neighbours (chain combustions) | popcorn combustion chains, heat haze over the network |

### 2.12 thunderstorm 천둥 폭풍 (Tier II of chainLightning)
**`stormCloud`** (persistent while casting; re-casts every 1 s refresh `life` = 3.5 s)
| Field | Meaning |
|---|---|
| x,z | data[1]=0: follows the player with ~1 s first-order lag. data[1]=1 (II-3 roaming cloud): moves at 6 m/s toward the densest point ≤ 18 m of the player. |
| y | ground + 9 (cloud base). |
| radius | strike zone 9 (×√area). |
| phase | 1. |
| power | env(0.4/0.5). |
| data[0] | strike flash 1 → 0 (decays 5/s); set to 1 on every strike. data[1] = roaming-cloud flag. |
Every strike (0.3 s II-1, 0.22 s II-2+): chain **`thunderstorm`** (cloud centre at y+9 → target chest → jumps), burst
**`thunderStrike`** (r1.2 at target y + 0.2). II-3: every 10th strike of a cloud adds burst **`thunderclap`** (r4).
II-2+: strikes electrify puddles/crystals ≤ 2 m (world `puddleElectrify` etc., §3).

| Lv | Gameplay | Visual change |
|---|---|---|
| II-1 | 1 cloud, strike every 0.3 s, chains to 2 | dark rolling cloud, internal violet flashes, branching bolt ribbons, scorch stars |
| II-2 | strike every 0.22 s, electrify ground | denser strikes, electrified puddles |
| II-3 | + roaming 2nd cloud; Thunderclap every 10th strike | two clouds; clap shockwave. Screen flash rate cap 3 Hz |

### 2.13 absoluteZero 절대 영도 (Tier II of frostLances, self-centred)
**`absoluteZeroNova`**: x,z = player at cast (fixed), y = ground + 0.2. radius grows 0.3 → data[0] over 0.25 s
(data[0] = nova radius 6 II-1 / 7.5 II-2+, ×area). phase 1. life 0.35 s, env(0.03/0.1). Expanding hex-frost dome flash.
**`coldAura`**: x,z follow the player, y = ground + 0.05, radius 3 (×area), phase 1, life refreshed to 6 s by each cast
(effectively permanent while owned), env(0.3/0.5). Frost-creep decal around the player.
**Ice Statues**: non-elite enemies Frozen by this spell. There is **no dedicated public channel**: they appear as
`frozen > 0` on non-elite enemies (draw the ice shell for every frozen enemy; §10).
II-3 shatter: burst **`statueShatter`** (r3 at the statue chest, power 1) + chain **`iceShards`** (pairs statue → each hit enemy).

| Lv | Gameplay | Visual change |
|---|---|---|
| II-1 | nova r6 + cold aura r3; frozen non-elites become statues | hex-frost dome flash, frost-creep decal, ice-shell overlay |
| II-2 | nova r7.5; statue Freeze 2 s; touching a statue chills | larger dome; frost spreading from statues |
| II-3 | statues shatter (next nova / freeze end) | crystal debris + chime, shard lines |

### 2.14 infernoTornado 지옥불 토네이도 (fusion fire 60 / wind 40)
**`infernoTornado`**
| Field | Meaning |
|---|---|
| x,z | roams toward the densest point (re-target 1 s) at 4 m/s (gale ×1.4 + wind drift); never closer than 3 m to the player. Binary lock (F2+): both tornadoes orbit their midpoint at r2.2 (2 rad/s) for 2 s. |
| y | ground. |
| radius | core radius 2.5 (×area), +0.15 per enemy Burn it eats (max +1.5). |
| length | pull radius 5 (×area). |
| phase | 1. |
| power | env(0.3/0.5). |
| data[0] | spin angle (+8 rad/s). data[1] = feed level 0..1 (10 feeds). data[2] = 1 while binary-locked. |
| life | 6 s (F1–F2) / 8 s (F3) ×duration. |
Binary lock start: burst **`tornadoBinary`** (r5 at the midpoint, y + 2).

**`tornadoTrail`** [G]: one segment every 0.4 s at the tornado position; y = ground + 0.05, radius 1 (2 m wide),
life 3 s (×duration; rain ×0.5, heat wave ×1.5), env(0.15/0.6), data[0] = 1 while flaring (F3 expiry, 1 s, double damage).
**`emberBolt`** (F3, 8 on expiry, evenly around data[0]): x,z flies along dx,dz at 20 m/s (10 m), y = ground + 1.5,
radius 0.5, life 0.5 s, env(0/0.1).

| Lv | Gameplay | Visual change |
|---|---|---|
| F1 | 1 tornado 6 s, pull, burning trail, feeding | twisted funnel ~8 m: flame-noise inner shell + mint streak outer shell, embers on curl noise, scorch trail, orange pooled light, heat haze |
| F2 | 2 tornadoes (2nd ~8 m to the side); binary lock 2 s (+30 %) | two funnels; light directional shake on lock |
| F3 | life 8 s; expiry ejects 8 `emberBolt` + trail flare | funnel grows toward ~11 m; ember volley; trail flares |
Funnel height may scale with data[1] (feeding). Palette #FFB84A → #FF5A1F, streaks #D8FFF2, soot black.

### 2.15 stormDeluge 전격 폭우 (fusion water 30 / lightning 70)
**`stormDeluge`**: x,z cell centre (drifts 1 m/s toward the next densest point), y = ground (draw the cloud disc at
~9 m above; bolts start at ground + 9). radius 7 (F1) / 8 (F2+) (+2 in rain) ×area. phase 1. life 6 s (×duration;
heat wave ×0.75). env(0.4/0.6). data[0] = bolt flash 1 → 0 (decays 4/s). data[1] = 1 once the Torrent fired.
Everything inside is Wet (rain streaks inside the cylinder, wet-sheen decal).
Each bolt: chain **`stormBolt`** (ground+9 → target chest, power 1); arcs to Wet neighbours ≤ 3 m: chain **`stormArc`**
(pairs struck → neighbour, power 0.7, max 6). Mana storm: 25 % double strikes.
F3 Torrent (last 1 s): burst **`stormTorrent`** (radius = cell r, ground + 0.5) and 6 dynamic puddles r1.5 (8 s) on a
ring at 0.6 × radius, immediately electrified (`puddle` phase 1, §3).

| Lv | Gameplay | Visual change |
|---|---|---|
| F1 | cell r7, 1 bolt / 0.4 s, arcs | dark cloud disc with violet flicker, rain, vertical bolts + low skimming arcs, hex ripple |
| F2 | 2 bolts per interval, r8 | doubled bolt rate |
| F3 | Torrent + 6 electrified puddles | collapse downpour, electrified puddle ring |
Flash per bolt capped 2 Hz. Palette #4FC3F7, #D8F6FF, #E9E4FF, #7C6CFF.

### 2.16 emSingularity 전자기 특이점 (fusion lightning 70 / gravity 30)
**`emSingularity`**
| Field | Meaning |
|---|---|
| x,z | stationary core at the densest point. y = ground + 1.2. |
| radius | tether reach 8 (×area) (also the Magnetar pull radius). |
| length | discharge radius 3 (×area). |
| phase | 1 tethering (3 s) · 2 yank (0.3 s) · 3 Magnetar (F3, 2 s) · 4 fade-out (0.35 s, after discharge or magnetar). |
| power | phase 1 fade-in 0.25 s; phase 3 = 1; phase 4 fades 1 → 0 over 0.35 s. |
| data[0] | live tether count (0 after discharge). data[1] = discharge flash 1 → 0 (decays 3/s). |
| life | 3 + 0.3 (+2 F3) + 0.35. |
Tethers are chain events: **`emTether`** every 0.25 s — `points` are pairs (anchor → enemy chest); anchor = core
(y+1.2) or, for F2 second-order tethers, the parent tethered enemy; power `min(1, 0.4 + n/12)`. Render tethers from the
latest event and keep each ~0.3 s (they refresh every 0.25 s).
Discharge (end of phase 2): burst **`emDischarge`** (radius = length 3, at core height, power 1) and chain **`emSnap`**
(pairs snapped enemy → neighbour ≤ 4 m, power 0.8). Magnetar (F3) silently deletes hostile `enemyBolt` projectiles within 3 m of the core (never telegraphs, zones or seal fields)
(enemy bolts vanish — play an absorb spark on the id disappearing near the core).

| Lv | Gameplay | Visual change |
|---|---|---|
| F1 | ≤ 8 tethers, reel in, discharge r3 | metal ring core with spinning field-line torus shells, jagged violet tethers, scorch star + hit-stop at discharge |
| F2 | second-order tethers (≤ 16) | tether web (enemy → enemy lines) |
| F3 | Magnetar 2 s (phase 3): pull r8, absorbs enemy projectiles | lensing on the core, iron-filing streams |
Palette #E9E4FF, #7C6CFF, #FF7AE0, #2B1B6B.

### 2.17 thermalShock 열충격 (fusion fire 50 / ice 50)
**`thermalShock`**
| Field | Meaning |
|---|---|
| x,z | cycle centre (densest point), fixed. y ground. |
| radius | phase radius 5 (×area). |
| phase | 0 cold/charging (0.8 s) · 1 heat (0.3 s) · 2 done (0.1 s tail). |
| power | env(0.05/0.3); 0 while a second cycle waits (see below). |
| data[0] | temperature −1 (cold) → +1 (heat), linear over the 0.8 s delay → drive blue → orange. data[1] = fractures this cycle. |
| life | 1.2 s. |
Cold phase start: burst **`thermalCold`** (r5, ground + 0.3, elements [ice]). Heat (phase 0 → 1): burst
**`thermalHeat`** (r5, ground + 0.4, elements [fire]); each marked enemy fractures: burst **`thermalFracture`** (r1.2 at
its chest, power 1 if it was Frozen else 0.7) + chain **`thermalShard`** (pairs fracture → up to 3 shard targets ≤ 4 m,
elements [ice], power 0.7). Thermal Marks are not exposed per enemy (§10).
F2 second cycle: a new `thermalShock` entity at the then-densest point, waiting 0.3 s with `power 0` and `age` held at 0
(phase 0), then it runs its own cold → heat.

| Lv | Gameplay | Visual change |
|---|---|---|
| F1 | cold (Chill + Mark) → heat 0.8 s later → fractures | blue frost dome + hex shard ring → orange flame bloom through cracks; frost decal cracking orange; pooled light blue → orange |
| F2 | 2 cycles per cast | second dome hops to the next cluster |
| F3 | fractures chain into marked neighbours ≤ 3 m (≤ 6) | fracture chains, 2-frame hit-stop on clusters |
Palette #BEEBFF, #6FC8FF → #FFB84A, #FF5A1F.

### 2.18 Ultimate 원소 폭주
`ultimate` event (`x,z` player) + `announce.ultimate`, then burst **`ultimateNova`**: at player (`y + 0.5`), radius 9,
elements `[lightning]`, power 1 (+ its `hit` events). `player.ultActive` counts 8 → 0 s: keep an aura on the player;
all spell areas are ×1.3 and cooldowns halved during it.

### 2.19 Other player-side bursts
- **`dashNova`** (relic 질주의 장화 `dashBoots`, rule `dashNova`): at the player position at dash start, radius 3,
  elements `[fire]`, power 1, not hostile. Flat fire ring expanding to exactly 3 m in ≈ 0.25 s, embers, scorch fading
  ≈ 1 s — player fire palette, never hostile.

---

## 3. World zones and environment objects

World objects come from `world.envObjects` (static: `puddle`, `crystal`, `heatVent`, `sporePod`, `rubble`, `brazier`,
`dryBrush`, `manaConduit`) — the renderer draws those from world data. At runtime spells add **dynamic** objects
(puddles, poison clouds, rubble). Timed states are mirrored by world-zone FxEntities (`spellId ''`, not hostile).
`brazier` has no reactions in v1.

### 3.1 `puddle` (dynamic puddles only)
Spawned by tidalWave / stormDeluge torrent. x,y,z centre on the ground, radius (weather-scaled; may grow by corrosive
spread), life (weather-scaled). power: fade-in 0.3 s, fade-out over the last 1 s.
phase = current state of the linked puddle: **0 water · 1 electrified · 2 ice sheet · 3 toxic · 4 mud**.
Static (world) puddles have **no** `puddle` entity — draw them from world data and show their state from the state
entities below (§10).

### 3.2 Timed state entities (`envState`; kind = state key)
x,y,z = object centre on the ground; `radius` = the object's radius (not the effect range — effect ranges are in the
`env` event radius); life = state duration; power = `min(1, age/0.15, (life−age)/0.3)`. The state ends when the entity
disappears (some ends produce an event, listed).
| kind | Object · trigger element | Duration | Visual | End |
|---|---|---|---|---|
| `puddleElectrify` | puddle · lightning (arcs to other puddles ≤ 4 m: chain `puddleArc`) | 3 s | crackling water, blue-violet sparks (damages enemies) | — |
| `puddleFreeze` | puddle · ice (also cold snap after 4 s) | 6 s | ice sheet (slows, chills) | melts early on fire (`env iceMelt`) |
| `puddleToxic` | puddle · poison | 8 s | green corrosive pool | water grows it (`corrosiveSpread`), fire → smoke |
| `puddleMud` | puddle · earth | 6 s | mud (slows) | — |
| `puddleLift` | puddle · gravity | 1 s | water lifted into a floating orb | burst `puddleLift` (r2.5 splash, ground + 0.3) |
| `flammableIgnite` | dryBrush · fire (lightning 50 %) | 8 s | burning brush; burn radius max(r, 2.5) | static brush is burnt for the rest of the run (ash) — no event |
| `crystalRefract` | crystal · light | 3 s | glowing crystal | burst `crystalPulse` (r4, ground + 1) |
| `crystalCapacitor` | crystal · lightning | 3 s | charging crystal | chain `crystalCapacitor` (crystal y+2 → ≤ 4 enemies ≤ 8 m) |
| `deviceCharge` | manaConduit · lightning | 10 s | charged device (player cooldowns ×0.85 within 8 m) | — |
| `deviceBeam` | manaConduit · light | 6 s | device firing | one chain `deviceBeam` per second (device y+2 → nearest enemy ≤ 14 m) |
Non-state world entities (also `envState` behaviour):
| kind | Meaning |
|---|---|
| `puddleSteam` | steam column r2 for 2 s where a puddle was boiled (puddle consumed for 20 s) |
| `steamCloud` | Steam Burst reaction cloud r3, 2 s; y = victim's feet height |
| `crystalBeam` | refracted ray 0.2 s: origin x,z, y = ground + 1.5, dx,dz, length 10, radius 0.6 (two per `crystalRefract`, ±0.61 rad off the incoming direction) |

### 3.3 World poison clouds (`envCloud`)
`toxicSmoke` (from a toxic puddle hit by fire: r3, 4 s) and `sporeCloud` (spore pod hit by wind: r2.2, 4 s, spawned 2 m
downwind). x,z drift with the wind; y ground; radius; power = `min(1, age/0.3, (life−age)/0.6)`; elements `[poison]`.

### 3.4 Object reactions (`env` events — `{kind, x, z, radius}`)
`radius` = the effect radius (what to draw). Events marked (+burst/+chain) also emit that one-shot.
| env kind | Object × element | radius | Effect / extra one-shots |
|---|---|---|---|
| `puddleElectrify` | puddle × lightning | puddle r | state 3 s; chain `puddleArc` to each puddle ≤ 4 m (ground + 0.2, power 0.6) |
| `puddleFreeze` | puddle × ice, cold snap | puddle r | state 6 s |
| `puddleSteam` | puddle × fire | 2 | `puddleSteam` entity; puddle gone for 20 s (static) / removed (dynamic) |
| `puddleToxic` | puddle × poison | puddle r | state 8 s |
| `puddleMud` | puddle × earth | puddle r | state 6 s |
| `puddleSpray` | puddle × wind | 3 | spray cone away from the source (gale: downwind) wets enemies |
| `puddleLift` | puddle × gravity | 2.5 | state 1 s, then burst `puddleLift` |
| `iceMelt` | ice sheet × fire | puddle r | ice → water |
| `corrosiveSpread` | toxic puddle × water | new r | puddle grows +1 m (max +3) |
| `corrosiveSmoke` | toxic puddle × fire | 3 | spawns `toxicSmoke` |
| `gasExplosion` | poisonCloud / sporePod × fire | r + 1 | + burst `gasExplosion` (ground + 0.5, elements [poison, fire]); cloud consumed (spore pod regrows 30 s) |
| `gasPush` | poisonCloud × wind | cloud r | cloud moves 6 m, grows ×1.3, +1 s; sporePod × wind → `sporeCloud` (pod regrows 30 s) |
| `gasBurnOff` | poisonCloud × light | cloud r | cloud removed |
| `flammableIgnite` | dryBrush × fire / lightning | max(r, 2.5) | state 8 s |
| `fireSpread` | gale weather pulse | 1 | Burn jumped downwind to the enemy at (x,z) |
| `crystalRefract` | crystal × light | 10 | 2 `crystalBeam`s + state 3 s → burst `crystalPulse` |
| `crystalCapacitor` | crystal × lightning | 8 | state 3 s → chain `crystalCapacitor` |
| `crystalShatter` | crystal × heavy/earth | 4 | + burst `crystalShatter` (ground + 1, [earth]); crystal gone 20 s; leaves invisible dynamic rubble (§10) |
| `rubblePull` | rubble × gravity | 2 | + burst `rubblePull` (ground + 0.5, [earth]); static rubble gone for the run |
| `ventThermal` | heatVent × ice | 4 | + burst `ventThermal` ([water]) — steam blast |
| `ventErupt` | heatVent × fire (heat wave: every 15 s) | 3 | + burst `ventErupt` ([fire]) — lifts enemies |
| `ventGeyser` | heatVent × water | 2.5 | geyser lift (no burst) |
| `deviceOverload` | manaConduit × dark | 6 | + burst `deviceOverload` (ground + 1, [dark]) |
| `deviceCharge` | manaConduit × lightning | 8 | state 10 s |
| `deviceBeam` | manaConduit × light | 14 | state 6 s, 1 beam/s |
| `weatherShift` | scheduled weather change | 0 | at the player; follows `announce.weatherShift` |
| `rubbleSpawn` | (reserved; never emitted in v1) | 0.8 | — |
Consumed static objects (crystal 20 s, boiled puddle 20 s, spore pod 30 s, burnt brush / pulled rubble for the run) have
**no state channel**: hide them on the event and restore after the listed time.

### 3.5 Weather pulses
- Mana storm: every few seconds a strike on a random enemy ≤ 20 m of the player: chain `manaStrike` (y+14 → y+0.5) +
  burst `manaStrike` (r1.6, ground + 0.2, [lightning]).
- Rain re-wets enemies within 30 m every 6 s (status events only). Gale spreads Burn downwind (`env fireSpread`).
- Heat wave self-erupts every heat vent every 15 s (`ventErupt`). Cold snap freezes puddles older than 4 s.

---

## 4. Hostile attacks and telegraphs

All kinds below have `hostile: true`, `spellId ''`, `level 1`, `tier 0` and use the hostile colour language. `y` is the
ground height at (x,z) unless stated. **`elements` is `[]` for every telegraph and every telegraph follow-up**
(`enemyBolt`, `enemyBeam`, `ringShock`, `sweepBeam`, `fragmentFall`, `volatileBlast`) — the element only reaches
`playerHit.element`. Only the ground zones carry `elements` (§4.3). `radius` = exact hit volume (player radius is added
by the sim). `seed` stable per entity.

### 4.1 Telegraph semantics (`telegraphCircle`, `telegraphLine`, `telegraphRing`, `telegraphCone`, `volatileBlast`)
- `life = warn + 0.12`. `warn` = `life − 0.12`.
- **phase 0 = warning**: `power = age / warn` (0 → 1). Outline at full size from the first frame; fill grows with power
  (fill-to-edge).
- **phase 1 = strike instant**: first step with `age ≥ warn`; power then decays 1 → 0 over 0.12 s. Sharp flash at full
  geometry. Damage (if any) and the follow-up entity happen on this step.
- **Cancel**: an enemy-owned telegraph can vanish while still in phase 0 (owner died, frozen, staggered, slowed below
  80 %, or knocked back during the wind-up) → fade out in ≈ 0.1 s, no flash. Boss and death-blast telegraphs have no
  owner and never cancel. On boss defeat every hostile fx (except `sealField`/`coreGate`) is removed at once.
- Telegraphs never move after spawn.

| kind | Geometry | data[] |
|---|---|---|
| `telegraphCircle` | disc at x,z, radius | — |
| `telegraphLine` | capsule from x,z along (dx,dz) for `length`, half-width `radius` | — |
| `telegraphRing` | annulus at x,z; `radius` = FINAL ring radius (the follow-up grows 0 → radius) | [0] band width (hit band `radius ± width/2`), [1] gap half-angle, [2] gap count n, [3..3+n−1] gap centre yaws (0..2π) |
| `telegraphCone` | sector at x,z facing (dx,dz), range `length` (= radius) | [0] half-angle, [1] sweep sign: the beam sweeps from `centre − sign·half` to `centre + sign·half` (draw a leading-edge arrow) |
| `volatileBlast` | disc, radius 3.4, warn 1.2 s, damages at strike | — (also burst `volatileBlast` at strike) |
Ring gaps are SAFE wedges through the whole ring (centre to radius).

Uses:
| Source | kind | Numbers | Follow-up |
|---|---|---|---|
| dartling / sentinel (charger) | telegraphLine, radius = enemy radius, length 12 | warn 0.8 / 0.95 s | the enemy dashes along it (16 / 14 m/s) — no entity |
| sentinel slam | telegraphCircle r3 at the dash end | warn = 0.95 + dash time (≈ 1.81 s); damages at strike | — |
| hexwisp (ranged) | telegraphLine, radius 0.35, length 21.6, **y = muzzle** (enemy y + 0.9·scale) | warn 0.5 s | `enemyBolt` |
| ringOrb (turret) | telegraphLine, radius 0.65, length 22, **y = orb** (enemy y + 0.6·scale) | warn 1.0 s | `enemyBeam` |
| warden (seal mini-boss) | telegraphRing r8, width 1.5, no gaps | warn 1.1 s | `ringShock` 0.75 s (playerHit element earth) |
| blinker | telegraphCircle r1.35 at the destination, damages at strike | warn 0.6 s | bursts `blinkOut` (origin, r = enemy r) / `blinkIn` (destination, r1.35) when it teleports |
| broodrift (summoner) | telegraphCircle r3, 3 m in front | warn 0.85 s, no damage | burst `riftSummon` (r3) as children appear |
| volatile mutation corpse | volatileBlast | r3.4, 1.2 s | burst `volatileBlast` |
| boss | see §4.5 | | |

### 4.2 Damaging hostile entities
| kind | Geometry | life | Behaviour / visual |
|---|---|---|---|
| `enemyBolt` | sphere at x,y,z (muzzle height), radius 0.35, moves along (dx,dz) at 9 m/s (`vx,vz` internal) | ≤ 2.4 s | hexwisp curse bolt (dark). Dies when it damages the player or hits a Blocked cell / tall collider (burst `enemyBoltFizzle`, r 0.35, power 0.5). Dashing through it does not consume it. phase 0, power 1. |
| `enemyBeam` | capsule from x,z along (dx,dz), length 22, half-width 0.65, y = orb height | 0.4 s | ringOrb beam (lightning). Damages once. power 1 → 0 over life. |
| `sweepBeam` | capsule from x,z (boss) along the CURRENT (dx,dz), length 28, half-width 0.8 | 2.5 s | dx,dz updated each step: yaw = data[0] + (data[1] − data[0])·age/life. Hits at most every 0.5 s. power 1, fades over the last 10 %. |
| `ringShock` | annulus at x,z, current radius `radius` grows 0 → `length` over life; band width data[0]; gaps as telegraphRing data[1..] | 1.75 s boss / 0.75 s warden | hits once. power 1 → 0.5. |
| `fragmentFall` | disc at x,z, radius 2.5 | 0.45 s | boss shard impact: damage + burst `fragmentImpact` on its first update (= strike step). Shard lands at age 0; crater/debris fade with power 1 → 0. |

### 4.3 Hostile ground zones (`elements` set for tinting)
All: phase 0 = warning (power 0 → 1, harmless), phase 1 = damaging (ticks every 0.5 s while the player is inside;
re-entering damages at once), power fades 1 → 0 over the last 0.5 s.
| kind | Source | radius | warn | life | elements |
|---|---|---|---|---|---|
| `voidPool` | devourer (every 4 s) | 2.2 | 0.6 s | 6 s | [dark] |
| `acidPool` | corrosiveHull trail / death | 1.4 / 1.82 | 0.45 / 0.55 s | 3.2 s | [poison] |
| `emberZone` | fireCore trail / death | 1.2 / 2.0 | 0.45 / 0.65 s | 2.6 s | [fire] |

### 4.4 Non-damaging hostile visuals and enemy-drawn effects
- **`supportLink`**: prismCore → shielded ally tether. x,y,z = prism (updated each step; y = prism feet), data[0..2] =
  ally x,y,z (feet), (dx,dz) unit toward the ally, `length` = horizontal distance, `radius` 0.15 (beam thickness hint),
  life 0.6 s, power 1 → 0. Removed early if either end dies. Emitted every 8 s, ≤ 6 links.
- Drawn from the enemy itself (no fx entity): bloomwisp heal aura r7 (type `bloomwisp`), empowering aura r6
  (`mutation & 512`), shielded-mutation barrier (`shield > 0`), bulwark frontal shield (type `bulwark`; see §6),
  splitting (burst `mutationSplit`, r = 2 × enemy r, when the enemy shrinks and clones appear).

### 4.5 Seal / core / boss
- **`sealField`** (one per seal POI, `life Infinity`): x,y,z = seal POI, radius 9 (channel ring; player must be inside),
  data[0] = Poi.id, power = channel progress 0..1 (25 s total), phase 0 idle · 1 channelling (player inside) · 2 paused
  (started, player outside) · 3 completed (held permanently, §9.4). `hostile` true until completed, then false. Completion: burst `sealComplete`
  (r9, not hostile).
- **`coreGate`** (spawned when the core opens, `hostile false`, persistent): radius 4 = trigger radius (entering starts
  the boss), data[0] = Poi.id, phase 0 open (inviting) · 1 boss active · 2 boss defeated.
- **Boss 부서진 세계의 수호자 (`shatteredGuardian`)**: enemy type with `elite 3`, scale 3, hovers 1.7 m, drifts toward the
  player at 0.9 m/s leashed 6 m around the core, always faces the player. `attack` ramps 0 → 1 during the last second
  before each pattern. Intro: 2.4 s without patterns; first pattern ≈ 3.4 s after start.
  | Pattern | Telegraph | Follow-up |
  |---|---|---|
  | sweep | telegraphCone at the boss, facing the player, length 28, half-angle 0.95 rad, warn 1.25 s | `sweepBeam` 2.5 s |
  | ring | telegraphRing r31 centred on the boss, width 1.5, gap half-angle 0.23, warn 1.1 s | `ringShock` 1.75 s |
  | fragments | n telegraphCircle r2.5; the first 5 around the player's predicted position, the rest scattered ≤ 12 m; warn 1.2 + k·0.04 s (staggered) | `fragmentFall` each |
  | summon | telegraphCircle r7, 4 m in front of the boss, warn 1.05 s, no damage | burst `riftSummon` r7 as the pack appears |
  | Phase (hp) | Interval | Patterns per volley | Ring gaps | Fragments | Summons | Damage |
  |---|---|---|---|---|---|---|
  | 1 (100–66 %) | 5.8 s | 1 | 2 | 8 | 5 | ×1.00 |
  | 2 (66–33 %) | 4.8 s | 1 | 3 | 12 | 8 | ×1.08 |
  | 3 (33–0 %) | 3.6 s | **2 at once** | 3 | 16 | 11 | ×1.16 |
  Order cycles `world.calamity.patterns` first, then sweep → ring → fragments → summon. Phase change: the next pattern
  comes ≤ 1.5 s later.

---

## 5. Statuses and reactions

### 5.1 Status intensity channels (`EnemyStore`, 0..1, derived every step)
| Channel | Formula / meaning | Visual |
|---|---|---|
| `burn` | `min(1, 0.35 + dps/16) · min(1, timeLeft/0.4)` (Heat raises dps) | flames, ember drip |
| `wet` | `min(1, timeLeft/0.6)` | glossy sheen, drips |
| `chill` | chill stacks / freeze threshold (5, elite 8; ice resonance/weather vary) | frost crust building up |
| `frozen` | `min(1, timeLeft/0.25)` while Frozen | full ice shell (statues included), anim stops |
| `shock` | `min(1, timeLeft/0.5)` | crackling arcs |
| `poison` | stacks / 10 | green veins, bubbles |
| `curse` | `min(1, timeLeft/0.4)` | violet sigil / dark aura |
| `airborne` | `min(1, timeLeft/0.3)`; the sim already raises `enemies.y` by 1.5 × airborne | tumble |
| `grounded` | 1 when a **floating** enemy is forced down (pulled + 1 s, frozen, slammed) | render at ground height, broken hover glow |
| `stagger` | `min(1, staggerTime/0.15)` (stagger, shock micro-stun, barrier-break stun) | stun stars / recoil pose |
| `shieldMax` | max shield seen (bar = `shield / shieldMax`) | shield bar |
Hard control (frozen / stagger / airborne) stops movement; `anim` also stops while frozen.

### 5.2 `status` events `{enemy (id), status, x, y (chest), z}` — on the application edge only, ≤ 30/s
| status | i18n `status.<id>` (ko) | When |
|---|---|---|
| burn | 연소 | Burn starts (re-applications add Heat silently) |
| wet | 습윤 | Wet starts |
| chill | 냉기 | first Chill stack (not emitted when the stack immediately freezes) |
| freeze | 빙결 | Frozen starts |
| shock | 감전 | Shock starts |
| poison | 중독 | first Poison stack |
| curse | 저주 | Curse starts |
| airborne | 공중 | lifted (elites get `stagger` instead; bosses immune) |
| stagger | 경직 | stagger starts (ICD 2 s) |
| grounded | (no key yet) | a floating enemy becomes Grounded |
| crush | (no key yet) | Crush starts (gravityWell Lv5) |
| purge | 정화 | a shield or an enemy buff was stripped by Light/purge |
| tenacity | (no key yet; label "저항") | boss / mini-boss became control-immune for 5 s |
`slow` and `stun` exist internally but emit **no** status event (§10).

### 5.3 Reactions (`reaction` event `{kind, x, y, z, radius, elements}`; x,y,z = target chest unless noted)
Label i18n key `reaction.<kind>`; floating-label policy (first 3 per run, then elites only) is the renderer's.
`radius` is ×1.15 under the `wideReactions` rule for area reactions (always use the event value). ≤ 40 events per kind per second.
| kind | Trigger (hit element × status) | radius | elements | Visual / extra |
|---|---|---|---|---|
| `shatter` | heavy hit × Frozen (also ice-resonance frozen deaths) | 3 | [ice] | ice burst; chain `iceShards` (≤ 6 shard targets, power 1 / 0.7 on death) |
| `toxicDetonation` | fire × Poison ≥ 3 | 3 | [poison] | green-orange explosion, applies Burn |
| `conductiveSurge` | lightning × Wet | 6 | [lightning] | chain `conductiveSurge` to ≤ 10 Wet enemies |
| `flashFreeze` | ice × Wet | 0.8 | [ice] | instant freeze crust |
| `steamBurst` | water × Burn | 2.5 (y − 0.4) | [water] | + `steamCloud` entity r3 2 s; knockback |
| `purgingFlare` | light × Curse | 3 | [light] | white flare; heals the player up to 5 HP (no playerHeal event, §10) |
| `gravitySlam` | gravity × Airborne | 2 (y − 0.9, ground impact) | [gravity] | slam crater, Grounded |
| `overload` | fire × Shock | 2 | [fire, lightning] | electric fire blast, Stagger |
| `crystalConduct` | lightning × Frozen | 1 | [lightning] | +2 chain jumps, hit ×1.4 |
| `thermalCrack` | fire × Chill ≥ 2 / Frozen | 1 | [fire] | crack + steam, hit ×1.6 |
| `crushingSpire` | earth × pulled/Grounded | 1 | [earth] | spike impale, hit ×1.5, brief stun |
| `wildfire` | wind × Burn | 4 | [fire] | chain `wildfire` (cone downwind/away, ≤ 4) |
| `windChill` | wind × Wet | 1 | [wind] | frost gust, +Chill |
| `corrosiveSpread` | water × Poison | 3 | [poison] | chain `corrosiveSpread` to Wet neighbours (power 0.7) |
| `blight` | poison × Curse | 1 | [poison] | rot mark (poison ×1.5 for a while) |
| `magnetize` | gravity × Shock | 1.5 | [gravity] | chain `magnetize` arcs to Shocked neighbours (power 0.6), Grounded |
| `barrierBreak` | light breaks a shield | 1.2 | [light] | shield shatter + stun |
`evaporate` (fire × Wet, hit ×2.0, consumes Wet) emits a `reaction` event (kind `evaporate`, radius 0, count 1) since
2026-12-12 with `minor: true` (show the small burst, keep it OUT of the HUD reaction feed), at most 4 events / s
(`COMBAT.minorReactionEventsPerSecond`; the reaction still resolves beyond that), per-target ICD 0.5 s like every
reaction, mana refund under the shared per-second cap; it is never an elite ward kind.
Existing ko labels: 파쇄! (`reaction.shatter`), 순간 빙결! (`flashFreeze`), 증기 폭발! (`steamBurst`), 불길 확산!
(`wildfire`); the other keys still need entries (the file uses older ids — §10).
Spell-specific exclusions: stormDeluge never triggers conductiveSurge, thermalShock never thermalCrack, infernoTornado
never wildfire.

### 5.4 Reaction / mechanic chains (`chain` kinds not owned by a spell)
| chain kind | Source | points | power |
|---|---|---|---|
| `iceShards` | shatter reaction, ice-resonance death shatter, absoluteZero statue shatter | pairs (centre → target) | 1 / 0.7 |
| `conductiveSurge` | reaction | pairs | 1 |
| `wildfire` | reaction | pairs (centre y−0.2 → target y+0.8) | 1 |
| `corrosiveSpread` | reaction | pairs | 0.7 |
| `magnetize` | reaction | pairs | 0.6 |
| `conduct` | Shock conduct: 10 % of any lightning hit arcs to the nearest Shocked enemy ≤ 4 m | 2 points | 0.4 |
| `puddleArc`, `crystalCapacitor`, `deviceBeam`, `manaStrike` | environment (§3) | | |
`chain.points` is a flat xyz list. Spell chains (`chainLightning`, `thunderstorm`, `skyBolt`, `prismRefract`) are
polylines (consecutive points connected); all "pairs" chains are independent segments `(p0→p1), (p2→p3), …`.

---

## 6. Player, pickups, enemy-state channels

### 6.1 Player (`sim.player`)
- `x,y,z` (y = ground), `yaw` (faces move direction; aim direction when still; dash direction while dashing), `vx,vz`.
- `dashing` 1 → 0 during the 0.18 s / 7 m dash. `dashCooldown/dashCooldownMax` = time to the next charge (0 when full).
- `invuln > 0`: i-frames (dash 0.25 s, post-hit 0.5 s) → blink/translucency.
- `castPulse` 1 → 0 over 0.25 s after any cast → cast arm animation.
- `aimX,aimZ`: auto-aim unit vector (nearest enemy ≤ 25 m, else last move direction) → reticle / upper-body twist.
- `ultCharge` 0..1; `ultActive` seconds left (8 s) → aura while > 0.
- `chilled`: **1 while slowed by a frostCore contact (1.5 s, −15% speed), else 0** → frost overlay / HUD icon.
- `alive=false` → death pose. `hp/maxHp/shield`, `level/xp/xpNext`, `spells[]` (SpellSlotView: id, elements, level,
  maxLevel, tier, mastered, cooldown, cooldownMax, damageDealt), `passives[]`, `relics[]`, `rerolls`, `banishes`,
  `shards` → HUD.

### 6.2 Pickups (`sim.pickups`, SoA, capacity 6144)
| kind | value | Visual |
|---|---|---|
| 0 `Xp` | XP 1–9 | small blue-white crystal gem (size may scale gently with value) |
| 1 `XpBig` | XP ≥ 10 (elite drops, merged gems) | larger glowing gem, distinct silhouette |
| 2 `Heal` | ≤ 1 = fraction of max HP (0.2 from kills) | red/green heart-ish orb |
| 3 `Shard` | shard count | gold shard |
| 4 `Magnet` | — | magnet/vortex icon; pulls every gem |
`y` = ground + 0.3 (add your own bob). `age` since spawn (pop-in over ~0.2 s). `attract` 0..1: > 0 = being pulled
(ramps to 1 in 0.25 s; accelerates to 25 m/s, vanishes 0.6 m from the player) → stretch/trail. Crowded distant gems
merge silently (survivor's value grows, may switch 0 → 1). Indices are not stable — instance per frame.

### 6.3 Enemies (`sim.enemies`, SoA)
| Field | Meaning for rendering |
|---|---|
| `id` | stable id — key per-enemy visuals / trails by it. |
| `type` | index into ENEMY_TYPES (shardling, dartling, geode, splitter, splitterling, wisp, hexwisp, bloomwisp, sentinel, bulwark, blinker, devourer, broodrift, ringOrb, prismCore, warden, shatteredGuardian, collapseWraith). |
| `state`, `stateTime` | 0 Spawning (0.5 s rise-in, no movement) · 1 Alive · 2 Dying (0.7 s death anim, then removed). |
| `x,y,z` | y = ground + hover (floating families wisp/construct/collapse/calamity hover 1.25 m; boss 1.7) + 1.5 × airborne. |
| `vx,vz`, `yaw` | actual velocity; yaw turns smoothly toward velocity (AI overrides for bulwarks, turrets, wind-ups, boss). |
| `radius`, `scale` | hit radius and mesh scale (elites ×1.25; splitting clones shrink). |
| `hp,maxHp,shield,shieldMax` | bars. |
| `anim` | free-running phase (0.6–1.6× real time by speed; frozen stops it). |
| `attack` | 0..1 wind-up progress (charger, hexwisp aim, warden slam, broodrift summon, blinker, ringOrb); 1 while dashing/firing; boss: last second before a pattern; prismCore 1 on shield pulse. Reset to 0 by stagger. |
| `hitFlash` | 1 on hit, decays ×0.85 per step. |
| status channels | §5.1. |
| `mutation` | bitmask: 1 fireCore, 2 frostCore, 4 conductiveHull, 8 corrosiveHull, 16 splitting, 32 shielded, 64 swift, 128 heavy, 256 volatile, 512 empowering. |
| `elite` | 0 normal, 1 elite (×1.25 scale), 2 mini-boss (warden), 3 boss. |
| `deathElement` | valid in Dying: element index of the killing blow → per-element death VFX; **255 = none** (fell off the edge, dev kill). |
| `ally` | 1 = fights for the player (reserved; never set in v1). |
Bulwark frontal shield: the internal flag is not exposed — draw it on `type == bulwark`, `state Alive`, `frozen == 0`,
`stagger == 0`, on the +yaw side (±60°).

### 6.4 Death and falling
- A `kill` event fires once when an enemy enters Dying (`{enemyType, x,y,z, element, elite, radius}`; `element` = killing
  element, else last element that hit it, else `light`). Dying lasts 0.7 s; render the death using `deathElement`
  (255 → generic dissolve).
- **Falling**: a ground enemy knocked over a Void edge keeps its horizontal momentum and `y` drops with 20 m/s² gravity
  for 0.8 s (no event at fall start), then becomes Dying (`kill` at its current position, `deathElement 255`) and keeps
  falling 0.7 s until removed. Render normally (it sinks past the island edge); a fading trail/scream is welcome. Fell-off
  enemies skip mutation death effects.
- Mutation death effects: volatile → `volatileBlast` telegraph; fireCore → `emberZone` r2; corrosiveHull → `acidPool`
  r1.82; splitter role → splitterlings burst out.

---

## 7. Events reference (`SimEvent`)

| t | Fields | Notes |
|---|---|---|
| `cast` | spellId, kind (cast kind §2), x,y,z (hand), dx,dz, level, tier, elements | cast flash, whoosh per spell |
| `burst` | kind, x,y,z, radius, elements, power, dx?, dz?, hostile? | one-shot area effect; table below |
| `chain` | kind, points (xyz flat), elements, power | lightning/arc/shard lines; §2, §3, §5.4 |
| `hit` | enemy (id), x,y,z (chest), amount, element (first element of the hit), flags | damage number; flags below |
| `kill` | enemyType, x,y,z, element, elite, radius | §6.4 |
| `reaction` | kind, x,y,z, radius, elements | §5.3 |
| `status` | enemy (id), status, x,y,z | §5.2 |
| `playerHit` | amount (after armor, incl. shield-absorbed part), x,z = **source** position, element? | hurt flash, directional indicator toward (x,z), number; 0.5 s invuln follows |
| `playerHeal` | amount (HP gained) | green motes + number (regen and purgingFlare emit nothing) |
| `dash` | x,z (start), dx,dz | afterimage streak 7 m / 0.18 s, whoosh |
| `pickup` | kind (PickupKind 1–5), value | collect sparkle/sound; plain Xp (0) is not evented — use `player.xp` changes |
| `levelUp` | level | ring burst, HUD flash; an offer usually follows |
| `spellChange` | spellId, change: new · level · master · evolve · fuse (`legendary` reserved, not emitted in v1); evolve / fuse also `slot` (result's slot index), fuse also `removedSlot` (§9.9) | HUD slot animation, banner |
| `ultimate` | x,z | §2.18 |
| `poi` | poi (id), state, x,z | states: `used` (chest, guardedChest, altar, crucible, cursedAltar, spring, tablet, resCrystal), `channel` (seal started or resumed), `paused`, `done` (seal), `open` (core opened), `boss` (core entered) |
| `seal` | poi, stage, count | `start` (count = seals done so far), `progress` every 1 s (count = **percent** 0..100), `done` (count = seals done incl. this) |
| `env` | kind, x,z, radius | §3.4 |
| `announce` | key, params? | banner table below |
| `boss` | stage, phase | `intro` (1) on start, `phase` (2/3), `defeated` (final phase) |
| `runEnd` | victory | false on player death (once), true after boss defeat; the sim stops stepping |

**`hit.flags`** (bitmask): 1 Crit · 2 Weak (element ×>1) · 4 Resist (×<1) · 8 Dot (Burn/Poison tick) · 16 Reaction
(reaction damage or a hit that triggered one) · 32 Shield (hit landed on shield) · 64 Kill.

**All `burst` kinds**
| kind | Owner | radius | hostile |
|---|---|---|---|
| fireballExplosion, fireballGreat, kindling | fireball | blast r / 5 / 2 | no |
| skyBolt | chainLightning | 3 | no |
| miasmaSplash, miasmaMerge, miasmaPulse, miasmaBurst | miasma | 3 / merged r / r+1 / r | no |
| pillarBlast | stoneSpires | 2.5 (or 2) | no |
| umbralCollapse, wraithHit | umbralField | field r / 0.8 | no |
| gravityImplode, gravityRepulse | gravityWell | implosion r / 6 | no |
| hellfireImpact, hellfireCombust | hellfire | 3 / 2 | no |
| thunderStrike, thunderclap | thunderstorm | 1.2 / 4 | no |
| statueShatter | absoluteZero | 3 | no |
| tornadoBinary | infernoTornado | 5 | no |
| stormTorrent | stormDeluge | cell r | no |
| emDischarge | emSingularity | 3 | no |
| thermalCold, thermalHeat, thermalFracture | thermalShock | 5 / 5 / 1.2 | no |
| ultimateNova | ultimate | 9 | no |
| dashNova | relic | 3 | no |
| gasExplosion, crystalShatter, crystalPulse, rubblePull, ventThermal, ventErupt, deviceOverload, puddleLift, manaStrike | environment | §3 | no |
| volatileBlast, fragmentImpact, enemyBoltFizzle, blinkOut, blinkIn, riftSummon, mutationSplit | enemies / boss | 3.4 / 2.5 / 0.35 / enemy r / 1.35 / 3 or 7 / 2×enemy r | **yes** |
| sealComplete | seal | 9 | no |
| resCrystalShatter | resonance-crystal POI (elements [resonance]) | 2 | no |

**`announce` keys** (HUD banner; ko text lives in `src/i18n/ko.ts`)
| key | params | When |
|---|---|---|
| `announce.runStart` | timeOfDay, weather, resonance (ElementId), seed | first drain |
| `announce.ultimateReady` | — | ultCharge reaches 1 (once per charge) |
| `announce.ultimate` | — | ultimate activated ("원소 폭주") |
| `announce.collapseWarning` | — | 18:00 (boss not started) |
| `announce.collapseStart` | — | 20:00 (boss not started) |
| `announce.weatherShiftWarning` | weather | 30 s before a scheduled weather shift |
| `announce.weatherShift` | weather | weather changed (+ `env weatherShift`) |
| `announce.sealInsight` | aspect (ElementId), pattern (calamity pattern id), calamity (type), n (seal count) | each seal completed |
| `announce.wardRemoved` | ward (ward id), left (wards remaining) | an optional seal beyond the required count removed a boss ward |
| `announce.coreOpen` | — | required seals done |
| `announce.tabletLore` | poi (Poi.id), xp | lore tablet used |
| `announce.resCrystal` | resonance, n (seconds), xp | resonance crystal used |
| `announce.bossIntro` | calamity, aspect, wards (active wards adding HP) | boss start |
| `announce.bossPhase` | phase | phase 2 / 3 |
| `announce.victory` | — | boss defeated |
| `announce.relic` | id (relic id) | any relic acquired; UI shows `relic.<id>.name` + icon |
| `announce.curse` | `{cost:'maxHp', percent:20}` or `{cost:'instability', amount:1}` | cursed-altar relic chosen |
| `announce.crucibleEmpty` | — | crucible used with nothing eligible |

---

## 8. Offers / UI

### 8.1 `Offer`
`{ id (monotonic), reason, cards[], canReroll, canBanish, canSkip }`. While `pendingOffer` is non-null the sim is paused.
Calls: `chooseOffer(cardKey)`, `rerollOffer()`, `banishOffer(cardKey)`, `skipOffer()` (봉인은 건너뛸 수 없고, 도가니는 소모나 회복 없이 취소한다. 나머지는 최대 체력의 5%를 회복한다.)
Reroll ×2 and Banish ×2 per run (+1 each with relic wayfarerCompass) — shown by `player.rerolls/banishes`. Banish:
that card id never appears again this run; only that card is redrawn (a banish that would empty the offer is refused).
Queued POI offers open before pending level-ups.

| reason | Source | Cards | Reroll/banish |
|---|---|---|---|
| `levelUp` | each level gained | 3 (+offerCards stat) spell/passive cards + mastery cards (evolve/fuse); filler specials only when exhausted | yes |
| `chest` | chest / guardedChest POI | 75 %: 3 relics (guarded +1 rarity tier); 25 % (unguarded): 1 passive-upgrade card | yes |
| `seal` | after a seal completes | 3 world-law cards (`kind: 'worldLaw'`, §9.12); `canSkip` false | no |
| `altar` | altar POI (element) | ≤ 3 cards of that element (new spell / +1 level incl. evolved/fused containing it), else its evolve/fuse, else 1 passive | yes |
| `crucible` | crucible POI | ALL eligible evolve/fuse/legendary cards | no |
| `cursedAltar` | cursed altar POI | 3 legendary-tier relics; every card shows the same `card.curse.*` cost line | yes |

### 8.2 `OfferCard` fields
- `key` unique within the offer: `<kind>:<id>` (`newSpell:fireball`, `fuse:infernoTornado`, `relic:emberHeart`, `special:heal`).
- `kind`: newSpell · spellLevel · newPassive · passiveLevel · evolve · fuse · legendary (tier-4 result; none in v1) · relic · special.
- `id`: spell id (the RESULT for evolve/fuse), passive id, relic id, or special id (`heal`, `reroll`, `shards`).
- `elements`: spell elements (fusions 2); `[]` for passive/relic/special.
- `fromLevel → toLevel`: spellLevel n → n+1; newSpell 0 → 1; evolve = consumed spell's level → 1; fuse 0 → 1;
  passives n → n+1; relic 0 → 1; special 0 → 0.
- `rarity` 0 common · 1 rare (spell reaching max level = mastery, passive reaching Lv3) · 2 epic (evolve/fuse) ·
  3 legendary; relics use their data rarity. Drive card frame colour from it.
- `consumes`: evolve `[fromId]`; fuse/legendary `[aId, bId]`.
- `synergy` (spell cards only; information, never a recommendation): `env`, `favoured`, `unfavoured`, `partners`.

### 8.3 `OfferCard.lines` format
Each line is `key` or `key|k=v;k2=v2`. Values: numbers (`.` decimal, ≤ 3 decimals, may be negative) or ids. No free
text. UI: look up `key` in i18n and substitute `{k}`. Order: level/effect lines → stat lines → card-kind lines.
| key | params | Meaning |
|---|---|---|
| `spell.<id>.lv<n>` | — | level text for the NEW level (n = 1..5 base, 1..3 evolved/fused; follows SPELL_DATABASE "Rule change") |
| `passive.<id>.lv<n>` | — | passive level text |
| `relic.<id>.effect` | — | relic description |
| `stat.cooldown` | `from`,`to` or `to` | base cooldown (s, before mods); `from` only for spellLevel/evolve |
| `stat.damage` | `from`,`to` or `to` | base damage per hit (before mods) |
| `card.evolve.from` | `id` | evolution consumes spell `id` (keeps its slot) |
| `card.fuse.consumes` | `a`,`b` | fusion consumes `a` and `b` (frees one slot) |
| `card.mastery` | — | this level masters the base spell (unlocks evolution/fusion) |
| `bonus.<stat>` | `from`,`to` (passive level-up) or `to` (new passive / relic) | stat contribution. `<stat>` ∈ damage, cooldown, area, duration, projSpeed, projectiles, pierce, chains, critChance, critMul, statusPotency, statusDuration, reactionPotency, moveSpeed, maxHp, armor, regen, pickupRadius, dashCharges, dashCooldown, xpGain, shieldOnKill, lifesteal, ultCharge, offerCards, luck. Fractions are fractions (0.16 = +16 %); maxHp, projectiles, pierce, chains, dashCharges, offerCards, regen, shieldOnKill are flat. |
| `bonus.elemDamage` | `element`,`to` | element-specific damage bonus (fraction) |
| `bonus.maxHpMul` | `to` | persistent max-HP multiplier (glassCannon 0.7) |
| `rule.<flag>` | — | gains a rule: burnSpreadsOnDeath, burnDuration, fastFreeze, longChill, longShock, dashNova, echoCast, fusionBoost, evolveBoost, wideReactions, levelVacuum |
| `card.grant.rerolls` / `card.grant.banishes` | `amount` | one-shot resource on pickup |
| `card.curse.maxHp` | `percent` | cursed-altar cost: −percent % max HP (persistent) |
| `card.curse.instability` | `amount` | cursed-altar cost: +amount instability |
| `card.special.heal` | `percent` | filler: heal percent % max HP |
| `card.special.reroll` | `amount` | filler: +amount reroll |
| `card.special.shards` | `amount` | filler: +amount shards |

### 8.4 Synergy keys
- `env` (weather hint, i18n key): rain → `env.rain.boostsWet` (water), `env.rain.conducts` (lightning),
  `env.rain.flashFreeze` (ice), `env.rain.dampensBurn` (fire); gale → `env.gale.boostsWind`, `env.gale.spreadsFire`;
  coldSnap → `env.coldSnap.boostsChill`; heatWave → `env.heatWave.boostsBurn`; fog → `env.fog.boostsDark`;
  lowGravity → `env.lowGravity.boostsPull` (gravity), `env.lowGravity.longAirborne` (wind); manaStorm →
  `env.manaStorm.boostsLightning`; crystalResonance → `env.crystalResonance.boostsLight`; dimensionalRift →
  `env.dimensionalRift.boostsDark`, `env.dimensionalRift.boostsGravity`. Otherwise, if a card element is the resonant
  one: `env.resonance|element=<e>` (same line format).
- `favoured` / `unfavoured`: enemy type ids of this run's ecology weak / resistant to any card element.
- `partners`: evolve → `[fromId]`; fuse → `[a, b]`; base spell cards → owned base spells it has a fusion recipe with
  (draw a link icon).

---

## 9. Additive API fields (sim v1)

Added to `src/sim/api.ts` on top of the original contract (the sim always provides them; they are optional in the
EnemyStore type only so mock stores stay valid):
| Field | Type | Semantics |
|---|---|---|
| `EnemyStore.ally` | `Uint8Array?` | 1 = fights for the player (enemies and spells target accordingly; never damaged by player spells). Reserved — no source sets it in v1. |
| `EnemyStore.grounded` | `Float32Array?` | 0/1: a floating enemy forced down (pulled + 1 s, frozen, slammed) — render at ground height. Always 0 for ground enemies. |
| `EnemyStore.stagger` | `Float32Array?` | 0..1 stagger/stun intensity (`staggerTime/0.15`, clamped): stagger, shock micro-stun, barrier-break stun. |
| `EnemyStore.shieldMax` | `Float32Array?` | max shield seen for this enemy → bar = `shield / shieldMax`. |
| `PlayerState.chilled` | `number` | player slowed by a frostCore contact: 1 while active (−15% speed), else 0. |
| `SimApi.elementPool` | `readonly ElementId[]` | this run's 7-element pool (세계의 마력), fixed at run start → briefing card / build screen. |
| `SimApi.collapseIn` | `number` | seconds until Collapse (`1200 − time`; negative once running) → collapse/boss HUD timer. |

### 9.1 Manual casting (control redesign 2026-12-11)

Input and API (fields declared by the coordinator in `api.ts`; the sim fills all of them):
| Field | Type | Semantics |
|---|---|---|
| `InputState.targetX/targetZ` | `number?` | world aim point. Absent/NaN → aim at the nearest enemy (≤ 25 m), else straight ahead. |
| `InputState.cast` | `number?` | bitmask of HELD slot buttons (bit s = slot s; 5 bits used). Held = repeat whenever ready. **Absent = legacy mode**: every slot auto-casts with the old targeting rules and costs no mana (headless tests / old callers only; the game must always send `cast`, even 0). |
| `SpellSlotView.manaCost` | `number` | mana per cast at the current level (0 while the ultimate is active). |
| `SpellSlotView.auto` | `boolean` | auto-cast toggle of this slot. |
| `SpellSlotView.castType` | `CastType` | `aimed` (projectile/line toward the aim) · `target` (snaps to an enemy) · `ground` (lands at the aim point) · `cone` · `beam` · `self` (centred on the player). Drives the reticle. |
| `SpellSlotView.range` | `number` | the aim point is clamped to this distance (draw the range ring / clamp the reticle here). |
| `SpellSlotView.aoe` | `number` | reticle radius at the aim point (0 = none); already includes area mods and the ultimate. |
| `PlayerState.mana / maxMana / manaRegen` | `number` | mana (100 / 100 / 6 per s at start). |
| `SimApi.setAutoCast(slot, on)` | method | toggles a slot's auto-cast. |
| `SimApi.swapSlots(a, b)` | method | swaps two slots (cooldown, level, auto flag travel with the spell). |

Rules the UI may rely on: a slot casts when (held OR auto) AND `cooldown ≤ 0` AND `mana ≥ manaCost`. An auto slot
only fires when an enemy is in the spell's useful area at the aim point and never takes mana below 30 % of max;
manual presses ignore both guards. `target` spells hold (no cooldown, no mana) when no enemy is within 4 m of the aim
point or within ±45° of the aim direction. `player.yaw` faces the cast direction for 0.35 s after each cast. While a
`beam` spell channels (1 s after a cast) the player moves at 50 % speed.

New event: `{ t: 'castFail', slot, reason: 'mana' | 'noTarget' | 'invalid' }` — a held press could not cast:
`mana` not enough mana · `noTarget` a `target` spell found no enemy (4 m snap / ±45° cone) · `invalid` a `ground`
spell aimed at void / blocked ground with no walkable cell within 2 m (a nearer walkable cell is used silently
otherwise). Emitted ONCE per press (on the press, or when the cooldown ends during the press); never repeated while the
button stays held; no mana spent and no cooldown started. → flash the slot / mana bar.

New FxEntity kind:
| kind | beh | fields | Visual |
|---|---|---|---|
| `spireTelegraph` | `spireTelegraph` | x,z = aim point; `radius` = outer radius of the coming eruption (centre spire + ring); `life` = delay (0.40–0.45 s); `power` 0 → 1 over the delay; `data[0]` = delay, `data[1]` = centre-spire radius; `elements` ['earth']; `hostile` false | **player-coloured** ground circle (NOT the hostile red telegraph) that fills as it charges; vanishes when the spires erupt. |

Changed spell semantics (same kinds, same fields):
- `fireball` orbs no longer home: they fly straight toward the (range-clamped) aim point on a low arc (apex 0.7 m)
  and burst on the first enemy body touched or at the aim point. `n[0..1]`/`data[0..1]` = aim point; `targetIdx` unused.
- `stoneSpires`: no more lines from the player. One big `stoneSpire` (radius = level radius 2.6–3.2) erupts at the
  aim point after the telegraph, then a ring of 6–8 small `stoneSpire`s (radius 1) 0.08 s later. Every fourth cast
  at Lv5 adds four lines along and perpendicular to the aim direction. Pillar = the centre spire.
- New starter spell `emberBolt` (emberPilgrim's slot 0, 0 mana): uses `fxKind`/kind `fireball` with a small blast
  (r1.2–2.2) — the VFX can reuse the fireball visual at a smaller scale (`radius`). Not in the offer pool.
- Bulwark (`EnemyStore.yaw` of a shielded bulwark) = its SHIELD direction: it turns toward the player at ≤ 1 rad/s and
  no longer follows its movement direction, so the shield visibly lags when the player circles it. Hits from more than
  60° off the shield do full damage; stoneSpires eruptions and lightning strikes always bypass the shield.
  Its attack is now a telegraphed shield bash: a hostile `telegraphCone` (apex at the bulwark, axis = shield yaw,
  `length` = body radius + 1.3 m, `data[0]` = half-angle 1.0 rad, warn 0.45 s) — damage only to a player still inside
  the cone at the strike; it no longer deals passive contact damage.
- POI touch / interact distances are measured from the device edge (collider footprint), not its centre: the core
  engine (collider r 6.8) is entered by touching it or pressing interact within 2.5 m of its edge.

> §9.1 is partly superseded by §9.2: the auto-cast guards (useful area, 30 % reserve), `target` spells / `noTarget`,
> the ultimate and `emberBolt` no longer exist.

### 9.2 Casting model v2 (2026-12-11, GAME_DESIGN.md box 2 — sim half, milestone M1)

All numbers are placeholders (balance comes later). Data: `src/data/spells/cast.ts` (`MANA`, `CAST_PROFILES`,
`REPLACE_LEVELS`); loop: `src/sim/spells/index.ts` `updateSpells`.

**Input models** (`SpellSlotView.input`) and **aim types** (`SpellSlotView.aim`):
| input | button | mana | cooldown |
|---|---|---|---|
| `rapid` | hold = cast whenever ready | 0 | short |
| `tap` | hold = one cast per ready cooldown | per cast (`manaCost`) | per cast |
| `channel` | active while held; stops on release or when mana runs out | per second (`manaPerSec`); needs `manaCost` (= `MANA.channelMin` 10) to start | none (`cooldown` stays 0) |
| `sustained` | one press starts an effect of N s | per cast | set at the cast, but **does not tick while the effect lives** → starts when it ends |

| aim | meaning | reticle |
|---|---|---|
| `direction` | toward the cursor from the player (line / beam) | line or beam of length `range` (`shape` `line`/`beam`) |
| `point` | at the cursor, clamped to `range`, snapped to walkable ground (else `castFail invalid`) | circle of `aoe` at the clamped point (`shape` `circle`) |
| `none` | centred on the player (cursor ignored) | ring of radius `range` around the player (`shape` `self`) |

New / changed `SpellSlotView` fields (all filled by the sim every step):
| Field | Type | Semantics |
|---|---|---|
| `input` | `InputModel` | see above |
| `aim` | `AimType` | see above |
| `shape` | `'line' \| 'beam' \| 'circle' \| 'self'` | reticle shape |
| `manaCost` | `number` | tap / sustained: mana per cast (after the `manaCost` mod) · channel: mana needed to start · rapid: 0 |
| `manaPerSec` | `number` | channel: drain per second (regen keeps running); others 0 |
| `active` / `activeMax` | `number` | channel: while channelling, seconds of mana left at the current drain / at full mana (0 when idle) · sustained: effect seconds left / effect length (0 when idle) · others 0. Draw a "running" bar on the slot. |
| `auto` | `boolean` | this slot POSITION is an unlocked auto slot AND switched on |
| `autoCapable` | `boolean` | this slot POSITION is an unlocked auto slot (`setAutoCast` works on it) |
| `castType` | `CastType` | **deprecated** best mapping (point → `ground`, none → `self`, beam → `beam`, else `aimed`); `target` is never produced |

`PlayerState.autoSlots` (`number`, 0–3): unlocked auto slots = (difficulty 0 ? 1 : 0) + level of the passive `autoCast`
'자동 술식' (2 levels). They unlock **from the last slot backwards** (index 4, then 3, then 2); a newly unlocked position
starts ON. Flags belong to positions: `swapSlots` moves spells, not flags; evolve / fuse keep the position's flag.
`setAutoCast(slot, on)` is ignored on positions that are not unlocked. **An ON auto slot behaves exactly like a held
button** (no enemy check, no mana reserve — it will spend mana to 0; a channel on an auto slot channels until dry).
`PlayerState.ultCharge` / `ultActive` are deprecated and always 0; `InputState.ultimate` is ignored; the `ultimate`
event is never emitted. `castFail.reason` is `'mana' | 'invalid'` (`noTarget` never emitted); auto slots never emit it.
A channel below `MANA.channelMin` emits `castFail mana` once per press.

**Mana**: max 100, regen 6/s (passive `manaFlow` '마력 순환' and relic/mod axes `maxMana`, `manaRegen`, `manaCost`
— cost reduction capped at 50 %). Gains (combat v3, 2026-12-12, §9.5): a reaction caused by a player spell refunds
`MANA.reactionPerEnemy` (3; 1.5 in Stage A) × the enemies it affected, at most `MANA.reactionCapPerSec` (9; 7 in Stage A) per second. No mana on
hit, none on kill (the v2 rapid-hit +1 and kill +0.5 are gone). Rapid spells cost mana too. Channelling: player moves at 50 % (`player.channelT > 0`);
channelling never blocks other slots.

**Legacy mode** (`InputState.cast` absent — headless tests / old callers only): every owned slot is held, aim = the
nearest enemy within 25 m, casting is free (no mana), and with no enemy within 25 m nothing is cast.

**Base spells** (ids, names, elements, statuses and reactions unchanged):
| spell | input × aim | shape | placeholder cd / mana / duration | fx kinds |
|---|---|---|---|---|
| frostLances | rapid × direction | line | as before / 0 | unchanged (`frostLance` …) |
| chainLightning | rapid × direction | line | as before / 0 | `chain` events kind `chainLightning` (+ `skyBolt`); **miss** = one `chain` player → max range, power 0.5 |
| fireball | tap × direction | line | as before / 14–18 | unchanged |
| tidalWave | tap × direction | beam | 7 → 6 s / 8–10 | **`tidalWave`** (new layout below) + `puddle` |
| stoneSpires | tap × point | circle | as before / 28–32 | unchanged (`spireTelegraph`, `stoneSpire`) |
| prismRay | channel × direction | beam | none / 16–18 per s | **`prismRay`** (new layout) |
| umbralField | channel × point | circle | none / 12–14 per s | **`umbralField`** (new layout), `wraith` |
| galeBlades | sustained × none | self | 12 s after the effect / 26–28 / 6–7.5 s | **`galeStorm`** (anchor), **`galeBlade`** (orbit), `cyclone` (Lv5) |
| miasma | sustained × none | self | 11 → 10 s after the trail / 18–20 / 5–6 s | **`miasmaTrail`** (anchor), `miasmaCloud`, `miasmaMini` |
| gravityWell | sustained × point | circle | 8 → 7 s after the well / 24–26 / pull 3 s | unchanged (`gravityWell` = anchor …) |

Evolved / fused spells (M1 state; **superseded by §9.2.1 M2** for the evolutions and stormDeluge): infernoTornado
tap × direction · emSingularity sustained × point (anchor `emSingularity`) · thermalShock tap × point.

New / changed FxEntity layouts (fallback visuals by kind name still work: `prismRay` → beam; the others → ring at x,z):
| kind | beh | fields | Visual suggestion |
|---|---|---|---|
| `tidalWave` | `tidalWave` | x,z = CENTRE of the moving wall front; dx,dz = travel direction; `radius` = wall half-width; `length` = wall depth; `data[0]` = distance travelled, `data[1]` = reach, `data[2]` = 1 for the Lv5 second wave; `power` envelope | a wide wall of water (perpendicular to dx,dz, width 2×radius) sweeping forward |
| `prismRay` | `prismRay` | x,z = player, y offset 1.3; dx,dz = current beam direction (turn-rate capped, lags the cursor); `length` = reach; `radius` = half-width; `phase` 1 active / 2 ending (fades 0.15 s); `data[3..4]` refraction point, `data[5]` = 1 while refracting (sub-beams at yaw ±30°, 8 m); `data[6]` twin offset rad. Lv5 = two entities. `life` = Infinity while held | continuous beam; refraction fan at data[3..4] |
| `umbralField` | — | zone at x,z (follows the cursor at ≤ 9–10 m/s); `radius`; `phase` 1 / 2 ending; `data[1]` = 1 for the Lv5 second field on the player. `life` = Infinity while held | dark ground field |
| `galeStorm` | `galeStorm` | x,z = player; `radius` = whirl radius; `life` = effect length; `data[0]` spin angle (rad), `data[1]` blade count | wind ring around the player (the blades are separate) |
| `galeBlade` | `galeOrbit` | x,z = blade position on the orbit (radius × 0.85 around the player); dx,dz = tangent; `radius` 0.6; `data[0]` index, `data[1]` count; `power` = the storm's; no damage | a spinning blade (generic projectile fallback works) |
| `miasmaTrail` | `miasmaTrail` | x,z = player; `radius` 0.8; `life` = trail length; `data[0]` clouds dropped, `data[1]` progress to the next drop 0..1 | faint green mist at the feet while the trail is laid |
| `miasmaCloud` | `miasmaCloud` | unchanged layout; now dropped every 1.2 m walked (r 1.5–2, 3.5–5 s) | unchanged |

Removed kinds: `miasmaVial`, `galeBlade` boomerang flight (the kind now means an orbiting blade), prismRay sweep /
verdict, umbralField collapse. `burst` kind `miasmaSplash` is no longer emitted.


#### 9.2.1 M2 — evolutions in their cell, stormDeluge, altar replace (2026-12-11)

All numbers are placeholders. **Rule:** an evolution keeps its base spell's cell (input × aim), mana class and slot
(the position's auto flag stays); a fusion may change cells. §2.11–§2.13 and §2.15 above describe the pre-M2 behaviours
and are **superseded** by this subsection.

| spell | cell (= base) | cd / mana (Lv1 → Lv3) | cast event `kind` | fx / events |
|---|---|---|---|---|
| `hellfire` 지옥불 (fireball →) | tap × direction, shape `line`, `aoe` = blast r (reticle) | 1.2 → 1.1 s / 18 → 22 | `hellfire` | `fireball` entity (orb), `hellfirePit` (burning ground), bursts `hellfireImpact`, `hellfireTrail`, `hellfireErupt`, `hellfireCombust` |
| `glacierLances` 빙하 창 (frostLances →) | rapid × direction, `line` | 0.42 → 0.40 s / 0 | `frostLances` | `frostLance` entity (thicker), **`glacierStatue`**, `iceShard`, burst **`glacierShatter`** |
| `arcLash` 뇌격 사슬 (chainLightning →) | rapid × direction, `line` | 0.5 → 0.45 s / 0 | `chainLightning` | `chain` kind **`arcLash`**, invisible `chainEcho` timer |
| `stormDeluge` 전격 폭우 (fusion water+lightning) | **sustained × none**, `self`, anchor `stormDeluge` | 9 s after the effect / 30 → 34 | `stormDeluge` | `stormDeluge` (new layout), `puddle`, `chain` `stormBolt` / `stormArc`, burst `stormTorrent` |

Level behaviour:
| spell | Lv1 | Lv2 | Lv3 |
|---|---|---|---|
| hellfire | heavy orb (16 m/s) → blast r3.6 (60, heavy, Burn) → burning ground r3, 3 s (Burn ticks, Heat → Combust), max 3 grounds | + a burst every 3 m of flight (r1.6, 18, Burn); ground 3.5 s; blast r3.8 | ground r3.5; it **erupts** on expiry (r = ground r, 50, heavy, Burn) |
| glacierLances | 1 lance (16, pierce 2, r0.45, +2 Chill); a hit enemy that is Frozen becomes a statue; statue death / thaw / break → 4 shards (8, 5 m) | 2 lances, pierce 3; 6 shards (9, 6 m) | shards +1 Chill; a shard that leaves an enemy Frozen makes one more statue (one generation) |
| arcLash | 5 jumps (10, ×0.9), fork 30 %, re-strike the first target 60 % after 0.35 s | 6 jumps, fork 50 %, 2 bolts (2nd 0.12 rad off) | 7 jumps; re-strike 70 % and it chains on to 3 more enemies |
| stormDeluge | 6 s of rain r9 around the player (follows with 0.6 s lag): Wet every 0.5 s, 1 bolt / 0.4 s on a Wet enemy + arcs, a puddle every 1.5 s | 2 bolts per interval, r10 | 7 s; Torrent in the last 1 s + 6 electrified puddles |

**FxEntity layouts (new / changed)**
| kind | beh | fields | Visual suggestion |
|---|---|---|---|
| `fireball` (hellfire orb) | `hellfireOrb` | same layout as fireball §2.1 (phase 0 flight / 1 burst 0.25 s, `data[0..1]` target point, `data[2]` flight time); `radius` = blast r 3.6–3.8 (bigger than fireball's 2.5–3); `spellId` 'hellfire', `tier` 1 | today's fireball visual works; ideally a larger, darker orb with a heavier trail when `tier` = 1 |
| `hellfirePit` | `hellfirePit` | **changed meaning**: burning ground under a hellfire blast. x,z ground point, `radius` 3–3.5, `phase` 1, `life` 3–3.5 s, env(0.2/0.5) power; `data[0]` = 1 on the step it erupts (Lv3). Touches world objects with fire every 1 s. No `fireWall` any more | burning ground decal + low flames; flare on eruption |
| `frostLance` (glacierLances) | `glacierLance` | as §2.3 but `radius` 0.45–0.5 (capsule r) and `length` 2.0; `spellId` 'glacierLances' | thicker, longer lance (scale by `radius`) |
| **`glacierStatue`** (new) | `glacierStatue` | x,z = the statue enemy (follows it), y = ground; `radius` = enemy radius + 0.3; `phase` 1; `power` 1; `data[0]` = generation (0 from a lance, 1 from a shard); `targetId` = enemy id. Removed the step it shatters. ≤ 24 alive. Deals no damage | ice-statue shell around the enemy (the enemy's `frozen` channel is > 0 meanwhile) |
| `iceShard` (glacierLances) | `glacierShard` | x,z flies along dx,dz at 20 m/s for `shardRange` m (5–6), y ≈ statue chest, `radius` 0.22, `length` 0.6 | small ice shard (generic projectile fallback works) |
| `chainEcho` (arcLash) | `arcLashEcho` | invisible timer (power 0) on the first target; on expiry emits the re-strike `chain` | — |
| `stormDeluge` | `stormDeluge` | **changed**: x,z = centre, follows the PLAYER with ~0.6 s lag (no drift, no aim); y = ground; `radius` 9 (F1) / 10 (F2+) (+2 in rain) ×area; `phase` 1; `life` 6 / 7 s = the sustained effect (slot `active`); `data[0]` bolt flash 1 → 0 (4/s); `data[1]` = 1 once the Torrent fired | rain over the whole disc around the player, cloud cover above; bolts from ~9 m |

**Events (new / changed)**
| event | kind | data | Meaning |
|---|---|---|---|
| `burst` | `hellfireImpact` | x,y(ground+0.5),z, `radius` = blast r, power 1 | hellfire blast (fireball explosion visual already registered for this kind) |
| `burst` | **`hellfireTrail`** (new) | ground + 0.3, `radius` 1.6, power 0.5 | Lv2 burst under the flying orb |
| `burst` | **`hellfireErupt`** (new) | ground + 0.4, `radius` = ground r, power 0.9 | Lv3 eruption of an expiring burning ground |
| `burst` | `hellfireCombust` | unchanged (r2, enemy ground + 0.8) | an enemy combusts on burning ground |
| `burst` | **`glacierShatter`** (new) | x,y = statue chest, z, `radius` = shard range, power 1 | a statue breaks (shards fly out as `iceShard` entities) |
| `chain` | **`arcLash`** (new) | points = player chest → first target → jumps (xyz triplets); power 1. Forks: separate 2-point chains, power 0.7. Re-strike: vertical 2-point chain (target + 6 m → chest), power 0.8, then (Lv3) a chain from the target onward, power 0.8. Miss: player → max range, power 0.5 | lightning bolt; the chainLightning `chain '*'` visual already draws it |
| `spellChange` | `new` | `spellId` = the new spell | also emitted for an altar replace (the replaced spell simply leaves its slot) |

**Altar replace card** (GAME_DESIGN v2 box item 5b). New `CardKind` **`replaceSpell`**: offered by an elemental altar
(`Offer.reason` `altar`) when all 5 spell slots are full and a single-element spell of the altar's element is not
owned; at most one per offer, always shown when possible (with the usual altar cards of that element).
| field | value |
|---|---|
| `key` | `replaceSpell:<newId>` |
| `id` / `elements` | the altar element's base spell (tier 0) |
| `consumes` | `[oldId]` — the owned tier-0 spell it replaces: lowest level, ties → the later slot, never the only rapid spell while another candidate exists |
| `fromLevel` / `toLevel` | 0 / the starting level = ceil(old level / 2), min 1 |
| `rarity` | 0 |
| `lines` | `spell.<newId>.lv1`, `stat.cooldown\|to=…` (not for channels), `stat.damage\|to=…` (at the starting level), `card.replace.from\|old=<oldId>;n=<level>` |
| `synergy` | as a new spell card |
Choosing it: the new spell takes the replaced spell's slot at `toLevel` (the position's auto flag stays), the old one
and its effects are removed. i18n: `offer.kind.replaceSpell` '교체', `card.replace.from` '{old} 대신 얻습니다 (레벨 {n}로
시작)' (`{old}` is a spell id → `src/i18n/index.ts` formats it as a name like `{id}`). The current offer UI renders an
unknown kind generically (kind label via `offer.kind.<kind>`, spell icon / name, level pips up to `toLevel`, the lines);
it does not show the input/aim tags, the pattern footer or a "consumes" medallion for it yet.

**Other M2 sim changes**: fuse-partner weight (×1.5) applies from Lv3 of an owned base spell (`OFFER_TUNING.
fusePartnerFromLevel`); the fuse card still needs both parents at Lv5. `REACTION_EXCLUSIONS.emSingularity =
['magnetize']`. `HitSpec.noRefund` (arcLash re-strike, glacierLances shards): never the rapid-hit mana gain.
**Removed from the obtainable set**: `thunderstorm`, `absoluteZero` (no SpellDef, profile or behaviour; kinds
`stormCloud`, `absoluteZeroNova`, `coldAura`, `hellfireMeteor`, `fireWall`, chain `thunderstorm` / `iceShards`, bursts
`thunderStrike`, `thunderclap`, `statueShatter` are no longer emitted). Their code is parked in `src/sim/spells/parked/`.

#### 9.2.2 M3 — first-tier evolutions for the other seven base spells (2026-12-11)

Every base spell now has exactly one tier-1 evolution (`EVOLUTION_RECIPES`), each in its base spell's cell, mana class
and (for sustained) anchor kind; rows are manual numbers (`DESIGNED_ROWS`). All numbers are placeholders. None of them
has a built-in reaction, so no `REACTION_EXCLUSIONS` were added. `spellId` on every fx below is the evolution id.

| id | 이름 | cell (= base) | mana | fx kinds (new **bold**) | events (new **bold**) |
|---|---|---|---|---|---|
| greatTsunami | 대해일 | tap × direction, cd 7→6.5 | 11→13 | tidalWave (data[2] = **2** backwash), puddle | as tidalWave |
| plagueSpores | 역병 포자 | sustained × none, anchor miasmaTrail | 22→24 | miasmaTrail, miasmaCloud, miasmaMini (n[6] = 1 burst cloud; M4: data[2] = 1) | **sporeBurst** |
| eyeOfStorm | 폭풍의 눈 | sustained × none, anchor galeStorm | 30→34 | galeStorm (radius grows), galeBlade, **stormBlade**, cyclone (Lv3) | as galeBlades |
| tectonicShift | 지각 변동 | tap × point | 36→40 | spireTelegraph, stoneSpire (data[3] = 1 leaves rubble) | as stoneSpires + env `rubbleSpawn` |
| sanctumPrisms | 성광의 프리즘 | channel × direction (per s) | 20→22 | prismRay × 3/5 (from the prism), **sanctumPrism** | as prismRay |
| voidVeil | 공허의 장막 | channel × point (per s) | 15→17 | umbralField, **voidShade** | **shadeRise**, **shadeBurst** |
| singularity | 특이점 | sustained × point, anchor gravityWell | 26→27 | gravityWell, debrisShard (beh **orbitDebris** while orbiting), wellTether | as gravityWell |

Per kind / event (layouts; unchanged fields as in the base spell's section):

- **tidalWave backwash** (greatTsunami): when the primary wall (data[2] = 0) reaches its end it spawns a child
  `tidalWave` with data[2] = 2 that runs BACK toward the caster: x,z start at the old end, dx,dz = reversed, data[1] =
  backwash length (10 m), dmg × 0.5, drags enemies along its own direction (back toward the caster). Lv2: it leaves
  puddles; Lv3: the second wall (data[2] = 1) as tidalWave, no backwash of its own. Render: same wall, flipped
  direction (a foamier / lower look for data[2] = 2 would read well).
- **plagueSpores burst cloud**: fx `miasmaMini` (beh `miasmaCloud`), n[5] = 1 (mini), **n[6] = 1** (burst cloud), radius
  2 → 2.5, life 3 s; also an env `poisonCloud` object (fire → gas explosion, wind pushes it). At most 4 (Lv1) / 6
  (Lv2+) burst clouds alive. **`sporeBurst`** burst event: x, y = ground + 0.5, z, radius = burst radius, power 0.7,
  elements ['poison']. Spored state is the sim column `sporeT` (expiry time); not sent to render — a "spored" mark on
  enemies would need a new snapshot field (not added).
- **eyeOfStorm**: `galeStorm` radius grows from 3.6 to ×1.4 over its life (read `radius` every frame). **`stormBlade`**
  (new): thrown blade, x,z position (y 1), dx,dz flight direction, 14 m/s, radius 0.5, length 1.2, life = range / 14
  (≈ 0.65 s), pierce 2 → 4; 6 (Lv1) / 8 (Lv2+) thrown at once, evenly spread, every 1.5 s (Lv3 1.0 s). The fallback
  renders it as a projectile (name matches `blade`).
- **tectonicShift**: one `spireTelegraph` (radius = fault-line half length 6 → 7, data[0] = delay, data[1] = centre
  radius, dx,dz = aim), then `stoneSpire`s: the centre (r 3), a line of r 1.1 spires along dx,dz both ways
  (Lv3: + a second line across → an X), Lv2+ a ring of 8 around the centre; erupting 0.05 s apart outward. Each
  line's END spire has **data[3] = 1**: when it erupts the env `rubble` object appears there (env event `rubbleSpawn`;
  dynamic rubble cap 6 alive, 30 s). Lv3 aftershock as stoneSpires.
- **sanctumPrisms**: 3 (Lv3: 5) `prismRay` beams; their **x,z is the prism point** 2.5 m ahead of the player along the
  centre aim (not the player), dx,dz each beam's own direction, data[6] = its offset (−0.3 … +0.3 rad, Lv3 ±0.35),
  radius 0.6 (thinner). The first beam also burns the short stalk player → prism (no extra kind; draw a beam from the
  player to the prism). **`sanctumPrism`** (new): the prism node, x,z = prism point, y offset 1.3, dx,dz = centre
  direction, radius 0.5, power = beam power, life ∞ (dies with the beam on release). The fallback draws a zone ring.
- **voidVeil**: `umbralField` as umbralField (radius 3.6 → 4.2). Enemies inside are blinded (sim column `blindT`;
  enemyAI: non-boss enemies drift slowly along their facing, cancel wind-ups, deal no contact damage) — not in the
  snapshot (a "blind" mark would need a new field). **`voidShade`** (new): x,z position (moves at 7 m/s), y offset
  0.9, radius 0.5, dx,dz heading, life 4 s, data[0] = strike flash 1 → 0 (strikes every 0.5 s), at most 2 (Lv1) / 4
  (Lv2+) alive. **`shadeRise`** (x, ground + 0.5, z, radius 1, power 0.6) when one rises from a corpse;
  **`shadeBurst`** (x, y, z of the shade, radius 2, power 0.8) when a Lv3 shade fades. The fallback draws `voidShade`
  as a zone ring (name matches no projectile pattern).
- **singularity**: `gravityWell` as gravityWell (pull 4 s, implosion r 3.5 → 4). `orbit` (4 → 6) **`debrisShard`** fx
  with beh **`orbitDebris`** ride the thrown well, then circle it at data[1] = 3.5 m (data[0] = angle, 3 rad/s), dx,dz
  = tangent, y offset 1, radius 0.45, power = the well's. At the implosion they vanish (Lv1–2) or (Lv3) keep their id
  and fly straight out as ordinary `debrisShard` projectiles (16 m/s, 6 m). Render: the existing `debrisShard` visual
  follows x,z each frame.

**Other M3 sim changes**: `registerDeathWatch` in `src/sim/statuses.ts` (called on every death); status columns
`sporeT`, `blindT`; enemyAI blind branch; small optional hooks in the base behaviours (tidalWave `backwash`, miasma
`CLOUD_HOOK`, galeBlades `grow` / `throwEvery`, stoneSpires data[3] rubble, prismRay `prism` / `prismAt`, umbralField
`blind`, gravityWell `orbit` / `fling`) — base rows do not carry these keys, so the base spells are unchanged.

#### 9.2.3 M4 — fusions in the v2 model, spored / blinded in the enemy view (2026-12-11)

The three classified-only fusions are re-authored with designed rows (`DESIGNED_ROWS`; `GENERIC_CAST` is now empty), in
the cell of the SPELL_DATABASE §0.6 fusion index. All numbers are placeholders. `spellId` = the fusion id.

| id | 이름 | cell | mana (class) | fx kinds (new / changed **bold**) | events |
|---|---|---|---|---|---|
| infernoTornado | 지옥불 토네이도 | sustained × direction, anchor infernoTornado, cd 10→9 after | 32→36 (high) | **infernoTornado** (now launched along the aim), tornadoTrail, emberBolt (Lv3) | tornadoBinary (unused by v2 rows) |
| stormDeluge | 전격 폭우 | sustained × none (M2, unchanged) | 30→34 (high) | as §9.2.1 | as §9.2.1 |
| emSingularity | 전자기 특이점 | sustained × point, anchor emSingularity, cd 9→8.5 after | 22→24 (mid) | emSingularity (unchanged meaning; placed at the cursor) | emTether, emSnap, emDischarge |
| thermalShock | 열충격 | tap × point, cd 1.5→1.4 | 18→22 (mid) | thermalShock, **hellfireMeteor** (beh thermalMeteor), **meteorPit** (Lv2) | thermalCold, thermalHeat, thermalFracture, chain thermalShard |

- **infernoTornado** (changed): spawns 2.5 m in front of the player, `dx,dz` = the aim direction (fixed), x,z runs
  `lane` = 12 m straight along it at 4 m/s, then holds at the lane end (Lv2: then chases the densest pack). Other fields
  as §2 (radius = core radius, grows with feeding — Lv2+ only; length = pull radius; data[0] spin, data[1] feed 0..1,
  data[2] binary lock, always 0 with v2 rows). Only one alive at a time (sustained anchor: cooldown after it dies).
- **emSingularity**: unchanged layout (§2); x,z = the cursor point at cast (no Densest). Lv2 second-order tethers,
  Lv3 magnetar phase 3 (2 s).
- **thermalShock**: `thermalShock` fx at the cursor point as before (radius 4 → 4.5, phase 0 cold → 1 heat at `delay`
  0.8 s). New: **`hellfireMeteor`** (beh `thermalMeteor`, no damage of its own): x,z = the cast point, y offset
  n[15] falls 14 → 0 m over the 0.8 s delay, dx,dz = (0.35, 0.94) tilt, radius = phase radius, phase 0 falling → 1 on
  landing (the same step as the `thermalHeat` burst), then removed. The fallback draws it as a projectile (name
  matches `meteor`); no dedicated visual exists today. Lv2: on landing a **`meteorPit`** (parked meteorPits.ts
  updater): zone at the impact, radius 3, life 4 s, phase 1, burning ground (Burn) + Heat → Combust (burst
  `hellfireCombust`, r2); at most 2 pits per spell (oldest removed). No dedicated visual (zone-ring fallback).
- **Rapid loss**: `fuseLosesRapid(consumes, result, owned?)` in `src/sim/offers.ts` is the sim-side form of the 연사형
  소실 rule. Combat v3 (§9.5): the rapid parents are fireball and frostLances (chainLightning is a tap), so it is true for
  thermalShock and infernoTornado, false for emSingularity / stormDeluge; with `owned` it is true only when no rapid
  spell would be left. Information, not a danger, since rapid spells cost mana.

**Enemy view (api.ts `EnemyStore`, additive optional fields — the sim always fills them):** `spore` and `blind`,
Float32 0..1 in the same convention as `wet` / `curse`: 1 while more than 0.4 s remain, fading linearly to 0 at expiry
(`spore` = 역병 포자 plagueSpores, `blind` = 공허의 장막 voidVeil). **`miasmaMini` burst flag:** plagueSpores burst
clouds carry `data[2] = 1` (trail clouds and miasma contagion clouds 0).

#### 9.2.4 M5a — Tier S batch A: eight new fusions (2026-12-11)

All sustained (anchor = the kind marked *anchor*; the cooldown starts when it is gone). Rows are designed
(`DESIGNED_ROWS`), numbers placeholders. `spellId` = the fusion id. "[G]" = ground-only damage. Every spawned thing is
capped (listed). The fallback renders kinds without a dedicated visual as a zone ring unless the name matches the
projectile / beam patterns (§9.2.2).

| id | 이름 | cell | mana | kinds | events |
|---|---|---|---|---|---|
| whiteout | 백색 폭풍 | sustained × direction | mid 22→24 | *whiteoutFront*, snowdrift | whiteoutSquall, whiteoutPin |
| plagueFlood | 역병의 홍수 | sustained × point | mid 20→22 | *plagueFlood*, floodCell | floodRise |
| magmaEruption | 용암 분출 | sustained × point | high 30→34 | *magmaVent*, lavaBomb, lavaPool, basaltMound, lavaRiver | magmaEruption, lavaImpact, pyroclasm, moundSmash |
| crystalGlacier | 수정 빙하 | sustained × point | mid 22→24 | *glacierWall*, glacierSegment | glacierEncase, glacierShatter, chain glacierSpike |
| artificialSun | 인공 태양 | sustained × none | high 32→36 | *artificialSun*, sunPlanet, sunCorona | solarFlare, chain solarRay |
| eventHorizon | 사건의 지평선 | sustained × point | high 30→32 | *eventHorizon* | horizonErase, hawkingRadiation |
| venomHurricane | 맹독 허리케인 | sustained × none | mid 24→26 | *venomHurricane*, venomArm | hurricaneDisperse |
| eclipse | 일식 | sustained × point | mid 20→22 | *eclipse* (×2 at F3) | eclipseTotality, chain eclipseFlare |

Layouts (all new kinds):
- **whiteoutFront**: x,z = band centre, dx,dz = travel direction, radius = half width (9 → 11 m), length = depth (4 m;
  F3 back front half size); data[0] = metres travelled, data[1] = travel length (22 m, ×1.3 in a gale), data[2] = 1 for
  the F3 back front. Moves 5 m/s. **snowdrift** [G] (F2, ≤ 12 alive): x,z, dx,dz = travel direction, radius = half
  width, length 2, life 3 s. **whiteoutSquall** burst r6 at the end (F3); **whiteoutPin** r1 at a pinned enemy.
- **plagueFlood** (Source): x,z, radius = cell r (2.5), dx,dz = current direction; data[0] = cells spawned, data[1] =
  1 after the F3 rise. **floodCell** [G]: x,z, radius 2.5 (+1 after the rise), life = the Source's remaining life,
  data[0] = spawn order; ≤ 12 / 16 (+1 per absorbed puddle, max +4). Each cell is also a dynamic `puddle` world object
  (follows the cell). **floodRise** burst at the Source.
- **magmaVent**: x,z, radius 2, phase 0 telegraph (0.5 s) → 1 lobbing (2 s); data[0] = bombs left. 2 / 3 vents (+1 heat
  vent). **lavaBomb**: flies from the vent to its target over 0.7 s; x,z interpolated, y offset = arc (peak 3 m),
  radius 1.8; removed on impact. **lavaPool** [G]: x,z, r1.8, 3 s (≤ 12). **basaltMound** (obstacle, pushes enemies
  out; an elite smashes it → burst **moundSmash**): x,z, r1, 6 s (≤ 10). **lavaRiver** [G] (F3): capsule from x,z along
  dx,dz, length = vent distance, radius 0.6, 3.5 s. Bursts **magmaEruption** (r2), **lavaImpact** (r1.8), **pyroclasm**
  (r2.5, F3 mound burst).
- **glacierWall**: x,z = centre (cursor), dx,dz = wall normal (away from the player), radius = half length; data[0] =
  segments grown, data[1] = total (7 / 9), data[2] = 1 for the F3 back wall. **glacierSegment** (obstacle; blocks enemy
  projectiles): x,z, radius 1 (2 m wide), length 3 (height), dx,dz = its normal (arc walls: radial), life = the wall's;
  data[0] = spike flash 1 → 0 (F3). F2 segments form a 120° arc at r5 around the player's position at cast. Bursts
  **glacierEncase** (r0.9 per encased enemy), **glacierShatter** (x,z centre, radius 6); chain **glacierSpike** (segment
  → 2.5 m out).
- **artificialSun**: x,z = player, y offset 4, radius 8; data[0] = flare flash 1 → 0, data[1] = flare count.
  **sunPlanet** (3 / 4): x,z orbiting (r5 every 3 s, r8 every 5 s), y offset 1, radius 0.8, dx,dz = tangent;
  data[0] = ring radius, data[1] = angle. **sunCorona** [G] (F3, every 3rd flare): x,z, radius 8 (outer), length 6
  (inner), 3 s. Chain **solarRay** (sun → target, every 0.5 s); burst **solarFlare** (r8, every 6 s).
- **eventHorizon**: x,z (drifts 1 m/s), y offset 0.1, radius = dilation r8, length = horizon r2.5; data[0] = current
  erase threshold 0..1, data[1] = erases. Burst **horizonErase** (r1 at the erased enemy — the enemy is removed that
  step without death effects), **hawkingRadiation** (F2, r8 on expiry).
- **venomHurricane**: x,z = player, radius 12; data[0] = rotation (rad), data[1] = extra arm width from absorbed clouds
  (0..2 m), data[2] = arm count. **venomArm** (3 / 4): x,z = arm midpoint, radius = half width, data[0] = base angle,
  data[1..10] = 5 polyline points (x,z pairs, absolute, r2 → r12). Burst **hurricaneDisperse** (F3 end; 3 world
  poison clouds per arm, `toxicSmoke` kind, 8 s).
- **eclipse**: x,z = disc centre, y offset 2, radius = corona outer r (6), length = current umbra r (1.5 ↔ 4.5),
  data[0] = breathing 0..1 (1 = totality), data[1] = totality flash 1 → 0, data[2] = disc index (F3: two discs orbiting
  a shared centre 1.5 m out, opposite breathing). Burst **eclipseTotality** (r = corona); chain **eclipseFlare** (disc
  → each flared enemy).

Other M5a sim changes: `killEnemy(…, { erased: true })` (no death effects; XP / drops as usual);
`REACTION_EXCLUSIONS.eclipse = ['purgingFlare']`; `RunStats.manaGained` (total mana restored by recovery sources).

#### 9.2.5 M5b — Tier A batch B: fifteen new fusions (2026-12-11)

Rows are designed (`DESIGNED_ROWS`), numbers placeholders, `spellId` = the fusion id, "[G]" = ground-only damage.
Sustained: *anchor* kind marked; the cooldown starts when it is gone. Channels: mana per second, fx steered while held,
phase 2 = ending (0.15 s fade). Taps: 자주 = short cooldown / mid mana, 가끔 = long cooldown. Reused kinds are marked
(reused); everything else is new. `data` indices not listed are 0.

| id | 이름 | cell | mana | kinds | events |
|---|---|---|---|---|---|
| plasmaOrb | 플라스마 구체 | tap × direction (자주) | mid 16→18 | plasmaOrb, plasmaPool | plasmaBounce, plasmaOverload, chain plasmaArc |
| steamGeyser | 증기 간헐천 | sustained × point | mid 20→22 | *geyserRune*, steamColumn, scaldSplash | steamEruption, scaldSplash |
| meteorFall | 유성 낙하 | tap × point (가끔) | high 30→34 | meteorLens, hellfireMeteor (reused, beh fallMeteor / meteorFragment), meteorPit (reused, beh meteorCrater) | meteorImpact, meteorFragment, hellfireCombust (reused) |
| solarFocus | 태양 초점 | channel × point | mid 18→20 /s | solarFocus | solarOverheat |
| blackFlame | 흑염 | tap × direction (자주) | mid 14→16 | blackFireball | blackFlameImpact, soulfireBurst, chain blackFlameLeap, status blackFlame |
| blazingBile | 맹화 독액 | channel × direction | mid 16→18 /s | bileBreath, bileSpot, bileFuse, bileFire | bileIgnition |
| abyssGate | 심연의 문 | sustained × point | mid 22→24 | *abyssGateA*, abyssGateB | abyssArrive, abyssGeyser, chain abyssTeleport |
| crystalConductor | 결정 전도체 | rapid × direction | 3 | crystalShard, conductorPylon, conductorWeb | crystalImpact, pylonPlant, pylonPulse, pylonShatter · chain: crystalFeed |
| stasisHex | 정지의 저주 | tap × point (가끔) | mid 20→22 | stasisBubble | stasisOpen, stasisRelease, stasisNova, status stasis |
| auroraVeil | 오로라 장막 | sustained × direction | mid 22→24 | *auroraVeil*, auroraShard | auroraReflect, auroraRipple |
| thunderDiscs | 뇌풍 원반 | tap × direction (자주) | low-mid 12→14 | thunderDisc | discSplit |
| flashRail | 섬광 레일 | tap × direction (자주) | mid 16→18 | flashRail, ionizedLine | railFire, chain railFork, chain ionChain |
| thunderRavens | 뇌조 떼 | tap × direction (가끔) | mid 22→24 | thunderRaven | ravenDive, ravenStorm, chain ravenStorm |
| fungalColony | 독버섯 군락 | sustained × point | mid 20→22 | *fungalColony*, fungalMushroom | fungalPuff, fungalSprout, fungalBurst |
| sinkhole | 지반 함몰 | sustained × point | high 28→30 | *sinkhole* | sinkholeOpen, sinkholeEject, sinkholeClose, status sunk |

Layouts:
- **plasmaOrb**: projectile, y offset 1, dx,dz heading, radius 0.45 + 0.05 per bounce; data[0] = bounces done, data[1]
  = charge 0..1 (drives the orange → violet heat). F2 two orbs. **plasmaPool** [G] (F3): x,z, r3, 2.5 s. Bursts
  **plasmaBounce** (at each contact / wall, power = charge), **plasmaOverload** (r3.5, end); chain **plasmaArc** (spark
  to a random enemy, or orb ↔ orb at F2).
- **geyserRune** (*anchor*, ≤ 12): x,z, radius = trigger r (1.2, ×1.5 on a puddle), phase 0 arming (0.5 s) → 1 armed →
  2 spent (0.3 s fade); data[0] = 1 on a heat vent (re-arms), data[1] = 1 on a puddle. **steamColumn**: x,z, r2, 2 s,
  phase 1; destroys enemy bolts inside; data[0] = 1 when a cold snap froze it into an ice pillar (r0.9 obstacle, 3 s).
  **scaldSplash** (F3): follows a launched enemy for 0.8 s (invisible until the burst). Bursts **steamEruption** (r2.5,
  rain +0.5), **scaldSplash** (r2).
- **meteorLens**: telegraph at the point, radius 7 (pull ring), length = impact radius (4.5 / 5.5), power = 0..1
  progress over 1.2 s. **hellfireMeteor** (beh `fallMeteor`): same contract as §9.2 parked meteor — x,z = impact, y offset
  14 → 0 over the telegraph, radius = impact r. **hellfireMeteor** (beh `meteorFragment`, F2 ×3): radius 2.5, falls
  8.4 m → 0 over 0.6 s. **meteorPit** (beh `meteorCrater`): the parked burning pit, radius = impact r, 5 s (rim slows
  30 %). Bursts **meteorImpact** (r impact), **meteorFragment** (r2.5).
- **solarFocus**: x,z = focal point (y offset 0.1), radius = core r2, length = halo r (4, fog 6), phase 1 / 2;
  data[0] = mirror count (4 / 6, noon +1), data[1] = ramp 0..1, data[2 + 2k], data[3 + 2k] = mirror k ground x,z
  (draw the mirror 6 m up; each ray runs mirror → focus). Burst **solarOverheat** (r5, F3 release after ≥ 2 s).
- **blackFireball**: projectile, y offset 1, radius 0.4, 18 m/s. Black Flame on enemies is public:
  `enemies.blackFlame` = (tier + 1) / 7 while lit (fades over its last 0.4 s); `status` event `blackFlame` when lit.
  Bursts **blackFlameImpact** (r1.5), **soulfireBurst** (r3, F3); chain **blackFlameLeap** (dead host → new host,
  power = tier / 6).
- **bileBreath**: x,z = player, dx,dz = aim, radius = reach (8 / 10, gale +3), length = half angle (rad), data[0] =
  second cone offset (rad, F2: ±0.52 swapping every 0.6 s; 0 = none), phase 1 / 2. **bileSpot** (≤ 6): oily ground
  decal r1, ≤ 8 s. **bileFuse**: x,z = player when lit, life 1 s, power 0..1 (a hiss; no visual needed). **bileFire**
  [G]: x,z r1, 3 s. Burst **bileIgnition** (r2 per exploding enemy, power ∝ stacks; chained ignitions arrive in the
  same step — pool the flashes).
- **abyssGateA** (*anchor*): x,z, radius = intake r (2.5, rain 3), length = current r (4), dx,dz = cast aim; data[0] =
  teleports so far. **abyssGateB**: x,z (moves when re-chosen, every 1 s), radius 2; data[0] = choice (1 player zone,
  2 world hazard, 3 dense pack, 4 fallback). Chain **abyssTeleport** (A → arrival, per enemy); bursts **abyssArrive**
  (r1.5), **abyssGeyser** (r4 at B, F3 close).
- **crystalShard** 투사체 높이 +1m, 판정 반경 0.3m, 속도 26m/s. `data[0]`은 일반 창 0, 네 번째 전도 결정 1.
  전도 결정은 폭 2.1배, 길이 1.65배, 청록색 광휘와 굵은 궤적을 쓴다. `SpellSlotView.crystalCharge`는
  0~3칸이며 3이면 다음 기본 발사 때 설치한다. 메아리는 충전을 바꾸지 않는다.
  **crystalFeed**는 일반 명중 시 9m 이내 최단 거리 탑 끝에서 적까지 그리는 단일 `chain`이다.
  `points = [x0,y0,z0,x1,y1,z1]`이며 절대 높이를 쓴다. power 0.4, 추가 타격 없음.
- **conductorPylon** 최대 5개(마력 폭풍 7개). 반경 0.6m, phase 1, 만료 파열 시 `data[0] = 1`.
  **conductorWeb**은 마법당 하나이며 첫 탑을 따른다(높이 +1.5m). `data[0]`은 연결 수,
  `data[1 + 4k .. 4 + 4k] = x0,z0,x1,z1`은 k번째 양 끝점이다. 탑 쌍 10개(폭풍 21개),
  빙결 적 → 탑 6개, 빙결 적 쌍 15개로 최대 31개(폭풍 42개). 전도망에만 169개 실수를 할당한다.
  모든 피해선을 표시한다. 0.25초당 대상별 2줄(보스 1줄) 상한은 표시 수와 무관하다.
- **burst** 명중 시 **crystalImpact**(반경은 실제 폭발 범위, dx,dz는 진행 방향), 설치 시 **pylonPlant**
  (r3, 보정한 탑 위치의 낙뢰)는 연출 전용이며 power 0.4다. **pylonPulse**(r3, 2초마다),
  **pylonShatter**(r3, 자연 만료 시)도 유지한다.
- **stasisBubble**: x,z, radius (4 / 5), phase 1 holding → 2 released (0.4 s fade). Enemies in Stasis are public:
  `enemies.stasis` 0..1 (hold the animation frame, desaturate); `status` event `stasis`. Bursts **stasisOpen** (r),
  **stasisRelease** (per enemy, r1, power ∝ stored damage), **stasisNova** (r2.5, F2).
- **auroraVeil** (*anchor*): x,z = player, dx,dz = facing (turns ≤ 90°/s toward the aim), radius 6, length = half angle
  (rad; π = full ring at F3 low HP). **auroraShard**: projectile back along the reflected bolt's path, y offset 1.2,
  radius 0.35, 24 m/s. Bursts **auroraReflect** (at the bolt, r0.8), **auroraRipple** (x,z = player, dx,dz = facing,
  radius 10, power = half angle / π).
- **thunderDisc**: projectile, y offset 1, radius 0.6, phase 0 out / 1 back / 3 orbit (F2, r3 around the player 1 s);
  data[0] = throw id, data[1] = arc range (8 m, mana storm 10.4). Draw an ARC between every two discs with the same
  data[0] within data[1]. Burst **discSplit** (F3).
- **flashRail**: x,z = origin (follows the player while charging), dx,dz, length (30, fog 20), radius = half width,
  phase 0 charging (power 0..1 over 0.4 s) → 1 fired (0.25 s fade). **ionizedLine** [G] (F3): same geometry, 2 s.
  Burst **railFire** (x,z origin, dx,dz, radius = length); chain **railFork** (pierced enemy → fork victim or the 6 m
  fork end), chain **ionChain** (combat: an ionized enemy's Lightning / Light hit jumping to +1 target).
- **thunderRaven**: x,z, y offset 1 (diving) ↔ 2.5 (circling), dx,dz heading, radius 0.4, phase 0 circling (r3 around
  the player) / 1 diving / 2 returning; data[0] = flock id, data[1] = 1 for a temporary raven (F2). Bursts **ravenDive**
  (r0.6 per dive hit), **ravenStorm** (r1.5 at the Stormed enemy); chain **ravenStorm** (Stormed → 3 jumps).
- **fungalColony** (*anchor*): x,z = seed point, radius 0 (logic only, nothing to draw). **fungalMushroom** (≤ 18):
  x,z, radius 0.8 (soft obstacle), phase 1, life = the colony's remaining life; data[0] = colony id, data[1] = puff
  cooldown 1 → 0. Mycelium (F2): draw threads between mushrooms of one colony within 5 m. Bursts **fungalPuff** (r2.5,
  fog 3), **fungalSprout** (r0.8), **fungalBurst** (r3, F3 end).
- **sinkhole** (*anchor*, 1 / 2): x,z, radius 4, phase 0 telegraph (0.6 s) → 1 open → 2 closing (0.3 s). Enemies that
  fell are public: `enemies.sunk` 0..1 (hide them below the ground; they are out of the spatial grid); `status` event
  `sunk`. Bursts **sinkholeOpen** (r), **sinkholeEject** (r1 at the rim, dx,dz = outward), **sinkholeClose** (r).

Other M5b sim changes: enemy flag `EF.Sunk` (128; excluded from the spatial grid and the AI); public enemy columns
`blackFlame`, `stasis`, `sunk` (0..1, optional in `EnemyStore`); `HitSpec.release` (stasis release passes through
Stasis) and `HitSpec.ionChain`; combat: hits on an enemy in Stasis are stored instead of dealt, a Lightning / Light hit
on an ionized enemy chains once (chain `ionChain`); statuses: Black Flame DoT hook (`BF_HOOK`), Stasis / Sunk zero the
movement multiplier; `REACTION_EXCLUSIONS.steamGeyser = ['steamBurst']`, `REACTION_EXCLUSIONS.blazingBile =
['toxicDetonation']`; the forced-fusion harness accepts 0-mana (rapid) fusions.

#### 9.2.6 M5c — Tier B batch C: the last eighteen fusions (2026-12-11)

Same conventions as §9.2.5. **Allies** (new, `src/sim/allies.ts`): an ally is a player-spell fx, never an enemy-store
entry (it is never a kill, never drops XP, never counts for objectives, never blocks the player). Enemies within its taunt
radius may switch their target to it (`aggro`); its HP lives in `n[12]`. Draw allies friendly (player-tinted outline);
their `data[0]` (or `data[1]` for thralls) is an HP fraction 0..1 for a small bar.

| id | 이름 | cell | mana | kinds | events |
|---|---|---|---|---|---|
| frozenTide | 결빙 해류 | sustained × direction | mid 22→24 | frozenWave, *iceSheet* | tideCollision, sheetCrack |
| waterspout | 물기둥 회오리 | sustained × point | mid 22→24 | *waterspout* | spoutSlam, spoutBounce |
| mudGolem | 진흙 골렘 | sustained × point | high 30→34 | *mudGolem* (ally), mudling (ally), mudPrint, mudPit | golemRise, golemSlam, golemCollapse |
| rainbowLens | 무지개 렌즈 | channel × direction | mid 16→18 /s | rainbowLens | dazzle |
| tidalLock | 조석 고정 | sustained × point | mid 22→24 | *tidalLock* | tidalCrest, tidalCollision, tidalLock |
| rimeSkimmer | 서리독 활강체 | tap × direction (자주) | mid 14→16 | rimeSkimmer, rimeTrail, crystallize | skimPass, crystalBurst |
| cometOrbit | 얼음 혜성 | sustained × none | mid 24→26 | *iceComet*, cometTail | cometPulse |
| toxicCurrent | 독전류 | tap × direction (자주) | low 10→12 | — | chain toxicCurrent, toxicSeed, toxicNova |
| telluricSurge | 지전류 | tap × direction (자주) | mid 14→16 | telluricHead, telluricCrack | telluricFork, telluricRelay, telluricSpire |
| toxicRadiance | 독광 맥동 | sustained × none | mid 22→24 | *toxicRadiance* | radianceLight, radiancePoison, radianceMeltdown, radianceMini |
| plagueThralls | 역병 노예 | tap × point (자주) | mid 16→18 | plagueThrall (ally) | hexMark, thrallRise, thrallBurst |
| toxicCondensate | 맹독 응축핵 | sustained × point | mid 20→22 | *condenser*, condensateCore, condensateWell | condenseExtract, condensateBurst |
| duneWake | 모래 물결 | sustained × none | mid 20→22 | *duneWake*, dune, sandstorm | duneGust |
| mirage | 신기루 | sustained × point | mid 22→24 | *mirageDecoy* (ally) | mirageGust, mirageFlash, mirageSwap |
| wailingGale | 통곡의 바람 | tap × direction (자주) | mid 14→16 | wailingGale | wail, panicCollision, status fear |
| vacuumCorridor | 진공 회랑 | tap × direction (자주) | mid 20→22 | vacuumCorridor, vacuumWake | sonicBoom |
| sanctuaryMonolith | 성역의 석비 | sustained × point | high 28→30 | *sanctuaryMonolith* | monolithSlam, monolithTopple, chain monolithBeam |
| graveGrasp | 무덤의 손아귀 | sustained × point | mid 22→24 | *graveGrasp*, graveHand | handRise, dragUnder, graveExecute |

Layouts:
- **frozenWave**: x,z = origin, dx,dz, radius = current front distance, length = half angle (rad), 0.8 s. **iceSheet**
  (*anchor*) [G]: same sector, radius = reach (9 / 11), length = half angle. Bursts **tideCollision** (r0.8),
  **sheetCrack** (x,z origin, dx,dz, radius = reach, F3 end).
- **waterspout** (*anchor*, 1 / 2 at F3): x,z, radius (3, rain 4), phase 1 → 2 collapsing (0.3 s); data[0] = held count,
  data[1] = 1 toxic (it swallowed a poison cloud: tint it green). Held enemies are Airborne (lift them inside the
  column). Bursts **spoutSlam** (r4), **spoutBounce** (r4, F3).
- **mudGolem** (*anchor*, ally): x,z, radius 1.2 (× growth), dx,dz facing, phase 1; data[0] = hp fraction, data[1] =
  growths, data[2] = slam flash 1 → 0. **mudling** (ally, F3): same layout, radius 0.7. **mudPrint** [G] r1.2 (≤ 12).
  **mudPit** [G] r4, 5 s. Bursts **golemRise** (cast), **golemSlam** (cone: x,z, dx,dz, radius 4), **golemCollapse** (r4).
- **rainbowLens**: x,z = lens (y offset 1.2), dx,dz = fan centre after the wipe, length = reach, radius = half spread
  (rad), phase 1 / 2; data[0] = ray count, data[1] = wipe offset (rad), data[2] = secondary ray count, data[3 + 4k ..
  6 + 4k] = secondary ray k x0,z0,x1,z1 (≤ 4, F3 off puddles). data[19] = base rays including rain.
  Use `lensRayPosition(k, data[19])` for the normalized angle. The extra rays fill gaps without rotating the
  original fan. Only the base rays can refract off puddles. Dazzled enemies are public (`enemies.dazzle`); burst **dazzle** (r0.8).
- **tidalLock** (*anchor*): x,z, radius (7 / 8), phase 0 Flow (inward current) / 1 Ebb (outward); data[0] = phase
  progress 0..1, data[1] = turns. Bursts **tidalCrest** (ring r3 at each turn), **tidalCollision** (r0.8), **tidalLock**
  (r = field, F3 end; Rooted enemies are public `enemies.root`).
- **rimeSkimmer**: ground projectile (y offset 0.3), dx,dz, radius 0.5; data[0] = passes left, data[1] = 1 mini (F3).
  **rimeTrail** [G] (≤ 40): capsule from x,z along dx,dz, length, radius 0.5. **crystallize**: follows `targetId` 1 s,
  then bursts. Bursts **skimPass** (r0.6), **crystalBurst** (r2).
- **iceComet** (*anchor*, 1 / 2): x,z (y offset 1.5), radius 1.4, dx,dz = velocity direction; data[0] = orbit phase 0..1
  (0 = perihelion), data[1] = distance from the player, data[2] = major-axis angle. **cometTail** (≤ 20): x,z r1, 2 s
  (star night 3). Burst **cometPulse** (r4 at aphelion).
- **toxicCurrent**: no fx. Chain **toxicCurrent** (one per bolt: player → every jumped enemy), bursts **toxicSeed**
  (r0.8, unpoisoned first target), **toxicNova** (r2.5, F3). Corroded enemies are public (`enemies.corrode`).
- **telluricHead**: ground projectile (y offset 0.1), dx,dz, radius 1.5; data[0] = cast id, data[1] = metres travelled.
  **telluricCrack** [G] (≤ 40): capsule from x,z along dx,dz, length, radius 0.5, 2 s. Bursts **telluricFork** (r0.8),
  **telluricRelay** (r3, F2 at a construct), **telluricSpire** (r1.5, F3).
- **toxicRadiance** (*anchor*): x,z = player, radius = pulse r (7 / 8.5, noon +1); data[0] = pulses, data[1] = flash
  1 → 0, data[2] = last pulse type (0 light, 1 poison, 2 meltdown). Irradiated enemies are public (`enemies.irradiate`).
  Bursts **radianceLight** / **radiancePoison** (r = pulse r), **radianceMeltdown** (r10, F3), **radianceMini** (r2.5).
- **plagueThrall** (ally, ≤ 8 / 12): x,z (ground), dx,dz facing, radius 0.6; data[0] = the dead enemy's type index
  (reuse that enemy's mesh with a sickly ally tint), data[1] = hp fraction. Hexed enemies are public (`enemies.hex`).
  Bursts **hexMark** (r0.8 over a hexed enemy), **thrallRise** (r1), **thrallBurst** (r3).
- **condenser** (*anchor*): x,z, radius 6, length = cloud draw radius (10, gale 14); data[0] = stored stacks (from
  absorbed clouds before the extraction). **condensateCore** (1 / 3 at F2): flies n-slot start → x,z over 0.8 s, y offset
  = arc (`n[15]`); radius = burst r (5 / 3); data[0] = stacks carried (scale the glow). **condensateWell** (F3): x,z r4,
  4 s. Bursts **condenseExtract** (r6), **condensateBurst** (r5 / r3, power ∝ stacks).
- **duneWake** (*anchor*): x,z = player, radius 0 (logic); data[0] = gust flash 1 → 0. **dune** [G] (≤ 20 trail + 8 ring):
  x,z, radius 1.3, 5 s; data[0] = 1 ring dune, data[1] = 1 mud (no gusts, darker), data[2] = 1 bolt absorbed (F2).
  **sandstorm** (F3): follows the player, r6, 3 s. Burst **duneGust** (x,z dune, dx,dz, radius 4–6: a 40° sector).
- **mirageDecoy** (*anchor*, ally, ≤ 4): x,z (ground), dx,dz facing, radius 0.5 — draw a translucent, shimmering copy of
  the player; data[0] = hp fraction, data[1] = flash 1 → 0. Bursts **mirageGust** (sector 60°, dx,dz, radius 6),
  **mirageFlash** (r4 / 5), **mirageSwap** (r1, at both ends of a swap, F3).
- **wailingGale**: x,z = player, dx,dz = cone direction, radius = reach (10 / 12, gale +4), length = half angle (rad),
  phase 1 front / 3 back wail (F3); data[0] = flash 1 → 0. Terrified enemies are public (`enemies.fear`; `status` event
  `fear`); they run away from the player. Bursts **wail** (cone: dx,dz, radius, power = half angle / π),
  **panicCollision** (r0.8).
- **vacuumCorridor** (1 / 2 at F2): x,z = origin, dx,dz, length (18), radius 4 (pull half width), phase 0 pulling (1.2 s)
  → 1 boom; data[0] = boom front distance (m). **vacuumWake** [G] (F3): same line, radius 1, 3 s. Burst **sonicBoom**
  (r2 at the line end, dx,dz).
- **sanctuaryMonolith** (*anchor*): x,z = monolith (enemy-only obstacle r1; height `length` 4), radius = Sanctuary r
  (6 / 7), phase 1 standing → 2 toppling (0.4 s; dx,dz = fall direction). Chain **monolithBeam** (monolith top →
  enemy). Bursts **monolithSlam** (r4, F2 placement), **monolithTopple** (x,z, dx,dz, radius 10, F3).
- **graveGrasp** (*anchor*): x,z = cursor, radius 8 (logic only). **graveHand** (≤ 24): x,z, radius 1.2, phase 0 rising
  (0.4 s) → 1 holding (2 s) → 2 dragging (0.3 s); data[0] = 1 for a grave-spawned hand (F3). Rooted enemies are public
  (`enemies.root`). Bursts **handRise** (r1.2), **dragUnder** (r1.2), **graveExecute** (r1 at an executed enemy).

Other M5c sim changes: public enemy columns `fear`, `root`, `corrode`, `irradiate`, `dazzle`, `hex` (0..1, optional in
`EnemyStore`); enemy AI: Terrified enemies flee (walkable-checked, bosses immune), Dazzled enemies attack at half rate,
enemies on a slick sheet keep 80 % of their velocity, enemies may target an ally; combat: Corroded removes resistances,
Terrified takes +15 % from Wind; statuses: Rooted zeroes movement, Irradiated amplifies poison ticks (F2);
`player.wardUntil` (Sanctuary, −20 % damage taken); the forced-fusion harness walks the player for duneWake
(`HARNESS_HINTS`).

### 9.3 Stat preview: spell rows, level tables, card previews, player stats, run record (2026-12-11)

Five optional, READ-ONLY `SimApi` queries (implemented in `src/sim/statRows.ts`; types in `src/sim/api.ts`). They never
write sim state, draw from an RNG or emit events (tested: a run that calls them every step has the same state hash and
RNG draws as one that never does). Call them as often as the UI likes (they allocate; cache per offer / per frame).

| call | returns |
|---|---|
| `spellStats(id, level?)` | `SpellStats` of spell `id` at `level` (default: owned level, else 1) under the CURRENT character / passives / relics / world; `null` for an unknown id |
| `spellLevelTable(id)` | `SpellLevelTable`: `levels[k] = { level, stats, changed }` for 1..max; `changed` = row keys whose BASE differs from the level before (new rows included; Lv1 empty); `ownedLevel` (0 = not owned) |
| `previewCard(card)` | `CardPreview` for a card of the pending offer (by key) or any `OfferCard` object; `null` if not found |
| `playerStats()` | `StatRow[]` of the player's global numbers |
| `runRecord()` | `RunRecord`: per owned spell damage / dps / casts / hits / kills / statuses / reactions, plus `other` (spells no longer owned, `dot`, `world`, `reaction`) |

**StatRow** = `{ key, kind, unit, base, value, mods, capped?, primary? }`. `base` = the level-table value (player rows: the
value with no modifier); `value` = effective now; `mods` = `StatMod { source, id, level?, op, amount }[]` explaining the
difference: `op 'add'` = +amount (flat: "+1 projectile"), `'pct'` = +amount into an additive percentage pool (the row
multiplies by 1 + Σ; reductions are negative; 0.12 = 12 %), `'mul'` = × amount. Sources: `character`, `passive` (with
`level`), `relic`, `world` (ids `manaPhase`, `device`, `weather`), `spell` (id `pw`, the spell's own level factor),
`curse` (cursed-altar max-HP multiplier), `grant` (one-shot rerolls / banishes / shards). `capped` = a cap
clipped the modifiers. `primary` = headline row. `kind` (display hint, i18n fallback `statKind.<kind>`): damage · dps ·
count · pierce · chains · radius · size · duration · interval · cooldown · mana · manaPerSec · speed · chance · status ·
flag · percent · number. `unit`: '' · 's' · 'm' · 'm/s' · '/s' · '%' (fraction, show ×100) · 'x' (multiplier).
Example for the user's case: fireball Lv3 with 분열 술식 Lv2 → row `count` base 1, value 2, mods
`[{ source: 'passive', id: 'multicast', level: 2, op: 'add', amount: 1 }]` → "투사체 2 (기본 1, +1 분열 술식)".

**SpellStats** = `{ id, level, maxLevel, tier, elements, input, aim, rows, lines }` (`lines` = the level's i18n keys).
Rows, in order:
- `cooldown` (not for channels): `cooldownValue` = cd × (1 − min(0.6, Σ cooldown)) × mana-phase × device. Sustained
  spells: the cooldown that starts when the effect ends.
- `manaCost` (rapid / tap / sustained: per cast, rapid 0) or `manaPerSec` + `manaToStart` (channel): `manaValue`.
- `range` (m, the aim reach of the profile) · `aoe` (point spells with a reticle: `reticleAoe`, × area).
- every LEVEL PARAM the spell's behaviour reads (key = the param name, e.g. `dmg`, `count`, `radius`, `life`, `pierce`,
  `chains`, `speed`, `width`, `reach`, `burn`, `pool`, `poolDps`, …; params the behaviour never reads are not listed;
  a param absent from the level row but read with a default (`p.k ?? N`) is listed with base N). How each param scales
  comes from `src/data/spells/scaling.ts`, GENERATED from the behaviour sources by `tools/sim/genSpellScaling.ts` (a
  test fails when it is stale): area → × (1 + area) · areaSqrt (chain jump radius, prism reach) → × √(1 + area) · dur →
  × (1 + duration) · speed → × (1 + projSpeed) · extra → + round(projectiles) (some spells cap it at +1: `capped`) ·
  pierce / chains → + round(…) · damage params (dealt via hitEnemy) → the hit formula on a neutral target: Σ split ×
  (1 + damage + element %) × mana phase × (pw + evolve/fusion boost) — no resistance, armor, vulnerability or crit
  (crit chance / damage are player rows) · `burn` (Burn dps) → × (1 + statusPotency).
- `statusDuration.<status>` for each status the spell applies (× (1 + statusDuration), × the character trait for burn /
  chill / shock, × weather for burn) and `statusPotency.<status>` for burn / poison (unit 'x').
- Never listed: `pw`, `split` (folded into damage), `cd` (→ `cooldown`).

**CardPreview** = `{ cardKey, kind, id, spell?, consumed?, losesRapid?, freesSlot?, affected?, player? }`:
- newSpell / spellLevel: `spell = { id, before (null when not owned), after }`.
- evolve / fuse / legendary / replaceSpell: `spell.after` = the result at its starting level; `consumed` = the removed
  spells at their current level; fuse: `losesRapid` (offers.ts `fuseLosesRapid`), `freesSlot`.
- newPassive / passiveLevel / relic / special: `affected` = every owned spell whose rows change (before / after),
  `player = { before, after, changed }` (all player rows; `changed` = keys whose value changes). A relic in a cursed-altar
  offer with the max-HP cost includes the curse; relic grants and special cards (heal / reroll / shards) show in the
  `hp` / `rerolls` / `banishes` / `shards` rows.
Tested: for every card of several level-up, chest and crucible offers, `after` equals `spellStats` / `playerStats` after
actually choosing the card.

**Player stat keys**: `damage`, `cooldownReduction` (cap 60 %), `area`, `duration`, `projSpeed`, `projectiles`,
`pierce`, `chains`, `critChance`, `critDamage` (×), `statusPotency`, `statusDuration`, `reactionPotency`,
`elemDamage.<element>` (only when non-zero), `maxHp`, `hp`, `regen` (/s, base = the difficulty's), `armor` (damage
reduction, cap 50 %), `shield`, `maxShield`, `shieldOnKill`, `lifesteal`, `moveSpeed`, `dashCooldown`, `dashCharges`,
`maxMana`, `manaRegen`, `manaCostReduction` (cap 50 %), `pickupRadius`, `xpGain`, `luck`, `offerCards`, `rerolls`,
`banishes`, `shards`, `autoSlots`, `rule.<flag>` (1 per owned rule flag — the relic / passive / character
traits listed in data/relics.ts, e.g. `rule.echoCast`, `rule.burnDuration`).

**RunRecord** = `{ time, level, kills, damage, spells: SpellRecord[], other }`; `SpellRecord = { id, slot, level, tier,
ownedFor, damage, dps, casts, hits, kills, statuses, reactions }`. New `RunStats` maps (optional in the type, always
present): `hitsBySpell`, `killsBySpell` (combat.ts hitEnemy), `statusesBySpell` (statuses.ts, new status applications
per source spell), `reactionsBySpell` (reactions.ts fireReaction, per spell whose hit fired it). Counters only — no
behaviour change (bot-run hashes unchanged).

**Not modelled** (the rows say what the level table and the modifiers give; these extra terms are not in them):
per-spell weather / time-of-day bonuses written inside a behaviour (e.g. "rain +1 m radius", "gale +3 m reach"), numeric
constants without a level param (e.g. a fixed 8 m sun radius), enemy-dependent factors (resistances, armor, status
vulnerability, ground-only vs floaters, Corrode), reaction damage, and the base durations of statuses (constants in the
behaviours; only the multipliers are rows).

### 9.4 Interactable objects: seal start rule, poiViews(), seal transitions (2026-12-11)

**Seal start is a decision.** An idle seal starts ONLY when the player presses interact within `sealStartRadius` (4 m,
from the seal centre). Walking onto the device no longer starts it (the old touch start at `interactRadius` 2.5 m is
gone). Unchanged: 25 s channel while inside the 9 m ring, pause outside, progress never resets, no interact needed to
resume. Interact while channelling / paused / done does nothing.

**`sim.poiViews(): readonly PoiView[]`** (additive, read-only, sim/pois.ts `fillPoiViews`): one view per `world.pois`
entry in the same order. The array and its objects are reused per sim (no per-frame garbage); copy what you keep.
Calling it never changes the sim or draws RNG (test: same hash and RNG with and without calling it every step).

| field | meaning |
|---|---|
| `id, kind, x, y, z, element` | the POI (`element` = altar element, else null) |
| `state` | `idle` · `channel` · `paused` · `done` (seal) · `used` (one-use object consumed) · `locked` (수호자 생존 또는 중심 기관 잠김) · `open` / `boss` (core) |
| `interactRadius` | 봉인 4m, 나머지는 장치 반경 + 2.5m, 중심 기관은 최소 4m, 시작 광장 0. HUD와 시뮬레이션 모두 `nearestPoiIndex`로 한 곳을 고른다. |
| `autoRadius` | 항상 0. 모든 지점에서 상호작용 입력이 필요하다. |
| `guardsLeft` | 처치해야 하는 수호자 수. 아직 등장하지 못한 수도 포함한다. `enemies.guardPoi[i]`는 담당 지점의 배열 인덱스 + 1이며 일반 적은 0이다. |
| `ringRadius` | seal 9, else 0 |
| `progress` | seal 0..1 (done = 1); one-use objects 1 once used, else 0 |
| `secondsLeft` / `secondsTotal` | seal: 25 − channelled / 25; else 0 / 0 |
| `usable` | interacting now would do something |
| `reason` | i18n key suffix when `!usable`, else '': `poi.used`, `poi.guarded`, `poi.springFull`, `poi.sealActive` (channel / paused), `poi.sealDone`, `poi.coreLocked` (seals missing), `poi.coreBoss` (fight started / won), `poi.crucibleEmpty` (nothing to evolve or fuse), `poi.noInteract` (`start`) |

**Empty crucible is not consumed.** Interact on a crucible with nothing to evolve or fuse leaves it `idle` (no `poi`
event, no offer) and emits `announce.crucibleEmpty` at most once per `OBJECTIVES.crucibleEmptyNoticeEvery` (3 s), so
holding the key does not spam. Its view shows `usable=false`, reason `poi.crucibleEmpty`, and flips to usable as soon as
a recipe is available (owned-spell changes are picked up immediately); the next interact opens the offer. Only a successful choice consumes the crucible and emits `poi:used`.

**Seal transitions.** Every transition emits a `poi` event and a `seal` event in the same step:
start → `poi:channel` + `seal:start`; leave the ring → `poi:paused` + `seal:pause`; re-enter → `poi:channel` +
`seal:resume`; complete → `poi:done` + `seal:done` (+ burst `sealComplete`, offer, announce). `seal.count` is the
progress in % for `progress` / `pause` / `resume` (sealsActivated for `start` / `done`). The `sealField` fx (§4.5) keeps
`power` = progress and `phase` 0 idle · 1 channel · 2 paused · 3 done; phase 3 (power 1, not hostile) is held for the
rest of the run, so the VFX can draw the completed state permanently from the fx alone.

**Per-kind interaction** (sim/pois.ts updatePois):

| kind | trigger | gives | unusable when |
|---|---|---|---|
| seal | interact ≤ 4 m (centre) | channel 25 s in the 9 m ring → seal offer, instability +1, XP vacuum, core at the required count | started (channel / paused) or done |
| chest, guardedChest | walk ≤ foot + 1.5 m, or interact ≤ foot + 2.5 m | chest offer (guarded: rarity +1; guards ambush within 18 m) | used |
| spring | same as chest | heal 35 % max HP | used |
| tablet | same as chest | XP burst max(12, round(0.4 × xpNext)) + lore announce | used |
| resCrystal | same as chest | XP burst max(22, round(0.3 × xpNext)) + empowered resonance for 20 s | used |
| altar | interact ≤ foot + 2.5 m | altar offer (its element) | used |
| crucible | interact ≤ foot + 2.5 m | evolve / fuse offer (only when one exists; an empty press keeps it) | used; nothing to evolve / fuse (not consumed) |
| cursedAltar | interact ≤ foot + 2.5 m | relic offer with a curse | used |
| core | walk ≤ max(4, foot + 1.5) m, or interact ≤ foot + 2.5 m, once open | starts the Calamity | locked until the required seals; boss started / defeated |
| start | — | — | always |

### 9.5 Combat v3 Stage A: mana for every spell, the new rapid cell (2026-12-12)

Design: `docs/game/combat-v3-mana-reactions.md` §2–3. Numbers are bot-tuned starting points.

**Mana.** Max 100, regen 6/s unchanged. Sources: base regeneration, passives / relics (`manaRegen`, `maxMana`,
`manaCost` mods) and reactions only. A reaction caused by a player spell refunds `MANA.reactionPerEnemy` (3; 1.5 in Stage A) × the
enemies it affected (the struck one + every enemy it hit / spread to / chained to), within `MANA.reactionCapPerSec` (9; 7 in Stage A)
per whole second. Removed: `MANA.rapidHit`, `MANA.kill`, `MANA.reaction`, `MANA.reactionPerSec`. Every spell costs
mana; at empty mana a held rapid spell fires whenever regeneration has paid for the next cast (`castFail mana` at most
once per press — the existing rising-edge rule).

**Cells and rows** (`src/data/spells/cast.ts`, `evolutions.ts`):

| spell | cell | mana | cooldown | what changed |
|---|---|---|---|---|
| fireball 화염구 | **rapid** × direction (was tap) | 4 | 0.5 → 0.46 | dmg 15 → 23, blast r 1.5 → 1.7 (was 2.5–3), Burn 3 → 4.5; one orb per cast (Lv4 no longer 2); Lv5 Great Orb every 8th cast, r3.5, 70 |
| frostLances 서리 창 | rapid × direction | 3 (was 0) | 0.40 → 0.34 | ONE lance (was 1 → 3), dmg 12 → 19, pierce 2 → 4; extra projectiles from passives fly 0.05 rad apart (one line) |
| chainLightning 연쇄 번개 | **tap** × direction (was rapid) | 9 → 11 | 1.2 → 1.1 | dmg 24 → 34 (was 7 → 10), chains 4 → 6; Lv5 sky bolt every 4th cast |
| hellfire 지옥불 | **rapid** × direction (was tap) | 5 | 0.6 → 0.58 | bolt 30 → 36 (heavy), blast r 2 → 2.2 (was 3.6–3.8), patch r 1.5–1.6 for 2–2.5 s (was r3–3.5, 3–3.5 s), ≤ 4 patches (was 3), trail every 5 m r1 (was 3 m r1.6), eruption 24 |
| glacierLances 빙하 창 | rapid × direction | 3 (was 0) | 0.42 → 0.40 | lances 0.05–0.06 rad apart (was 0.14), pierce 3 / 3 / 4 |
| arcLash 뇌격 사슬 | **tap** × direction (was rapid) | 12 → 13 | 1.2 → 1.1 | dmg 36 → 40 (was 10 → 11), jumps 6 → 8 |
| crystalConductor 결정 전도체 | rapid × direction | 3 (was 0) | unchanged | — |
| prismRay / sanctumPrisms | channel | 11 → 13 / 13 per s (was 16–18 / 20–22) | — | — |
| umbralField / voidVeil | channel | 9 → 10 / 11 → 12 per s (was 12–14 / 15–17) | — | — |
| solarFocus / blazingBile / rainbowLens | channel | 13–15 / 12–14 / 12–14 per s (was 18–20 / 16–18 / 16–18) | — | — |

**For the VFX agent — FxEntity / event contract.** No fx kind, beh, field layout or event kind changed. Only sizes and
cadence: `fireball` fx radius 1.5–1.7 and `burst fireballExplosion` r1.5–1.7 at up to ~2.2 casts/s (was r2.5–3 every
~1 s); `fireballGreat` / `burst fireballGreat` r3.5; `fireRing` outer radius = the Great Orb radius (3.5; was a fixed
5 m — the one behaviour fix, so the ring sits on the blast edge); `emberPool` r2, 2 s. hellfire: `fireball` (beh
`hellfireOrb`) radius 2–2.2 at ~1.7 casts/s, `burst hellfireImpact` r2–2.2, `hellfirePit` r1.5–1.6 life 2–2.5 s (≤ 4
alive), `burst hellfireTrail` r1 every 5 m of flight (Lv2+), `burst hellfireErupt` r = patch r. frostLances: one
`frostLance` per cast (+ passive extras 0.05 rad apart). chainLightning / arcLash: their `chain` events now come about
once per 1.1–1.2 s per held slot (was every 0.45–0.55 s), each with more damage behind it.

**For the UI agent.** Rapid is no longer free: `SpellSlotView.manaCost` > 0 for rapid slots (fireball 4, frostLances 3,
hellfire 5, glacierLances 3, crystalConductor 3); card / tooltip text that says "0 mana" / "마나 없이" / "공짜" for rapid is
wrong now. 재의 순례자 starts with a rapid spell, 폭풍 방랑자 with a tap. `CardPreview.losesRapid` is true only when the
fusion leaves the build with no rapid-input spell; it is information, not a warning (suggested wording: "이 융합 후에는
연사형 마법이 없습니다"). `offer.ts` still calls the 2-argument `fuseLosesRapid` (per-card rule: the card consumes a
rapid parent and the result is not rapid). Mana income has no hit / kill part any more (tooltips about mana recovery
should say: 기본 회복 · 각인 · 원소 반응).

**Measurement counters** (RunStats, optional, counters only): `manaIn` {regen, passive, hit, kill, reaction, other},
`manaSpent`, `damageReaction`, `damageDot`; `Hooks.onHit` probe (tools only, empty in the game). Tool:
`npx tsx tools/sim/combatV3.ts [--seeds a,b] [--minutes 8] [--policies mono-fire,mixed-fire,…]`.


### 9.6 Combat v3 Stages B + C: reactions that detonate crowds, wards, pre-primed enemies (2026-12-12)

**Reactions consume and re-prime.** Every reaction removes the status it used (Freeze → the usual freeze immunity),
so the same enemy can be primed and detonated again; per-target reaction ICD is 0.5 s for all (evaporate 0). Global
caps are unchanged (64 reactions per step, 40 `reaction` events per kind per second, depth ≤ 2).

**Crowd detonation — ONE event per reaction.** The burst reactions (`crowd: true` in `REACTIONS`: shatter,
toxicDetonation, conductiveSurge, flashFreeze, steamBurst, purgingFlare, gravitySlam, overload, mudRoot, refraction,
curseDischarge) also detonate every other alive enemy within the reaction radius that carries the same status (at most
24, each consumed). The group still emits exactly one `{ t: 'reaction' }` event, centred on the struck enemy, with the
**new optional field `count`** = enemies the reaction affected (struck + detonated crowd + burst/chain/spread targets).
VFX should scale the burst with `count` (1 = a single pop, 8+ = a pack going off). Chain-like reactions keep pushing
a `chain` event with the points (`conductiveSurge`, `iceShards`, and new kinds **`refraction`** (light beams from the
struck enemy) and **`curseDischarge`** (lightning arcs + the curse jumping on)).

**New reactions** (event `reaction.kind`, VFX + i18n `reaction.<id>`):

| id | status × element | effect | look |
|---|---|---|---|
| `mudRoot` | Wet × Earth | the wet ground turns to mud: the wet crowd in 3.5 m is rooted 1.6 s (elite 0.8, boss 0) and slowed 40 %, and takes 1.0 × the hit; consumes Wet | brown mud splash on the ground, y = feet |
| `refraction` | Chill 2+ / Freeze × Light | light refracts through the ice into up to 5 (+ crowd) enemies in 5 m: 1.2 × the hit (+20 % per detonated crowd enemy) and Dazzle 1.5 s; consumes Chill / Freeze | prism flash + `chain` kind `refraction` beams |
| `curseDischarge` | Curse × Lightning | the curse discharges: 40 + 1.4 × the hit to the struck enemy and the cursed crowd in 4 m (+ Shock), and the curse jumps to up to 4 uncursed neighbours; consumes Curse | dark-violet lightning burst + `chain` kind `curseDischarge` |

**Elite wards.** Elites and mini-bosses (not bosses) spawn with an elemental ward (`EnemyStore.ward?: Uint8Array`,
0 = none / broken, else `REACTIONS` index + 1 — `REACTIONS[ward − 1].id` names the ONE reaction that breaks it; only
reactions the run's element pool can make). While warded the elite takes × 0.5 damage (was 0.35 in the first cut); the
matching reaction breaks the ward at once; otherwise it erodes after 0.4 × max HP of (reduced) damage (was 0.5). A break emits `{ t: 'reaction', kind:
'wardBreak', count: 1 }` at the elite, stuns it 0.8 s and deals a 30-damage flash. Suggested look: a shell tinted with
the colours of the reaction's two elements, with the reaction's icon over the elite; shatter on `wardBreak`.

**Pre-primed enemies (innate status).** From 0:40, 18 % of normal (non-elite) enemies arrive with an innate status and
re-gain it 2.5 s after a reaction consumed it: `EnemyStore.innate?: Uint8Array` 0 none · 1 wet (흠뻑 젖은) · 2 burn
(불붙은, 1 dps) · 3 frost (서리 덮인: Chill 2). The status columns (`wet`, `burn`, `chill`) show the status itself as
usual; `innate` is for a persistent look (dripping / smouldering / frosted shell) that stays while the status is
momentarily consumed. Rain now keeps everything near the player wet without gaps (Wet 6.5 s every 6 s).

**Heavy hits.** `SpellSlotView.heavy?: boolean` — the spell's hits can be heavy, i.e. trigger 파쇄 on a Frozen enemy
(earth spells, and spells whose behaviour code makes heavy hits: `HEAVY_KINDS` in `src/data/spells/scaling.ts`,
generated; helper `spellMakesHeavy(id)` in `src/data/spells`). Use it to predict 파쇄 on the HUD.

**Stat rows.** New spell row `dmgPerCast` (kind `damage`): `dmg × count` (or `× bolts`) for spells whose damage is per
projectile and whose count changes with level. Suggested label: "시전당 총 피해".

**Status numbers (glossary).** Wet: slow 25 % (was 10 %), 6 s (was 4). Chill: 12 % slow per stack (was 8 %), elite
cap 40 % (was 30 %). Shock: micro-stun 0.35 s (was 0.15), elite 0.15 s (was 0.08), every 1.5 s at most (was 1.0).
Stagger: 0.7 s (was 0.4), elite 0.35 s (was 0.2). Curse: damage taken + 2 × the spell's value (base curse +30 %, was
+15 %), boss cap +15 % (was +10 %); the +50 % vulnerability cap is unchanged.

**Reaction power — one formula** (`REACTION_SCALE` in `src/data/reactions.ts`, 2026-12-12 second pass): every burst /
crowd reaction deals `(base × L + frac × H) × (1 + reaction potency)` with `L = 1 + 0.12 × (player level − 1)` and
`H = max(triggering hit, priming hit)` — the priming hit is the last player-spell hit that put a status on that enemy,
used once by the reaction that consumes it. So a build that spreads its level-ups still gets strong reactions. Each
reaction's own `base` / `frac` are its `REACTION_PARAMS` (shatter, flashFreeze, mudRoot and refraction gained a `base`).
UI may show it as e.g. "반응 위력: 기본 × (1 + 레벨당 12 %) + 두 마법 중 강한 쪽 피해 × 비율".

**Rain double strike** (`WEATHER.rain.lightningDouble` 0.15, was data only): in rain a lightning spell hit has a 15 %
chance to strike the same enemy again (one more ordinary `hit` event; the second strike never doubles). **Dimensional
rift card hint:** the `dark` hint (`env.dimensionalRift.boostsDark`) is no longer shown — nothing in the rift boosts
dark; only the gravity hint remains (the ko.ts key is now unused).

**Wind resonance collision** (`RESONANCE.wind.collision` 0.2, was data only): with wind resonance a wind hit that knocks
an enemy back slams it into up to 2 enemies just behind it; they and it take 20 % of the hit (40 % boosted). No new
event (ordinary `hit` events).


### 9.7 Reaction ownership and the HUD readiness call (2026-12-12)

Rule (docs/game/combat-v3-mana-reactions.md §2.9): a spell never detonates a status only it applied. **New optional
`SimApi.reactionReady?(slot, reaction, enemy): boolean`** — `slot` = spell slot index, `reaction` = REACTIONS index
(src/data/reactions.ts order), `enemy` = enemy store index. True when a hit from that slot's spell would fire that
reaction on that enemy right now: element (or heavy: `spellMakesHeavy`), the status present, the ownership rule, the
spell's exclusions and the per-target ICD (`rIcd`). It ignores only the per-step cap and hit depth. Replace the HUD's
own status + `rIcd` reading (`readyOn` in src/ui/reactionInfo.ts) with this call so the cue never shows a reaction
the rule blocks. No new events; ownership is not drawn (statuses look the same whoever applied them).

### 9.8 Evolved and fused spells are single forms — no levels (2026-12-12)

User decision "진화융합은 레벨없이": every tier ≥ 1 spell (10 evolutions, 45 fusions) is ONE complete form carrying every
behaviour its old Lv1–3 rows unlocked. Base spells keep Lv1–5; evolution / fusion conditions are unchanged. What the UI /
HUD sees:

- `SpellDef.maxLevel` = 1 and `levels.length` = 1 for tier ≥ 1. `SpellSlotView.level` = `maxLevel` = 1 for those slots
  (`mastered` stays false — mastery is a base-spell state). **Slot level pips:** draw none (or one "complete form" mark)
  for `tier ≥ 1`; do not draw 1/1 pips. Base spells unchanged.
- `SpellDef.levelLines[0]` of a tier ≥ 1 spell lists ALL of `spell.<id>.lv1`, `.lv2`, `.lv3` (the parts of the one form).
  Show them as the form's feature lines (no "Lv2:" / "Lv3:" labels).
- Offers: no `spellLevel` card is ever made for a tier ≥ 1 spell (it is at max level the moment it appears). An evolve
  card has `fromLevel` = the consumed base spell's level (5) and `toLevel` = 1; its `stat.cooldown` / `stat.damage` lines
  compare the form with the consumed spell (as before). A fuse card has `fromLevel` 0, `toLevel` 1. Neither shows a level
  arrow — show "→ 완성형" (or the form's name) instead of "Lv → Lv".
- `spellLevelTable(id)` returns ONE row for tier ≥ 1 (`maxLevel` 1). The evolve / fuse card should not render a level
  table: show the form's stats from `previewCard(card).after` next to `previewCard(card).consumed` (the spells it
  removes, at their current levels) — "what you give up → what you get".
- `RunRecord` / codex: unchanged shape. Saves store only discovery flags and mastered ids (no spell levels), so old data
  loads as is; a dev `grantSpell(id, 3)` of an evolved / fused spell clamps to 1.
- i18n: the `spell.<id>.lv2 / lv3` keys stay in use (as feature lines); nothing to delete.

---

**Mana of the single forms (2026-12-12, second pass).** An evolved / fused form pays the LAST entry of its authored
mana list (the complete form's cost); `CAST_PROFILES[id].mana` for tier ≥ 1 is now that one value (it used to be the
3-entry draft list, of which the sim read only the first, cheapest entry).

### 9.9 Growth options and fuse slot indices (2026-12-12)

- `SimApi.growthOptions?(): GrowthOption[]` — one entry per owned slot, in slot order:
  `{ slot, spellId, evolve?: spellId, fuse?: { partnerSlot, result }[], blocked?: 'banished' | 'elementPool' }`.
  It is computed from `masteryCandidates` — the very list the level-up (mastery guarantee + 35 % roll), and crucible
  offers draw from — so it already applies mastery (base Lv5), "result not owned yet", banish and the run's
  element pool. A fusion is listed on BOTH parents' entries. `blocked` marks a slot whose recipe option exists but is
  filtered (the result card is banished, or one of its elements is outside the pool); the option itself is then absent.
  Read-only, no RNG. A crucible offer shows exactly these options; a level-up offer shows a subset (the roll).
- Why the HUD saw "mastered tidalWave + chainLightning, no greatTsunami / stormDeluge": the run's 7-element pool lacked
  water (or lightning). In normal play a base spell outside the pool cannot be obtained (level-up and altar cards are
  pool-filtered; an altar outside the pool falls back to the resonant element), so this only arises with dev-granted
  spells — not an offer bug. The HUD should show "진화 가능 / 융합 가능" from `growthOptions()` instead of the recipes.
- `spellChange` (evolve / fuse) carries `slot` = the slot index the result now occupies; fuse also `removedSlot` = the
  second parent's slot index BEFORE the fuse — that slot is removed and every later slot shifts down by one (so `slot`
  is already the post-shift index).

### 9.10 Sustained damage per second row, per-cast fix for blades (2026-12-12)

- New spell stat row **`dpsSustained`** (kind `damage`, unit damage / s) in `spellStats` / `spellLevelTable` and so in
  `previewCard` (`.after` and every `.consumed`). One formula for every cell:
  `dpsSustained = DPS_REF[id][level − 1] × (live damage multiplier of the loadout ÷ the spell's own power)`.
  `DPS_REF` (`src/data/spells/dpsRef.ts`) is GENERATED OFFLINE by `tools/sim/writeDpsRef.ts` from the balance harness
  (`tools/sim/spellTable.ts`) — it is never simulated at runtime. Assumption, stated once: the spell ALONE, used as a
  player uses it (rapid / tap whenever ready, channel held, sustained re-cast when ready), on the real mana budget (start
  full, regen only), for 45 s against a constantly refilled pack of 10 minute-5 enemies (toughened so the pack never
  runs out), kiting; median of 3 seeds; reactions with its own statuses never fire. It therefore already contains the
  cadence (cooldown, cast time, effect duration), mana limits, how many enemies the shape reaches and its DoTs — so a
  0.46 s rapid parent and a 2 s fusion compare honestly. `base` = the reference value, `value` = with passives / relics /
  element bonus / world phase; `mods` as for `dmg`.
- Omitted for forms tagged `control` and for a spell without a reference (the card should then fall back).
- Suggested label "초당 피해" (i18n key `statRow.dpsSustained` — not added by the sim side). For a fuse card compare the
  result's `dpsSustained` with the two parents' values ADDED (they were cast together on one mana bar, so the sum
  slightly flatters the parents — the honest direction for a "fusion is stronger" claim).
- `dmgPerCast` for galeBlades / eyeOfStorm was `dmg × count`, but those blades deal `dmg × count / 3` per hit (count =
  visible blades): the row now uses `/ 3`. That is why 백색 폭풍's card showed ▼ against 바람 칼날's "283": the parent row
  was 3× too high. Per-cast damage still mixes per-hit (blades, beams) with per-cast (bursts); prefer `dpsSustained`.

### 9.11 § playtest dev hooks (2026-12-12)

Used only by the F2 playtest panel (`src/ui/playtest/`, loaded behind the literal `__DEV_TOOLS__`, so absent from the
release bundle). Every hook is inert in a normal run: the flags / tables below are absent unless the panel sets them.
- `SimCtx.dev` gains `infiniteMana` (mana set to max at the start of each `updateSpells`; `stats.manaSpent` still
  counts what casts pay), `noCooldown` (a slot's cooldown is clamped to `DEV_MIN_COOLDOWN` 0.12 s while it ticks;
  sustained effects still wait for their effect to end), `dmgMul[id]` (× in `hitEnemy` next to `pw`, same gate: the
  spell's own hits and DoTs, not reaction / world hits) and `manaMul[id]` (× in `manaCostOf` / `channelDrain`, so the
  HUD's slot cost follows; the stat preview's `manaValue` does not).
- `SimApi.dev` (all new members optional): `setSlot(slot, id, level)` (spells/index.ts `devSetSlot`: put a spell at a
  slot position, swapping if it is owned elsewhere; past the end appends — slots stay dense; bypasses every offer
  rule; emits `spellChange 'new'` / `'level'` / `'master'`), `clearSlot(slot)` (= removeSpell; later slots shift down),
  `setNoSpawn(v)` (runtime `&nospawn=1`), `setInfiniteMana`, `setNoCooldown`, `setSpellMul(id, dmg, mana)` /
  `clearSpellMuls()`, `refill()`, `grantPassive(id)` (mods.grantPassive), `offerGrowth(resultId)` (offers.ts
  `devOpenGrowthOffer` opens a crucible-style offer holding the one evolve / fuse / legendary card masteryCandidates
  builds, then `chooseOffer` applies it — the normal `spellChange 'evolve' | 'fuse'` events and moment follow) and
  `dismissBoss()` (boss.ts `devDismissBoss`: the boss leaves without a kill / victory / runEnd, hostile fx are cleared,
  it can be summoned again). `spawnEnemy` opts gain `ward` (REACTIONS index + 1, 0 = none) and `innate` (0–3); absent
  = the normal rolls. `triggerBoss(x, z)` centres the fight at (x, z) instead of the core (`startBoss(ctx, at)`).
- 마법 전시장 (`?scene=gallery`, `src/ui/gallery/`, 2026-12-13): `SimApi.dev.setDummies(v)` (`SimCtx.dev.dummies`:
  in `updateEnemyAI` non-boss, non-allied enemies want zero velocity and cancel any wind-up — no chase, no attack, no
  contact damage; knockback / pull / airborne still move them) and `setUndying(v)` (`SimCtx.dev.undying`: `killEnemy`
  restores max HP instead of killing — except `noDrop` (dev `killAll`) and falls — so no kill event / drop / death
  effect). `clearField()` removes every spell-owned effect and every dynamic world object (puddles, ice sheets,
  clouds, burning ground) with its visual; static objects and POI effects stay — the gallery calls it before each
  fresh pack so leftovers of an earlier demo cannot react. All optional and unused in a normal run. Read-only VFX query for the gallery: `VfxSystem.visualOf(t, kind)`
  ('bespoke' | 'fallback' | 'none' for an fx kind or a burst / chain / reaction event kind) and
  `fallbackDrawsNothing(kind)` (src/vfx/spells/fallback.ts).

### 9.12 World laws (2026-12-12)

A completed seal opens an offer of three `worldLaw` cards (`OfferCard.kind === 'worldLaw'`, `id` = a key of
`WORLD_LAWS` in `src/data/worldLaws.ts`, `elements` = the law's element, `lines` = `law.<id>.d` and
`law.interval|n=<seconds>`). The offer cannot be skipped, rerolled or banished; an owned law never returns. Picking
one pushes it to `SimApi.worldLaws` (read-only, in pick order) and emits `announce` with key `announce.worldLaw`
and `params.law = <id>` (the i18n layer resolves `law` to `law.<id>`).

Events a law emits (presentation may give them their own look; today they fall through to the generic handlers):

| law | event | notes |
|---|---|---|
| `collapse`, `eclipse`, `feather` | `burst` with `kind` = the law id | at the dead / landing enemy, radius 4 / 4 / 2.5 m, `power` 0.7 |
| `updraft` | `burst` `kind: 'updraft'` | radius 3 m around the nearest enemy within 20 m |
| `echo` | `chain` `kind: 'echo'` | two points: the reaction position → the newly shocked enemy |
| `tempest` | the weather mana-bolt events | same strike as the mana-storm weather |
| `conductive`, `permafrost`, `wildfire`, `spores` | `env` events of the object they spawn | puddle / frozen puddle / burning ground / poison cloud |

Statuses a law applies have no owning spell (shared), so any spell may detonate them. Each law has one battlefield-wide
timer (`interval`), so a crowd dying in one frame triggers it once.

## 10. Discrepancies found (fragment vs code — the code is documented above)

1. **W3 §3 status events**: `slow` is listed but `applyStatus('slow')` never emits a status event (also `stun` never emits).
2. **W3 §1 chainLightning**: chain kinds list only `chainLightning`; the Lv5 Sky Bolt also emits a `chain` kind `skyBolt`, and the Lv4 echo emits a vertical `chainLightning` chain (power 0.7). `chainEcho` is an invisible power-0 entity.
3. **W3 §1 umbralField / hellfire**: `umbralField` phase 2 + data[0] collapse flash, and `hellfireMeteor` phase 1, are set on the step the entity is removed → never observable; use bursts `umbralCollapse` / `hellfireImpact`.
4. **W3 §1 emSingularity**: undocumented phase 4 (0.35 s fade after discharge / magnetar end).
5. **W3 §0 "phase stays 0 unless stated"**: miasmaCloud/Mini, umbralField, hellfirePit, fireWall, stormCloud, absoluteZeroNova, coldAura, infernoTornado, stormDeluge, emSingularity spawn with phase 1.
6. **W3 §2 puddles**: the `puddle` FxEntity exists only for dynamic (spell) puddles; static world puddles have none. Consumed static objects (crystal 20 s, steamed puddle 20 s, spore pod 30 s, burnt brush) have no state channel; `crystalShatter` creates invisible dynamic rubble.
7. **W3 §5**: `env rubbleSpawn` is listed but `spawnRubble` is never called (never emitted).
8. **W3 §3 statues**: no public channel distinguishes Ice Statues from ordinary Frozen; thermalShock marks and hellfire Heat are also not exposed.
9. **W2 §2**: telegraphs and their follow-ups (`enemyBolt`, `enemyBeam`, …) have `elements = []`; "element dark/lightning" reaches only `playerHit.element`.
10. **W2 §6**: `flags & EF.Shielded` (bulwark front) and `EF.Falling` are internal — EnemyStore exposes no flags.
11. ~~boss `riftSummon` y = 0~~ — FIXED by the sim lead (now ground height).
12. ~~`chilled` = 0.15~~ — FIXED: `chilled` is 1 while chilled.
13. ~~purgingFlare heal without event~~ — FIXED: it now goes through `healPlayer` (emits `playerHeal`).
14. **Fragments omit** `announce.weatherShiftWarning` / `announce.weatherShift` (environment.ts).
15. **W4 rule list** omits `burnDuration`, `longChill`, `longShock` (present in relic data).
16. ~~Magnetar deletes any hostile fx~~ — FIXED: only `enemyBolt` projectiles are absorbed.
17. **i18n (`ko.ts`, owned by the UI team — not changed by the sim)**: reaction keys use old ids (electrocute, toxicBlast, purgeBurst, slam, thermalShock) — missing toxicDetonation, conductiveSurge, purgingFlare, gravitySlam, overload, crystalConduct, thermalCrack, crushingSpire, windChill, corrosiveSpread, blight, magnetize, barrierBreak; missing status.grounded/crush/tenacity; missing announce.sealInsight/wardRemoved/tabletLore/victory; `announce.bossPhase` text uses `{n}` but the sim sends `{phase}`.
