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
- spell_stormDeluge.png — THUNDERCLOUD: a heavy dark storm cloud at the top with dense slanting rain below it and one bright forked lightning bolt striking down through the rain to a splash. Cloud-on-top silhouette (wide top, streaks below). Rain #4FC3F7 / #D8F6FF, bolt #E9E4FF / #7C6CFF, cloud #23324A.
- spell_emSingularity.png — TETHER WEB: a small black core in the centre chained by four taut lightning tethers to four small glowing orbs at the diamond's up / down / left / right, the tethers pulling them inward. Four-pointed star / X-web silhouette. #FF7AE0 rim on the core, tethers #E9E4FF / #7C6CFF, #2B1B6B.
- spell_whiteout.png — SNOWFLAKE: one large six-armed crystalline snowflake, its right side breaking up into streaks of wind-driven snow. Six-pointed star silhouette. Ice #BEEBFF / #6FC8FF, wind streaks #D8FFF2 / #8FE8CF.
- spell_plagueFlood.png — OVERFLOWING URN: a cracked ancient stone urn tipped slightly, toxic water pouring over its rim and spreading into a pool at its foot, green bubbles rising. Vessel silhouette. Water #4FC3F7 / #0E3A5C, poison #9BE84A / #C9FF7A, stone #8A8296.
- spell_magmaEruption.png — VOLCANO: a small steep volcanic cone of dark basalt with glowing lava running down its flanks and three lava bombs arcing out of the crater with short trails. Triangle mountain silhouette with a plume. Lava #FF5A1F / #FFB84A, rock #3A2A1E / #8A6A3E.
- spell_crystalGlacier.png — CROWN OF ICE: a wide low wall of faceted ice crystals rising from a stone base in a gentle arc, tallest crystal in the middle, like a crown seen from the front. Wide crown silhouette. Ice #BEEBFF / #6FC8FF, stone #C9A26B / #8A6A3E.
- spell_artificialSun.png — ARMILLARY SPHERE: a brass armillary sphere on a short stand — three crossing metal rings — with a small radiant golden sun caged in the middle and two tiny dark planets riding on the rings. Clearly a crafted instrument. Sun #FFE9A8 / #FFC94A, rings brass with violet #C06BFF glow.
- spell_eventHorizon.png — TEAR IN SPACE: a tall thin vertical slit of absolute black with a razor-thin violet-white edge, pointed at top and bottom, and bright streaks of light being stretched into long thin lines toward it from both sides. Vertical spindle silhouette with horizontal streaks. #E9E4FF, #C06BFF, #8A5CF0, #150B2E. Bright enough to read at small size.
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
