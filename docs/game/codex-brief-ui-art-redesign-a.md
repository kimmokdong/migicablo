# Goal
Redraw spell icons for ARCANE ASCENSION so that every icon has its OWN SHAPE AND IDEA. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). The current icon set was rejected by the user: the icons look like the same glowing blob recoloured (waves, swirls and rings repeated). Open captures/ui_icon_all_sheet.png — the lower half shows the current icons as black-and-white silhouettes; almost all are the same round blob. The new icons must fix exactly that.
Keep the PAINTING STYLE of the accepted set (open tools/ui/raw/final/icons2/spell_thermalShock.png and tools/ui/raw/final/icons3/spell_tectonicShift.png for rendering quality: rich hand-painted fantasy game icon, dramatic rim light, saturated element colours) but change the DESIGN approach:
- Each icon below has an assigned subject and silhouette. Follow it. Prefer a concrete, readable THING (an object, a structure, a hand, a creature, a clear geometric emblem) over an abstract cloud of energy.
- Judge every icon as a black silhouette: it must be recognisable and different from all the others listed here (tall and narrow, wide and flat, forked, ring, fan, figure, vessel, star, etc.). No generic round blob with wisps.
- One clear idea per icon, bold shapes, few elements, readable at 48 px. Bright enough that the subject does not vanish on a dark HUD.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. The diamond is widest through the centre, so tall narrow shapes and wide flat shapes both fit if they pass through the centre; subjects should span about 80–88 % of the diamond along their long axis.

# Files to touch
Create exactly these files in tools/ui/raw/final/icons5/, nothing else:
- spell_hellfire.png — VERTICAL COLUMN: a roaring pillar of dark crimson and gold flame erupting straight up out of a cracked, glowing crater ring on the ground. Tall narrow silhouette with a flat base. #FFB84A, #FF5A1F, #8A1206.
- spell_greatTsunami.png — TOWERING WALL: a colossal wave seen from the front as a tall wall of water about to crash, with a tiny broken stone arch at its foot for scale. Tall wide block with a curling crest on top. #4FC3F7, #D8F6FF foam, #0E3A5C.
- spell_glacierLances.png — IMPALED BLOCK: a jagged block of blue ice pierced straight through by one great ice lance, the block cracking apart with shards flying. Cross-shaped silhouette (block + long spear). #BEEBFF, #6FC8FF, #1C4F7A.
- spell_arcLash.png — FIST AND WHIP: an armoured gauntlet fist at the bottom gripping a whip made of violet-white lightning that cracks upward in one bold S-curve ending in a forked tip. #E9E4FF, #7C6CFF, #2A1F7A; gauntlet dark steel.
- spell_plagueSpores.png — SEED HEAD: a single tall toxic dandelion-like spore head on a thin stem, a round puff of glowing green spores with several drifting away to one side. Lollipop silhouette (ball on a stem). #9BE84A, #C9FF7A, #1F3B12.
- spell_galeBlades.png — THREE CLAW SLASHES: three curved mint-white wind blades side by side like three parallel claw marks slashing downward, sharp at both ends. No ring, no spiral. #8FE8CF, #D8FFF2, #1D5A4C.
- spell_eyeOfStorm.png — AN EYE: a great almond-shaped eye formed by storm clouds, the iris a calm clear disc with a tiny bright centre, cloud lashes swept back by wind. Wide flat almond silhouette. #8FE8CF, #D8FFF2, storm grey-teal #1D5A4C.
- spell_tectonicShift.png — SPLIT DISC, seen from directly above: a round slab of stone ground broken in two by a wide zigzag fissure glowing molten amber, the two halves shifted apart. Circle cut by a lightning-shaped gap. Stone #C9A26B / #8A6A3E, glow #FFB84A.
- spell_sanctumPrisms.png — FAN OF RAYS: a small faceted golden prism at the bottom centre throwing five straight beams upward in a wide fan, like a peacock tail or a rising sun. Fan / shell silhouette. #FFE9A8, #FFF6DC, #FFC94A.
- spell_gravityWell.png — FUNNEL OF SPACE: a flat violet grid sheet (spacetime) seen from the side, dipping down in the middle into a deep narrow funnel with a small heavy dark orb at the bottom and a few pebbles sliding in. T-shaped / trumpet silhouette made of glowing grid lines. #C06BFF, #FF7AE0, #150B2E.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: each icon shows the assigned subject and silhouette; as black silhouettes no two icons of this batch look alike; painting quality matches the reference icons; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside icons5/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110. Do NOT mask or crop the painting to pass the check — if a subject is too big, regenerate it smaller.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
