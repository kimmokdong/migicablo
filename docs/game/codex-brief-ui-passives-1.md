# Goal
Paint icons for the passive upgrades ("각인", engravings) of ARCANE ASCENSION so that each one clearly shows what the upgrade does. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Rule for this icon set (user feedback): an icon is good when THE EFFECT IS CLEARLY VISIBLE in it. Do not paint a generic glowing blob and do not paint a pun on the name. Each entry below says what the upgrade does in the game; paint THAT, clearly and boldly, with few elements.
These are passive upgrades, not spells: paint each as a crafted OBJECT or SIGIL (a relic-like thing the mage carries or an engraved seal), not as a spell being cast, so that on a level-up card they are told apart from spells at a glance. Use pale violet-white, gold and steel as the base colours with one accent colour per icon.
Painting style: as the accepted spell icons — open captures/ui_icon_all65_sheet.png (the whole current set in its frames) and, for rendering quality, tools/ui/raw/final/icons7/spell_galeBlades.png and tools/ui/raw/final/icons5/spell_magmaEruption.png: rich hand-painted fantasy game icon, dramatic rim light, saturated colours, concrete readable forms, readable at 48 px, bright enough not to vanish on a dark HUD.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. Subjects should span about 80–88 % of the diamond along their long axis.

# Files to touch
Create exactly these files in tools/ui/raw/final/icons10/, nothing else:
- passive_arcaneHaste.png — "마력 가속": all spell cooldowns get shorter. Paint: an ornate hourglass whose glowing violet sand pours fast, with speed streaks sweeping around it.
- passive_expansion.png — "확장 술식": spell areas get bigger. Paint: a glowing magic circle on the ground seen at an angle, with two larger rings expanding outward from it and four small arrowheads pointing outward.
- passive_persistence.png — "지속의 인장": spells and status effects last longer. Paint: a round engraved seal (a wax-seal-like medallion) encircled by an unbroken ring of slow-burning ember light — an endless loop.
- passive_multicast.png — "분열 술식": projectiles fly faster. Paint: three arrowhead-shaped bolts of pale violet magic flying in a tight row to the upper right with long speed trails.
- passive_amplifier.png — "원소 증폭": all damage is increased. Paint: a faceted focusing crystal on a small gold mount; a thin beam enters it from the left and leaves it on the right as a much thicker, brighter beam.
- passive_resonantChain.png — "연쇄 공명": chain effects jump to one more target. Paint: four small glowing orbs in a zig-zag, joined one to the next by bright lightning arcs, the last link drawn in gold as the extra one.
- passive_reactionCatalyst.png — "반응 촉매": element reactions and status effects are stronger. Paint: an alchemical flask in which an orange fire liquid and a blue frost liquid swirl together and spark violently at the neck.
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
