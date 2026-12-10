"""ARCANE ASCENSION — enemy pack #2 (remaining enemy types + Calamity boss "부서진 세계의 수호자").

Run (Blender 5.2 LTS, headless — same as every other build script; on this machine the executable is
"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" if `blender` is not on PATH):
    blender --background --factory-startup --python tools/blender/build_enemies2.py -- [--only id,id] [--no-render] [--no-export]
            [--previews 34,sheet,game,boss,motion]
Out:  public/assets/models/enemies2.glb + enemies2.manifest.json (same schema as enemies.manifest.json),
      previews in tools/blender/_cache/previews/ (enemies2_sheet, enemies2_gameplay, boss_hero, boss_gameplay, enemies2_motion,
      _e2_34_sheet + _e2_<id>_34 working views).
Conventions = pack 1 (tools/blender/build_enemies.py): one root empty per enemy id, rigid named parts parented to it,
"Col" vertex masks (R = AO), motion extras per part, <= 16 parts, Blender space axes, front = -Y, model footprint radius
(at rest) == src/data/enemies.ts radius at scale 1, floating types are authored at their hover height.
Deterministic: every random choice comes from a seeded random.Random.
"""
import sys, os, math, json, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy
from mathutils import Vector, Matrix, Euler, noise
import aa_common as aa
import aa_enemy as ae
import aa_enemy2 as a2
from aa_enemy import Part, shard, cluster, gem, uvsphere, band, boulder, block, loft, ring_pts, finish
from aa_enemy2 import sweep, arc_pts, egg, merge_part, place, prism_ring, lathe
from aa_enemy2 import taper as prof

ARGS = aa.argv()
ONLY = ARGS[ARGS.index("--only") + 1].split(",") if "--only" in ARGS else None
RENDER = "--no-render" not in ARGS
EXPORT = "--no-export" not in ARGS and ONLY is None
PREVIEWS = set(ARGS[ARGS.index("--previews") + 1].split(",")) if "--previews" in ARGS else {"34", "sheet", "game", "boss", "motion"}

X = Vector((1, 0, 0)); Y = Vector((0, 1, 0)); Z = Vector((0, 0, 1))
TAU = math.tau
R_ = math.radians
CR, CORE, SD, ST, RK, GOLD, MET, RUNE, ETH, VOID = ("M_Crystal", "M_CrystalCore", "M_StoneDark", "M_Stone", "M_Rock",
                                                    "M_Gold", "M_Metal", "M_Rune", "M_Ethereal", "M_Void")
TARGET = dict(hexwisp=0.48, bloomwisp=0.53, bulwark=0.82, warden=1.22, blinker=0.47, devourer=0.85, broodrift=0.82,
              prismCore=0.65, collapseWraith=0.41, shatteredGuardian=2.8)
DATA_SCALE = dict(warden=1.7)   # src/data/enemies.ts `scale` (only used to size preview crowds)

# glyph cell sets: 7x7 grids (cuts=6) and 5x5 grids (cuts=4)
G7A = [(3, 1), (3, 2), (3, 3), (3, 4), (3, 5), (2, 4), (4, 2)]
G7B = [(2, 2), (3, 2), (4, 2), (3, 3), (3, 4), (2, 5)]
G7C = [(2, 1), (2, 2), (2, 3), (3, 3), (4, 3), (4, 4), (4, 5)]
G7SHIELD = [(3, 1), (2, 2), (3, 2), (4, 2), (4, 3), (4, 4), (3, 4), (2, 4), (2, 3), (3, 5), (1, 3), (5, 3)]
G5A = [(2, 0), (2, 1), (2, 2), (2, 3), (1, 3), (3, 1)]
G5B = [(1, 1), (2, 1), (3, 1), (2, 2), (2, 3), (3, 4)]
G5C = [(1, 0), (1, 1), (1, 2), (2, 2), (3, 2), (3, 3)]
RN = lambda d, cells, m=0.07, depth=0.04: dict(dir=d, cells=cells, fill=True, margin=m, depth=depth)


def dvec(az_deg):
    """Horizontal unit vector; azimuth measured from front (-Y) toward +X."""
    a = R_(az_deg)
    return Vector((math.sin(a), -math.cos(a), 0.0))


def meta(eid, hover):
    a2.META[eid] = dict(hover=hover)


# ============================================================================================= HEXWISP (ranged)
def build_hexwisp():
    eid = "hexwisp"; root = ae.make_root(eid); rng = random.Random(1101)
    C = Vector((0, 0, 1.2))
    # eye: ethereal sclera, hot iris, void slit pupil, violet crystal lids + lashes
    p = Part(eid + "_eye")
    gem(p, ETH, C, 0.15, subdiv=1, scale=(1.25, 0.95, 0.92))
    gem(p, CORE, C + Vector((0, -0.118, 0.0)), 0.09, subdiv=1, scale=(1.0, 0.42, 1.0))
    block(p, VOID, C + Vector((0, -0.16, 0.0)), (0.026, 0.02, 0.12), bevel=0.0, chips=0, edge_chips=0, rng=rng)
    for up in (1, -1):
        a0, a1 = (R_(12), R_(168)) if up > 0 else (R_(192), R_(348))
        pts = arc_pts(C + Vector((0, -0.05, 0.0)), Y, 0.165, a0, a1, 8, ref=Z,
                      rfn=lambda t: 1.0 + 0.18 * math.sin(math.pi * t))
        sweep(p, CR, pts, prof(9, 0.0, 0.04, 0.0, 0.5), th=0.03, normal=Y, sides=4, tip_start=True, tip_end=True)
    for k, az in enumerate((-35, 0, 35)):   # lashes on the upper lid = spiky "hex" crown
        a = R_(90 + az)
        b = C + Vector((-math.cos(a) * 0.2, -0.04, math.sin(a) * 0.17))
        shard(p, CR, b, (-math.cos(a) * 0.6, 0.25, 1.0), 0.2 - 0.04 * abs(k - 1), 0.025, sides=4, rng=rng, sink=0.05)
    finish(p, root, C, "bob", Z, 0.06, 0.55, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.14), ao_dist=0.4)
    # three crescent blades in different planes, counter-rotating slowly about their own normals
    blades = (("bladeA", Z, 0.375, 0.22, 0.0, R_(20)),
              ("bladeB", Euler((R_(64), 0, R_(35))).to_matrix() @ Z, 0.36, -0.17, 0.33, R_(140)),
              ("bladeC", Euler((R_(64), 0, R_(-35))).to_matrix() @ Z, 0.345, 0.13, 0.66, R_(260)))
    for nm, n, r, spd, ph, st in blades:
        p = Part(f"{eid}_{nm}"); rng = random.Random(1110 + int(ph * 10))
        pts = arc_pts(C, n, r, st, st + R_(165), 12, rfn=lambda t: 1.0 + 0.1 * math.sin(math.pi * t))
        sweep(p, CR, pts, prof(13, 0.0, 0.075, 0.0, 0.3), th=0.02, normal=n, sides=4, tip_start=True, tip_end=True)
        # inner ethereal edge + a hooked barb on the back of the blade
        pin = arc_pts(C, n, r - 0.05, st + R_(25), st + R_(110), 6)
        sweep(p, ETH, pin, prof(7, 0.0, 0.018, 0.0, 0.4), th=0.012, normal=n, sides=4, tip_start=True, tip_end=True)
        u, w = ae.basis(n)
        ab = st + R_(40)
        rb = u * math.cos(ab) + w * math.sin(ab)
        shard(p, CR, C + rb * (r + 0.02), (rb + Vector(n).cross(rb) * 0.9).normalized(), 0.09, 0.018, sides=4, rng=rng, sink=0.1)
        finish(p, root, C, "spin", n, 0.0, spd, ph, ao_dist=0.3)
    # dangling tendrils, trailing back
    p = Part(eid + "_tendrils"); rng = random.Random(1120)
    for k in range(4):
        d = Vector((math.cos(TAU * k / 4 + 0.5), math.sin(TAU * k / 4 + 0.5), 0))
        b = C + d * 0.06 - Z * 0.1
        L = 0.5 + 0.08 * (k % 2)
        pts = [b, b + d * 0.06 - Z * 0.12, b + d * 0.08 + Y * 0.04 - Z * L * 0.5, b + d * 0.05 + Y * 0.1 - Z * L * 0.8,
               b + d * 0.01 + Y * 0.16 - Z * L]
        sweep(p, ETH if k % 2 else CR, pts, [0.028, 0.026, 0.02, 0.012, 0.0], sides=5, tip_end=True)
    finish(p, root, C - Z * 0.1, "wobble", Z, 0.14, 0.8, 0.2, ao_dist=0.3)
    for k in range(2):
        p = Part(f"{eid}_mote{k}"); rng = random.Random(1130 + k)
        c = C + dvec(120 + 140 * k) * 0.36 + Z * (0.18 - 0.36 * k)
        shard(p, CR, c - Z * 0.04, Z, 0.09, 0.03, sides=4, rng=rng, sink=0.5, tip=0.5)
        shard(p, CR, c + Z * 0.04, -Z, 0.09, 0.03, sides=4, rng=rng, sink=0.5, tip=0.5)
        finish(p, root, c, "orbit", Z, 0.05, 0.3 - 0.5 * k, 0.5 * k, ao_dist=0.2)
    meta(eid, 1.2)
    return root


# ============================================================================================= BLOOMWISP (support aura)
def build_bloomwisp():
    eid = "bloomwisp"; root = ae.make_root(eid); rng = random.Random(1201)
    C = Vector((0, 0, 1.12))
    p = Part(eid + "_heart")
    gem(p, ETH, C, 0.12, subdiv=1, scale=(1, 1, 1.15))
    gem(p, CORE, C + Z * 0.07, 0.075, subdiv=1)
    sweep(p, ETH, [C - Z * 0.08, C - Z * 0.22 + Y * 0.02, C - Z * 0.36 + Y * 0.06, C - Z * 0.48 + Y * 0.04],
          [0.04, 0.03, 0.02, 0.0], sides=5)
    finish(p, root, C, "bob", Z, 0.05, 0.45, 0.0, attack=dict(motion="flare", axis=Z, amp=0.1), ao_dist=0.4)
    # inner crown: warm rune stamens + small crystal petals (breathes)
    p = Part(eid + "_crown")
    for k in range(5):
        d = dvec(72 * k + 36)
        b = C + Z * 0.08
        tip = b + d * 0.13 + Z * 0.3
        sweep(p, RUNE, [b, b + d * 0.06 + Z * 0.14, tip], [0.012, 0.01, 0.008], sides=4, tip_end=False)
        gem(p, RUNE, tip, 0.026, subdiv=0)
        pts = [b + d * 0.03, b + d * 0.09 + Z * 0.06, b + d * 0.12 + Z * 0.16, b + d * 0.08 + Z * 0.24]
        sweep(p, CR, pts, [0.02, 0.05, 0.04, 0.0], th=0.012, normal=Z - d, sides=4, cup=0.5)
    finish(p, root, C + Z * 0.08, "pulse", Z, 0.12, 0.7, 0.0, ao_dist=0.3)
    # six wide cupped petals: synchronized open/close (swing about their tangent axis)
    for k in range(6):
        p = Part(f"{eid}_petal{k}"); rng = random.Random(1210 + k)
        d = dvec(60 * k + 15)
        b = C + d * 0.09 - Z * 0.04
        s = 1.08
        pts = [b, b + (d * 0.16 - Z * 0.04) * s, b + (d * 0.3 + Z * 0.06) * s, b + (d * 0.39 + Z * 0.23) * s, b + (d * 0.38 + Z * 0.42) * s]
        sweep(p, ETH, pts, [0.03, 0.095, 0.135, 0.11, 0.0], th=0.018, normal=Z - d, sides=6, cup=0.45,
              mats=[ETH, ETH, ETH, CR])
        # a vein rib down the petal
        sweep(p, ETH, [q + (Z - d).normalized() * 0.012 for q in pts[1:4]], [0.012, 0.012, 0.0], sides=4)
        tang = Z.cross(d)
        finish(p, root, b, "swing", tang, 0.2, 0.32, 0.0, attack=dict(motion="swing", axis=tang, amp=0.45), ao_dist=0.35)
    p = Part(eid + "_calyx"); rng = random.Random(1220)
    for k in range(3):
        d = dvec(120 * k + 50)
        b = C + d * 0.06 - Z * 0.1
        pts = [b, b + d * 0.13 - Z * 0.06, b + d * 0.17 - Z * 0.2, b + d * 0.12 - Z * 0.32]
        sweep(p, CR if k == 1 else ETH, pts, [0.03, 0.06, 0.04, 0.0], th=0.015, normal=d + Z * 0.3, sides=4, cup=0.3)
    finish(p, root, C - Z * 0.1, "wobble", Z, 0.08, 0.5, 0.3, ao_dist=0.3)
    for k in range(3):
        p = Part(f"{eid}_pollen{k}")
        c = C + dvec(40 + 120 * k) * 0.47 + Z * (0.25 - 0.2 * k)
        gem(p, RUNE, c, 0.035, subdiv=0, scale=(1, 1, 1.3))
        gem(p, ETH, c + Z * 0.06 + dvec(130 + 120 * k) * 0.04, 0.018, subdiv=0)
        finish(p, root, c, "orbit", Z, 0.06, 0.16 + 0.05 * k, k / 3, ao_dist=0.2)
    meta(eid, 1.2)
    return root


# ============================================================================================= BULWARK (frontal shield)
def build_bulwark():
    eid = "bulwark"; root = ae.make_root(eid)
    K = dict(bevel=0.045, chip_depth=0.11, disp=0.025, disp_scale=1.3)
    # the shield: a carved tower slab, narrower at the foot, gold frame, two merlons with a crenel the eye peeks through
    p = Part(eid + "_shield"); rng = random.Random(1301)
    SC = Vector((0, -0.42, 0.98)); W, T, H = 1.14, 0.2, 1.56
    block(p, ST, SC, (W, T, H), rot=(0, math.pi, 0), taper=(0.74, 1.0), rng=rng, cuts=6, chips=3, edge_chips=3,
          runes=[RN(-Y, G7SHIELD, m=0.06, depth=0.035)], **K)
    yf = SC.y - T / 2 - 0.025
    top, bot = SC.z + H / 2 - 0.05, SC.z - H / 2 + 0.06
    hw_t, hw_b = W / 2 - 0.05, W / 2 * 0.74 - 0.05
    outline = [Vector((-hw_t, yf, top)), Vector((0, yf, top)), Vector((hw_t, yf, top)), Vector((hw_t * 0.97, yf, (top + bot) / 2 + 0.25)),
               Vector((hw_b, yf, bot)), Vector((0, yf, bot - 0.03)), Vector((-hw_b, yf, bot)), Vector((-hw_t * 0.97, yf, (top + bot) / 2 + 0.25))]
    sweep(p, GOLD, outline, 0.045, th=0.03, normal=Y, sides=4, a0=math.pi / 4, closed=True)
    for x, z in ((-hw_t, top), (hw_t, top), (-hw_b, bot), (hw_b, bot)):
        gem(p, GOLD, (x, yf - 0.02, z), 0.05, subdiv=0)
    for s in (-1, 1):   # merlons + stubby gripping arms
        block(p, ST, (s * 0.35, SC.y + 0.02, SC.z + H / 2 + 0.1), (0.36, 0.22, 0.22), rng=rng, chips=2, edge_chips=1, bevel=0.035, chip_depth=0.07)
        block(p, SD, (s * 0.46, -0.18, 0.98), (0.2, 0.36, 0.24), rot=(0, 0, -s * 0.2), rng=rng, chips=1, bevel=0.03)
    finish(p, root, Vector((0, -0.2, 0.9)), "bob", Z, 0.02, 1.2, 0.1, attack=dict(motion="lunge", axis=-Y, amp=0.4), moss=0.35, ao_dist=0.8)
    # squat body behind the shield
    p = Part(eid + "_body"); rng = random.Random(1302)
    block(p, SD, (0, 0.14, 0.92), (0.9, 0.64, 0.82), rng=rng, cuts=4, chips=4, edge_chips=3, taper=(0.88, 0.9),
          runes=[RN(Y, G5A)], **K)
    block(p, GOLD, (0, 0.14, 0.62), (0.95, 0.69, 0.08), rng=rng, bevel=0.015, chips=0, edge_chips=0)
    block(p, ST, (0, 0.5, 1.02), (0.5, 0.26, 0.52), rng=rng, chips=2, bevel=0.035, chip_depth=0.07)    # rune lantern backpack
    gem(p, RUNE, (0, 0.65, 1.04), 0.08, subdiv=1, scale=(1, 0.6, 1.2))
    for s in (-1, 1):
        boulder(p, ST, (s * 0.42, 0.1, 1.3), (0.2, 0.24, 0.16), rng=rng, subdiv=1, cuts=4)
    finish(p, root, Vector((0, 0.14, 0.9)), "bob", Z, 0.02, 1.2, 0.1, moss=0.45, ao_dist=0.8)
    # helm with the rune eye, peeking over the crenel
    p = Part(eid + "_head"); rng = random.Random(1303)
    HC = Vector((0, -0.02, 1.84))
    boulder(p, SD, HC, (0.28, 0.27, 0.22), rng=rng, subdiv=1, cuts=6, cut_bias=(0, -0.4, 0.3))
    block(p, CORE, HC + Vector((0, -0.25, 0.05)), (0.24, 0.06, 0.06), bevel=0.0, chips=0, edge_chips=0, rng=rng)
    sweep(p, GOLD, [HC + Vector((0, 0.24, 0.12)), HC + Vector((0, 0.05, 0.28)), HC + Vector((0, -0.16, 0.24))],
          [0.02, 0.05, 0.0], th=0.02, normal=X, sides=4)
    finish(p, root, HC - Z * 0.1, "swing", Z, 0.3, 0.22, 0.0, ao_dist=0.5)
    for nm, sx, ph in (("legL", -1, 0.0), ("legR", 1, 0.5)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(1310 + sx)
        hip = Vector((sx * 0.28, 0.14, 0.5))
        block(p, SD, (sx * 0.29, 0.14, 0.3), (0.28, 0.36, 0.38), rng=rng, chips=2, bevel=0.035, chip_depth=0.07)
        block(p, ST, (sx * 0.3, 0.08, 0.08), (0.36, 0.5, 0.16), rng=rng, chips=3, bevel=0.035, chip_depth=0.07)
        finish(p, root, hip, "scuttle", X, 0.28, 1.1, ph, ao_dist=0.6)
    meta(eid, 0.0)
    return root


# ============================================================================================= WARDEN (seal mini-boss)
def build_warden():
    eid = "warden"; root = ae.make_root(eid)
    K = dict(bevel=0.055, chip_depth=0.14, disp=0.035, disp_scale=1.0)
    p = Part(eid + "_pedestal"); rng = random.Random(1401)
    prism_ring(p, SD, (0, 0, 0.14), 0.8, 0.28, sides=8, a0=TAU / 16, top_scale=0.94, bevel=0.04, chips=5, rng=rng)
    prism_ring(p, ST, (0, 0, 0.36), 0.6, 0.18, sides=8, a0=0.0, top_scale=0.92, bevel=0.03, chips=4, rng=rng)
    band(p, RUNE, (0, 0, 0.455), Z, 0.4, 0.05, 0.02, segs=24)
    gem(p, RUNE, (0, 0, 0.45), 0.14, subdiv=1, scale=(1, 1, 0.25))
    for k in range(8):
        d = dvec(45 * k + 22.5)
        gem(p, RUNE, d * 0.735 + Z * 0.14, 0.05, subdiv=0, scale=(1, 1, 1.4))
    for k in range(3):
        d = dvec(70 + 110 * k)
        boulder(p, ST, d * 0.62 + Z * 0.08, (0.12, 0.1, 0.08), rng=rng, subdiv=1, cuts=3, flat_bottom=0.6)
    finish(p, root, Vector((0, 0, 0.2)), "none", Z, 0.0, 0.0, 0.0, moss=0.6, ao_dist=1.0)
    # floating idol torso: broad pauldrons, tapering to a crystal point
    p = Part(eid + "_torso"); rng = random.Random(1402)
    TC = Vector((0, 0.05, 1.86))
    block(p, ST, TC, (0.92, 0.62, 0.92), rot=(0, math.pi, 0), taper=(0.66, 0.74), rng=rng, cuts=4, chips=5, edge_chips=3,
          runes=[RN(X, G5A), RN(-X, G5B), RN(Y, G5C)], **K)
    block(p, SD, TC + Vector((0, 0.03, -0.66)), (0.48, 0.4, 0.42), rot=(0, math.pi, 0), taper=(0.45, 0.45), rng=rng, chips=3, **K)
    shard(p, CR, TC - Z * 0.82 + Y * 0.03, -Z, 0.42, 0.1, sides=6, rng=rng, sink=0.1)
    for s in (-1, 1):
        sc = TC + Vector((s * 0.56, 0.02, 0.42))
        block(p, ST, sc, (0.42, 0.58, 0.36), rot=(0, s * 0.25, 0), taper=(0.85, 0.9), rng=rng, chips=3, edge_chips=2, **K)
        block(p, GOLD, sc + Vector((s * 0.03, 0, 0.2)), (0.44, 0.6, 0.06), rot=(0, s * 0.25, 0), bevel=0.015, chips=0, edge_chips=0, rng=rng)
        shard(p, CR, sc + Vector((s * 0.1, 0.12, 0.15)), (s * 0.5, 0.4, 1), 0.36, 0.06, rng=rng)
    band(p, GOLD, TC + Vector((0, -0.31, 0.1)), -Y, 0.27, 0.08, 0.08, segs=8, teeth=4, tooth_h=0.04)
    band(p, GOLD, TC + Z * 0.48, Z, 0.24, 0.06, 0.08, segs=10)   # collar
    finish(p, root, TC, "bob", Z, 0.035, 0.35, 0.0, attack=dict(motion="swing", axis=X, amp=-0.12), moss=0.4, ao_dist=1.2)
    p = Part(eid + "_core"); rng = random.Random(1403)
    CC = TC + Vector((0, -0.37, 0.1))
    gem(p, CORE, CC, 0.21, subdiv=2, scale=(1, 0.6, 1.15))
    for k in range(4):
        a = R_(45 + 90 * k)
        d = Vector((math.cos(a), 0, math.sin(a)))
        shard(p, CR, CC + d * 0.17, (d - Y * 0.5).normalized(), 0.16, 0.035, sides=4, rng=rng)
    finish(p, root, CC, "pulse", Z, 0.06, 0.9, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.15), ao_dist=0.5)
    # crowned head
    p = Part(eid + "_head"); rng = random.Random(1404)
    HC = Vector((0, 0.0, 2.6))
    block(p, SD, HC, (0.42, 0.4, 0.42), taper=(0.85, 0.9), rng=rng, cuts=2, chips=3, **K)
    block(p, ST, HC + Vector((0, -0.21, -0.03)), (0.36, 0.08, 0.32), taper=(1.1, 1.0), rng=rng, chips=2, bevel=0.025, chip_depth=0.05)
    block(p, CORE, HC + Vector((0, -0.255, 0.04)), (0.26, 0.05, 0.045), bevel=0.0, chips=0, edge_chips=0, rng=rng)
    band(p, GOLD, HC + Z * 0.21, Z, 0.25, 0.05, 0.09, segs=10)
    for k in range(5):
        a = R_(-60 + 30 * k)
        d = Vector((math.sin(a), -math.cos(a), 0))
        shard(p, GOLD, HC + Z * 0.22 + d * 0.24, (d * 0.35 + Z).normalized(), 0.3 - 0.06 * abs(k - 2), 0.04, sides=4, rng=rng, sink=0.1)
    shard(p, CR, HC + Z * 0.2 + Y * 0.05, (0, 0.15, 1), 0.55, 0.08, rng=rng)
    shard(p, CR, HC + Z * 0.2 + Vector((0.08, 0.1, 0)), (0.4, 0.3, 1), 0.3, 0.05, rng=rng)
    finish(p, root, HC - Z * 0.2, "wobble", Z, 0.04, 0.3, 0.0, ao_dist=0.6)
    # halo ring held by four orbiting stone arms (same angular speed -> they carry it)
    HZ, R = 1.98, 0.955
    SPD = 0.05
    p = Part(eid + "_halo"); rng = random.Random(1405)
    band(p, GOLD, (0, 0, HZ), Z, R, 0.1, 0.07, segs=40, teeth=10, tooth_h=0.03)
    band(p, GOLD, (0, 0, HZ - 0.02), Z, R - 0.09, 0.025, 0.1, segs=32)
    for k in range(8):
        d = dvec(45 * k)
        gem(p, RUNE, d * R + Z * (HZ + 0.045), 0.04, subdiv=0, scale=(1, 1, 0.7))
    finish(p, root, Vector((0, 0, HZ)), "spin", Z, 0.0, SPD, 0.0, attack=dict(motion="lunge", axis=Z, amp=0.3), ao_dist=0.3)
    for k in range(4):
        p = Part(f"{eid}_arm{k}"); rng = random.Random(1410 + k)
        loc = Part("_l")
        Rl = R + 0.02
        block(loc, ST, (0, -Rl - 0.03, HZ + 0.48), (0.26, 0.3, 0.6), rot=(-0.18, 0, 0), rng=rng, cuts=2, chips=3, edge_chips=2,
              runes=[RN(-Y, [(1, 1), (1, 2)], m=0.04, depth=0.03)], **K)
        block(loc, GOLD, (0, -Rl - 0.05, HZ + 0.66), (0.3, 0.34, 0.07), rot=(-0.18, 0, 0), bevel=0.015, chips=0, edge_chips=0, rng=rng)
        gem(loc, RUNE, (0, -Rl - 0.07, HZ + 0.86), 0.075, subdiv=1)
        block(loc, SD, (0, -Rl, HZ + 0.06), (0.32, 0.3, 0.3), rng=rng, chips=3, edge_chips=2, **K)
        for j in (-1, 0, 1):
            shard(loc, CR, (j * 0.09, -Rl - 0.14, HZ - 0.02), (j * 0.3, -1, -0.5), 0.13, 0.03, sides=4, rng=rng)
        az = 45 + 90 * k
        merge_part(p, loc, Matrix.Rotation(R_(az), 4, "Z"))
        piv = dvec(az) * Rl + Z * (HZ + 0.4)
        finish(p, root, piv, "orbit", Z, 0.03, SPD, k * 0.25, attack=dict(motion="lunge", axis=Z, amp=0.3), moss=0.4, ao_dist=0.6)
    for k in range(2):
        p = Part(f"{eid}_shard{k}"); rng = random.Random(1420 + k)
        c = dvec(100 + 180 * k) * 0.7 + Z * (0.95 + 0.25 * k)
        boulder(p, ST, c, (0.1, 0.09, 0.12), rng=rng, subdiv=1, cuts=4)
        gem(p, RUNE, c - Z * 0.09, 0.035, subdiv=0)
        finish(p, root, c, "orbit", Z, 0.06, -0.09, k * 0.5, ao_dist=0.3)
    meta(eid, 0.0)
    return root


# ============================================================================================= BLINKER (teleporter)
def build_blinker():
    eid = "blinker"; root = ae.make_root(eid); rng = random.Random(1501)
    B = Vector((0, 0.0, 0.72))
    p = Part(eid + "_core")
    sweep(p, CR, [B - Z * 0.36, B - Z * 0.12, B + Z * 0.14, B + Z * 0.38], [0.0, 0.06, 0.055, 0.0], th=0.025, normal=-Y,
          sides=4, tip_start=True, tip_end=True)
    gem(p, CORE, B - Y * 0.02, 0.05, subdiv=1, scale=(0.7, 0.5, 1.5))
    sweep(p, VOID, [Vector((0, 0.09, 0.3)), Vector((0.02, 0.1, 0.7)), Vector((0, 0.07, 1.12))], [0.07, 0.075, 0.0], th=0.05, sides=5)
    finish(p, root, B, "bob", Z, 0.03, 2.4, 0.0, attack=dict(motion="lunge", axis=-Y, amp=0.3), ao_dist=0.4)
    # two folded dagger blades around the slit (asymmetric: left tall and hooked over the top, right short and snapped)
    specs = (("bladeL", -1, [(-0.08, 0.03, 0.26), (-0.2, -0.02, 0.6), (-0.17, -0.05, 1.0), (-0.06, -0.04, 1.3), (0.07, 0.0, 1.42)],
              [0.05, 0.13, 0.14, 0.08, 0.0], 0.0),
             ("bladeR", 1, [(0.08, 0.03, 0.26), (0.19, -0.03, 0.55), (0.16, -0.06, 0.84), (0.12, -0.05, 0.98)],
              [0.05, 0.12, 0.1, 0.0], 0.5))
    for nm, s, pts, ws, ph in specs:
        p = Part(f"{eid}_{nm}"); rng = random.Random(1510 + s)
        pts = [Vector(q) for q in pts]
        nrm = Vector((s * 0.8, -0.6, 0)).normalized()
        sweep(p, VOID, pts, ws, th=0.035, normal=nrm, sides=4)
        inner = [q - Vector((s * 0.035, 0.035, 0)) for q in pts[:-1]]
        sweep(p, CR, inner, [w * 0.18 for w in ws[:-1]], th=0.012, normal=nrm, sides=4, tip_start=True)
        for k in (1, 2):
            shard(p, VOID, pts[k] + Vector((s * 0.06, 0.02, 0)), (s * 1.0, 0.3, 0.5), 0.12, 0.025, sides=4, rng=rng, flat=0.4)
        finish(p, root, pts[0], "swing", Y * s, 0.1, 0.9, ph, attack=dict(motion="swing", axis=Y * s, amp=0.45), ao_dist=0.4)
    for k, (base, d, L) in enumerate((((0.0, 0.1, 1.0), (0.1, 1.0, 0.7), 0.36), ((-0.04, 0.1, 0.55), (-0.6, 1.0, 0.2), 0.3))):
        p = Part(f"{eid}_fin{k}"); rng = random.Random(1520 + k)
        b = Vector(base); d = Vector(d).normalized()
        sweep(p, CR if k == 0 else VOID, [b, b + d * L * 0.5 + Z * 0.03, b + d * L], [0.03, 0.06, 0.0], th=0.01, normal=X, sides=4)
        finish(p, root, b, "swing", Z if k == 0 else X, 0.35, 3.3 - 0.6 * k, 0.3 * k, ao_dist=0.3)
    for k, az in enumerate((-40, 40, 180)):
        p = Part(f"{eid}_leg{k}"); rng = random.Random(1530 + k)
        d = dvec(az)
        hip = Vector((d.x * 0.08, d.y * 0.06 + 0.03, 0.34))
        sweep(p, VOID, [hip, hip + d * 0.2 + Z * 0.06, hip + d * 0.36 - Z * 0.15, d * 0.4 + Z * 0.0], [0.045, 0.04, 0.025, 0.0], sides=4)
        finish(p, root, hip, "scuttle", Z.cross(d), 0.35, 2.2, k / 3, ao_dist=0.3)
    p = Part(eid + "_shards"); rng = random.Random(1540)
    for k in range(3):
        c = dvec(70 + 120 * k) * 0.36 + Z * (0.55 + 0.25 * k)
        shard(p, VOID, c - Z * 0.05, (0.2, 0, 1), 0.12, 0.025, sides=4, rng=rng, sink=0.3)
        shard(p, CR, c + Z * 0.02, (-0.2, 0.1, -1), 0.07, 0.015, sides=4, rng=rng, sink=0.3)
    finish(p, root, B, "orbit", Z, 0.05, 0.35, 0.0, ao_dist=0.2)
    meta(eid, 0.0)
    return root


# ============================================================================================= DEVOURER (zone layer)
def build_devourer():
    eid = "devourer"; root = ae.make_root(eid); rng = random.Random(1601)
    p = Part(eid + "_body")
    profile = [(0.66, 0.2), (0.64, 0.38), (0.55, 0.48), (0.46, 0.45), (0.33, 0.33), (0.17, 0.22), (0.13, 0.12), (0.4, 0.06), (0.6, 0.1)]
    lathe(p, VOID, profile, 22, rmod=lambda a: 1.0 + 0.08 * math.sin(2 * a + 0.5) + 0.05 * math.sin(3 * a + 1.3),
          zmod=lambda a: 0.04 * math.sin(a * 2 + 2.0))
    for k, (az, sz) in enumerate(((115, 0.2), (150, 0.16), (95, 0.13))):   # lopsided growths
        d = dvec(az)
        egg(p, VOID, d * 0.6 + Z * 0.28, (sz, sz * 0.9, sz * 0.8), segs=8, rings=6, disp=0.12, seed=k + 1)
        gem(p, CR, d * (0.6 + sz * 0.8) + Z * (0.3 + sz * 0.2), sz * 0.25, subdiv=0)
    finish(p, root, Vector((0, 0, 0.3)), "pulse", Z, 0.03, 0.5, 0.0, attack=dict(motion="flare", axis=Z, amp=0.05), ao_dist=0.7)
    p = Part(eid + "_pit"); rng = random.Random(1602)
    gem(p, CORE, (0, 0, 0.2), 0.1, subdiv=1)
    for k in range(6):
        d = dvec(60 * k + 10)
        shard(p, CR, d * 0.1 + Z * 0.16, (d * 0.6 + Z).normalized(), 0.16 + 0.05 * (k % 2), 0.035, sides=4, rng=rng)
    band(p, CR, (0, 0, 0.28), Z, 0.24, 0.04, 0.03, segs=16)
    finish(p, root, Vector((0, 0, 0.2)), "pulse", Z, 0.12, 0.8, 0.0, attack=dict(motion="flare", axis=Z, amp=0.15), ao_dist=0.4)
    # hooked teeth: outer ring hooks inward over the pit, inner ring on the funnel wall (grind against each other)
    p = Part(eid + "_teethOuter"); rng = random.Random(1603)
    for k in range(10):
        if k == 6:
            continue   # missing tooth
        az = 36 * k + rng.uniform(-6, 6); d = dvec(az)
        rr = 0.5 * (1.0 + 0.08 * math.sin(2 * R_(az) + 0.5))
        L = rng.uniform(0.85, 1.15)
        pts = [d * rr + Z * 0.42, d * rr + Z * (0.42 + 0.16 * L), d * (rr - 0.07 * L) + Z * (0.42 + 0.29 * L),
               d * (rr - 0.18 * L) + Z * (0.42 + 0.33 * L), d * (rr - 0.27 * L) + Z * (0.42 + 0.27 * L)]
        sweep(p, ST, pts, [0.06, 0.05, 0.04, 0.025, 0.0], th=[0.045, 0.04, 0.03, 0.02, 0.0], normal=Z.cross(d), sides=5)
    finish(p, root, Vector((0, 0, 0.5)), "spin", Z, 0.0, 0.04, 0.0, attack=dict(motion="flare", axis=Z, amp=0.06), ao_dist=0.4)
    p = Part(eid + "_teethInner"); rng = random.Random(1604)
    for k in range(9):
        az = 40 * k + 20; d = dvec(az)
        rr = 0.36
        pts = [d * rr + Z * 0.33, d * (rr - 0.04) + Z * 0.43, d * (rr - 0.12) + Z * 0.44, d * (rr - 0.17) + Z * 0.38]
        sweep(p, ST, pts, [0.035, 0.03, 0.018, 0.0], sides=4)
    finish(p, root, Vector((0, 0, 0.35)), "spin", Z, 0.0, -0.07, 0.0, ao_dist=0.3)
    for k in range(6):
        p = Part(f"{eid}_tendril{k}"); rng = random.Random(1610 + k)
        az = 60 * k + 30 + rng.uniform(-8, 8); d = dvec(az)
        b = d * 0.5 + Z * 0.16
        pts = [b, d * 0.67 + Z * 0.19, d * 0.79 + Z * 0.1 + Z.cross(d) * 0.04, d * 0.85 + Z * 0.0]
        sweep(p, VOID, pts, [0.08, 0.065, 0.045, 0.0], th=[0.06, 0.05, 0.035, 0.0], sides=5)
        finish(p, root, b, "scuttle", Z.cross(d), 0.35, 1.3, 0.5 * (k % 2), ao_dist=0.4)
    meta(eid, 0.0)
    return root


# ============================================================================================= BROODRIFT (summoner)
def build_broodrift():
    eid = "broodrift"; root = ae.make_root(eid); rng = random.Random(1701)
    p = Part(eid + "_cocoon")
    CC = Vector((0.03, 0.06, 0.9)); SZ = (0.4, 0.36, 0.78)
    egg(p, VOID, CC, SZ, segs=12, rings=9, disp=0.1, disp_scale=2.0, seed=3.0, rot=(0.08, -0.06, 0), pinch=0.25)
    def front(z, x):
        t = max(-1.0, min(1.0, (z - CC.z) / SZ[2]))
        return Vector((CC.x + x, CC.y - SZ[1] * math.sqrt(max(0.0, 1 - t * t)) * (1 - 0.25 * max(0, t) ** 2) - 0.02, z))
    for s in (-1, 1):   # torn lips of the vertical tear
        pts = [front(z, s * (0.035 + 0.05 * math.sin(math.pi * (z - 0.38) / 1.0)) + (0.012 * s if i % 2 else 0)) for i, z in enumerate((0.38, 0.55, 0.72, 0.9, 1.08, 1.24, 1.38))]
        sweep(p, VOID, pts, [0.0, 0.04, 0.05, 0.055, 0.05, 0.04, 0.0], th=0.035, sides=5, tip_start=True, tip_end=True)
    for k in range(5):   # sickly glowing veins over the sac
        a0 = R_(60 + 55 * k)
        pts = []
        for i in range(5):
            z = CC.z + 0.5 - 0.22 * i + 0.05 * k
            t = (z - CC.z) / SZ[2]
            rr = math.sqrt(max(0.05, 1 - t * t))
            a = a0 + 0.18 * i * (1 if k % 2 else -1)
            pts.append(CC + Vector((math.sin(a) * SZ[0] * rr * 1.03, -math.cos(a) * SZ[1] * rr * 1.03, z - CC.z)))
        sweep(p, CR, pts, [0.0, 0.016, 0.014, 0.012, 0.0], sides=4, tip_start=True)
    finish(p, root, Vector((0, 0.05, 0.3)), "wobble", Z, 0.035, 0.35, 0.0, ao_dist=0.8)
    p = Part(eid + "_tear")
    pts = [front(z, 0.0) + Y * 0.01 for z in (0.4, 0.6, 0.85, 1.1, 1.36)]
    sweep(p, CR, pts, [0.0, 0.05, 0.065, 0.045, 0.0], th=0.02, normal=-Y, sides=4, tip_start=True, tip_end=True)
    gem(p, CORE, front(0.86, 0.0) + Y * 0.02, 0.06, subdiv=1, scale=(0.7, 0.5, 1.5))
    gem(p, CORE, front(1.1, 0.0) + Y * 0.02, 0.03, subdiv=0, scale=(0.7, 0.5, 1.5))
    finish(p, root, front(0.86, 0.0), "pulse", Z, 0.1, 0.9, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.12), ao_dist=0.3)
    pods = ((-60, 0.5, 0.24, 0.0), (35, 0.52, 0.2, 0.3), (160, 0.48, 0.27, 0.55), (-140, 0.46, 0.18, 0.8))
    for k, (az, rr, sz, ph) in enumerate(pods):
        p = Part(f"{eid}_pod{k}"); rng = random.Random(1710 + k)
        d = dvec(az)
        c = d * rr + Z * (sz * 0.9)
        egg(p, VOID, c, (sz * 0.85, sz * 0.8, sz), segs=9, rings=7, disp=0.12, seed=k + 7, rot=(0.25 * d.y, -0.25 * d.x, 0), pinch=0.2)
        gem(p, CR, c + d * sz * 0.75 + Z * sz * 0.15, sz * 0.32, subdiv=1, scale=(1, 1, 1.4))
        finish(p, root, Vector((c.x, c.y, 0.02)), "pulse", Z, 0.07, 0.6, ph, ao_dist=0.5)
    p = Part(eid + "_roots"); rng = random.Random(1720)
    for k in range(7):
        az = 360 / 7 * k + rng.uniform(-12, 12); d = dvec(az); side = Z.cross(d)
        L = 0.82 if k == 3 else rng.uniform(0.72, 0.8)
        pts = [d * 0.25 + Z * 0.2, d * 0.42 + Z * 0.12 + side * 0.04, d * 0.6 * L / 0.75 + Z * 0.04 - side * 0.03, d * L + Z * 0.0]
        sweep(p, VOID, pts, [0.06, 0.05, 0.03, 0.0], th=[0.045, 0.04, 0.025, 0.0], sides=5)
        if k % 2 == 0:
            gem(p, CR, d * 0.5 + Z * 0.1, 0.025, subdiv=0)
    finish(p, root, Vector((0, 0, 0.1)), "none", Z, 0.0, 0.0, 0.0, ao_dist=0.5)
    for k in range(3):
        p = Part(f"{eid}_seed{k}"); rng = random.Random(1730 + k)
        c = dvec(30 + 120 * k) * 0.66 + Z * (0.6 + 0.3 * k)
        egg(p, VOID, c, (0.055, 0.055, 0.075), segs=6, rings=5, disp=0.1, seed=k + 20)
        gem(p, CR, c - Y * 0.0 + Z * 0.045, 0.025, subdiv=0)
        finish(p, root, c, "orbit", Z, 0.06, 0.2 + 0.06 * k, k / 3, ao_dist=0.2)
    meta(eid, 0.0)
    return root


# ============================================================================================= PRISM CORE (barrier support)
def square_frame(part, mat, center, normal, half, bar, ref=None, plate_on=(0, 2), plate_r=0.1):
    """Square gimbal frame in the plane of `normal`, gold corner caps, hexagonal crystal plates projecting from chosen edges."""
    C = Vector(center); n = Vector(normal).normalized()
    u, w = ae.basis(n, ref)
    corners = [C + (u * sx + w * sy) * half for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    pts = []
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        pts += [a + (b - a) * 0.12, a + (b - a) * 0.88]
    sweep(part, mat, pts, bar, th=bar * 0.8, normal=n, sides=4, a0=math.pi / 4, closed=True)
    for c in corners:
        gem(part, GOLD, c, bar * 1.9, subdiv=0)
    for e in plate_on:
        a, b = corners[e], corners[(e + 1) % 4]
        mid = (a + b) / 2
        out = (mid - C).normalized()
        prism_ring(part, CR, mid + out * 0.035, plate_r, 0.035, sides=6, bevel=0.008, normal=out)
        prism_ring(part, GOLD, mid + out * 0.01, plate_r * 1.18, 0.02, sides=6, normal=out)


def build_prismcore():
    eid = "prismCore"; root = ae.make_root(eid); rng = random.Random(1801)
    C = Vector((0, 0, 1.3))
    p = Part(eid + "_prism")
    a0 = 0.3
    lo = [ring_pts(C - Z * 0.2, Z, [0.17] * 6, a0), ring_pts(C - Z * 0.07, Z, [0.19] * 6, a0), ring_pts(C - Z * 0.045, Z, [0.16] * 6, a0)]
    loft(p, CR, lo, tip_start=C - Z * 0.56)
    hi = [ring_pts(C + Z * 0.045, Z, [0.16] * 6, a0), ring_pts(C + Z * 0.07, Z, [0.19] * 6, a0), ring_pts(C + Z * 0.22, Z, [0.17] * 6, a0)]
    loft(p, CR, hi, tip_end=C + Z * 0.6)
    band(p, GOLD, C - Z * 0.36, Z, 0.085, 0.035, 0.05, segs=6)
    band(p, GOLD, C + Z * 0.38, Z, 0.085, 0.035, 0.05, segs=6)
    finish(p, root, C, "spin", Z, 0.0, 0.12, 0.0, ao_dist=0.4)
    p = Part(eid + "_core")
    gem(p, CORE, C, 0.17, subdiv=1, scale=(1, 1, 0.32))
    finish(p, root, C, "pulse", Z, 0.1, 1.0, 0.0, attack=dict(motion="flare", axis=Z, amp=0.04), ao_dist=0.3)
    frames = (("frameA", X, 0.49, Z, 0.1, (1, 3), 0.12), ("frameB", Y, 0.38, X, -0.13, (1, 3), 0.09), ("frameC", Z, 0.27, Y, 0.09, (0, 1, 2, 3), 0.06))
    for nm, n, half, spin_ax, spd, plates, pr in frames:
        p = Part(f"{eid}_{nm}")
        square_frame(p, MET, C, n, half, 0.024, ref=None, plate_on=plates, plate_r=pr)
        finish(p, root, C, "spin", spin_ax, 0.0, spd, 0.0, ao_dist=0.3)
    for k in range(2):
        p = Part(f"{eid}_mote{k}"); rng = random.Random(1810 + k)
        c = C + dvec(60 + 180 * k) * 0.615 + Z * (0.3 - 0.6 * k)
        shard(p, CR, c - Z * 0.05, Z, 0.1, 0.03, sides=4, rng=rng, sink=0.5, tip=0.5)
        shard(p, CR, c + Z * 0.05, -Z, 0.1, 0.03, sides=4, rng=rng, sink=0.5, tip=0.5)
        finish(p, root, c, "orbit", Z, 0.05, 0.22, 0.5 * k, ao_dist=0.2)
    meta(eid, 1.3)
    return root


# ============================================================================================= COLLAPSE WRAITH (endgame chaser)
def build_wraith():
    eid = "collapseWraith"; root = ae.make_root(eid); rng = random.Random(1901)
    C = Vector((0, -0.13, 1.0))
    p = Part(eid + "_core")
    gem(p, CORE, C, 0.09, subdiv=1)
    for k in range(7):
        a = TAU * k / 7 + 0.3
        d = Vector((math.cos(a) * 0.9, -0.55, math.sin(a) * 0.9)).normalized()
        shard(p, ETH, C + d * 0.05, d, 0.13 + 0.04 * (k % 2), 0.022, sides=4, rng=rng, sink=0.1)
    finish(p, root, C, "bob", Z, 0.05, 1.6, 0.0, attack=dict(motion="lunge", axis=-Y, amp=0.3), ao_dist=0.3)
    p = Part(eid + "_shroud"); rng = random.Random(1902)
    band(p, VOID, C + Y * 0.05, Y, 0.11, 0.05, 0.06, segs=10)
    for k in range(7):
        a = TAU * k / 7 + 0.1
        d = Vector((math.cos(a), 0, math.sin(a)))
        L = rng.uniform(0.43, 0.52) * (0.85 if d.z > 0.5 else 1.0)
        droop = -0.12 if d.z < 0 else -0.05
        pts = [C + d * 0.1 + Y * 0.03, C + d * 0.17 + Y * (L * 0.35), C + d * 0.2 + Y * (L * 0.7) + Z * droop * 0.5,
               C + d * (0.16 + rng.uniform(0, 0.08)) + Y * L + Z * droop]
        sweep(p, VOID, pts, [0.05, 0.085, 0.07, 0.0], th=0.016, normal=d, sides=4)
    finish(p, root, C + Y * 0.05, "wobble", Y, 0.08, 1.2, 0.0, ao_dist=0.3)
    for k in range(3):
        p = Part(f"{eid}_ribbon{k}"); rng = random.Random(1910 + k)
        x = (-0.08, 0.06, 0.0)[k]
        b = C + Vector((x, 0.12, -0.06 - 0.03 * k))
        pts = [b, b + Vector((x * 0.5, 0.12, -0.12)), b + Vector((-x * 0.4, 0.2, -0.3)), b + Vector((x, 0.26, -0.48)),
               b + Vector((x * 0.6, 0.3 - 0.03 * k, -0.62 + 0.08 * k))]
        sweep(p, ETH if k != 1 else VOID, pts, [0.02, 0.04, 0.035, 0.025, 0.0], th=0.008, normal=Y + X * 0.3, sides=4, twist=1.2)
        finish(p, root, b, "swing", Z if k != 1 else X, 0.3, 1.1 + 0.2 * k, k / 3, ao_dist=0.2)
    meta(eid, 1.0)
    return root


# ============================================================================================= SHATTERED GUARDIAN (Calamity boss)
def mask_half(part, mat, center, s, rng, W=0.7, Hh=0.8, depth=0.22, thick=0.14, tilt=0.0):
    """One half (s=-1 left / +1 right) of a curved face mask: vertical slices from chin to brow, front bulging forward at the
    centre line, cheek planes swept back. Closed solid (front + back surface per slice)."""
    C = Vector(center)
    tmp = Part("_m")
    rings = []
    zs = (-1.0, -0.7, -0.35, 0.0, 0.35, 0.7, 1.0)
    for zt in zs:
        wz = W * (0.42 + 0.58 * math.sqrt(max(0.0, 1 - ((zt - 0.25) / 1.25) ** 2)))   # narrow chin, wide brow
        brow = 0.06 if zt > 0.55 else 0.0
        front, back = [], []
        for i in range(5):
            u = i / 4
            x = s * wz * u
            y = -(depth + brow) * math.cos(u * math.pi / 2) - 0.02 * (1 - zt * zt)
            j = rng.uniform(-0.012, 0.012) if 0 < i < 4 else 0.0
            front.append(Vector((x, y + j, zt * Hh)))
            back.append(Vector((x * 0.92, y + thick, zt * Hh)))
        ring = front + list(reversed(back))
        rings.append(ring if s > 0 else list(reversed(ring)))
    loft(tmp, mat, rings)
    for _ in range(3):   # chipped rim
        nv = Vector((s * rng.uniform(0.4, 1), rng.uniform(-0.5, 0.2), rng.uniform(-1, 1))).normalized()
        ae._cut(tmp.bm, nv * (W * 0.85), nv, 0)
    merge_part(part, tmp, Matrix.Translation(C) @ Euler((0.05, tilt, 0)).to_matrix().to_4x4())


def build_boss():
    eid = "shatteredGuardian"; root = ae.make_root(eid)
    K = dict(bevel=0.09, chip_depth=0.26, disp=0.07, disp_scale=0.55)
    TC = Vector((0, 0.15, 4.3))
    # --- torso: chest plates broken open around a cavity
    p = Part(eid + "_torso"); rng = random.Random(9101)
    block(p, SD, TC + Vector((0, 0.55, 0.05)), (2.3, 0.72, 2.0), taper=(1.08, 1.0), rng=rng, cuts=4, chips=5, edge_chips=4,
          runes=[RN(Y, G5A)], **K)
    chest = ((-1, TC + Vector((-0.8, -0.2, 0.12)), (0.08, 0.05, -0.1), G7B),
             (1, TC + Vector((0.86, -0.26, 0.04)), (0.13, -0.12, 0.22), G7C))
    for s, c, rot, g in chest:
        block(p, ST, c, (0.95, 0.76, 1.55), rot=rot, taper=(1.12, 1.0), rng=rng, cuts=6, chips=5, edge_chips=4, runes=[RN(-Y, g)], **K)
        M = Euler(rot).to_matrix()
        block(p, GOLD, c + M @ Vector((0, -0.36, 0.72)), (1.02, 0.1, 0.09), rot=rot, bevel=0.025, chips=1, chip_depth=0.08, edge_chips=0, rng=rng)
        block(p, GOLD, c + M @ Vector((-s * 0.46, -0.36, 0.0)), (0.09, 0.1, 1.4), rot=rot, bevel=0.025, chips=1, chip_depth=0.08, edge_chips=0, rng=rng)
        for k in range(3):   # crystals erupting along the cavity edge
            zz = -0.45 + 0.45 * k
            b = c + M @ Vector((-s * 0.47, -0.2, zz))
            shard(p, CR, b, (-s * 0.9, -0.8, 0.4 + 0.3 * k), 0.42 + 0.12 * (k == 1), 0.07, rng=rng)
    block(p, ST, TC + Vector((0, 0.0, 1.06)), (1.5, 1.0, 0.44), taper=(0.9, 0.9), rng=rng, cuts=2, chips=4, edge_chips=3, **K)
    block(p, SD, TC + Vector((0, 0.12, -1.04)), (1.4, 0.95, 0.72), rot=(0, math.pi, 0), taper=(0.74, 0.8), rng=rng, cuts=2, chips=4, **K)
    block(p, GOLD, TC + Vector((0, 0.12, -0.66)), (1.48, 1.02, 0.1), bevel=0.025, chips=1, chip_depth=0.1, edge_chips=1, rng=rng)
    for z in (-0.5, 0.15, 0.75):   # glowing seams behind the cavity
        gem(p, RUNE, TC + Vector((0, 0.15, z)), 0.16, subdiv=1, scale=(1.6, 0.6, 0.6))
    cluster(p, CR, TC + Vector((0, 0.78, 0.85)), (0, 0.55, 1), 5, 1.25, 0.17, spread=0.55, rng=rng)
    finish(p, root, TC, "bob", Z, 0.08, 0.22, 0.0, attack=dict(motion="swing", axis=X, amp=-0.08), moss=0.35, ao_dist=2.5)
    # --- the core
    CC = TC + Vector((0, -0.5, 0.1))
    p = Part(eid + "_core"); rng = random.Random(9102)
    gem(p, CORE, CC, 0.5, subdiv=2, scale=(1, 0.8, 1.15))
    for k in range(8):
        a = TAU * k / 8 + 0.2
        d = Vector((math.cos(a), 0, math.sin(a)))
        shard(p, CORE if k % 2 else CR, CC + d * 0.38, (d - Y * 0.35).normalized(), 0.32 + 0.08 * (k % 3), 0.07, sides=5, rng=rng)
    finish(p, root, CC, "pulse", Z, 0.05, 0.5, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.35), ao_dist=0.8)
    # --- broken gold ring around the core
    p = Part(eid + "_coreRing"); rng = random.Random(9103)
    RC = CC - Y * 0.3
    for a0, a1 in ((10, 120), (140, 255), (275, 345)):
        pts = arc_pts(RC, -Y, 0.86, R_(a0), R_(a1), max(4, int((a1 - a0) / 10)), ref=Z)
        sweep(p, GOLD, pts, 0.1, th=0.08, normal=-Y, sides=4, a0=math.pi / 4, tip_end=False)
        for t in (0.3, 0.7):
            q = pts[int(t * (len(pts) - 1))]
            gem(p, RUNE, q - Y * 0.09, 0.07, subdiv=0)
        q = pts[len(pts) // 2]
        o = (q - RC).normalized()
        shard(p, GOLD, q + o * 0.06, o, 0.28, 0.06, sides=4, rng=rng, sink=0.2)
    finish(p, root, RC, "spin", -Y, 0.0, 0.08, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.25), ao_dist=0.5)
    # --- cracked mask with crown
    HC = Vector((0, -0.12, 5.95))
    p = Part(eid + "_mask"); rng = random.Random(9104)
    block(p, SD, HC + Vector((0, 0.38, 0.05)), (1.0, 0.8, 1.0), taper=(0.85, 0.9), rng=rng, cuts=2, chips=4, **K)
    for s in (-1, 1):   # the two halves of a split, curved face mask (right half slipped down and out)
        off = Vector((0.07, -0.02, -0.09)) if s > 0 else Vector((0, 0, 0))
        mask_half(p, GOLD, HC + off, s, rng, tilt=0.06 if s > 0 else 0.0)
        # deep eye socket + burning slanted slit
        ec = HC + off + Vector((s * 0.29, -0.21, 0.16))
        block(p, SD, ec + Y * 0.04, (0.4, 0.08, 0.2), rot=(0, s * 0.3, s * 0.32), bevel=0.02, chips=0, edge_chips=0, rng=rng)
        block(p, CORE, ec - Y * 0.03, (0.36, 0.05, 0.09), rot=(0, s * 0.3, s * 0.32), bevel=0.0, chips=0, edge_chips=0, rng=rng)
        shard(p, CR, HC + Vector((s * 0.5, 0.05, 0.5)), (s * 0.9, 0.2, 0.6), 0.5, 0.08, rng=rng)
    block(p, CORE, HC + Vector((0.035, -0.36, -0.05)), (0.035, 0.1, 1.2), rot=(0, 0.05, 0), bevel=0.0, chips=0, edge_chips=0, rng=rng)
    shard(p, ST, HC + Vector((0, -0.38, 0.35)), (0, -0.25, -1), 0.5, 0.06, sides=4, rng=rng, tip=0.5, flat=0.7, hint=Y)   # nose ridge
    gem(p, RUNE, HC + Vector((0, -0.4, 0.58)), 0.08, subdiv=1, scale=(1, 0.6, 1.3))
    CRW = HC + Vector((0, 0.1, 0.62))
    for a0, a1 in ((200, 300), (320, 520)):
        pts = arc_pts(CRW, Z, 0.5, R_(a0), R_(a1), 8)
        sweep(p, GOLD, pts, 0.05, th=0.08, normal=Z, sides=4, a0=math.pi / 4, tip_end=False)
    for k, (az, L) in enumerate(((-70, 0.55), (-35, 0.75), (0, 0.95), (35, 0.3), (70, 0.6), (120, 0.45), (-120, 0.5))):
        d = dvec(az)
        shard(p, GOLD if k != 2 else CR, CRW + d * 0.5, (d * 0.3 + Z).normalized(), L, 0.06 if k != 2 else 0.11, sides=4 if k != 2 else 6, rng=rng, sink=0.1)
    finish(p, root, HC - Z * 0.35, "wobble", Z, 0.03, 0.18, 0.1, attack=dict(motion="swing", axis=X, amp=0.22), moss=0.3, ao_dist=1.2)
    # --- great broken halo behind (stone band, gold rims, rune inlays, crown rays on the upper arc)
    HO = Vector((0, 1.05, 4.85)); RH = 2.25
    p = Part(eid + "_halo"); rng = random.Random(9105)
    for a0, a1 in ((12, 100), (116, 238), (254, 338)):
        n = max(4, int((a1 - a0) / 7))
        pts = arc_pts(HO, -Y, RH, R_(a0), R_(a1), n, ref=Z)
        sweep(p, SD, pts, 0.17, th=0.12, normal=Y, sides=4, a0=math.pi / 4, tip_end=False)
        for rr in (RH - 0.19, RH + 0.19):
            sweep(p, GOLD, arc_pts(HO, -Y, rr, R_(a0 + 1), R_(a1 - 1), n, ref=Z), 0.035, th=0.14, normal=Y, sides=4, a0=math.pi / 4, tip_end=False)
        for i in range(1, n, 2):
            q = pts[i]
            gem(p, RUNE, q - Y * 0.12, 0.06, subdiv=0, scale=(1, 0.5, 1))
    u, w = ae.basis(-Y, Z)
    for k, (deg, L) in enumerate(((50, 0.4), (68, 0.5), (90, 0.6), (112, 0.45), (130, 0.35), (160, 0.25), (25, 0.25))):
        a = R_(deg)
        o = u * math.cos(a) + w * math.sin(a)
        shard(p, CR if k % 2 == 0 else GOLD, HO + o * (RH + 0.15), o, L, 0.09 if k % 2 == 0 else 0.06, sides=5 if k % 2 == 0 else 4, rng=rng, sink=0.15)
    for k, deg in enumerate((108, 246)):   # broken-off chunks drifting at two gaps
        a = R_(deg)
        o = u * math.cos(a) + w * math.sin(a)
        block(p, SD, HO + o * (RH + 0.05), (0.32, 0.22, 0.3), rot=(0.3 * k, 0.5, a), rng=rng, chips=2, bevel=0.04, chip_depth=0.08)
    finish(p, root, HO, "wobble", Y, 0.035, 0.15, 0.0, ao_dist=1.0)
    p = Part(eid + "_haloInner"); rng = random.Random(9106)
    for a0, a1 in ((30, 160), (200, 330)):
        pts = arc_pts(HO + Y * 0.05, -Y, 1.85, R_(a0), R_(a1), int((a1 - a0) / 8), ref=Z)
        sweep(p, GOLD, pts, 0.05, th=0.05, normal=Y, sides=4, a0=math.pi / 4, tip_end=False)
        for i in range(2, len(pts) - 1, 3):
            gem(p, RUNE, pts[i] - Y * 0.06, 0.055, subdiv=0)
    finish(p, root, HO, "spin", Y, 0.0, -0.05, 0.0, ao_dist=0.4)
    # --- shoulders with crystal growths and floating upper-arm chunks
    for nm, s, ph in (("shoulderL", -1, 0.0), ("shoulderR", 1, 0.5)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(9110 + s)
        SC = Vector((s * 1.6, 0.2, 5.1))
        rot = (0.06 * s, -s * 0.22, 0.05 * s)
        block(p, ST, SC, (1.15, 1.3, 0.95), rot=rot, taper=(0.85, 0.9), rng=rng, cuts=4, chips=5, edge_chips=4, runes=[RN(X * s, G5B)], **K)
        M = Euler(rot).to_matrix()
        block(p, GOLD, SC + M @ Vector((0, 0, -0.44)), (1.2, 1.34, 0.1), rot=rot, bevel=0.025, chips=1, chip_depth=0.1, edge_chips=1, rng=rng)
        b = SC + Vector((s * 0.12, 0.12, 0.38))
        shard(p, CR, b, (s * 0.3, 0.15, 1), 1.5, 0.24, rng=rng)
        shard(p, CR, b + Vector((s * 0.3, -0.3, -0.05)), (s * 0.85, -0.35, 0.8), 0.95, 0.16, rng=rng)
        shard(p, CR, b + Vector((-s * 0.25, 0.3, -0.05)), (s * 0.05, 0.6, 1), 0.9, 0.15, rng=rng)
        shard(p, CR, b + Vector((s * 0.35, 0.35, -0.1)), (s * 1, 0.5, 0.5), 0.7, 0.12, rng=rng)
        shard(p, CR, b + Vector((-s * 0.15, -0.38, -0.05)), (s * 0.2, -0.7, 0.9), 0.6, 0.11, rng=rng, sides=5)
        gem(p, RUNE, (s * 1.95, 0.0, 4.68), 0.17, subdiv=1)
        finish(p, root, SC, "bob", Z, 0.1, 0.25, ph, moss=0.35, ao_dist=1.5)
    # --- the fists: massive detached forearms (attack: left slams forward-down, right swings up)
    for nm, s, atk in (("fistL", -1, dict(motion="lunge", axis=(0.2, -0.6, -0.77), amp=2.0)),
                       ("fistR", 1, dict(motion="swing", axis=(1, 0, 0), amp=-1.15))):
        p = Part(f"{eid}_{nm}"); rng = random.Random(9120 + s)
        EL = Vector((s * 1.8, -0.1, 4.5))
        gem(p, RUNE, EL, 0.24, subdiv=1)
        block(p, ST, EL + Vector((s * 0.15, -0.2, -0.6)), (0.72, 0.78, 1.0), rot=(0.45, s * 0.35, 0), taper=(1.12, 1.12), rng=rng, cuts=4,
              chips=5, edge_chips=4, runes=[RN(X * s, G5C)], **K)
        block(p, GOLD, EL + Vector((s * 0.24, -0.33, -0.95)), (0.82, 0.88, 0.14), rot=(0.45, s * 0.35, 0), bevel=0.03, chips=1, chip_depth=0.1, edge_chips=1, rng=rng)
        FC = EL + Vector((s * 0.22, -0.62, -1.25))
        block(p, SD, FC, (0.9, 0.96, 0.86), rot=(0.5, s * 0.2, 0), rng=rng, cuts=2, chips=6, edge_chips=4, **K)
        for j in range(4):
            x = FC.x + (j - 1.5) * 0.21
            boulder(p, ST, (x, FC.y - 0.42, FC.z + 0.12), (0.14, 0.12, 0.14), rng=rng, subdiv=1, cuts=3)
            shard(p, CR, (x, FC.y - 0.48, FC.z + 0.18), (0, -1, 0.45), 0.38 + 0.08 * (j % 2), 0.075, rng=rng, sides=5)
        shard(p, CR, EL + Vector((s * 0.36, 0.05, -0.5)), (s * 0.7, 0.3, 0.8), 0.6, 0.1, rng=rng)
        finish(p, root, EL, "bob", Z, 0.12, 0.3, 0.25 * (s + 1), attack=atk, moss=0.3, ao_dist=1.5)
    # --- lower fragment spine (the hover gap)
    p = Part(eid + "_lowerFrag"); rng = random.Random(9130)
    block(p, SD, (0.0, 0.15, 2.95), (0.95, 0.8, 0.55), rot=(0.1, 0.05, 0.3), rng=rng, chips=4, **K)
    block(p, ST, (0.05, 0.2, 2.35), (0.62, 0.58, 0.42), rot=(-0.15, 0.2, -0.4), rng=rng, chips=3, **K)
    boulder(p, SD, (-0.02, 0.2, 1.88), (0.26, 0.24, 0.24), rng=rng, subdiv=1, cuts=5)
    shard(p, CR, (0, 0.2, 2.0), -Z, 1.05, 0.2, rng=rng, sink=0.1)
    for s in (-1, 1):
        shard(p, CR, (s * 0.12, 0.22, 2.05), (s * 0.35, 0.1, -1), 0.6, 0.11, rng=rng, sink=0.1)
    for z in (3.32, 2.66, 2.12):
        gem(p, RUNE, (0, 0.18, z), 0.1, subdiv=1, scale=(1.2, 1.2, 0.7))
    finish(p, root, Vector((0, 0.15, 3.2)), "wobble", Z, 0.05, 0.2, 0.0, ao_dist=1.0)
    # --- orbiting debris ring
    for k, (rad, z0, spd) in enumerate(((2.38, 3.3, 0.05), (2.25, 3.85, -0.04), (2.42, 2.8, 0.035))):
        p = Part(f"{eid}_debris{k}"); rng = random.Random(9140 + k)
        for j in range(4):
            az = k * 30 + j * 90 + rng.uniform(-10, 10)
            c = dvec(az) * rad + Z * (z0 + rng.uniform(-0.2, 0.2))
            if j % 2 == 0:
                block(p, ST, c, (rng.uniform(0.36, 0.5), rng.uniform(0.3, 0.42), rng.uniform(0.3, 0.45)),
                      rot=(rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)), rng=rng, chips=3, bevel=0.04, chip_depth=0.1)
                gem(p, RUNE, c + Z * 0.0 - dvec(az) * 0.2, 0.05, subdiv=0)
            else:
                boulder(p, RK, c, (0.24, 0.2, 0.2), rng=rng, subdiv=1, cuts=4)
                shard(p, CR, c + Z * 0.1, (0.2, 0.1, 1), 0.3, 0.06, rng=rng, sides=5)
        finish(p, root, Vector((0, 0, z0)), "orbit", Z, 0.12, spd, k / 3, ao_dist=0.6, moss=0.3)
    meta(eid, 1.7)
    return root


BUILDERS = [("hexwisp", build_hexwisp), ("bloomwisp", build_bloomwisp), ("bulwark", build_bulwark), ("warden", build_warden),
            ("blinker", build_blinker), ("devourer", build_devourer), ("broodrift", build_broodrift),
            ("prismCore", build_prismcore), ("collapseWraith", build_wraith), ("shatteredGuardian", build_boss)]


# ============================================================================================= previews
def hide_all(roots, keep=()):
    for r in roots.values():
        ae.set_hidden(r, r not in keep)


def crowd(roots, layout, scale_data=True):
    """layout: list of (eid, (x, y), yaw or None, t) -> duplicates with motion applied. Returns duplicated roots."""
    dups = []
    for k, (eid, pos, yaw, t) in enumerate(layout):
        p = Vector((pos[0], pos[1], 0))
        y = math.atan2(p.x, -p.y) + math.pi if yaw is None else yaw
        nr, kids = ae.duplicate_enemy(roots[eid], f".g{k}", p, y)
        if scale_data:
            s = DATA_SCALE.get(eid, 1.0); nr.scale = (s, s, s)
        for c in kids:
            ae.apply_motion(c, t, 1.0, 0.0)
        dups.append(nr)
    return dups


def previews(roots):
    a2.preview_materials()
    sc = bpy.context.scene
    sc.render.resolution_percentage = 100
    allr = roots
    if "34" in PREVIEWS:
        tiles = []
        for eid, root in roots.items():
            hide_all(roots, keep=(root,))
            rmax, zmax, zmin = a2.measure(root)
            size = max(zmax - max(0.0, zmin) * 0.5, rmax * 2)
            tgt = (0, 0, (zmax + max(zmin, 0)) * 0.5)
            tiles.append(a2.render(f"_e2_{eid}_34", target=tgt, distance=size * 1.75 + 0.4, yaw_deg=35, pitch_deg=20, res=(720, 640), samples=16))
        ae.compose(tiles, os.path.join(aa.PREVIEW_DIR, "_e2_34_sheet.png"), cols=5)
    hide_all(roots, keep=tuple(roots.values()))
    if ONLY:
        return
    if "sheet" in PREVIEWS:
        rows = []
        for ri, order in enumerate((["collapseWraith", "blinker", "hexwisp", "bloomwisp", "prismCore", "REF", "bulwark", "broodrift", "devourer"],
                                    ["REF", "warden", "shatteredGuardian"])):
            hide_all(roots, keep=tuple(roots[k] for k in order if k != "REF"))
            x = 0.0; extra = []
            for k in order:
                w = 0.5 if k == "REF" else a2.measure(roots[k])[0]
                x += w
                if k == "REF":
                    extra.append(ae.capsule(location=(x, 0, 0)))
                else:
                    roots[k].location = (x, 0, 0)
                big = ri == 1
                extra.append(ae.label(k if k != "REF" else "1.8m", (x, -(w + 0.5), 0.02), size=0.5 if big else 0.2))
                x += w + (0.9 if big else 0.35)
            x -= (0.9 if ri == 1 else 0.35)
            zm = max(a2.measure(roots[k])[1] for k in order if k != "REF")
            rows.append(a2.render(f"_e2_sheet_row{ri}", target=(x / 2, 0, zm * 0.46), distance=max(x * 1.06, zm * 2.9 * 1.1), yaw_deg=6,
                                  pitch_deg=10, res=(2000, 700), ortho=True, samples=32))
            for o in extra:
                bpy.data.objects.remove(o, do_unlink=True)
            for k in order:
                if k != "REF":
                    roots[k].location = (0, 0, 0)
        ae.compose(rows, os.path.join(aa.PREVIEW_DIR, "enemies2_sheet.png"), cols=1)
    if "game" in PREVIEWS:
        hide_all(roots)
        rng = random.Random(21)
        layout = [("warden", (-4.6, 7.0), None, 0.3)]
        pop = [("hexwisp", 4), ("bloomwisp", 2), ("bulwark", 4), ("blinker", 4), ("devourer", 2), ("broodrift", 2),
               ("prismCore", 2), ("collapseWraith", 4)]
        placed = [Vector((-4.6, 7.0)), Vector((-3.4, 7.0)), Vector((0, 0))]
        for eid, n in pop:
            for i in range(n):
                for _ in range(60):
                    a = rng.uniform(-1.25, 1.25); d = rng.uniform(3.2, 10.5)
                    q = Vector((math.sin(a) * d, math.cos(a) * d + 1.0))
                    if all((q - o).length > 1.7 for o in placed):
                        break
                placed.append(q)
                layout.append((eid, (q.x, q.y), None, rng.uniform(0, 4)))
        dups = crowd(roots, layout)
        floor = a2.stone_floor(size=36, tile=1.2, center=(0, 6))
        cap = ae.capsule(location=(0, 0, 0))
        a2.render("enemies2_gameplay", drop_ground=True, target=(0, 4.5, 0.8), distance=17, yaw_deg=0, pitch_deg=42, res=(1600, 900), samples=32)
        bpy.data.objects.remove(cap, do_unlink=True); bpy.data.objects.remove(floor, do_unlink=True)
        for d in dups:
            ae.delete_hierarchy(d)
    if "boss" in PREVIEWS:
        hide_all(roots)
        boss = roots["shatteredGuardian"]
        ae.set_hidden(boss, False)
        floor = a2.stone_floor(size=40, tile=1.8, center=(0, 4), seed=11)
        cap = ae.capsule(location=(2.6, -4.6, 0))
        rim = [("AREA", (0, 6.5, 6.5), (R_(-60), 0, 0), 2500, (0.7, 0.45, 1.0), 6.0),
               ("POINT", (-3.0, -4.0, 2.0), (0, 0, 0), 300, (1.0, 0.7, 0.45), 1.0)]
        a2.render("boss_hero", drop_ground=True, extra_lights=rim, target=(0, 0, 3.9), distance=18.5, yaw_deg=-16, pitch_deg=-7,
                  res=(1600, 1000), samples=48)
        bpy.data.objects.remove(cap, do_unlink=True)
        cap = ae.capsule(location=(0.5, -6.5, 0))
        layout = [("blinker", (-3.0, -4.2), None, 0.4), ("hexwisp", (3.4, -3.6), None, 1.3), ("collapseWraith", (-1.8, -6.6), None, 2.0),
                  ("collapseWraith", (2.6, -7.4), None, 0.6), ("bulwark", (4.4, -1.8), None, 0.2)]
        dups = crowd(roots, layout)
        a2.render("boss_gameplay", drop_ground=True, target=(0, -1.5, 2.2), distance=26, yaw_deg=0, pitch_deg=42, res=(1600, 900), samples=32)
        for d in dups:
            ae.delete_hierarchy(d)
        bpy.data.objects.remove(cap, do_unlink=True); bpy.data.objects.remove(floor, do_unlink=True)
        hide_all(roots, keep=tuple(roots.values()))
    if "motion" in PREVIEWS:
        rows = []
        hide_all(roots)
        for eid, root in roots.items():
            rmax, zmax, zmin = a2.measure(root)
            sp = max(rmax * 2.4, 1.2)
            made = []
            for j, (t, at) in enumerate(((0.6, 0.0), (1.9, 0.0), (0.6, 1.0))):
                nr, kids = ae.duplicate_enemy(root, f".m{j}", ((j - 1) * sp, 0, 0))
                for c in kids:
                    ae.apply_motion(c, t, 1.0, at)
                made.append(nr)
            hgt = zmax + 0.4
            a2.render(f"_motion2_{eid}", target=(0, 0, hgt * 0.45), distance=max(sp * 3, hgt * 3.2 * 1.1), yaw_deg=28, pitch_deg=14,
                      res=(1500, 470), ortho=True, samples=16)
            rows.append(os.path.join(aa.PREVIEW_DIR, f"_motion2_{eid}.png"))
            for d in made:
                ae.delete_hierarchy(d)
        ae.compose(rows, os.path.join(aa.PREVIEW_DIR, "enemies2_motion.png"), cols=1)
        hide_all(roots, keep=tuple(roots.values()))


def main():
    aa.reset()
    # mathutils.noise.noise_vector (used by aa_enemy._noise_disp in boulder/block) is seeded randomly per process: pin it
    noise.seed_set(20261210)
    roots = {}
    for eid, fn in BUILDERS:
        if ONLY and eid not in ONLY:
            continue
        roots[eid] = fn()
    bpy.context.view_layer.update()
    entries = [a2.manifest_entry(eid, r) for eid, r in roots.items()]
    for e in entries:
        tgt = TARGET[e["id"]]
        flag = "" if abs(e["radius"] - tgt) <= 0.03 * tgt + 0.005 else f"  <-- radius off target {tgt}"
        mats = sorted({m.name for r in [roots[e["id"]]] for c in r.children for m in c.data.materials if m})
        bad = [m for m in mats if m not in a2.SUPPORTED]
        print(f"AA_ENEMY {e['id']:18s} tris={e['tris']:6d} parts={len(e['parts']):2d} r={e['radius']:.3f} (target {tgt}) "
              f"h={e['height']:.2f} bottom={e['bottom']:.2f} hover={e['hover']}{flag}{'  BAD MATS ' + str(bad) if bad else ''}")
        assert len(e["parts"]) <= 16, e["id"]
    if EXPORT:
        aa.export_glb("enemies2.glb", objs=list(roots.values()), apply=True)
        a2.write_manifest("enemies2.manifest.json", "enemies2.glb", entries)
    if RENDER:
        previews(roots)


main()
