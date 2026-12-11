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
- spell_frozenTide.png — water + ice. In play: a wave is pushed forward and the ground it passes over turns into a slippery ice sheet; enemies on it slide and crash into each other. Paint: a low rolling water wave travelling to the upper right, and behind it a long glossy pale-blue ice sheet on the ground with two small enemy shapes skidding across it.
- spell_waterspout.png — water + wind. In play: a tall spinning column of water rises at the cursor and holds enemies up in the air, then slams them down. Paint: a tall twisting waterspout (blue water wound with mint wind streaks) standing on wet ground, two small enemy shapes caught high inside it.
- spell_mudGolem.png — water + earth. In play: a mud golem is raised that draws the enemies' attacks onto itself and slams the ground. Paint: a broad heavy golem made of wet brown mud and stones, dripping, standing guard with both fists raised to slam, puddle at its feet, friendly warm-blue eyes.
- spell_rainbowLens.png — water + light. In play: while held, a floating water lens in front of the caster sweeps a FAN of rainbow rays; enemies hit by several rays are dazzled. Paint: a round floating lens of clear water on the left with one white-gold beam entering it and a wide fan of five distinct coloured rays leaving it to the right.
- spell_tidalLock.png — water + gravity. In play: a tide is raised around a point: the flood pulls enemies in, the ebb pushes them out, and a wave crest crashes each time it turns. Paint, seen from above at an angle: a violet moon-like gravity orb hovering over a ring of water that bulges up toward it on one side, with a clear circular wave crest rolling around it.
- spell_rimeSkimmer.png — ice + poison. In play: an ice skimmer zig-zags between enemies, leaving a trail of frost and poison. Paint: a sleek pale-blue ice shard glider with a green venom-coated edge, with its sharp ZIG-ZAG trail behind it on the ground, the trail half white frost and half glowing green.
- spell_cometOrbit.png — ice + gravity. In play: an ice comet circles the caster on an elliptical orbit; it strikes when it passes close and sends a pulling pulse at its far point. Paint: a bright ice comet with a long pale-blue tail travelling along a clearly drawn violet ELLIPSE orbit line, a small glowing point at one focus of the ellipse.
- spell_toxicCurrent.png — lightning + poison. In play: lightning strikes a poisoned enemy and chains ONLY between poisoned enemies, turning their poison into damage. Paint: three green poison clouds / poisoned blobs in a row, linked one to the next by a jagged violet-white lightning bolt that turns green where it touches them.
- spell_telluricSurge.png — lightning + earth. In play: lightning runs ALONG THE GROUND, forking as it goes, and leaves electrified cracks. Paint, seen from above at an angle: brown stone ground split by a branching crack that runs from lower left to upper right and forks in two, the crack filled with violet-white lightning and sparks.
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
