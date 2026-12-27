# ARCANE ASCENSION — Game Design Document

> ## CONTROL REDESIGN — user decision 2026-12-11 (supersedes every "auto-cast" statement below)
> The user found the auto-cast build "just a Vampire Survivors clone" and wants Diablo-like control (not Dark Souls precision).
> - **Manual casting, no basic attack.** Five spell slots on `LMB / RMB / Q / E / R` (defaults; rebindable in settings), aimed
>   with the mouse cursor. Holding a button repeats the cast. Dash `Space`, ultimate `F`, interact `G`.
> - **Per-slot auto-cast toggle** (user idea): a slot set to auto casts at the cursor position every time it is ready.
>   Toggle with number keys `1–5` (and in the pause screen). Auto slots keep a mana reserve and do not fire at empty ground.
> - **Mana.** Rapid spells cost 0 (short cooldown only) so the player can always act; big spells are limited mainly by mana.
>   Max mana / regen / cost become passive and relic axes. Ultimate = free casting while active.
> - **Fewer enemies.** 20–40 on screen normally, 60–80 at peaks, spawned in packs with breathing room; hordes only for seal
>   defence and the Collapse. XP per enemy scaled so ~38 level-ups per run still holds.
> - **Spells differ on explicit axes** (cast type: aimed / target / ground / cone / beam / self; rapid-weak vs slow-strong;
>   single-target vs area). Fusions inherit the cast type of the majority parent.
> - **Unchanged:** growth rules (Lv1–5, evolution, fusion from two Lv5 parents, evolved spells cannot fuse), world generation,
>   enemies and roles, seals / boss, 20-minute run. Skill trees and a neutral basic attack were considered and dropped.
> - **Order of work:** a control prototype first (frostLances, fireball, chainLightning, stoneSpires properly designed; the other
>   spells through a generic aimed fallback), which is the user's first hands-on playtest; widen to all spells after that.
> - **Implemented 2026-12-11:** key rebinding (settings › 조작: 5 slots, dash, ultimate, interact → any key, LMB/MMB/RMB or a
>   wheel direction; a bound wheel direction casts instead of zooming; `src/core/bindings.ts`), slot swap and per-slot auto-cast
>   toggle in the pause screen, starter `emberBolt` (불씨 탄) for emberPilgrim. Movement `WASD`, auto toggles `1–5`, pause `Esc` are fixed.

> ## CASTING MODEL v2 — user decisions 2026-12-11 (later the same day; supersedes the box above where they differ)
> Decided in a design discussion after an external review of `GAME_MANUAL.html`. **Design only — nothing below is
> implemented yet.** Per-spell assignment: `SPELL_DATABASE.md` §0.6. Korean summary for the user: `GAME_MANUAL.html` §17.
>
> **Decided by the user**
> 1. **Two independent axes classify every spell.**
>    - *Input model* — **연사 rapid** (hold; ~~0 mana~~ small mana per cast since combat v3; short cooldown) · **단발 tap** (one press; mana per cast) ·
>      **집중 channel** (active while held; mana per second; no cooldown) · **지속 sustained** (one press; lasts N seconds;
>      mana per cast; level-ups raise duration / damage / count).
>    - *Aim* — **방향 direction** · **지점 point** · **조준 없음 none** (centred on / around the player).
>    - **The `target` (자동 조준) cast type is removed**: enemies come in packs and mouse aim is easy. 연쇄 번개 becomes
>      direction-aimed. `cone` and `beam` are shapes of direction aim, `self` is "none".
>    - A sustained spell needs no utility restriction: "a gale rages around me for N s dealing damage" and "lightning
>      strikes everywhere on screen for N s" are valid, full-damage spells.
> 2. **Evolution keeps the grain of its spell.** An evolved spell stays in the same grid cell (input model × aim) and the
>    same mana class as its base; it grows in scale and adds behaviour. **This reverses `SPELL_DATABASE.md` §2 "every tier
>    replaces the attack mechanic".** A **fusion may move to another cell** — that is where the hand feel is allowed to
>    change. One-line rule: *evolution grows inside its cell, fusion may change cells.*
> 3. **No separate ultimate.** 원소 폭주 (the `F` key, the charge meter, the `ultCharge` stat) is removed.
> 4. **Auto-cast is earned, not free.**
>    - Not available by default. New passive **"자동 술식"**, **2 levels**: each level unlocks one auto slot.
>      순례 (difficulty 0) starts with one auto slot → max 3 on 순례, max 2 on 시련 / 붕괴.
>    - **Auto belongs to the slot, not to the spell.** What is automated is decided by moving a spell into an auto slot
>      (pause-screen swap); evolving / fusing does not change it.
>    - **An auto slot behaves exactly like a held button.** Both auto-only guards are removed (the "enemy near the aim
>      point" check and the 30 % mana reserve). Channel spells may be automated too.
>
> 5. **Fusion accessibility.** (a) The fuse-partner card weight (×1.5) applies as soon as an owned base spell reaches
>    **Lv3**, not only after mastery, so a pair can be planned before the first Lv5. (b) **A way to replace a spell:** at an
>    원소 제단 with all five slots full, the player may swap one owned spell for a spell of the altar's element (the new
>    spell keeps part of the replaced spell's levels — draft: half, rounded up). Authoring check that goes with it: every
>    run's 7-element pool must contain enough authored fusion pairs to make a fusion reachable.
> 6. **The world is spell material (kick 1) — the game's headline identity.** This is not a new system: the sim already
>    runs world reactions (`src/data/environment.ts` `WORLD_REACTIONS`, `ELEMENTAL_INTERACTIONS.md` §3): puddles that
>    electrify and arc to neighbouring puddles, freeze into slowing ice sheets, steam, turn toxic or to mud, spray or lift;
>    poison clouds that explode on fire and drift on wind; dry brush that ignites; crystals that refract light, store
>    lightning and shatter; heat vents; mana conduits. The manual and the briefing only showed weather as stat lines, so
>    it read as absent. Work: **(i) show it** — briefing, HUD and card synergy lines name the phenomenon ("웅덩이에 번개 →
>    전류가 번짐"), not a percentage; readable VFX for every world state; **(ii) grow it** — every weather owns one
>    signature phenomenon the player can exploit (rain: puddles everywhere that conduct; gale: fire and clouds drift and
>    wind spells steer them; cold snap: puddles freeze, enemies slide; low gravity: lifted enemies slam for a shockwave;
>    …); **(iii) author spells against it** — every new spell lists which world objects it creates or triggers.
> 7. **Seals change the laws of the world (kick 3).** Completing a seal offers **a choice of 1 of 3 "세계 법칙"** instead
>    of the relic choice (relics stay on chests and cursed altars). A law is a battlefield-wide rule, never a personal
>    stat, and stays for the rest of the run; 3–5 seals = 3–5 laws, so the player builds the world as well as the
>    character. 봉인 해제 시 경험치 결정을 흡수하고 불안정이 1 오릅니다.
>    Draft laws (to be authored, ~10–12 total): 전도하는 대지 (every puddle conducts; kills leave small puddles) ·
>    번지는 불길 (burning ground creeps toward the nearest enemy) · 영구 동토 (wet enemies leave an ice sheet when they
>    die) · 얕은 중력 (airborne lasts longer; landing causes a shockwave) · 마력 전염 (an elemental reaction repeats on one
>    nearby enemy) · 붕괴의 메아리 (dead enemies pull neighbours for a moment) · 원소 과잉 (the resonant element's rule is
>    doubled, but enemies mutate to resist it more often) · 자라나는 수정 (resonance crystals regrow).
>
> 8. **No separate starter spell.** A character starts with **its element's base spell** in slot 1, whatever its input
>    model: 재의 순례자 → 화염구 (단발, mana), 서리 기록관 → 서리 창, 폭풍 방랑자 → 연쇄 번개. `emberBolt` 불씨 탄 is removed.
>    The starting spell is an ordinary base spell — it levels, **evolves and fuses** like any other.
> 9. **[Superseded 2026-12-12 by combat v3 — `docs/game/combat-v3-mana-reactions.md`: every spell costs mana, rapid too;
>    the rapid cell is 화염구 + 서리 창; mana comes from regeneration, passives and reactions only (no hit / kill refund).]**
>    **Mana recovery sources (adopted; numbers are drafts).** They replace the ultimate's free-casting window and make
>    rapid spells the generators of a generator / spender loop: (a) a **rapid cast that hits** at least one enemy restores
>    ≈1 mana; (b) a **successful elemental reaction** refunds ≈3 mana (reactions already have a per-target ICD; cap ≈3
>    refunds per second); (c) mana max / regen / cost become passive and relic axes (e.g. a passive "마력 순환").
>    *Claude's addition, to be confirmed:* (d) every kill restores a little mana (≈0.5) so that a character who starts
>    with a mana spell and owns no rapid spell yet (재의 순례자 with 화염구) is not limited to regen alone in the opening.
> 10. **해일 is a long-cooldown launched wave.** 단발 × 방향, limited by its cooldown rather than by mana (draft: 7 s, low
>    mana): a wide wall of water that travels far along the aim and **sweeps enemies away with it** — off ledges where it
>    can — leaving puddles in its wake. It is not a channel.
> 11. **Wards (4th / 5th seal): on hold.** They keep removing boss HP (−15 % each); "a ward removes a boss pattern" is
>    shelved, not rejected.
>
> 12. **A third axis: cadence.** Spells are also spread over how often they are pressed — **수시** (rapid, < 1 s) ·
>    **자주** (every 1–3 s, mana-limited) · **가끔** (every 6–12 s, cooldown-limited) — so a five-slot build is not five
>    buttons on the same beat. (From a second external review; the user took Claude's recommended subset.)
> 13. **Base spells re-cut so that no three share a cell** (per-spell table: `SPELL_DATABASE.md` §0.6):
>    - **독안개 → 지속 × 조준 없음, movement trail.** After the cast the player leaves poison cloud along the path walked
>      for N s; moving is the aiming. A laid trail is a fuse for fire (gas explosion). 가끔.
>    - **저주의 장 → 집중 × 지점.** While held, a dark field stays at the cursor point, curses what is inside and drains
>      life (heal capped). The second channel base spell, unlike 프리즘 광선 (a line).
>    - **중력장** stays 지속 × 지점 but becomes 가끔 (pull ≈3 s, then implode); **바람 칼날** is 가끔 (≈6 s of blades).
>    - **대지 송곳 is NOT changed** (proposal to make it a self-centred shockwave rejected): it stays the expensive aimed
>      point nuke — the one base spell that rewards predicting where enemies will be, and the anchor of the gravity →
>      spire, freeze → shatter and shield-bypass interactions. No-aim base spells stay at two.
>    - Rules that come with it: **a sustained spell's cooldown starts when its effect ends** (cooldown reduction can never
>      make it permanent); **channelling does not block other casts** (hold the dark field with one button and shoot
>      into it with another).
> 14. **Numbers come later.** Mana costs, cooldowns and passive values are tuned only after the spell identities are
>    settled; every number in this box and in §0.6 is a placeholder.
>
> **Proposed by Claude in that discussion, not contradicted by the user (treat as the working design, confirm in playtest)**
> - Auto slots unlock from the last slot backwards (`R` → `E` → `Q`); the two mouse buttons are always manual.
> - Number keys keep toggling an auto slot off / on (needed once the guards are gone, e.g. to save mana for the boss).
> - Spell-side rules that replace the removed guards (they apply to a held button as well): a 조준 없음 sustained spell
>   cannot be re-cast while it is active; point / direction sustained spells have a per-spell cap of simultaneous instances
>   (oldest replaced); a channel needs a minimum mana (≈10) to start.
> - Channel details still to design: status application rate per tick (chill must not freeze instantly), and what
>   "cooldown reduction" does for a channel (tick rate or drain).
> - Sustained 조준 없음 spells get lower damage per mana than aimed spells (≈60–70 %): no aim, wide, safe.
> - A fusion card that consumes a rapid parent shows "연사형 소실" on the card. *(Combat v3: rapid is no longer free, so this is
>   information only — the build would have no rapid-input spell left.)*
>
> **Open — to check in the playtest**
> - 재의 순례자 opens with a mana spell and no rapid spell: is the first minute too slow even with 9(d)?

> Korean title: **아케인 어센션: 부서진 세계의 메아리** · Working world name: **황혼의 부유 유적 (The Shattered Sanctuary)**
> Status: living document. Director-level decisions live here; per-system detail lives in
> `SPELL_DATABASE.md`, `ENEMY_DATABASE.md`, `ENVIRONMENT_SYSTEM.md`, `ELEMENTAL_INTERACTIONS.md`, `WORLD_GENERATION.md`.
> All player-facing text is Korean (i18n keys, English later). This doc is written in English because it is the
> shared context for implementation agents; Korean in-game names are quoted verbatim.

## 1. Pillars (every decision is judged against these)

1. **A beautiful, finished 3D fantasy world** — one world, all art budget in it.
2. **Overwhelming spell VFX** — the top art investment; growth must be visible, not just numeric.
3. **Discovery through growth and fusion** — mastering, evolving and fusing spells creates new mechanics.
4. **Adapting to a different world every run** — terrain × environment × monsters × fusion shape the best build.
5. **Power fantasy** — fragile at minute 0, world-shaking at minute 20, still readable.

Identity constraints (never break): single world (no map select) · the world re-forms every run · fusion = new mechanic ·
environment and monsters must change spell choices · it must be fun to replay, not just pretty.

## 2. One-paragraph pitch

You are the last elementalist. Each run drops you into a freshly re-formed floating ruin at the edge of a broken sky.
Spells cast themselves; you move, dodge, explore and choose. Kill → XP → pick 1 of 3 cards. Master a spell (Lv5) and
either **evolve** it into a pure, deeper form or **fuse** it with another mastered spell into a brand-new spell that
frees a slot. Read this run's weather, resonance, terrain and monster ecology, activate the Seal Devices scattered
across the islands, open the Core and put down the Calamity that is tearing the world apart.

## 3. Run structure (target 20–25 min win, hard cap pressure after 20:00)

| Phase | Time | What happens |
|---|---|---|
| Arrival | 0:00 | Run briefing card (environment, resonance, dominant monsters, terrain pattern, hinted calamity). One starting spell. Safe start plaza. |
| Early | 0–5 min | Weak swarm, first 2–3 new spells, first chest 30–40 m from start, first Seal visible on minimap. |
| Mid | 5–13 min | New enemy roles, first elites (~4:00), first mastery at ~6–8 min, first evolution/fusion ~8–10 min, 1–2 Seals activated. |
| Late | 13–20 min | Dense hordes, 2–3 evolved/fused spells, mid-run environment shift (telegraphed 30 s ahead), Core opens at 3 Seals (4 on 붕괴). |
| Calamity | when player enters the open Core | Multi-phase boss (3–4 min). Victory → world-restoration cinematic → results. |
| Collapse | 20:00+ if boss not started | "세계 붕괴": escalating Collapse Wraith waves + shrinking safe light; forces the boss or death. Never a silent timer — HUD warns at 18:00. |

**Pick budget:** a full run grants ≈ **38 level-up picks** (plus offers from chests/altars/seals/crucibles).
All spell/passive balance assumes this budget; the XP curve is tuned to it (first pick < 20 s, then slowing).

### Seal Devices (봉인 장치)
- 5 per world, **3 required on 순례·시련, 4 on 붕괴** to open the Core (중심 마력 기관). Placed by worldgen on distinct landmarks, at least 2 on different
  terrain types; always reachable.
- Activation = stand inside the seal ring (r≈9 m) for a 25 s channel while a themed elite wave attacks. Leaving the ring
  pauses (does not reset) the channel. This is a deliberate "you cannot kite forever" combat test.
- 해제한 봉인마다 경험치 결정을 흡수하고 필드 불안정이 1 오른다. 이후 등장하는 필드 적의 체력·피해 보정은 단계당 10%, 등장 예산 보정은 8%다.
- 감시자의 기본 체력은 720, 이동 속도는 2.5다. 완료한 봉인마다 체력에 15%를 추가해 공통 보정과 합쳐 25%씩 오른다. 저주받은 제단의 불안정에는 공통 보정만 붙는다.
- 감시자는 대지 충격파 → 결정 돌진 → 대지 충격파 → 대지 붕괴 순으로 공격한다. 충격파는 1.1초 예고 뒤 확장한다. 돌진은 0.9초 전에 표시한 방향으로 10m 이동하며 기존 접촉 피해만 준다. 이미 밀착한 경우에는 돌진 대신 대지 붕괴를 사용한다. 붕괴는 표적과 양옆을 미리 표시하고 0.95초 뒤부터 0.35초 간격으로 세 지점을 타격한다.
- 감시자의 공격 후 대기 시간은 필드 3.2초, 봉인 수비 5.5초다. 체력 50% 이하에서는 한 번에 두 패턴을 연계한다. 두 번째 공격을 예고하기 전에는 필드 0.9초, 봉인 수비 2.2초를 기다리고, 연계가 끝나면 평소대로 쉰다. 공격력은 동일하다.
- 위 보정 후 새로 등장하는 정예·감시자에게만 추가 체력 배율을 곱한다. 봉인 0/1/2/3/4개 이상 완료 순으로 정예는 1/1.125/1.25/1.375/1.5배, 감시자는 1/1.25/1.5/1.75/2배다. 첫 봉인 수비에는 추가 배율이 없고 세 번째 수비는 2개 완료 기준이다. 다섯 번째 봉인 해제 후에도 기존 불안정은 증가한다. 추가 체력 배율은 경험치와 공격력에 적용하지 않는다.
- 순례는 초당 생명력 0.2를 회복한다. 시련·붕괴는 기본 재생이 없다. 생명의 샘 각인은 단계에 따라 초당 0.15·0.32·0.55를 더한다.
- 순례의 적 체력 배율은 1배다. 3~8분에 새로 등장하는 적의 체력 배율을 시련은 1.5→1.7배, 붕괴는 2→2.55배로 올린다. 5~10분에는 필드 목표 적 수를 각각 10%, 20%까지 늘린다. 재앙전의 잡몹 목표 수는 그대로 유지한다.
- 재앙은 후반 체력 배율을 쓰며 기본 패턴 간격에 순례 1.3배, 시련 0.92배, 붕괴 0.85배를 적용한다.
- 기본 경험치 배율은 순례 100%, 시련 130%, 붕괴 155%로 한 판 내내 유지된다.
- Every seal offers a **World Law** (3 of the 10 in `src/data/worldLaws.ts`, pick one, no skip / reroll / banish; at least
  one of the three works without any particular spell or status). A law changes the whole battlefield for the rest of
  the run. Relics now come only from chests and cursed altars (2026-12-12).
- 세 번째 봉인에서 남은 두 봉인의 결계를 공개한다. 네 번째부터 해당 장치의 결계를 하나씩 제거한다. 붕괴는 네 번째가 필수다. 남은 결계가 2개, 1개, 0개이면 재앙 체력은 각각 108%, 104%, 100%다. 선택 봉인에서 오른 불안정은 필드에만 적용하며 제단의 저주는 재앙에도 적용한다.

### Exploration objects (all placed by seeded worldgen, all optional)
모든 탐험 지점과 중심 마력 기관은 기본 G키로 사용한다. 스마트폰에서는 상호작용할 수 있을 때 오른쪽 마법 버튼 옆에 금빛 버튼이 나타난다. 왼손으로 이동하면서 오른손으로 누를 수 있다. 수호자가 있는 지점은 같은 문양의 수호자를 모두 처치한 뒤 직접 상호작용한다. 전리품과 경험치 보석은 가까이 가면 줍는다.

시작 반경 40m 안에는 보행 거리 30~40m에 놓인 일반 상자만 있다. 미니맵은 지형을 38m까지 밝히고 보상은 26m 이내에서 발견한다. 봉인과 중심 기관은 처음부터 표시된다.

| Object | Korean | 한 판 수량 | Effect |
|---|---|---|---|
| Chest | 고대 보관함 | 2~3 | 유물 선택 또는 각인 강화. |
| Guarded Chest | 수호된 보관함 | 1~2 | 정예 1마리와 일반 2마리. 유물 등급 추첨에 한 단계 보너스. |
| Elemental Altar | 원소 제단 | 2 | 일반 3마리. 해당 원소의 마법을 얻거나 강화하고, 칸이 가득 차면 조건에 따라 교체한다. |
| Fusion Crucible | 융합의 도가니 | 0~2 | 정예 2마리. 시드별로 0개 50%, 1개 40%, 2개 10%. 가능한 진화·융합 중 하나를 무료로 선택하며 취소하면 유지된다. |
| Cursed Altar | 저주받은 제단 | 0~1 | 충격파와 독 장판을 쓰는 저주 감시자 1마리. 최대 생명력 20% 감소 또는 불안정 +1을 감수하고 유물을 고른다. |
| Mana Spring | 마력 샘 | 1~2 | 생명력과 마나를 각각 최대치의 35%만큼 한 번 회복한다. 둘 다 가득 차면 보존한다. |
| Echo Tablet | 메아리 석판 | 2~3 | 현재 한 레벨 비용의 40%를 경험치로 지급한다. 최소 12. |
| Resonance Crystal | 공명 수정 | 2~3 | 현재 한 레벨 비용의 30%를 경험치로 지급한다. 최소 22. 20초간 공명이 강화된다. |

석판과 수정은 사용 순간의 한 레벨 전체 비용에 비율을 곱하고 반올림한다. 기본 지급량을 결정 네 개로 나눠 즉시 끌어당기며 난이도와 경험치 획득 보너스는 수집 시 한 번만 적용한다. 안내에는 이 보너스까지 포함한 예상량과 한 레벨에서 차지하는 비율이 표시된다. 공명 강화 시간은 재앙과 싸우는 동안에도 흐른다. 번개는 추가로 한 번 더 도약하고 빛은 프리즘 광선의 처치 굴절광이 기본 광선 피해의 50%에서 100%로 강해진다.

각인은 다섯 칸이다. 흡인석은 2단계에 완성되며 경험치 보너스가 12%에서 30%로 오른다. 완성하면 레벨업마다 모든 경험치 결정을 흡수한다. 분열 술식과 연쇄 공명은 4단계에서 각각 기본 발사 수와 기본 연쇄·관통 횟수만큼 추가한다. 자동 술식은 순례 1단계, 시련·붕괴 2단계로 완성한다. 그 외 각인은 3단계까지 강화한다.

도감은 주력 한 가지를 앞에 표시한다. 발사 17종, 연쇄 10종, 범위 15종, 지속 23종이다. 분열은 투사체 9종과 파동 4종, 광선 4종에 적용한다. 추가 파동은 0.35초 간격으로 전진하며 빙판·역류는 복제하지 않는다. 탄속은 투사체에만 적용한다. 보조 특성도 각인 적용에 포함되며 주력은 피해 순위를 뜻하지 않는다. 연쇄 공명 완성 시 기본 피해 보너스는 +28%, 연쇄·관통 마법은 합계 +48%다. 연쇄 번개와 뇌격 사슬의 연쇄당 감소폭이 절반이 된다. 흑염·역병 포자·역병의 홍수·독버섯 군락·맹화 독액·통곡의 바람은 전염·전파·전이 효과가 강해진다. 추가 전파 효과에는 연쇄 +100%까지만 반영한다. 확장 술식은 마스터 시 범위 +60%이며 전격 폭우의 웅덩이는 기본 위치에서 넓어진다. 지속의 인장은 마법 지속 +70%, 상태 지속 +50%, 화상·중독 위력 +20%이며 작은 골렘도 부모의 수명 배율을 받는다.

분열로 추가되는 해일과 대해일은 시전 위치 2m 뒤에서 출발해 원래 종점까지 진행하며 너비가 25% 늘어난다. 결빙 해류는 추가 부채꼴의 각도만 25% 늘어난다. 세 물결의 추가 타격은 새 적에게 기본 피해의 65%, 같은 시전에서 이미 맞은 적에게 52%를 준다. 폭풍의 눈은 확장과 자연 성장의 추가 반경을 합산한다. 독버섯 군락은 포자 기본 면적에 확장을 적용하고 독구름과 안개의 거리 보너스를 더한다.

꿰뚫는 송곳은 일반 적에게 기본 5배, 보스에게 기본 2배로 적용된다. 반응 촉매 완성 시 각각 9배와 3배다. 다음 반응의 선행 타격에는 직전 반응으로 늘어난 피해를 제외한다.

Design rules: standing still cannot win (seals, chests and crucibles are spread out; spawn budget rises with time;
Collapse clock). Fastest-seal is not always best (optional seals, crucibles, altars). Infinite safe farming is
impossible (Collapse).

## 4. Player

- Default character **재의 순례자 (Ember Pilgrim)**: hooded robed construct-mage, glowing core in chest, floating focus
  (staff + orbiting sigil). Unlockable characters share the rig but differ in silhouette pieces, palette, starting
  spell, passive trait and ultimate (see §10).
- Stats (base): HP 100 · move 6.5 m/s · dash 7 m, 0.25 s i-frames, 3.5 s cooldown · pickup radius 3 m · armor 0.
- Controls: WASD move · Space dash · auto-cast spells · **R / right-click-release** ultimate (charged by kills) ·
  E interact (hold on seals is automatic by standing) · Mouse wheel zoom · Q/E or hold RMB-drag rotate camera · Esc pause ·
  Tab build/codex overlay.
- Aim model: spells auto-target (nearest / densest cluster / random-in-range depending on the spell). Directional
  spells use the *movement-independent* target direction so that kiting works. The player's only "aim" skill is positioning.
- Ultimate (default): **원소 폭주 (Elemental Overload)** — 8 s: cast rate ×2, spell size +30%, opening shock nova,
  brief slow-mo + camera pull-back on activation.

## 5. Spell system (the heart)

### 5.1 Structure
- **10 elements**: 화염 Fire · 물 Water · 얼음 Ice · 번개 Lightning · 독 Poison · 바람 Wind · 대지 Earth · 빛 Light · 암흑 Dark · 중력 Gravity.
- **5 spell slots**, **5 passive slots**.
- **Per-run element pool (세계의 마력)**: each world offers only **7 of the 10 elements** (seeded; always contains the
  character's starting element and the run's resonant element). The briefing card shows the pool. This makes fusion
  recipes plannable inside a run and makes runs differ (lesson from reference research). Unlocks can later add an 8th.
- Base spell: **Lv1–Lv5**. Every level changes *behaviour* (count, shape, a new rule) — never a bare +damage level.
  Lv5 = **마스터 (Mastered)**, with a distinct visual upgrade.
- From a mastered spell two growth branches compete:
  - **진화 (Evolution, deep path)**: stays single-element, stays in its slot. Tier II (e.g. 화염구 → 지옥불) is **one
    complete form with no levels** (user decision 2026-12-12: "진화융합은 레벨없이" — it carries every behaviour the old
    II‑1..II‑3 rows unlocked). Pure element = maximum benefit from the run's resonance/environment, but full exposure to
    resistances. (Tier III Apex ascension is out of scope for now.)
  - **융합 (Fusion, wide path)**: two mastered base spells of different elements merge into one **new spell with a new
    mechanic** (45 pairs). It occupies one slot → **frees a slot** for a new base spell. Deals split-element damage
    (each half checks its own weakness/resistance), applies both statuses. Fused spells are **one complete form with no
    levels** (2026-12-12), like evolutions.
  - **Evolved spells cannot be fused, and fused spells cannot be evolved.** Choosing a branch for a mastered spell is
    final for that run — this is what keeps evolution vs fusion a real decision.
  - **Power spikes (combat v3, user 2026-12-12: "융합하면 뽕맛 확 올라야 … 진화도 비례해서")**: evolution = 6 picks (5
    levels + evolve), 1 slot; fusion = 11 picks (two Lv5 parents + fuse), 1 slot and frees one; two evolutions kept = 12
    picks, 2 slots. Targets on the combined verdict (`tools/sim/spellTable.ts`): an evolution ≈ 1.6–1.9× its Lv5 base;
    a fusion ≈ 1.5–1.8× its two Lv5 parents held together (reactions included) — the biggest single jump of a run — and
    ≈ 0.9–1.05× the two parents' evolutions held together ("two evolutions in one slot, one pick cheaper"). Evolving
    stays worthwhile: 6 picks, no partner element, and two separate spells keep reacting with each other; an evolved
    spell can no longer fuse, so "evolve now or hold Lv5 for a fusion" is a timing decision. A run that has not evolved
    or fused by ~minute 10 falls clearly behind (mid-enemy kill time ~2–3× an on-time build), not into a wall.
  - **전설 융합 (Legendary Fusion)**: a small authored set (target 6–8). A fused spell + one specific third
    mastered spell (or a Tier II evolution) → a run-defining legendary. No open-ended recursion.
- Evolution vs fusion must stay a real choice: evolution = higher single-slot ceiling + resonance scaling; fusion =
  breadth, slot economy, dual coverage, combo statuses. Balance target: an all-evolution build and an all-fusion build
  finish within ±15% clear rate on neutral worlds; the world decides which is ahead.

### 5.2 Base spells (roles must be distinct in play)
| Element | Base spell | Auto-cast behaviour | Role | Status |
|---|---|---|---|---|
| Fire | 화염구 Fireball | Arcing homing orb → explosion, leaves embers | Burst AoE + DoT | 연소 Burn (DoT, spreads at high level) |
| Water | 해일 Tidal Wave | Crescent wave sweeping outward, leaves puddles | Wide push + setup | 습윤 Wet (enables reactions) |
| Ice | 서리 창 Frost Lances | Fan of piercing lances | Line control | 냉기 Chill → 빙결 Freeze, shatter |
| Lightning | 연쇄 번개 Chain Lightning | Instant strike that jumps target to target | Instant, anti-elite, long chains | 감전 Shock (micro-stun, conducts) |
| Poison | 독안개 Miasma | Lobbed vial → lingering drifting cloud | Area denial DoT | 중독 Poison stacks, contagion on death |
| Wind | 바람 칼날 Gale Blades | Boomerang blades orbiting out and back; later a roaming cyclone | Knockback, crowd displacement | 밀어내기 Knockback / 공중 Airborne |
| Earth | 대지 송곳 Stone Spires | Line of erupting spires; later leaves pillars | Heavy hit, stagger, barricade | 경직 Stagger; ground-based |
| Light | 프리즘 광선 Prism Ray | Sweeping piercing beam, long range | Pierce, anti-shield, range | 정화 Purge (strips shields/buffs) |
| Dark | 저주의 장 Umbral Field | Curse zone at dense cluster; drains | Debuff + sustain | 저주 Curse (+damage taken), lifesteal |
| Gravity | 중력장 Gravity Well | Thrown singularity: pulls, then implodes | Grouping, setup | 흡인 Pull / 압축 Crush |

Full per-level tables, evolutions, all 45 fusions and legendaries: `SPELL_DATABASE.md`.

### 5.3 Level-up offer rules (steerable, not deterministic)
- 3 cards (4 with a specific relic). Card types: new spell · spell level (base spells only — evolved / fused spells have
  no levels) · new passive · passive level · evolution ·
  fusion · rare special.
- Weighting: owned-and-not-maxed items get ×2.5 weight; elements that fuse with a mastered spell get ×1.5; the run's
  resonant element gets ×1.3; never 3 cards of the same element unless the pool forces it.
- **Mastery guarantee**: when an evolution or fusion is available, at least one card of the next level-up is an
  evolution/fusion card; afterwards normal odds (35% per eligible option) resume, with a pity counter (guaranteed
  again after 3 level-ups without one).
- 새로 가능한 진화와 융합은 다음 레벨업에서 각각 한 장씩 보장한다. 도가니는 현재 가능한 모든 진화·융합을 보여 준다.
- 마법 칸이 가득 차면 새 마법 카드가 나오지 않는다. 원소 제단에서 기본 마법을 교체하거나 융합으로 자리를 확보할 수 있다.
- Per run: **다시 뽑기 Reroll ×2, 제외 Banish ×2, 건너뛰기 Skip (일반 선택 시 5% 회복, 도가니 취소 시 회복 없음)**; relics/characters can add more.
- Cards show: icon, name, element, Lv → Lv (evolve / fuse cards: the complete form compared with what it consumes — no
  level table), what changes, attack-pattern glyph, fusion/evolution partners owned,
  environment synergy line, favoured/unfavoured enemy tag for this run. Information only — never a "recommended" badge.

### 5.4 Passives (5 slots, Lv1–3 each)
Stat-shaping and rule-shaping passives (cast speed, area, duration, projectile count, pickup radius, status potency,
reaction potency, dash charges, shield on kill…). Passives never gate fusion (keeps fusion readable); some relics do
interact with fusion.

## 6. Statuses and reactions (summary — details in `ELEMENTAL_INTERACTIONS.md`)

- Statuses on enemies: Burn, Wet, Chill/Freeze, Shock, Poison, Curse, Stagger, Airborne, Grounded (pulled down / slammed),
  plus the secondary statuses defined in `ELEMENTAL_INTERACTIONS.md` (that document is authoritative for the full list).
- **Caps:** stacked "damage taken" bonuses on one enemy cap at **+50%** (**+30%** on bosses); slows cap per that document;
  bosses get diminishing returns on hard crowd control.
- **Enemy reactions** (status × hit): Wet+Lightning → 감전 확산 (chain ×2, hits all Wet nearby) · Wet+Ice → instant Freeze ·
  Burn+Water → 증기 폭발 (steam burst, removes Burn) · Poison+Fire → 독폭발 (detonates stacks) · Freeze+Earth/heavy →
  파쇄 (shatter, bonus + shards) · Curse+Light → 정화 폭발 · Airborne+Gravity → slam · Burn+Wind → fire spreads downwind.
- **World reactions** (environment object × element): puddle+lightning, puddle+ice, puddle+fire, poison cloud+fire,
  poison cloud+wind, fire+strong wind, crystal+light, crystal+lightning, rubble+gravity, ground+earth, heat vent+ice,
  mana device+dark. Implemented with tagged environment objects
  (wet, conductive, flammable, reflective, corrosive, heat, destructible, pullable, mana-active).
- Safety rules: per-reaction internal cooldown per target (0.6–1.5 s), max targets per reaction, reaction depth ≤ 2
  (a reaction may trigger one further reaction, never a third), priority table for simultaneous statuses, every
  reaction has a distinct VFX + sound + a short floating label the first few times ("감전 확산!").
- **Combat v3 (2026-12-12, `docs/game/combat-v3-mana-reactions.md` §4 / §6):** reactions consume the status they used
  (re-prime and detonate again; per-target ICD 0.5 s) and **detonate the primed crowd** around them (one event); burst
  reactions are about ×2–3 stronger and scale with the triggering hit; three new reactions (진흙 속박 Wet+Earth, 굴절
  Chill/Freeze+Light, 저주 방전 Curse+Lightning); statuses are felt (Wet slow 25 %, Shock stun 0.35 s, Curse ×2,
  Stagger 0.7 s). Elites (from 2:00) wear an **elemental ward** (× 0.5 damage) that ONE matching reaction tears off;
  18 % of normal enemies arrive **pre-primed** (always wet / burning / frosted). Mixing elements is the strong play; one
  element is never penalised, it simply cannot use these.

## 7. Enemies (summary — details in `ENEMY_DATABASE.md`)

Five non-humanoid families, each readable by silhouette:
- **수정 군체 Crystal Swarm** (material: crystal) — Shardling (chaser), Dartling (fast charger), Geode (armoured), Splitter.
- **마력 정령 Mana Wisps** (ethereal, floating) — Wisp (chaser), Hexwisp (ranged), Bloomwisp (support aura).
- **고대 수호자 Ancient Guardians** (stone/metal) — Sentinel (heavy elite), Bulwark (shield bearer), Warden (mini-boss at seals).
- **차원 침식체 Rift Erosions** (void) — Blinker (teleport), Devourer (leaves void zones), Broodrift (summoner).
- **마법 구조체 Arcane Constructs** (metal/crystal, floating) — Ring Orb (beam turret), Prism Core (barrier support).

Behaviour roles: chaser, charger, ranged, defender, splitter, summoner, support, zone-control, elite.
**Tiers (combat v3 Stage C, `src/data/enemies.ts` TIERS):** trash (Shardling, Dartling, Wisp, Hexwisp, Blinker,
Splitterling; HP × 2 of the authored row) · mid (Geode from 1:00, Splitter 1:15, Bloomwisp 1:30, Bulwark 2:30,
then Sentinel 5:00 (its slam 14 → 10, contact 15 → 12), Ring Orb 6:00 (beam 13 → 9), Devourer, Broodrift, Ring Orb, Prism Core; HP × 1.3) · elites from 2:00 (`DIRECTOR.eliteFirst`,
HP × 2.6, was × 4 from 5:00; elemental ward × 0.5 damage). Alive target ×0.85 (10 → 34 instead of 12 → 40). Normal
difficulty enemy damage × 1.25 → × 1.1 (survival pass with the single shipping character 재의 순례자, 2026-12-12).
Matchups: element weakness/resist ±25% (data-driven, no full immunity on normal enemies) **and** behavioural matchups
(floating enemies take 50% from ground-only hits like spires **unless Grounded** — pulled down by gravity, frozen, or
slammed; conversely a ground enemy that is **Airborne** counts as floating while it is up; shields are stripped by
Light/Purge; splitters punish burst, reward DoT zones; chargers are countered by slow/knockback).
**Per-run ecology** (seeded): 2 dominant families + 1 minor, an elemental affinity pair for mutations
(e.g. 화염 핵, 냉기 핵, 전도성 외피, 부식성 외피, 분열, 보호막, 고속, 중량, 원소 폭발, 강화 오라), with exclusion rules. The ecology is fixed by
the seed and never reacts to the player's picks.

## 8. World and environment (summary — `WORLD_GENERATION.md`, `ENVIRONMENT_SYSTEM.md`)

- One world, re-formed per seed from Blender-authored modules by a graph-first hybrid generator. Structural patterns
  (blendable): central plaza · split islands with bridges · canyon/corridors · open ruin plain · crystal-dense.
- Per run the seed fixes: outline, island count/links, elevation, plaza:corridor ratio, obstacles, landmarks, start,
  chests/altars/seals/crucibles, hazard zones, interactables, spawn zones, Core location.
- Environment roll per run: **1 time of day** (황혼, 새벽, 한낮, 푸른 밤, 별밤, 일식, 마력 폭풍 하늘) + **1 weather/condition**
  (맑음, 폭우, 강풍, 한파, 열풍, 짙은 안개, 저중력, 마력 폭풍, 수정 공명, 차원 불안정) + **1 elemental resonance** (changes a rule of that
  element, not just damage). One telegraphed mid-run shift (e.g. storm after Seal 2, eclipse before the Calamity).
- Environment must matter but never zero a build: modifiers are capped at about ±30% effectiveness and prefer rule
  changes (spread, chain count, duration, drift direction) over flat multipliers.

## 9. Calamities (final bosses — `ENEMY_DATABASE.md`)

Authored as giant arcane machines/phenomena, not creatures: **부서진 세계의 수호자** (ring-and-fragment guardian),
**폭주하는 인공 태양**, **차원 붕괴**, **원소 폭주 기관**. Per run: calamity type, element aspect, 2 of N attack patterns, summoned
family, arena reaction and up to 2 Wards (removed by optional seals). Rules: multi-phase, every attack telegraphed,
no build hard-counter, statuses have diminishing returns on bosses, Insights from Seals reveal traits beforehand.

## 10. Meta-progression (기억 연구와 단계별 해금)

- **기억의 파편**은 전투 중 모은 수량에 봉인당 10개, 승리 시 60개, 150킬당 1개, 생존 2분당 1개를 더해 정산한다.
- **기억 연구**는 모든 캐릭터가 공유하며 다음 출발부터 적용한다. 체력·마나·피해 등은 항목별 상한을 두고,
  시작 마법 후보 확장(3→4개), 시작 마법 강화(Lv.1→2), 다시 뽑기, 카드 제외도 연구할 수 있다.
- 새 기록은 **순례**에서 시작한다. 순례 승리로 시련, 시련 승리로 붕괴를 연다. 기존 기록의 해금은 유지한다.
- **마법 도감 / 몬스터 도감** (Spell/Monster codex): silhouettes until discovered; fusions show "? + ?" hints once one
  ingredient is mastered.
- Seed features: random world, retry last world, enter seed, copy seed, daily-style share.
- Results screen: spells used, evolution/fusion timeline, damage per spell, status/reaction counts, kills by family,
  relics, time, exploration %, calamity, seed.
- Save: localStorage (versioned, migratable, resettable).

## 11. Quality bar

See the rubric in the project brief (target ≥ 90/100 self-assessed, art ≥ 18/20, VFX ≥ 18/20). Evidence-based only:
real screenshots, real frame timings, real test output. Anything unverified is labelled as such in `QA_REPORT.md`.
