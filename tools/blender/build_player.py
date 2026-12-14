"""ARCANE ASCENSION — player character "재의 순례자 (Ember Pilgrim)".

Hovering hooded construct-mage: deep hood with glowing eyes, broad scalloped mantle + high collar, layered coat whose
hem splits into long tattered tails, long split scarf behind, mana-core gem on the chest, slim leather-bracered arms,
tall staff topped by a broken golden ring holding a floating crystal.

Run (re-runnable, deterministic):
  blender --background --factory-startup --python tools/blender/build_player.py -- [--no-render] [--quick]
Outputs: public/assets/models/char_player.glb + char_player.manifest.json, previews in tools/blender/_cache/previews/.
"""
import sys, os, math, json, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy, bmesh
from mathutils import Vector, Matrix, Quaternion, Euler
import aa_common as aa
import aa_char as ac
from aa_char import smoothstep, lerp, interp, seg_weights, mix_weights, norm_top4, ring_dir

ARGS = aa.argv()
DO_RENDER = "--no-render" not in ARGS
FPS = 30
INF = 1e9
D = math.radians

# ------------------------------------------------------------------ rig layout (bone names are an engine contract)
J = {
    "root": ((0, 0, 0), (0, -0.0, 0.3)),
    "hips": ((0, 0, 0.95), (0, 0, 1.08)),
    "spine": ((0, 0, 1.08), (0, 0, 1.24)),
    "chest": ((0, 0, 1.24), (0, 0.005, 1.44)),
    "neck": ((0, 0.005, 1.44), (0, 0.01, 1.50)),
    "head": ((0, 0.01, 1.50), (0, 0.04, 1.80)),
    "shoulder.L": ((0.05, 0.02, 1.43), (0.20, 0.03, 1.42)),
    "upperarm.L": ((0.20, 0.03, 1.42), (0.31, 0.06, 1.17)),
    "forearm.L": ((0.31, 0.06, 1.17), (0.37, 0.00, 0.94)),
    "hand.L": ((0.37, 0.00, 0.94), (0.385, -0.02, 0.85)),
    "shoulder.R": ((-0.05, 0.02, 1.43), (-0.20, 0.03, 1.42)),
    "upperarm.R": ((-0.20, 0.03, 1.42), (-0.32, 0.07, 1.18)),
    "forearm.R": ((-0.32, 0.07, 1.18), (-0.38, -0.12, 1.03)),
    "hand.R": ((-0.38, -0.12, 1.03), (-0.40, -0.19, 1.00)),
}
STAFF_X, STAFF_Y, GRIP_Z = -0.40, -0.18, 1.00
J["staff"] = ((STAFF_X, STAFF_Y, GRIP_Z), (STAFF_X, STAFF_Y, GRIP_Z + 0.3))
PARENT = {"hips": "root", "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck",
          "shoulder.L": "chest", "upperarm.L": "shoulder.L", "forearm.L": "upperarm.L", "hand.L": "forearm.L",
          "shoulder.R": "chest", "upperarm.R": "shoulder.R", "forearm.R": "upperarm.R", "hand.R": "forearm.R",
          "staff": "hand.R"}
ROBE_Z = [0.92, 0.66, 0.40, 0.12]
ROBE_DIRS = {"front": 0.0, "left": 90.0, "back": 180.0, "right": 270.0}
ROBE_R = 0.22
for dn, ang in ROBE_DIRS.items():
    d = ring_dir(D(ang)) * ROBE_R
    for k in range(3):
        J[f"robe_{dn}_{k+1}"] = ((d.x, d.y, ROBE_Z[k]), (d.x, d.y, ROBE_Z[k + 1]))
        PARENT[f"robe_{dn}_{k+1}"] = "hips" if k == 0 else f"robe_{dn}_{k}"
CAPE_Z = [1.40, 1.14, 0.88, 0.62, 0.36]
CAPE_Y = 0.33
for k in range(4):
    J[f"cape_{k+1}"] = ((0, CAPE_Y, CAPE_Z[k]), (0, CAPE_Y, CAPE_Z[k + 1]))
    PARENT[f"cape_{k+1}"] = "chest" if k == 0 else f"cape_{k}"
BODY_BONES = ["root", "hips", "spine", "chest", "neck", "head", "shoulder.L", "upperarm.L", "forearm.L", "hand.L",
              "shoulder.R", "upperarm.R", "forearm.R", "hand.R", "staff"]
SIM_BONES = [f"robe_{d}_{k}" for d in ("front", "back", "left", "right") for k in (1, 2, 3)] + [f"cape_{k}" for k in (1, 2, 3, 4)]
BONES = BODY_BONES + SIM_BONES
ac.set_bone_order(BONES)

# ------------------------------------------------------------------ weight functions

def w_torso(z):
    return seg_weights(z, [("hips", -INF, 1.08), ("spine", 1.08, 1.24), ("chest", 1.24, 1.44), ("neck", 1.44, 1.50), ("head", 1.50, INF)], 0.04)


def w_robe(p):
    """Smooth azimuth x along-chain gradient for the robe tails (hips at the top)."""
    phi = math.degrees(math.atan2(p.x, -p.y)) % 360.0
    segs = seg_weights(-p.z, [("hips", -INF, -ROBE_Z[0]), ("1", -ROBE_Z[0], -ROBE_Z[1]), ("2", -ROBE_Z[1], -ROBE_Z[2]), ("3", -ROBE_Z[2], INF)], 0.11)
    order = ["front", "left", "back", "right"]
    i = int(phi // 90) % 4
    f = (phi - i * 90) / 90.0
    az = {order[i]: 1 - f, order[(i + 1) % 4]: f}
    out = {}
    for sk, sv in segs.items():
        if sk == "hips":
            out["hips"] = out.get("hips", 0) + sv
            continue
        for dn, av in az.items():
            out[f"robe_{dn}_{sk}"] = out.get(f"robe_{dn}_{sk}", 0) + sv * av
    return norm_top4(out)


def w_cape(z):
    return norm_top4(seg_weights(-z, [("chest", -INF, -CAPE_Z[0]), ("cape_1", -CAPE_Z[0], -CAPE_Z[1]), ("cape_2", -CAPE_Z[1], -CAPE_Z[2]),
                                      ("cape_3", -CAPE_Z[2], -CAPE_Z[3]), ("cape_4", -CAPE_Z[3], INF)], 0.09))


def w_mantle(p):
    sh = smoothstep(0.10, 0.34, abs(p.x)) * 0.55
    side = "shoulder.L" if p.x > 0 else "shoulder.R"
    nk = smoothstep(1.47, 1.56, p.z) * 0.3
    return norm_top4({"chest": max(0.0, 1 - sh - nk), side: sh, "neck": nk})


def outward_from_axis(axis_fn):
    def f(c, n):
        a = axis_fn(c.z)
        d = Vector((c.x - a[0], c.y - a[1], 0))
        return d.dot(n) >= 0
    return f


# ------------------------------------------------------------------ body parts
MANTLE_PROF = [(0.0, (0.0, 0.0)), (0.2, (0.45, -0.025)), (0.4, (0.78, -0.07)), (0.6, (0.93, -0.14)), (0.8, (0.99, -0.225)), (1.0, (1.0, -0.31))]
rng = random.Random(7)
parts = []  # (Part, build kwargs)


def coat_radius(z):
    return interp([(0.10, (0.45, 0.42)), (0.40, (0.355, 0.33)), (0.66, (0.27, 0.245)), (0.90, (0.20, 0.17)), (1.04, (0.155, 0.12))], z)


def tailed_skirt(name, z_top, z_split, rows_top, rows_bot, K, C, open_fn, tips, radius_fn, trail, kick, pleat, gold_edges,
                 front_gold=True, closed=False, seed=0, tipw=0.1, band_row=None):
    """Skirt whose lower part splits into K tapering tails. open_fn(t_all) -> half-angle (deg) of the front opening."""
    P = ac.Part(name)
    r2 = random.Random(seed)
    phase = [r2.uniform(0, 6.28) for _ in range(K)]
    uacc = 0.0
    for k in range(K):
        rings, wts = [], []
        nrows = rows_top + rows_bot
        z_tip = tips[k]
        for r in range(nrows + 1):
            if r <= rows_top:
                a = r / rows_top
                z = lerp(z_top, z_split, a)
                q = 0.0
                tall = a * 0.5
            else:
                q = (r - rows_top) / rows_bot
                z = lerp(z_split, z_tip, q)
                tall = 0.5 + 0.5 * q
            h = 0.0 if closed else D(open_fn(tall if r > rows_top else a * 0.5))
            W = (2 * math.pi - 2 * h) / K
            ck = h + (k + 0.5) * W
            frac = 1.0 - (1 - tipw) * (q ** 1.15)
            wob = math.sin(q * 3.4 + phase[k]) * q * D(5)
            ring = []
            for j in range(C + 1):
                s = j / C - 0.5
                phi = ck + s * W * frac + wob
                rx, ry = radius_fn(z)
                d = ring_dir(phi)
                bulge = pleat * (1 - 4 * s * s)
                rr = 1.0 + kick * q * q
                back = max(0.0, -math.cos(phi))
                p = Vector((d.x * (rx * rr + bulge), d.y * (ry * rr + bulge), z))
                p.y += trail * back * (q ** 1.6)
                p.z += 0.05 * back * (q ** 2) * trail / 0.2  # trailing tails lift slightly as they sweep back
                ring.append(p)
            rings.append(ring)
            wts.append([w_robe(p) for p in ring])

        def matfn(r, c, k=k):
            below = r >= rows_top
            if front_gold and not closed and ((k == 0 and c == 0) or (k == K - 1 and c == C - 1)):
                return "M_Gold"
            if gold_edges and below and (c == 0 or c == C - 1):
                return "M_Gold"
            if band_row is not None and r == band_row:
                return "M_Gold"
            return "M_ClothDark" if closed else "M_ClothBlue"
        ac.loft_rings(P, rings, wts, matfn, wrap=False, uoff=uacc)
        uacc += sum((rings[0][j + 1] - rings[0][j]).length for j in range(C)) * ac.UV_SCALE
    return P


def coat_tips():
    out = []
    K = 7
    for k in range(K):
        h = D(18)
        W = (2 * math.pi - 2 * h) / K
        ck = h + (k + 0.5) * W
        back = (1 - math.cos(ck)) / 2
        out.append(0.34 - 0.20 * back + (0.05 if k % 2 else -0.03))
    return out


def build_coat():
    P = tailed_skirt("coat", 1.04, 0.52, 10, 12, 7, 7, lambda t: lerp(3, 26, min(1, t * 1.6)), coat_tips(), coat_radius,
                     trail=0.16, kick=0.06, pleat=0.02, gold_edges=False, seed=3, tipw=0.2, band_row=9)
    parts.append((P, dict(weld=1e-4, outward=outward_from_axis(lambda z: (0, 0.0)), solidify=(0.012, "M_ClothDark", "M_ClothDark"))))


def build_underrobe():
    tips = [0.21 + (0.04 if k % 2 else 0.0) + 0.02 * math.sin(k * 2.1) for k in range(16)]
    rad = lambda z: tuple(v - 0.035 for v in coat_radius(z))
    P = tailed_skirt("underrobe", 1.0, 0.33, 8, 3, 16, 3, None, tips, rad, trail=0.05, kick=0.05, pleat=0.008,
                     gold_edges=False, closed=True, seed=5, tipw=0.25)
    parts.append((P, dict(weld=1e-4, outward=outward_from_axis(lambda z: (0, 0.0)), solidify=(0.008, "M_ClothDark", "M_ClothDark"))))


def build_torso():
    P = ac.Part("torso")
    tab = [(0.92, (0.150, 0.110, 0.0)), (1.04, (0.135, 0.100, 0.0)), (1.14, (0.150, 0.110, 0.0)), (1.26, (0.180, 0.125, 0.0)),
           (1.36, (0.190, 0.130, 0.0)), (1.44, (0.150, 0.110, 0.01)), (1.50, (0.075, 0.070, 0.01)), (1.57, (0.060, 0.060, 0.01))]
    zs = [1.57 - i * (1.57 - 0.92) / 15 for i in range(16)]
    rings, wts = [], []
    for z in zs:
        rx, ry, yo = interp(tab, z)
        ring = [Vector((ring_dir(D(360 * c / 20)).x * rx, ring_dir(D(360 * c / 20)).y * ry + yo, z)) for c in range(20)]
        rings.append(ring); wts.append([norm_top4(w_torso(z))] * 20)
    ac.loft_rings(P, rings, wts, lambda r, c: "M_ClothDark", wrap=True)
    # chest straps: two gold-edged leather bands from the shoulders converging on the core gem
    for sgn in (1, -1):
        pts = [Vector((sgn * 0.13, -0.10, 1.45)), Vector((sgn * 0.10, -0.135, 1.38)), Vector((sgn * 0.035, -0.142, 1.31))]
        ac.tube(P, ac.catmull(pts, 3), lambda s: (0.022, 0.006), lambda s, p: norm_top4(w_torso(p.z)),
                lambda s: "M_Leather", cols=6, up_hint=Vector((0, -1, 0)), cap_start=True, cap_end=True)
    parts.append((P, dict()))


def build_belt(straps=True):
    P = ac.Part("belt")
    rows = [(1.072, -0.008), (1.062, 0.0), (0.982, 0.0), (0.972, -0.008)]
    rings, wts = [], []
    for z, dr in rows:
        rx, ry = 0.152 + dr, 0.117 + dr
        rings.append([Vector((ring_dir(D(360 * c / 24)).x * rx, ring_dir(D(360 * c / 24)).y * ry, z)) for c in range(24)])
        wts.append([norm_top4(w_torso(z))] * 24)
    ac.loft_rings(P, rings, wts, lambda r, c: "M_Leather", wrap=True)
    # buckle: faceted gold plate with a crystal stud
    c0 = Vector((0, -0.128, 1.022))
    ring = []
    for i in range(8):
        a = 2 * math.pi * i / 8 + math.pi / 8
        ring.append(Vector((math.cos(a) * 0.045, 0, math.sin(a) * 0.04)))
    rings = [[c0 + v * 0.8 + Vector((0, -0.02, 0)) for v in ring], [c0 + v + Vector((0, -0.012, 0)) for v in ring], [c0 + v + Vector((0, 0.01, 0)) for v in ring]]
    ac.loft_rings(P, rings, [[norm_top4(w_torso(1.02))] * 8] * 3, lambda r, c: "M_Gold", wrap=True, cap_start=True, flip=True)
    gem(P, c0 + Vector((0, -0.024, 0)), 0.016, 0.012, 0.012, w_torso(1.02))
    # hanging straps on the left hip with gold tips
    for i, (x, l) in enumerate(((0.10, 0.26), (0.13, 0.20)) if straps else ()):
        pts = [Vector((x, -0.09, 0.99)), Vector((x + 0.01, -0.14, 0.92)), Vector((x + 0.015, -0.17, 0.99 - l))]
        ac.tube(P, ac.catmull(pts, 4), lambda s: (0.018, 0.005), lambda s, p: w_robe(p),
                lambda s: "M_Gold" if s > 0.86 else "M_Leather", cols=6, cap_start=True, cap_end=True)
    parts.append((P, dict()))


def gem(P, c, rx, rz, depth, wd, mat="M_CrystalCore", n=8, front=Vector((0, -1, 0))):
    wd = norm_top4(wd)
    ring = []
    for i in range(n):
        a = 2 * math.pi * i / n
        ring.append(P.v(c + Vector((math.cos(a) * rx, 0, math.sin(a) * rz)), wd))
    tip = P.v(c + front * depth, wd)
    back = P.v(c - front * depth * 0.35, wd)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        P.f([a, b, tip][::-1], mat, [(0, 0), (0.01, 0), (0.005, 0.01)])
        P.f([a, b, back], mat, [(0, 0), (0.01, 0), (0.005, 0.01)])


def build_core():
    P = ac.Part("core")
    c = Vector((0, -0.150, 1.300))
    wd = {"chest": 1.0}
    gem(P, c, 0.034, 0.052, 0.042, wd, n=6)
    # gold setting: lozenge frame + four rays
    pts = []
    for i in range(17):
        a = 2 * math.pi * i / 16
        pts.append(c + Vector((math.cos(a) * 0.046, 0.006, math.sin(a) * 0.066)))
    frame = pts[:-1]
    ac.loft_rings(P, [[p + Vector((0, 0, 0)) + (p - c).normalized() * 0.0 for p in frame],
                      [c + (p - c) * 1.22 + Vector((0, 0.004, 0)) for p in frame],
                      [c + (p - c) * 1.22 + Vector((0, 0.016, 0)) for p in frame]],
                  [[wd] * 16] * 3, lambda r, cc: "M_Gold", wrap=True)
    for ang, L in ((90, 0.075), (270, 0.06), (0, 0.05), (180, 0.05), (45, 0.035), (135, 0.035), (225, 0.03), (315, 0.03)):
        a = D(ang)
        dirv = Vector((math.cos(a), 0, math.sin(a)))
        base = c + Vector((dirv.x * 0.055, 0.004, dirv.z * 0.075))
        side = Vector((-dirv.z, 0, dirv.x)) * 0.012
        v0 = P.v(base + side, wd); v1 = P.v(base - side, wd); v2 = P.v(base + dirv * L + Vector((0, 0.004, 0)), wd)
        v3 = P.v(base + Vector((0, -0.008, 0)), wd)
        P.f([v0, v1, v3], "M_Gold"); P.f([v1, v2, v3], "M_Gold"); P.f([v2, v0, v3], "M_Gold")
    parts.append((P, dict()))


def build_mantle():
    P = ac.Part("mantle")
    K, C, R = 8, 6, 13
    prof = MANTLE_PROF
    rx0, rx1, ry0, ry1 = 0.095, 0.43, 0.09, 0.29
    cols = K * C + 1
    rings, wts = [], []
    for r in range(R):
        u = r / (R - 1)
        sc, dz = interp(prof, u)
        h = D(lerp(12, 30, u))
        ring = []
        for c in range(cols):
            phi = h + (2 * math.pi - 2 * h) * c / (cols - 1)
            k = min(K - 1, c // C); s = (c - k * C) / C - 0.5
            sn, cs = math.sin(phi), math.cos(phi)
            e = 0.72
            x = (rx0 + (rx1 - rx0) * sc) * math.copysign(abs(sn) ** e, sn)
            y = -(ry0 + (ry1 - ry0) * sc) * math.copysign(abs(cs) ** e, cs)
            z = 1.545 + dz - 0.03 * u * abs(sn)
            if u > 0.62:
                q = (u - 0.62) / 0.38
                z += -0.085 * q * max(0.0, 1 - abs(2 * s)) ** 1.3 + 0.012 * q * abs(2 * s)
            y += 0.02 * u  # mantle hangs a touch further back than front
            p = Vector((x, y, z))
            ring.append(p)
        rings.append(ring)
        wts.append([w_mantle(p) for p in ring])

    def matfn(r, c):
        k = min(K - 1, c // C); j = c - k * C
        if r == R - 2:
            return "M_Gold"
        if c == 0 or c == cols - 2:
            return "M_Gold"
        if r == R - 4 and j in (2, 3) and k % 2 == 0:
            return "M_Rune"
        return "M_ClothBlue"
    ac.loft_rings(P, rings, wts, matfn, wrap=False)
    parts.append((P, dict(outward=outward_from_axis(lambda z: (0, 0.0)), solidify=(0.014, "M_ClothDark", "M_ClothDark"))))

    # second, shorter over-layer (pauldron cowl) for a layered, armoured read
    P2 = ac.Part("cowl")
    R2 = 7
    rings, wts = [], []
    cols2 = 4 * 6 + 1
    for r in range(R2):
        u = r / (R2 - 1)
        h = D(lerp(16, 34, u))
        ring = []
        for c in range(cols2):
            phi = h + (2 * math.pi - 2 * h) * c / (cols2 - 1)
            k = min(3, c // 6); s = (c - k * 6) / 6 - 0.5
            sn, cs = math.sin(phi), math.cos(phi)
            sc, dz = interp(prof, u * 0.62)
            x = (0.11 + (0.47 - 0.11) * sc) * math.copysign(abs(sn) ** 0.7, sn)
            y = -(0.105 + (0.31 - 0.105) * sc) * math.copysign(abs(cs) ** 0.7, cs) + 0.015 * u
            z = 1.575 + dz * 1.05 - 0.035 * u * abs(sn)
            if u > 0.5:
                q = (u - 0.5) / 0.5
                z += -0.05 * q * max(0.0, 1 - abs(2 * s)) ** 1.2
            ring.append(Vector((x, y, z)))
        rings.append(ring)
        wts.append([w_mantle(p) for p in ring])
    ac.loft_rings(P2, rings, wts, lambda r, c: "M_Gold" if (r == R2 - 2 or c in (0, cols2 - 2)) else "M_ClothBlue", wrap=False)
    parts.append((P2, dict(outward=outward_from_axis(lambda z: (0, 0.0)), solidify=(0.012, "M_ClothDark", "M_ClothDark"))))


def build_collar():
    """Two upswept collar wings flanking the hood (open at the front and at the back)."""
    P = ac.Part("collar")
    R, cols = 6, 13
    for lo, hi in ((46.0, 150.0), (210.0, 314.0)):
        rings, wts = [], []
        for r in range(R):
            u = 1 - r / (R - 1)  # top -> down
            z0 = lerp(1.49, 1.63, u)
            rx = lerp(0.20, 0.275, u ** 1.3); ry = lerp(0.19, 0.25, u ** 1.3)
            ring = []
            for c in range(cols):
                f = c / (cols - 1)
                phi = D(lerp(lo, hi, f))
                d = ring_dir(phi)
                fr = 1 - f if lo < 180 else f  # 1 at the front edge of the wing
                z = z0 + u * (0.07 * fr ** 2 - 0.05 * (1 - fr) ** 1.5)
                ring.append(Vector((d.x * rx, d.y * ry + 0.03, z)))
            rings.append(ring)
            wts.append([norm_top4({"chest": 1 - 0.3 * u, "neck": 0.3 * u})] * cols)
        ac.loft_rings(P, rings, wts, lambda r, c: "M_Gold" if r == 0 or c in (0, cols - 2) else "M_ClothBlue", wrap=False)
    parts.append((P, dict(outward=outward_from_axis(lambda z: (0, 0.03)), solidify=(0.014, "M_ClothDark", "M_ClothDark"))))


HOOD_PATH = [(0.015, 1.43), (0.0, 1.55), (0.025, 1.64), (0.085, 1.71), (0.17, 1.765), (0.27, 1.805), (0.37, 1.835)]
HOOD_TOP = 1.80
HOOD_R = [(0.0, (0.15, 0.15)), (0.2, (0.19, 0.2)), (0.34, (0.19, 0.2)), (0.48, (0.145, 0.15)), (0.62, (0.10, 0.10)),
          (0.78, (0.055, 0.055)), (0.92, (0.022, 0.022)), (1.0, (0.006, 0.006))]
HOOD_OPEN = [(0.0, 36.0), (0.08, 52.0), (0.2, 60.0), (0.29, 48.0), (0.35, 26.0), (0.40, 0.0), (1.0, 0.0)]


def build_hood():
    P = ac.Part("hood")
    pts = ac.catmull([Vector((0, y, z)) for y, z in HOOD_PATH], 6)
    L = [0.0]
    for a, b in zip(pts, pts[1:]):
        L.append(L[-1] + (b - a).length)
    tot = L[-1]
    R, cols = 30, 41
    X = Vector((1, 0, 0))
    rings, wts, centres = [], [], []
    for r in range(R):
        u = 1 - r / (R - 1)  # tip -> base
        target = u * tot
        i = max(0, min(len(L) - 2, next((k for k in range(len(L) - 1) if L[k + 1] >= target), len(L) - 2)))
        f = (target - L[i]) / max(1e-6, L[i + 1] - L[i])
        p = pts[i].lerp(pts[i + 1], f)
        t = (pts[i + 1] - pts[i]).normalized()
        front = Vector((0, -t.z, t.y))
        rx, ry = interp(HOOD_R, u) if u < 0.999 else (0.0, 0.0)
        h = D(interp(HOOD_OPEN, u))
        ring = []
        for c in range(cols):
            phi = h + (2 * math.pi - 2 * h) * c / (cols - 1)
            edge = min(c, cols - 1 - c)
            brim = 0.028 * max(0.0, 1 - edge / 3.0) * smoothstep(0, D(20), h) if h > 0 else 0.0
            ring.append(p + X * math.sin(phi) * (rx + brim) + front * math.cos(phi) * (ry + brim))
        rings.append(ring); centres.append(p)
        nk = (1 - smoothstep(0.02, 0.14, u)) * 0.5
        wts.append([norm_top4({"head": 1 - nk, "neck": nk})] * cols)

    # fit the hood top to exactly HOOD_TOP (scale heights about the base), keeping proportions deterministic
    zmax = max(p.z for ring in rings for p in ring)
    k = (HOOD_TOP - HOOD_PATH[0][1]) / (zmax - HOOD_PATH[0][1])
    for ring in rings:
        for p in ring:
            p.z = HOOD_PATH[0][1] + (p.z - HOOD_PATH[0][1]) * k
    for p in centres:
        p.z = HOOD_PATH[0][1] + (p.z - HOOD_PATH[0][1]) * k

    def matfn(r, c):
        u = 1 - r / (R - 1)
        return "M_Gold" if (c in (0, cols - 2) and interp(HOOD_OPEN, u) > 1) else "M_ClothBlue"
    ac.loft_rings(P, rings, wts, matfn, wrap=False)

    def outward(cen, n):
        p = min(centres, key=lambda q: (q - cen).length)
        return (cen - p).dot(n) >= 0
    def thick(co):
        p = min(centres, key=lambda q: (q - co).length)
        return min(0.02, 0.3 * (co - p).length)
    parts.append((P, dict(weld=2e-4, outward=outward, solidify=(0.02, "M_ClothDark", "M_ClothDark", thick))))


def ellipsoid(P, c, rx, ry, rz, wd, mat, nu=12, nv=8, tilt=0.0):
    rings, wts = [], []
    for i in range(1, nv):
        th = math.pi * i / nv
        ring = []
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            x = math.sin(th) * math.cos(ph) * rx
            y = math.sin(th) * math.sin(ph) * ry
            z = math.cos(th) * rz + tilt * x
            ring.append(c + Vector((x, y, z)))
        rings.append(ring)
        wts.append([wd] * nu)
    idx = ac.loft_rings(P, rings, wts, lambda r, cc: mat, wrap=True, cap_start=True, cap_end=True, flip=True)
    return idx


def build_face():
    P = ac.Part("face")
    wd = {"head": 1.0}
    ellipsoid(P, Vector((0, 0.0, 1.565)), 0.13, 0.12, 0.135, wd, "M_ClothDark", 14, 9)
    for sgn in (1, -1):
        ellipsoid(P, Vector((sgn * 0.05, -0.116, 1.57)), 0.028, 0.01, 0.009, wd, "M_CrystalCore", 10, 5, tilt=sgn * 0.32)
    parts.append((P, dict()))


def arm_path(side):
    sx = 1 if side == "L" else -1
    sh = J[f"shoulder.{side}"]; ua = J[f"upperarm.{side}"]; fa = J[f"forearm.{side}"]; hd = J[f"hand.{side}"]
    pts = [Vector((sx * 0.13, 0.025, 1.43)), Vector(ua[0]), Vector(ua[1]), Vector(fa[1]), Vector(hd[1])]
    return pts


def build_arm(side):
    P = ac.Part(f"arm_{side}")
    pts = arm_path(side)
    sm = ac.catmull(pts, 7)
    L = [0.0]
    for a, b in zip(sm, sm[1:]):
        L.append(L[-1] + (b - a).length)
    tot = L[-1]
    # arc positions of joints
    def arc_of(p):
        best = min(range(len(sm)), key=lambda i: (sm[i] - Vector(p)).length)
        return L[best]
    sE = arc_of(J[f"upperarm.{side}"][1]); sW = arc_of(J[f"forearm.{side}"][1]); sS = arc_of(J[f"upperarm.{side}"][0])

    def rad(s):
        a = s * tot
        if a < sE - 0.03:
            return (0.068 + 0.01 * math.sin(min(1, a / sE) * math.pi), 0.066)
        if a < sE + 0.012:
            return (0.074, 0.074)
        if a < sW - 0.02:
            t = (a - sE) / (sW - sE)
            return (lerp(0.056, 0.044, t), lerp(0.05, 0.04, t))
        if a < sW + 0.005:
            return (0.05, 0.048)
        t = (a - sW) / (tot - sW)
        return (lerp(0.034, 0.022, t) + 0.016 * math.sin(t * math.pi), lerp(0.026, 0.016, t))

    def mat(s):
        a = s * tot
        if a < sE - 0.03:
            return "M_ClothBlue"
        if a < sE + 0.012:
            return "M_Gold"
        if abs(a - (sE + sW) / 2) < 0.012:
            return "M_Gold"
        if a < sW - 0.02:
            return "M_Leather"
        if a < sW + 0.005:
            return "M_Gold"
        return "M_Leather"

    def wfn(s, p):
        a = s * tot
        return norm_top4(seg_weights(a, [("chest", -INF, sS - 0.05), (f"shoulder.{side}", sS - 0.05, sS), (f"upperarm.{side}", sS, sE),
                                         (f"forearm.{side}", sE, sW), (f"hand.{side}", sW, INF)], 0.035))
    ac.tube(P, sm, rad, wfn, mat, cols=12, up_hint=Vector((0, -1, 0)), cap_start=True, cap_end=True)
    # thumb
    hd = J[f"hand.{side}"]
    h0, h1 = Vector(hd[0]), Vector(hd[1])
    sx = 1 if side == "L" else -1
    tb = [h0 + (h1 - h0) * 0.2 + Vector((-sx * 0.012, -0.022, 0)), h0 + (h1 - h0) * 0.6 + Vector((-sx * 0.02, -0.04, 0.0))]
    ac.tube(P, tb, lambda s: 0.012 * (1 - 0.4 * s), lambda s, p: {f"hand.{side}": 1.0}, lambda s: "M_Leather", cols=6, cap_start=True, cap_end=True)
    parts.append((P, dict()))


def coat_back_y(z):
    rx, ry = coat_radius(z)
    q = max(0.0, (0.52 - z) / (0.52 - 0.12))
    return ry * (1 + 0.06 * q * q) + 0.16 * (q ** 1.6) + 0.02


def mantle_back_y(z):
    tab = []
    for i in range(21):
        u = i / 20
        sc, dz = interp(MANTLE_PROF, u)
        tab.append((1.545 + dz, 0.09 + (0.29 - 0.09) * sc + 0.02 * u))
    tab.sort()
    return interp(tab, z)


def build_cape():
    """Broad cape draped from under the collar over the mantle back, splitting into three long tails."""
    P = ac.Part("cape")
    K, C = 2, 8
    z_top, z_edge, z_split = 1.50, 1.24, 0.74
    tips = [0.12, 0.20]
    rows_top, rows_bot = 14, 14
    hw_tab = [(0.74, 0.30), (1.0, 0.275), (1.24, 0.265), (1.36, 0.20), (1.50, 0.11)]
    uacc = 0.0
    for k in range(K):
        rings, wts = [], []
        for r in range(rows_top + rows_bot + 1):
            if r <= rows_top:
                z = lerp(z_top, z_split, r / rows_top); q = 0.0
            else:
                q = (r - rows_top) / rows_bot; z = lerp(z_split, tips[k], q)
            hw = interp(hw_tab, max(z, 0.8)) + 0.03 * q
            Wd = 2 * hw / K
            ck = -hw + (k + 0.5) * Wd
            frac = 1.0 - 0.88 * q ** 1.2
            ring = []
            for j in range(C + 1):
                s = j / C - 0.5
                x = ck + s * Wd * frac + (ck * 0.25 * q)
                if z >= z_edge:
                    y = mantle_back_y(z) + 0.022 - 0.55 * x * x
                else:
                    y = max(mantle_back_y(z_edge) + 0.022 - 0.75 * x * x, coat_back_y(z) + 0.03 - 0.6 * x * x)
                fold = smoothstep(1.3, 0.9, z)  # folds open up below the mantle
                y += 0.008 * (1 - 4 * s * s) + 0.02 * math.sin(q * 3 + k * 1.9) * q + fold * 0.022 * math.cos(x * 2 * math.pi / 0.17 * (1 + 0.25 * (1 - z)))
                ring.append(Vector((x, y, z)))
            rings.append(ring[::-1])
            wts.append([w_cape(p.z) for p in ring[::-1]])

        def matfn(r, c, k=k):
            cc = C - 1 - c  # rings reversed
            if r > 2 and ((k == 0 and cc == 0) or (k == K - 1 and cc == C - 1)):
                return "M_Gold"
            if r >= rows_top and (cc == 0 or cc == C - 1):
                return "M_Gold"
            return "M_ClothBlue"
        ac.loft_rings(P, rings, wts, matfn, wrap=False, uoff=uacc)
        uacc += 0.12
    parts.append((P, dict(weld=1e-4, outward=lambda c, n: n.y >= 0, solidify=(0.012, "M_ClothDark", "M_ClothDark"))))

    # emblem: gold ring with a glowing rune diamond, stitched on the upper cape
    E = ac.Part("emblem")
    zc = 1.10
    yc = max(mantle_back_y(z_edge) + 0.022, coat_back_y(zc) + 0.03) + 0.016
    c = Vector((0, yc, zc))
    wd = w_cape(zc)
    ring = [c + Vector((math.cos(2 * math.pi * i / 24) * 0.075, 0, math.sin(2 * math.pi * i / 24) * 0.095)) for i in range(25)]
    ac.tube(E, ring, lambda s: (0.012, 0.005), lambda s, p: wd, lambda s: "M_Gold", cols=4, up_hint=Vector((0, 1, 0)))
    dia = [c + Vector((0, -0.002, 0.075)), c + Vector((0.045, -0.002, 0)), c + Vector((0, -0.002, -0.075)), c + Vector((-0.045, -0.002, 0)), c + Vector((0, -0.002, 0.075))]
    ac.tube(E, dia, lambda s: (0.008, 0.003), lambda s, p: wd, lambda s: "M_Rune", cols=4, up_hint=Vector((0, 1, 0)))
    for sgn in (1, -1):
        ac.tube(E, [c + Vector((sgn * 0.095, -0.002, 0)), c + Vector((sgn * 0.17, -0.002, 0))], lambda s: (0.006 * (1 - 0.8 * s), 0.003),
                lambda s, p: wd, lambda s: "M_Gold", cols=4, up_hint=Vector((0, 1, 0)))
    parts.append((E, dict()))


# ------------------------------------------------------------------ staff
def build_staff():
    P = ac.Part("staff")
    W = {"staff": 1.0}
    X, Y = STAFF_X, STAFF_Y
    # shaft with gold fittings (ferrule, bands, crown)
    zs = [0.0, 0.02, 0.06, 0.10, 0.13, 0.16, 0.19, 0.4, 0.53, 0.55, 0.57, 0.8, 1.15, 1.22, 1.24, 1.26, 1.45, 1.47, 1.49, 1.6, 1.64, 1.68, 1.72, 1.76, 1.80, 1.83]
    pts = [Vector((X, Y, z)) for z in zs]
    gold_z = [(0.0, 0.19), (0.53, 0.57), (1.22, 1.26), (1.45, 1.49), (1.64, 1.83)]

    def rad(s):
        z = s * 1.83
        if z < 0.10:
            return lerp(0.004, 0.024, z / 0.10)
        if z < 0.19:
            return 0.024 if z < 0.16 else 0.02
        if any(a <= z <= b for a, b in gold_z[1:4]):
            return 0.023
        if z < 1.6:
            return lerp(0.017, 0.015, z / 1.6)
        return interp([(1.6, 0.016), (1.64, 0.022), (1.68, 0.02), (1.72, 0.026), (1.76, 0.034), (1.80, 0.03), (1.83, 0.016)], z)

    def mat(s):
        z = s * 1.83
        return "M_Gold" if any(a - 1e-4 <= z <= b + 1e-4 for a, b in gold_z) else "M_Wood"
    ac.tube(P, pts, rad, lambda s, p: W, mat, cols=8, up_hint=Vector((0, -1, 0)), cap_start=False, cap_end=True)
    # spiral gold wire around the upper shaft
    sp = []
    for i in range(49):
        t = i / 48
        z = lerp(1.28, 1.62, t)
        a = t * math.pi * 2 * 3
        sp.append(Vector((X + math.cos(a) * 0.019, Y + math.sin(a) * 0.019, z)))
    ac.tube(P, sp, lambda s: 0.0045, lambda s, p: W, lambda s: "M_Gold", cols=4, cap_start=True, cap_end=True)
    # leather grip wrap (under the hand)
    ac.tube(P, [Vector((X, Y, 0.86)), Vector((X, Y, 1.10))], lambda s: 0.0195, lambda s, p: W, lambda s: "M_Leather", cols=8, cap_start=True, cap_end=True)

    RC = Vector((X, Y, 2.0))  # ring centre (crystal floats here)
    RR = 0.18
    # three prongs rising from the crown to cradle the ring
    for k, ang in enumerate((90, 210, 330)):
        a = D(ang)
        dirv = Vector((math.cos(a), 0.0, 0.0)) if False else Vector((math.cos(a), math.sin(a), 0))
        p0 = Vector((X, Y, 1.80)) + dirv * 0.02
        p1 = Vector((X, Y, 1.86)) + dirv * 0.06
        p2 = RC + Vector((0, 0, -RR)) + dirv * 0.07 + Vector((0, 0, 0.03))
        p3 = RC + Vector((0, 0, -RR)) + dirv * 0.09 + Vector((0, 0, 0.09))
        ac.tube(P, ac.catmull([p0, p1, p2, p3], 4), lambda s: lerp(0.011, 0.002, s ** 1.2), lambda s, p: W, lambda s: "M_Gold", cols=5, cap_start=True, cap_end=True)
    # stem joining the crown to the bottom of the ring
    ac.tube(P, [Vector((X, Y, 1.80)), RC + Vector((0, 0, -RR - 0.005))], lambda s: lerp(0.014, 0.01, s), lambda s, p: W, lambda s: "M_Gold", cols=6, cap_start=True, cap_end=True)

    def arc(radius, a0, a1, n, plane, thick):
        pts = []
        for i in range(n + 1):
            a = D(lerp(a0, a1, i / n))
            if plane == "XZ":
                pts.append(RC + Vector((math.cos(a) * radius, 0, math.sin(a) * radius)))
            else:
                pts.append(RC + Vector((0, math.cos(a) * radius, math.sin(a) * radius)))
        return pts
    # main broken ring (front-facing XZ plane); gap at upper-left; ends taper to blades
    ring_pts = arc(RR, 125, 125 + 300, 48, "XZ", 0.02)
    ac.tube(P, ring_pts, lambda s: (lerp(0.004, 0.022, smoothstep(0, 0.09, s)) * (1 - 0.82 * smoothstep(0.9, 1.0, s)), 0.011),
            lambda s, p: W, lambda s: "M_Gold", cols=4, up_hint=Vector((0, -1, 0)), cap_start=True, cap_end=True)
    # outer spikes on the ring (sun-rays) for a distinct silhouette
    for ang in (60, 0, -60, 180, 240):
        a = D(ang)
        d = Vector((math.cos(a), 0, math.sin(a)))
        base = RC + d * (RR + 0.012)
        L = 0.07 if ang in (0, 180) else 0.05
        ac.tube(P, [base, base + d * L], lambda s: lerp(0.012, 0.001, s), lambda s, p: W, lambda s: "M_Gold", cols=4, cap_start=True, cap_end=True)
    # inner gyroscope arc (YZ plane), also broken
    ac.tube(P, arc(0.11, -60, 160, 28, "YZ", 0.01), lambda s: (0.008 * (1 - 0.7 * smoothstep(0.85, 1, s)) * (0.3 + 0.7 * smoothstep(0, 0.12, s)), 0.006),
            lambda s, p: W, lambda s: "M_Gold", cols=4, up_hint=Vector((1, 0, 0)), cap_start=True, cap_end=True)
    # floating crystal: elongated hexagonal bipyramid with a mid band
    n = 6
    top = P.v(RC + Vector((0, 0, 0.15)), W); bot = P.v(RC + Vector((0, 0, -0.115)), W)
    up_r, lo_r = [], []
    for i in range(n):
        a = 2 * math.pi * i / n + 0.3
        up_r.append(P.v(RC + Vector((math.cos(a) * 0.058, math.sin(a) * 0.058, 0.024)), W))
        lo_r.append(P.v(RC + Vector((math.cos(a) * 0.058, math.sin(a) * 0.058, -0.016)), W))
    for i in range(n):
        j = (i + 1) % n
        P.f([up_r[i], up_r[j], top], "M_CrystalCore", [(0, 0), (.01, 0), (.005, .01)])
        P.f([lo_r[j], lo_r[i], bot], "M_CrystalCore", [(0, 0), (.01, 0), (.005, .01)])
        P.f([lo_r[i], lo_r[j], up_r[j], up_r[i]], "M_CrystalCore", [(0, 0), (.01, 0), (.01, .01), (0, .01)])
    # two small orbiting shards
    for k, (ang, zz) in enumerate(((35, 0.06), (215, -0.04))):
        a = D(ang)
        c = RC + Vector((math.cos(a) * 0.11, math.sin(a) * 0.02, zz))
        t = P.v(c + Vector((0, 0, 0.03)), W); b = P.v(c + Vector((0, 0, -0.025)), W)
        rr = [P.v(c + Vector((math.cos(2 * math.pi * i / 4) * 0.012, math.sin(2 * math.pi * i / 4) * 0.012, 0)), W) for i in range(4)]
        for i in range(4):
            j = (i + 1) % 4
            P.f([rr[i], rr[j], t], "M_CrystalCore"); P.f([rr[j], rr[i], b], "M_CrystalCore")
    return P, RC


# ------------------------------------------------------------------ assemble

def make_armature():
    ad = bpy.data.armatures.new("PlayerRig")
    arm = bpy.data.objects.new("PlayerRig", ad)
    bpy.context.scene.collection.objects.link(arm)
    aa.select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for n in BONES:
        b = ad.edit_bones.new(n)
        b.head, b.tail = Vector(J[n][0]), Vector(J[n][1])
        b.roll = 0.0
        b.use_deform = n != "root"
        eb[n] = b
    for n, p in PARENT.items():
        eb[n].parent = eb[p]
        eb[n].use_connect = (eb[n].head - eb[p].tail).length < 1e-5 and not n.startswith("staff")
    bpy.ops.object.mode_set(mode="OBJECT")
    ad.display_type = "STICK"
    return arm


def finish_object(P, bm_kwargs, arm):
    bm = P.build(**bm_kwargs)
    ob = ac.part_object(P, bm, BONES)
    return ob


def build_all():
    aa.reset()
    sc = bpy.context.scene
    sc.render.fps = FPS
    arm = make_armature()
    build_coat(); build_underrobe(); build_torso(); build_belt(); build_core(); build_mantle(); build_collar()
    build_hood(); build_face(); build_arm("L"); build_arm("R"); build_cape()
    objs = [finish_object(P, kw, arm) for P, kw in parts]
    body = aa.join(objs, "Player_Body")
    sP, RC = build_staff()
    staff = finish_object(sP, dict(), arm)
    staff.name = staff.data.name = "Player_Staff"
    for ob in (body, staff):
        # drop unused material slots
        used = {p.material_index for p in ob.data.polygons}
        aa.select_only(ob)
        for i in reversed(range(len(ob.material_slots))):
            if i not in used:
                ob.active_material_index = i
                bpy.ops.object.material_slot_remove()
        aa.compute_masks(ob, ao_samples=24, ao_dist=0.6, moss=0.0, ground_ao=True)
        # moss channel unused on characters -> zero it (B), keep R AO, G wear, A emissive
        col = ob.data.color_attributes["Col"]
        for d in col.data:
            r, g, b, a = d.color
            d.color = (r, g, 0.0, a)
        ob.parent = arm
        mod = ob.modifiers.new("Armature", "ARMATURE"); mod.object = arm
    # sockets parented to bones
    sockets = {"SOCKET_staff_tip": ("staff", RC), "SOCKET_core": ("chest", Vector((0, -0.17, 1.30))), "SOCKET_head": ("head", Vector((0, -0.02, 1.62)))}
    bpy.context.view_layer.update()
    for name, (bone, pos) in sockets.items():
        e = aa.add_empty(name, (0, 0, 0))
        e.empty_display_size = 0.08
        e.parent = arm; e.parent_type = "BONE"; e.parent_bone = bone
        bpy.context.view_layer.update()
        e.matrix_world = Matrix.Translation(pos)
    bpy.context.view_layer.update()
    return arm, body, staff, sockets


# ------------------------------------------------------------------ animation (armature-frame euler deltas, degrees)
N = {}  # neutral

def idle(t):
    ph = 2 * math.pi * t / 2.0
    s = math.sin(ph)
    return {
        "root@loc": (0, 0, 0.035 * s),
        "hips": (1.5 * s, 0, 2 * math.sin(ph + 0.6)),
        "spine": (-1.5 * s, 0, 0),
        "chest": (-2.5 * s, 0, -1.5 * math.sin(ph + 0.6)),
        "head": (2 * math.sin(ph - 0.8), 0, 2 * math.sin(ph + 0.4)),
        "upperarm.L": (4 * math.sin(ph - 0.5), -3 - 2 * s, 0),
        "forearm.L": (-8 - 4 * math.sin(ph - 1.0), 0, 0),
        "upperarm.R": (-2 * s, 1.5 * s, 0),
        "forearm.R": (2 * math.sin(ph - 0.7), 0, 0),
        "staff": (2.5 * math.sin(ph - 1.2), 3 * math.sin(ph - 0.3), 0),
    }


# NOTE: "staff" values are absolute armature-space rotations (solved in world space, Z applied first);
#       "staff@loc" is a world offset of the grip, "staff@abs"/"staff@absw" pin the grip to a world point.

def move(t):
    ph = 2 * math.pi * t / 1.0
    s = math.sin(ph)
    return {
        "root@loc": (0, 0, 0.02 + 0.025 * math.sin(2 * ph)),
        "hips": (18 + 1.5 * math.sin(2 * ph), 0, 4 * s),
        "spine": (4, 0, -3 * s),
        "chest": (2 - 1.5 * math.sin(2 * ph), 0, -3 * s),
        "neck": (-6, 0, 0),
        "head": (-10, 0, 1.5 * s),
        "shoulder.L": (6, 0, 0),
        "upperarm.L": (42 + 6 * s, -14, 0),
        "forearm.L": (-18 - 6 * s, 0, 0),
        "hand.L": (20, 0, 0),
        "shoulder.R": (4, 0, 0),
        "upperarm.R": (-12 + 4 * s, 10, 0),
        "forearm.R": (-20, 0, 10),
        "staff": (68 + 3 * math.sin(2 * ph + 0.5), 0, -8),
    }


def cast(t):
    rest = {"staff": (0, 0, 0)}
    wind = {"hips": (-4, 0, -8), "chest": (-6, 0, -14), "upperarm.R": (20, 18, 0), "forearm.R": (-25, 0, 0), "staff": (-18, 0, 0),
            "upperarm.L": (-10, -12, 0), "head": (2, 0, 6)}
    thrust = {"root@loc": (0, -0.06, 0), "hips": (10, 0, 10), "chest": (6, 0, 22), "head": (-4, 0, -10),
              "upperarm.R": (-72, 10, -12), "forearm.R": (-15, 0, 0), "hand.R": (-10, 0, 0), "staff": (84, 0, -6),
              "upperarm.L": (24, -22, 0), "forearm.L": (-20, 0, 0)}
    keys = [(0, rest), (0.12, wind), (0.2, thrust), (0.28, thrust), (0.5, rest)]
    return ac.keyed_track(keys, t)


def castbig(t):
    # 집중 시전은 두 팔을 바깥으로 열고 지팡이 손잡이가 큰 후드 옆을 지나도록 한다.
    rest = {}
    gather = {"root@loc": (0, 0, -0.07), "hips": (10, 0, 0), "spine": (8, 0, 0), "chest": (10, 0, 0), "head": (-8, 0, 0),
              "upperarm.L": (-30, -8, -10), "forearm.L": (-50, 0, 0), "upperarm.R": (-25, 16, 0), "forearm.R": (-40, 0, 0), "staff": (-10, -5, 0)}
    burst = {"root@loc": (0, 0, 0.16), "hips": (-2, 0, 0), "spine": (-3, 0, 0), "chest": (-6, 0, 0), "neck": (2, 0, 0), "head": (4, 0, 0),
             "shoulder.L": (0, -12, 0), "upperarm.L": (-15, -88, 0), "forearm.L": (-10, -20, 0), "hand.L": (0, -20, 0),
             "shoulder.R": (0, 7, 0), "upperarm.R": (-12, 84, 0), "forearm.R": (-5, 21, 0), "staff": (-4, -7, 0)}
    hold = ac.add_pose(burst, {"root@loc": (0, 0, 0.02), "upperarm.L": (0, -5, 0), "upperarm.R": (0, 5, 0)})
    keys = [(0, rest), (0.28, gather), (0.42, burst), (0.92, hold), (1.2, rest)]
    return ac.keyed_track(keys, t)


def dash(t):
    rest = {}
    pose = {"root@loc": (0, 0, -0.06), "hips": (36, 0, 0), "spine": (8, 0, 0), "chest": (4, 0, 0), "neck": (-12, 0, 0), "head": (-16, 0, 0),
            "shoulder.L": (10, 0, 0), "upperarm.L": (62, -10, 0), "forearm.L": (-10, 0, 0), "hand.L": (20, 0, 0),
            "shoulder.R": (10, 0, 0), "upperarm.R": (50, 12, 0), "forearm.R": (-30, 0, 0), "staff": (-72, 0, 6)}
    keys = [(0, rest), (0.07, pose), (0.25, pose), (0.35, rest)]
    return ac.keyed_track(keys, t)


def hit(t):
    rest = {}
    pose = {"root@loc": (0, 0.08, 0.03), "hips": (-10, 0, 6), "spine": (-6, 0, 0), "chest": (-8, 0, 8), "neck": (-4, 0, 0), "head": (-8, 0, -12),
            "upperarm.L": (-25, -35, 0), "forearm.L": (-30, 0, 0), "upperarm.R": (-15, 25, 0), "forearm.R": (-15, 0, 0), "staff": (-16, 12, 0)}
    keys = [(0, rest), (0.06, pose), (0.12, ac.blend_pose(pose, rest, 0.25)), (0.3, rest)]
    return ac.keyed_track(keys, t, ease=lambda x: ac.ease_out(x, 2))


DROP = (-0.05, -0.62, 0.045)


def death(t):
    A = {"staff@abs": DROP}
    rest = dict(A)
    rear = dict(A, **{"root@loc": (0, 0.06, 0.08), "hips": (-12, 0, 0), "chest": (-18, 0, 0), "head": (-30, 0, 0),
                      "upperarm.L": (-20, -40, 0), "forearm.L": (-20, 0, 0), "upperarm.R": (-10, 35, 0), "staff": (-12, 14, 0)})
    slump = dict(A, **{"root@loc": (0, 0.0, -0.38), "hips": (22, 0, 6), "spine": (18, 0, 0), "chest": (16, 0, 0), "neck": (10, 0, 0), "head": (22, 0, 10),
                       "shoulder.L": (6, 0, 0), "upperarm.L": (-25, 6, 0), "forearm.L": (-20, 0, 0), "hand.L": (10, 0, 0),
                       "shoulder.R": (6, 0, 0), "upperarm.R": (-20, -6, 0), "forearm.R": (-20, 0, 0),
                       "staff": (4, -45, 30), "staff@absw": (0.45, 0, 0)})
    final = dict(slump)
    final.update({"root@loc": (0, -0.04, -0.52), "hips": (30, 0, 8), "spine": (22, 0, 0), "chest": (20, 0, 0), "neck": (12, 0, 0), "head": (26, 0, 14),
                  "upperarm.L": (-10, 20, 0), "forearm.L": (-15, 0, 0), "upperarm.R": (-5, -20, 0),
                  "staff": (0, -90, 90), "staff@absw": (1.0, 0, 0)})
    keys = [(0, rest), (0.22, rear), (0.75, slump), (1.15, final), (1.6, final)]
    return ac.keyed_track(keys, t)


def victory(t):
    rest = {}
    plant = {"root@loc": (0, 0, -0.03), "hips": (-3, 0, 0), "chest": (-8, 0, 0), "head": (-6, 0, 0),
             "upperarm.R": (-8, -4, 0), "forearm.R": (20, 0, 0), "staff": (0, 0, 0), "staff@loc": (0, 0, -0.06),
             "upperarm.L": (0, -10, 0), "forearm.L": (-30, 0, 0)}
    lift = {"root@loc": (0, 0, 0.14), "hips": (-2, 0, 0), "spine": (-3, 0, 0), "chest": (-6, 0, 0), "neck": (0, 0, 0), "head": (-2, 0, 0),
            "shoulder.R": (0, 14, 0), "upperarm.R": (-10, 128, 0), "forearm.R": (0, 22, 0), "staff": (0, -12, 0),
            "shoulder.L": (0, -8, 0), "upperarm.L": (10, -42, 0), "forearm.L": (-25, 0, 0)}
    lift2 = ac.add_pose(lift, {"root@loc": (0, 0, 0.03), "head": (-4, 0, 0), "staff": (0, -3, 0)})
    keys = [(0, rest), (0.35, plant), (0.9, plant), (1.4, lift), (2.0, lift2), (2.5, lift)]
    return ac.keyed_track(keys, t)


CLIPS = [("Idle", 2.0, True, idle), ("Move", 1.0, True, move), ("Cast", 0.5, False, cast), ("CastBig", 1.2, False, castbig),
         ("Dash", 0.35, False, dash), ("Hit", 0.3, False, hit), ("Death", 1.6, False, death), ("Victory", 2.5, False, victory)]
SHEET_T = {"Idle": 0.5, "Move": 0.25, "Cast": 0.22, "CastBig": 0.7, "Dash": 0.15, "Hit": 0.06, "Death": 1.6, "Victory": 1.9}


def bake_all(arm):
    acts = {}
    for name, dur, loop, fn in CLIPS:
        acts[name] = ac.bake_action(arm, name, dur, FPS, fn, BODY_BONES, world_bones=("staff",))
    arm.animation_data.action = None
    ac.apply_pose(arm, {})
    return acts


# ------------------------------------------------------------------ main

def main():
    arm, body, staff, sockets = build_all()
    acts = bake_all(arm)
    tris = aa.tri_count([body, staff])
    bb = [body.matrix_world @ Vector(c) for c in body.bound_box]
    height = max(v.z for v in bb)
    print(f"AA_PLAYER tris={tris} height={height:.3f}")

    # export
    path = aa.export_glb("char_player.glb", [arm], animations=True)
    removed = ac.strip_anim_channels(path, lambda n: n.startswith("robe_") or n.startswith("cape_"))
    js, _ = ac.read_glb(path)
    nodes = js["nodes"]
    joints = [nodes[j]["name"] for j in js["skins"][0]["joints"]] if js.get("skins") else []
    anims = []
    loops = {n: l for n, _, l, _ in CLIPS}
    for a in js.get("animations", []):
        dur = 0.0
        for smp in a["samplers"]:
            acc = js["accessors"][smp["input"]]
            dur = max(dur, acc.get("max", [0])[0])
        anims.append({"name": a["name"], "duration": round(dur, 4), "loop": loops.get(a["name"], False), "channels": len(a["channels"])})
    sock = [n["name"] for n in nodes if n.get("name", "").startswith("SOCKET_")]
    manifest = {"file": "char_player.glb", "tris": tris, "height": round(height, 3), "bones": joints,
                "animations": [{k: v for k, v in a.items() if k != "channels"} for a in anims], "sockets": sock,
                "materials": [m["name"] for m in js.get("materials", [])], "front": "+Z", "hoverHeight": 0.15}
    with open(os.path.join(aa.MODELS_DIR, "char_player.manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print("AA_GLB", json.dumps({"removed_sim_channels": removed, "anims": anims, "joints": len(joints), "sockets": sock,
                                "meshes": [m["name"] for m in js["meshes"]], "skins": len(js.get("skins", []))}))
    if not DO_RENDER:
        return
    if "--pose" in ARGS:  # debug: --pose <Clip> <time> <yaw>
        i = ARGS.index("--pose")
        clip, tt, yaw = ARGS[i + 1], float(ARGS[i + 2]), float(ARGS[i + 3])
        arm.animation_data.action = acts[clip]
        bpy.context.scene.frame_set(int(round(tt * FPS)))
        ac.render_view(f"_dbg_{clip}", (0, 0, 1.2), 3.6, yaw, 10, res=(640, 800), vfov=30)
        return

    # ---------------- review renders
    T = (0, 0, 1.0)
    ac.render_view("player_front", T, 4.6, 0, 6, res=(720, 900), vfov=30)
    ac.render_view("player_34", T, 4.6, 35, 14, res=(720, 900), vfov=30)
    ac.render_view("player_back", T, 4.6, 180, 10, res=(720, 900), vfov=30)
    ac.render_view("player_side", T, 4.6, 90, 6, res=(720, 900), vfov=30)
    ac.render_view("player_gamecam", (0, 0, 0.9), 25, 200, 42, res=(1280, 720), vfov=40)
    ac.render_view("player_gamecam12", (0, 0, 0.9), 12, 200, 42, res=(1280, 720), vfov=40)
    ac.render_view("player_gamecam12_side", (0, 0, 0.9), 12, 280, 42, res=(1280, 720), vfov=40)
    # Move pose from the game camera (most common in play)
    arm.animation_data.action = acts["Move"]; bpy.context.scene.frame_set(8)
    ac.render_view("player_gamecam12_move", (0, 0, 0.9), 12, 200, 42, res=(1280, 720), vfov=40)
    # pose sheet
    paths = []
    for name, dur, loop, fn in CLIPS:
        arm.animation_data.action = acts[name]
        bpy.context.scene.frame_set(int(round(SHEET_T[name] * FPS)))
        paths.append(ac.render_view(f"_pose_{name}", (0, 0, 1.0), 5.2, 35, 12, res=(420, 560), vfov=32))
    ac.composite(paths, os.path.join(aa.PREVIEW_DIR, "player_poses.png"), 4)
    # robe / cape spring test: swing the sim chains as the engine would
    arm.animation_data.action = None
    pose = {}
    for k in (1, 2, 3):
        pose[f"robe_back_{k}"] = (16, 0, 0)
        pose[f"robe_left_{k}"] = (0, 10, 0)
        pose[f"robe_front_{k}"] = (10, 0, 0)
        pose[f"robe_right_{k}"] = (0, -6, 0)
    for k in (1, 2, 3, 4):
        pose[f"cape_{k}"] = (12, 0, 4)
    ac.apply_pose(arm, pose)
    ac.render_view("player_simtest", T, 4.8, 120, 10, res=(720, 900), vfov=30)
    ac.apply_pose(arm, {})


if __name__ == "__main__":
    main()
