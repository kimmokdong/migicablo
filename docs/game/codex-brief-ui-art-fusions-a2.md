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
- spell_stasisHex.png — ice + dark. In play: time stops for the enemies in an area; the damage they take while frozen is stored and released all at once when the stasis ends. Paint: a translucent dome of pale ice-violet glass over a patch of ground with two small enemy shapes frozen mid-step inside, cracks of stored energy glowing violet across the dome, tiny shards hanging motionless in the air.
- spell_auroraVeil.png — ice + light. In play: a curtain of aurora light is raised in front of the caster; it throws enemy projectiles back as shards of ice-light and freezes enemies that cross it. Paint: a curved hanging curtain of shimmering aurora (pale blue, mint and gold bands) standing on the ground like a wall, with two small projectiles bouncing off its front as bright ice shards.
- spell_thunderDiscs.png — lightning + wind. In play: three spinning storm discs are thrown in a fan, fly out, come back like boomerangs, and lightning arcs between them. Paint: three flat spinning mint-white wind discs in a fan formation with curved motion trails, connected to each other by violet-white lightning arcs.
- spell_flashRail.png — lightning + light. In play: after a short charge, a rail of light pierces everything in a straight line in an instant, and lightning forks out sideways from every enemy it pierced. Paint: one perfectly straight thick lance of golden-white light running from lower left to upper right, with short violet lightning forks branching off perpendicular to it at three points along its length.
- spell_thunderRavens.png — lightning + dark. In play: a flock of storm ravens is released; they swoop on cursed enemies, and the third peck on the same enemy calls down a thunderbolt. Paint: three black ravens with violet lightning crackling along their wings diving in formation toward the lower right, a bright bolt striking down where the lead raven lands.
- spell_fungalColony.png — poison + earth. In play: poison mushrooms are planted and spread by themselves; they puff poison spores at enemies that come near. Paint: a cluster of three fat toxic mushrooms of different heights growing out of cracked earth, the tallest puffing a cloud of glowing green spores, tiny new mushrooms sprouting at the edge.
- spell_sinkhole.png — earth + gravity. In play: the ground caves in and a pack of enemies drops into the pit; they are thrown back out at the rim a moment later and the ground slams shut. Paint, seen from above at an angle: a round hole in stone paving with broken slabs tilting and sliding into it, a violet gravity glow deep inside, two small enemy shapes tumbling in.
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
