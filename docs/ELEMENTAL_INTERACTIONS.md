# ARCANE ASCENSION — Elemental Interactions

> Owner: Spell & Fusion Systems Design. Binding parent: `GAME_DESIGN.md` §6 and §8. Companion: `SPELL_DATABASE.md`
> (spell numbers, archetypes, §0 geometry primitives and conventions). Sim contract: `src/sim/api.ts`.
> Player-facing names are Korean and quoted verbatim. All numbers are starting values for the headless sim.

Contents: §0 model · §1 statuses · §2 enemy reactions · §3 world reactions · §4 weather and time of day ·
§5 elemental resonances · §6 event and VFX keys.

---

## 0. Model

- Every damage instance carries: `amount`, `elements` (1–3 parts with weights), `tags` (`direct`, `dot`, `ground`,
  `heavy`, `beam`, `projectile`, `zone`, `reaction`, `world`), `sourceSpell`, and **`depth`** (0 = spell hit).
- Statuses are stored per enemy as compact timers/stacks in struct-of-arrays (authoritative), mirrored to the 0..1
  visual intensities in `EnemyStore` (`burn`, `wet`, `chill`, `frozen`, `shock`, `poison`, `curse`, `airborne`).
  Statuses without a visual channel (Grounded, Crush, Exposed, Fear, Root, Blind, Stasis, Corroded…) need extra
  channels; proposal: one `Uint16Array statusBits` + `Float32Array` for the 3 most visible extras (`stagger`,
  `rooted`, `feared`). Flagged as an API addition.
- Order of resolution inside one hit: (1) shield/HP damage with weakness/resist and vulnerability bucket → (2) reaction
  check against statuses present **before** this hit (one reaction max per hit per target, §2.2) → (3) apply this
  hit's statuses → (4) kill check; death-triggered effects inherit the killing hit's `depth`.
- Everything is evaluated on circles/capsules/sectors/annuli via the spatial hash (cell 4 m). No per-particle logic.

---

## 1. Statuses

### 1.1 Status table

| Status | Korean | Source element | Rule | Duration / stacking | Elite | Boss |
|---|---|---|---|---|---|---|
| **Burn** | 연소 | Fire | DoT at the source's burn dps. Re-application: dps = max(current, new), duration = max(remaining, new) and +1 **Heat** (+15% dps per Heat, max 3). | 3 s base | same | DoT efficiency ×0.75 |
| **Wet** | 습윤 | Water | −10% move speed; enables reactions; +1 extra Chill stack on Ice hits. Consumed by reactions. Fire hits Evaporate it (§2). | 4 s, refresh | same | same |
| **Chill** | 냉기 | Ice | −8% move & attack speed per stack. At threshold → Freeze. All stacks expire 3 s after the last application. | stacks 1–5 (threshold 5) | threshold 8, slow cap 30% | no Freeze; cap 3 stacks (−15%); Tenacity applies to the slow |
| **Freeze** | 빙결 | Ice (Chill threshold, Flash Freeze) | Cannot move or attack. Shatterable (§2). Frozen floaters drop to the ground (**Grounded** while frozen). Afterwards 3 s **Freeze immunity** (Chill caps at threshold − 1). | 1.5 s | 0.8 s | immune |
| **Shock** | 감전 | Lightning | On application a micro-stun (0.15 s, per-enemy ICD 1.0 s). **Conduct**: a Lightning hit on a Shocked enemy gives that chain +1 jump; 10% of Lightning damage it takes arcs to the nearest other Shocked enemy within 4 m (no further arc). | 3 s, refresh | stun 0.08 s | no stun; Conduct only |
| **Poison** | 중독 | Poison | 2 dps per stack × potency. New stack refreshes all. **Contagion** on death: floor(stacks/2) to the 2 nearest enemies within 3 m (transferred stacks cannot contagion again for 0.5 s). | 5 s; cap 10 (spells may raise to 15/20) | same | DoT efficiency ×0.75 |
| **Knockback** | 밀어내기 | Wind (and others) | Displacement along a vector; enemies hitting obstacles at > 4 m/s take no damage unless the spell/relic/resonance says so. | instant | ×0.33 distance | 0 (mini-boss ×0.15) |
| **Airborne** | 공중 | Wind, Water, Earth eruptions | Lifted: cannot move/attack; counts as **floating** (ground-only hits deal 50%). ICD 2 s. | 0.4–1.2 s per spell | immune → Stagger instead | immune |
| **Stagger** | 경직 | Earth, heavy hits | Interrupts the current attack (attack progress → 0) and stops for 0.4 s. ICD 2 s. | 0.4 s | 0.2 s | adds Poise damage (boss data) instead |
| **Curse** | 저주 | Dark | +15% damage taken (vulnerability bucket). Dark damage to Cursed enemies heals the player 3% (global cap 2 HP/s unless a spell says otherwise). | 5 s, refresh | same | +10% |
| **Purge** | 정화 | Light | On hit: removes enemy buffs (haste, enrage, support auras received, mutation `보호막` shields' regeneration); Light deals ×2 to shield HP; no shield regeneration for 3 s. | 3 s | same | strips boss Wards' *shield layer* only, never a Ward itself |
| **Pull / Grounded** | 흡인 | Gravity (and Earth via relics) | Pull: `vectorField` toward a point. **Grounded**: floating enemies are forced to ground height; ground-only hits deal full damage. | while in field + 1 s | pull ×0.33 | pull 0; Grounded allowed (boss parts) |
| **Crush** | 압축 | Gravity (Lv5+) | +20% damage taken (vulnerability bucket). | 3 s | same | +10% |
| **Exposed** | 노출 | Light (evolutions/fusions) | +15–20% damage taken (vulnerability bucket). | 3–6 s | same | half |

Fusion-only statuses:

| Status | Korean | Rule | Elite / Boss |
|---|---|---|---|
| **Root** | 속박 | Cannot move; can still attack/shoot. | ×0.33 / immune |
| **Fear** | 공포 | Flees directly away from the player at 70% speed; no attacks. ICD 4 s. | 0.5 s / immune |
| **Blind** | 실명 | Enemy projectiles spawn with ±35° scatter; melee attacks miss 40%. | same / half duration |
| **Stasis** | 정지 | No action, cannot die; damage taken is stored and released (×1.3) at the end. | 1.0 s / immune |
| **Corroded** | 부식 | Resistances count as neutral; weaknesses +10%. | same / same |
| **Submerged** | 침수 | Cannot attack; +20% damage taken (bucket). | 1 s / immune |
| **Dazzled** | 현혹 | −50% attack speed. | same / half |
| **Disoriented** | 혼란 | −50% speed, random heading drift. | 0.5 s / immune |
| **Fall** | 추락 | Removed from play (untargetable, inactive) for the stated time, then ejected. | immune / immune |
| **Irradiated / Marked / Hexed / Volatile / Thermal Mark** | 피폭 / 표식 / 주술 / 휘발 / 열표식 | Spell-specific markers (see each spell); no effect by themselves. | same |

### 1.2 Buckets and caps
- **Vulnerability bucket** (Curse, Crush, Exposed, Submerged, Irradiated bonuses, `heartOfStorm`): additive, cap **+50%**
  (mini-boss +40%, boss **+30%**).
- **Slow bucket** (Chill, Wet, fields, wading, snowdrift, dunes): multiplicative per source, total capped at **−70%**
  (elite −50%, boss −30%). Freeze/Root/Stasis are not slows.
- **Displacement** per enemy per second capped at 20 m (prevents tornado + pull + knockback launching enemies across the
  map). Displacement never moves an enemy through walls; it slides along the steering grid.

### 1.3 Boss and elite diminishing returns (Tenacity)
- Elites: control durations as in the table (roughly ×0.5), no Tenacity.
- Mini-bosses and bosses keep a **Tenacity** counter T = number of *control* applications (Freeze, micro-stun, Stagger
  stop, Root, Fear, Stasis, Airborne, Fall, displacement > 1 m) in the last 8 s. Control duration multiplier =
  1 / (1 + 0.5·T). At T ≥ 4 the boss becomes **immune to control for 5 s** (floating label "저항", once per phase) and T
  resets. `bossbane` relic: decay 2× faster, reset per phase.
- Damage-over-time statuses never diminish but deal ×0.75 to bosses (DoT efficiency). %-max-HP effects use the per-spell
  boss values (always ≤ 1% per instance) and a global cap of 2% boss max HP per second from all %-based sources.

---

## 2. Enemy reactions (status × incoming element)

### 2.0 Combat v3 Stages B + C (2026-12-12) — overrides the numbers in 2.1 where they differ

The user's direction: element effects must be clearly felt, and reactions strong enough that using several elements
is far better than one (no penalty for repeating one element). Code: `src/data/reactions.ts`, `src/sim/reactions.ts`.

- **Ownership (2026-12-12): a reaction needs two different sources.** A spell never detonates a status only it
  applied; shared after a second source; environment / innate always shared (combat-v3-mana-reactions.md §2.9).
  §2.2's exclusions: only stormDeluge, thermalShock, emSingularity, eclipse, blazingBile remain (double mechanics).
- **Consume and re-prime.** Every reaction removes the status it used (R9 crystalConduct now breaks the Freeze, R11
  clears Grounded/Pull, R12 wildfire removes the source Burn, R14 the source Poison, R15 the Curse, R16 the Shock).
  Per-target ICD 0.5 s for all reactions (R18 0). Global caps unchanged.
- **Crowd detonation.** R1–R8 and the three new burst reactions also detonate every enemy within their radius carrying
  the same status (≤ 24, each consumed) — one event with `count` (FX_CONTRACT §9.6).
- **Strength** (the triggering hit = "hit"):

| id | was | now |
|---|---|---|
| R1 shatter | +100 % of hit, shards 30 % | +300 % of hit to the struck enemy and every frozen enemy in r3; shards 60 % + Chill |
| R2 toxicDetonation | 5 × stacks, splash 50 % | (12 × stacks + 0.8 × hit) per poisoned enemy, splash 60 % |
| R3 conductiveSurge | 50 % of hit, ≤ 10 | 20 + 200 % of hit + Shock to every wet enemy in r6, ≤ 12 |
| R4 flashFreeze | single target, Freeze 1.2 s | the wet crowd in r2.5: Freeze 1.5 s + 150 % of hit |
| R5 steamBurst | 10 + 150 % Burn left, cap 120 + 5/min, r2.5 | 40 + 300 % of the Burn left on every burning enemy in r3 + 180 % of hit, cap 240 + 10/min |
| R6 purgingFlare | 30 + 10 % max HP, cap 3 × hit | 80 + 12 % max HP (elite 4 %) + 50 % hit, cap 5 × hit, r3.5 |
| R7 gravitySlam | 25 + 8 % max HP, r2 | 60 + 10 % max HP + 50 % hit; the airborne crowd slams too; r3 |
| R8 overload | 20 + 40 % of hit, r2 | (60 + 180 % of hit) × (1 + 15 % per shocked enemy detonated), r3 |
| R9 crystalConduct | hit × 1.4 | hit × 2.2 |
| R10 thermalCrack | hit × 1.6 | hit × 2.5 |
| R11 crushingSpire | hit × 1.5 | hit × 2.2 |
| R16 magnetize arc | 15 | 30 + 40 % of hit |
| R18 evaporate | hit × 1.3 | hit × 2.0 |

- **Second pass (2026-12-12)** — numbers on the table above that changed, from the pair measurements
  (tools/sim/spellTable.ts base-pair builds): R2 toxicDetonation 12 → **16** × stacks · R3 conductiveSurge 20 + 200 % →
  **15 + 140 %** of hit · R4 flashFreeze 150 % → **110 %** of hit (+ base 15 → 12) · R6 purgingFlare 80 + 12 % max HP →
  **45 + 5 %** max HP · R8 overload base 60 → **40** (its level-scaled flat part, twice a second on the boss) · R10 thermalCrack × 2.5 → **× 2.0** · R12 wildfire Burn spread 75 % → **125 %** · R20 refraction
  15 + 120 % → **12 + 90 %** of hit · R18 evaporate now emits its `reaction` event (never a ward kind).
- **Fire partners with no reaction** (proposal only — no new reactions added): fire × light / dark / earth / gravity have
  no rule, and fire × wind (wildfire) is DoT only, so those fusions' base pairs measure 0.9–1.1 vs 1.5–2.8 for the
  reacting pairs. Options, cheapest first: (a) let light's Purge consume Burn for a small flare ("소각", Burn × Light,
  burst 30 + 60 % of hit, r2.5) — light then has a fire reaction without a new status; (b) Curse × Fire: the Burn ticks of
  a cursed enemy count as Curse hits (blight-like × 1.3) — no new event; (c) Heavy × Burn ("용암 파쇄"): an earth heavy
  hit on a burning enemy erupts for the Burn left × 2 in r2 (mirrors steamBurst); (d) gravity pull gathers burning
  enemies → a wildfire-style spread on implosion (reuse wildfire). Each would lift one fire pair by about +0.5 V.
- **New reactions** (one each for Light, Earth, Dark-adjacent): R19 `mudRoot` 진흙 속박 (Wet × Earth), R20 `refraction`
  굴절 (Chill 2+ / Freeze × Light), R21 `curseDischarge` 저주 방전 (Curse × Lightning) — numbers in FX_CONTRACT §9.6.
- **Statuses** (felt): Wet slow 25 % / 6 s · Chill 12 % per stack (elite cap 40 %) · Shock stun 0.35 s (elite 0.15) per
  1.5 s · Stagger 0.7 s (elite 0.35) · Curse = 2 × the spell's value (base +30 %), boss cap +15 %.
- **Elite wards**: × 0.5 damage until the matching reaction (one per elite, from the run's pool) or 0.4 × max HP
  erosion (first cut 0.35 / 0.5). **Pre-primed enemies**: 18 % of normal enemies from 0:40 are always wet / burning / frosted.
- **Reaction power formula** (`REACTION_SCALE`): `(base × (1 + 0.12 × (player level − 1)) + frac × max(trigger hit,
  priming hit)) × (1 + reaction potency)` — reactions no longer depend on how concentrated the build is.
- **Rain**: `lightningDouble` implemented — a lightning spell hit strikes twice 15 % of the time in rain.
- **Wind resonance collision** implemented (20 % of a knocking wind hit to the enemy and ≤ 2 it is pushed into).
- **Reaction mana**: 3 per enemy affected, ≤ 9 / s (Stage A: 1.5, ≤ 7).

### 2.1 Reaction table
"Hit" = the triggering damage instance after multipliers. "Max" = max targets affected by one reaction instance.
ICD is per reaction **per target**. Damage numbers scale with `catalystReaction` and the run's reaction modifiers.

| # | id | Korean | Present status | Incoming | Effect | Max | ICD | Floating label |
|---|---|---|---|---|---|---|---|---|
| R1 | `shatter` | 파쇄 | Freeze | **heavy** hit (Earth, Gravity implosion, meteor, any hit flagged heavy; with `brittleGlass` any hit ≥ 25) | +100% of the hit (same element); 6 ice shards r3, each 30% of the hit (Ice) to one enemy; ends Freeze | 1 + 6 | 2.0 s | "파쇄!" |
| R2 | `toxicDetonation` | 독폭발 | Poison ≥ 3 stacks | Fire | Consumes all stacks: target takes 5 × stacks (Poison); r3 burst deals 50% of that to neighbours; applies Burn | 1 + 8 | 1.5 s | "독폭발!" |
| R3 | `conductiveSurge` | 감전 확산 | Wet | Lightning | Arcs to every Wet enemy within 6 m: 50% of the hit (Lightning) + Shock; consumes Wet on all affected | 1 + 10 | 1.2 s | "감전 확산!" |
| R4 | `flashFreeze` | 순간 빙결 | Wet | Ice | Instant Freeze 1.2 s (elite: +4 Chill instead); consumes Wet | 1 | 1.5 s | "순간 빙결!" |
| R5 | `steamBurst` | 증기 폭발 | Burn | Water | r2.5 burst: 10 + 150% of the Burn's remaining damage (cap 120 + 5/min); removes Burn; leaves a **steam cloud** r3 for 2 s (destroys enemy projectiles entering, Blinds ranged inside) | 8 | 1.0 s | "증기 폭발!" |
| R6 | `purgingFlare` | 정화 폭발 | Curse | Light | Consumes Curse: r3 burst (Light) = 30 + 10% target max HP (elite 3%, boss 1%), capped at 3× the triggering hit; player heals 1 HP per enemy hit (cap 5) | 1 + 6 | 2.0 s | "정화 폭발!" |
| R7 | `gravitySlam` | 낙하 강타 | Airborne | Gravity | Slammed: 25 + 8% max HP (Gravity) + r2 shockwave 50% to neighbours + Stagger; Grounded 2 s | 1 + 6 | 2.0 s | "낙하 강타!" |
| R8 | `overload` | 과부하 | Shock | Fire | r2 burst: 20 + 40% of the hit (split Fire/Lightning) + Stagger; consumes Shock | 6 | 1.5 s | "과부하!" |
| R9 | `crystalConduct` | 결정 전도 | Freeze | Lightning | Hit +40%; the chain continuing from this target gains +2 jumps; Freeze is not broken | 1 | 1.0 s | "결정 전도!" |
| R10 | `thermalCrack` | 온도 균열 | Chill ≥ 2 or Freeze | Fire | Fire hit +60%; removes Chill/Freeze; applies Wet 2 s (meltwater) | 1 | 1.0 s | "온도 균열!" |
| R11 | `crushingSpire` | 압괴 | Grounded (by pull) | Earth | Earth hit ×1.5, ignores the floating penalty, Stagger even on elites (0.2 s) | 1 | 1.0 s | "압괴!" |
| R12 | `wildfire` | 들불 확산 | Burn | Wind | Burn spreads downwind (hit direction, or the weather wind in 강풍): 60° sector, 4 m, Burn at 75% dps | 4 | 1.0 s | "들불!" |
| R13 | `windChill` | 냉풍 | Wet | Wind | +2 Chill; consumes Wet (in 열풍 weather: no Chill, Wet is simply removed) | 1 | 1.5 s | "냉풍!" |
| R14 | `corrosiveSpread` | 부식 확산 | Poison | Water | Copies 50% of the target's stacks to Wet enemies within 3 m | 5 | 1.5 s | "부식 확산!" |
| R15 | `blight` | 역병 저주 | Curse | Poison (or Poison applied to a Cursed enemy) | Poison ticks 50% faster for 3 s; on death Contagion transfers full stacks | 1 | 3.0 s | "역병 저주!" |
| R16 | `magnetize` | 자기화 | Shock | Gravity | Pull on this enemy ×2 and Grounded; Shocked enemies pulled together exchange an arc (15) when within 1.5 m | 1 (+arcs ≤ 6) | 1.0 s | "자기화!" |
| R17 | `barrierBreak` | 방벽 붕괴 | Shield (any) | Light | Always: ×2 vs shield HP (part of Purge). When Light breaks the shield: stun 0.6 s (elite 0.3 s, boss none) + 20 flash damage | 1 | per shield | "방벽 붕괴!" |
| R18 | `evaporate` | 증발 | Wet | Fire | Fire hit ×1.3; removes Wet; this hit applies no Burn | 1 | — | (no label; modifier) |

Coverage check (all GAME_DESIGN §6 named reactions present): Wet+Lightning → R3 · Wet+Ice → R4 · Burn+Water → R5 ·
Poison+Fire → R2 · Freeze+heavy → R1 · Curse+Light → R6 · Airborne+Gravity → R7 · Burn+Wind → R12.

### 2.2 Priority (one reaction per hit per target)
If several statuses could react with an incoming hit, only the highest-priority eligible (ICD-ready) reaction fires;
the others do not consume their statuses.

1. Shatter (R1) — 2. Toxic Detonation (R2) — 3. Conductive Surge (R3) — 4. Flash Freeze (R4) — 5. Steam Burst (R5) —
6. Purging Flare (R6) — 7. Gravity Slam (R7) — 8. Overload (R8) — 9. Crystal Conduct (R9) — 10. Thermal Crack (R10) —
11. Crushing Spire (R11) — 12. Wildfire (R12) — 13. Wind Chill (R13) — 14. Corrosive Spread (R14) — 15. Blight (R15) —
16. Magnetize (R16) — 17. Evaporate (R18).

Barrier Break (R17) is not in the priority list: its ×2-vs-shield part always applies; its break-stun fires in
addition to whichever reaction (if any) is chosen.

Fused hits (two elements) test **both** elements against the list and take the single highest-priority match.
Spell-specific exclusions (a spell replacing a generic reaction with its own mechanic) are listed in
`SPELL_DATABASE.md` (Electric Downpour → no R3 from its own bolts; Thermal Shock → no R10; Eclipse → no R6;
Steam Geysers → no R5; Blazing Bile → no R2 from its own ignitions; Inferno Tornado → no R12).

### 2.3 Depth rule (≤ 2)
- Spell hits are depth 0. A reaction triggered by a depth‑d instance produces depth d+1 instances.
- Depth‑1 instances **can** trigger one more reaction (producing depth 2). Depth‑2 instances deal damage and apply
  statuses but **never trigger reactions**. (`chainCodex` epic relic raises the limit to 3.)
- Death-triggered effects (Kindling, Contagion, Black Flame leaps, Soulfire, Wraiths, Corpse Blooms, Thralls) inherit
  the depth of the killing instance; spell-internal secondary hits (shards, forks, arcs, chain jumps) keep the parent's
  depth.
- World reactions (§3) triggered by a depth‑d instance produce depth d+1 output, same limit.

### 2.4 Performance and readability caps
- Max reaction instances processed per sim step: 64 (excess queued to the next step, FIFO, max 3 steps, then dropped).
- Max 40 instances per reaction kind per second globally; beyond that the reaction still resolves for damage but emits
  no `reaction` event (no VFX/audio) — VFX budget manager stays in control.
- Floating labels: first 3 occurrences per reaction kind per run, then only on elites.
- Every reaction has a distinct VFX + sound (§6).

---

## 3. World reactions (environment objects × element)

### 3.1 Tags and objects
Worldgen places tagged objects (`WORLD_GENERATION.md` / `ENVIRONMENT_SYSTEM.md`). Spells also create tagged objects
(puddles, pillars, clouds, ice sheets). An object can carry several tags.

| Tag | Objects (examples) |
|---|---|
| `wet` | puddles, shallow pools, flood cells, lakes, rain-soaked ground (weather 폭우) |
| `conductive` | metal ruin fragments, mana pylons, crystal clusters, electrified puddles |
| `flammable` | dry grass patches (grid cells), wooden scaffolds, banners, dead vines |
| `reflective` | crystal clusters, mirror stones, ice sheets/walls (spell-made), Sanctum Prisms |
| `corrosive` | poison pools, acid moss, toxic puddles, plague flood |
| `heat` | heat vents, lava cracks, hellfire pits, cooling magma |
| `destructible` | cracked pillars, crates, rubble walls, statues, crystal clusters |
| `pullable` | loose boulders, debris piles, rubble left by Earth/heavy hits |
| `mana-active` | mana devices (마력 장치), resonance crystals (공명 수정), seal pylons (inactive until a Seal is done) |
| `poisonCloud` | Miasma clouds, toxic smoke, spell-made gas, swamp gas vents |

### 3.2 World reaction table
Damage values scale +4% per minute of run time (environment keeps pace with enemy HP). ICD is per object.

| Object × element | Effect (numbers) | ICD | VFX note |
|---|---|---|---|
| Puddle × **Lightning** | Electrified 3 s: 15 dps + Shock to enemies on it; arcs to other puddles within 4 m (1 hop) | 1 s | violet ripple rings + surface sparks |
| Puddle × **Ice** | Ice sheet 6 s: enemies on it −70% steering, knockback ×1.3, +1 Chill/s; tag `reflective` | — | frost spreads from the hit point across the puddle |
| Puddle × **Fire** | Steam vent 2 s (r2): destroys enemy projectiles, Blinds ranged inside; puddle removed (natural puddles return after 20 s) | 2 s | white steam column, hiss |
| Puddle × **Poison** | Becomes toxic puddle (`corrosive`) 8 s: +1 stack per 0.5 s | — | green tint bleeds through the water |
| Puddle × **Earth** | Mud 6 s: −40% speed | — | brown churn, splashes |
| Puddle × **Wind** | Spray: Wet to enemies within r3 downwind | 1 s | spray sheet ribbon |
| Puddle × **Gravity** | Water lifts into a floating orb then drops as a splash r2.5 (Wet, 20 dmg) | 3 s | levitating water blob |
| Poison cloud × **Fire** | **Gas explosion** r(cloud r + 1): 60 dmg + Burn; cloud consumed | per cloud | rolling fireball, black smoke |
| Poison cloud × **Wind** | Cloud pushed 6 m along the hit/wind direction, stretched (r +30%), +1 s | 1 s | cloud streaks |
| Poison cloud × **Light** | Cloud is burned off (removed) and its remaining duration becomes a 1 s **toxic glare**: Blind in r3 | per cloud | gold sparkles in green gas |
| Fire zone × **strong wind** (강풍 weather) | Fire zones spawn a copy 3 m downwind every 2 s (max 3 generations, 1.5 s life each) | — | ember drift ribbons |
| Flammable × **Fire** | Burns 8 s: r2.5 aura 12 dps + Burn; grass spreads to adjacent cells once per second (cap 12 cells per fire) | — | flame tongues on grass cards, ash decal after |
| Flammable × **Lightning** | Ignites (as × Fire) at 50% chance per strike | 2 s | spark then flame |
| Crystal (`reflective`) × **Light** | Beams refract: 2 rays ±35°, 10 m, 50%; the crystal stores light and pulses 3 s later (r4, 40 dmg, Purge) | 3 s | prismatic split, inner glow builds |
| Crystal (`conductive`) × **Lightning** | **Capacitor**: after 3 s discharges arcs to 4 enemies within 8 m (40 each) | 4 s | crackling inside the crystal, then arcs |
| Crystal (`destructible`) × **heavy/Earth** | Shatters: r4 shard burst 50 dmg, drops XP, leaves rubble (`pullable`) | — | crystal debris, chime |
| Metal ruin (`conductive`) × **Lightning** | Relay: chains pass through the object without spending a jump, +4 m range from it | — | arc touches the metal, glowing seams |
| Rubble (`pullable`) × **Gravity** | Pulled to the gravity centre; on implosion/discharge adds 25 dmg r2 shrapnel per rubble (max 3) | — | rocks orbit then explode outward |
| Ground (soft) × **Earth** (heavy) | Leaves a rubble pile (`pullable`, max 6 alive); Earth pillars on soft ground +1 s | — | dirt mound decal |
| Heat vent × **Ice** | Thermal burst: vent sealed 10 s, steam blast r4: 40 + Wet + Blind | 10 s | steam explosion + frost cap on the vent |
| Heat vent × **Fire** | Eruption r3: 80 + Burn + Airborne | 5 s | lava spout |
| Heat vent × **Water** | Geyser r2.5: Airborne 1 s + Wet | 3 s | water + steam column |
| Corrosive pool × **Water** | Spreads (r +1 m, max +3) | — | green tide |
| Corrosive pool × **Fire** | Toxic smoke cloud r3, 4 s (+1 stack per 0.5 s, `poisonCloud`) | 4 s | green-black smoke |
| Ice sheet × **Fire** | Melts into a puddle (`wet`) | — | melt ripple |
| Mana device × **Dark** | **Overload**: dark nova r6 (60 + Curse), disables enemy support auras within 12 m for 6 s | 20 s | violet implosion, device sigils flicker |
| Mana device × **Lightning** | Charged 10 s: player spells within r8 cast 15% faster | 20 s | device rings spin, violet glow |
| Mana device × **Light** | Projects a beam at the nearest enemy every 1 s for 6 s (30 dmg, Purge) | 20 s | gold beam from device |
| Resonance crystal × **resonant element** | Empowers the run's resonance rule ×2 for 20 s (`GAME_DESIGN.md` §3) | single use | crystal shatters into resonance-coloured motes |
| Destructible × **heavy** | Breaks: shrapnel r3, 30 dmg; drops pots' XP/heal | — | debris chunks |

Rules: world reactions never damage the player. Objects that block the critical path cannot be permanently destroyed
(they respawn after 20 s). Emitted as `env` events (`kind` = row id, §6).

---

## 4. Weather and time of day

Global constraints (`GAME_DESIGN.md` §8): one weather per run (+ one telegraphed shift); effects are **rule changes**
first; any numeric effect on a single element's effectiveness stays within about ±30%; no element is ever disabled.
"Effectiveness" is measured in the sim as that element's pack DPS on a neutral test map; each weather row lists the
expected net swing.

### 4.1 Weather × element

**맑음 Clear** — baseline. Light beams +10% length. No other changes. (Swing: Light +5%.)

**폭우 Downpour**
| Element | Rule |
|---|---|
| Water | Waves, floods, cells +20% size; puddles last 2× |
| Lightning | Every enemy outdoors becomes Wet every 6 s (rain); each Lightning cast has a 15% chance to strike twice |
| Fire | Burn duration −30%; lava/ember pools cool 2× faster; fire zones cannot spread (Wildfire range −50%). Black Flame immune to rain |
| Poison | Clouds −25% duration (washed down) but leave a toxic puddle when they expire |
| Earth | Spires leave mud puddles (r1, 4 s, −40% speed); Dune Wake dunes become mud |
| Light | Beam length −15% |
| Ice | Wet rain makes Flash Freeze frequent (no rule change needed — emergent) |
Net: Water/Lightning/Ice +15–25%, Fire −20–25%, Light −10%.

**강풍 Gale** — a global wind vector (rotates 10° per minute; HUD arrow).
| Element | Rule |
|---|---|
| Wind | Knockback +25%; travel downwind +30%, upwind −20% |
| Fire | Burning enemies spread Burn downwind automatically every 2 s (Wildfire without a Wind hit, 1 target); fire zones spread (§3) |
| Poison | Clouds drift with the wind at 2 m/s and stretch (r +20%) — strong downwind, weak upwind |
| Projectiles (all) | Upwind projectiles −15% speed; downwind +15% |
| Earth | Heavy hits raise dust: Blind ranged within r3 for 1 s |
| Ice | Whiteout-type fronts +30% travel downwind |
Net: Wind +20%, Fire +15% (positioning-dependent), Poison ±20% by direction.

**한파 Cold Snap**
| Element | Rule |
|---|---|
| Ice | Freeze threshold −1 (4 stacks; elites 7); Freeze +0.3 s |
| Water | Puddles freeze into ice sheets automatically after 4 s |
| Fire | Burn dps −20%, but Thermal Crack and Steam Burst +30% damage |
| Wind | Wind Chill (R13) works without Wet: every Wind hit adds +1 Chill |
| Poison | Poison tick rate −15% (sluggish) |
Net: Ice +25%, Wind +10%, Fire −10% (reaction-dependent), Poison −15%.

**열풍 Heatwave**
| Element | Rule |
|---|---|
| Fire | Burn duration +50%; Heat cap +1 (4); grass is always `flammable` (more fire spread) |
| Ice | Freeze duration −30%; frozen enemies thaw into Wet |
| Water | Puddles evaporate in half the time; Wet duration −30% |
| Poison | Clouds rise: r +20%, duration −20% |
| Wind | Wildfire range +2 m; Wind Chill disabled |
| Earth | Heat vents erupt by themselves every 15 s (environmental hazard to enemies only) |
Net: Fire +25%, Earth +5%, Ice −20%, Water −15%.

**짙은 안개 Dense Fog**
| Element | Rule |
|---|---|
| All targeting | Auto-target ranges capped at 12 m (Nearest/Strongest/Densest); enemy aggro radius −30% |
| Light | Range −20%, but enemies hit by Light are **Revealed** 4 s (+10% damage taken, bucket) |
| Dark | Field/zone radius +25%; Curse duration +2 s |
| Poison | Cloud radius +20% |
| Lightning | Chain jump range −1 m |
| Ranged enemies | Projectile range −20% |
| Wind | Wind spells clear fog locally (visual) and their knockback +10% |
Net: Dark +20%, Poison +10%, Light ±0 (range loss vs Reveal), Lightning −10%.

**저중력 Low Gravity**
| Element | Rule |
|---|---|
| Wind | Airborne durations +50%; knockback +30% |
| Gravity | Pull speed +30%; implosion radius +15% |
| Earth | Spires −15% damage (lighter rocks), but rubble/debris shards +1 per source |
| Water | Waves and geysers lift Airborne (0.5 s) on hit |
| Player | Dash +2 m |
| All | Airborne + Gravity Slam becomes very common (emergent) |
Net: Wind +20%, Gravity +20%, Earth −10%.

**마력 폭풍 Mana Storm** — neutral mana bolts strike random spots (telegraphed, can hit enemies and the player).
| Element | Rule |
|---|---|
| Phase element | Every 45 s the storm's **phase element** cycles through the run's pool (HUD icon); that element: cooldowns −10%, damage +15% |
| Lightning | +1 chain jump; mana bolts striking near Shocked enemies chain into them |
| Light / Dark | Mana devices pulse every 10 s for free (as if hit by the phase element) |
Net: every element +10% for 1/7 of the run (phase); Lightning +10%; no losers — a "high-chaos" weather.

**수정 공명 Crystal Resonance**
| Element | Rule |
|---|---|
| Worldgen | +50% crystal clusters; crystals pulse visibly |
| Light | Beams refract on every crystal and on Frozen enemies (Frozen count as `reflective`) |
| Lightning | Crystals relay chains (as metal ruins) |
| Earth | Heavy hits on crystals shatter for double shards |
| Ice | Ice walls/sheets/statues gain `conductive` too |
| Poison / Fire | Crystal swarm enemies get +10% resist to Poison/Fire (they are "tuned") |
Net: Light +25%, Lightning +15%, Earth +10%, Poison/Fire −10%.

**차원 불안정 Dimensional Instability** — small rifts (r2) open and close randomly every ~6 s; enemies entering a rift
teleport 6–10 m.
| Element | Rule |
|---|---|
| Gravity | Pull fields +20% radius; singularities/horizons jitter 1 m (visual + small randomness) |
| Dark | Erase/execute thresholds +5%; Curse spreads on teleport (enemies teleported by rifts while Cursed Curse the 2 nearest at the exit) |
| Projectiles (all) | 10% chance to blink forward 4 m mid-flight |
| Light | Purge also closes a rift it hits (removes it 6 s) |
| Earth | Pillars/walls block rifts (rifts cannot open within 3 m of them) |
Net: Gravity +15%, Dark +15%, others ±5%.

### 4.2 Time of day (secondary, small)
| Time | Korean | Rule |
|---|---|---|
| Dusk | 황혼 | neutral |
| Dawn | 새벽 | Light +10% beam length |
| Midday | 한낮 | Light rays +1 target where a spell lists it; Dark zone radius −10% |
| Blue night | 푸른 밤 | Dark zone radius +10%; Ice Chill +1 on the first hit per enemy |
| Starry night | 별밤 | Dark/Gravity cosmic spells (meteors, comets, sun) +1 fragment/tail second as listed; Light −5% |
| Eclipse | 일식 | Light and Dark both +10%; Eclipse-type spells per their entries |
| Mana-storm sky | 마력 폭풍 하늘 | visual pairing for 마력 폭풍 weather; no extra rule |
Time-of-day effects stack with weather but share the ±30% cap per element.

---

## 5. Elemental resonances (원소 공명)

One per run, always in the element pool. Each **changes a rule** of that element (applies to base, evolved, the
matching half of fused, and legendary spells of that element). Resonance Crystals double the stated values for 20 s.

| Element | Korean name | Rule change | Crystal-empowered |
|---|---|---|---|
| Fire | "불꽃 공명" | Burn does not expire while the enemy is within 4 m of another Burning enemy; Burn spreads on death to 1 neighbour (as Kindling) | spreads to 2; Heat cap +1 |
| Water | "물결 공명" | Wet no longer expires by time (only consumed by reactions or Fire); your puddles flow 1 m/s toward the nearest enemy and merge | all your puddles are also `conductive` |
| Ice | "서리 공명" | Freeze threshold 4 (elite 7); Frozen enemies that die shatter (free Shatter at 50%, depth 1) | Freeze +0.5 s |
| Lightning | "뇌전 공명" | Chains no longer lose damage per jump; Shock micro-stun ICD 0.6 s | +1 jump on every chain |
| Poison | "독성 공명" | Stack cap +5; Contagion transfers full stacks on any death (not half) | contagion range 5 m |
| Wind | "바람 공명" | Knockback into another enemy or obstacle deals 20% of the knocking hit to both (collision damage) | collisions also Stagger |
| Earth | "대지 공명" | Every Earth hit is heavy; obstacles you create (pillars, mounds, walls, ravines) last 2× and explode for 30 dmg r2 when they expire | explosion 60 |
| Light | "빛 공명" | Beams refract once off every enemy they kill (one 6 m ray at 50%); Purge also removes 1 mutation buff permanently from non-elites | refract off every enemy hit, not only kills |
| Dark | "어둠 공명" | Curse is contagious: a Cursed enemy's death Curses the 2 nearest within 4 m; lifesteal cap ×2 | Curse +5% (bucket) |
| Gravity | "중력 공명" | Enemies colliding while being pulled take 10 dmg per collision (cap 5 per enemy per pull); floaters within 6 m of any of your gravity effects are permanently Grounded | collision dmg 20 |

---

## 6. Event and VFX keys

| Event | `kind` keys |
|---|---|
| `reaction` | `mudRoot`, `refraction`, `curseDischarge`, `wardBreak` (combat v3), `shatter`, `toxicDetonation`, `conductiveSurge`, `flashFreeze`, `steamBurst`, `purgingFlare`, `gravitySlam`, `overload`, `crystalConduct`, `thermalCrack`, `crushingSpire`, `wildfire`, `windChill`, `corrosiveSpread`, `blight`, `magnetize`, `barrierBreak`, `evaporate` (since 2026-12-12; never a ward kind) |
| `env` | `puddleElectrify`, `puddleFreeze`, `puddleSteam`, `puddleToxic`, `puddleMud`, `puddleSpray`, `puddleLift`, `gasExplosion`, `gasPush`, `gasBurnOff`, `fireSpread`, `flammableIgnite`, `crystalRefract`, `crystalCapacitor`, `crystalShatter`, `metalRelay`, `rubblePull`, `rubbleSpawn`, `ventThermal`, `ventErupt`, `ventGeyser`, `corrosiveSpread`, `corrosiveSmoke`, `iceMelt`, `deviceOverload`, `deviceCharge`, `deviceBeam`, `resonanceEmpower`, `destructibleBreak` |
| `status` | `burn`, `wet`, `chill`, `freeze`, `shock`, `poison`, `airborne`, `stagger`, `curse`, `purge`, `grounded`, `crush`, `exposed`, `root`, `fear`, `blind`, `stasis`, `corroded`, `submerged`, `dazzled`, `disoriented`, `fall` (only on application edge, rate-limited to 30/s total) |

VFX recipe guidance for reactions (all ≥ 4 layers per `ART_DIRECTION.md` §4, sized to `radius`):

| Reaction | Mesh | Particles | Ribbons | Ground | Light | Screen | Audio |
|---|---|---|---|---|---|---|---|
| 파쇄 Shatter | ice-shell break-apart | hex shards radial | — | frost burst decal | cyan flash sprite | 2-frame hit-stop | glass crash |
| 독폭발 Toxic Detonation | green-orange fireball shell | bubbles → embers | — | green scorch | orange pooled flash | small shake | wet boom |
| 감전 확산 Conductive Surge | — | sparks per target | branching arcs between all targets | wet hex ripple | violet flash | flash (rate-capped) | crackle sweep |
| 순간 빙결 Flash Freeze | ice-shell grow on enemy | frost mist | — | frost creep | — | — | snap-freeze |
| 증기 폭발 Steam Burst | steam dome | steam + droplets | — | wet ring | white flash sprite | heat distortion | hiss-boom |
| 정화 폭발 Purging Flare | geometric sigil burst | gold motes | rays | sigil decal | gold flash | brief bloom | bell + whoosh |
| 낙하 강타 Gravity Slam | shock ring | dust, pebbles | fall streak | crater crack | — | small shake | thud |
| 과부하 Overload | violet-orange sphere | sparks + embers | short arcs | scorch star | flash | — | zap-boom |
| 결정 전도 Crystal Conduct | crystal glint | sparks inside ice | extra-bright arcs | — | cyan-violet sprite | — | chime-crackle |
| 온도 균열 Thermal Crack | cracking ice → steam | steam puffs | red crack lines | melt puddle decal | orange sprite | — | crack-sizzle |
| 압괴 Crushing Spire | oversized spire | rock chunks | — | crack | — | 1-frame hit-stop | crunch |
| 들불 Wildfire | — | embers streaming downwind | ember trail ribbons | small scorch | — | — | whoosh-crackle |
| 냉풍 Wind Chill | — | frost streaks | wind ribbon tinted cyan | — | — | — | icy gust |
| 부식 확산 Corrosive Spread | — | green droplets | thin green arcs to targets | stain | — | — | drip-splash |
| 역병 저주 Blight | violet-green aura shell | dark spores | — | — | — | — | low hiss |
| 자기화 Magnetize | field-line shells | iron filings | short arcs | — | violet sprite | lensing pulse | hum-snap |
| 방벽 붕괴 Barrier Break | shield shatter (shield mesh) | gold-white shards | — | — | flash | 2-frame hit-stop | glass + bell |
