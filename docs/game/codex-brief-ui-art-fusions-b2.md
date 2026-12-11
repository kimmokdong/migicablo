# Goal
Paint icons for fused spells of ARCANE ASCENSION so that each one clearly shows what its spell does in play. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Rule for this icon set (user feedback): an icon is good when THE SPELL'S EFFECT OR DISTINGUISHING FEATURE IS CLEARLY VISIBLE in it — a player who has seen the spell in play must recognise it. Do not paint a generic glowing blob of the element, and do not paint a pun or metaphor on the name. Each entry below says what the spell does in the game; paint THAT, clearly and boldly, with few elements.
These are FUSED spells: each combines two elements, and both element colours must be visible in the one scene.
Painting style: as the accepted set — open captures/ui_icon_all_sheet_v3.png (the whole current set in its frames) and, for rendering quality, tools/ui/raw/final/icons7/spell_galeBlades.png, tools/ui/raw/final/icons7/spell_plagueFlood.png, tools/ui/raw/final/icons5/spell_magmaEruption.png: rich hand-painted fantasy game icon, dramatic rim light, saturated element colours, concrete readable forms, readable at 48 px, bright enough not to vanish on a dark HUD. The game is seen from above at an angle, so a small piece of ground under the effect is welcome where it helps.
Element colours: fire #FF5A1F / #FFB84A; water #4FC3F7 / #0E3A5C; ice #BEEBFF / #6FC8FF; lightning #E9E4FF / #7C6CFF; poison #9BE84A / #C9FF7A; wind #8FE8CF / #D8FFF2; earth #C9A26B / #8A6A3E; light #FFE9A8 / #FFC94A; dark #8A5CF0 / #150B2E; gravity #C06BFF / #FF7AE0.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. Subjects should span about 80–88 % of the diamond along their long axis.

# Files to touch
Create exactly these files in tools/ui/raw/final/icons9/, nothing else:
- spell_toxicRadiance.png — poison + light. In play: pulses of light and of poison spread outward from the caster in turns; the light irradiates enemies and the poison then stacks faster on them. Paint: concentric rings expanding from a small bright core, ALTERNATING gold light rings and green poison rings, like ripples.
- spell_plagueThralls.png — poison + dark. In play: cursed enemies that die rise again as plague thralls that fight for the player. Paint: a hunched undead thrall figure rising out of the ground, dark violet body with glowing green plague veins and eyes, one arm reaching up, green mist around its feet. No skull face — a hooded or featureless head.
- spell_toxicCondensate.png — poison + gravity. In play: a core opens that sucks in enemies and poison clouds, condenses all the poison, then fires it at another group. Paint: a dense dark-green sphere wrapped in a violet gravity ring, with streams of green poison mist spiralling INTO it from all around.
- spell_duneWake.png — wind + earth. In play: sand dunes rise along the path the caster has walked, and every dune fires gusts of wind. Paint: a curved line of three crescent sand dunes on the ground, each dune throwing a mint-white gust of wind and sand off its crest in the same direction.
- spell_mirage.png — wind + light. In play: shimmering decoy copies of the caster are placed; enemies attack them, and a decoy flashes and blinds when it is hit or vanishes. Paint: three identical translucent golden-white silhouettes of a robed mage standing side by side, wavering like heat haze with mint wind wisps, the middle one bursting into a bright flash.
- spell_wailingGale.png — wind + dark. In play: a wailing wind is blown forward that terrifies enemies so they flee. Paint: a cone of dark violet wind blowing from lower left to upper right, with three ghostly screaming faces stretched in the wind streaks (wraith-like, hollow eyes and mouths, not skulls), small enemy shapes running away at the far end.
- spell_vacuumCorridor.png — wind + gravity. In play: a straight vacuum corridor opens, pulls enemies from both sides into one line, then a sonic blast sweeps along it. Paint: a straight tunnel-like corridor from lower left to upper right drawn as two parallel violet lines, mint wind streaks being sucked INWARD from both sides toward its axis, a bright shock ring travelling along it.
- spell_sanctuaryMonolith.png — earth + light. In play: a stone monolith is raised that spreads a sanctuary: inside it the player heals, takes less damage, and enemy bullets vanish. Paint: a tall carved stone monolith with glowing golden runes standing on the ground, a soft golden dome of light around it and a golden ring on the ground.
- spell_graveGrasp.png — earth + dark. In play: hands rise out of the ground, seize enemies, curse them, and drag them down. Paint: three large stone-and-earth hands with violet glowing cracks bursting up out of cracked ground, the middle one closed around a small enemy shape, pulling it down.
- spell_thunderRavens.png — lightning + dark (REDO: the previous version was too dark to read). In play: a flock of storm ravens swoops on enemies; the third peck on the same enemy calls down a thunderbolt. Paint: three ravens diving toward the lower right in formation, their BODIES CLEARLY VISIBLE — dark indigo feathers with a bright violet-white rim light along every wing and beak, glowing eyes, lightning crackling between their wings — and one bright thunderbolt striking the ground where the lead raven lands. The raven silhouettes must be instantly recognisable as birds at small size.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: each icon clearly shows the described effect of its spell; painting quality matches the reference icons; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside icons9/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110. Do NOT mask or crop the painting to pass the check — if a subject is too big, regenerate it smaller.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
