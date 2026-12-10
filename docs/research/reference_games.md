# Reference Games Research — for ARCANE ASCENSION

Research date: 2026-12-10. Purpose: understand *why* these systems are fun so we can design an original elemental-magic system. Nothing here is to be copied 1:1.

## How to read the confidence tags

| Tag | Meaning |
|---|---|
| **[V]** | Read on the cited page during this research session. |
| **[S]** | Seen only in a search-result summary; the page itself was not opened (several sites blocked automated reading). |
| **[C]** | Sources conflict. Both versions are given. |
| **[U]** | Not verified this session. Written from general background knowledge, or inferred. Check before relying on it. |

Important limits of this research:

- The web lookup quota ran out partway through. **All of Section 3 (Vampire Survivors, Risk of Rain 2, Hades) is [U]**: it is from background knowledge, and the URLs there are pointers for verification, not pages that were read.
- Nearly all BALL x PIT and Megabonk mechanics come from fan guides and reviews, not from the games or official patch notes. Guides disagree with each other in several places (flagged [C]).
- Both games were patched heavily after launch (BALL x PIT: Regal Update, Shadow Update, Risen Ballbylon expansion; Megabonk: 1.0.12 and later). Numbers below are mostly launch-era.

---

## 1. BALL x PIT (Kenny Sun / Devolver Digital, 2025)

### 1.1 Overview

- Released 2025-10-15 (PC, Switch, PS5, Xbox; later Switch 2 and mobile). Over 1 million copies sold by December 2025. Metacritic 84 (PC) / 89 (PS5, Switch). [V] https://en.wikipedia.org/wiki/Ball_x_Pit
- Structure: a ball-bouncing action stage (enemy rows descend toward the player; gems give XP; level-ups offer new balls, upgrades or passives; mini-bosses and a final boss), alternating with a village-building phase between runs. [V] same source
- A run lasts roughly 15–20 minutes with three bosses at set points. [V] https://www.thejimquisition.com/post/ball-x-pit-sphere-itself-review
- Main inspiration was the mobile game PunBall; Sun also played Vampire Survivors, Peglin and Loop Hero. [S] (interview snippets; https://www.gamefile.news/p/ball-x-pit-x-interview was read but does not discuss fusion design)

### 1.2 Base ("special") balls — each one is a different rule, not a different number

Baby balls are the weak default ammunition; special balls are the build. Effects below are level-1 text. [V] https://bloxodes.com/wiki/ball-x-pit/special-balls

| Ball | Level-1 effect | Design role |
|---|---|---|
| Bleed | 2 bleed stacks per hit; bleeding enemies take +1 damage per stack when hit by any ball (max 8) | Amplifier for multi-hit builds |
| Burn | 1 burn stack for 3 s (max 3); 4–8 damage per stack per second | Damage over time |
| Poison | 1 stack per hit (max 5), 6 s, 1–4 damage per stack per second | Longer, stackier damage over time |
| Freeze | 4% chance to freeze 5 s; frozen enemies take +25% damage | Chance-based control + vulnerability |
| Lightning | 1–20 damage to up to 3 nearby enemies | Chain |
| Earthquake | 5–13 damage in a 3x3 tile area | Area |
| Wind | Passes through enemies, slows 30% for 5 s, deals 25% less damage | Pierce + slow, with a cost |
| Ghost | Passes through enemies | Pure pierce |
| Iron | Double damage, moves 40% slower | Heavy hitter with a cost |
| Dark | 3.0x damage, destroys itself on hit, 3 s cooldown | Burst with downtime |
| Laser (Horizontal / Vertical) | 9–18 damage to the whole row / column | Line clear |
| Egg Sac | Bursts into 2–4 baby balls on hit, 3 s cooldown | Multiplier |
| Brood Mother | 25% chance to birth a baby ball per hit | Multiplier over time |
| Cell | Splits into a clone on hit, 2 times | Self-multiplying |
| Vampire | 4.5% chance per hit to heal 1 | Sustain |
| Charm | 4% chance to charm 5 s; charmed enemies attack other enemies | Turn enemies |
| Light | Blinds 3 s; blinded enemies miss 50% of attacks | Defensive debuff |
| Flesh, Stone, Time | (bounce-speed scaling; 300% damage that erodes per hit; time snare zone) | Listed by the same source; **[U] whether these three are launch or post-launch balls** |

Unlocks: about half are available from the start; the rest unlock by clearing specific stages. [V] same source

Why this matters: every ball answers "what does it do on hit?" with a different verb (stack, chain, pierce, split, heal, convert, self-destruct). Several carry an explicit drawback (Wind −25% damage, Iron −40% speed, Dark cooldown). That is what makes combining them interesting.

### 1.3 Levels

- Every ball and passive has a maximum level of 3. [S] (Deltia's Gaming fission/fusion guide, https://deltiasgaming.com/?p=381498 — page blocked) and consistent with every guide that was read.
- Only level-3 balls can be combined. [V] https://www.pcgamesn.com/ball-x-pit/evolutions-tier-list , https://ball-x-pit-web.pages.dev/fusion-reactor
- What exactly levels 2 and 3 change per ball: **[U]** — no source read states it.

### 1.4 Slots

- 4 ball slots + 4 passive slots (8 total). **[S], single source** (Deltia's Gaming, via search summary). Other guides only say inventory is "limited". Whether the village can add slots: **[U]**.

### 1.5 The Fusion Reactor: Fission / Fusion / Evolution

The reactor (shown as a rainbow orb) is a rare pickup dropped by enemies during a run. No drop rates were found. [V] https://ball-x-pit-web.pages.dev/fusion-reactor

| Option | Requirement | Result |
|---|---|---|
| **Fission** | Always available | A random number of upgrade levels spread over your balls and passives. If everything is already level 3, gives gold instead. |
| **Fusion** | Any two *unfused* level-3 balls | One hybrid ball that carries both parents' effects. Frees one ball slot. |
| **Evolution** | Two level-3 balls that match a fixed recipe | A brand-new ball with its own mechanic. Also frees a slot. |

Details and disagreements:

- Fusion works with almost any pair; cooldowns carry over; "not all balls can be fused"; some pairs lose one ability. [V] https://commonsensegamer.com/?p=40311 , https://bloxodes.com/wiki/ball-x-pit/special-balls
- The result (fused or evolved) comes back at level 1 and can be leveled again. [V] commonsensegamer MEGA guide. Jim Sterling's review also says evolved balls can be upgraded and fused further. [V]
- A fused ball cannot be fused again ("unfused" requirement); evolved balls can be fused, and some evolved balls are ingredients for second-tier evolutions. [V] fusion-reactor guide; https://games.gg/ball-x-pit/guides/ball-x-pit-evolution-combos/
- If you pick up a reactor before you have two level-3 balls, you only get Fission. [V] commonsensegamer MEGA guide. Guides therefore advise delaying the pickup until a recipe is ready. [V] fusion-reactor guide
- **[C] Trigger:** one fan site says rainbow orbs "appear as XP level-up rewards" once two balls are level 3 (https://ballxpit-org-astro.pages.dev/guides/evolution-guide); most say enemy drop. That same site also uses "fusion" to mean "evolution of two evolved balls", which contradicts every other source — treat it as unreliable.
- **[C]** One guide claims an "Evolution Chamber" village building is required before fusing (https://gamerblurb.com/articles/ball-x-pit-all-fusions-guide). Not confirmed elsewhere.
- Shadow Update (2026-04-27) added "an option to re-roll past upgrades". [V] Wikipedia

### 1.6 Evolution examples (recipe -> new mechanic)

Recipes: [V] https://www.gamepressure.com/newsroom/ball-x-pit-evolutions-complete-combo-guide-and-all-combinations/z387a3 . Effects: [V] https://commonsensegamer.com/all-ball-x-pit-evolutions-explained-full-list-effects/ (that page's "how to get" column is inconsistent; recipes below follow Gamepressure).

| Recipe | Result | What is new |
|---|---|---|
| Burn + Iron | Bomb | Explodes for 150–300 area damage, 3 s cooldown |
| Burn + Freeze | Frozen Flame | "Frostburn" stacks: damage over time + 25% more damage taken |
| Burn + Earthquake | Magma | Leaves lava blobs that burn |
| Burn + Light | Sun | Blinds everything visible and burns it every second |
| Freeze + Earthquake | Glacier | Ice spikes that damage and freeze 2 s |
| Freeze + Ghost | Wraith | Freezes every enemy it passes through |
| Lightning + Iron | Lightning Rod | Embeds rods in enemies that strike every 3 s and chain to 8 |
| Bleed + Iron | Hemorrhage | At 12 bleed stacks, consumes them for 20% of current HP |
| Dark + Iron (or Ghost + Iron) | Assassin | Passes through enemy fronts, backstabs for +30% |
| Egg Sac + Iron | Shotgun | Fires 3–7 iron baby balls when it hits a wall |
| Laser H + Laser V | Holy Laser | Hits the whole row and column |
| Brood Mother + Vampire | Mosquito King | Spawns a mosquito per hit that steals HP on kill |
| Bomb + Poison (tier 2) | Nuclear Bomb | 300–500 damage + permanent radiation stacks |
| Sun + Dark (tier 2) | Black Hole | Deletes the first non-boss enemy hit, 7 s cooldown |
| Incubus + Succubus (tier 2) | Satan | Burns and berserks |
| Vampire Lord + Mosquito King + Spider Queen (3 inputs) | Nosferatu | The single three-ingredient chase recipe |

Observations:

- About 42 evolutions at launch, not counting generic fusions [S] (3DJuegos); the Gamepressure table has about 50 rows including alternate recipes for the same result (for example Freeze + Lightning and Freeze + Wind both make Blizzard). [V]
- Each base ball takes part in roughly 3–6 recipes, so almost any two-ball start has some evolution within reach. [V] derived from the table
- Good evolutions *transform* the parents' verbs (Bleed's stacks become an execute; Iron + Lightning becomes a planted turret), rather than adding them. Plain addition is what generic Fusion is for.
- Community tier lists rank evolutions partly on "ability to fuse" onward. [V] PCGamesN

### 1.7 Passives and passive evolutions

- Passives also cap at level 3. Eight passive evolutions at launch (for example Baby Rattle + War Horn -> Cornucopia; Everflowing Goblet + Vampiric Sword -> Soul Reaver; four daggers -> Deadeye's Cross, crit chance 60%). [V] commonsensegamer evolutions page
- **[C]** Whether passive evolutions need level 3: one guide says only ownership is needed; others say level 3. [S]
- Later updates added more passives (3 in Regal, 4 in Shadow). [V] Wikipedia

### 1.8 Characters

Each has a fixed starting ball and one rule-bending trait. [V] https://commonsensegamer.com/ball-x-pit-all-characters-guide-how-to-unlock-starting-ball-for-each/

| Character | Start ball | Twist |
|---|---|---|
| Warrior | Bleed | Baseline |
| Itchy Finger | Burn | Fires twice as fast, can move while firing, scattered aim |
| Repentant | Freeze | +5% damage per bounce; balls return through enemies |
| Embedded | Poison | Balls pierce until they hit a wall |
| Cohabitants | Brood Mother | Every shot has a mirrored half-damage copy |
| Shade | Dark | Fires from the back of the screen, +10% crit |
| Empty Nester | Ghost | No baby balls; fires multiple special balls |
| Shieldbearer | Iron | Shield reflects balls; each shield bounce doubles damage |
| Spendthrift | Vampire | Fires all balls at once in a wide arc |
| Makeshift Sisyphus | Earthquake | No direct damage; area and status damage x4 |
| Physicist | Light | Gravity curves the balls |
| Tactician | Iron | The game becomes turn-based |
| Cogitator / Radical | Laser V / Wind | The game picks upgrades for you / plays itself |

- 16 characters plus a Twitch-vote character at launch; +2 in each of the Regal and Shadow updates. Later, two characters can be paired in one run. [V] Wikipedia, commonsensegamer
- Characters are unlocked by clearing a stage to get a blueprint, then building that character's house in the village. [V]

### 1.9 Meta-progression and discovery UX

- Village: buildings unlock characters, give permanent stat boosts, item rerolls and gear slots; resources are harvested with a bouncing mini-game. Deeper stages need "gears" from bosses. [V] Jimquisition review, Wikipedia
- New Game+ exists and is long (about 20 hours to see the main unlocks, 20+ more for NG+). [V] https://www.pcgamer.com/games/roguelike/ball-x-pit-review/
- Three game-speed settings; auto-fire option. [V] commonsensegamer MEGA guide
- Encyclopedia: lists balls, evolutions and passives; completing it gives an achievement. One review criticises it for greying out every entry except the highlighted one, which is hard to read when every icon is a circle. [S] (Mobalytics review — page blocked). How undiscovered entries are displayed: **[U]**.

### 1.10 What people say is fun

- "The most fun coming from the ways you can fuse balls together to combine their powers or evolve them into new forms." (PC Gamer, 80/100) [V]
- Working out which pairs evolve; evolved balls that can be fused and chained further. [V] Jimquisition (9.5/10)
- Characters and buildings that break the game's own rules; a constant stream of unlocks that "feel borderline illegal". [V] PC Gamer
- The run -> build -> run loop: each run pays for a new toy you want to test immediately. [V] PC Gamer, AV Club

### 1.11 Main complaints

- Low skill expression: "You either have the damage per second to win, or you don't"; it ends up feeling like an idle game. [V] https://gideonsgaming.com/ball-x-pit-review/ . Kenny Sun agrees the skill curve "plateaus pretty quickly" and that the game is about feeling improvement through stats. [V] Game File interview
- Repetition and grind: replaying earlier stages for materials; bosses that feel like damage sponges that force village upgrades. [V] Siliconera review; [S] GamesRadar+, Comicbook
- Runs can end just as the build comes together. [V] Jimquisition
- Visual clutter. [V] Gideon's Gaming
- Characters are unbalanced; the auto-pick character removes the fun part. [V] PC Gamer
- Stat-based meta "flattens" difficulty; AV Club calls the loop hollow number-chasing. [V] https://www.avclub.com/beware-of-falling-into-ball-x-pit

---

## 2. MEGABONK (vedinad, 2025)

### 2.1 Overview

- Released 2025-09-18 (Windows, Linux), solo developer, Unity. Over 1 million copies in two weeks, peak 117,336 concurrent players. 20 characters, 70+ items, 200+ quests. [V] https://en.wikipedia.org/wiki/Megabonk
- Third-person 3D survivors-like on procedurally generated maps with real verticality; auto-attacks; XP gems; random upgrade offers. [V] same source

### 2.2 Map structure and time pressure

- Each stage has a 10-minute timer. You must find the boss gate and summon the boss; when the timer runs out, waves of ghosts come for you. [V] https://www.pcgamer.com/games/roguelike/megabonk-review/
- The boss portal is marked on the minimap; many players summon around the 8-minute mark. Timed events inside a stage (a Stone Golem at 7:00 remaining, a swarm at 6:00 remaining). [V] https://gamer-guides.com/megabonk/guide/
- Difficulty scales with elapsed time. Summoning a stage boss early versus late: under 7,500 HP versus over 31,000 HP; on the second tier about 19,000 versus 500,000+. [V] https://gamerblurb.com/articles/megabonk-difficulty-and-duration-guide
- Stages 1 and 2 end with their bosses. In the last stage you choose: kill the final boss to end the run, or stay in the "final swarm" to chase leaderboard score while scaling continues indefinitely. [V] same source
- **[C]** Exactly when the final swarm starts (timer end versus after the boss kill) differs between guides.
- Patch 1.0.12 reworked the final swarm because the leaderboard meta had become a stationary build watched at 1.5 fps for 5 hours; executes and black holes no longer carry it, and new ghosts were added. The developer: "This was never intended, and I don't think anyone actually enjoyed that." [V] GamesRadar+ (https://www.gamesradar.com/games/roguelike/roguelike-breakout-megabonk-has-released-a-patch-which-reworks-the-final-swarm-the-current-meta-required-you-to-wear-sunglasses-and-watch-a-slideshow-lightshow-at-1-5fps-for-5-hours-to-get-a-wr)
- Maps: two at launch (IGN criticised this) [V] Wikipedia; PC Gamer's 2026 review counts three levels. [V]

### 2.3 Exploration incentives

[V] https://grindnstrat.com/?p=4203 and https://gamer-guides.com/megabonk/guide/ unless noted.

| Point of interest | What it does | Tension it creates |
|---|---|---|
| Charge Shrine | Stand inside the circle until charged -> stat boost for the run | You must stop moving while the horde closes in |
| Chests | Main item source; each paid chest costs more than the last (next price shown on HUD); gold chests are free | Spend gold now or save |
| Pots / vases | Gold; breaking them counts toward unlock quests | Small constant reward for roaming |
| Greed Shrine | Gold/XP in exchange for +5% difficulty | Voluntary difficulty |
| Challenge Shrine | Summons strong enemies / a miniboss that drop loot | Voluntary fight |
| Boss Curse | Extra copy of each boss, doubled boss rewards | Bet on your build |
| Shrine of Succ | Pulls all XP on the map to you | Timing: use it late |
| Moai | Pick one of 2–3 items | Free choice, must be found |
| Shady Guy (merchant) | Sells one of 2–3 items, then leaves | Gold sink |
| Microwave | Duplicates an item by sacrificing another of the same rarity | Build sharpening |
| Boss portal | Ends the stage | Must be located in time |

- Levels are "messy collections of painful drops, bottlenecks, and rewards tantalisingly out of reach"; extra jumps open up secrets. [V] PC Gamer
- Exact shrine counts per map, charge times and chest price formula: **[U]** (the wiki blocked automated reading).

### 2.4 Weapons, tomes, items, level-up choices

- Weapons (active attacks) and tomes (stat scaling) use separate limited slots. You start with 2 weapon slots and can unlock up to 4; tomes cap at 4 once unlocked. [S] (ProGameGuides beginner guide — page blocked)
- Items are a third, unslotted layer from chests and merchants, with four rarities (common / rare / epic / legendary). [V] gamer-guides
- Level-up offers can be manipulated with Refresh, Skip and Banish. These, the extra slots and the "Toggler" (disable unwanted weapons, tomes and items from the pool before a run) are unlocked by completing a number of quests and bought with silver. Quest thresholds differ between guides (Refresh 20 / Weapon Slots 25 / Skip 30 / Tome Slots 35 in one; higher in an older one). [S][C]
- Number of options per level-up and per-offer rarity rolls: **[U]** (believed to be 3 options with rarity tiers).

### 2.5 Characters, unlocks, meta

- 20 characters, each with a starting weapon and passive; unlock conditions are feats (finish a tier, kill counts with a character, reach tome level X, block 500 damage). Items and weapons unlock the same way (open 25 chests, survive 6 minutes of the ghost wave). [V] gamer-guides
- Silver is earned from tiers, bosses, pots and quests and spent in an unlock shop. One guide states there is no permanent stat progression between runs — progress is unlocking characters, weapons, tomes and items. [V] gamer-guides. (Extra weapon/tome slots are still a real power gain.)
- "Its 108 Steam Achievements don't even cover all the stuff it'll shower praise and rewards upon you for. The opening hours are generous almost to a fault." [V] PC Gamer

### 2.6 Movement feel

- Slide, jump, bunny hop. Bunny hopping keeps speed but does not create it from standstill; sliding gains speed downhill and loses it on flat ground. [S]
- The developer deliberately made slide and bounce cost control, and later reworked the slide because exponential speed was too easy. [S] (itch.io developer posts)
- Some players find the controller slippery and fall off platforms. [S]

### 2.7 What people say is fun / what is criticised

Fun:
- 3D terrain and verticality justify the move from 2D. [V] TheGamer via Wikipedia; PC Gamer
- The 10-minute limit prevents the "untouchable and bored" late game: "Even the most blessed Megabonk runs have some treasure still to be found or will be over soon regardless." [V] PC Gamer
- A dense breadcrumb trail of unlocks; "addictive" loop. [V] PC Gamer, Rogueliker via Wikipedia
- Overpowered runs are "just rare enough" to feel earned. [V] PC Gamer

Criticised:
- Too few maps, repetitive challenges, difficulty spikes, meme humour. [V] IGN and GamesHub via Wikipedia
- Sections that demand precise platforming; a late boss with a surprise instant kill. [V] PC Gamer
- Slow early ramp, heavy RNG, slippery controls. [S]
- Degenerate endless-swarm meta (fixed by patch). [V] GamesRadar+

---

## 3. Short notes — ALL [U] (background knowledge, not re-verified this session)

### 3.1 Vampire Survivors — evolution rule design

Pointer: https://vampire-survivors.fandom.com/wiki/Evolution

- 6 weapon slots + 6 passive slots. Weapons level to 8; passives to fewer levels.
- Evolution = weapon at max level **plus a specific passive merely owned**, then open a treasure chest dropped by an elite or boss (chests can evolve after 10:00). The passive is useful by itself, so the "tax" for an evolution is a slot, not a dead pick.
- "Unions" merge two maxed weapons into one and free a slot.
- Level-up shows 3 options (sometimes 4 with Luck). When all slots are full, only owned items are offered. Reroll / Skip / Banish are bought with meta-currency.
- 30-minute run with a hard stop (the Reaper).
- Lessons: (1) the recipe is visible on the card once discovered, so steering is possible; (2) the trigger is a world event (elite chest), not a menu, which sends the player toward danger; (3) full slots narrow the offer pool, which is the main steering tool.

### 3.2 Risk of Rain 2 — difficulty over time, teleporter pacing

Pointer: https://riskofrain2.fandom.com/wiki/Difficulty

- Difficulty is a coefficient that rises continuously with elapsed time and jumps with each stage cleared (roughly: (1 + minutes x a constant) x 1.15^stages). Enemy level, spawn budget and chest prices all read from it.
- The HUD shows a difficulty bar creeping right (Easy -> ... -> "HAHAHAHA"), so time pressure is always visible.
- Core decision each stage: keep looting (more items, higher coefficient) or start the teleporter. The teleporter event is a ~90-second hold-the-zone charge with a boss.
- Shrine of the Mountain: opt into an extra boss for extra reward. Shrines of Chance / Blood: gamble gold or HP.
- Lessons: time is the currency; the player chooses when to trigger the spike; optional shrines let confident players buy risk.

### 3.3 Hades — duo boon discovery

Pointer: https://hades.fandom.com/wiki/Duo_Boons

- A duo boon needs one prerequisite boon from each of two gods. Once prerequisites are met, the duo can appear in either god's offer with a special rarity roll.
- Steering tools: keepsakes that force the next boon to come from a chosen god; limited rerolls; a restricted god pool per run.
- The boon list shows each duo's prerequisites, with locked entries visible, so players plan toward them.
- Lessons: deterministic prerequisites + probabilistic appearance + one strong steering tool = "steerable, not guaranteed". A smaller per-run pool makes planning possible.

---

## 4. Design lessons for ARCANE ASCENSION

Assumptions taken from the brief: 5 spell slots, 10 elements, a ~20–25 minute run, seal devices, a final boss, a 3D map. All numbers are starting values to simulate and tune, not measured facts. The word "Confluence" below is a placeholder name for our own combine opportunity.

### (a) Base spell level structure

1. **Three levels per spell, no more.** With 5 slots a spell reaches max in 2 upgrades, so the first combine opportunity arrives inside the first third of the run. (BALL x PIT: max level 3; Vampire Survivors needs 7 upgrades per weapon, which would delay combining too long for a 22-minute run.)
2. **Each level must change behaviour you can see, not a percentage.**
   - Level 1: the element's one verb, readable in isolation.
   - Level 2: more of it in space — +1 projectile / +1 chain / larger area / longer zone.
   - Level 3: a signature twist that hints at its evolutions (burn spreads on death; ice shatters frozen targets; lightning forks).
3. **Give all 10 elements different verbs**, not ten colours of projectile. Draw from the roles in 1.2: stack-and-amplify, damage over time, chain, area, pierce, burst-with-cooldown, split/multiply, sustain, convert enemies, defensive debuff.
4. **Give at least 3 elements an explicit drawback** (slow cast, self-root, reduced damage for pierce). Drawbacks are what make a combination feel like it solved something.
5. **Combined spells return at level 1 and can be leveled again** (BALL x PIT does this). It keeps level-ups meaningful after combining and gives the late run somewhere to spend picks.
6. Pick budget check: 5 spells + 4 passives at 3 levels = 27 picks to max everything with no combining. Each combine adds about 5 picks (new spell + 2 upgrades + re-leveling the result twice). With 3 combines that is ~42. Target **35–40 level-ups per run**, so the build is nearly but never fully finished at the boss.

### (b) Evolution versus fusion tension, slot economics (5 slots, 10 elements)

7. **Keep three outcomes for one Confluence**, each with a clear identity:
   - **Evolve** — recipe pair, both level 3 -> new spell with a new mechanic. Highest ceiling.
   - **Fuse** — any two level-3 spells -> one spell casting both effects. Always possible, frees a slot, weaker ceiling.
   - **Overcharge** (fission equivalent) — +2 or +3 random levels now. Never a wasted pickup.
8. **Make the trade-off real:** a fused spell is a dead end (cannot be fused or evolved again), while an evolved spell can still be fused or used in a tier-2 recipe. Fusing early for a slot costs you a future evolution.
9. **Recipe coverage:** 10 elements give 45 pairs. Author 12–15 evolutions for the first version so every element appears in 2–4 recipes; every other pair falls back to generic Fusion. Add 3–4 tier-2 recipes (evolution + base element) and one three-ingredient chase recipe.
10. **Evolutions must transform, not add.** Test: can the evolved spell be described without naming its parents' effects? If not, it is a fusion.
11. **Limit the element pool per run to 7 of 10** (character's signature element + 6 shown at run start). 21 possible pairs is plannable; 45 is not. This is the Hades god-pool lesson and it also makes runs differ.
12. **Expected slot flow** (to validate in simulation): 5 base spells by ~4:00 -> first combine ~6:00–7:00 (4 spells, 1 free slot) -> refill -> 3 to 4 combines per run -> a typical end state of 2 evolved + 1 tier-2 or fused + 1–2 base spells.
13. **Passives: 4 slots, 3 levels, and 4–6 passive pairings** that upgrade when both are owned. Keep the Vampire Survivors rule that the ingredient is useful by itself.

### (c) How and when the combine is offered

14. **Do not rely on random drops alone.** BALL x PIT's reactor is a rare enemy drop and reviewers note runs ending just as the build completes. Tie it to the run's spine instead: **each seal device guarantees one Confluence charge.**
15. **Add a second, chancy source with pity:** elites drop a charge at 15%, +15% per elite that did not drop, reset on drop. Expected total: 3 guaranteed + 1–2 from elites.
16. **Charges are banked, not consumed on pickup.** BALL x PIT forces Fission if you grab the orb too early, which guides tell players to work around. Let the player spend a charge from the level-up screen or at an altar when ready; show the count on the HUD.
17. **Always show all three options, with unavailable ones greyed and explained** ("Needs Frost at level 3"). The greyed line teaches the system.
18. **Show recipe hints on level-up cards** once a recipe is discovered ("Evolves with: Storm"). Undiscovered recipes show a "?" partner icon so players know something exists.
19. **First-run guarantee:** the starting character's signature element always has one evolution reachable inside the first 7 minutes.

### (d) Level-up offer weighting, reroll / banish counts

20. **3 cards per level-up** (a rare passive may add a 4th). No duplicates within an offer.
21. **Starting weights** (multiply, then normalise):

    | Candidate | Weight |
    |---|---|
    | New spell or passive, a slot is free | 1.0 |
    | Upgrade of an owned, not-max spell/passive | 2.0 |
    | Spell that completes a *discovered* recipe with an owned spell | 2.5 |
    | Element outside this run's pool | 0 |
    | Banished | 0 |

22. **Structural guarantees:** if anything owned can be upgraded, at least 1 card is an upgrade; if a spell slot is free, at least 1 card is a new spell. When all slots are full, only owned upgrades and passives appear (the Vampire Survivors narrowing rule).
23. **Pity for recipes:** if the missing partner of an owned level-2+ spell has not been offered in 4 consecutive level-ups, force it into the next offer. At most once per recipe per run, so it steers without making builds deterministic.
24. **Counts:** start with 2 rerolls, 1 banish, 0 skips. Meta-unlocks raise this to at most 3 / 2 / 1. Each seal device grants +1 reroll. Keep them scarce — BALL x PIT reviewers describe plentiful rerolls and stat buildings as making choices matter less.
25. **Skip must pay something** (small XP or gold) so it is a choice, not a failure state.
26. **Validate by simulation before tuning by feel:** over 10,000 simulated runs, the chance to complete a targeted evolution by 10:00 should land around 60–75% (steerable), and the same exact final build should recur in under 5% of runs (not deterministic).

### (e) Run pacing — ~22 minutes, 3 seal devices, final boss

27. **Use a visible, time-driven difficulty coefficient** (Risk of Rain 2): `D = (1 + 0.06 x minutes) x 1.2^(seals activated)`. Enemy health and spawn budget read from D. Show it as a HUD bar.
28. **Let the player choose when to trigger each spike.** A seal device is a 45–60 second hold-the-zone charge with elite waves (teleporter pacing). Megabonk's data shows why the timing matters: the same boss can be 4x tougher if summoned late.
29. **Timeline (targets):**

    | Time | Beat |
    |---|---|
    | 0:00–2:00 | Onboarding. One spell; a level-up every 15–20 s; 3 spells by 2:00. |
    | 2:00–7:00 | Act I. First elite at 3:00. First level-3 spell ~4:00, second ~6:00. Seal 1 expected 5:00–7:00 -> first Confluence. |
    | ~7:00 | First mini-boss spike. |
    | 7:00–14:00 | Act II. Seal 2 expected 10:00–12:00. Second and third combines. Level-ups slow to ~35 s. |
    | 14:00–19:00 | Act III. Seal 3 expected 15:00–18:00. Tier-2 recipe window. |
    | 19:00–20:00 | Boss gate opens when 3 seals are done. |
    | 20:00 | Hard pressure: if the boss is not summoned, an escalating "collapse" swarm begins (Megabonk's ghosts). |
    | 20:00–24:00 | Final boss, 2–3 minutes. Run ends on kill. |

30. **No endless mode in the main run.** Megabonk's endless swarm produced a 5-hour, 1.5 fps meta. If endless is added later, give it a hard time cap and an entity budget — especially important in Three.js.
31. **Second Confluence by 12:00 at the latest** (the guaranteed seal covers this), so the build peaks with 5+ minutes left to enjoy it.
32. **Bosses test movement and positioning, not only damage.** "You either have the DPS or you don't" and "damage sponge" are the main BALL x PIT boss complaints. No surprise instant kills (a Megabonk complaint).

### (f) Exploration incentives on a 3D map

33. **6–8 point-of-interest types, each a different kind of decision:**
    - Charge shrine: stand in a circle for ~6 s for a run-long boost (stop moving = risk).
    - Chest with escalating price, next price always on the HUD.
    - Curse shrine: +5% difficulty for gold/XP (voluntary risk).
    - Challenge altar: summon an elite pack for a guaranteed reward.
    - Magnet shrine: collect all XP on the map once (timing).
    - Choice statue: pick 1 of 3 relics.
    - Merchant: one purchase, then gone.
    - Breakables: small gold, feeds unlock quests.
34. **Place seal devices far apart** so the route between them crosses POIs; the route is the exploration.
35. **Use height.** Put some rewards where only good movement reaches them (dash chain, blink, updraft). Megabonk's praise is for terrain with drops, bottlenecks and out-of-reach rewards — and its criticism is for sections that *require* precise platforming. Keep precision optional.
36. **Density rule of thumb:** a POI icon should be visible or on the minimap within ~15 s of travel from anywhere. Reveal icons by proximity.
37. **Movement is a skill ceiling, and speed tech should cost control** (Megabonk's stated design). A dash with momentum carry is enough for a first version; avoid uncapped exponential speed.
38. **One optional "double the boss, double the reward" lever** per run for confident players.

### (g) Horizontal meta-progression (unlocks, not stat inflation)

39. **No permanent stat upgrades.** BALL x PIT's stat buildings are the root of its grind, damage-sponge and "idle game" criticism; Megabonk gets replay value almost entirely from unlocks.
40. **What unlocks:** elements (start with 5–6 of 10), characters, evolution recipes (entering the codex), passives, relics, map variants, difficulty tiers, cosmetics.
41. **Unlock by feats, not currency grind** ("evolve 3 spells in one run", "activate a seal before 4:00", "win without rerolling"). Aim for a long visible list — Megabonk has 200+ quests — with several always close to completion.
42. **Characters bend one rule each** (signature element + one twist: casts on dash; no base spells but doubled fusion; spells orbit instead of fire). Do not ship a character that auto-picks upgrades; reviewers singled it out as removing the fun.
43. **Convenience power is the only vertical element, and it is capped:** +1 reroll, +1 banish, +1 skip, and a late "curate the pool" tool. Unlock these by quest counts as Megabonk does.
44. **Codex UX:** show every recipe slot from the start as a silhouette; reveal one ingredient once the player has owned it at level 3; reveal fully on first craft. Use distinct shapes and colours per element family — BALL x PIT's encyclopedia was criticised for grey, same-shaped icons. Completion percentage visible on the title screen.
45. **Difficulty tiers instead of New Game+ stat scaling:** each tier adds a rule (new elite affix, shorter seal timers), not just bigger numbers.

---

## 5. Open items to verify before locking design

1. BALL x PIT slot count (4 + 4) and whether the village adds slots — single source.
2. What levels 2 and 3 change on BALL x PIT balls.
3. BALL x PIT reactor drop rate and any pity; whether the reactor can be left on the ground deliberately.
4. Megabonk: options per level-up, rarity rolls, exact weapon/tome slot unlock path, chest price formula, shrine counts per map, charge time.
5. Megabonk: precise trigger and scaling of the final swarm after patch 1.0.12.
6. All of Section 3 (formulas and slot counts for Vampire Survivors, Risk of Rain 2, Hades).
7. PC Gamer's numeric score for Megabonk (the review text was read; the score was not captured).
