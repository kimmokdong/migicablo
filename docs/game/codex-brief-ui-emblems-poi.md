# Goal
Paint a set of small emblem icons (this batch: map places (markers on the minimap and in the world briefing)) for ARCANE ASCENSION (a 3D fantasy magic roguelite) that replace code-drawn vector glyphs in its UI. Image generation only — no game source changes.

# Context
Project root: the repository root (current directory).
Where they are shown: SMALL (16–48 px) on dark violet UI panels, next to text and inside chips, and sometimes larger (64–96 px). Therefore every emblem is ONE bold, simple subject made of 1–3 big shapes: thick forms, a strong silhouette, no fine detail, no thin lines, instantly recognisable at 24 px.
Style: the same family as the game's painted spell icons — open captures/ui_icon_all65_sheet.png to see them. A hand-painted fantasy "jewel-crafted" emblem: solid, glossy, saturated, with a crisp light rim around the whole silhouette and a few faceted highlights. Not flat vector, not photoreal, not a logo with text.
Technical rules for every emblem (they are cut out automatically, so these matter):
- 512 × 512 PNG, opaque.
- Background PURE BLACK #000000 everywhere: no gradient, no vignette, no glow haze, no floor, no cast shadow, no plate, medallion, frame or border, no text or letters.
- Subject centred, its longer side about 350–400 px, at least 40 px of pure black on every side.
- No pure-black areas inside the subject: interior shadows stay a dark colour (not darker than #1a1420), and a thin bright rim runs around the whole outline, so the subject stays one solid piece when the black is removed. Any small glow stays tight to the subject (within ~12 px).
Element colours of the game: fire #FF5A1F / #FFB84A; water #4FC3F7 / #0E3A5C; ice #BEEBFF / #6FC8FF; lightning #E9E4FF / #7C6CFF; poison #9BE84A / #C9FF7A; wind #8FE8CF / #D8FFF2; earth #C9A26B / #8A6A3E; light #FFE9A8 / #FFC94A; dark #8A5CF0 / #150B2E; gravity #C06BFF / #FF7AE0. UI gold: #E8C77E / #FFF0C0.

Reference for this style, already accepted by the art director: open tools/ui/raw/final/emblems/el_fire.png, el_ice.png, el_wind.png and el_gravity.png — match their rendering (chunky glossy forms, thin light rim, pure black background) exactly so all emblems look like one family.

# Files to touch
Create exactly these files in tools/ui/raw/final/emblems/, nothing else:
- poi_seal.png — "봉인 장치" seal device: an upright stone ring covered in gold runes with a glowing cyan crystal held in its centre.
- poi_core.png — "중심 마력 기관" central mana engine: a large glowing violet-white orb held by three curved gold claws.
- poi_chest.png — "고대 보관함" ancient chest: a stout stone-and-gold treasure chest, closed, with a glowing seam.
- poi_guardedChest.png — "수호된 보관함" guarded chest: the same kind of chest with a small steel shield crest mounted on its front and a red glow at the seam.
- poi_altar.png — "원소 제단" element altar: a low stone altar with a bowl on top holding a flame that is half orange and half blue.
- poi_crucible.png — "융합의 도가니" fusion crucible: a heavy round crucible bowl on three legs in which an orange liquid and a blue liquid swirl together into violet.
- poi_cursedAltar.png — "저주받은 제단" cursed altar: a dark thorny stone altar with a violet-crimson flame and two spikes.
- poi_spring.png — "마력 샘" mana spring: a small round stone basin with a fountain of glowing blue mana rising from it.
- poi_tablet.png — "메아리 석판" echo tablet: an upright rounded stone tablet with three lines of glowing gold runes.
- poi_resCrystal.png — "공명 수정" resonance crystal: a floating violet crystal with two thick rings of light around it.
- poi_start.png — "시작 광장" starting plaza: a round paved stone dais with a small gold banner standing on it.
If the generator outputs another size, resample to exactly 512 × 512 with a high-quality filter.

# Done criteria
- AC-01: all listed files exist at the exact paths, 512 × 512.
- AC-02: in every file the outer 24 px border is pure black (brightest channel ≤ 8 for every border pixel), and the subject (pixels whose brightest channel exceeds 40) spans 330–420 px on its longer side and is centred within ±24 px.
- AC-03: each emblem is one bold subject that is recognisable when the image is scaled down to 24 × 24; the set looks like one family; no text, frame or plate.

# Do NOT touch
- Any file under src/, tests/, tools/sim/, tools/docs/, docs/, public/ (other agents are editing the game right now), package.json, git state (no commits), existing files under tools/ui/raw/ outside the folder named above.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.

# How to self-check
- Open each file, report width × height, the largest brightest-channel value found in the outer 24 px border, and the bounding box of pixels brighter than 40. Do NOT paint over or mask the image to pass the check — if the background is not black or the subject is too big, regenerate it.
- Scale each to 24 × 24 and look: if it is not recognisable, regenerate it simpler and bolder.
- Say plainly which tool produced the images. If image generation becomes unavailable mid-batch, stop and list which files were made — do not draw substitutes with code.
