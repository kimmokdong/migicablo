# Goal
Generate painted icons for eight fused spells (Tier S) of ARCANE ASCENSION, matching the 24 accepted spell icons. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory). Accepted style references — open them first; the new icons must look like the same set (painting style, lighting, level of detail, background): tools/ui/raw/final/icons2/spell_stormDeluge.png, tools/ui/raw/final/icons2/spell_infernoTornado.png, tools/ui/raw/final/icons2/spell_thermalShock.png, tools/ui/raw/final/icons2/spell_emSingularity.png (these four are existing fusion icons), tools/ui/raw/final/icons3/spell_tectonicShift.png.
A fused spell combines two elements: BOTH element colours must be clearly visible in each icon, as one object or phenomenon (not two things side by side).
Rules for every icon: 512 × 512 PNG, opaque. Rich, high-detail painted spell illustration with dramatic rim light. Background: a clean smooth dark violet-black radial gradient (#1C1426 centre → #08060D at the edges, corner pixels ≈ #08060D), no rectangles, borders, frames, text or skulls.
IMPORTANT — the icon is displayed cropped to a DIAMOND (a square rotated 45°, points at the middle of each canvas edge). The whole subject must stay INSIDE that diamond with a little margin: keep the four corner regions of the canvas empty background and do not let anything run toward a corner. Compose the subject compact and centred, filling most of the diamond (subject extent about 80–88 % of the diamond), bold enough to read at 48 px, with a bright enough subject that it does not disappear on a dark HUD.

# Files to touch
Create exactly these 8 files in tools/ui/raw/final/icons4/, nothing else:
- spell_whiteout.png — ice + wind: a rolling blizzard front, a curved wall of driving snow and ice shards with pale mint wind streaks. Ice #BEEBFF / #6FC8FF, wind #D8FFF2 / #8FE8CF.
- spell_plagueFlood.png — water + poison: a surging wave of murky toxic water, teal-blue body with sickly green foam and bubbles. Water #4FC3F7 / #0E3A5C, poison #9BE84A / #C9FF7A.
- spell_magmaEruption.png — fire + earth: a rocky vent erupting a fountain of lava with dark basalt chunks thrown out. Lava #FF5A1F / #FFB84A, rock #8A6A3E / #3A2A1E.
- spell_crystalGlacier.png — ice + earth: a wall of tall faceted ice crystals growing out of a stone base. Ice #BEEBFF / #6FC8FF, stone #C9A26B / #8A6A3E.
- spell_artificialSun.png — light + gravity: a small radiant golden sun with two dark planets orbiting it on a tilted violet ring. Sun #FFE9A8 / #FFC94A, gravity #C06BFF / #FF7AE0.
- spell_eventHorizon.png — dark + gravity: a flat pitch-black disc with a razor-thin bright violet-white rim, dark violet streaks being stretched into it. Dark #8A5CF0 / #150B2E, rim #E9E4FF / #C06BFF. Must differ clearly from spell_singularity.png (tools/ui/raw/final/icons3/) — flat disc seen at an angle, no rocks, no pink ring.
- spell_venomHurricane.png — poison + wind: a three-armed spiral hurricane seen from above, green toxic cloud arms with pale mint wind streaks. Poison #9BE84A / #1F3B12, wind #D8FFF2 / #8FE8CF. Must differ clearly from spell_eyeOfStorm.png (tools/ui/raw/final/icons3/) — distinct separate arms, green.
- spell_eclipse.png — light + dark: a black moon disc covering a sun, a brilliant golden corona around it and one diamond-ring flare at the edge. Corona #FFE9A8 / #FFC94A, shadow #150B2E / #8A5CF0 tint.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all 8 files exist at the exact paths, 512 × 512.
- AC-02: in every icon the bright subject stays inside the inscribed diamond (for every pixel whose brightest channel exceeds 110, |x − 256| + |y − 256| ≤ 235); the four corners are empty background.
- AC-03: style, lighting and background match the reference icons; both element colours are visible in each; no text, border, frame or skulls.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the four corner pixels, and the largest value of |x − 256| + |y − 256| over pixels whose brightest channel exceeds 110.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
