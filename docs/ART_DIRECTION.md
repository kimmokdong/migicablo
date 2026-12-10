# ARCANE ASCENSION — Art Direction

Style: **Cinematic Stylized 3D Fantasy**. Exaggerated, readable shapes; believable, rich materials and lighting.
Reference image: the user's dusk concept (`docs/reference/concept_dusk_ruins.webp` if present) — a *target mood*, never
a texture or backdrop. Nothing from it may be pasted into the game.

## 1. What the concept image tells us (measured targets)

| Aspect | Target |
|---|---|
| Camera | High third person, pitch ≈ 40–45° below horizon, FOV ≈ 38–42°, distance ≈ 24–28 m. Player ≈ 1/9 of screen height, standing slightly below centre. Horizon and distant islands visible in the top ~30% of the frame. |
| Scale | Player 1.8 m. Shardling ≈ 1.2 m, Sentinel golem ≈ 5.5 m, pillars 8–12 m, arches 9 m, plaza 40–60 m across. |
| Palette (dusk) | Sky: peach/apricot horizon → dusty rose → lavender → slate-violet zenith. Stone: desaturated warm grey-violet. Grass: muted olive, low saturation. Accents: amethyst crystals (cool, emissive), crimson-and-gold banners. |
| Light | Low warm key light (sun ≈ 12–18° elevation, orange-peach) raking across cobbles with long soft shadows; cool violet sky fill; crystals and spells are the only saturated light sources. |
| Value structure | Environment mid-to-dark, low saturation (S ≤ 35%). Spells are the brightest and most saturated things on screen (HDR > 1.0, bloom threshold tuned so only spells/crystals/sky sun bloom). |
| Ground | Irregular worn cobblestone/flagstone with grass and moss in the gaps, small flowers (violet/blue), broken blocks along cliff edges. |
| Depth | Foreground dark rubble framing, mid-ground combat plaza, background: ruined colonnades, waterfalls off island edges, giant ring-portal with a floating crystal, far floating islands fading into haze. |
| HUD | Top-left portrait + level + HP bar + charge pips; top-centre world name + timer; top-right currencies + round minimap; bottom-left diamond spell slots with Lv labels; bottom XP bar. Thin gold lines, dark translucent plates, no web-style cards. |

## 2. Rendering look-dev rules

1. **Linear HDR pipeline**, filmic tone mapping (AgX or ACES — compare by screenshot), mild contrast/saturation
   grade, subtle vignette, optional film-like chromatic softness only on Ultra.
2. **Bloom is for light, not for hiding detail**: luminance threshold high (≈1.0 in HDR), spells/crystals write
   emissive > 1. If stone or grass blooms, the grade is wrong.
3. **Shadows**: one high-quality sun shadow cascade set that follows the camera; contact ambient occlusion (SSAO/N8AO
   or baked vertex AO) is mandatory — it is what separates this from a flat Three.js demo.
4. **Atmosphere**: height + distance fog tinted by time of day, sun-direction in-scattering glow, light shafts on
   High/Ultra, layered cloud sea below the islands, drifting motes/pollen in the air.
5. **Materials**: PBR. Stone = tileable baked texture sets (albedo/normal/roughness/AO) mapped by world-scale
   UV/triplanar so texel density is constant, plus per-vertex masks (AO, edge wear, moss, wetness) authored in
   Blender. Crystals = faceted, emissive core gradient + fresnel rim + fake inner refraction. Metal trims = gold/bronze,
   high-roughness worn.
6. **No naked primitives**: every visible mesh has bevelled/chipped edges, surface breakup and a material. Silhouette
   first, then mid-detail (cracks, insets, trims), then micro-detail from normal maps.
7. **Repetition control**: each module has 2–4 variants; per-instance rotation/scale/tint jitter; moss and crack masks
   vary by world position.
8. **Readability**: enemies get a consistent cool rim light and emissive cores; player has a subtle ground halo;
   hostile telegraphs use one reserved colour (hot magenta-red) that no player spell uses at full saturation.

## 3. Elemental colour language (spell = brightest, most saturated)

| Element | Core | Secondary | Shape language |
|---|---|---|---|
| Fire 화염 | #FFB84A → #FF5A1F | deep red, black soot | tongues, teardrop sparks, rolling turbulence |
| Water 물 | #4FC3F7 | white foam, teal | arcs, sheets, droplets, ripples |
| Ice 얼음 | #BEEBFF | pale cyan-white, deep blue cores | hexagonal shards, sharp facets, frost creep |
| Lightning 번개 | #E9E4FF core, #7C6CFF halo | electric violet-white | jagged branching polylines, forks, flash |
| Poison 독 | #9BE23C | sickly yellow-green, dark olive | bubbles, billowing soft clouds, drips |
| Wind 바람 | #D8FFF2 | pale mint, white streaks | ribbons, spirals, streak lines |
| Earth 대지 | #C98B4B | ochre, dark basalt, dust tan | blocky wedges, cracks, debris chunks |
| Light 빛 | #FFF3B0 | gold, prismatic fringe | straight rays, geometric sigils, lens flares |
| Dark 암흑 | #1A0B2E core, #9D4EDD rim | black with violet/magenta edge | wisps, tendrils, inverted glow (darkens) |
| Gravity 중력 | #2B1B6B → #FF7AE0 rim | indigo, pink accretion | rings, lensing, orbiting debris |

Fusions blend both palettes along a gradient and combine both shape languages (e.g. 지옥불 토네이도 = wind spiral
structure + fire tongues, embers thrown outward, ground scorch ring).

## 4. VFX construction rules (every spell is layered)

Each spell is built from **at least four layers**, drawn from:
1. **Mesh layer** — authored/procedural geometry with scrolling-noise shaders (flame shells, vortex cones, shards, rings, domes).
2. **Particle layer** — GPU instanced billboards/stretched sparks/mesh debris with curl-noise motion.
3. **Ribbon/trail layer** — camera-facing strips for arcs, slashes, lightning, wind.
4. **Ground layer** — decals/projected quads: magic circles, scorch, frost creep, cracks, puddles, telegraphs.
5. **Light layer** — pooled point lights (limited) + cheap additive ground-glow sprites.
6. **Screen layer** — distortion (heat haze, shockwave, lensing), flash, subtle directional shake, hit-stop.
7. **Audio layer** — a synthesized multi-layer sound with its own envelope.

Growth must be visible in three steps at minimum: **Lv1 (modest)** → **Lv5 Mastered (larger, extra layer, signature
flourish)** → **Evolved/Fused (new silhouette, new motion, ground + screen layers)**. VFX size must match hit volume.
Late game uses a VFX budget manager: lower-priority layers thin out before readability or frame rate suffers;
graphics presets change VFX density only, never hit logic.

## 5. Asset standards

- Unit: 1 Blender unit = 1 m. +Y forward in glTF, origin at ground centre. Modular grid: 4 m.
- Tri budgets (LOD0): props 300–2,500 · architecture modules 2–12k · player ≈ 15–25k · common enemies 600–2,500
  (instanced) · elite/golem 8–15k · boss 30–60k.
- Textures: shared tileable sets 1024² (2048² on Ultra), hero atlases ≤ 2048². Vertex colours: R=AO, G=edge wear,
  B=moss/dirt, A=emissive/wet mask.
- Every asset gets a Blender preview render (3/4 view, dusk light rig) reviewed before export, and an in-game review
  at gameplay camera distance.

## 6. Forbidden

Bare cubes/spheres worlds · flat untextured buildings · palette-swap-only enemies · sprite-circle spells · bloom
used to hide detail · random scatter as "environment design" · big empty flat ground · excessive shake · UI that covers
combat · obvious tiling/repetition · effects stacked without meaning · emoji icons.
