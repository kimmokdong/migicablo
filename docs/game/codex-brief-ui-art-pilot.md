# Goal
Generate three pilot UI images for the game ARCANE ASCENSION so we can check that your image generation matches the UI style before the full batch. Image generation only — no game source changes.

# Context
Project root: the repository root (a Three.js web game; the UI is DOM/CSS). The UI language is: thin gold filigree lines, dark violet-black plates, diamonds (rhombus), pointed ends, symmetric; never rounded web cards, pills, thick borders or emoji. Palette: backgrounds #08060D / #120D1B / #1C1426; gold #D4B06A, highlight #F6E3A8, shadow #6B5128.
Ornament images are generated on PURE FLAT BLACK (#000000); the alpha channel will be extracted afterwards by luminance, so there must be no haze, vignette, texture or checkerboard on the black. Do not try to make transparent files yourself.
The full spec with every prompt is in docs/game/art-spec.md.

# Files to touch
Create exactly these files (create folders if missing), nothing else:
- tools/ui/raw/corner_ornament.png — 256 × 256 PNG, opaque. Prompt: row `orn-corner` in docs/game/art-spec.md.
- tools/ui/raw/slot_frame.png — 256 × 256 PNG, opaque. Prompt: row `orn-slot`.
- public/assets/ui/spell_fireball.webp — 256 × 256 WebP, opaque (if you cannot write WebP, write public/assets/ui/spell_fireball.png instead and say so). Prompt: row `ico-fireball`.
If your generator outputs a larger square image, downscale it to the exact size with a high-quality filter.

# Done criteria
- AC-01: the three files exist at the exact paths with the exact pixel sizes.
- AC-02: the two ornaments have a pure black background (corner pixels and the empty areas are #000000 or within 6/255 of it) and show only thin gold linework.
- AC-03: slot_frame is a diamond (points up/down/left/right), symmetric on both axes, interior empty black.
- AC-04: spell_fireball shows one fireball centred within the central 60 % of the canvas on a dark violet-black background, with no text, border or frame.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, docs/ (other agents are editing the game right now), package.json, git state (no commits).
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report its decoded width × height and format, and the RGB of the four corner pixels for the two ornaments.
- Say plainly which tool produced the images, and if image generation is unavailable in this session, stop and say so instead of drawing substitutes with code.
