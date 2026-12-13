# ARCANE ASCENSION — Audio Design

Web Audio synthesises the score, ambience and effects. Casts, impacts and elemental reactions also use a local
mono FLAC bank (30 excerpts, 32 kHz). The library starts synthesis immediately and replaces any early dry renders
when the bank arrives. If the file is unavailable or decoding fails, the synthesised sounds remain playable.
Both layers share one voice, SFX bus, reverb sends, rate and position. No external audio service is used.

To rebuild the bank, put the two original ZIPs from [section 1.2](../THIRD_PARTY_NOTICES.md) in
`captures/audio/magic-sources/` and run `python tools/audio/build_magic.py` (NumPy and FFmpeg required).
Commit the resulting `magic.flac` and `magicClips.json` together. Clip offsets and lengths are in milliseconds.
The measurements below describe the earlier synthesis-only version.

## 1. Architecture

| File | Role |
|---|---|
| `src/audio/synth/core.ts` | seeded RNG, cached seamless white/pink/brown noise, tanh / soft-clip curves, AHD envelopes, DC removal, loop crossfade |
| `src/audio/sfx/magic.ts` | local sample bank, element and reaction accents, timing, pitch and level trims for one-shots |
| `src/audio/synth/layers.ts` | declarative layer specs + graph builders: `noise`, `osc` (detuned stacks, vibrato, glides), `fm`, `bell` (inharmonic partial stacks), `pluck` (Karplus-Strong), `crackle` (band-passed impulse trains), `bubbles` (rising sine chirps), `grains` (granular clouds), `formant` (vowel-filtered saw stacks); per-layer filter/filter2 with sweeps, waveshaping, feedback comb (static or gliding = "time-stretch" warble), tremolo, pan. Recipe = `{ id, dur, layers, variants, stereo, loop, sends, vol, prio, max, gap }` |
| `src/audio/synth/render.ts` | renders every recipe at load through one `OfflineAudioContext` per recipe (variants laid end-to-end, then sliced), trims the tail at −54 dB re peak, normalises to −3 dBFS, crossfades loops (equal power) into seamless buffers; generates the reverb impulse responses |
| `src/audio/sfx/*.ts` | the sound library: `elements.ts` (10 palettes), `signatures.ts` (fusion/evolution signatures + generic pair fallback), `feedback.ts` (combat, reactions, player, pickups, progression, POIs, boss, hostile, environment, UI), `ambient.ts`, `instruments.ts` (music samples), `library.ts` (registry, priority-ordered async batch rendering, lazy pair sounds) |
| `src/audio/engine.ts` | bus graph, reverbs, dynamics, voice pool, panning, loops, ducking, time-scale |
| `src/audio/ambience.ts` | live wind bed + crossfaded weather/time beds + scattered one-shots + POI one-shots |
| `src/audio/music.ts` | adaptive generative score with a lookahead scheduler |
| `src/audio/index.ts` | `AudioDirector` — the only entry point; event/FX mapping tables |
| `src/audio/analysis.ts` | metrics, distinctness checks, offline stress mix, waveform/spectrogram drawing |
| `src/scenes/audioLab.ts` | `?scene=audio` lab page |
| `tools/audio/analyze.ts` | `npx tsx tools/audio/analyze.ts` (dev server running) → `captures/audio/{analysis.json,stress.json,viz.png}` |

### Engine graph
```
voice(src → distance LPF → gain → StereoPanner) ─┬→ sfx bus → sfxTone (slow-mo LPF) ─┐
                                                 ├→ hall send → Convolver(hall IR) ───┤
                                                 └→ void send → Convolver(void IR) ───┤
ui voices → ui bus ───────────────────────────────────────────────────────────────────┤
music layers → music → musicTone (menu muffle) → duck ────────────────────────────────┤
ambience beds/voices → amb → duck ────────────────────────────────────────────────────┤
                                              preMaster (master vol × −3 dB trim) ←───┘
 → glue comp (−18 dB, 2.5:1, knee 10) → −5.3 dB (undo Chrome's auto make-up)
 → limiter comp (−2 dB, 20:1, 1 ms) → soft-clip WaveShaper (tanh, ceiling −1.2 dBFS, 4× oversampled) → analyser → out
```
* **Reverbs** (generated IRs): *hall* = 2.4 s T60, 18 ms pre-delay, 6 early taps, tail darkening 7 kHz → 900 Hz, sub-180 Hz kept dry;
  *void* = 3.2 s, 40 ms pre-delay, 120 ms swell, 2.2 kHz → 220 Hz. Per-sound `send` / `voidSend`; distant sounds get more hall.
* **Voices**: 28 sfx + 4 ui + 4 ambience one-shot voices + 8 loop slots (= 44; music notes are scheduled separately).
  Voice slots are pre-built (LPF/gain/pan/sends); a play creates only an `AudioBufferSourceNode`.
  Priority 0 (ambience) … 5 (critical). Full pool → steal lowest priority, oldest, with a 4 ms fade. Per-sound `max`
  (steals the oldest instance of the same sound) and `gap` (min retrigger). Max 24 new voices per frame (priority ≥ 4 exempt).
* **Aggregation** (director): N identical sound ids in one frame → one voice, gain × min(1.6, 1 + 0.15·log2 N), pitch
  +1.5 %·log2 N, averaged position; N ≥ 4 adds a quieter, 1.5 % detuned double 12 ms later ("thicker", not 20 voices).
* **Variation**: 2–4 pre-rendered variants (never the same twice in a row), ±3 % rate, ±10 % gain per play.
* **Spatial**: lateral offset in listener (camera-yaw) space → equal-power `StereoPanner` (±0.75 at 14 m);
  gain = 1/(1 + max(0,d−6)/14)^1.4, culled beyond 75 m; LPF 18 kHz·e^(−(d−8)/32) (≥ 900 Hz).
* **Ducking**: music + ambience duck 25–70 % on big events (level-up, fusion, boss, ultimate, player hit, core open).
* **timeScale**: hit-stop (< 0.15) leaves audio alone; slow-motion lowers sfx pitch (0.65 + 0.35·s) and closes the sfx-bus LPF.
* **Autoplay**: the AudioContext is created on the first `pointerdown/keydown/touchstart` (or `unlock()`); suspended on
  `visibilitychange` hidden, resumed when visible. With no Web Audio, every call is a no-op.

## 2. Element palette

| Element | Cast | Impact | Hit (tiny) | Loop / zone | Measured centroid (impact) |
|---|---|---|---|---|---|
| fire | brown-noise whoosh 280→1.9 kHz, FM ignite pop, crackle, 95 Hz bloom | white burst + tanh-driven brown "roar" + 150→42 Hz thump + crackle | pink puff + crackle | brown roar + flame flutter (7 Hz) + crackle | 1.65 kHz |
| water | whoosh + rising bubbles | bright splash transient → wash (LPF 1.9k→520) + bubbles + low thump | splash tick + 2 bubbles | slow wash swell + bubbles + spray | 2.2 kHz |
| ice | inharmonic bell (1 : 2.76 : 5.4 : 8.93) + hiss + grains | 35 ms driven crack + 42-grain shatter + glass partials + cold shimmer | glass ping | grain shimmer + high hiss + beating sines | 9.8 kHz |
| lightning | 16 ms driven snap + sizzle + comb zap 2.6k→380 | snap + sizzle + comb zap + 2.1 s thunder tail + sub | snap | 60 Hz electric hum + buzz + crackle | 1.2 kHz (thunder-weighted) |
| poison | wet hiss + gloopy low bubbles + FM burble | hiss + 26 bubbles 140–600 Hz + splat | bubble blip | bubbling bed + hiss + gurgle | 6.4 kHz |
| wind | twin band-pass whooshes + 22 Hz flutter | descending whoosh + whistle + flutter | swish | low + high gust bands + whistle | 2.2 kHz |
| earth | driven grind + gravel + thump | driven crack + rumble (LPF 200) + debris crackle + 125→34 Hz | knock | rumble + pebbles + 41 Hz | 1.5 kHz |
| light | major bell triad + grains + air | pure sine chord 660/990/1320 + bell + grain shimmer | harmonic bell | beam hum (440/660 + 220 tri) | 6.4 kHz |
| dark | reversed-like swell (exp attack) of detuned saws into an FM drop | swell → detuned 55 Hz saw growl + FM pitch-down hit + whisper | FM thud | saw drone + "u" formant choir + whisper | 0.72 kHz |
| gravity | 170→34 Hz sub drop + comb-glide warble + inward whoosh | inward suck (2.2k→150) → 82→27 Hz "thoop" + warble + rumble | sub knock | 42/63 Hz + comb warble + rumble | 0.21 kHz |

Tier/level: `cast.<el>.big` / `impact.<el>.big` (size 1: −28 % pitch, ×1.75 length, extra layers, stereo impact),
chosen for tier ≥ 1 / level ≥ 4 / burst radius ≥ 4.5; per-play rate 1.04 − 0.03·(level−1) − 0.06·tier.

**Signatures**: `sig.infernoTornado.{cast,loop}` (fire roar + wind vortex + whistle), `sig.stormDeluge.{cast,loop}`
(rain + droplets + electric hum), `sig.emSingularity.{cast,loop}` (50 Hz buzz + 36 Hz sub + comb warble),
`sig.thermalShock.{loop,impact}` (hiss/ice alternating; hiss-crack), `sig.hellfire.{fall,impact,loop}` (지옥불),
`sig.thunderstorm.{loop,strike}` (천둥 폭풍), `sig.absoluteZero.nova` (절대 영도).
**Generic pair fallback** (`pair.<a>+<b>.{cast,impact,loop}`): both palettes at 0.65, 30 ms apart, plus two "glue"
tones at each element's pitch identity (D-centred) and a shared sub — rendered lazily the first time a pair is heard
(until then the director layers both element sounds), so no spell is ever silent.

## 3. Mix targets and measurements (44.1 kHz offline renders through the real engine graph)

| Scenario | Post-limiter peak | RMS (whole) | Max 400 ms RMS | Pre-limiter peak | Samples > −1 dBFS |
|---|---|---|---|---|---|
| **Stress 20 s**: 40 spells in 2 s + steady combat (cast/impact every 0.35 s, 30 hit-groups/s, kills, reactions, 7 loops, 8 big stingers) + music combat I = 1 + rain | **−3.9 dBFS** | **−15.7 dBFS** | −14.0 | +8.5 dBFS | **0** |
| sfx only (same events) | −4.7 | −16.0 | −13.6 | +6.5 | 0 |
| music only (combat, I = 1) | −7.3 | −20.7 | −18.8 | −1.4 | 0 |
| ambience only (rain + wind) | −12.3 | −25.4 | −24.8 | −11.9 | 0 |
| reference: one fireball 8 m away + exploration music 0.3 + clear wind | −10.9 | −22.1 | −20.5 | −9.7 | 0 |

Targets: master peaks ≤ −1 dBFS under the stress burst (met, 0 samples above); music at full intensity sits ≈ 5 dB RMS
under full-combat sfx (−20.7 vs −16.0); ambience ≈ 10 dB under sfx. The 40-spell burst drives ≈ 12 dB of gain
reduction (pre +8.5 dBFS) — safe, but it will pump; see §8. Voice stats in the stress mix: 1043 played, 132 dropped
(retrigger gap), 147 stolen. Director steady state: 80 hit events → 0.015 ms per `handleEvents`.

Library: 226 sounds (+ lazy pairs), 125.9 MB of float32 buffers, rendered in ≈ 4.5–6 s wall time in 4-way async
batches (each batch yields to the event loop). Sounds are rendered at 32 kHz (24 kHz for dark/low sounds).
Analysis flags remaining: **0** (clip > −0.3 dBFS, silence, DC > 0.005, loop seam > 6× mean step, loop level spread
> 6 dB, element pairs within the same action with centroid within 0.12 octave AND duration within 12 % AND low-band
ratio within 0.08).

## 4. Event → sound table (`src/audio/index.ts`)

| SimEvent | Sound |
|---|---|
| `cast` | `CAST_MAP[spellId|kind]` signature → else 2+ elements: `pair.a+b.cast` → else `cast.<el>` / `cast.<el>.big` (tier ≥ 1 or level ≥ 4) |
| `burst` | `BURST_MAP[kind]` (dashNova, riftSummon, blinkIn/Out, mutationSplit, gasExplosion, rubbleBarrage, manaStrike, volatileBlast, enemyBoltFizzle, fragmentImpact, resCrystalShatter, hellfireMeteor, thermalShock, stormCloud…) → hostile: `hostile.volatile` → 2+ elements: `pair.*.impact` → `impact.<el>[.big]` (radius ≥ 4.5) → `rx.generic`. Radius ≥ 6 ducks music 25 % |
| `chain` | lightning: `cast.lightning` at the last point; crystalArc: `env.crystalArc`; manaStrike: (burst plays); others: `hit.<el>` |
| `hit` | `hit.<el>` aggregated (gain by amount; DoT × 0.35); flags: Weak → `hit.weak` bright ping, Resist → `hit.resist` dull thud (+ element hit at −4.4 dB, −12 % pitch), Crit → `hit.crit`, Shield → `hit.shield`; Reaction-flagged hits are silent (the reaction plays) |
| `kill` | material of `ENEMY_TYPES[type].materials[0]`: `kill.crystal` (granular shatter), `kill.stone` (crumble), `kill.ethereal` (fizz), `kill.void` (gulp), `kill.metal` (clang); elite ≥ 1 adds `death.elite` + duck |
| `reaction` | `rx.electrocute` 감전 확산, `rx.steamBurst` 증기 폭발, `rx.toxicBlast` 독폭발, `rx.shatter` 파쇄, `rx.purgeBurst` 정화 폭발, `rx.thermalShock`, `rx.flashFreeze`, `rx.slam`, `rx.wildfire`, else `rx.generic` |
| `status` | `status.<burn|wet|freeze|shock|poison|curse|stagger|pull|purge|airborne>` (quiet, aggregated) |
| `playerHit` / `playerHeal` / `dash` | `player.hurt` + duck / `player.heal` (≥ 5 HP) / `player.dash` |
| `pickup` | Xp: `pickup.xp` on a pentatonic ladder in D (rises every 2 pickups, resets after 0.6 s); XpBig adds `pickup.xpBig`; `pickup.heal/shard/magnet/catalyst` |
| `levelUp` | `prog.levelup` + duck 50 % |
| `spellChange` | new → `prog.newSpell`, level → `prog.spellLevel`, master → `prog.mastery`, evolve → `prog.evolve`, fuse → `prog.fusion` (two tones glide together into a chord + bloom), legendary → `prog.legendary` |
| `ultimate` | `player.ultimate` + duck 60 % |
| `poi` | used: chest/guardedChest → `poi.chest`, altar/crucible → `poi.altar`, cursedAltar → `poi.cursed`, spring → `poi.spring`, tablet → `poi.tablet`; channel/paused/done → seal music state (+ `seal.pause`); open → `core.open` + duck |
| `seal` | start → `seal.start`; progress → `seal.progress` (pitch +2 semitones per count); done → `seal.complete` + duck |
| `env` | puddleFrozen → `env.freeze`, puddleElectrified → `env.electrify`, puddleSteam/steamVent → `env.steam`, brushfire → `env.ignite`, gasSpread → `env.gasSpread`, crystalPrism → `env.crystalPrism`, weatherShift → `env.weatherShift` + ambience crossfade to `environment.shift` |
| `announce` | collapseWarning → `warn.collapse`, collapseStart → `warn.collapseStart`, weatherShiftWarning → `warn.weather`, ultimateReady → `player.ultReady`, relic → `prog.relic`, curse → `prog.curse`, crucibleEmpty → `ui.deny`, wardRemoved → `seal.progress` |
| `boss` | intro → `boss.intro` + music boss; phase → `boss.phase` + music phase escalation (+4 BPM/phase); defeated → `boss.defeat` + `death.boss` |
| `runEnd` | victory → `run.victory` + music victory; defeat → `player.death` + `run.defeat` + music defeat |
| (update) | HP < 30 % → `player.heartbeat` every 0.55–1.1 s, louder as HP falls |

**FxEntity loops** (`syncFx`, per entity id, 8 slots, chosen by level/tier/power/distance, per-sound cap 1–2, 0.25 s
fade-in / 0.45 s fade-out, gain/pan/LPF updated at 15 Hz): tidalWave `loop.water`, miasmaCloud & sporeCloud
`loop.poison`, prismRay `loop.light`, umbralField `loop.dark`, gravityWell `loop.gravity`, absoluteZeroRing `loop.ice`,
brushfire `loop.fire`, stormCloud `sig.thunderstorm.loop`, infernoTornado / stormDeluge / emSingularity / thermalShock
signature loops, hellfireMeteor `sig.hellfire.loop`, enemyBeam/sweepBeam `hostile.beam.loop`, voidPool
`hostile.zone.loop`, crystalBeam `env.crystalBeam.loop`, puddleElectrified `env.buzz.loop`, steamVent/puddleSteam
`env.steam.loop`. Projectiles and telegraphs never loop. **Unknown kinds**: non-hostile, radius ≥ 2.5, life > 1.5 s
→ `loop.<el>` or `pair.a+b.loop`. **Onsets** (first time an FxEntity id is seen): enemyBolt → `hostile.bolt`,
telegraph* / ringShock → `hostile.telegraph`, fragmentFall → `sig.hellfire.fall`.

UI: `director.ui('hover'|'click'|'confirm'|'deny'|'cardflip'|'open'|'close'|'reroll'|'pause')`.

## 5. Music (`src/audio/music.ts`)

* Scheduler: 25 ms timer, 150 ms lookahead on `ctx.currentTime`; offline renders call `scheduleUntil(t)`.
* Harmony: D Dorian with B♭ Lydian colour (B♭maj7♯11) — Markov progression over i, IV, ♭VII, ♭VI, v, ♭III; Phrygian
  table (i, ♭II, ♭VII, iv, ♭VI) for boss and eclipse; Aeolian for defeat; B♭ Lydian I–II for victory.
* Layers: live drone (2 detuned saws + sub + triangle, LFO low-pass that opens with intensity), formant choir
  (retriggered every bar), Karplus-Strong harp arpeggio (quarters → 8ths → 16ths with intensity), sparse bell motif
  (seeded per run, 4–6 notes, phrase every 4 bars, 20 % note variation), percussion (Euclidean E(5,16) frame drum,
  E(7,16) ghosts, taiko on 1 (+3 above 0.6, boss syncopation), shaker density by intensity, rim at > 0.8), string
  ostinato (8ths → 16ths), bass.
* `intensity` 0..1 slews up over ≈ 3 s and down over ≈ 7 s; layer gains crossfade continuously; state, tempo and
  chord changes land on bar lines.
* States: title 66 BPM (pad + bell + sparse harp) · exploration 84 · combat 96–108 (intensity ≥ 0.45) · seal 92
  (driving harp 8ths, rising strings) · boss 112 + 4/phase (Phrygian, taiko) · victory 72 (B♭ Lydian arpeggio sting) ·
  defeat 58 (Aeolian, no percussion). Night (blue/star) = sparser bell and harp + 7 kHz music LPF; eclipse = Phrygian + 2.6 kHz LPF.
* Auto state from the sim (4 Hz): enemies within 16 m, elites, missing HP, instability → intensity; > 0.38 → combat,
  < 0.15 → exploration (hysteresis); boss active → boss; seal channel → seal.

## 6. Ambience (`src/audio/ambience.ts`)

Always: live high-altitude wind (two decorrelated pink-noise bands with slow cutoff/level LFOs, random gust drift,
a Q-14 whistle "through the arches"), stone creaks. Weather beds (crossfade τ ≈ fade/3, default 4 s): rain (+ distant
thunder 9–22 s), gale (gusts every 3–7 s, louder wind, whistle), cold snap (bright thin wind + ice ticks), heat wave
(AM drone + shimmer), fog (hushed brown noise), low gravity (slow chorused fifths pad), mana storm (crackle bed + zaps),
crystal resonance (beating sine bed + chimes), dimensional rift (sub beating 38/41.3 Hz + groans). Time of day: dawn
birds, star/blue-night twinkles + darker wind, noon brighter wind, eclipse drone. POIs within 32 m: seal/core hum,
resonance-crystal chimes, spring water, every 5–11 s, positional.

## 7. Using it

```ts
const audio = new AudioDirector({ master: 0.9, music: 0.7, sfx: 0.9, seed: runSeed });
audio.unlock();                                   // from the title screen's start button (also auto on first gesture)
audio.setEnvironment({ timeOfDay, weather, windStrength });
audio.setMusicState('title');
// per rendered frame:
audio.setListener(cam.x, cam.y, cam.z, cameraYaw);
audio.handleEvents(sim.drainEvents(), sim);
audio.syncFx(sim.fx);
audio.setTimeScale(hitStopScale);
audio.update(dt);
```

## 8. Known limitations / what needs a human ear

* Nothing has been listened to. Envelopes and spectra were checked on waveform/spectrogram renders
  (`captures/audio/viz*.png`): sharp lightning transient with a long thunder tail, swell-then-hit for dark/gravity,
  granular ice shatter, two-tone glide into a bloom for fusion, two-beat heartbeat, boss swell → hit.
* Biggest risks by ear: (1) the 40-spell burst is limited by ≈ 12 dB — likely audible pumping of music/ambience;
  (2) element *timbres* are separated by centroid/low-band metrics, but "weighty" vs "thin" is subjective — impacts
  may need more low-mid body; (3) the choir is a formant-filtered saw stack and may read as synthetic; (4) harp/bell
  notes are repitched ±3 semitones from 3–7 rendered roots; (5) loudness of UI vs sfx was not balanced by ear.
* Memory: ≈ 126 MB of float32 buffers. If that is too much for low-end targets: fewer variants for long stingers,
  24 kHz for more sounds, or lazy rendering of boss/victory material when the core opens.
* `DynamicsCompressorNode` is not a true look-ahead limiter; the final tanh shaper guarantees the ceiling but colours
  peaks under heavy load. An AudioWorklet limiter would be cleaner.
* Pair (fusion fallback) sounds render on first use (≈ 30–60 ms); the director layers the two element sounds until then.
* Positional audio is 2-D (XZ plane, yaw only); height is ignored by design (top-down camera).
* Music scheduler allocates small arrays per step (chord voicings) on its 25 ms timer; frame-path code does not allocate.
