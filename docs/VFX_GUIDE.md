# VFX Guide — ARCANE ASCENSION

Everything lives in `src/vfx/`. `core/` is the framework, `spells/` holds the effects, and `system.ts` ties them to the sim.
Use the Spell Lab to iterate: `?scene=lab&fx=<kind>&level=1..5&tier=evolved&t=<seek>&ui=0`.

## 1. Architecture

| Module | What it gives you |
|---|---|
| `core/particles.ts` | Stateless GPU particles. Motion is analytic in the vertex shader: drag, gravity, orbit, turbulence. Two ring-buffer pools: **add** and **alpha** (premultiplied; set `additive` 0..1 to mix the two looks). Emit helpers: `point`, `sphere`, `cone`, `ring`, `disc`, `line`, `orbit`. Orient modes: `Billboard`, `Stretch`, `Ground`, `Upright`. |
| `core/ribbons.ts` | GPU-expanded strips with 48 points per slot. Textures: `Plain`, `Flame`, `Electric`, `Wind`. Facing: `Camera` or `Ground`. Supports trails (`trailPush`) and static arcs (`setPoints`). |
| `core/lightning.ts` | `LightningBolt.strike(a, b, now, life, seed, style)`: main bolt, glow and forks, built by midpoint displacement and re-jittered as it plays. |
| `core/geometry.ts` | Cached procedural shapes: `vortex`, `sphere`, `dome`, `torus`, `ring`, `disc`, `fan`, `cone`, `crescent`, `beam`, `shard`, `quad`. UV: u runs around, v runs along. |
| `core/meshfx.ts` | One FX surface shader driven by a `SurfacePreset`: two noise channels, twist, distortion, erosion with a hot edge, fresnel, `maskV`, `heatV`, vertex `displace`, `sway` (lean and wobble), and `dark` (alpha-blended smoke tone). |
| `core/decals.ts` | Ground-conforming decals that follow the terrain height texture. See §6 for the type list. |
| `core/lights.ts` | Fixed pool of `PointLight`s (`engine.q.maxLights`). Virtual lights are ranked by score; the overflow becomes fake glow decals. |
| `core/screen.ts` | Screen distortion (`shock`, `haze`, `lens`) and `Feedback` (shake, kick, flash), with per-frame and rolling caps. |
| `core/budget.ts` | Stress = max(particle pressure, ribbon pressure, live meshes ÷ mesh budget, frame time). It maps to the four priority windows. |
| `core/visual.ts` | `EntityVisual` (follows an `FxEntity`) and `OneShotVisual` (fire and forget). `LayerOwner` helpers track every layer and release them safely, with a generation check on each handle. |

## 2. Authoring an effect (annotated)

```ts
// 1. Presets live at module scope: no per-frame allocation.
const SHELL: SurfacePreset = { ramp: RAMP.fire, rampLo: 0.1, rampHi: 0.74, intensity: 2.2, dark: 0.9,
  noiseA: [3, 2, 0.1, -0.9], chanA: 'perlin', erode: [0.3, 0.15, 0.08, 0.06], fresnel: [1.4, 0, 0.45, 0] };
const EMBER: PSpec = { life: [0.6, 1.2], size: [0.06, 0.12], sprite: SPR.spark_core, orient: Orient.Stretch,
  ramp: RAMP.fire, ramp0: [0.78, 0.9], ramp1: 0.5, intensity: [3, 5], gravity: -2, priority: 2 };

class MyVisual extends EntityVisual {
  private shell!: MeshFx;
  protected override onInit(s: FxState): void {        // start: allocate layers once
    this.shell = this.mesh(Geo.sphere(32, 20), SHELL, 'alpha');
    this.decal(DecalType.Scorch);                       // tracked, so it is released automatically
    this.endDuration = 0.6;                              // length of the end phase after the entity dies
  }
  protected override onUpdate(dt: number, s: FxState): void {   // sustain: drive uniforms and emit
    this.shell.mesh.position.set(s.x, s.y, s.z);
    this.em.at(s.x, s.y, s.z); this.sys.particles.point(EMBER, 30 * dt, this.em);  // rates are per second × dt
  }
  protected override onEndUpdate(dt: number, t: number): void { this.shell.erode = 0.3 + t * 0.7; } // end: t runs 0→1
}
export const registerMine = (sys: VfxSystem) => sys.register('myKind', () => new MyVisual());
```

Then add it to `spells/index.ts` and as a scenario in `scenes/lab.ts`.
For sim events use `sys.on('burst', 'myKind', (s, ev) => s.oneShot('myBoom')?.start(...))` (see the end of `fireball.ts`).

Checklist:
- At least 4 layers: mesh, particles, ground, and light or screen.
- Visible start, sustain and end phases.
- The ground ring matches the gameplay radius.
- Lv1, Lv5 and evolved differ in silhouette, not just brightness.

## 3. HDR and colour rules (ACES + bloom)

- **Darks first, bloom second.** Body volumes (fire, smoke, explosions) use **alpha** blending with `dark` around 0.85–0.9. Additive is only for hot cores, sparks, flashes and embers.
- ACES pushes saturated colours toward white. To keep orange, sample the **fire ramp at 0.6–0.75** at intensity **2–4** (r≫g≫b). Use values above 6 only for tiny streaks or sparks.
- The `hellfire` ramp turns pale cyan-white above 0.85. Do not use it for big areas.
- Smoke: `RAMP.dark` at 0.1–0.35, intensity at most 1, alpha 0.3–0.8.
- Flashes: small (≤ 0.4·R) and short (≤ 0.1 s), never full-screen white. `Feedback.flash` is capped.
- Lightning and ice: the ramp at 0.55–0.85 gives the saturated colour; keep the white core thin (`coreWidth` ≤ 0.3).
- Hostile telegraphs are always `#ff2a5a` (`HOSTILE`). Never use that hue in player spells.
- Lights: one held light per sustained effect, colour (1, 0.35, 0.08)-ish for fire. Pulses go up to about 120 at Lv5. Fake glows take over beyond the pool.

## 4. Performance rules

- No allocation in `onUpdate` or `onTick`: no `for…of [a, b]`, no closures, no `new Vector3`. Reuse members and module constants.
- Particles: priority 0 is gameplay-critical, priority 3 is pure decoration. Under stress the budget drops priorities 3 and 2 and scales emission counts (`Particles.count`).
- **Each mesh is one draw call.** Keep it to 3–6 per effect. Mark optional shells with `priority 2` in `this.mesh(..., priority)`; under stress you get an inert mesh. Release meshes as soon as they are fully eroded (the fireball explosion does this at 1.15 s).
- Ribbons are cheap. Decals are cheap but drawn per instance, so prefer a few large ones.
- Distortion costs a full-screen pass per active effect group. Keep `haze` strength at or below 0.02 and prefer one per effect.
- Stress test: `?scene=lab&fx=__stress&nt=12&nf=40` (12 tornadoes and 40 fireballs).

## 5. Helpers

- `spells/common.ts`: `elColor`, `lin`, `clamp01`, `easeOut`, `easeIn`, `smooth`, `lerp`, `TAU`.
- `VRng`: deterministic, seeded per visual. Lab `seek` re-simulates from t=0, so captures are reproducible.
- `LayerOwner`: `mesh`, `ribbon`, `decal`, `light`, `haze`, `lens`, `bolt`, `releaseLayers(fade)`.
- `sys.lights.pulse(x, y, z, r, g, b, intensity, dist, attack, hold, decay, priority)` and `hold(...)`.
- `sys.screen.shock(x, y, z, maxR, strength, life, width)`, `sys.feedback.shake(amount)` / `flash(r, g, b, a)`.
- Lab dev API: `__dev.play(fx, opts)`, `seek(t)`, `pause()`, `list()`, `stats()`, `stress(nT, nF)`, `cam(dist, pitch, yaw)`, `hide('meshes,ribbons,...')`.

## 6. Decal types (`DecalType`)

| Type | Params |
|---|---|
| Glow 0 / GlowRing 13 | `color`, `alpha` |
| Sigil 1 | `cell` = quadrant 0–3, `p0` = reveal sweep 0..1, `p3` = pulse speed |
| Scorch 2 | `color2` = ember glow (decays over its life) |
| Frost 3 / Cracks 4 / Puddle 10 | `color`, `color2` = highlight |
| TeleCircle 5 / TeleRing 6 / TeleRect 7 / TeleCone 8 | `p0` = fill progress; Ring: `p2` = inner radius; Cone: `p2` = half-angle; colour `HOSTILE` |
| FireRing 9 | `cell` = ramp row, `p2` = band width, `p3` = scroll speed |
| Shock 11 | `p2` = start radius, `p3` = thickness; it expands over its life |
| Shadow 12 | dark soft disc (alpha-blended) |

Every decal has `x`, `z`, `hx`, `hz`, `rot`, `spin`, `yOffset`, and `spawn`/`life`/`fadeIn`/`fadeOut`. Call `commit()` after changing fields. Use `fadeAway(t)` to retire it.

## 7. Engine hooks wanted

- The scene depth texture, for soft particles (to remove hard sprite and ground intersections).
- A shader pre-warm/compile hook at load: the first cast of each effect currently compiles its programs.
- A VFX time source that follows sim pause and slow-motion.
