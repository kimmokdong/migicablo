# ARCANE ASCENSION — Spell Database

> Owner: Spell & Fusion Systems Design. Binding parent: `GAME_DESIGN.md` §5–6. Companion: `ELEMENTAL_INTERACTIONS.md`
> (status rules, reactions, world reactions, weather, resonance). VFX layer vocabulary: `ART_DIRECTION.md` §3–4.
> Sim contract: `src/sim/api.ts` (every persistent effect is an `FxEntity`; one-shot effects are `burst` / `chain` /
> `hit` / `reaction` / `env` events). Player-facing names are Korean and quoted verbatim; the document is English.
> All numbers are **starting values for simulation** (headless sim + Spell Lab), not tuned truths.

> **2026-12-11 — casting model v2:** read §0.6 first. It reclassifies every spell on an input model × aim grid and
> overrides the cast behaviour written in §1–§4 (notably §2's "every tier replaces the attack mechanic").

Contents: §0 conventions and balance model · §1 base spells (10) · §2 evolutions (10 × Tier II + Apex) ·
§3 fusions (45) · §4 legendary fusions (8) · §5 passives (15) · §6 relics (30) · §7 balance rationale.

---

## 0. Conventions and balance model

### 0.1 Geometry primitives (the only hit shapes the sim needs)
Every effect in this document resolves to one of these against the enemy spatial hash (cell 4 m). No per-particle gameplay.

| Primitive | Definition | Used for |
|---|---|---|
| `circle(c, r)` | point-in-disc on the XZ plane, enemy radius added | blasts, zones, novas |
| `capsule(a, b, w)` | distance to segment ≤ w/2 + enemy radius | beams, lances, walls, tethers, trails |
| `sector(c, dir, angle, r)` | cone | breaths, waves, gusts |
| `annulus(c, r0, r1)` (optionally sector-clipped) | ring | expanding waves, coronas, ring walls |
| `zone` | persistent `circle`/`capsule`/`annulus` with a tick period (never faster than 0.1 s, default 0.25–0.5 s) | clouds, fields, pools |
| `chain` | ordered list of enemy ids, nearest-unvisited search with max jump distance | lightning, contagion |
| `tether(a, b)` | a `capsule` whose endpoints are entity/enemy ids, re-evaluated per tick | links, fences |
| `vectorField` | a direction + speed applied to enemies inside a zone (pull, push, drift, spin) | gravity, wind, currents |
| `obstacle(circle/capsule)` | temporary nav-blocker registered in the enemy steering grid (not the navmesh) | pillars, walls, mounds |

Height rule: enemies have `y` (feet) and a `floating` flag. **Ground-only** effects (marked `[G]`) deal 50% to
floating enemies and apply no ground status (slow, root, trail) to them unless the enemy is **Grounded** (see
`ELEMENTAL_INTERACTIONS.md` §1). Airborne ground enemies count as floating while airborne. Effects not marked `[G]`
hit everything at full value.

### 0.2 Stat conventions
- **Level Damage Multiplier (LDM)** for base spells: Lv1 1.00 · Lv2 1.10 · Lv3 1.22 · Lv4 1.36 · Lv5 1.50. Damage values
  in the base tables are **Lv1 values**; multiply by LDM unless a row states an absolute number. LDM is never the
  *only* change of a level.
- **Fusion Level Damage Multiplier (FLDM)**: F1 1.00 · F2 1.25 · F3 1.50 (same rule).
- Evolution numbers are absolute per tier level.
- Passive modifiers: *Area* multiplies every radius/length/width marked as size (not ranges of targeting);
  *Cast speed* divides cooldowns; *Duration* multiplies lifetimes of zones/fields/summons/statuses applied;
  *Count* adds to fields marked `[+N]`.
- Crit: 5% base chance, ×1.5, direct hits only (never DoT or reaction). Relics/passives may change this.
- Damage split for fusions: every damage instance of a fused spell is split into two parts by the stated ratio;
  each part is multiplied by its own element's weakness (×1.25) / resistance (×0.75) and then summed into one `hit`
  event (`element` = the dominant part; flags `Weak`/`Resist` set if either part triggered).
- Status application from fusions: both elements' statuses are applied unless the spell says otherwise.
- **Vulnerability bucket**: Curse, Crush, Exposed, Submerged and similar "+X% damage taken" effects add together and
  cap at **+50%** (bosses +30%).

### 0.3 Targeting rules (shared vocabulary)
| Rule | Definition |
|---|---|
| **Nearest** | nearest living enemy within range |
| **Strongest** | highest current HP+shield within range; elites/mini-bosses always before normals; ties → nearest |
| **Densest(r)** | among the 24 nearest enemies, the one with the most enemies within r of it (re-evaluated every 0.25 s, cached per spell); fallback Nearest |
| **Best line(L, w)** | of 8 candidate directions from the player (plus the aim direction), the one whose `capsule(L, w)` contains the most enemies |
| **Aim** | `player.aimX/Z` — direction to Nearest within 16 m, else last move direction |
| **Self** | centred on the player |

### 0.4 Benchmark assumptions (what "DPS" means in this document)
These are **design-time assumptions** until `ENEMY_DATABASE.md` fixes real values; the headless sim must re-derive them.

- Reference common-enemy HP: `H(t) = 20 × (1 + 0.10·t + 0.006·t²) × (1 + 0.10·Instability)` (t in minutes):
  0:00 → 20 · 5:00 → 33 · 10:00 → 52 · 15:00 → 77 (+Inst 2 → 92) · 20:00 → 108 (+Inst 3 → 140).
- Reference elite: 14 × H(t) (≈ 460 at 4:00 first elites, ≈ 1,600 at 18:00).
- **Dense pack** = 30 enemies in a 10 m-radius disc (density ≈ 0.10 /m²). Expected targets inside a circle of radius
  r centred on an enemy: `1 + 0.10·π·r²`. Real hordes in motion are lumpier; the sim measures actual numbers.
- **Pack DPS** = total damage per second dealt to that pack (all targets). **Single DPS** = damage per second to one
  elite standing inside a sparse group (no help from other targets except where stated).
- Checkpoints: Lv1 ≈ 0:30–2:00, Lv3 ≈ 4:00–6:00, Lv5 ≈ 7:00–9:00.

**Base spell targets** (each spell sits inside the band according to its role; setup spells sit low and are paid by the
reactions/vulnerability they enable):

| Checkpoint | Pack DPS band | Single DPS band |
|---|---|---|
| Lv1 | 40–80 | 6–30 |
| Lv3 | 100–170 | 12–50 |
| Lv5 | 230–330 | 18–100 |

One **power unit (PU)** ≈ a typical Lv5 base spell (≈ 280 pack / 70 single). Growth targets in PU:

| Stage | PU | Picks to reach (from the previous stage) |
|---|---|---|
| Base Lv5 | 1.0 | 5 (new + 4 levels) |
| Evolution II‑1 / II‑2 / II‑3 | 1.4 / 1.7 / 2.0 | 1 / 1 / 1 |
| Apex III (≥ 2 Seals, from II‑3) | 3.0 | 1 |
| Fusion F1 / F2 / F3 | 2.0 / 2.5 / 3.0 (≈ 1.0 / 1.25 / 1.5 × sum of both parents) | 1 / 1 / 1 |
| Legendary | 5.0–5.5 | 1 (consumes F3 + third spell) |

### 0.5 FxEntity usage
Each spell lists its `kind` keys. Unless stated: `phase` 0 = travel/charge, 1 = active, 2 = collapse/expire;
`radius`/`length` always equal the gameplay hit volume; `power` drives the fade-in/out envelope; `level` is the base
level (1–5), tier-relative level (1–3) for evolutions/fusions; `tier` per `api.ts`. `data` layouts are given where a
spell needs extra values.

### 0.6 Casting model v2 — input model × aim grid (user decisions 2026-12-11)

> **Binding.** Parent: the "CASTING MODEL v2" box at the top of `GAME_DESIGN.md`. This section **overrides** the cast
> behaviour, cooldown and targeting written in §1–§4 below wherever they disagree; §1–§4 were authored for the auto-cast
> game and are kept for their mechanics, statuses, level ideas and VFX notes. **Nothing in this section is implemented
> yet** (the build still runs `src/data/spells/cast.ts`: 4 prototype spells + the generic profile). Numbers are drafts.

> **Combat v3 second pass (2026-12-12).** Base rows retuned so every base spell's Lv5 sits in 0.75–1.3× of the base
> median on the harness verdict (chainLightning ≈ 1.45×: its excess is Shock control and reaction-partner value, its own
> damage is at the median). Lv1 → Lv5 damage: 화염구 17→28 · 해일 41.5→63 · 서리 창 9.5→16.5 · 연쇄 번개 11→17.5 (chains 3→5)
> · 독안개 poison stack cap 24→44 · 바람 칼날 109.5→150 per hit, radius 4.5→5 · 대지 송곳 75→125 · 빛줄기 4.5→5.6 per
> tick · 그림자 장막 6→10 per tick · 중력 우물 ×2.4→×3.4 (TUNE). Evolutions re-set to 1.65–1.88× their new Lv5 base,
> fusions to ≥ ≈1.4× the better parent evolution (bands and the per-fusion matrix: `tools/sim/out/spellTable.md`,
> "Power spikes"). Evolved / fused forms now pay their LAST authored mana entry (the complete form's cost; before, the
> Lv1 entry). Every spell has a `dpsSustained` stat row (measured reference DPS, FX_CONTRACT §9.10).

> **Third pass (2026-12-12).** 대지 송곳 mana 28→32 → **16→20** per cast and cooldown 0.9→0.8 s → **1.3→1.2 s** (held, it
> drained ~35 mana / s and starved the starter: fire + earth died at 2.4 min); 지각 변동 mana 40 → **24**, cooldown 0.95 →
> **1.3 s**. Fusions: the lightning column (폭풍우 · 전자기 특이점 · 플라스마 구체 · 결정 도체 · 뇌전 원반 · 섬광 레일 · 뇌조 까마귀 ·
> 독류 · 지전류) lifted ≈ +15–40 % into "≥ 1.4 × the better evolution"; 일식 −30 % (spread); cadence, not damage, limited
> 서리독 활강체 (cd 3 → 2.5), 유성 낙하 (cd 6 → 4.5), 무덤의 손아귀 (cooldown 2.5 → 1.8, hands 14 → 20), 균사 군락 (seeds 3 → 5).

> **Fourth pass (2026-12-12) — offers and the boss.** Offers (`src/sim/offers.ts`): a base spell's level-up card weighs
> **×2** (`weightFuseParent`) while an owned base spell it fuses with exists and either of the two is Lv3+ (stacks with the
> ×1.5 fuse-partner weight); when a fusion and an evolution become eligible at the same level-up, **both** cards are
> guaranteed in that offer (before: one card of the two). Fusion conditions are unchanged. Boss (`CALAMITY`, old values in
> comments): adds per summon 5 / 8 / 11 → **5 / 6 / 7**, add damage **×0.5**, phase-3 ring **4 gaps**, all pattern damage
> **×0.7**, max HP **×1.2**, enrage after **120 s** (was 240; 순례 ×2 = 240 s) at **+150 % speed / +300 % damage per
> minute** (was +50 % / +60 %) — the fight is a damage check: a build that cannot kill it in about two minutes loses to
> the clock. Measured with `tools/sim/combatV3.ts --cal key=value;…` (any CALAMITY / DIRECTOR field).

> **Fifth pass (2026-12-12) — every spell reaches the boss.** The Calamity hovers (family `calamity` is floating), so
> every ground trigger / pool / trail that skipped floating enemies skipped the one boss of the game. `hovers(e, i)`
> (`src/sim/enemyStore.ts`) = floating and not the boss; ground-only damage no longer takes the floating penalty on the
> boss either. Fixed with it: 증기 간헐천 (a rune is also planted under an aimed elite / boss), 얼음 혜성 (the far point of
> the orbit sits on the aimed pack instead of always 14 m), 맹독 응축핵 (the boss was skipped by the whole condenser, not
> only its pull; the core now slams a boss inside it), 무덤의 손아귀 (only the hand that rose at the boss holds it).
> Single-target floors for forms that did next to nothing to one large target (boss / elite only, values in the data):
> 대해일 `crash` 4, 유성 낙하 `crush` 5, 물기둥 회오리 `grind` 6, 맹화 독액 `bigIgn` 9, 역병 노예 `rot` 12, 심연의 문
> `bigCurrent` 0.3. `tests/bossDummy.test.ts`: every spell must damage the real boss (pinned, patterns off) within 10 s;
> `npx tsx tools/sim/spellTable.ts --single` prints the single-target column (dps, per mana, with / without adds).

**Axes.** Every spell sits in exactly one cell.

> **Combat v3 Stages B + C (2026-12-12).** `arcLash` 뇌격 사슬 dmg 36/38/40 → **30/31/32** (it dealt 90 % of mono
> lightning's damage at twice the kills per mana of the other mono builds). Each spell now says whether its hits are
> **heavy** (→ 파쇄 on Frozen): earth spells and the behaviours in `HEAVY_KINDS` (`src/data/spells/scaling.ts`,
> generated: arcLash, chainLightning, crystalGlacier, emSingularity, gravityWell, hellfire, magmaEruption, meteorFall,
> mudGolem, sanctuaryMonolith, singularity, sinkhole, stoneSpires, tectonicShift, telluricSurge, thermalShock,
> whiteout). Spells with a per-projectile `dmg` and a level-dependent `count` / `bolts` get a stat row `dmgPerCast`.
> Survival pass (fire character): `fireball` dmg 15/17/19/21/23 → **19/21/23/25/27**, blast r 1.5/1.5/1.6/1.6/1.7 →
> **1.8/1.8/1.9/1.9/2.0** (reticle aoe 1.5 → 1.8); `hellfire` dmg 30/33/36 → **34/37/40**, r 2/2.1/2.2 → **2.2/2.3/2.4**.
> Measured balance table (no tuning from it yet): `tools/sim/out/spellTable.md` (`npx tsx tools/sim/spellTable.ts`).


| Input model | Player input | Limiter | Level-ups raise |
|---|---|---|---|
| **연사** rapid | hold the button | short cooldown (0.3–0.6 s) + **small mana per cast** (combat v3, 2026-12-12; was 0) | damage, pierce, every-Nth-cast specials (area stays small) |
| **단발** tap | one press per cast | **mana per cast** (cooldown short) | damage, radius, extra behaviour |
| **집중** channel | active while held | **mana per second**, no cooldown | damage, width, reach, drain efficiency |
| **지속** sustained | one press, lasts N s | **mana per cast** | duration, damage, count (blades / strikes / instances) |

| Aim | Meaning | Old cast types it absorbs |
|---|---|---|
| **방향** direction | goes from the player toward the cursor | `aimed`, `cone`, `beam` |
| **지점** point | happens at the cursor's ground point (reticle circle) | `ground` |
| **조준 없음** none | centred on / around the player, cursor irrelevant | `self` |

| Cadence | How often it is pressed | Limiter that sets it |
|---|---|---|
| **수시** | < 1 s | cooldown only (rapid) |
| **자주** | every 1–3 s | mana |
| **가끔** | every 6–12 s | cooldown |

Channels have no cadence of their own (held as long as mana lasts). **All numbers below are placeholders** — costs,
cooldowns and passive values are tuned after the identities are settled (user, 2026-12-11).

`target` (자동 조준) is removed. Mana classes per cast: **0** · **low** ≤ 13 · **mid** 15–24 · **high** ≥ 28; channels are
rated in mana per second (regen 6/s keeps running while channelling).

**Rules.**
1. *Evolution grows inside its cell.* Tier II and Apex keep the base spell's input model, aim and mana class
   (cost ≈ ×1.25 / ×1.5). They add scale and behaviour, never a different way of pressing the button.
2. *Fusion may change cells.* The result's cell is authored per fusion (index below). A fusion that consumes a rapid
   parent and is not itself rapid shows "연사형 소실" on its card (combat v3: information only, and only when no rapid
   spell is left in the build).
3. *Held-button safety* (replaces the auto-cast guards, applies to manual holding too): **a sustained spell's cooldown
   starts when its effect ends**, so it can neither be re-cast while active nor be made permanent by cooldown reduction;
   a channel needs ≈10 mana to start. **Channelling does not block other casts.**
4. *No-aim tax.* 지속 × 조준 없음 spells deal ≈60–70 % of the damage per mana of an aimed spell of the same tier.
5. *No separate starter spell.* A character starts with its element's base spell, whatever its cell (화염구 / 서리 창 /
   연쇄 번개); that spell levels, evolves and fuses normally. `emberBolt` is removed.
6. *Mana economy (drafts).* Regen 6/s. A rapid cast that hits ≥ 1 enemy: +1 mana. A successful reaction: +3 mana (per-
   target ICD as today, ≤ 3 refunds/s). A kill: +0.5 mana (Claude's addition, to confirm). Passive / relic axes: max
   mana, regen, cost. No ultimate.

#### Base spells (10)

| Spell | In the build today | v2 cell | Mana (draft) | What has to change |
|---|---|---|---|---|
| `emberBolt` 불씨 탄 (starter) | rapid, direction, 0 | **removed** | — | No separate starter (rule 5). 재의 순례자 starts with 화염구 |
| `frostLances` 서리 창 | rapid, direction, 0 | 연사 × 방향 | low 3 (combat v3) | one narrow line, pierce 2 → 4 |
| `chainLightning` 연쇄 번개 | rapid, **auto-target**, 0 | **단발 × 방향** (combat v3) | low 9→11 | Aim: the bolt runs along the aim direction to the first enemy in range (≈1 m assist width), then chains as today; cd ≈1.2 s |
| `fireball` 화염구 | tap, direction, 14→18 | **연사 × 방향** (combat v3) | low 4 | small blast r1.5 + Burn, cd 0.5 |
| `tidalWave` 해일 | tap, cone, 13, cd 1.3 s (generic) | 단발 × 방향 | low 13, **cooldown 7 s** (draft) | **Redesign (user):** a long-cooldown launched wave — a wide wall of water travels far along the aim and sweeps enemies away with it (off ledges where possible), leaving puddles in its wake. The one tap spell limited by cooldown, not mana. Levels: width → carry distance → puddles → a second wave → wall height (hits floaters) |
| `stoneSpires` 대지 송곳 | tap, point, 28→32 | 단발 × 지점 | high 28→32 | — |
| `prismRay` 프리즘 광선 | tap, beam sweep, 19 (generic) | **집중 × 방향** | 16/s (draft) | **Redesign:** continuous beam while held; follows the cursor with a turn-rate cap; move ×0.5 while channelling; purge + ×2 vs shields kept. Levels: width → reach → refraction on first hit → twin beam |
| `galeBlades` 바람 칼날 | tap, direction boomerang, 10 (generic) | **지속 × 조준 없음** · 가끔 | 26, 6 s of blades, cd 12 s | **Redesign:** blades whirl around the player for N s — continuous damage and knockback inside the radius. Levels: duration, damage, blade count; Lv3 lift (airborne); Lv5 leaves a cyclone where it ends. The spell that makes "walk into the pack" a play style |
| `miasma` 독안개 | tap at a point, cloud 5 s, 18 (generic) | **지속 × 조준 없음 (trail)** · 가끔 | 18, 5 s of trail, cd ≥ 10 s | **Redesign:** for N s after the cast the player leaves poison cloud along the path walked; the clouds linger and drift with the wind. Moving is the aiming — lure, loop, cut off. A trail is a fuse: fire ignites it segment by segment (`gasExplosion`). Levels: trail width → cloud life → contagion → clouds creep toward enemies → merged clouds |
| `umbralField` 저주의 장 | tap at a point, field 4 s, 21 (generic) | **집중 × 지점** | 12/s | **Redesign:** while held, a dark field stays at the cursor point (follows the cursor with a speed cap); enemies inside are cursed (+damage taken) and drained — the player heals, capped per second. Other slots can be cast while it is held. Levels: radius → slow inside → dark bolts from cursed deaths → drain efficiency → a second smaller field |
| `gravityWell` 중력장 | tap at a point, 2.5 s pull → implode, 24 (generic) | 지속 × 지점 · 가끔 | 24, 3 s, cd 8 s | Long cooldown: each cast is a set-up decision for the other spells (grouping, Grounded, crushing spire) |

Count: 연사 2 · 단발 3 · 집중 2 · 지속 3. Aim: 방향 5 · 지점 3 · 조준 없음 2. Cadence: 수시 2 · 자주 2 (화염구, 대지 송곳) ·
가끔 4 (해일, 바람 칼날, 독안개, 중력장) · channel 2.

| | 방향 | 지점 | 조준 없음 |
|---|---|---|---|
| **연사** | 서리 창 (lines) · 화염구 (small blasts) — combat v3 | | |
| **단발** | 연쇄 번개 (자주, combat v3) · 해일 (가끔) | 대지 송곳 (자주, expensive) | |
| **집중** | 프리즘 광선 | 저주의 장 | |
| **지속** | | 중력장 | 바람 칼날 · 독안개 |

`stoneSpires` 대지 송곳 deliberately stays an aimed point nuke (a self-centred shockwave was proposed and rejected): it
is the base spell that rewards prediction, and gravity → spire, freeze → shatter and the shield bypass depend on it.

#### Evolution lines (10 × Tier II + Apex) against rule 1

"Keeps" = the §2 design already stays in its cell. "Redesign" = §2 moves to another cell and must be re-authored; the
names are kept unless noted.

| Element | Cell (from base) | Tier II | Apex | §2 as written | v2 |
|---|---|---|---|---|---|
| Fire | 단발 × 방향 | 지옥불 | 초신성 | orbs → **meteor pits at a point** → star that devours Burn | **Redesign II:** a heavier fireball flies along the aim, explodes and leaves burning ground with combustion (same button feel as 화염구). Apex: a slow small sun travelling along the aim that grows by devouring Burn, then bursts |
| Water | 단발 × 방향 | 대해일 | 심연의 소용돌이 | crescents → water walls in pincer → **whirlpool orbiting the player** | II keeps. **Redesign Apex:** a giant wave along the aim that curls into a whirlpool at its far end and traps what it carried |
| Ice | 연사 × 방향 | 절대 영도 → rename **빙하 창** (가칭) | 영원한 빙하 | lances → **self-centred novas** → contracting tomb ring | **Redesign both:** still a rapid lance. II: thicker lances that turn frozen enemies into ice statues which shatter into shards. Apex: every Nth cast a glacier lance that leaves a permafrost lane |
| Lightning | 연사 × 방향 | 천둥 폭풍 → rename **뇌격 사슬** (가칭) | 신벌 | chains → **following storm cloud** → mark 6 + net | **Redesign II:** still a rapid chain — more jumps, forks, re-strikes on shocked targets. Apex keeps its idea on the rapid cast: hits mark enemies, every Nth cast fires the lightning net between the marks |
| Poison | 지속 × 조준 없음 (trail) | 역병 포자 | 부패의 정원 | clouds → host clouds that jump on death → corpse-flower turrets | **Redesign on the trail:** II — enemies crossing the trail are seeded; a seeded enemy that dies bursts into a new cloud (the host jump, kept). Apex — corpse-flowers sprout along the trail and lash what comes near |
| Wind | 지속 × 조준 없음 | 폭풍의 눈 | 하늘 가르기 | boomerangs → permanent blade ring → **screen-wide crescent** | II keeps once the base is the whirl (make it N s, not permanent). **Redesign Apex:** the storm grows to screen range and throws crescents outward on a timer while it lasts |
| Earth | 단발 × 지점 | 지각 변동 | 거신의 등뼈 | spire lines → fault lines → ring fortress | Keeps (author both from the aimed point) |
| Light | 집중 × 방향 | 성광의 프리즘 | 창세의 빛 | sweeping beam → **planted prism turrets** → colossal sky-beam | **Redesign II:** the channelled beam passes a prism and splits into three; first hit refracts. Apex keeps as a channelled colossal beam |
| Dark | 집중 × 지점 | 공허의 장막 | 영원한 밤 | fields → **aura around the player** → world-darkening pulse | **Redesign on the held field:** II — the held field blinds enemies inside (they lose their target) and raises shades from those who die in it. Apex — the field grows the longer it is held and pulses executions on low-HP enemies |
| Gravity | 지속 × 지점 | 특이점 | 중력 붕괴 | thrown wells → roaming singularity → screen-wide crunch | Keeps (placed; Apex is a very large placed crunch) |

Keep as written: earth, gravity. Apex only to re-author: water, wind. Re-author Tier II and Apex: fire, ice, lightning,
light, dark, poison.

**Implemented behaviours that land in the wrong cell.** `hellfire` (meteors at a point), `thunderstorm` (cloud following
the player), `absoluteZero` (self nova) exist in code with behaviours and partial VFX. They are not thrown away:
`thunderstorm`'s behaviour is the template for 전격 폭우 as a 지속 × 조준 없음 spell (below); `absoluteZero`'s nova and
`hellfire`'s meteor pits are reuse candidates for fusions in matching cells (e.g. 백색 폭풍, 유성 낙하).

#### Fusion index with cells (45)

Cells are assigned from each fusion's §3 archetype. "R" marks a fusion with a rapid parent (ice or lightning base) — its card carries "연사형 소실" unless the result is rapid. *(Combat v3, 2026-12-12: the rapid parents are now fire (화염구) and ice (서리 창); 연쇄 번개 is a tap. The R marks below are historical.)*

| # | Fusion | Elements | v2 cell | R | Note |
|---|---|---|---|---|---|
| 1 | 지옥불 토네이도 | fire+wind | 지속 × 방향 | | launched along the aim, roams 6–8 s (implemented, generic) |
| 2 | 전격 폭우 | water+lightning | **지속 × 조준 없음** | R | **changed:** rain and lightning strikes over the visible area around the player for N s (the user's example); today it is a placed cloud |
| 3 | 백색 폭풍 | ice+wind | 지속 × 방향 | R | moving front |
| 4 | 역병의 홍수 | water+poison | 지속 × 지점 | | |
| 5 | 용암 분출 | fire+earth | 지속 × 지점 | | |
| 6 | 전자기 특이점 | lightning+gravity | 지속 × 지점 | R | implemented, generic |
| 7 | 수정 빙하 | ice+earth | 지속 × 지점 | R | growing wall |
| 8 | 인공 태양 | light+gravity | 지속 × 조준 없음 | | orbiting bodies |
| 9 | 사건의 지평선 | dark+gravity | 지속 × 지점 | | |
| 10 | 맹독 허리케인 | poison+wind | 지속 × 조준 없음 | | spiral arms around the player |
| 11 | 열충격 | fire+ice | 단발 × 지점 | R | implemented, generic (today direction with a field at the aim point) |
| 12 | 일식 | light+dark | 지속 × 조준 없음 | | breathing annulus |
| 13 | 플라스마 구체 | fire+lightning | 단발 × 방향 | R | |
| 14 | 증기 간헐천 | fire+water | 지속 × 지점 | | mines |
| 15 | 유성 낙하 | fire+gravity | 단발 × 지점 | | |
| 16 | 태양 초점 | fire+light | **집중 × 지점** | | rays converge on the cursor point while held |
| 17 | 흑염 | fire+dark | 단발 × 방향 | | |
| 18 | 맹화 독액 | fire+poison | **집중 × 방향** | | cone breath while held |
| 19 | 심연의 문 | water+dark | 지속 × 지점 | | |
| 20 | 결정 전도체 | ice+lightning | **연사 × 방향** | R | both parents rapid → stays rapid: crystal shots plant pylons, arcs run between them |
| 21 | 정지의 저주 | ice+dark | 단발 × 지점 | R | |
| 22 | 오로라 장막 | ice+light | 지속 × 방향 | R | barrier arc in front |
| 23 | 뇌풍 원반 | lightning+wind | 단발 × 방향 | R | |
| 24 | 섬광 레일 | lightning+light | 단발 × 방향 | R | |
| 25 | 뇌조 떼 | lightning+dark | 단발 × 방향 | R | |
| 26 | 독버섯 군락 | poison+earth | 지속 × 지점 | | |
| 27 | 지반 함몰 | earth+gravity | 지속 × 지점 | | |
| 28 | 결빙 해류 | water+ice | 지속 × 방향 | R | wave that leaves slick ice |
| 29 | 물기둥 회오리 | water+wind | 지속 × 지점 | | |
| 30 | 진흙 골렘 | water+earth | 지속 × 지점 | | summon |
| 31 | 무지개 렌즈 | water+light | **집중 × 방향** | | ray fan while held |
| 32 | 조석 고정 | water+gravity | 지속 × 지점 | | |
| 33 | 서리독 활강체 | ice+poison | 단발 × 방향 | R | |
| 34 | 얼음 혜성 | ice+gravity | 지속 × 조준 없음 | R | orbit around the player |
| 35 | 독전류 | lightning+poison | 단발 × 방향 | R | |
| 36 | 지전류 | lightning+earth | 단발 × 방향 | R | |
| 37 | 독광 맥동 | poison+light | 지속 × 조준 없음 | | alternating novas for N s |
| 38 | 역병 노예 | poison+dark | 단발 × 지점 | | |
| 39 | 맹독 응축핵 | poison+gravity | 지속 × 지점 | | |
| 40 | 모래 물결 | wind+earth | 지속 × 조준 없음 | | movement-linked wake |
| 41 | 신기루 | wind+light | 지속 × 지점 | | decoys |
| 42 | 통곡의 바람 | wind+dark | 단발 × 방향 | | |
| 43 | 진공 회랑 | wind+gravity | 단발 × 방향 | | |
| 44 | 성역의 석비 | earth+light | 지속 × 지점 | | |
| 45 | 무덤의 손아귀 | earth+dark | 지속 × 지점 | | |

Totals: 연사 1 · 단발 14 · 집중 3 · 지속 27 (지점 16, 조준 없음 7, 방향 4). The fusion table leans heavily on sustained
spells; when authoring, check per run that a 5-slot build is not five sustained spells with nothing to press.

---

## 1. Base spells

Summary (Lv1 → Lv3 → Lv5, approximate, dense-pack / single-elite DPS before reactions, passives and relics):

| Spell | Role | Lv1 pack / single | Lv3 | Lv5 | What it pays the build with besides damage |
|---|---|---|---|---|---|
| `fireball` 화염구 | burst AoE + DoT | 72 / 24 | 155 / 44 | 300 / 86 | Burn for detonations; ignites world |
| `tidalWave` 해일 | push + setup | 38 / 6 | 120 / 12 | 230 / 18 | Wet (enables 3 reactions), puddles, space |
| `frostLances` 서리 창 | line control | 65 / 16 | 150 / 35 | 280 / 65 | Chill/Freeze (control, Shatter) |
| `chainLightning` 연쇄 번개 | instant, anti-elite | 50 / 26 | 165 / 45 | 290 / 100 | Shock micro-stuns |
| `miasma` 독안개 | denial DoT | 45 / 15 | 135 / 25 | 240 / 55 | Poison stacks (Detonation), anti-splitter |
| `galeBlades` 바람 칼날 | displacement | 60 / 10 | 147 / 12 | 250 / 30 | Knockback, Airborne, defence |
| `stoneSpires` 대지 송곳 | heavy line | 45 / 19 | 120 / 35 | 330 / 75 | Stagger, heavy (Shatter), pillars |
| `prismRay` 프리즘 광선 | pierce, anti-shield | 56 / 16 | 140 / 28 | 270 / 85 | Purge (×2 vs shields), range |
| `umbralField` 저주의 장 | debuff + sustain | 48 / 12 | 100 / 18 | 260 / 40 | Curse (+15% to everything), lifesteal |
| `gravityWell` 중력장 | grouping | 80 / 7 | 140 / 12 | 320 / 20 | Pull (feeds every AoE), Grounded, Crush |

Three base spells carry explicit drawbacks (reference lesson): `tidalWave` (very low single DPS, ground-only),
`gravityWell` (long cooldown, near-zero single DPS), `stoneSpires` (ground-only: floaters take 50%).

### 1.1 `fireball` — "화염구" Fireball · Fire
| Field | Value |
|---|---|
| Targeting | Nearest within 14 m. If the target dies in flight, re-homes to the nearest enemy within 4 m of it, else detonates at the last point. |
| Shape | Projectile (r0.4, arc apex 2.5 m, 14 m/s, homing 180°/s, max flight 1.4 s) → `circle` blast. Blast hits floaters fully; ember pools/rings are `[G]`. |
| Base numbers | Cooldown 1.30 s · blast r2.5, 26 dmg · Burn 4 dps for 3 s (+1 Heat) |
| Fx | `fireball` (phase 0 flight, 1 burst) · `emberPool` · `fireballGreat` · `fireRing` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | One homing orb, explodes | as base | fist-sized orb, teardrop sparks, small scorch decal |
| 2 | **2 orbs** `[+N]`, the second targets the 2nd-nearest enemy | — | two orbs with intertwined trails |
| 3 | **Kindling**: a Burning enemy that dies bursts (r2, 10 dmg, applies Burn). Rate cap 8 bursts/s per spell. Blast r3.0 | blast r3.0 | death pops bloom into ember flowers; blast ring gains a heat-haze shell |
| 4 | **3 orbs**; each impact leaves an **Ember Pool** `[G]` r2 for 3 s (6 dps + Burn; ignites flammable objects) | pool 6 dps | glowing cracked-ground decals linger |
| 5 마스터 **"태양 핵"** | Every 4th cast, one orb is a **Great Orb**: blast r5, 80 dmg (absolute), leaves a **Fire Ring** `[G]` (annulus r4.5–5.0, 4 s, 10 dps + Burn to anyone crossing) | Great Orb 80 | white-hot core, corona ribbons, shock distortion ring, 1 pooled light per Great Orb |

DPS notes: Lv1 ≈ 3 targets × 26 / 1.3 + Burn ≈ 72 pack; ≈ 24 single. Lv5 single ≈ 86 (3 orbs often converge on a lone elite).

### 1.2 `tidalWave` — "해일" Tidal Wave · Water
| Field | Value |
|---|---|
| Targeting | Direction to Densest(4) within 11 m; fallback Aim. |
| Shape | Expanding `annulus` sector: leading edge travels from 1 m to range at 12 m/s, thickness 1.5 m. `[G]`. Each enemy is hit once per pass. |
| Base numbers | Cooldown 2.2 s · arc 70°, range 10 m · 14 dmg · knockback 3 m (elite 1 m, boss 0) · Wet 4 s · 1 puddle r1.5 for 6 s at the arc centre at max range (`wet` world object) |
| Fx | `tidalWave` (`data[0]` arc angle, `data[1]` current edge distance, `data[2]` returning 0/1) · `puddle` · `springTide` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | Crescent wave, pushes, leaves 1 puddle | as base | thin foam crest, droplets |
| 2 | Arc **110°**, range 12 m, **2 puddles** `[+N]` | — | taller crest, spray sheet |
| 3 | **Undertow**: the wave returns to 3 m from the player at 10 m/s, hitting again for 60% and dragging hit enemies 2 m sideways toward the arc's centre line (groups them for other spells) | return 60% | visible backwash with reversed foam, wet sheen decal |
| 4 | **Twin tide**: a second wave is cast simultaneously in the opposite direction; puddles r2.0, 3 per wave | — | two crescents, ground ripples |
| 5 마스터 **"만조"** | Every 3rd cast replaces both waves with a **Spring Tide ring** (360°, range 14 m, ×1.4 dmg, knockback 4 m) that leaves 6 puddles on a 10 m ring; all puddles last 8 s; Wet 6 s | ring ×1.4 | full-ring wall of water with foam crown, screen-edge droplet streaks, low surge audio |

DPS notes: deliberately low (Lv5 ≈ 230 / 18). Value is Wet (Conductive Surge, Flash Freeze, Wind Chill, Corrosive
Spread), displacement, and puddles for world reactions.

### 1.3 `frostLances` — "서리 창" Frost Lances · Ice
| Field | Value |
|---|---|
| Targeting | Aim (nearest within 16 m). |
| Shape | Projectiles: `capsule` r0.25, 24 m/s, range 16 m, pierce 3. Chest height (hits floaters). |
| Base numbers | Cooldown 1.1 s · 3 lances `[+N]` in a 15° fan · 12 dmg · +1 Chill per hit |
| Fx | `frostLance` · `iceShard` · `frostLine` · `glacierSpear` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | Fan of 3 piercing lances | as base | slim hexagonal shards, faint frost trail |
| 2 | **5 lances**, fan 40°, pierce 4 | — | wider fan, cyan streaks |
| 3 | **Splinter**: a lance that hits a Frozen enemy or spends its pierce bursts into 3 shards (30° cone, 5 m, 5 dmg, +1 Chill, pierce 1) | — | shard bursts with tinkling glints |
| 4 | **Frost Line**: lances pierce without limit and leave a `[G]` frost line on their path (width 0.8 m, 2 s, +1 Chill per 0.5 s) | — | frost-creep decals painting lines across the ground |
| 5 마스터 **"빙하 창"** | Every 3rd cast adds a central **Glacier Spear**: width 1.6 m, infinite pierce, 20 m, 45 dmg (absolute), instantly Freezes non-elites (1.5 s; elites +3 Chill); at max range shatters into 8 shards (360°, 6 m, 8 dmg) | spear 45 | huge crystal spear with refractive core, frost-creep ribbon, shatter flash |

### 1.4 `chainLightning` — "연쇄 번개" Chain Lightning · Lightning
| Field | Value |
|---|---|
| Targeting | First target Strongest within 12 m; jumps to the nearest unhit enemy within 5 m. |
| Shape | Instant `chain` (no projectile). Emits one `chain` event per bolt. |
| Base numbers | Cooldown 1.2 s · 18 dmg to the first target, ×0.88 per jump · 4 targets (1 + 3 jumps) `[+N]` · Shock · **Re-strike**: if no unhit enemy is in range, the bolt strikes the previous target again at 35% (max 2) |
| Fx | events `chain` kind `chainLightning`; `skyBolt` (FxEntity, 0.3 s) |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | One bolt, 4 targets | as base | thin violet-white polyline, small flash per target |
| 2 | **2 bolts** per cast; the second starts at Nearest (not Strongest) | — | double crack, brighter flash |
| 3 | **Fork**: each jump has a 35% chance to fork into 2; jump range 6 m; cap 12 targets per bolt | — | branching forks, residual glow on struck enemies |
| 4 | **Overcharge**: first target takes ×2 and is struck again 0.5 s later for 40%; 6 targets per bolt | — | first strike gets a thicker core + ground scorch star |
| 5 마스터 **"뇌운 낙뢰"** | Every 5th cast calls a **Sky Bolt** on the Strongest within 16 m: 90 dmg + r3 blast 30 dmg (absolute), Shock. All chains may revisit each already-hit target once at 50% | sky bolt 90 | a storm-cloud flicker above the player; vertical bolt with screen flash (rate-capped 2 Hz) |

### 1.5 `miasma` — "독안개" Miasma · Poison
| Field | Value |
|---|---|
| Targeting | Densest(3) within 12 m. |
| Shape | Lobbed vial (0.7 s arc) → `zone` circle (tick 0.5 s). Gas — hits floaters fully. World tag `poisonCloud`. |
| Base numbers | Cooldown 3.0 s · impact 8 dmg r3 · cloud r3, 5 s · drifts 0.6 m/s toward the enemy centroid within 8 m (weather wind overrides) · +1 Poison stack per tick inside (cap 10, 2 dps per stack) |
| Fx | `miasmaVial` · `miasmaCloud` (`data[0]` stack-pulse timer) · `miasmaMini` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | One drifting cloud | as base | low billowing green cloud, bubbles |
| 2 | Cloud r3.6; **2 vials** `[+N]` at the two densest clusters ≥ 6 m apart | — | thicker cloud, dark-olive ground stain |
| 3 | **Contagion**: enemies dying with ≥ 3 stacks spawn a mini-cloud r1.5 for 2.5 s (cap 8 alive) | — | small spore puffs on deaths |
| 4 | **Merge**: clouds overlapping > 30% merge (radius = larger + 0.5, cap 5 m; duration = sum of remaining, cap 10 s); stack cap 15 | — | merging clouds visibly flow together |
| 5 마스터 **"역병의 개화"** | Clouds **pulse** every 2 s (ring r+1 m, +2 stacks); on expiry each cloud **bursts**: enemies inside take 3 × their stacks and lose 30% of stacks | burst 3/stack | spore flowers bloom in the cloud, pulse rings, wet pop audio |

### 1.6 `galeBlades` — "바람 칼날" Gale Blades · Wind
| Field | Value |
|---|---|
| Targeting | Self; launch direction Aim ±30°. |
| Shape | Boomerang projectiles r0.6: out at 12 m/s, back to the player's current position at 14 m/s. Pierce ∞, each blade hits an enemy once per pass. |
| Base numbers | Cooldown 1.6 s · 2 blades `[+N]` · out 7 m · 8 dmg per pass · knockback 1.5 m on the outbound pass (non-elite) |
| Fx | `galeBlade` (`data[0]` path type 0 line / 1 spiral, `data[1]` pass 0/1/2 orbit) · `cyclone` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | Two boomerang blades | as base | mint crescent blades, white streak ribbons |
| 2 | **3 blades** spread evenly at 120° (rotating offset 40° per cast), out 8 m | — | triple pinwheel |
| 3 | **Spiral**: blades fly a widening spiral (≈ 2× swept area); enemies hit by both the out and back pass become **Airborne** 0.6 s (non-elite, ICD 2 s) | — | spiral ribbons, dust lifted |
| 4 | **4 blades**; returning blades orbit the player once at r2.5 (0.8 s, 8 dmg, knockback 2 m) before vanishing | — | brief protective ring of blades |
| 5 마스터 **"선풍"** | Every 6 s a **Cyclone** (r2.5) spawns 8 m toward Densest and roams toward Densest at 4 m/s for 4 s: 12 dmg per 0.5 s tick (absolute), pulls 1.5 m/s inward, Airborne non-elites (ICD 2 s). Blades passing through the cyclone are flung at 2× speed and +50% damage for the rest of their path | cyclone 24 dps | funnel mesh of streak ribbons, spiral dust decal, whistling audio |

### 1.7 `stoneSpires` — "대지 송곳" Stone Spires · Earth
| Field | Value |
|---|---|
| Targeting | Aim toward Nearest within 10 m. |
| Shape | Line of `circle` eruptions, 1.2 m spacing, sequential 0.06 s. `[G]`, **heavy** (triggers Shatter). Each enemy hit once per line. |
| Base numbers | Cooldown 1.8 s · 6 spires (1.5 → 7.5 m), r1.0 · 34 dmg · Stagger |
| Fx | `stoneSpire` · `stonePillar` (obstacle) · `earthenMaw` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | One line of spires | as base | basalt wedges, ochre crack decal |
| 2 | **2 lines** `[+N]` at ±20°, 7 spires each | — | twin lines, dust bursts |
| 3 | **Pillars**: the last spire of each line stays as a pillar (`obstacle` r0.8, 4 s, blocks enemy movement and enemy projectiles, breaks after 3 enemy hits). Max 6 alive | — | pillars with glowing ochre seams |
| 4 | **3 lines** (−25°, 0°, +25°); **Aftershock**: 0.5 s after a line completes, it erupts again at 50% | — | second eruption with rock debris thrown up |
| 5 마스터 **"대지의 이빨"** | Every 4th cast is a radial star of 8 lines (10 m each) around the player; expiring pillars **explode** (r2.5, 30 dmg absolute, Stagger) | star | radial crack star decal, camera-safe small shake, deep rumble |

### 1.8 `prismRay` — "프리즘 광선" Prism Ray · Light
| Field | Value |
|---|---|
| Targeting | Sweep centred on Best line(14, 0.8); fallback Aim. |
| Shape | `capsule` beam from the player, length 14 m, width 0.8 m, sweeping 40° over 0.5 s, then holding 0.5 s at the end angle. Chest height. |
| Base numbers | Cooldown 2.0 s · 16 dmg once per enemy per sweep · hold 3 dmg per 0.1 s · Purge on hit (Light ×2 vs shields) |
| Fx | `prismRay` (`data[0]` start angle, `data[1]` end angle, `data[2]` sweep t, `data[3..]` refraction points) · `prismShard` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | Single sweeping beam | as base | gold beam, geometric sigil at origin |
| 2 | Sweep **70°**, length 18 m | — | longer beam with prismatic fringe |
| 3 | **Refraction**: once per sweep, the beam splits at the first elite/shielded enemy or `reflective` object it touches into 2 sub-beams ±30°, 8 m, 50% damage | — | rainbow-fringed split rays, lens flare at split |
| 4 | **Twin Rays**: a mirrored second beam sweeps the opposite arc simultaneously | — | two beams crossing like scissors |
| 5 마스터 **"광휘의 심판"** | The hold becomes a **Verdict** lance on the Strongest in range: 1.2 s, 6 dmg per 0.1 s ×LDM with +5% per tick ramp, Purge. Enemies killed by Prism burst into 3 homing prism shards (8 m, 10 dmg) | verdict ramp | thick white-gold lance, sigil ring at the target, chromatic aberration pulse |

### 1.9 `umbralField` — "저주의 장" Umbral Field · Dark
| Field | Value |
|---|---|
| Targeting | Densest(3.5) within 10 m. |
| Shape | `zone` circle, fade-in 0.4 s, tick 0.5 s. Hits floaters. |
| Base numbers | Cooldown 3.5 s · r3.5, 4 s · 6 dmg per tick · Curse (+15% damage taken) while inside and 2 s after · lifesteal 3% of Dark damage (cap 2 HP/s across all sources) |
| Fx | `umbralField` · `wraith` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | One curse field | as base | black ground pool with violet rim tendrils |
| 2 | r4.2; enemies inside −20% move speed | — | rising wisps |
| 3 | **Wraiths**: enemies dying inside release a wraith (homing 9 m/s, 3 s, 12 dmg + Curse; cap 6 alive) | — | ghost wisps streaking out |
| 4 | **2 fields** `[+N]` (second at the next densest ≥ 6 m away) | — | — |
| 5 마스터 **"망각의 수확"** | On expiry the field **collapses**: each enemy that was inside ≥ 1 s takes 20% of all damage it received while inside (any source) as Dark (cap 80 + 8/min; elites cap ×3) | collapse | inverted-glow implosion, screen vignette darkening pulse, reversed-whoosh audio |

### 1.10 `gravityWell` — "중력장" Gravity Well · Gravity
| Field | Value |
|---|---|
| Targeting | Densest(5) within 12 m. |
| Shape | Thrown singularity (0.5 s) → `zone` with `vectorField` pull → `circle` implosion. Hits floaters; pulled floaters are Grounded. Implosion is **heavy**. |
| Base numbers | Cooldown 4.0 s · active 2.5 s · pull r5 at 3 m/s (elite 1, mini-boss 0.5, boss 0) · 2 dmg per 0.5 s · implosion r2.5: 16 dmg + 2 per enemy inside (bonus cap +100% of base) · Grounded |
| Fx | `gravityWell` (phase 0 thrown, 1 pull, 2 implode, 3 repulse) · `debrisShard` · `wellTether` |

| Lv | Rule change | Numbers | VFX growth |
|---|---|---|---|
| 1 | Pull, then implode | as base | indigo sphere, pink accretion ring, lensing |
| 2 | Pull **r6**; implosion r3 | — | wider lensing, orbiting dust |
| 3 | **Debris**: the implosion throws 6 rock shards outward (6 m, 10 dmg, pierce 2, Stagger) | — | debris chunks orbit then fly out |
| 4 | **2 wells** `[+N]`; wells within 10 m are **tethered**: enemies within 1 m of the line are slowed 50% and take 6 dps | — | glowing tether line between wells |
| 5 마스터 **"붕괴점"** | Implosion is followed 0.4 s later by a **repulse wave** r6 (knockback 4 m, Stagger); enemies hit by the implosion are **Crushed** (3 s, +20% damage taken) | — | double shockwave (in, then out), strong lensing pulse, sub-bass thump |

---

## 2. Evolutions (진화)

Rules (from `GAME_DESIGN.md` §5.1): an evolution card is offered once a base spell is Lv5. Taking it converts the spell
in place to its Tier II form. **Since 2026-12-12 (user decision "진화융합은 레벨없이") a Tier II spell is ONE complete
form with no levels**: `src/data/spells/evolutions.ts` holds one row per evolution, carrying every behaviour the old
II‑1..II‑3 rows unlocked (the per-spell "II‑2 / II‑3" notes below now describe parts of the one form), and its card /
tooltip lists all three `spell.<id>.lv1..lv3` lines. Damage numbers were retuned so the form is ≈ 1.6–1.9× its Lv5
base on the combined verdict (a felt power spike; `tools/sim/out/spellTable.md`, "Power spikes" 1; `EVOLVED_PW`
plagueSpores 1.7 because its damage is Poison stacks rather than row keys). (Historical: at II‑3, with ≥ 2 Seals activated, an **Apex** card
can appear (also via Catalyst/Crucible). ~~Every tier replaces the attack mechanic~~ **(superseded 2026-12-11 by §0.6
rule 1: an evolution keeps its base spell's input model, aim and mana class)**; the Apex keeps the Tier II
behaviour running underneath and adds its own signature mechanic on a separate timer. Evolved spells are pure-element:
they receive full resonance and weather effects and full resistances.

| Element | Base | Tier II | Tier III Apex | Mechanic change base → II → Apex |
|---|---|---|---|---|
| Fire | 화염구 | **"지옥불" Hellfire** | **"초신성" Supernova** | homing orbs → meteor pits with combustion → star that devours all Burn |
| Water | 해일 | **"대해일" Great Tsunami** | **"심연의 소용돌이" Abyssal Maelstrom** | crescents → carrying water walls in pincer → whirlpool orbiting the player |
| Ice | 서리 창 | **"절대 영도" Absolute Zero** | **"영원한 빙하" Eternal Glacier** | lances → self-centred novas making ice statues → contracting glacial tomb ring + permafrost |
| Lightning | 연쇄 번개 | **"천둥 폭풍" Thunderstorm** | **"신벌" Divine Retribution** | chains → following storm cloud with random strikes → mark 6 and strike a lightning net between them |
| Poison | 독안개 | **"역병 포자" Plague Spores** | **"부패의 정원" Garden of Decay** | clouds → parasitic host clouds that jump on death → corpse-flower turrets with vines |
| Wind | 바람 칼날 | **"폭풍의 눈" Eye of the Storm** | **"하늘 가르기" Skyrend** | boomerangs → permanent breathing blade ring → screen-wide air crescent leaving slipstreams |
| Earth | 대지 송곳 | **"지각 변동" Tectonic Shift** | **"거신의 등뼈" Titan's Spine** | spire lines → fault lines leaving ravines → ring fortress of spines with crushing gates |
| Light | 프리즘 광선 | **"성광의 프리즘" Sanctum Prisms** | **"창세의 빛" Light of Genesis** | sweeping beam → planted prism turrets with light fences → colossal sky-beam sweep |
| Dark | 저주의 장 | **"공허의 장막" Void Veil** | **"영원한 밤" Endless Night** | fields → aura that blinds enemy targeting and raises shades → world-darkening execution pulse |
| Gravity | 중력장 | **"특이점" Singularity** | **"중력 붕괴" Gravitational Collapse** | thrown wells → roaming growing singularity → screen-wide crunch + debris belt |

### 2.1 Fire — `hellfire` "지옥불" Hellfire → `supernova` "초신성" Supernova
**Hellfire (Tier II).** Targeting Densest(3.5) within 14 m. A meteor falls (0.5 s telegraph, player palette) and
opens a **Hellfire Pit** (`zone`, `[G]` for the pit tick; the impact hits all).
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | 1 meteor per cast; impact r3; pit r3.5 for 4 s; enemies in the pit gain 1 **Heat** per 0.5 s; at 5 Heat they **Combust** (r2 explosion, Heat reset). Max 3 pits | cd 1.6 s · impact 55 · pit 16 dps + Burn 6 dps · Combust 40 + 4% max HP (elite 1%, boss 0.25%) |
| II‑2 | 2 meteors per cast; pits ≤ 9 m apart are joined by a **Fire Wall** (`tether` capsule, width 1.2 m) while both live | wall 20 dps + Burn |
| II‑3 | Combust gives 2 Heat to every enemy within r3 (chain combustions; rate cap 10/s); pits r4 | — |
VFX: II‑1 meteor with smoke ribbon, crater decal with emissive lava cracks, 1 pooled light per pit · II‑2 vertical
fire-curtain meshes between pits · II‑3 popcorn combustion chain, heat haze over the network. Audio: rumble bed +
pop layer. Fx: `hellfireMeteor`, `hellfirePit`, `fireWall`.

**Supernova (Apex).** Every 7 s a Star forms 6 m above Densest within 10 m and charges 1.5 s, drawing in every active
Burn within 16 m (each burning enemy loses its Burn and adds +4% to the Star, cap +120%). Detonation r8: 260 dmg ×
(1 + feed) + Burn 10 dps; leaves a **Corona** (`annulus` r6–8, 5 s, 30 dps). Hellfire II‑3 keeps casting.
VFX: inward ember streams from every burning enemy (ribbons), star mesh with turbulent plasma, 0.1 s white flash
(exposure capped), radial shock distortion, corona ring decal; audio: rising choir-like hum → detonation with
sub-bass. Fx: `supernovaStar` (`data[0]` feed %), `corona`.

### 2.2 Water — `greatTsunami` "대해일" Great Tsunami → `abyssalMaelstrom` "심연의 소용돌이" Abyssal Maelstrom
**Great Tsunami (Tier II).** `[G]`. Targeting Aim/Densest direction.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | A **Water Wall** (`capsule` length 12 m, thickness 2 m) rolls outward 16 m at 8 m/s. **Carry**: non-elite enemies touched travel with it and are dropped at its end; carried enemies that hit an obstacle take a collision hit + Stagger. Leaves a **Lake** r5 for 8 s (`wet`+`conductive`, −15% enemy speed) | cd 3.0 s · wall 30 + Wet 6 s · collision 40 |
| II‑2 | **Pincer**: two walls spawn 12 m to the left and right of the aim line and converge on a point 7 m ahead; carried enemies are crushed together there | crush burst r3, 70 dmg |
| II‑3 | The meeting point erupts a **Geyser** (r3, 1.5 s, Airborne 1 s, 25 dmg per 0.25 s); lakes r6 | — |
VFX: towering wave meshes with foam crests and spray particles, wet-ground decal growing into lakes; II‑3 vertical
geyser column; audio: surf roar → crash.

**Abyssal Maelstrom (Apex).** A permanent whirlpool (`zone` r6) orbits the player at 9 m (one revolution per 8 s):
enemies inside are spun (tangential 5 m/s + inward 1.5 m/s), take 18 dmg per 0.5 s and Wet; enemies spun ≥ 2 s become
**Submerged** (2 s: cannot attack, +20% damage taken). Every 3 s it spits 3 geysers at enemies within 12 m (r2.5, 60
dmg, Airborne). Pincer tsunamis continue. VFX: deep-blue spiral water surface with dark core and foam arms, ribbons for
spiral flow, geyser spouts, subtle lensing at centre; audio: continuous churn loop.

### 2.3 Ice — `absoluteZero` "절대 영도" Absolute Zero → `eternalGlacier` "영원한 빙하" Eternal Glacier
**Absolute Zero (Tier II).** Self-centred. Lances are retired.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | **Frost Nova** r6 from the player; **Cold Aura** r3 (+1 Chill per 0.5 s). Frozen non-elites become **Ice Statues** (`obstacle` for the Freeze duration) | cd 2.5 s · nova 40 + 3 Chill |
| II‑2 | Nova r7.5; Freeze from this spell lasts 2.0 s; enemies touching a Statue gain +1 Chill per 0.5 s | — |
| II‑3 | Statues **shatter** when hit by the next nova or when their Freeze ends: r3 shards (this replaces the generic Shatter reaction for statues, no double-dip) | shards 60 + 2 Chill |
VFX: hex-frost dome flash, frost creep decal around the player, statues get an ice-shell overlay on the enemy mesh;
shatter = crystal debris + chime.

**Eternal Glacier (Apex).** Every 6 s a **Glacial Tomb**: an ice ring erupts at r10 (width 2 m) and contracts to r3
over 1.2 s, sweeping enemies inward. Swept non-elites are **Entombed** (Frozen 2.5 s, packed together); elites Frozen
1.0 s. When the ring reaches r3 it shatters: Entombed non-elites take 45% of max HP; elites 120 + 4% max HP; bosses
are only swept by Chill +3. Permanent **Permafrost** r6 around the player (+1 Chill per 0.5 s, enemy speed −25%).
VFX: towering jagged ring mesh with blue cores closing like jaws, blizzard particles, permafrost decal, final shatter
with 2-frame hit-stop; audio: grinding glacier → massive shatter.

### 2.4 Lightning — `thunderstorm` "천둥 폭풍" Thunderstorm → `divineRetribution` "신벌" Divine Retribution
**Thunderstorm (Tier II).** A **Storm Cloud** (`zone` r9) follows the player with 1 s lag.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | Strikes a random enemy inside every 0.3 s (Shocked/Wet enemies weighted ×3); each strike chains to 2 more within 5 m at 70% | strike 30 + Shock |
| II‑2 | Strike interval 0.22 s; strikes within 2 m of a puddle or `conductive` object **electrify** it for 3 s | electrified ground 15 dps + Shock |
| II‑3 | A second cloud detaches and roams to Densest within 18 m (6 m/s); every 10th strike of each cloud is a **Thunderclap** | clap r4, 80 dmg, Stagger |
VFX: dark rolling cloud mesh with internal violet flashes, branching bolt ribbons, ground scorch stars; flash rate
capped at 3 Hz on screen; audio: rain-less thunder bed.

**Divine Retribution (Apex).** Every 5 s: up to 6 enemies (Strongest first) within 20 m receive a Judgment sigil
(1.5 s telegraph), then pillars strike all simultaneously (180 dmg + 3% max HP; elites/boss 1.5%) and a **Lightning
Net** forms for 1 s: every pair of marked enemies within 14 m is linked by a `capsule` (width 1 m) dealing 60 dmg to
every enemy inside. Clouds continue. VFX: golden-violet sigils, sky pillars, net of crackling lines, single 0.1 s
flash; audio: choir stab + thunder.

### 2.5 Poison — `plagueSpores` "역병 포자" Plague Spores → `gardenOfDecay` "부패의 정원" Garden of Decay
**Plague Spores (Tier II).** Clouds are retired; poison now lives on enemies.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | Fires 3 homing spore pods (10 m/s) at enemies (unpoisoned first). A hit enemy becomes a **Host** for 6 s and carries a cloud r2.5 (moves with it): others inside +1 stack per 0.5 s, host +2 stacks/s. When a Host dies its spores jump to the 2 nearest non-hosts within 5 m (new hosts, remaining duration +3 s). Max 10 hosts. Stack cap 15 | cd 2.0 s · 2 dps per stack |
| II‑2 | 4 pods; host clouds r3; hosts take +10% from poison | — |
| II‑3 | Hosts move 30% slower and pulse every 2 s (r3, +3 stacks); stack cap 20 | — |
VFX: pulsing fungal growths attached to host meshes (instanced decal-sprites), host-following cloud, spore arcs on
jumps; audio: wet squelch + spore puff.

**Garden of Decay (Apex).** Every enemy dying with ≥ 5 stacks sprouts a **Corpse Bloom** (construct r1, 12 s, max
16): fires a needle every 1.0 s at the nearest enemy within 8 m (14 dmg, +2 stacks) and puffs every 3 s (r2.5, +3
stacks). Blooms within 4 m link with vines (`tether` capsule: slow 30%, +1 stack per 0.5 s). Hosts continue. VFX:
grotesque luminous flowers (instanced mesh, 3 variants), vine ribbons on ground, spore particles; audio: creaking
growth + needle thwips.

### 2.6 Wind — `eyeOfStorm` "폭풍의 눈" Eye of the Storm → `skyrend` "하늘 가르기" Skyrend
**Eye of the Storm (Tier II).** Self-centred, permanent.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | 6 blades orbit the player at r4 (180°/s); each enemy is hit by a given blade at most once per 0.5 s; knockback 2 m outward. Every 3 s the ring **Breathes**: expands to r9 over 0.4 s and returns (×1.5 damage while expanding) | blade 12 |
| II‑2 | 8 blades; Breath deletes enemy projectiles inside the expanding ring | — |
| II‑3 | Double ring: r4 clockwise + r7 counter-clockwise; enemies hit by both within 0.5 s are Airborne 0.8 s | — |
VFX: crescent blades with long ribbon trails, rotating dust ring decal, breath = expanding streak ring; audio:
continuous whoosh loop with pulse on breath.

**Skyrend (Apex).** Every 4 s a colossal air crescent (arc 18 m wide, 3 m deep) launches toward Best line and travels
28 m at 20 m/s: 150 dmg, Airborne non-elites 1.2 s, knockback 6 m (elite 2 m); it leaves a **Slipstream** lane
(28 × 4 m, 6 s): player move +30% inside, enemies crossing slowed 40%. The ring continues. VFX: giant white-mint
crescent mesh, streak ribbons, clouds parted along its path (ground shadow decal), screen distortion edge; audio:
tearing-air whoosh.

### 2.7 Earth — `tectonicShift` "지각 변동" Tectonic Shift → `titansSpine` "거신의 등뼈" Titan's Spine
**Tectonic Shift (Tier II).** `[G]`. Targeting Best line(18, 3).
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | A **Fault** (18 m) cracks open over 0.4 s: enemies within 1.5 m are hit, Staggered and thrown 3 m to either side. The fault stays as a **Ravine** (`obstacle` capsule 1.5 m wide, 5 s): enemies must path around. Max 3 ravines | cd 2.6 s · 70 dmg |
| II‑2 | Two faults crossing at the target point (X); the crossing erupts a boulder burst r3 | burst 90 |
| II‑3 | When a ravine expires it **slams shut**: enemies within 2 m take damage + Stagger | slam 90 |
VFX: ground split decals with deep dark interior and ochre glowing edges, rock debris particles, dust curtains; audio:
grinding crack → slam.

**Titan's Spine (Apex).** Every 8 s a ring of colossal spines rises at r9 around the player for 5 s with 3 evenly
spaced 3 m gaps (random rotation). Enemies inside the ring when it rises take 200 dmg and are thrown outward across
it; the ring blocks enemies and enemy projectiles; each gap has a **Crusher** (every 0.8 s, r1.5, 80 dmg, Stagger).
Floaters above 2.5 m pass over (Arcane Constructs). VFX: huge basalt vertebrae meshes with ochre seams, gap-crusher
rock fists, dust storm on rise; audio: tectonic roar.

### 2.8 Light — `sanctumPrisms` "성광의 프리즘" Sanctum Prisms → `lightOfGenesis` "창세의 빛" Light of Genesis
**Sanctum Prisms (Tier II).** Constructs.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | Plants a **Prism** (floats at 2 m, 6 s) 6–10 m toward Densest; max 3. Each prism beams the Strongest within 14 m (holds 0.6 s every 1.2 s). Prisms within 14 m are linked by **Light Fences** (`tether` width 0.8 m, Purge) | cd 3.0 s · beam 8 per 0.1 s · fence 25 per 0.25 s |
| II‑2 | Max 4 prisms; prism beams refract to a second target at 50% | — |
| II‑3 | An expiring prism collapses into a nova r4 (Purge + **Exposed** +15% 4 s) | nova 120 |
VFX: faceted gold prisms with sigil halos, fence beams with prismatic fringe, nova = geometric sigil burst; audio:
glass chimes + hum.

**Light of Genesis (Apex).** Every 9 s a colossal sky-beam (width 4 m, 30 m from the player) sweeps 150° around the
player over 2.5 s: 60 dmg per 0.25 s, fully strips shields, Exposed (+20%, 5 s). Every prism it crosses fires at
once. VFX: column from the sky bending down into a sweeping blade of light, ground burn trail decal, lens flare,
exposure bump capped; audio: rising angelic chord.

### 2.9 Dark — `voidVeil` "공허의 장막" Void Veil → `endlessNight` "영원한 밤" Endless Night
**Void Veil (Tier II).** A permanent aura `zone` around the player.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | Veil r5: Curse; **Lose Track** — ranged enemies inside cannot target the player (they retarget allies' summons or wander), melee −25% speed; lifesteal 4% (cap 3 HP/s) | 14 dmg per 0.5 s |
| II‑2 | Veil r6; every 3 s the veil lashes 5 tendrils (`capsule` 8 m) at the 5 nearest enemies outside: drag 3 m inward | tendril 40 + Curse |
| II‑3 | Enemies dying inside rise as **Shades** (allied, 5 s, max 6, 20 dps contact, taunt r3) | — |
VFX: inverted-glow dome edge, black mist, violet tendril ribbons, shades = enemy silhouettes in black-violet;
audio: whispers loop.

**Endless Night (Apex).** The world grade darkens (time-of-day overlay). All enemies within 14 m are permanently
Cursed (+20% while in range). Every 4 s **Night Harvest**: each Cursed non-elite at ≤ 25% HP is executed (cap 15 per
pulse); others take 30 dmg; each execution heals 1 HP (cap 10 per pulse) and spawns a Shade (cap 10). VFX: global
dimming −20% exposure with violet rim on all enemies, harvest = scythe-shaped dark ribbons sweeping out; audio:
low bell toll.

### 2.10 Gravity — `singularity` "특이점" Singularity → `gravitationalCollapse` "중력 붕괴" Gravitational Collapse
**Singularity (Tier II).** Persistent, roaming.
| Lv | Mechanic | Numbers |
|---|---|---|
| II‑1 | A **Singularity** (core r1, pull r7 at 3 m/s) roams toward Densest at 2 m/s; ticks within r3; each kill inside r3 adds **Mass** +1 (core +0.08 m, pull +0.2 m, tick +1). At Mass 20 or after 10 s it **Collapses** (implosion r5), then a new one spawns after 1 s. Absorbs enemy projectiles within r3 | tick 10 per 0.5 s · collapse 120 + 6 per Mass |
| II‑2 | 2 singularities (keep ≥ 10 m apart); if they come within 6 m they merge (Mass summed) and collapse at ×1.5 | — |
| II‑3 | Collapse leaves an **Accretion Ring** (`annulus` r3–5, 3 s) of orbiting debris | ring 30 per 0.5 s |
VFX: black core with pink accretion disc growing visibly with Mass, lensing scaled by Mass, debris orbit; audio:
deepening drone with Mass.

**Gravitational Collapse (Apex).** Every 10 s: 1.0 s telegraph, then all non-boss enemies within 16 m are pulled at
8 m/s (elites 3 m/s) toward Densest for 1.5 s; collapse r6: 300 dmg + 10 per enemy inside (cap +300), Crush 4 s.
Afterwards a **Debris Belt** orbits the player (r3.5, 8 s) absorbing enemy projectiles and dealing 40 on contact.
VFX: whole-screen lensing toward the point, enemies stretched, implosion flash + inward particles, belt of glowing
rocks; audio: vacuum inhale → crunch.

---

## 3. Fusions (융합) — all 45 pairs

Rules: two **mastered base spells** (Lv5) of different elements → one fused spell in one slot (the other slot is
freed). **Since 2026-12-12 a fused spell is ONE complete form with no levels** — the row in `src/data/spells/fusions.ts`
(`form(row, damageKeys)`) carries every behaviour the old F1..F3 rows unlocked ("F2 / F3" notes in this section and in the
behaviour files now describe parts of the one form); the old F3 damage (FLDM 1.5 × the old fitted `pw`) was baked into
the row and then retuned to the power-spike bands (`GAME_DESIGN.md` §5.1: ≈ 1.5–1.8× both Lv5 parents held together,
≈ 0.9–1.05× both evolutions held together; "Power spikes" 2–4 in `tools/sim/out/spellTable.md`). Mechanic floors added
in the same pass: toxicCurrent's seeding bolt hops to 2 more enemies (`seedHops`), toxicCondensate's condenser deals
`dmg` + 1 Poison every 0.5 s to what it holds, flashRail's rail is 2 m wide. The "ALL NUMBERS ARE PLACEHOLDERS" notes are superseded by those measured numbers. Damage split per §0.2; both statuses apply. A fused spell cannot be fused again; it can
only become a Legendary (§4). Evolved spells cannot be fused (keeps the branches a real choice).

Design test applied to every entry: *the fused spell can be described without saying "casts both parents"*, and its
**archetype pair** (primary + secondary) is unique in the table below.

### 3.0 Index

| # | id | Korean | English | Elements | Archetype (primary + secondary) | Tier |
|---|---|---|---|---|---|---|
| 1 | `infernoTornado` | 지옥불 토네이도 | Inferno Tornado | fire+wind | roaming vortex + trail-laying | **S** |
| 2 | `stormDeluge` | 전격 폭우 | Electric Downpour | water+lightning | rain field + conductive grid | **S** |
| 3 | `whiteout` | 백색 폭풍 | Whiteout | ice+wind | moving front (bulldozer band) + blind | **S** |
| 4 | `plagueFlood` | 역병의 홍수 | Plague Flood | water+poison | spreading flood fill + current drift | **S** |
| 5 | `magmaEruption` | 용암 분출 | Magma Eruption | fire+earth | vent artillery + cooling terrain | **S** |
| 6 | `emSingularity` | 전자기 특이점 | Electromagnetic Singularity | lightning+gravity | tether network + yank-discharge | **S** |
| 7 | `crystalGlacier` | 수정 빙하 | Crystal Glacier | ice+earth | growing wall + encase/refract | **S** |
| 8 | `artificialSun` | 인공 태양 | Artificial Sun | light+gravity | orbiting bodies + turret rays | **S** |
| 9 | `eventHorizon` | 사건의 지평선 | Event Horizon | dark+gravity | execute zone + time dilation | **S** |
| 10 | `venomHurricane` | 맹독 허리케인 | Venom Hurricane | poison+wind | rotating spiral arms (self) + cloud absorption | **S** |
| 11 | `thermalShock` | 열충격 | Thermal Shock | fire+ice | mark-and-detonate + two-phase cycle | **S** |
| 12 | `eclipse` | 일식 | Eclipse | light+dark | breathing annulus + totality flash | **S** |
| 13 | `plasmaOrb` | 플라스마 구체 | Plasma Orb | fire+lightning | ricochet + charge growth | A |
| 14 | `steamGeyser` | 증기 간헐천 | Steam Geysers | fire+water | proximity mines + launch | A |
| 15 | `meteorFall` | 유성 낙하 | Meteor Fall | fire+gravity | single meteor + pre-pull | A |
| 16 | `solarFocus` | 태양 초점 | Solar Focus | fire+light | converging rays + wandering focal point | A |
| 17 | `blackFlame` | 흑염 | Black Flame | fire+dark | contagion jump + snowball tiers | A |
| 18 | `blazingBile` | 맹화 독액 | Blazing Bile | fire+poison | cone breath + delayed chain ignition | A |
| 19 | `abyssGate` | 심연의 문 | Abyss Gate | water+dark | portal displacement + hazard routing | A |
| 20 | `crystalConductor` | 결정 전도체 | Crystal Conductor | ice+lightning | construct pylons + arc fence | A |
| 21 | `stasisHex` | 정지의 저주 | Stasis Hex | ice+dark | time stasis + stored-damage release | A |
| 22 | `auroraVeil` | 오로라 장막 | Aurora Veil | ice+light | barrier arc + projectile reflection | A |
| 23 | `thunderDiscs` | 뇌풍 원반 | Thunder Discs | lightning+wind | boomerang + inter-disc arcs | A |
| 24 | `flashRail` | 섬광 레일 | Flash Rail | lightning+light | instant railgun + perpendicular forks | A |
| 25 | `thunderRavens` | 뇌조 떼 | Thunder Ravens | lightning+dark | homing flock + mark-cascade | A |
| 26 | `fungalColony` | 독버섯 군락 | Fungal Colony | poison+earth | self-replicating constructs + network | A |
| 27 | `sinkhole` | 지반 함몰 | Sinkhole | earth+gravity | pit trap (removal) + ejection | A |
| 28 | `frozenTide` | 결빙 해류 | Frozen Tide | water+ice | slick terrain + collision damage | B |
| 29 | `waterspout` | 물기둥 회오리 | Waterspout | water+wind | lift-and-juggle column + slam | B |
| 30 | `mudGolem` | 진흙 골렘 | Mud Golem | water+earth | walking tank summon + taunt | B |
| 31 | `rainbowLens` | 무지개 렌즈 | Rainbow Lens | water+light | multi-ray wiper fan + refraction | B |
| 32 | `tidalLock` | 조석 고정 | Tidal Lock | water+gravity | oscillating pull/push + collisions | B |
| 33 | `rimeSkimmer` | 서리독 활강체 | Rimevenom Skimmer | ice+poison | zig-zag skimmer + trail + crystallize | B |
| 34 | `cometOrbit` | 얼음 혜성 | Ice Comet | ice+gravity | elliptical orbit + tail | B |
| 35 | `toxicCurrent` | 독전류 | Toxic Current | lightning+poison | status-gated unlimited chain + resist shred | B |
| 36 | `telluricSurge` | 지전류 | Telluric Surge | lightning+earth | crawling ground crack + forking heads | B |
| 37 | `toxicRadiance` | 독광 맥동 | Toxic Radiance | poison+light | alternating self nova + irradiate marks | B |
| 38 | `plagueThralls` | 역병 노예 | Plague Thralls | poison+dark | conversion (allied thralls) + aggro | B |
| 39 | `toxicCondensate` | 맹독 응축핵 | Toxic Condensate | poison+gravity | absorb-and-release + relocation | B |
| 40 | `duneWake` | 모래 물결 | Dune Wake | wind+earth | movement-linked wake + synchronized blasts | B |
| 41 | `mirage` | 신기루 | Mirage | wind+light | decoys + flash | B |
| 42 | `wailingGale` | 통곡의 바람 | Wailing Gale | wind+dark | fear cone + panic collisions | B |
| 43 | `vacuumCorridor` | 진공 회랑 | Vacuum Corridor | wind+gravity | line pull + travelling boom | B |
| 44 | `sanctuaryMonolith` | 성역의 석비 | Sanctuary Monolith | earth+light | defensive zone construct + topple | B |
| 45 | `graveGrasp` | 무덤의 손아귀 | Grave Grasp | earth+dark | scattered snares + drag-under execute | B |

Every element appears in exactly 9 fusions. S/A/B count: 12 / 15 / 18.

Matchup vocabulary below: **swarm** (chasers en masse), **charger** (Dartling), **floating** (Wisps, Constructs),
**shielded** (Bulwark, Prism Core barriers, mutation shields), **splitter**, **elite**, **ranged** (Hexwisp, Ring Orb).
`+` = good against, `−` = bad against. "Budget" = F1 approx. pack / single DPS (§0.4); the sim must confirm.

### 3.1 Tier S — showcase fusions

#### 1 · `infernoTornado` — "지옥불 토네이도" Inferno Tornado · Fire + Wind · S
- **Fantasy:** a living firestorm that hunts the horde and leaves the land burning behind it.
- **Mechanic:** a tornado roams toward Densest, pulls enemies into its funnel, lifts non-elites in its core and lays
  a burning trail. **Feeding**: each Burning enemy it touches has its Burn consumed to grow the tornado (+0.15 m core
  radius, +5% damage; cap +1.5 m / +50%). Its own wind does not trigger Wildfire (it eats Burn instead).
- **Targeting:** spawns 6 m toward Densest(5) within 14 m; roams at 4 m/s, re-targets every 1 s; repelled from the
  player (never within 3 m).
- **Numbers:** F1 cd 6.0 s · 1 tornado, life 6 s · core r2.5: 22 dmg per 0.25 s + Airborne 0.5 s (ICD 1.5 s) · pull
  r5 at 2 m/s (elite 0.6) · trail `[G]` width 2 m, 3 s, 15 dps + Burn 8 dps · F2: **2 tornadoes** (second on the next
  densest ≥ 8 m away); tornadoes within 5 m lock into a **binary orbit** for 2 s at +30% damage · F3: life 8 s; on
  expiry each tornado **ejects** 8 ember bolts outward (10 m, 30 dmg, Burn) and its trail flares ×2 for 1 s.
- **Split / statuses:** Fire 60 / Wind 40 · Burn, Airborne.
- **Matchups:** + swarm, splitter (trail DoT eats fragments), floating (hits the air), charger (pull breaks the run-up)
  · − shielded (no purge), elite (weak pull, core only), ranged (it roams to clusters, not to isolated turrets).
- **World / weather:** ignites `flammable` along the trail (6 s fires); sucking in a `poisonCloud` turns it into a
  **toxic firestorm** for 3 s (+30% tick, triggers Toxic Detonation on poisoned enemies inside); trail over puddles
  makes steam vents (block enemy projectiles 2 s). 강풍: roams 40% faster and drifts downwind. 폭우: trail life ×0.5.
  열풍: trail life ×1.5. Best on open ruin plain (grass).
- **VFX:** mesh — twisted cone funnel, inner flame-noise shell + outer mint streak shell, height 8 m (F1) → 11 m (F3);
  particles — embers flung on curl noise, lifted debris chunks; ribbons — 6 spiral wind ribbons with fire-tinted edges;
  ground — scorch trail decal + rotating dust ring; light — 1 pooled orange point light + ground glow sprite; screen —
  heat-haze distortion around the funnel, light directional shake on binary lock; audio — low roar + crackle +
  whistling high band. Palette #FFB84A → #FF5A1F, streaks #D8FFF2, soot black.
- **Budget:** ≈ 620 / 110.

#### 2 · `stormDeluge` — "전격 폭우" Electric Downpour · Water + Lightning · S
- **Fantasy:** you call a private thunderstorm; the rain makes everything a conductor.
- **Mechanic:** a storm cell over a cluster soaks the ground into a temporary **Conductive Sheet**. Bolts strike Wet
  enemies inside and **arc across the sheet** to every Wet enemy within 3 m of the struck one. The arc is the
  spell's own mechanic: this spell's bolts never trigger the generic Conductive Surge reaction (no double-dip).
- **Targeting:** Densest(7) within 14 m; the cell drifts 1 m/s toward the next densest.
- **Numbers:** F1 cd 7.0 s · cell r7, 6 s · everything inside Wet (4 s) · a bolt every 0.4 s on a random Wet enemy
  inside (not hit in the last 1 s preferred): 34 dmg + Shock · arc 50% to Wet enemies within 3 m (max 6) · F2: 2 bolts
  per interval, cell r8 · F3: in the last 1.0 s the cell collapses into a **Torrent**: every Wet enemy inside takes 60
  + Shock; leaves 6 puddles (8 s) electrified for 3 s.
- **Split / statuses:** Water 30 / Lightning 70 · Wet, Shock.
- **Matchups:** + swarm, floating (rain and bolts reach the air), ranged (dropped on their clusters), splitter (fresh
  fragments spawn Wet and get arced) · − elite (random targeting dilutes), charger (static zone).
- **World / weather:** puddles inside become electrified; `conductive` objects inside act as extra arc sources (one
  arc each per bolt); `heat` vents inside produce steam clouds; burning `flammable` objects inside are extinguished
  (anti-synergy with fire). 폭우: r+2 and interval −25%. 열풍: duration −25%. 마력 폭풍: 25% chance per bolt to
  strike twice. Best on crystal-dense / ruin plain with metal ruins.
- **VFX:** mesh — dark rolling cloud disc at 9 m with internal violet flicker; particles — GPU rain streaks inside the
  cylinder, splash rings; ribbons — vertical branching bolts + low horizontal arcs skimming between wet enemies;
  ground — wet-sheen decal (specular boost) + hexagonal electric ripple when arcs travel; light — one pooled flash
  light per bolt (re-used), violet ground glow; screen — flash per bolt capped 2 Hz, no shake; audio — rain bed loop +
  crack + rolling thunder. Palette #4FC3F7, #D8F6FF, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 580 / 120.

#### 3 · `whiteout` — "백색 폭풍" Whiteout · Ice + Wind · S
- **Fantasy:** a wall of blizzard rolls across the battlefield and shoves the horde back.
- **Mechanic:** a **Blizzard Front** — a band that sweeps outward bulldozing non-elites with it, stacking Chill;
  enemies pinned against obstacles take extra damage; ranged enemies inside or within 8 m behind it are **Blinded**;
  enemy projectiles entering the band are destroyed. Enemies Frozen inside are carried and take +50% from the band.
- **Targeting:** Aim toward Densest within 14 m; band spawns 4 m ahead, perpendicular to the direction.
- **Numbers:** F1 cd 6.5 s · band 18 × 4 m, travels 22 m at 5 m/s · push 5 m/s (elite 1.5, boss 0) · 10 dmg per 0.5 s
  + 1 Chill per 0.5 s while inside · pinned 25 dmg (once per enemy per cast) · Blind 3 s · F2: width 22 m; leaves
  **Snowdrift** `[G]` behind it (3 s, −40% enemy speed) · F3: at the end of travel the front implodes into an **Ice
  Squall** (r6, 70 dmg, Freezes non-elites at ≥ 3 Chill); a second front (50% size) sweeps behind the player.
- **Split / statuses:** Ice 60 / Wind 40 · Chill/Freeze, Knockback, Blind.
- **Matchups:** + charger (bulldozed), ranged (blinded + projectile wipe), swarm · − elite (low damage), splitter
  (pushing doesn't kill), shielded.
- **World / weather:** puddles crossed freeze into ice sheets; fires crossed are extinguished; `poisonCloud` crossed is
  carried along with the band; passing a `heat` vent halves Chill on that cast. 한파: +1 extra Chill per tick.
  열풍: the band cannot Freeze. 짙은 안개: Blind range +4 m. 강풍: +30% travel downwind. Best in canyons/corridors
  (pins against walls).
- **VFX:** mesh — layered noise-plane snow wall with embedded ice-crystal cards; particles — dense horizontal snow
  streaks and swirling flakes; ribbons — wind streaks along the leading edge; ground — frost-creep decal trailing
  behind; light — local fog tint shift (no pooled light); screen — soft white vignette pulse when the band passes the
  player, slight desaturation; audio — howling bed + crystalline tinkles. Palette #BEEBFF, #6FC8FF, #D8FFF2.
- **Budget:** ≈ 480 / 70 (control fusion).

#### 4 · `plagueFlood` — "역병의 홍수" Plague Flood · Water + Poison · S
- **Fantasy:** a poisoned flood spills out and runs through the low ground, drowning everything it reaches.
- **Mechanic:** a **Source** releases **Flood Cells** (circles) that spread step by step, preferring lower elevation and
  directions with enemies — the union is the flood. Enemies wading in it are Wet, poisoned and slowed, and drift
  along the flood's **Current** (downhill vector or weather wind). Implementation: each 0.3 s spawn one cell adjacent
  (2.5–3.5 m) to a random existing cell, scored by (−height × 2 + enemies within 3 m); all cells share one lifetime.
- **Targeting:** Densest(4) within 12 m, nudged to the lowest point within 3 m.
- **Numbers:** F1 cd 8 s · 12 cells r2.5, 7 s · `[G]` tick 6 dmg per 0.5 s · +1 Poison per 0.5 s (cap 12; this spell's
  stacks deal 2.4 dps) · −30% speed · current drift 1.2 m/s · F2: 16 cells; enemies dying in the flood add +2 stacks to
  all enemies within 3 m · F3: at 5 s the flood **rises** (cells r+1 m) and every enemy inside takes 2 × stacks (not
  consumed).
- **Split / statuses:** Water 40 / Poison 60 · Wet, Poison, slow.
- **Matchups:** + swarm, splitter (fragments land in the flood), charger (slowed) · − floating (ground-only),
  ranged on high ground, elite (needs time).
- **World / weather:** natural puddles are absorbed (+1 cell each); the flood counts as `wet`+`corrosive`: Lightning on
  it → Conductive Surge over all Wet enemies inside (cap 12); Fire on it → toxic steam cloud r3 (+1 stack/0.5 s, 4 s);
  Ice on it → cells freeze into **toxic ice** (enemies on them Frozen 1 s, flood ends). 폭우: +4 cells, +2 s. 열풍:
  −30% duration but leaves steam clouds. 한파: cells freeze partially (extra −20% speed). Best in canyon/corridors and
  terraced worlds; weakest on flat plazas.
- **VFX:** mesh — per-cell water planes blended by an SDF-union shader (murky teal-green, foam edges, flow normal map
  aligned to the current); particles — bubbles, toxic spray at the front; ribbons — current streaks along the drift
  vector; ground — wet darkening + green stain that remains 3 s; light — sickly green ground glow sprites; screen —
  none (readability); audio — rushing water, bubbling, low gurgle. Palette #4FC3F7 → #9BE23C, foam #D9F25A,
  #2F4A12.
- **Budget:** ≈ 600 / 110.

#### 5 · `magmaEruption` — "용암 분출" Magma Eruption · Fire + Earth · S
- **Fantasy:** the ground opens into volcanic vents that bombard the horde and reshape the battlefield.
- **Mechanic:** **Vents** erupt under clusters, then lob lava bombs at nearby enemies; bombs leave lava pools which
  **cool into basalt mounds** (temporary obstacles) — the arena gets new cover and chokepoints every cast.
- **Targeting:** vents at the Densest(3) points within 14 m, ≥ 5 m apart; bombs at random enemies within 8 m of a vent.
- **Numbers:** F1 cd 7 s · 2 vents · eruption r2 (0.5 s telegraph): 60 dmg + Stagger + Airborne 0.4 s · each vent lobs
  5 bombs over 2 s: r1.8, 30 dmg + Burn 6 dps · **Lava Pool** `[G]` r1.8, 3 s, 18 dps · pool → **Basalt Mound**
  (`obstacle` r1.0, 6 s; elites smash through) · F2: 3 vents, 6 bombs each · F3: **Pyroclasm** — mounds within 8 m of a
  new eruption burst (r2.5, 45 dmg, Burn) instead of lingering; consecutive vents are joined by a **lava river**
  (`capsule` width 1.2 m, 3 s, 20 dps `[G]`).
- **Split / statuses:** Fire 55 / Earth 45 · Burn, Stagger, Airborne.
- **Matchups:** + swarm, elite (eruption + several bombs), charger (mounds block lanes), splitter (pools) · − floating
  (pools are ground-only), ranged (bombs only land near vents).
- **World / weather:** `flammable` near pools ignites; bombs into puddles cause steam bursts (Blind ranged 2 s); a
  `heat` vent within 10 m of a target becomes an extra free vent each cast; eruptions shatter `destructible` rubble
  into shrapnel. 폭우: pools cool 2× faster (more mounds, less DoT). 열풍: pools +50% duration. 한파: mounds last
  2×. Best on open plain/plaza; in corridors mounds can choke paths (risk to the player too: mounds never spawn within
  2 m of the player).
- **VFX:** mesh — crater mouth with lava shader, bombs as crusted glowing rocks, mounds as cooled basalt with fading
  emissive cracks; particles — ash, sparks, chunk debris; ribbons — smoke trails behind bombs; ground — glowing crack
  decal cooling to dark basalt; light — pooled orange light per vent; screen — small directional shake per eruption,
  heat haze above pools; audio — rumble, deep boom, sizzle. Palette #FF5A1F, #FFB84A, #C98B4B, #3A2716.
- **Budget:** ≈ 560 / 160.

#### 6 · `emSingularity` — "전자기 특이점" Electromagnetic Singularity · Lightning + Gravity · S
- **Fantasy:** a magnetic core harpoons enemies with lightning, reels them in, then smashes them together.
- **Mechanic:** a stationary **Magnetic Core** fires lightning **Tethers** at nearby enemies; tethered enemies are
  reeled in and Shocked, and each tether line burns anything it sweeps across. After 3 s the polarity **flips**: all
  tethered enemies are yanked into the core and **Discharge** together; snapping tethers arc to neighbours.
- **Targeting:** Densest(5) within 14 m; tethers attach to the nearest untethered enemy within r8, one per 0.25 s.
- **Numbers:** F1 cd 6 s · max 8 tethers · reel 2 m/s · tethered: 20 dmg per 0.25 s · line contact (non-tethered,
  width 0.6 m) 20 per 0.25 s · Discharge r3: 40 + 12 per tethered (cap +120), Shock + Stagger · each snapped tether
  arcs once (30 dmg) · F2: **second-order tethers** — a tethered enemy also tethers its nearest neighbour within 4 m
  (max 16 total) · F3: after Discharge the core stays 2 s as a **Magnetar**: pulls `metal` enemies (Guardians,
  Constructs) ×2 and redirects enemy projectiles into itself.
- **Split / statuses:** Lightning 70 / Gravity 30 · Shock, Pull/Grounded, Stagger.
- **Matchups:** + elite (reeled and hit hard), floating (tethers ground them), ranged (reeled in), Arcane Constructs and
  Guardians (metal) · − swarm (8–16 cap), splitter (fragments spawn after Discharge).
- **World / weather:** `conductive` objects within r8 become tether anchors that arc to enemies within 4 m every 0.5 s;
  `pullable` rubble is drawn in and adds shrapnel at Discharge (+20 dmg r3 each, max 3); puddles become arc paths.
  마력 폭풍: +4 tethers. 폭우: tethered enemies are Wet → Discharge triggers Conductive Surge (depth 1). 저중력: reel
  +50%. Best on crystal-dense and metal-ruin worlds.
- **VFX:** mesh — metal ring core with spinning magnetic field-line torus shells; particles — iron-filing streams,
  sparks; ribbons — jagged violet tethers (noise-animated polylines), snap arcs; ground — concentric dashed field-line
  decal, scorch star at Discharge; light — pulsing violet pooled light, flash at Discharge; screen — lensing on the
  core, shockwave + 1-frame hit-stop at Discharge; audio — rising hum + crackle + thunderous snap. Palette #E9E4FF,
  #7C6CFF, #FF7AE0, #2B1B6B.
- **Budget:** ≈ 520 / 190.

#### 7 · `crystalGlacier` — "수정 빙하" Crystal Glacier · Ice + Earth · S
- **Fantasy:** a crystalline glacier grows out of the ground as a wall, swallowing whoever stands in its path.
- **Mechanic:** a **Growing Wall** grows segment by segment from its centre outward; it is an `obstacle` for enemies and
  their projectiles; enemies overlapping a new segment are **Encased** (Frozen inside the wall). The wall is
  `reflective` (Light beams refract) and at the end **shatters outward** away from the player.
- **Targeting:** perpendicular to the direction of Densest within 12 m; centre at half the distance (3–6 m).
- **Numbers:** F1 cd 8 s · 2 m segments every 0.15 s up to 14 m, height 3 m, thickness 1 m, life 6 s · growth contact
  40 dmg + 2 Chill · Encase 1.5 s (elite: +3 Chill) · shatter cone r6 in front, 50 dmg + Chill · F2: the wall grows as
  an **arc** (120° at r5 around the player, ≈ 18 m); Encased enemies take +50% from the shatter · F3: **two walls**
  (front + back at 60% length) forming a corridor; every 1.5 s each segment fires a perpendicular **crystal spike**
  outward (2 m, 30 dmg, Chill).
- **Split / statuses:** Ice 50 / Earth 50 · Chill/Freeze, Stagger on shatter.
- **Matchups:** + charger (they smash into the wall: 30 dmg + Stagger), ranged (projectiles blocked), swarm (choke) ·
  − elite, floating above 2.5 m (Constructs pass over; Wisps at ~1.5 m are blocked), splitter.
- **World / weather:** reflective → Light beams and Prism shards refract off it; puddles under it freeze; an adjacent
  `heat` vent halves its life; Lightning hitting the wall charges it for 3 s (arcs to adjacent enemies 15 per 0.5 s).
  한파: life +50%. 열풍: life −30%, shatter +30%. 수정 공명: every beam/chain gains +1 bounce off it. Best in
  canyon/corridors and split-islands bridges (blocks a bridge entirely).
- **VFX:** mesh — hex-faceted crystal segments with refraction/fresnel and inner blue glow, ochre rock roots at base;
  particles — frost mist and ice chips while growing; ribbons — glint sweep along the top edge; ground — frost creep +
  rock crack decal along the base; light — cool blue ground-glow strip; screen — shatter shockwave + 1-frame hit-stop;
  audio — crystalline grinding (pitch rises per segment), heavy shatter. Palette #BEEBFF, #6FC8FF, #C98B4B, #E6C27A.
- **Budget:** ≈ 420 / 90 (defensive control).

#### 8 · `artificialSun` — "인공 태양" Artificial Sun · Light + Gravity · S
- **Fantasy:** you carry a tiny star whose planets plough through the horde.
- **Mechanic:** a miniature **Sun** hovers 4 m above the player; **Planets** orbit it on two rings crossing the field
  and deal contact damage, dragging enemies near their path into it. The Sun fires **Solar Rays** at the Strongest
  enemy and periodically **Flares** (purging nova).
- **Targeting:** Self (persistent); rays Strongest within 12 m.
- **Numbers:** F1 persistent · 3 planets (2 on r5, 1 on r8; 1 rev per 3 s / 5 s) · planet r0.8: 30 dmg per contact
  (each enemy once per 0.6 s per planet), drag 1 m toward the path within 2 m · ray every 0.5 s: 45 dmg · Flare every
  6 s: r8, 60 dmg + Purge + Exposed (+15%, 3 s) · F2: 4 planets; planet contact Grounds floaters for 2 s · F3: the Sun
  pulls all enemies within r10 toward the r6.5 orbit band at 0.8 m/s (keeps enemies in the planets' paths); Flare
  ×1.5 and every 3rd Flare leaves a **Corona** (annulus r6–8, 3 s, 20 dps).
- **Split / statuses:** Light 70 / Gravity 30 · Purge, Exposed, Grounded.
- **Matchups:** + elite (rays), shielded (Purge), floating (grounded) · − charger (they reach you), swarm only
  moderate, splitter.
- **World / weather:** `reflective` crystals in a planet's path add a refracted ray (one per crystal per second);
  `mana-active` devices within r8 are charged (Light × mana device world reaction). 한낮: rays +1 target. 저중력:
  orbit radii +20%. 일식 (time): Flares also Curse. Best on central plaza / open plain.
- **VFX:** mesh — sun sphere with turbulent plasma shader inside a faint lensing shell; planets as small faceted gold
  bodies with indigo cores; particles — solar prominence arcs, orbit dust; ribbons — planet trails gold → pink, ray
  beams; ground — thin golden orbit-ring decals + sun-glow pool; light — the Sun is the one dedicated dynamic light
  (no shadows); screen — lens flare and lensing distortion; audio — drone + harmonic chord, flare whoosh. Palette
  #FFF3B0, #FFD35A, #FF7AE0, #2B1B6B.
- **Budget:** ≈ 480 / 200.

#### 9 · `eventHorizon` — "사건의 지평선" Event Horizon · Dark + Gravity · S
- **Fantasy:** a black disc that slows time and erases whatever falls in.
- **Mechanic:** a drifting disc with two zones. **Dilation** (outer): enemies move/attack 40% slower, enemy projectiles
  bend toward the disc and are absorbed. **Horizon** (core): non-elites that reach it below the **Erase threshold**
  (% of HP + shield) are erased instantly; everything else takes ticking damage and Curse. Each erase raises the
  threshold.
- **Targeting:** Densest(6) within 14 m; drifts 1 m/s toward Densest.
- **Numbers:** F1 cd 9 s · life 6 s · Dilation r8, pull 1.5 m/s · Horizon r2.5: 30 dmg per 0.5 s + Curse · Erase
  threshold 35% (+1% per erase, cap +15%) · elites never erased: 3% max HP per 0.5 s (cap 120 per tick) · bosses: tick
  only · F2: on expiry emits **Hawking Radiation** (r8 nova, 80 dmg + Curse) · F3: threshold 45%; enemy support auras
  inside r8 are disabled.
- **Split / statuses:** Dark 60 / Gravity 40 · Curse, Pull/Grounded, Slow.
- **Matchups:** + swarm, splitter (erased splitters do **not** split), ranged (projectiles absorbed), floating ·
  − elite/boss (no erase), shielded (shield counts toward the threshold).
- **World / weather:** `pullable` rubble is absorbed; `mana-active` devices within r8 overload (Dark × mana device);
  light-source props are dimmed (visual only). 차원 불안정: threshold +5% but the disc jitters 2 m every second.
  저중력: pull ×1.5. 일식 (time): life +2 s. Best everywhere vs splitter-heavy ecologies.
- **VFX:** mesh — pure black disc (depth-written, inverted glow) with a bright violet-pink accretion ring and photon
  ring; particles — matter streaking inward on spirals; ribbons — spiral infall ribbons; ground — darkened decal with
  radial streaks; light — darkening sprite + pink rim light; screen — strong screen-space lensing within r8, slight
  motion smear on dilated enemies; erase = 0.3 s silhouette stretch ("spaghettify") then vanish; audio — sub drone,
  reversed whoosh per erase. Palette #0A0414, #1A0B2E, #9D4EDD, #FF7AE0.
- **Budget:** ≈ 560 (counting erases) / 90.

#### 10 · `venomHurricane` — "맹독 허리케인" Venom Hurricane · Poison + Wind · S
- **Fantasy:** you stand in the calm eye of a poisonous hurricane whose arms sweep the field.
- **Mechanic:** three curved **spiral arms** (gas bands) rotate around the player from r2 to r12. Each crossing damages,
  stacks Poison and shoves enemies tangentially (they pile up between arms). The **Eye** (r2) is calm. Poison clouds
  (own or world) within r12 are sucked into the arms, widening them.
- **Targeting:** Self.
- **Numbers:** F1 cd 10 s, active 6 s · 3 arms (`capsule` polyline of 4 segments, width 2 m), 90°/s · per crossing 16
  dmg + 2 Poison stacks (cap 12) + 2 m tangential push · each absorbed cloud +0.5 m width (cap +2 m) · F2: 4 arms,
  120°/s; enemies inside an arm > 1 s are Airborne 0.5 s · F3: active 8 s; on end the arms **disperse** into cloud
  lines (`zone` capsules, 8 s, +1 stack per 0.5 s).
- **Split / statuses:** Poison 60 / Wind 40 · Poison, Knockback, Airborne.
- **Matchups:** + swarm, charger (spun aside), floating (wind hits air), splitter (stacks) · − elite (low single),
  shielded, ranged beyond 12 m.
- **World / weather:** absorbs `poisonCloud`s; Fire hitting an arm detonates that arm segment (r2 every 2 m, 40 dmg,
  costs 1 s of duration) — fire + poison gas world rule; 강풍: arms +3 m long but the rotation centre skews downwind
  by 2 m. 폭우: −1 stack per crossing. 짙은 안개: arm width +1 m. Best on open plain / plaza.
- **VFX:** mesh — large spiral sheet meshes with scrolling noise, translucent green; particles — spores, leaves and
  grit; ribbons — mint streaks along arm edges; ground — spiral shadow decal + calm-eye ring; light — cheap green glow
  sprites along arms; screen — slight radial blur at the eye; audio — howling wind with a bubbling chorus layer.
  Palette #9BE23C, #D9F25A, #8FE8CF, #2F4A12.
- **Budget:** ≈ 560 / 80 (uptime-adjusted).

#### 11 · `thermalShock` — "열충격" Thermal Shock · Fire + Ice · S
- **Fantasy:** freeze them solid, then heat them until they crack apart.
- **Mechanic:** two-phase **mark-and-detonate**. **Cold Phase**: a frost burst applies Chill and a **Thermal Mark**.
  **Heat Phase** (same spot, 0.8 s later): a flame burst **Fractures** every marked enemy (big hit + % max HP + shards).
  Shards mark what they hit, which the next Heat Phase detonates. Frozen marked enemies fracture for double. This
  spell's Fire hits never trigger the generic Thermal Crack reaction (replaced by Fracture).
- **Targeting:** Densest(5) within 12 m.
- **Numbers:** F1 cd 3.5 s · r5 · Cold: 20 dmg + 3 Chill + Mark (3 s) · Heat: 25 dmg; Fracture 50 + 6% max HP (elite
  2%, boss 0.5%) and 3 shards (4 m, 15 dmg, mark) · F2: each cast runs **2 cycles** (second cycle at the next densest
  point) · F3: a Fracture on an enemy with ≥ 3 Chill immediately fractures marked neighbours within 3 m (max 6 per
  cycle).
- **Split / statuses:** Fire 50 / Ice 50 · Chill/Freeze, Burn (Heat phase only on non-marked enemies).
- **Matchups:** + elite (% max HP), swarm · − splitter (burst creates fragments at once), charger (static spot),
  shielded (% damage applies to HP only after the shield).
- **World / weather:** puddles in r5 steam-burst then refreeze into ice sheets; a `heat` vent within the area gives the
  Heat Phase +2 m radius. 한파: Cold Phase +1 Chill. 열풍: Heat Phase +20%. 폭우: Wet enemies Flash-Freeze in the
  Cold Phase. Neutral terrain.
- **VFX:** Phase 1 — mesh: blue frost dome flash + hex shard ring; Phase 2 — orange flame bloom erupting through
  cracks; particles — ice chips → steam puffs, embers; ribbons — glowing red crack lines through blue ice on marked
  enemies; ground — frost decal that cracks and glows orange; light — one pooled light switching blue → orange; screen
  — 2-frame hit-stop on a fracture cluster, steam distortion; audio — icy crackle → sizzle-boom. Palette #BEEBFF,
  #6FC8FF → #FFB84A, #FF5A1F.
- **Budget:** ≈ 520 / 200.

#### 12 · `eclipse` — "일식" Eclipse · Light + Dark · S
- **Fantasy:** a portable eclipse — a ring of sunfire around a heart of shadow, flashing at totality.
- **Mechanic:** a hovering disc projects an `annulus`: **Umbra** (inner, Dark: Curse + damage) and **Corona** (outer,
  Light: Purge + damage). The umbra **breathes** between small and large; at full size (**Totality**) every Cursed
  enemy within the corona suffers an **Eclipse Flare** that consumes Curse (this is the spell's own fixed version of
  Purging Flare; generic Purging Flare cannot trigger from this spell).
- **Targeting:** Densest(6) within 12 m.
- **Numbers:** F1 cd 8 s · life 8 s · umbra radius oscillates 1.5 ↔ 4.5 m (period 4 s), corona out to r6 · umbra 20
  per 0.5 s + Curse · corona 14 per 0.5 s + Purge · Totality every 4 s: Flare 40 + 2% max HP (elite 1%, boss 0.3%),
  per-target ICD 1.5 s · F2: the disc drifts toward the Strongest within 12 m at 1.5 m/s · F3: **two discs** orbiting
  each other at 3 m with opposite breathing → a totality every 2 s.
- **Split / statuses:** Light 50 / Dark 50 (umbra 100% Dark, corona and Flare 100% Light) · Curse, Purge.
- **Matchups:** + shielded and support (Purge), elite (Flare) · − swarm only moderate, charger, splitter.
- **World / weather:** `mana-active` devices within r6 flip (Dark × device); `reflective` crystals inside the corona
  fire light beams (1 per 2 s). Time-of-day 일식: all radii +1 m and totality every 3 s. 한낮: corona +20%. 푸른 밤 /
  별밤: umbra +20%.
- **VFX:** mesh — black disc with a blazing golden corona-ring shader (streamers); particles — golden motes in the
  corona, violet wisps in the umbra; ribbons — corona streamers; ground — annulus decal, inner inverted dark, outer
  gold; light — gold ring glow + darkening sprite; screen — at totality a global −15% exposure dip for 0.2 s then a
  flash (rate-limited); audio — choir pad + low hum, totality chime. Palette #FFF3B0, #FFD35A, #1A0B2E, #9D4EDD.
- **Budget:** ≈ 460 / 180.

### 3.2 Tier A

#### 13 · `plasmaOrb` — "플라스마 구체" Plasma Orb · Fire + Lightning · A
- **Fantasy:** a ball of plasma that pinballs through the horde, getting hotter with every hit.
- **Mechanic:** **ricochet**: the orb bounces enemy → enemy (nearest within 8 m not hit in the last 0.3 s) and off
  obstacles/walls when no enemy is in range. Each bounce **charges** it (+8% damage, +0.05 m radius) and sparks an arc
  to one random enemy within 4 m. After the last bounce it **Overloads** (explosion scaled by bounces).
- **Targeting:** Nearest within 12 m.
- **Numbers:** F1 cd 3.0 s · 1 orb, 16 m/s, 12 bounces · bounce 28 dmg + Burn 5 dps + Shock · arc 30% · Overload r3.5:
  40 + 5 per bounce · F2: 2 orbs; orbs passing within 1.5 m of each other exchange an arc and both gain +1 bounce ·
  F3: Overload leaves a **Plasma Pool** `[G]` r3, 2.5 s (25 dps, Shock every 1 s).
- **Split / statuses:** Fire 50 / Lightning 50 · Burn, Shock (Overload reaction possible from other spells).
- **Matchups:** + elite (bounces back and forth between the elite and neighbours), swarm, corridors · − splitter,
  very sparse waves (bounces wasted on walls).
- **World / weather:** `conductive` objects are valid bounce targets and add +2 bounces; `flammable` ignites on
  bounce; bouncing on a puddle triggers puddle × Lightning. 마력 폭풍: +4 bounces. 폭우: Burn halved. Best in
  canyons/corridors (wall bounces).
- **VFX:** mesh — crackling sphere (violet fresnel shell over orange core) visibly growing; particles — spark burst per
  bounce; ribbons — hot trail orange → violet, arc polylines; ground — scorch dot per bounce; light — pooled light
  following the orb; screen — micro flash per bounce, shockwave on Overload; audio — zap-thump per bounce with rising
  pitch. Palette #FFB84A, #FF5A1F, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 420 / 220.

#### 14 · `steamGeyser` — "증기 간헐천" Steam Geysers · Fire + Water · A
- **Fantasy:** scalding geysers hidden under the ground, waiting for something to step on them.
- **Mechanic:** plants **geyser runes** (proximity mines). An enemy stepping on one triggers a **Steam Eruption** that
  launches it, then the geyser vents a **Steam Column** that blocks enemy projectiles. Runes are planted around the
  densest cluster and on the player's path from 2 s ago (covers kiting lanes).
- **Targeting:** 4 runes on a loose ring (r4) around Densest within 12 m + 2 runes on the player's past position.
- **Numbers:** F1 cd 4.0 s · arm 0.5 s · life 10 s · max 12 · trigger r1.2 · eruption r2.5: 45 dmg + Airborne 0.8 s
  (non-elite) + Wet + Scald (Burn 6 dps) · column r2, 2 s, 10 dps, blocks enemy projectiles · F2: an eruption triggers
  other runes within 4 m (0.1 s apart) · F3: launched enemies land with a **Scald Splash** (r2, 25 dmg); +2 runes per
  cast.
- **Split / statuses:** Water 50 / Fire 50 · Wet, Burn, Airborne. (Its own Wet+Burn never triggers Steam Burst.)
- **Matchups:** + charger (runs over mines), swarm, elite (repeated triggers) · − floating (does not trigger runes;
  eruptions still hit them), ranged (they stand still).
- **World / weather:** runes placed on puddles get +50% radius; a rune on a `heat` vent becomes permanent for its life
  (re-arms every 2 s). 폭우: eruption r+0.5. 열풍: Scald +30%. 한파: columns freeze into ice pillars (obstacle 3 s).
  Best in corridors and on bridges.
- **VFX:** mesh — teal rune disc with orange crack glyphs, steam column (noise cylinder); particles — droplets, steam
  puffs; ground — glowing rune decal, wet ring after; light — small sprite glow per armed rune; screen — heat
  distortion around columns; audio — hiss + whoomp. Palette #4FC3F7, #D8F6FF, #FFB84A.
- **Budget:** ≈ 460 / 120.

#### 15 · `meteorFall` — "유성 낙하" Meteor Fall · Fire + Gravity · A
- **Fantasy:** a gravity lens drags the horde together, then a meteor lands on the pile.
- **Mechanic:** single big impact with **pre-pull**: a lens telegraph pulls enemies into the impact zone; a meteor hits;
  a crater remains burning, its raised rim slowing enemies.
- **Targeting:** Densest(7) within 16 m.
- **Numbers:** F1 cd 6 s · telegraph 1.2 s: pull r7 at 3 m/s, Grounded · impact r4.5: 160 dmg + Burn 10 dps + Stagger
  + Crush (3 s) · **Crater** `[G]` r4.5, 5 s: 20 dps, −30% speed · F2: 3 **fragments** strike the 3 next-densest
  points within 10 m 0.6 s later (r2.5, 60 dmg) · F3: impact r5.5; at the moment of impact everything within r10 is
  pulled 3 m inward first.
- **Split / statuses:** Fire 60 / Gravity 40 · Burn, Stagger, Crush, Grounded. Heavy (Shatter).
- **Matchups:** + elite, swarm, floating (grounded), splitter (crater) · − charger (escapes telegraph), ranged spread.
- **World / weather:** destroys `destructible` objects in r4.5 (shrapnel); `pullable` rubble pulled in adds 30 each;
  ignites `flammable`. 저중력: telegraph 1.5 s, pull +50%. 별밤 (time): +1 fragment.
- **VFX:** mesh — molten-crust meteor, sky lens ring (player palette telegraph, never hostile magenta); particles —
  burning debris, ash cloud; ribbons — smoke trail from the sky; ground — telegraph circle → crater decal with cooling
  lava; light — big impact flash light; screen — strong but brief shake (0.25 s), shockwave; audio — descending whistle
  + boom. Palette #FF5A1F, #FFB84A, #2B1B6B, #FF7AE0.
- **Budget:** ≈ 500 / 220.

#### 16 · `solarFocus` — "태양 초점" Solar Focus · Fire + Light · A
- **Fantasy:** sun mirrors in the sky focus into a burning point that wanders across the battlefield.
- **Mechanic:** **converging rays**: mirrors around the player converge their rays on one **Focal Point** that wanders
  toward clusters. The focal point burns hottest the longer it stays on the same enemy (ramp). The rays themselves are
  lines that damage anything crossing them.
- **Targeting:** focal point starts on the Strongest within 14 m, then moves toward Densest at 3 m/s, staying on an
  elite if one is within 2 m.
- **Numbers:** F1 cd 7 s · active 5 s · 4 mirrors at r10, 6 m high · focus core r2: 12 dmg per 0.2 s (+10% per second
  on the same enemy, cap +100%) + Burn · halo r4: 30% · each ray `capsule` (mirror → focus, width 0.5 m): 12 per 0.25 s
  · F2: 6 mirrors; shields under the core are Purged · F3: at the end the focus **Overheats**: r5, 120 dmg + Burn.
- **Split / statuses:** Fire 50 / Light 50 · Burn, Purge.
- **Matchups:** + elite, shielded, slow enemies · − swarm (moderate), charger, splitter.
- **World / weather:** a `reflective` crystal crossed by a ray becomes an extra mirror; `flammable` under the focus
  ignites instantly. 한낮: +1 mirror. 짙은 안개: halo r+2. 폭우: ramp halved.
- **VFX:** mesh — hovering golden mirror discs, converging beam meshes; focus as a white-hot disc; particles — sparkles
  along rays, smoke at the focus; ground — burning spot decal + golden ring; light — focal point light; screen — lens
  flare at the focus, heat haze; audio — rising tone + crackle. Palette #FFF3B0, #FFD35A, #FFB84A, #FF5A1F.
- **Budget:** ≈ 380 / 260.

#### 17 · `blackFlame` — "흑염" Black Flame · Fire + Dark · A
- **Fantasy:** a cursed fire that cannot be put out and grows stronger every time its host dies.
- **Mechanic:** **contagion jump + snowball**: Black Flame (BF) is a DoT that ignores extinguishing (Water/steam/rain)
  and carries Curse. When a host dies the flame **leaps** to nearby enemies and gains a **tier**. Elite hosts radiate BF
  to adjacent enemies.
- **Targeting:** black fireball at the Strongest within 14 m.
- **Numbers:** F1 cd 3.0 s · BF 14 dps, 6 s (refresh on tier-up) + Curse · leap to 2 nearest within 6 m · +25% dps per
  tier, cap tier 6 · elite hosts emit BF tier 1 to enemies within r2 every 2 s · heal 1 HP per leap (cap 3/s) ·
  F2: leap to 3, range 8 m · F3: a tier-6 host's death causes a **Soulfire Burst** (r3, 80 dmg, BF tier 1 to all hit).
- **Split / statuses:** Fire 50 / Dark 50 · Black Flame (counts as Burn for reactions and Kindling), Curse.
- **Matchups:** + swarm (snowball), splitter (fragments catch it), elite (radiating host) · − sparse waves, bosses
  (no deaths to leap from).
- **World / weather:** `flammable` objects catch black fire (8 s, Curse aura r2); `mana-active` device × Dark
  applies. 폭우: normal Burn halved but BF unaffected. 열풍: leap range +2 m. 푸른 밤 / 별밤: tier cap 7.
- **VFX:** mesh — inverted-colour flame shells (black core, violet-magenta edge) parented to host enemies; particles —
  dark embers rising with violet sparks; ribbons — leap arcs (black streak, magenta rim); ground — dark-purple burn
  decals; light — darkening sprite + violet rim; screen — faint vignette pulse at tier 6; audio — low crackle +
  whisper layer. Palette #1A0B2E, #9D4EDD, #FF5A1F accent.
- **Budget:** ≈ 520 (snowball) / 120.

#### 18 · `blazingBile` — "맹화 독액" Blazing Bile · Fire + Poison · A
- **Fantasy:** spew volatile bile over the horde, then watch the coating ignite in a chain of explosions.
- **Mechanic:** **cone breath + delayed chain ignition**: a spray coats enemies (**Volatile**: Poison + fuel marker) and
  the ground; 1 s after the spray ends the coating ignites — each coated enemy explodes, and an explosion instantly
  ignites coated neighbours (spell-internal chain, cap 30 per cast). Other fire spells hitting a Volatile enemy early
  trigger the generic Toxic Detonation instead; this spell's own ignitions never do.
- **Targeting:** Best direction of a 50° sector, 8 m.
- **Numbers:** F1 cd 3.5 s · spray 1.2 s, 50° × 8 m · +4 Poison stacks + Volatile · ignition r2: 20 + 4 × stacks
  (consumes half the stacks) + Burn · 6 oily ground spots r1 → fire pools `[G]` 3 s (12 dps) · F2: 70° × 10 m; sprays
  twice (second rotated 30°) · F3: each ignition leaves **Toxic Smoke** r3 for 4 s (+1 stack per 0.5 s).
- **Split / statuses:** Poison 50 / Fire 50 · Poison, Burn.
- **Matchups:** + swarm, charger (frontal), elite (stacks) · − splitter (fragments after ignition), ranged (8 m reach).
- **World / weather:** `poisonCloud`s in the cone become fuel (explode r3, 50 dmg on ignition); coated `flammable`
  objects burn 2× longer. 강풍: cone bends downwind, +3 m. 폭우: Wet enemies ignite only with ≥ 6 stacks.
- **VFX:** mesh — viscous spray sheet (noise-driven liquid cone) in yellow-green; ignition = rolling fireballs;
  particles — droplets, then flames and black smoke; ground — oily green decal turning to scorch; light — chained
  orange flashes (pooled, max 3 simultaneous); screen — small rate-limited shakes; audio — spray hiss + popping booms.
  Palette #9BE23C, #D9F25A, #FF5A1F, #FFB84A.
- **Budget:** ≈ 560 / 130.

#### 19 · `abyssGate` — "심연의 문" Abyss Gate · Water + Dark · A
- **Fantasy:** a whirlpool portal swallows the enemies in front of you and spits them out where your traps are.
- **Mechanic:** **portal displacement**: **Gate A** (intake) opens in front of the player; a dark current drags
  non-elites into it; they emerge from **Gate B** (outfall), placed by priority inside one of the player's damage
  zones (fields, floods, singularities, pits…), else a world hazard, else the densest point ≥ 12 m away. Elites are
  only slowed and Cursed.
- **Targeting:** A at 4 m toward the nearest threat cluster; B as above.
- **Numbers:** F1 cd 7 s · life 5 s · A r2.5, current r4 at 3 m/s · teleported: 40 dmg + Wet + Curse + Disoriented
  (−50% speed 1 s) · cap 12 teleports per cast · F2: B throws arrivals 4 m in random directions (20 dmg collisions) ·
  F3: on closing, B erupts an **Abyssal Geyser** r4: 30 × teleported count (cap 300).
- **Split / statuses:** Water 50 / Dark 50 · Wet, Curse, Disoriented.
- **Matchups:** + chaser/charger (diverted), swarm when combined with zones · − ranged (they don't walk in), elite.
- **World / weather:** B prefers hazards: lava, spikes, corrosive pools, puddles (arrivals land Wet), Collapse zones.
  폭우: gate r+0.5. 차원 불안정: B relocates randomly every 1.5 s, teleport cap +50%.
- **VFX:** mesh — vertical whirlpool portals (water ring, black centre) linked by a faint underground current line;
  particles — droplets, dark wisps; ribbons — swirl ribbons; ground — whirlpool decal; light — teal-violet glow
  sprites; screen — warp distortion at gates; audio — whoosh + gulp. Palette #0B4A6B, #4FC3F7, #1A0B2E, #9D4EDD.
- **Budget:** ≈ 250 direct (large indirect via zones) / 60.

#### 20 · `crystalConductor` — "결정 전도체" Crystal Conductor · Ice + Lightning · A
- **Fantasy:** ice pylons spring up and weave an electric fence; frozen enemies become part of the circuit.
- **Mechanic:** **construct pylons + arc fence**: pylons connect by arcs to every pylon within 9 m; enemies Frozen
  inside the network become **conductor nodes** linked to the nearest pylon; pylons pulse lightning around themselves.
- **Targeting:** 4 pylons on a square (6 m spacing) centred on Densest within 12 m.
- **Numbers:** F1 cd 7 s · pylons r0.6, 8 s, max 4 · fence `tether` 20 per 0.25 s + 1 Chill per 0.5 s · pulse every 2 s:
  r3, 35 dmg + Shock · F2: +1 pylon; expiring pylons shatter (r3, 50 dmg, Freeze 0.8 s non-elite) · F3: conductor nodes
  also link to each other (max 6 nodes) — a spiderweb.
- **Split / statuses:** Ice 45 / Lightning 55 · Chill/Freeze, Shock (Crystal Conduct reaction on Frozen).
- **Matchups:** + charger (fences), swarm, floating (fence height 3 m) · − elite, ranged (stay outside).
- **World / weather:** `conductive` objects within 9 m join as nodes; puddles inside the square are electrified. 한파:
  +1 Chill per tick. 마력 폭풍: +2 pylons. 수정 공명: pylons last +4 s. Best on crystal-dense worlds.
- **VFX:** mesh — tall hexagonal ice pylons with violet electric cores; ribbons — animated arc fences; particles —
  frost sparks; ground — frost decal under pylons; light — violet-blue sprites; screen — none; audio — hum + crackle
  + chime on pulse. Palette #BEEBFF, #6FC8FF, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 480 / 130.

#### 21 · `stasisHex` — "정지의 저주" Stasis Hex · Ice + Dark · A
- **Fantasy:** a curse stops time in a bubble; every blow struck inside is held back, then released at once.
- **Mechanic:** **time stasis + stored damage**: enemies in the bubble are in **Stasis** (no movement/attacks, cannot
  die); all damage they take is **stored** and released when Stasis ends, amplified, as one hit (plus Curse).
- **Targeting:** Densest(4) within 12 m.
- **Numbers:** F1 cd 7 s · bubble r4 · Stasis 2.5 s (elite 1.0 s; boss immune → Chill +2 and Curse instead) · hex tick
  10 per 0.5 s (stored) · release ×1.3 (elite ×1.15) · F2: enemies killed by a release emit a shard nova (r2.5, 30
  dmg, Chill) · F3: bubble r5, release ×1.5; enemies in r5–7 slowed 40%.
- **Split / statuses:** Ice 50 / Dark 50 · Stasis, Curse, Chill.
- **Rules:** statuses applied during Stasis are queued and applied at release; reactions triggered during Stasis
  resolve at release with their stored damage (depth unchanged). DoT ticks are stored too.
- **Matchups:** + swarm with heavy AoE, charger, ranged (frozen mid-shot) · − elite/boss, splitter (mass release splits
  everything at once).
- **World / weather:** puddles inside freeze; enemy projectiles entering the bubble freeze in place and drop at
  release. 차원 불안정: Stasis ±0.5 s random. 한파: +0.5 s.
- **VFX:** mesh — glassy dark-ice sphere with rotating clock-rune ring; enemies inside get a frozen-time shader
  (desaturated blue-violet, animation frame held); particles — suspended motionless motes that shatter on release;
  ground — hex circle decal; light — violet-blue rim glow; screen — chromatic aberration inside the bubble, 3-frame
  hit-stop and one aggregated big damage number on release; audio — clock ticking slowing to silence, release crash.
  Palette #BEEBFF, #1C4F7A, #9D4EDD, #1A0B2E.
- **Budget:** ≈ 520 / 110.

#### 22 · `auroraVeil` — "오로라 장막" Aurora Veil · Ice + Light · A
- **Fantasy:** a curtain of aurora hangs before you, turning enemy fire back as shards of frozen light.
- **Mechanic:** **barrier arc + reflection**: a curtain arc follows the aim; enemy projectiles touching it are
  **reflected** back toward their source as ice-light shards; enemies crossing it are Chilled and Purged; it pulses a
  light ripple outward.
- **Targeting:** curtain centred on Aim at r6, turning at 90°/s.
- **Numbers:** F1 cd 9 s, active 6 s · arc 120° at r6 · reflected shard 40 dmg + Chill · crossing 25 dmg + 2 Chill +
  Purge (once per 0.5 s) · ripple every 2 s: 120° sector, 10 m, 30 dmg · F2: arc 180°; reflected shards pierce 2 ·
  F3: while the player is below 40% HP or the Ultimate is active the curtain becomes a full 360° ring; ripples Freeze
  non-elites at ≥ 3 Chill.
- **Split / statuses:** Ice 40 / Light 60 · Chill, Purge.
- **Matchups:** + ranged (core counter), shielded, charger (crossing chill) · − swarm, splitter.
- **World / weather:** `reflective` crystals within 3 m extend the arc by 3 m. 푸른 밤 / 별밤: ripple +20%. 한파:
  +1 Chill on crossing. Ecology with Hexwisps / Ring Orbs makes this a top pick.
- **VFX:** mesh — tall translucent curtain (vertical ribbon sheet, flowing aurora gradient mint → cyan → gold); particles
  — sparkles drifting upward; ground — faint light band decal; light — soft cyan-gold sprites; screen — none; audio —
  shimmering pad + bright "ping" per reflection. Palette #BEEBFF, #6FC8FF, #FFF3B0, #FFD35A (aurora tint #8FE8CF).
- **Budget:** ≈ 300 / 120 + reflected damage (ecology-dependent).

#### 23 · `thunderDiscs` — "뇌풍 원반" Thunder Discs · Lightning + Wind · A
- **Fantasy:** spinning storm discs fly out and back with lightning strung between them like a net.
- **Mechanic:** **boomerang + inter-disc arcs**: discs fly out in a fan and return; any two discs within 8 m are joined by
  a moving arc line, so the fan sweeps a triangle of lightning across the field.
- **Targeting:** fan centred on Aim.
- **Numbers:** F1 cd 2.5 s · 3 discs, fan ±40°, out 10 m at 14 m/s, back at 16 m/s · disc 18 per pass + knockback 1 m ·
  arcs 12 per 0.2 s + Shock · F2: 4 discs; on return they orbit once at r3 with arcs between them (a closing ring cage)
  · F3: a disc hitting a Shocked enemy splits in two (once per disc), the copy deflects 30°.
- **Split / statuses:** Lightning 60 / Wind 40 · Shock, Knockback.
- **Matchups:** + swarm, floating, charger · − elite, shielded.
- **World / weather:** `conductive` objects passed within 2 m become temporary arc nodes. 강풍: +3 m travel downwind.
  마력 폭풍: arc range +30%.
- **VFX:** mesh — spinning tri-blade discs, mint glow with violet sparks; ribbons — polyline arcs between discs and
  disc trails; particles — wind streaks, sparks; light — small violet sprites; audio — whirring + crackle. Palette
  #D8FFF2, #8FE8CF, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 460 / 110.

#### 24 · `flashRail` — "섬광 레일" Flash Rail · Lightning + Light · A
- **Fantasy:** a charged rail of light crosses the whole screen in an instant, forking lightning off everything it
  pierces.
- **Mechanic:** **instant railgun + perpendicular forks**: after a short charge, a full-length line hits everything at
  once; at every pierced enemy a fork bolt branches sideways (alternating sides). `reflective` objects bounce the rail
  once.
- **Targeting:** Best line(30, 1.2).
- **Numbers:** F1 cd 3.0 s · charge 0.4 s · rail 30 m × 1.2 m: 80 dmg + Purge + Shock · fork 6 m perpendicular,
  first enemy hit takes 40% (cap 10 forks) · F2: 2 rails (second-best line ≥ 30° apart) · F3: rails leave an **Ionized
  Line** for 2 s: any Lightning or Light hit on an enemy standing on it chains to +1 target.
- **Split / statuses:** Lightning 50 / Light 50 · Shock, Purge (×2 vs shields on the light half).
- **Matchups:** + elite, shielded, ranged (range), floating · − swarm (line only), charger (narrow).
- **World / weather:** crystal bounce; pierced `conductive` objects emit a fork ring r3. 짙은 안개: range 20 m.
  한낮: width +0.4 m. 마력 폭풍: charge 0.2 s.
- **VFX:** mesh — white-gold core cylinder in a violet sheath, dissolving after 0.3 s; ribbons — forks; particles —
  ionized motes along the line; ground — burnt line decal; light — chain of ground-glow sprites along the rail;
  screen — flash + 2-frame hit-stop + directional shake along the rail; audio — charge whine + crack. Palette
  #FFF3B0, #FFD35A, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 380 / 250.

#### 25 · `thunderRavens` — "뇌조 떼" Thunder Ravens · Lightning + Dark · A
- **Fantasy:** a flock of storm ravens circles you and dives on whatever you have cursed.
- **Mechanic:** **homing flock + mark cascade**: ravens dive on targets (Cursed > Marked > Strongest), Marking them; when
  3 ravens hit the same Marked target within 2 s it is **Stormed** (bolt + chain + Curse).
- **Targeting:** per raven, priority as above within 14 m.
- **Numbers:** F1 persistent · 6 ravens, each dives every 0.8 s: 20 dmg + Shock + Raven Mark (4 s) · Stormed: 60 dmg,
  chains to 3 within 5 m at 50%, Curse · F2: 8 ravens; raven kills spawn a temporary raven (6 s, max +4) · F3: Stormed
  chains apply Raven Mark (cascade).
- **Split / statuses:** Lightning 60 / Dark 40 · Shock, Curse.
- **Matchups:** + elite (focus), ranged (homing reach), floating · − swarm (low area), shielded.
- **World / weather:** none on objects (they fly). 강풍: +20% speed. 짙은 안개: unaffected by the targeting range cap.
  푸른 밤 / 별밤 / 일식: +1 raven.
- **VFX:** mesh — stylised raven silhouettes of dark smoke with violet lightning veins (instanced); particles —
  shadow feathers, sparks; ribbons — dive trails violet-black; light — tiny sprites; screen — flash on Stormed (rate
  limited); audio — synthesized caw (noise burst + formant) with crackle, thunder on Stormed. Palette #1A0B2E,
  #9D4EDD, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 300 / 240.

#### 26 · `fungalColony` — "독버섯 군락" Fungal Colony · Poison + Earth · A
- **Fantasy:** a toxic mushroom colony takes root and spreads across the battlefield by itself.
- **Mechanic:** **self-replicating constructs + network**: mushrooms puff spores when enemies come close; a puff may
  sprout a new mushroom nearby; poisoned enemies dying near a mushroom also sprout one. Mushrooms are soft obstacles
  (enemies push through at −50% speed).
- **Targeting:** 3 mushrooms at Densest points within 12 m.
- **Numbers:** F1 cd 4 s · mushroom r0.8, 12 s, max 18 · puff (trigger r1.5, per-mushroom cooldown 1.0 s): r2.5, 15 dmg
  + 3 stacks (height ≤ 2.5 m) · 25% chance per puff to sprout a new mushroom 3–4 m away · death with ≥ 5 stacks within
  r3 of a mushroom sprouts one · F2: **mycelium** — mushrooms within 5 m link; a puff triggers linked mushrooms 0.2 s
  later (cascade cap 6) · F3: expiring mushrooms burst (r3, 3 × stacks of enemies inside, cap 60 each).
- **Split / statuses:** Poison 70 / Earth 30 · Poison, slow.
- **Matchups:** + swarm, splitter, charger (slowed) · − floating above 2.5 m, ranged, elite (slow ramp).
- **World / weather:** mushrooms on `corrosive` tiles r+1; rubble piles sprout +1 mushroom when hit. 폭우: sprout 40%.
  열풍: life −30%. 짙은 안개: puff r+0.5. Best on canyon/corridor maps where enemies must pass the colony.
- **VFX:** mesh — bioluminescent mushrooms (3 instanced variants) with grow-in animation; particles — spore puffs;
  ribbons — glowing mycelium lines drawn as ground ribbons; ground — rot stain decals; light — green sprites; audio —
  soft pop + squelch. Palette #9BE23C, #D9F25A, #C98B4B, #2F4A12.
- **Budget:** ≈ 480 / 90.

#### 27 · `sinkhole` — "지반 함몰" Sinkhole · Earth + Gravity · A
- **Fantasy:** the ground caves in and the horde falls into the dark — then gets spat back out.
- **Mechanic:** **pit trap**: a pit collapses under a cluster; non-elites inside **Fall** (removed from play: untargetable,
  inactive) and are ejected at the rim later with damage; the slope pulls more in. Elites don't fall but are
  Grounded/Staggered. At the end the pit closes with a heavy ground hit.
- **Targeting:** Densest(4) within 12 m, telegraph 0.6 s.
- **Numbers:** F1 cd 7 s · pit r4, 4 s · slope pull 2 m/s · fall 1.2 s then ejection: 60 dmg + Stagger · elites: Stagger,
  Grounded, −50% speed · close `[G]` r4: 120 dmg (full vs Grounded) · F2: 2 sinkholes · F3: ejected enemies are thrown
  5 m outward as projectiles hitting enemies on their path (30 dmg).
- **Split / statuses:** Earth 60 / Gravity 40 · Stagger, Grounded, Fall.
- **Matchups:** + swarm, charger, floating (pulled down and hit at full) · − elite, ranged outside the pit.
- **World / weather:** `destructible` objects in the pit are destroyed; `pullable` rubble falls in (+20 at close);
  puddles drain into it (close applies Wet). 폭우: mud pit, +2 s, ejections Wet. 저중력: fall 1.6 s.
- **VFX:** mesh — pre-fractured ground disc tiles dropping away, dark pit with indigo glow; particles — dust, pebbles;
  ground — crack ring decal → pit; light — indigo glow from below; screen — shake on close; audio — collapse rumble,
  deep thud. Palette #C98B4B, #3A2716, #2B1B6B, #FF7AE0.
- **Budget:** ≈ 480 / 120.

### 3.3 Tier B

#### 28 · `frozenTide` — "결빙 해류" Frozen Tide · Water + Ice · B
- **Fantasy:** a wave that freezes into a skating rink, and the horde can no longer stop.
- **Mechanic:** **slick terrain + collisions**: a wave rolls out and flash-freezes into an **Ice Sheet**; enemies on it
  lose traction (keep velocity, 20% steering) and collide with each other and obstacles; collisions deal damage by
  relative speed; any knockback on the sheet travels 2×. Implementation: per enemy on the sheet, damp steering and
  test collisions only against the spatial-hash neighbours (no rigid-body solver).
- **Targeting:** 90° sector toward Densest, 9 m.
- **Numbers:** F1 cd 6 s · wave 20 dmg + Wet → own Flash Freeze allowed (depth 1) · sheet `[G]` 6 s · collision 20 dmg
  (×speed/4 m/s, cap ×2) + 1 Chill · F2: 140° × 11 m; enemies sliding off the sheet edge gain +2 Chill · F3: at the end
  the sheet **cracks**: everyone on it takes 50 and non-elites Freeze 1 s.
- **Split / statuses:** Water 50 / Ice 50 · Wet, Chill/Freeze.
- **Matchups:** + charger (slides past / into each other), swarm (bowling), knockback builds · − floating, ranged,
  elite.
- **World / weather:** puddles inside freeze and extend the sheet; `heat` vents melt a 3 m hole. 한파: +3 s. 열풍:
  −40% duration.
- **VFX:** mesh — wave sheet then reflective ice plane with crack normal map; particles — ice spray, collision sparks;
  ribbons — slide streaks behind sliding enemies; ground — ice sheet decal with frost edges; audio — water rush →
  freezing crackle, collision clacks. Palette #4FC3F7, #BEEBFF, #6FC8FF.
- **Budget:** ≈ 380 / 70.

#### 29 · `waterspout` — "물기둥 회오리" Waterspout · Water + Wind · B
- **Fantasy:** a waterspout hoists enemies into the sky, spins them, and slams them down in a heap.
- **Mechanic:** **lift-and-juggle + slam**: a stationary column suspends non-elites (Airborne while inside, max 3 s;
  they count as floating), damages them, then collapses and slams all suspended enemies down for damage scaled by
  their number. Gravity hits on suspended enemies trigger Gravity Slam (intended combo).
- **Targeting:** Densest(3) within 12 m.
- **Numbers:** F1 cd 6 s · column r3, 3 s · suspended 12 per 0.5 s · slam r4: 40 + 10 per suspended (cap +100) + Wet ·
  F2: pulls from r6 at 2 m/s · F3: 2 columns; slammed enemies bounce (second slam 50% after 0.5 s).
- **Split / statuses:** Water 50 / Wind 50 · Airborne, Wet.
- **Matchups:** + swarm, charger, ranged (lifted cannot attack), floating (caught too) · − elite, shielded.
- **World / weather:** nearby puddles are sucked in (+1 s life each); a `poisonCloud` sucked in makes a toxic spout
  (+2 stacks per 0.5 s). 강풍: drifts downwind 1 m/s. 폭우: r+1. 저중력: +1 s but slam −20%.
- **VFX:** mesh — tall twisting water column with foam; particles — spray, droplets; ribbons — spiral wind streaks;
  ground — churning water ring; screen — slam shake; audio — roaring water + whistle. Palette #4FC3F7, #D8F6FF,
  #D8FFF2, #8FE8CF.
- **Budget:** ≈ 400 / 50.

#### 30 · `mudGolem` — "진흙 골렘" Mud Golem · Water + Earth · B
- **Fantasy:** a hulking golem of river mud wades into the horde and takes the beating for you.
- **Mechanic:** **walking tank summon + taunt**: non-elite enemies within r6 of the golem target it; it walks to
  clusters, slams, leaves sticky prints, and collapses into a mud pit.
- **Targeting:** walks toward Densest at 3 m/s, never more than 14 m from the player (leashed).
- **Numbers:** F1 cd 14 s (one golem) · HP 400 + 40 per minute of run time, life 12 s · slam every 1.5 s: 90° cone 4 m,
  50 dmg + Wet + Stagger · mud prints `[G]` r1.2, 3 s, −40% speed · collapse → mud pit r4, 5 s, −50% speed + Wet ·
  F2: walking over puddles heals 20% and grows it +10% size/damage (cap 3) · F3: collapse splits into 2 Mudlings (60%
  size, 6 s, same slam at 50%).
- **Split / statuses:** Water 40 / Earth 60 · Wet, Stagger, slow.
- **Matchups:** + swarm chasers, charger, ranged (draws fire) · − elite (heavy hits kill it), floating (slam is `[G]`).
- **World / weather:** puddles heal (F2); pushes `destructible` props over. 폭우: regen 2%/s. 열풍: −25% HP and prints
  harden (no slow).
- **VFX:** mesh — lumpy mud-and-rock golem (authored asset, 6–8k tris) with teal eye glow; particles — splatter,
  drips; ground — print decals, pit; screen — small slam shake; audio — squelching footfalls, heavy thud. Palette
  #C98B4B, #3A2716, #0B4A6B, #4FC3F7.
- **Budget:** ≈ 250 / 80 + tanking.

#### 31 · `rainbowLens` — "무지개 렌즈" Rainbow Lens · Water + Light · B
- **Fantasy:** a floating sphere of water splits your light into a sweeping rainbow fan.
- **Mechanic:** **multi-ray wiper fan + refraction**: a water lens in front of the player emits a fan of coloured rays that
  sweep side to side like a windshield wiper. Rays alternate Wet / Purge; an enemy hit by ≥ 4 different rays in one
  sweep is **Dazzled**.
- **Targeting:** fan centred on Best line(16, 1).
- **Numbers:** F1 cd 2.5 s · 7 rays, 16 m, spread 70°, sweep ±25° over 1.0 s · 10 dmg per 0.1 s contact, max 3 ticks
  per ray per sweep · Dazzled: −50% attack speed 2 s · F2: 9 rays; the lens hops to stay between the player and
  Densest · F3: each puddle a ray crosses emits a secondary ray (8 m).
- **Split / statuses:** Water 40 / Light 60 · Wet, Purge, Dazzled.
- **Matchups:** + shielded, ranged, floating · − charger, swarm moderate, elite moderate.
- **World / weather:** `reflective` crystals redirect rays; puddles refract (F3). 폭우: +2 rays. 한낮: +20%. 짙은
  안개: range −30%.
- **VFX:** mesh — wobbling water sphere with refraction shader; 7 beam meshes (prismatic fringe is the one sanctioned
  rainbow use, per light's palette); particles — rainbow motes, mist; ground — coloured streak decals; light —
  spectral ground-glow sprites; screen — subtle chromatic aberration; audio — glassy arpeggio. Palette #4FC3F7,
  #FFF3B0 + prismatic fringe.
- **Budget:** ≈ 380 / 130.

#### 32 · `tidalLock` — "조석 고정" Tidal Lock · Water + Gravity · B
- **Fantasy:** a gravitational tide sloshes enemies in and out until they smash into each other.
- **Mechanic:** **oscillating pull/push**: a field alternates **Flow** (pull) and **Ebb** (push); enemies hitting obstacles
  or each other at speed during Ebb take collision damage; each Flow→Ebb turn releases a crest ring.
- **Targeting:** Densest(7) within 12 m.
- **Numbers:** F1 cd 7 s · r7, 6 s · Flow 1.5 s pull 3 m/s / Ebb 1.5 s push 4 m/s (elite ×0.33) · collision 30 · crest
  ring at r3: 35 + Wet · floaters Grounded · F2: period 1.2 s, r8 · F3: at the end every enemy inside is **Locked**
  (Root 1.5 s) and Crushed.
- **Split / statuses:** Water 50 / Gravity 50 · Wet, Grounded, Root (F3), Crush (F3).
- **Matchups:** + swarm, charger, floating · − elite, ranged.
- **World / weather:** `pullable` rubble oscillates too (30 dmg collisions); puddles inside expand +50%. 저중력:
  displacement +50%. 폭우: crest +20%.
- **VFX:** mesh — concentric water rings rising/falling with the phase, lensing at the centre; particles — crest spray;
  ground — tide-line decals; light — teal-pink centre glow; screen — mild lensing pulse; audio — rhythmic surge in/out.
  Palette #4FC3F7, #0B4A6B, #2B1B6B, #FF7AE0.
- **Budget:** ≈ 420 / 70.

#### 33 · `rimeSkimmer` — "서리독 활강체" Rimevenom Skimmer · Ice + Poison · B
- **Fantasy:** venom-laced ice skates through the horde in sharp zig-zags, leaving a toxic frost trail.
- **Mechanic:** **zig-zag skimmer + trail + crystallize**: a ground skimmer passes through an enemy, then turns sharply
  (≤ 120°) to the next nearest within 6 m, leaving a frost-venom trail. Enemies at ≥ 3 Chill and ≥ 6 Poison
  **Crystallize**: Frozen 1 s, then burst.
- **Targeting:** Nearest within 10 m, then as above.
- **Numbers:** F1 cd 3.0 s · 2 skimmers, 18 m/s, 10 passes · pass 22 + 2 Poison + 1 Chill · trail `[G]` width 1 m, 4 s,
  +1 Chill and +1 Poison per 0.5 s · Crystallize burst r2: 3 × stacks · F2: 3 skimmers, trail 6 s · F3: on the final
  pass each skimmer forks into 3 minis (4 passes each).
- **Split / statuses:** Ice 50 / Poison 50 · Chill/Freeze, Poison.
- **Matchups:** + swarm, charger (trails across lanes), splitter · − floating (ground skimmer), elite.
- **World / weather:** crossed puddles freeze into slick tiles; crossing `corrosive` pools gives the trail +50% stack
  rate. 한파: +1 Chill per pass. 열풍: trail −30%.
- **VFX:** mesh — puck-shaped frost crystal with a green venom core; ribbons — frosted green ground trail; particles —
  ice chips, venom droplets; light — green-blue sprite; audio — skating scrape + hiss. Palette #BEEBFF, #6FC8FF,
  #9BE23C, #D9F25A.
- **Budget:** ≈ 420 / 90.

#### 34 · `cometOrbit` — "얼음 혜성" Ice Comet · Ice + Gravity · B
- **Fantasy:** an icy comet on an elliptical orbit around you, skimming close then lingering far over the horde.
- **Mechanic:** **elliptical orbit + tail**: perihelion near the player (fast), aphelion far (slow, Kepler-like), the
  major axis re-aims at Densest each revolution; contact damage, a drag on nearby enemies, a chilling tail, and a gravity
  pulse at aphelion.
- **Targeting:** Self (persistent); ellipse aims at Densest(6) within 16 m.
- **Numbers:** F1 persistent · period 4 s, perihelion 2 m, aphelion 14 m · comet r1.4: 40 dmg (once per enemy per
  revolution), drag 2 m within r3 · tail trail r1 (hits floaters), 2 s, +1 Chill per 0.5 s · aphelion pulse r4: 20 + pull
  1 m · F2: second comet on the opposite ellipse · F3: after passing perihelion the next contact is ×1.5 and Freezes
  non-elites at ≥ 3 Chill.
- **Split / statuses:** Ice 60 / Gravity 40 · Chill/Freeze, Pull.
- **Matchups:** + swarm, charger (close pass clears), floating · − elite, ranged beyond 14 m.
- **World / weather:** dragged `pullable` rubble joins the tail (+10 dmg). 저중력: aphelion 16 m. 별밤 (time): tail +1 s.
- **VFX:** mesh — icy nucleus with glowing core; ribbons — long tail blue-white with a pink gravitational sheen;
  particles — ice dust; ground — faint orbit trace decal; light — moving cool sprite; audio — doppler whoosh. Palette
  #BEEBFF, #6FC8FF, #FF7AE0, #2B1B6B.
- **Budget:** ≈ 400 / 100.

#### 35 · `toxicCurrent` — "독전류" Toxic Current · Lightning + Poison · B
- **Fantasy:** a current that races through poisoned blood, corroding every defence it touches.
- **Mechanic:** **status-gated chain + resist shred**: the bolt jumps **only between poisoned enemies**, with no jump limit
  other than range/cap; each jump converts stacks into instant damage and **Corrodes** the target (resistances become
  neutral). If the first target is unpoisoned the bolt seeds stacks and stops.
- **Targeting:** highest-stack enemy within 12 m (else Nearest).
- **Numbers:** F1 cd 1.6 s · 20 dmg per jump, jump range 5 m, cap 20 · converts 2 stacks per jump (+12 dmg) · Corroded
  4 s (resist ×0.75 → ×1.0, weakness +10%) · seed: 3 stacks · Shocked + poisoned enemies' poison ticks 50% faster for
  3 s · F2: 2 bolts; seed 5 stacks · F3: kills by the current release a toxic arc nova r2.5 (+3 stacks to neighbours).
- **Split / statuses:** Lightning 50 / Poison 50 · Shock, Poison, Corroded.
- **Matchups:** + resistant elites (Corroded), poisoned swarms · − needs another poison source to shine, shielded.
- **World / weather:** enemies standing in `corrosive` pools count as poisoned. 마력 폭풍: cap +5. 폭우: −1 stack per
  conversion.
- **VFX:** ribbons — green-violet polyline arcs; particles — acid sparks, fizz; light — green-violet flashes; audio —
  crackle + fizz. Palette #9BE23C, #D9F25A, #E9E4FF, #7C6CFF.
- **Budget:** ≈ 460 (with poison present) / 120.

#### 36 · `telluricSurge` — "지전류" Telluric Surge · Lightning + Earth · B
- **Fantasy:** lightning runs through the ground as a crawling crack that splits toward every foot it finds.
- **Mechanic:** **crawling ground crack + forking heads**: a crack head travels along the ground; passing within 2 m of
  an enemy it forks a new head toward the next nearest enemy; cracks stay electrified briefly. Ground-only — a deliberate
  drawback against floaters.
- **Targeting:** toward Densest within 14 m.
- **Numbers:** F1 cd 2.6 s · head speed 14 m/s, head r1.5, max 16 m per head, cap 6 heads · head contact `[G]` 30 dmg
  + Stagger + Shock · electrified crack 2 s, 10 dps · F2: cap 9 heads; heads reaching `conductive` objects or pillars
  burst r3 (50 dmg) · F3: each ending head erupts a spire (heavy, 50 dmg, Stagger).
- **Split / statuses:** Lightning 50 / Earth 50 · Shock, Stagger. Heavy at F3.
- **Matchups:** + swarm, charger, ground elites · − floating (strong drawback), shielded.
- **World / weather:** puddles crossed trigger puddle × Lightning; Stone Spire pillars act as relays. 폭우: +30% head
  speed.
- **VFX:** mesh — emissive crack segments (ochre rim, violet light inside); ribbons — low arcs dancing along cracks;
  particles — dirt spits, sparks; ground — crack decal (2 s); audio — grinding crackle. Palette #C98B4B, #E6C27A,
  #E9E4FF, #7C6CFF.
- **Budget:** ≈ 420 / 110.

#### 37 · `toxicRadiance` — "독광 맥동" Toxic Radiance · Poison + Light · B
- **Fantasy:** your body pulses with poisonous light — every beat irradiates and every second beat corrodes.
- **Mechanic:** **alternating self-nova + irradiation marks**: novas from the player alternate Light (damage, Purge,
  **Irradiate**) and Poison (stacks, heavier on Irradiated). Irradiated deaths emit mini-pulses.
- **Targeting:** Self.
- **Numbers:** F1 continuous, a pulse every 1.2 s, r7 · Light pulse 25 + Purge + Irradiate (3 s) · Poison pulse +3
  stacks to Irradiated, +1 to others · Irradiated death: mini pulse r2.5, 20 + Irradiate · F2: r8.5; Irradiated take
  +10% poison tick damage · F3: every 5th pulse is a **Meltdown**: r10, 80 dmg, consumes 30% of stacks for 3 per stack.
- **Split / statuses:** Poison 50 / Light 50 · Poison, Purge, Irradiated.
- **Matchups:** + close swarm, shielded, charger · − ranged (r7), elite.
- **World / weather:** `reflective` crystals within r7 re-emit pulses at r3. 한낮: r+1. 폭우: −1 stack per Poison
  pulse.
- **VFX:** mesh — expanding ring shells alternating gold and green (brightness capped to avoid fatigue); particles —
  motes; ground — pulse ring decals; light — player glow pulse; audio — soft Geiger-like crackle + bell. Palette
  #FFF3B0, #FFD35A, #9BE23C, #2F4A12.
- **Budget:** ≈ 420 / 120.

#### 38 · `plagueThralls` — "역병 노예" Plague Thralls · Poison + Dark · B
- **Fantasy:** hexed enemies die and rise again as rotting thralls who fight for you until they burst.
- **Mechanic:** **conversion + aggro**: Hex marks enemies; Hexed non-elites that die rise as **Thralls** (allies) that
  attack enemies and draw melee aggro; expiring thralls burst into poison and curse.
- **Targeting:** 5 highest-stack enemies within 12 m.
- **Numbers:** F1 cd 4 s · Hex: 4 stacks + Curse (6 s) · Thrall: life 8 s, 15 dps contact, HP 3 enemy hits, max 8
  (shared ally cap 16 with Shades) · burst r3: +4 stacks + Curse · F2: thrall hits have 50% chance to Hex · F3: max 12;
  burst also 60 dmg.
- **Split / statuses:** Poison 60 / Dark 40 · Poison, Curse.
- **Matchups:** + swarm (meat shield), chasers, ranged (aggro) · − elite, splitter (fragments may be converted —
  intended, but fragments are weak).
- **World / weather:** none on objects. 푸른 밤 / 별밤: +2 s life. 한낮: −2 s.
- **Tech note:** thralls reuse the enemy's mesh/instance with an ally flag and tint override; the sim needs an
  `ally` bit in `EnemyStore` (or a separate ally store) — flagged as an API change.
- **VFX:** mesh — the enemy's own mesh re-tinted green-violet with a wisp crown; particles — spores, wisps; ribbons —
  wisp tethers from Hex marks; ground — hex sigil decals; audio — low groan synth + bubbling. Palette #9BE23C,
  #2F4A12, #9D4EDD, #1A0B2E.
- **Budget:** ≈ 350 / 90 + aggro.

#### 39 · `toxicCondensate` — "맹독 응축핵" Toxic Condensate · Poison + Gravity · B
- **Fantasy:** a gravity well inhales every poison on the field, compresses it, and fires it somewhere else.
- **Mechanic:** **absorb-and-release + relocation**: a condenser pulls enemies and clouds, **extracts** half of every
  inside enemy's stacks (as instant damage) and stores them, then launches the compressed core to the densest cluster
  ≥ 8 m away, where it bursts and redistributes the stored stacks.
- **Targeting:** condenser on Densest(6) within 12 m; core to Densest ≥ 8 m from it.
- **Numbers:** F1 cd 7 s · condenser r6, 2.5 s, pull 2 m/s, clouds drawn from r10 (+10 stored each) · extraction: 50%
  of stacks, 4 dmg per stack · stored minimum 20 · burst r5: stored stacks spread evenly (cap 15 each) + cloud r4, 6 s
  · F2: the core splits into 3 smaller bursts (r3) · F3: the burst cloud is also a mini-well (pull 1 m/s, 4 s).
- **Split / statuses:** Poison 60 / Gravity 40 · Poison, Pull/Grounded.
- **Matchups:** + swarm, splitter, floating · − lone elites.
- **World / weather:** world `poisonCloud`s and `corrosive` pools are siphoned. 강풍: clouds drawn from r14. 폭우:
  stored −20%.
- **VFX:** mesh — green swirling core in an indigo lensing shell; particles — gas streaming inward; ribbons — inflow
  streaks; ground — spiral stain; light — green glow; screen — lensing; audio — vacuum inhale + splat-boom. Palette
  #9BE23C, #D9F25A, #2B1B6B, #FF7AE0.
- **Budget:** ≈ 420 / 100.

#### 40 · `duneWake` — "모래 물결" Dune Wake · Wind + Earth · B
- **Fantasy:** sand rises in your wake and lashes out at anything that follows.
- **Mechanic:** **movement-linked wake + synchronized blasts**: moving drops dunes behind the player (standing still
  rings them around the player); every 2 s every dune fires a sand gust at its nearest enemy at once.
- **Targeting:** Self; gusts per dune at Nearest within 4 m.
- **Numbers:** F1 persistent · a dune per 1.5 m moved (r1.3, 5 s, max 20); standing still: one per 0.5 s at r3 (max 8)
  · dunes `[G]` −35% speed · gust every 2 s: 40° sector, 4 m, 25 dmg + knockback 1.5 m + Blind 1.5 s (ranged) · F2:
  dunes absorb one enemy projectile each · F3: every 10 s all dunes lift into a **sandstorm** r6 around the player for 3
  s (20 per 0.5 s, Blind).
- **Split / statuses:** Wind 50 / Earth 50 · Knockback, Blind, slow.
- **Matchups:** + chasers and chargers (kiting), ranged (Blind), swarm · − floating, elite, shielded.
- **World / weather:** dunes on puddles become mud (no gust, −50% speed). 강풍: gusts +2 m. 폭우: all dunes become
  mud (no gusts, stronger slow) — a deliberate rule swap. 열풍: gust +20%.
- **VFX:** mesh — displaced sand mounds; particles — sand streams; ribbons — gust streaks; ground — sand decals;
  audio — hissing bursts. Palette #E6C27A, #C98B4B, #D8FFF2.
- **Budget:** ≈ 380 / 80 + defence.

#### 41 · `mirage` — "신기루" Mirage · Wind + Light · B
- **Fantasy:** shimmering copies of you drift on the wind; the horde chases phantoms that explode in light.
- **Mechanic:** **decoys + flash**: mirages (player copies) draw aggro, drift with the wind, gust light at enemies, and
  **Flash** (blinding burst) when struck or expiring.
- **Targeting:** spawned at 5 m around the player, biased toward the side with more enemies.
- **Numbers:** F1 cd 9 s · 3 mirages (max 4), life 8 s, HP 3 enemy hits · aggro: each enemy within 10 m re-rolls its
  target every 1 s with 50% to a mirage · drift 0.8 m/s · gust every 1.5 s: 60° × 6 m, 15 dmg + 2 m push · Flash r4:
  50 dmg + Blind 2 s · F2: HP 5 hits, Flash r5 · F3: once per 10 s, if the player is below 50% HP when a mirage
  Flashes, the player swaps places with it.
- **Split / statuses:** Wind 40 / Light 60 · Blind, Knockback.
- **Matchups:** + ranged (aggro), chargers, chasers · − swarm damage, elite (ignores decoys at 50%).
- **World / weather:** 짙은 안개: aggro chance 80%. A mirage near a `reflective` crystal duplicates once.
- **VFX:** mesh — player mesh duplicate with a transparent heat-shimmer shader and gold rim; particles — motes, wind
  streaks; light — flash sprite; screen — capped bloom flash; audio — whispered chime. Palette #FFF3B0, #D8FFF2.
- **Budget:** ≈ 250 / 80 + survival.

#### 42 · `wailingGale` — "통곡의 바람" Wailing Gale · Wind + Dark · B
- **Fantasy:** a howling wind full of grief — whatever hears it turns and runs.
- **Mechanic:** **fear cone + panic collisions**: a cone **Terrifies** enemies (they flee away from the player), Curses
  them, and fleeing enemies collide with those behind them (damage + Stagger). Terrified enemies take +15% from Wind.
- **Targeting:** 80° sector toward Densest, 10 m.
- **Numbers:** F1 cd 3.0 s · 20 dmg + Curse + Fear 1.5 s (elite 0.5 s, boss immune; Fear ICD 4 s) · flee speed 70% ·
  collision 30 + Stagger (once per enemy per cast) · F2: 120° × 12 m; Terrified enemies spread a 0.8 s Fear to
  enemies within 2 m (no chain) · F3: a second wail 1.0 s later from behind the player (back cone).
- **Split / statuses:** Wind 50 / Dark 50 · Fear, Curse, Stagger.
- **Matchups:** + charger, chaser, ranged (Fear stops attacks) · − elite/boss, splitter.
- **World / weather:** pushes `poisonCloud`s along the cone; burning enemies hit trigger Wildfire. 강풍: +4 m. 짙은
  안개: Fear +0.5 s.
- **VFX:** mesh — cone of dark wind with faint ghost-face flipbook; particles — wisps, dark leaves; ribbons — dark
  streaks; ground — shadow sweep decal; screen — subtle vignette pulse; audio — synthesized wailing howl. Palette
  #1A0B2E, #9D4EDD, #8FE8CF.
- **Budget:** ≈ 320 / 60 + control.

#### 43 · `vacuumCorridor` — "진공 회랑" Vacuum Corridor · Wind + Gravity · B
- **Fantasy:** you tear a vacuum line through the air; the horde is sucked into it, then a sonic boom runs down it.
- **Mechanic:** **line pull + travelling boom**: a vacuum line pulls enemies sideways onto it (Grounded), then a boom
  front travels down the line launching everything away from the player.
- **Targeting:** Best line(18, 8).
- **Numbers:** F1 cd 4.5 s · line 18 m · 1.2 s lateral pull within 4 m at 6 m/s (elite 2) · boom 30 m/s, width 2 m:
  90 dmg + knockback 5 m along the line + Airborne 0.6 s · F2: 2 corridors (V, ±30°) · F3: the boom leaves a **Vacuum
  Wake** (3 s, −50% speed, 20 dps).
- **Split / statuses:** Wind 50 / Gravity 50 · Grounded, Airborne, Knockback.
- **Matchups:** + swarm, charger, floating (grounded then boomed) · − elite, ranged off-line.
- **World / weather:** `poisonCloud`s near the line are sucked in and stretched along it (cloud line 4 s); `pullable`
  rubble becomes shrapnel (+20). 강풍: if the line is within 45° of the wind, boom range +6 m. 저중력: pull +50%.
- **VFX:** mesh — transparent vacuum tube with inward streak lines; boom = travelling shock ring; particles — dust
  drawn inward; ground — line decal; screen — travelling shockwave distortion, mild directional shake; audio — suction
  inhale + supersonic crack. Palette #D8FFF2, #8FE8CF, #2B1B6B, #FF7AE0.
- **Budget:** ≈ 460 / 110.

#### 44 · `sanctuaryMonolith` — "성역의 석비" Sanctuary Monolith · Earth + Light · B
- **Fantasy:** a carved monolith rises beside you and consecrates the ground — a safe place in the storm.
- **Mechanic:** **defensive zone construct + topple**: the monolith projects a **Sanctuary** that heals the player,
  reduces damage taken, destroys enemy projectiles and burns enemies inside with light; it fires beams at nearby
  enemies, and at the end it topples onto the densest cluster.
- **Targeting:** placed 3 m from the player (away from the nearest enemy); topple toward Densest.
- **Numbers:** F1 cd 15 s, life 10 s · monolith `obstacle` r1 · Sanctuary r6: player +2 HP/s and −20% damage taken;
  enemy projectiles destroyed (cap 20/s); enemies inside 15 per 0.5 s + Purge · every 2 s 4 beams at the 4 nearest
  within 12 m: 30 each · F2: r7; placement slam r4: 80 + Stagger · F3: topple `capsule` 10 m × 2.5 m: 160 + Stagger.
- **Split / statuses:** Earth 40 / Light 60 · Purge, Stagger.
- **Matchups:** + ranged, shielded, Seal-channel defence · − swarm damage, charger.
- **World / weather:** placed inside a Seal ring it also grants +10% channel speed while the player stands in both. 한낮:
  +1 beam.
- **VFX:** mesh — carved stone obelisk with glowing golden runes, faint fresnel dome; particles — rising light motes;
  ribbons — beams; ground — geometric sigil decal; light — warm pooled light; audio — choir hum, stone thud. Palette
  #C98B4B, #E6C27A, #FFF3B0, #FFD35A.
- **Budget:** ≈ 280 / 110 + defence.

#### 45 · `graveGrasp` — "무덤의 손아귀" Grave Grasp · Earth + Dark · B
- **Fantasy:** stone hands burst from the ground, seize the horde and drag the weak under.
- **Mechanic:** **scattered snares + drag-under execute**: hands erupt at points across a cluster, Root and Curse;
  2 s later they drag rooted enemies under (damage, executes the weak).
- **Targeting:** 10 points under/near enemies within r8 of Densest within 12 m.
- **Numbers:** F1 cd 5 s · hand r1.2, rises after 0.4 s: 30 + Root 1.5 s (elite 0.5 s) + Curse · reach 2 m height ·
  drag after 2 s: 50, executes non-elites ≤ 20% HP · F2: 14 hands; rooted enemies within 1.5 m share 30% of damage
  taken · F3: execute ≤ 30%; each executed enemy's grave spawns one new hand (once).
- **Split / statuses:** Earth 50 / Dark 50 · Root, Curse.
- **Matchups:** + charger (rooted), swarm · − floating above 2 m, ranged (root doesn't stop shooting), elite.
- **World / weather:** `destructible` grave/ruin props spawn +2 hands when inside the area. 푸른 밤 / 별밤: +2 hands.
  폭우: Root +0.5 s (mud).
- **VFX:** mesh — instanced stone hands with violet shadow veins, rise/grab/drag animation; particles — dirt bursts,
  dark wisps; ground — crack + shadow-pool decals; light — violet sprites; audio — stone crunch + whisper. Palette
  #3A2716, #C98B4B, #9D4EDD, #1A0B2E.
- **Budget:** ≈ 380 / 90.

---

## 4. Legendary fusions (전설 융합)

Rules: a fused spell at **F3** + the listed third ingredient (a **mastered** base spell of that element, or that
element's **Tier II** evolution at any II level) → the legendary, `tier` 4. It consumes both and occupies one slot (one
more slot freed). Offered as a card (rarity 3) when both are owned, guaranteed at a Fusion Crucible, or via a Catalyst.
Legendaries have no levels and split damage three ways by the stated ratio (same per-part multiplier rule as §0.2). Each element is the third ingredient of at most one legendary. Unlock: each legendary is
visible in the codex as a silhouette with the hint text once the base fusion has been discovered; first craft adds it
to the meta unlock list (`GAME_DESIGN.md` §10). Budget ≈ 5.0–5.5 PU; all have screen-scale VFX and are excluded from
the VFX budget manager's lowest tier (they thin particles, never silhouettes).

| id | Korean / English | Recipe | Codex hint (Korean, player-facing) |
|---|---|---|---|
| `kalpaFirestorm` | "겁화의 폭풍" Kalpa Firestorm | 지옥불 토네이도 F3 + Earth (대지 송곳 Lv5 or 지각 변동) | "불의 소용돌이가 대지를 삼키면, 세계는 다시 녹아내린다." |
| `judgmentTyphoon` | "심판의 태풍" Typhoon of Judgment | 전격 폭우 F3 + Wind (바람 칼날 Lv5 or 폭풍의 눈) | "번개 비에 바람의 날개를 달아 주어라. 하늘 전체가 심판이 된다." |
| `blackSun` | "검은 태양" Black Sun | 일식 F3 + Gravity (중력장 Lv5 or 특이점) | "빛과 어둠이 맞물린 원판에, 무게를 더하라." |
| `crystalCathedral` | "수정 성당" Crystal Cathedral | 수정 빙하 F3 + Light (프리즘 광선 Lv5 or 성광의 프리즘) | "얼어붙은 수정벽에 빛을 가두면, 그곳은 성소가 된다." |
| `bigBang` | "빅뱅" Big Bang | 인공 태양 F3 + Fire (화염구 Lv5 or 지옥불) | "작은 태양에 지옥의 불을 먹여라. 언젠가 터진다." |
| `seaOfTheDead` | "망자의 바다" Sea of the Dead | 역병의 홍수 F3 + Dark (저주의 장 Lv5 or 공허의 장막) | "역병의 물결 아래에서, 어둠은 죽은 자를 일으킨다." |
| `endlessWinter` | "영겁의 겨울" Endless Winter | 백색 폭풍 F3 + Water (해일 Lv5 or 대해일) | "눈보라에 거대한 파도를 실어 보내라. 겨울은 끝나지 않는다." |
| `magnetar` | "마그네타" Magnetar | 전자기 특이점 F3 + Ice (서리 창 Lv5 or 절대 영도) | "번개를 머금은 특이점을 얼려라. 별의 심장이 굳는다." |

(Third-element coverage: Earth, Wind, Gravity, Light, Fire, Dark, Water, Ice. Lightning and Poison are not third
ingredients by design — they are the most common fusion partners already; candidates for a later content drop.)

### 4.1 `kalpaFirestorm` — "겁화의 폭풍" Kalpa Firestorm (Fire/Wind/Earth)
Three permanent magma tornadoes orbit the player at r10 (one revolution per 12 s), each core r3, 30 dmg per 0.25 s,
Airborne; their paths melt the ground into **molten lines** (`capsule` trails, 5 s, 30 dps `[G]`, Burn 12 dps). Every
5 s all three converge on Densest within 16 m, merge into one 16 m-tall pillar for 1.5 s (r5, 60 per 0.25 s), then
return; on separation they hurl 12 volcanic bombs (r2, 60 dmg, lava pool 3 s). Split Fire 50 / Wind 25 / Earth 25.
VFX: red-black magma funnels with rock debris rings, molten line decals, pooled light per tornado, merge = screen
heat-haze + 0.3 s shake; audio: layered roar + rock grind.

### 4.2 `judgmentTyphoon` — "심판의 태풍" Typhoon of Judgment (Water/Lightning/Wind)
A typhoon covers r18 around the player (the eye, r4, follows the player and is calm): everything inside is Wet;
spiral rain bands (3 arms, rotating 40°/s) push enemies tangentially 1.5 m/s; bolts strike Wet enemies at 8 per
second (40 dmg, arc to Wet within 3 m at 50%, cap 6). Every 6 s a **Judgment**: the 8 Strongest inside are struck by
sky pillars (150 + 2% max HP). Split Water 30 / Lightning 50 / Wind 20. VFX: storm ceiling darkening the whole screen,
rain sheets, spiral cloud arms, flash rate capped at 4 Hz; audio: storm bed + thunder.

### 4.3 `blackSun` — "검은 태양" Black Sun (Light/Dark/Gravity)
A permanent black sun hangs over Densest (moves 3 m/s): pull r12 at 2 m/s, all enemies within r12 permanently Cursed
and Purged; a corona (annulus r6–9) deals 40 per 0.5 s; every 2 s **Totality** flares every Cursed enemy in r12 (50 +
2% max HP, per-target ICD 1.5 s, Curse is re-applied instead of consumed). Enemy projectiles within r12 fall into it.
Split Light 40 / Dark 40 / Gravity 20. VFX: black disc with a huge golden corona and lensing, world grade dimming
−10%, golden streamers; audio: choir in reverse + sub drone.

### 4.4 `crystalCathedral` — "수정 성당" Crystal Cathedral (Ice/Earth/Light)
Every 14 s a hexagon of crystal walls (6 walls, r9, 4 s growth, 10 s life) rises around the player with 6 gates (2 m).
Inside, light beams refract endlessly: 6 beams cross the hexagon between opposite walls and rotate 30°/s (each 30 per
0.1 s contact, Purge, +1 Chill). Enemies passing a gate take a Gate Shard (60 + Freeze 1 s non-elite). Walls block
enemies and projectiles; on expiry every wall shatters outward (cone r6, 80 dmg). Split Ice 35 / Earth 25 / Light 40.
VFX: cathedral-like faceted walls with stained-light caustics on the ground, prismatic beams, glorious chime chord.

### 4.5 `bigBang` — "빅뱅" Big Bang (Light/Gravity/Fire)
The Artificial Sun keeps its planets and grows over 20 s (radius 1 → 4 m, rays 45 → 120 dmg, pull to the orbit band
×2). At full size it **collapses** (1 s, everything within r20 pulled 6 m/s, boss 0) and detonates: r20, 600 dmg (elite
600 + 8% max HP, boss 2,000 cap), Burn 20 dps, Exposed 6 s; then it re-forms from a spark (cycle 21 s). Split Light 40
/ Gravity 30 / Fire 30. VFX: white-out flash capped to 0.15 s and −1 EV, expanding shell ring across the screen,
re-formation sparkle; audio: silence 0.3 s before the boom.

### 4.6 `seaOfTheDead` — "망자의 바다" Sea of the Dead (Water/Poison/Dark)
A permanent dark flood (24 cells r3) spreads across low ground within 20 m of the player and follows them (cells older
than 10 s drain while new cells spawn near the player). Inside: Wet, +1 Poison per 0.5 s (cap 20), Curse, −30% speed.
Enemies that die in it rise as **Drowned** (allied thralls, 10 s, max 12, 25 dps, burst into +5 stacks on expiry).
Split Water 30 / Poison 40 / Dark 30. VFX: black-green water with violet glints, hands breaking the surface for each
Drowned; audio: low chorus, bubbling.

### 4.7 `endlessWinter` — "영겁의 겨울" Endless Winter (Ice/Wind/Water)
Every 4 s a blizzard front sweeps outward from the player in a rotating direction (90° steps), 30 m wide, carrying
**ice tsunamis**: the front freezes everything it carries at 3 Chill (non-elite Freeze 2 s) and slams them against
obstacles (60). The ground within 15 m is **Permafrost** (enemy speed −30%, slide physics as Frozen Tide). Every 4th
front leaves a 20 m ice wall arc for 5 s (as Crystal Glacier F1, no encase). Split Ice 50 / Wind 25 / Water 25. VFX:
huge white walls of snow, frozen waves cresting, whole-area frost decal; audio: wind roar + ice groan.

### 4.8 `magnetar` — "마그네타" Magnetar (Lightning/Gravity/Ice)
The Magnetic Core becomes a frozen neutron star orbiting the player at r7: it tethers up to 24 enemies; tethered
enemies are Chilled +1 per 0.5 s and, when Frozen, are pulled into orbit around the star as a **ring of frozen bodies**
(r3–5) that smash into other enemies (each orbiting body hits for 40 per contact, Shatter-eligible). Every 6 s the
star Discharges (r6, 100 + 20 per orbiting body, cap +400) and flings the ring outward as projectiles (15 m, 60 each,
pierce). Split Lightning 40 / Gravity 30 / Ice 30. VFX: blue-white star with violet magnetic loops, ice-encased
enemies orbiting, discharge burst; audio: deep magnetic hum + crystalline shattering.
---

## 5. Passives (5 slots, Lv1–3)

Passives never gate fusion (`GAME_DESIGN.md` §5.4). At least half change a rule.

| id | Korean | Lv1 | Lv2 | Lv3 |
|---|---|---|---|---|
| `arcaneFocus` | "비전 집중" | cooldowns −8% | −15% | −22% |
| `expansiveSigil` | "확장 인장" | size +10% | +20% | +30%; zone ticks also hit enemies within 0.5 m of the edge |
| `lingeringWeave` | "지속의 직조" | durations +15% | +30% | +45%; summons/constructs +1 s |
| `splitSigil` | "분열 각인" | +1 `[+N]` on base spells only | +1 `[+N]` on all spells | +2 `[+N]` on all spells, damage per instance −10% |
| `elementalPotency` | "원소 강도" | status potency +15% (DoT dps, Curse %, Chill per hit fractional carry, stun length) | +30% | +45%; Chill applies +1 extra stack on the first hit per enemy |
| `catalystReaction` | "반응 촉매" | reaction damage +20% | +40% | +60%; reaction ICDs −25% |
| `swiftStep` | "질풍 걸음" | move +6% | +12% | +18%; +1 dash charge |
| `magnetHalo` | "끌림의 후광" | pickup radius +30% | +60% | +100%; elite kills vacuum all XP within 25 m |
| `emberWard` | "수호의 불씨" | gain 1 shield per 10 kills (cap 10) | cap 20 | cap 30; shield regenerates 1/s after 4 s without taking damage |
| `vitalSpring` | "생명의 샘" | max HP +15, regen 0.3/s | +30, 0.6/s | +45, 1.0/s |
| `hunterSigil` | "사냥꾼의 인장" | +10% damage to elites/bosses | +20% | +30%; the first hit on each elite applies that spell's statuses twice |
| `overflowCore` | "넘치는 핵" | ultimate charge +20% | +40% | +60%; ultimate +2 s |
| `echoCast` | "메아리 시전" | 8% chance a cast repeats at 60% power 0.3 s later | 14% | 20% (echoes cannot echo; persistent spells are excluded) |
| `weatherReader` | "기상 해독" | positive weather/time modifiers on your elements ×1.25 (still capped at +30% effectiveness) | ×1.5 | ×1.5 and negative modifiers halved |
| `weakpointInsight` | "약점 간파" | weakness multiplier ×1.25 → ×1.35 | ×1.45 | ×1.55; Resist hits on fused spells use the other element's multiplier |

---

## 6. Relics (30)

Sources: Seals (choice of 3), chests (guarded = higher rarity), Cursed Altar (legendary). Relics stack with each
other unless stated. "Leftmost spell" = slot 1 in the HUD order; the build screen lets the player reorder slots (this
makes slot order a light decision, used by several relics).

### 6.1 Common (12)
| id | Korean | Effect |
|---|---|---|
| `cinderBoots` | "잿불 장화" | Dashing leaves a 6 m trail of your **leftmost spell's element** for 2 s (10 dps + that element's status, `[G]`). |
| `lodestone` | "자철석" | Your pulls and knockbacks also move XP gems (toward you for pulls, along with enemies for knockbacks). |
| `forkedTongue` | "갈라진 혀" | All chains (lightning jumps, contagion, burn spread, leaps) +1 target; jump/leap range −20%. |
| `brittleGlass` | "깨진 유리 모래시계" | Freeze duration −30%, but Shatter triggers on any single hit ≥ 25 damage, not only heavy hits. |
| `lanternMoth` | "등불 나방" | Enemies killed by Light drop a mote healing 1 HP (cap 3 HP/s). |
| `echoBell` | "메아리 종" | Every 10th cast of any spell is repeated at 50% power. |
| `sealWard` | "봉인의 가호" | While channelling a Seal: cooldowns −15%, damage taken −15%. |
| `wayfinder` | "길잡이 나침반" | Chests and altars within 60 m appear on the minimap; opening a chest heals 10%. |
| `thornCloak` | "가시 망토" | When hit, release a nova (r3, 20 dmg) of your highest-level spell's element with its status. ICD 2 s. |
| `driftwoodTotem` | "유목 토템" | Your zones (clouds, fields, pools) drift 1 m/s toward the nearest enemy instead of their normal drift. |
| `crackedLens` | "금 간 렌즈" | Beams, rails, lines and walls +25% length, −20% width. |
| `stormJar` | "폭풍 유리병" | Each environment shift (weather change) refunds 1 Reroll and grants 10 s of cooldowns −30%. |

### 6.2 Rare (10)
| id | Korean | Effect |
|---|---|---|
| `twinFlame` | "쌍둥이 불꽃" | Reactions trigger twice (second at 60%), but all reaction ICDs are doubled. |
| `conductorsBand` | "지휘자의 반지" | Weakness hits chain to a second enemy within 5 m for 50% (once per hit; the chain cannot chain). |
| `slotCarver` | "슬롯 조각칼" | Fusions are created at F2 instead of F1. |
| `deepRoots` | "깊은 뿌리" | Evolutions are created at II‑2 instead of II‑1. |
| `gravityAnchor` | "중력 닻" | Earth and Gravity damage Grounds floating enemies for 2 s. |
| `tidecaller` | "조수 부르는 자" | Every 15 s, 5 puddles (r2, 5 s) form around you within 8 m. |
| `bossbane` | "거인 사냥꾼의 징표" | Boss Tenacity decays 2× faster and resets at each boss phase. |
| `orderOfSlots` | "서열의 인장" | Rightmost spell casts 25% faster; leftmost spell +40% size but 15% slower. |
| `trophyHunter` | "사냥 기념패" | Elites drop a card offer (1 of 3) weighted to the element of their mutation (if in your pool). Max 3 per run. |
| `overclockCrystal` | "과부하 수정" | Activating the ultimate resets all spell cooldowns; ending it resets them again. |

### 6.3 Epic (6)
| id | Korean | Effect |
|---|---|---|
| `prismaticTear` | "프리즘의 눈물" | Fused spells deal 100% of each hit as whichever of their two elements has the better multiplier against the target. |
| `chainCodex` | "연쇄 반응의 서" | Reaction depth limit becomes 3; all reaction damage −20%. |
| `elementalCrown` | "원소의 관" | +1 spell slot (6), −1 passive slot (4). Taken with a full passive bar: the lowest-level passive is removed. |
| `worldEater` | "세계를 삼키는 자" | World reactions deal ×2 damage, +50% radius, and triggered objects restore after 20 s. |
| `heartOfStorm` | "폭풍의 심장" | Each distinct element that hit an enemy in the last 4 s adds +8% damage taken (max 5 → +40%, uses the vulnerability bucket). |
| `catalystEngine` | "촉매 기관" | Each Seal grants 2 Catalysts; a Catalyst can also raise a fused or evolved spell by one level. |

### 6.4 Legendary (2)
| id | Korean | Effect |
|---|---|---|
| `worldSeed` | "세계수의 씨앗" | Your element pool becomes all 10 elements; the 3 previously absent elements appear at half card weight and on altars. |
| `ascendantSoul` | "초월의 혼" | Apex evolution no longer requires Seals; each Apex additionally gains its element's resonance rule (`ELEMENTAL_INTERACTIONS.md` §5) for that spell even if it is not this run's resonance. |

---

## 7. Balance rationale

### 7.1 Why both an all-evolution and an all-fusion build stay viable
Pick budget assumption: ~38 level-up picks per run + ~5 chest/seal/altar picks (to be confirmed in the sim against
`GAME_DESIGN.md` §3 pacing). Starting spell is Lv1 for free.

| Build | Typical end state at 18:00 | PU | Strengths | Costs |
|---|---|---|---|---|
| All-evolution | 2 Apex + 2 II‑3 + 1 base Lv5 | ≈ 11 | resonance and favourable weather apply in full; fewest picks per PU (8 picks → 2.0 PU); Apex timers are spectacular | needs ≥ 2 Seals for Apex (time); full exposure to resistances (a resisting ecology costs −25% on everything); only 5 elements covered at most, usually 4 |
| All-fusion | 3 fusions at F3 (9 PU) + 1 legendary if lucky (replaces one, +2.5) + 1–2 base spells mid-level | ≈ 10–12 | dual elements: each half checks weakness, so resistant ecologies hurt half as much; self-contained reactions; frees slots → more elements and statuses; legendary ceiling | each fusion costs 13 picks (two Lv5s + 3); resonance only applies to the matching half; more catalyst/crucible dependence |

The ±15% target holds on neutral worlds because: evolution is pick-efficient but slot-capped; fusion is pick-hungry
but slot-efficient and gains breadth. The world decides: a run whose resonance and weather favour one element pushes
evolution ahead (+15–25%); a run whose ecology resists 2–3 of the pool elements pushes fusion ahead.

Guard rails:
- Fusion F1 = 1.0 × the sum of both parents' Lv5 value: fusing never lowers immediate power, so the slot is a pure gain.
- Evolutions are pure-element and can never be fused; this prevents "evolve then fuse" from dominating both branches.
- Legendaries consume F3 + another mastered/evolved spell, so they cost ~20 picks and arrive late (15:00+).
- Apex requires II‑3 + 2 Seals, so it arrives ~12:00–16:00, roughly when legendaries do.

### 7.2 Intentional strengths by context (no build is best everywhere)
**Terrain pattern** (`GAME_DESIGN.md` §8):

| Pattern | Favoured | Disfavoured | Why |
|---|---|---|---|
| Central plaza | Gravity, Light, Fire (open AoE; orbit spells have room) | Earth walls (nothing to anchor), Water floods (flat) | enemies arrive from all sides; self-centred and pulls shine |
| Split islands + bridges | Earth (walls/ravines on bridges), Ice (Crystal Glacier blocks a bridge), Lightning (lines along bridges) | Gravity pulls (enemies spread over islands), Water floods (drain off edges) | chokepoints reward blockers and lines |
| Canyon / corridors | Water/Poison floods (flow along low ground), Plasma Orb ricochet, Whiteout pinning, Wind lines | Orbit spells (clip walls), Artificial Sun | narrow lanes, walls to slam into |
| Open ruin plain | Fire (grass), Wind (roaming vortexes), Poison (drift) | Earth pillars (enemies route around easily) | flammable cover, long sight lines |
| Crystal-dense | Light (refraction), Lightning (conductive crystals), Ice (reflective walls) | Fire (little to ignite), Wind (crystal swarm resists, see below) | reflective/conductive objects multiply beams and chains |

**Weather**: see `ELEMENTAL_INTERACTIONS.md` §4. Each weather boosts 2–3 elements and penalises 1–2, always by rule
changes capped near ±30%.

**Enemy family** (suggested affinities — final values belong in `ENEMY_DATABASE.md`):

| Family | Weak (×1.25) | Resist (×0.75) | Behavioural counters |
|---|---|---|---|
| 수정 군체 Crystal Swarm | Earth, Lightning | Light, Wind | Shatter (heavy), DoT zones vs Splitter |
| 마력 정령 Mana Wisps (floating) | Poison, Wind | Earth, Water | non-ground spells, Grounding, Purge vs Bloomwisp aura |
| 고대 수호자 Ancient Guardians | Lightning, Water | Fire, Poison | Purge vs Bulwark shields, Stagger, metal-pull (EM Singularity) |
| 차원 침식체 Rift Erosions | Light, Fire | Dark, Gravity | executes (Event Horizon is resisted — intentional), anti-summoner burst |
| 마법 구조체 Arcane Constructs (floating) | Gravity, Dark | Light, Lightning | Grounding; walls/obstacles break Ring Orb beam lines of sight (beams are not reflectable, projectiles are) |

Every element is weak against at least one family and resisted by at least one (Ice is neutral everywhere: its value
is control, not damage).

### 7.3 Known risks
1. **Vulnerability stacking** (Curse + Crush + Exposed + Submerged + heartOfStorm): capped by the bucket (+50%, boss
   +30%); verify the cap is applied after all sources.
2. **Execute/erase spells** (Event Horizon, Endless Night, Grave Grasp) trivialise swarms; mitigated by elite immunity
   and Rift Erosion resistance. Watch splitter interactions (erase = no split).
3. **Reaction loops** (Kindling × Wildfire × Black Flame × contagion): depth ≤ 2, ICDs, per-spell rate caps (§0, and
   `ELEMENTAL_INTERACTIONS.md` §2.4). Death-triggered effects inherit the depth of the killing hit.
4. **Self-centred persistent spells** (Artificial Sun, Venom Hurricane, Eye of the Storm, Ice Comet, Dune Wake) can
   bury the player in VFX; the budget manager must thin them first and keep the player halo readable.
5. **Allies/summons** (Thralls, Shades, Mud Golem, Mirage) need aggro logic on up to ~600 enemies — retarget checks are
   rate-limited (1 s per enemy, staggered) and only enemies within 10 m of an ally re-evaluate.
6. **Terrain-altering spells** (Magma mounds, Crystal Glacier, Titan's Spine, ravines) can trap the player or block
   Seal rings; obstacles never spawn within 2 m of the player and never inside a Seal ring or on the only bridge tile
   (worldgen marks critical-path cells).
7. **Stasis/stored damage** and **teleport** spells create edge cases (death during stasis, boss phases, Gate B inside
   walls); both need dedicated tests in the Spell Lab.
8. **Floating-enemy ecologies** heavily punish `[G]` builds (Earth, floods, Dune Wake, Telluric Surge); Grounding tools
   (Gravity, Freeze-drop, gravityAnchor relic) exist so it is never a dead run, only a worse one.

