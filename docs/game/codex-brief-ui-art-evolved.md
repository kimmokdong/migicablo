# Goal
Generate painted icons for the seven evolved / fused spells of ARCANE ASCENSION, matching the ten accepted base-spell icons. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Accepted style references — open them first; the new icons must look like the same set (painting style, lighting, level of detail, background): tools/ui/raw/final/icons/spell_gravityWell.png, tools/ui/raw/final/icons/spell_tidalWave.png, tools/ui/raw/cand/B/icon_fire.png, tools/ui/raw/cand/B/icon_ice.png, tools/ui/raw/cand/B/icon_lightning.png.
Rules for every icon: 512 × 512 PNG, opaque. Rich, high-detail painted spell illustration with dramatic rim light. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text or skulls.
IMPORTANT — the icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject, including flame tails, bolt ends and spikes, must stay INSIDE that diamond with a little margin: keep the four corner regions of the canvas empty background and do not let anything run toward a corner. Compose the subject compact and centred (roughly round or diamond-shaped overall), bold enough to read at 48 px. Evolved / fused spells should look a step more powerful than the base icons (more mass, brighter core), not busier.

# Files to touch
Create exactly these 7 files in tools/ui/raw/final/icons2/, nothing else:
- spell_hellfire.png — evolution of the fireball: a huge, heavy fireball with a dark crimson shell cracked by molten gold-white fissures, thick short flames and embers peeling off it. #FFB84A, #FF5A1F, deep crimson #8A1206.
- spell_glacierLances.png — evolution of the ice lances: one massive thick glacier lance pointing up-right, flanked by two smaller ones, crystalline shards breaking off its tip. #BEEBFF, #6FC8FF, #1C4F7A shadows.
- spell_arcLash.png — evolution of chain lightning: a thick lightning whip that forks into two branches, with a bright downward re-strike bolt at one node. #E9E4FF white-violet, #7C6CFF, #2A1F7A.
- spell_stormDeluge.png — fusion water + lightning: a ring of heavy rain falling around an empty centre, with three lightning bolts striking down inside the rain and small splashes on the ground. Rain #4FC3F7 / #D8F6FF, bolts #E9E4FF / #7C6CFF.
- spell_infernoTornado.png — fusion fire + wind: a compact spinning tornado made of flame with pale mint wind streaks winding around it. Flame #FF5A1F / #FFB84A, wind #D8FFF2 / #8FE8CF.
- spell_emSingularity.png — fusion lightning + gravity: a small black singularity sphere with a magenta accretion ring, wrapped in violet-white electric arcs leaping outward and bending back into it. #FF7AE0, #2B1B6B, arcs #E9E4FF / #7C6CFF.
- spell_thermalShock.png — fusion fire + ice: a crystal shard that is molten fire on one half and frozen ice on the other, shattering at the seam in a burst of steam and fragments. #FF5A1F / #FFB84A against #6FC8FF / #BEEBFF, white steam.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all 7 files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every bright pixel, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: style, lighting and background match the reference icons; each icon shows its two element colours where it is a fusion; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
