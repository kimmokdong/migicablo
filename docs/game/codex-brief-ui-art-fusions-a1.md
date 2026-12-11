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
Create exactly these files in tools/ui/raw/final/icons8/, nothing else:
- spell_plasmaOrb.png — fire + lightning. In play: a plasma ball is shot out and RICOCHETS between enemies and walls, getting hotter with every bounce, then overloads and explodes. Paint: a white-hot orange-violet plasma sphere crackling with lightning, with its zig-zag bounce path behind it drawn as a bright angular trail with two sharp corners where it hit.
- spell_steamGeyser.png — fire + water. In play: glowing rune traps are planted on the ground; when an enemy steps on one, a column of scalding steam erupts and throws it up. Paint: a round glowing rune on stone ground with a tall white-hot steam geyser bursting out of it, water droplets and an orange glow at the base.
- spell_meteorFall.png — fire + gravity. In play: enemies are dragged to a point by a gravity lens, then a meteor crashes down on them and leaves a burning crater. Paint: a flaming meteor streaking steeply down toward a violet ring of bent gravity on the ground with small rocks being sucked toward its centre.
- spell_solarFocus.png — fire + light. In play: four mirrors in the sky focus sunlight onto one point on the ground, which follows the cursor and burns whatever stays in it. Paint: four small golden mirrors arranged above, each sending a beam down, all four beams meeting at one blinding white-orange burning spot on the ground with smoke rising.
- spell_blackFlame.png — fire + dark. In play: a cursed black fire that never goes out; when a burning enemy dies the flame JUMPS to two neighbours and grows stronger. Paint: a black flame with a violet-white edge and an ember-orange heart burning on a small dark rock, with two tongues of the same black fire leaping away from it to the left and right toward two other rocks.
- spell_blazingBile.png — fire + poison. In play: a cone of flammable green bile is sprayed forward while held; soaked enemies explode one after another a moment later. Paint: a wide fan-shaped spray of thick glowing green liquid shooting from the lower left to the upper right, its far end already igniting into a chain of orange fire bursts.
- spell_abyssGate.png — water + dark. In play: a whirlpool gate opens on the ground, sucks enemies in and throws them out of a second gate into danger. Paint: two dark swirling water whirlpools with violet rims lying on the ground, one in front and one behind, joined by a faint violet arc, a small dark enemy shape sinking into the front one and one popping out of the back one.
- spell_crystalConductor.png — ice + lightning. In play: rapid ice crystal shots plant crystal pylons where they stop, and the pylons link to each other with electric fences. Paint: three tall ice-crystal pylons standing in a triangle on the ground, joined by crackling violet-white lightning fences between their tips.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: each icon clearly shows the described effect of its spell; painting quality matches the reference icons; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside icons8/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110. Do NOT mask or crop the painting to pass the check — if a subject is too big, regenerate it smaller.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
