# Combat v3 — mana for everything, reactions as the engine

Status: user decisions of 2026-12-11 + draft numbers. Numbers are starting points; every one is tuned by measurement
(section 5). Supersedes the "rapid = 0 mana" parts of casting model v2.

## 1. Why (player feedback)

- One spell is enough: "액티브 스킬을 5개나 쓸필요부터가 없더라고 그냥 한가지배운걸로 충분히 쉽게 몹을 다잡아."
- The game's kick does not show: "원소반응 상태이상 이런것들을 활용한 기믹이 우리게임의 킥 … 다양한 원소마법을 골고루 쓰는게
  훨씬 좋은식으로 설계가 되어야할것같아."
- Free rapid + auto-cast replaces everything: "연쇄 번개 … 마나도 안들고 연사도되고 자동만 걸어두면 다른 마법자체를 쓸필요가 없더라."
- Bot evidence (kite, balanced cards, 8 min, seed grove-3): one spell (화염구) dealt ~71 % of all damage.

## 2. Decisions (user)

1. Every spell costs mana, rapid spells too ("연사도 마나소모 있게하자"). A rapid spell's cost is very small, but base
   regeneration alone must not sustain it forever.
2. Rapid spells are 화염구 (fireball) and 서리 창 (frostLances). 연쇄 번개 (chainLightning) leaves the rapid cell.
3. 서리 창 keeps its pierce. Principle: every element applies its status over an AREA; a rapid spell's area is small,
   a costly / long-cooldown spell's area is large.
4. Mana comes from three sources only: base regeneration, passives (각인), elemental reactions. No mana on hit
   (and, by extension, none on kill).
5. A rapid spell's strength is its short cooldown. Spells with long cooldowns or high cost are stronger in damage or
   in their extra effects.
6. Holding a rapid spell until mana is gone is the player's own choice — no automatic reserve for auto-cast.
7. No penalty for repeating one element; only mixing is rewarded.
8. Fusion conditions stay as they are (two un-evolved Lv5 base spells).
9. **A reaction needs two different sources** (user-approved 2026-12-12; code `src/sim/statusOwner.ts`). Every reaction
   status on an enemy (Burn, Wet, Chill, Freeze, Shock, Poison, Curse, Airborne, Pull / Grounded) remembers who put it
   there: ONE spell (its owner) or SHARED. A hit from spell X never fires a reaction whose status on that enemy is owned
   exclusively by X — any other spell fires it normally. If a different source applies or refreshes the status while
   it is up, it becomes shared and anyone, X included, may detonate it. Statuses from the environment (rain, weather,
   world reactions), from pre-primed enemies (`innate`) and from sources with no spell are always shared. Everything a
   spell does counts as that spell: its casts, projectiles, zones, summons / allies, delayed parts, and the reactions
   it triggers (a reaction's own hits and statuses belong to the spell whose hit triggered it). Two-status rules
   (파쇄 on Freeze, 굴절 / 온도 균열 on Chill ≥ 2 or Freeze, 압괴 on Pull or Grounded) are blocked only when every one of
   those statuses present on the enemy is the hitting spell's own. A crowd detonation skips crowd members whose status
   is the trigger spell's own. Statuses stay one status each (same look, duration, effects); a fusion's own built-in
   mechanics (e.g. 전격 폭우's arcs across its own Wet) are not reactions and are unaffected. `REACTION_EXCLUSIONS` keeps
   only five entries where a double mechanic would remain even with another spell's status (stormDeluge, thermalShock,
   emSingularity, eclipse, blazingBile; reasons in src/data/reactions.ts). Player wording: "반응은 서로 다른 마법 둘이
   만나야 일어납니다" — true for spell + spell; a single spell still reacts with rain / weather / pre-primed enemies and
   with world objects (puddles, crystals …), and 방벽 붕괴 (Light vs an enemy shield) needs no status.
10. **Evolved and fused spells have no levels** (user 2026-12-12: "진화융합은 레벨없이"). Each is one complete form with
   everything its old Lv1–3 rows unlocked; base spells keep Lv1–5. Investment: evolution 6 picks / 1 slot, fusion 11 /
   1 slot (frees one), two evolutions 12 / 2 slots, two Lv5 parents 10 / 2 slots.
11. **Evolving and fusing are big power spikes** (user 2026-12-12: "융합하면 뽕맛 확 올라야 … 어느 정도 타이밍에 융합이나
   진화 안 되면 그 판은 좀 어려워질 수 있는 정도"). Bands on the combined verdict (`tools/sim/spellTable.ts`, "Power
   spikes"): evolved form ≈ 1.6–1.9× its Lv5 base; fusion ≈ 1.5–1.8× both Lv5 parents held together (reactions
   included) and ≈ 0.9–1.05× both parents' evolutions held together; fusion ÷ one evolution is reported only; each tier
   within ≈ 0.8–1.3× of its median. Expected windows for the fire character on normal (measured with
   `tools/sim/combatV3.ts --spikes`): first spike by T1 ≈ 6 min, second by T2 ≈ 10 min; a build that never spikes falls
   behind after them (mid-enemy time-to-kill ≈ 2–3×) without dying on normal.
12. **Second pass (2026-12-12): foundation first, then the spikes.** Harness honesty fixes: the arena player could DIE
   (the 1e6 HP was undone by the per-step stat refresh), which ended weak spells' runs early and made the
   sanctumPrisms "cliff" (1.29 → 2.18 between dmg 17.5 and 18 was dead vs alive, not the spell); enemies ×8 → ×24 HP
   (at ×8 the fused tier saturated: ×3 damage measured +40 %); T is now the team total next to TWO fixed partners
   (화염구 and 연쇄 번개; never a partner of the set's own line); a second arena at real minute-10 HP with a faster 20-pack
   is reported beside it (it saturates for every evolved / fused form, so it only flags spells that need deaths, e.g.
   역병 노예). Bases into 0.75–1.3× of their median (연쇄 번개 ≈ 1.45×: control + reaction partner), evolutions 1.65–1.9×,
   fusions ≥ ≈ 1.4× the better parent evolution (priority a > b > c > d; matrix in `tools/sim/out/spellTable.md`).
   Reactions trimmed where pairs ran away (conductiveSurge, purgingFlare, flashFreeze, refraction, thermalCrack,
   overload's flat part) and fire's weak ones lifted (wildfire, toxicDetonation). The full runs (combatV3, 4–10 seeds)
   decide where the harness and play disagree: hellfire kept above its band (mono fire is one spell all game) and the
   lightning line kept above its V band (it carries mixed builds' boss damage).

## 3. Stage A — mana and the rapid cell (draft numbers)

Mana: max 100 and regen 6 /s unchanged. `MANA.rapidHit` and `MANA.kill` removed. Reaction refund scales with the
enemies the reaction affected and has a per-second cap of about 6–8 (was 3 per reaction, 3 /s), so a build that keeps
reacting earns roughly twice the base income.

| Spell | Input | Cooldown | Mana | Area it applies its status to |
|---|---|---|---|---|
| 화염구 fireball | rapid × direction | ~0.5 s | ~4 / cast (8 /s) | small blast, r ≈ 1.5 m (was 2.5–3) |
| 서리 창 frostLances | rapid × direction | ~0.4 s | ~3 / cast (7.5 /s) | one line, pierce 2 → 4 |
| 연쇄 번개 chainLightning | tap × direction | ~1.2 s | ~9–11 | chain 4 → 6 (unchanged identity) |

Consequences to carry through:
- Evolutions keep their cell: 지옥불 (hellfire) becomes the rapid-cell evolution of 화염구 (heavier bolts, small burning
  patches, still a short cooldown); 빙하 창 (glacierLances) stays rapid; arcLash moves to tap with 연쇄 번개. The fusion
  crystalConductor stays rapid and gets a small cost.
- With no free attack left, "the build loses its 0-mana rapid attack" (`fuseLosesRapid`) is no longer a danger; the
  warning becomes plain information or goes away. Every character now starts under the same rule.
- Efficiency rule of thumb for all rows: a rapid spell is the better damage-per-mana against 1–2 enemies; a costly
  spell is better from 3 enemies up, and is the only way to prime or detonate a crowd in one cast.
- Channel spells (프리즘 광선 16–18 /s, 저주의 장 12–14 /s) were tuned for the old income and must be re-tuned.
- At empty mana a rapid spell still fires at the pace regeneration allows (about 75–80 % with the draft costs) — it
  never stops dead.

## 4. Stage B — reactions (draft)

- Roles: sustained / zone spells PRIME a crowd with a status; tap / channel spells DETONATE it; rapid spells do both on
  a few enemies.
- Consume and re-prime: a reaction removes the status it used; per-target cooldown drops to about 0.5 s.
- Crowd detonation: a burst reaction also detonates every enemy in its radius that carries the same status.
- Strength: burst reactions about ×2 of today and proportional to the triggering spell's damage; modifier reactions
  ×2.0–2.5 (today ×1.3–1.6).
- Fill the table: 빛 (1 reaction), 대지 (2), 암흑 (2) are under-connected next to 불 / 물 (6 each): add one each
  (candidates: 빙결 + 빛 = refraction to neighbours; 습윤 + 대지 = mud root on a group; 저주 + 번개 = the curse discharges
  and spreads). Rules that exist only as data (wind resonance `collision`) are implemented or removed.
- Enemies ask for it: tie the existing barrier-break rule to reactions (an elite's elemental armour comes off only by a
  matching reaction).
- Readability (presentation, after the rules settle): status as a coloured ground band under a crowd, aim preview of
  the reaction a cast would cause, one distinct burst per reaction with a single crowd label ("감전 확산 ×14"), a small
  reaction feed, first-time one-line explanations, reaction share in the run summary.

## 5. Measurement (before and after every stage)

Bots, same seeds, 8 and 16 minutes:
- kill efficiency of a MONO-element policy vs a MIXED policy (target: mixed 1.6–2× mono at equal mana spent);
- share of time below 20 % mana; share of time a held rapid spell could actually fire;
- share of total damage from reactions and from the top spell (today ~71 % from one spell);
- mana income by source; time-to-kill of trash / mid / elite enemies.

## 6. Stage C — enemies and perceptible statuses (user agreed 2026-12-12)

- Status effects must be strong enough to SEE and FEEL ("습윤 이런것들도 수치가 확실히 눈에 느껴질정도로"): e.g. Wet's
  10 % slow is invisible today. Every status gets a number a player notices without reading it, and a whole-body look.
- Spell areas are NOT shrunk globally (only the rapid cell is narrow); crowds stay, because a crowd detonating together
  is the best view of a reaction.
- Three tiers instead of "fewer and stronger everywhere":
  - trash: a little fewer, more health — one costly spell does not kill, a reaction does;
  - mid tier from about minute 1 — the gap between trash and elite is empty today;
  - elites earlier (first one at 5:00 today → about 2:00), each showing its weak reaction.
- Enemies that arrive already carrying a status (always-wet, burning, ice-armoured; rain makes everything wet) teach
  reactions without a tutorial: the matching element alone detonates them.
- Health is raised only after Stage A is measured (mana on rapid already lowers player damage).

## 7. Learning the reactions in play (proposal, not yet decided)

- Card face: one line for reactions this spell makes WITH SPELLS THE PLAYER OWNS; the full list in the tooltip.
- "새 반응" badge on a level-up card that opens a reaction the build could not do before.
- Spell slot lights up when nearby enemies carry a status that slot would detonate.
- First time a reaction fires: its name with its recipe (two element emblems → result); afterwards the name only.
- Reaction codex: discovered reactions fill in, undiscovered ones show as hints.
