# Goal
Generate painted icons for seven more evolved spells of ARCANE ASCENSION, matching the seventeen accepted spell icons. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Accepted style references — open them first; the new icons must look like the same set (painting style, lighting, level of detail, background): tools/ui/raw/final/icons2/spell_hellfire.png, tools/ui/raw/final/icons2/spell_glacierLances.png, tools/ui/raw/final/icons2/spell_stormDeluge.png, tools/ui/raw/final/icons/spell_gravityWell.png, tools/ui/raw/final/icons/spell_tidalWave.png. Each new icon is the evolution of a base spell whose icon is in tools/ui/raw/final/icons/ (spell_tidalWave, spell_miasma, spell_galeBlades, spell_stoneSpires, spell_prismRay, spell_umbralField, spell_gravityWell) — open the base icon and make the evolution clearly related (same element colours) but clearly different in silhouette and a step more powerful, so the two can be told apart at 48 px.
Rules for every icon: 512 × 512 PNG, opaque. Rich, high-detail painted spell illustration with dramatic rim light. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text or skulls.
IMPORTANT — the icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a little margin: keep the four corner regions of the canvas empty background and do not let anything run toward a corner. Compose the subject compact and centred, filling most of the diamond (subject extent about 80–88 % of the diamond), bold enough to read at 48 px.

# Files to touch
Create exactly these 7 files in tools/ui/raw/final/icons3/, nothing else:
- spell_greatTsunami.png — evolution of the tidal wave: a towering double wave, a tall front wall with a second crest curling back behind it, heavy white foam. #4FC3F7, #D8F6FF foam, deep #0E3A5C.
- spell_plagueSpores.png — evolution of the poison mist: a swollen toxic spore pod bursting open, releasing a ring of glowing green spores and thin vapour. #9BE84A, #C9FF7A highlights, dark #1F3B12, a touch of sickly violet in the pod.
- spell_eyeOfStorm.png — evolution of the wind blades: a round cyclone seen from above with a calm dark eye in the centre and curved crescent blades flying outward from its rim. #8FE8CF, #D8FFF2, shadows #1D5A4C.
- spell_tectonicShift.png — evolution of the stone spires: a jagged fault line splitting the ground with a row of sharp stone spires erupting along it, the largest in the middle, molten amber glow inside the crack. Stone #C9A26B / #8A6A3E, glow #FFB84A.
- spell_sanctumPrisms.png — evolution of the prism ray: a faceted golden-white crystal prism in the centre with one beam entering and three bright beams fanning out of it. #FFE9A8, #FFF6DC, #FFC94A, faint rainbow edge on the facets.
- spell_voidVeil.png — evolution of the cursed field: a dark circular veil of shadow with a single pale violet eye-less hooded shade rising from its centre, wisps curling upward. #8A5CF0, #C7A8FF rim, black-violet #150B2E. No skull, no face details.
- spell_singularity.png — evolution of the gravity well: a pitch-black sphere with a thin bright magenta-violet rim, light bending around it, and four jagged rock shards orbiting close on a tilted ring. #C06BFF, #FF7AE0 rim, #150B2E, rocks #6E5A8A.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all 7 files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: style, lighting and background match the reference icons; each evolution is recognisably the same element as its base icon but has a different silhouette; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
