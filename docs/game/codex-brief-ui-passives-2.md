# Goal
Paint icons for the passive upgrades ("각인", engravings) of ARCANE ASCENSION so that each one clearly shows what the upgrade does. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Rule for this icon set (user feedback): an icon is good when THE EFFECT IS CLEARLY VISIBLE in it. Do not paint a generic glowing blob and do not paint a pun on the name. Each entry below says what the upgrade does in the game; paint THAT, clearly and boldly, with few elements.
These are passive upgrades, not spells: paint each as a crafted OBJECT or SIGIL (a relic-like thing the mage carries or an engraved seal), not as a spell being cast, so that on a level-up card they are told apart from spells at a glance. Use pale violet-white, gold and steel as the base colours with one accent colour per icon.
Painting style: as the accepted spell icons — open captures/ui_icon_all65_sheet.png (the whole current set in its frames) and, for rendering quality, tools/ui/raw/final/icons7/spell_galeBlades.png and tools/ui/raw/final/icons5/spell_magmaEruption.png: rich hand-painted fantasy game icon, dramatic rim light, saturated colours, concrete readable forms, readable at 48 px, bright enough not to vanish on a dark HUD.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. Subjects should span about 80–88 % of the diamond along their long axis.
Already accepted icons of this set — match them: tools/ui/raw/final/icons10/passive_arcaneHaste.png, passive_amplifier.png, passive_reactionCatalyst.png.

# Files to touch
Create exactly these files in tools/ui/raw/final/icons10/, nothing else:
- passive_swiftstep.png — "질풍 걸음": faster movement and a shorter dash cooldown. Paint: a winged boot with a mint wind trail streaming behind it.
- passive_ward.png — "수호 결계": damage taken is reduced. Paint: a glowing hexagonal barrier plate of pale blue light with gold edges, a red dart shattering against it.
- passive_lodestone.png — "흡인석": pickups are drawn in from farther away and give more experience. Paint: a dark magnetic stone bound with gold bands, pulling four small cyan gems toward it along curved lines.
- passive_vitality.png — "생명의 샘": more maximum life and regeneration. Paint: a faceted crimson heart gem rising out of a small round spring of glowing water with a green sprout.
- passive_deadeye.png — "치명 각인": higher critical chance and critical damage. Paint: an engraved target-reticle sigil with an arrowhead driven into its exact centre and a bright crack-burst there.
- passive_manaFlow.png — "마력 순환": more maximum mana and faster mana recovery. Paint: a blue mana orb with two bright streams circulating around it in a closed loop.
- passive_autoCast.png — "자동 술식": one more spell slot casts by itself. Paint: a diamond-shaped spell socket glowing on its own inside a turning gold clockwork ring with gear teeth.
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
