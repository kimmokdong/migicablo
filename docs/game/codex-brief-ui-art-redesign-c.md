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
Create exactly these files in tools/ui/raw/final/icons6/, nothing else (three icons from the previous batch that were too thin or unclear; open the earlier attempts in tools/ui/raw/final/icons5/ with the same file names to see what to avoid):
- spell_greatTsunami.png — WIDE WALL OF WATER: a broad wall of sea water spanning the full width of the diamond, its whole top edge curling forward in a row of four or five foaming claw-like crests, and a small stone lighthouse standing in front at the centre, dwarfed by it. Wide scalloped-top silhouette, clearly a giant wave about to fall (the earlier attempt looked like a tall capsule of water — do not repeat that). #4FC3F7, #D8F6FF foam, #0E3A5C.
- spell_emSingularity.png — CHAINED CORE: a black sphere with a bright magenta rim in the centre, with four THICK crackling lightning chains pulled taut to four large glowing violet orbs placed halfway out toward the diamond's up / down / left / right points. Bold four-pointed shape: the chains must be as thick as a finger and the orbs about one fifth of the core's size or larger; nothing may be a hairline (the earlier attempt was far too thin and vanished at small size). Reach only about 80 % of the way to the diamond points. #FF7AE0 rim, chains #E9E4FF / #7C6CFF, orbs #7C6CFF, #2B1B6B.
- spell_eventHorizon.png — TEAR IN SPACE: a tall vertical lens-shaped slit of absolute black, WIDE enough to read (about one quarter as wide as it is tall), with a thick brilliant violet-white glowing edge, pointed at top and bottom; on both sides, several bright streaks of light and small rock fragments are being stretched into long tapering lines toward it. Bold and bright — it must read at 48 px (the earlier attempt was a hairline). #E9E4FF, #C06BFF, #8A5CF0, #150B2E.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: each icon shows the assigned subject and silhouette; as black silhouettes no two icons of this batch look alike; painting quality matches the reference icons; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside icons6/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110. Do NOT mask or crop the painting to pass the check — if a subject is too big, regenerate it smaller.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
