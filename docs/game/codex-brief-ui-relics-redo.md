# Goal
Paint icons for the relics ("유물") of ARCANE ASCENSION so that each one clearly shows what the relic does. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Rule for this icon set (user feedback): an icon is good when THE EFFECT IS CLEARLY VISIBLE in it. Do not paint a generic glowing blob and do not paint a pun on the name. Each entry below says what the relic does in the game; paint THAT, clearly and boldly, with few elements.
These are relics — ancient treasures the mage finds in chests: paint each as ONE precious OBJECT (gold, steel, gems, old stone), not as a spell being cast, so that they are told apart from spells at a glance. Entries marked CURSED are powerful but corrupt: dark metal with a violet-magenta (#C04CFF) glow and a sinister feel (still no skulls).
Painting style: as the accepted spell icons — open captures/ui_icon_all65_sheet.png (the whole current set in its frames) and, for rendering quality, tools/ui/raw/final/icons7/spell_galeBlades.png and tools/ui/raw/final/icons5/spell_magmaEruption.png: rich hand-painted fantasy game icon, dramatic rim light, saturated colours, concrete readable forms, readable at 48 px, bright enough not to vanish on a dark HUD.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. Subjects should span about 80–88 % of the diamond along their long axis.
Already accepted icons of this set — match them: tools/ui/raw/final/icons10/relic_fusionConvergence.png, relic_wayfarerCompass.png, relic_riftHourglass.png (same rendering quality and object-on-dark-background treatment).

# Files to touch
Create exactly these files in tools/ui/raw/final/icons10/, nothing else:
- relic_quickeningSand.png — "가속의 모래": shorter cooldowns and faster projectiles. REDO: the first version was a thin small vial that could not be read at 64 px. Paint a LARGE, chunky winged hourglass tilted forward as if rushing to the right, bright gold sand streaming fast through it, with three bold speed streaks behind it. The object must fill the frame as much as the accepted icons do.
- relic_hollowScepter.png — CURSED, "공허의 홀": cooldowns greatly reduced and one more projectile. REDO: the first version was a thin dark stick that vanished in the frame. Paint the HEAD of the sceptre large and close (only a short piece of the shaft visible, diagonal): a thick ring of dark metal with bright magenta edges and a swirling black-violet void inside it, and TWO bright violet-white bolts flying out of the ring side by side to the upper right. Brighter rim light than before so it reads on a dark background.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: each icon clearly shows the described effect; painting quality matches the reference icons; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside icons10/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110. Do NOT mask or crop the painting to pass the check — if a subject is too big, regenerate it smaller.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
