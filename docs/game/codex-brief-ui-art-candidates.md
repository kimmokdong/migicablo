# Goal
Generate three clearly different STYLE CANDIDATES for the UI art of the game ARCANE ASCENSION, so the user can pick one direction before any batch is produced. Image generation only — no game source changes.

# Context
Project root: the repository root. The game is a top-down 3D magic roguelite set in floating dusk ruins; the UI is DOM/CSS on dark violet-black plates (#08060D / #120D1B / #1C1426). Spell slots are DIAMONDS (a square rotated 45°); level-up cards are tall portrait panels. Each candidate consists of the same five pieces so they can be compared side by side:
- `slot_frame.png` 512 × 512 — an empty diamond-shaped frame (points up/down/left/right, ~12 px margin), interior empty.
- `card_frame.png` 512 × 832 — an empty tall portrait card border frame (ornament at corners and top centre), interior empty.
- `icon_fire.png` 512 × 512 — spell icon: a blazing fireball (#FFB84A core, #FF5A1F flames).
- `icon_ice.png` 512 × 512 — spell icon: three sharp ice lances flying diagonally (#BEEBFF, #6FC8FF).
- `icon_lightning.png` 512 × 512 — spell icon: a forked lightning bolt jumping between three points (#E9E4FF, #7C6CFF).
Rules for every candidate: frames are painted on PURE FLAT BLACK (#000000) background and interior (no haze, vignette, texture or checkerboard; they will be screen-blended). Icons: the subject is LARGE AND BOLD, filling the central 60 % of the canvas, readable at 48 px, on a dark violet-black radial background (#1C1426 centre → #08060D edge). No text, letters or numbers anywhere. Within one candidate the three icons must look like one set. The three candidates must look clearly different from each other.

Candidate A — "Filigree" (thin gold linework): frames made of hairline gold filigree (#D4B06A, highlights #F6E3A8), restrained, elegant, small pointed diamond finials, lots of empty space. Icons: painterly but crisp glowing spell illustrations, soft bloom, like a refined modern fantasy game.
Candidate B — "Jeweled relic" (heavy ornate metalwork): frames of thick antique gold with bevels, engraved patterns and small cut gemstones (amethyst violet) set at the points / corners, strong metallic shading — a premium action-RPG look. Icons: rich, high-detail painted illustrations with dramatic rim light and depth, slightly darker and more saturated.
Candidate C — "Rune sigil" (flat graphic emblem): frames of clean geometric art-deco lines in pale silver-gold (#E8DCC0) with sharp angular notches, flat, no bevels, no curls. Icons: bold flat emblem / sigil glyphs — simplified silhouettes in 2–3 flat tones of the element colour with a soft outer glow, no painterly texture, like tarot or heraldic symbols.

# Files to touch
Create exactly these 15 files, nothing else:
- tools/ui/raw/cand/A/slot_frame.png, card_frame.png, icon_fire.png, icon_ice.png, icon_lightning.png
- tools/ui/raw/cand/B/slot_frame.png, card_frame.png, icon_fire.png, icon_ice.png, icon_lightning.png
- tools/ui/raw/cand/C/slot_frame.png, card_frame.png, icon_fire.png, icon_ice.png, icon_lightning.png
All PNG, opaque, exact sizes above (resample with a high-quality filter if the generator outputs another size; for card_frame crop / pad on black to 512 × 832, do not stretch).

# Done criteria
- AC-01: all 15 files exist with the exact pixel sizes.
- AC-02: every frame has pure black background and interior (within 6/255 of #000000 away from the frame) and is symmetric left-right.
- AC-03: every icon shows one subject filling the central 60 % on the dark violet background, no text, no border.
- AC-04: A, B and C are visibly distinct in line weight, ornament amount and icon rendering style as described.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files in tools/ui/raw/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file and report decoded width × height; for frames report the four corner pixels.
- Say plainly which tool produced the images. If image generation becomes unavailable, stop and list which files were made — do not draw substitutes with code.
