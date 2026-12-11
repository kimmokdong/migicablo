# Goal
Paint icons for the relics ("유물") of ARCANE ASCENSION so that each one clearly shows what the relic does. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Rule for this icon set (user feedback): an icon is good when THE EFFECT IS CLEARLY VISIBLE in it. Do not paint a generic glowing blob and do not paint a pun on the name. Each entry below says what the relic does in the game; paint THAT, clearly and boldly, with few elements.
These are relics — ancient treasures the mage finds in chests: paint each as ONE precious OBJECT (gold, steel, gems, old stone), not as a spell being cast, so that they are told apart from spells at a glance. Entries marked CURSED are powerful but corrupt: dark metal with a violet-magenta (#C04CFF) glow and a sinister feel (still no skulls).
Painting style: as the accepted spell icons — open captures/ui_icon_all65_sheet.png (the whole current set in its frames) and, for rendering quality, tools/ui/raw/final/icons7/spell_galeBlades.png and tools/ui/raw/final/icons5/spell_magmaEruption.png: rich hand-painted fantasy game icon, dramatic rim light, saturated colours, concrete readable forms, readable at 48 px, bright enough not to vanish on a dark HUD.
Technical rules for every icon: 512 × 512 PNG, opaque. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text, letters or skulls.
The icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a small margin; the four corner regions of the canvas stay empty background. Subjects should span about 80–88 % of the diamond along their long axis.
Already accepted icons of this set — match them: tools/ui/raw/final/icons10/passive_arcaneHaste.png, passive_amplifier.png, passive_reactionCatalyst.png (same rendering quality and object-on-dark-background treatment).

# Files to touch
Create exactly these files in tools/ui/raw/final/icons10/, nothing else:
- relic_fourthCard.png — "네 번째 카드": every choice offers one more card. Paint: four ornate cards fanned out, the fourth one on the right glowing gold.
- relic_emberHeart.png — "불꽃의 심장": fire damage is higher and burning spreads when an enemy dies. Paint: a heart-shaped ember crystal burning from inside, with two small flames leaping off it to the sides.
- relic_stormEye.png — "폭풍의 눈": every chain jumps two more times. Paint: an eye-shaped storm gem in a silver setting with five lightning arcs branching out of it in different directions.
- relic_frostCrown.png — "서리 왕관": enemies freeze sooner. Paint: a crown made of sharp ice crystals with frost mist falling from it.
- relic_voidChalice.png — "공허의 성배": part of spell damage is absorbed as life. Paint: a dark chalice filled with glowing crimson liquid, three wisps of red light flowing down into it from above.
- relic_dashBoots.png — "질주의 장화": shorter dash cooldown, and dashing leaves a ring of fire. Paint: one sturdy boot in mid-stride with a ring of fire around its sole and speed streaks behind.
- relic_balanceScales.png — "균형의 저울": more damage, less maximum life. Paint: golden scales, the lower heavy pan holding a blade, the higher light pan holding a small red heart.
- relic_glassCannon.png — "유리 대포": much more damage, much less life. Paint: a small cannon made of clear cracked glass with a blinding charged core inside the barrel.
- relic_pilgrimLantern.png — "순례자의 등불": pickups are drawn in from farther away and give more experience. Paint: a hanging brass lantern with a warm light, small cyan gems drifting toward it.
- relic_catalystShard.png — "촉매 결정": grants a catalyst and elites drop more of them. Paint: a cluster of teal-gold catalyst crystals with a bright spark at the tip of the tallest.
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
