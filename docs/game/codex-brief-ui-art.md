# Goal
Produce the first production batch of UI images for the game ARCANE ASCENSION in the direction the user chose: "A frames + B icons" (thin gold filigree frames, rich high-detail painted icons). Image generation only — no game source changes.

# Context
Project root: the repository root. The UI is DOM/CSS on dark violet-black plates (#08060D / #120D1B / #1C1426); spell slots are DIAMONDS (square rotated 45°). Accepted style references — open and study them first, the new images must look like they belong to the same set:
- Frames ("A · Filigree"): tools/ui/raw/cand/A/slot_frame.png and tools/ui/raw/cand/A/card_frame.png — hairline gold filigree (#D4B06A, highlights #F6E3A8, shadows #6B5128), restrained, small pointed diamond finials, lots of empty space, on PURE FLAT BLACK.
- Icons ("B · Jeweled relic" painting style): tools/ui/raw/cand/B/icon_fire.png, icon_ice.png, icon_lightning.png — rich, high-detail painted spell illustrations with dramatic rim light and depth, saturated element colours, subject large (central ~60 % of the canvas) on a dark violet-black radial background (#1C1426 centre → #08060D edge, corner pixels ≈ #08060D), no border, no text.
Rules: frames / ornaments are painted on PURE FLAT BLACK #000000 (no haze, vignette, texture, checkerboard; alpha is extracted afterwards — do not deliver transparent files). No text, letters or numbers anywhere. Icons must read at 48 px inside a diamond crop: one bold silhouette, important content inside the central diamond (keep the four canvas corners free of subject).

# Files to touch
Create exactly these 12 files, nothing else (all PNG, opaque, exact sizes; resample with a high-quality filter if needed):
Icons, 512 × 512, style B, into tools/ui/raw/final/icons/:
- spell_tidalWave.png — a tall wall of water sweeping forward like a breaking tidal wave, curling foam crest, low three-quarter view. #4FC3F7 body, #D8F6FF foam, #0B4A6B shadows.
- spell_miasma.png — a winding trail of thick toxic mist along a curved path with bubbling wisps rising. #9BE23C, #D9F25A highlights, #2F4A12 shadows. No skulls.
- spell_galeBlades.png — four curved crescent wind blades whirling in a ring around an empty centre, motion streaks. #D8FFF2 pale mint-white, #8FE8CF, #2F6B5C shadows.
- spell_stoneSpires.png — a cluster of sharp rock spires erupting from cracked ground, the centre spire tallest, flying stones and dust. #C98B4B, #E6C27A lit edges, #3A2716 shadows.
- spell_prismRay.png — a brilliant beam of light passing through a small faceted crystal prism and continuing as an intense ray with thin refracted side rays. #FFF3B0, #FFD35A, #8A6A1C shadows.
- spell_umbralField.png — a circular pool of darkness on the ground seen from a high three-quarter angle, violet rim glow, thin wisps of life energy drawn upward out of it. #9D4EDD rim and wisps, #1A0B2E / #0A0414 inside. No skulls.
- spell_gravityWell.png — a small black singularity sphere with a bright magenta accretion ring, debris and light streaks spiralling inward. #FF7AE0, #2B1B6B, #120A33.
Ornaments, style A, on pure black, into tools/ui/raw/final/:
- slot_frame.png — 512 × 512 — the same diamond frame design as cand/A/slot_frame.png but with the main band about TWICE as thick (it must stay visible when the frame is displayed at 69 px), keeping the fine inner hairline and the four small pointed finials; interior empty black; ~12 px margin; symmetric on both axes.
- corner_ornament.png — 512 × 512 — a top-left panel corner: two hairline gold lines along the top and left edges meeting in a small pointed diamond motif with a few restrained curls, occupying only the top / left ~35 % of the canvas, the rest empty.
- portrait_frame.png — 512 × 512 — a circular ring frame for a character portrait: thin gold ring (outer diameter ~480 px, band ~14 px with an inner hairline), four small pointed diamond finials at top / bottom / left / right, interior empty black, symmetric.
- divider.png — 1024 × 96 — a horizontal divider: hairline gold line fading to nothing at both ends, a small faceted gold diamond in the exact centre flanked by two tiny pointed flourishes; vertically centred, symmetric.
Texture into tools/ui/raw/final/:
- plate_texture.png — 512 × 512 — SEAMLESS tileable very dark violet-black texture (#120D1B to #08060D): subtle polished obsidian / aged vellum grain with extremely faint lighter veins, very low contrast, no symbols, no vignette; left/right and top/bottom edges must match.

# Done criteria
- AC-01: all 12 files exist at the exact paths with the exact pixel sizes.
- AC-02: the four ornaments have pure black background and empty areas (within 6/255 of #000000), thin gold linework only, symmetric as specified.
- AC-03: the seven icons match the painting style, lighting, background and subject scale of the three cand/B reference icons, each in its element colours, with no text, border, frame or skulls.
- AC-04: plate_texture tiles without visible seams and its brightest pixel is below ~45/255.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/cand/ or tools/ui/raw/*.png.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file and report decoded width × height; for ornaments report the four corner pixels; for icons report the bounding box of the bright subject.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
