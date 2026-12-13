"""ARCANE ASCENSION — ARCHITECTURE module pack ("The Shattered Sanctuary").

Run:  blender --background --factory-startup --python tools/blender/build_arch.py -- [--only Pillar,Arch] [--norender] [--noexport]
Out:  public/assets/models/env_arch.glb + env_arch.manifest.json, previews in tools/blender/_cache/previews/arch_*.png
      (+ env_arch_sheet.png contact sheet). Deterministic: every module has a fixed seed.
Conventions: Blender Z-up, front = -Y (glTF +Z), origin at ground centre. Bridges: deck top at z = 0 (structure hangs below).
"""
import sys, os, math, json, time, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy, bmesh
from mathutils import Vector, Matrix
import aa_common as aa
import aa_arch as ar
from aa_nature import rib
from aa_arch import Kit, stone, place, xform, set_mi, mi_by_normal, bm_box, bm_lathe, rot_matrix

T0 = time.time()
ARGS = aa.argv()


def _arg(flag, default=None):
    return ARGS[ARGS.index(flag) + 1] if flag in ARGS else default


ONLY = [s for s in (_arg("--only", "") or "").split(",") if s]
RENDER = "--norender" not in ARGS
EXPORT = "--noexport" not in ARGS
PI = math.pi

aa.reset()
MODULES = []   # dicts: name, obj, category, collider(s), blocksCamera, tags, extras


def want(name):
    return not ONLY or any(name.startswith(p) for p in ONLY)


def register(ob, category, collider=None, colliders=None, blocks=None, tags=(), extras=None, children=()):
    lo, hi = ar.world_bbox([ob] + list(children))
    size = [round(hi.x - lo.x, 2), round(hi.z - min(0.0, lo.z) if lo.z < -0.3 else hi.z, 2), round(hi.y - lo.y, 2)]
    tris = aa.tri_count([ob] + list(children))
    if blocks is None:
        blocks = (hi.z > 4.0)
    rec = dict(name=ob.name, obj=ob, category=category, size=size, tris=tris, collider=collider, colliders=colliders,
               blocksCamera=bool(blocks), tags=list(tags), extras=extras or {}, children=list(children))
    if extras:
        aa.set_extras(ob, **extras)
    aa.set_extras(ob, category=category)
    MODULES.append(rec)
    print(f"AA_MODULE {ob.name:18s} tris={tris:6d} size={size}  t={time.time() - T0:5.1f}s")
    return ob


def box_col(hx, hz, h, x=0.0, y_blender=0.0, rot=0.0):
    """Box collider in glTF space (x right, z toward the front). Blender -Y (front) == glTF +Z."""
    c = {"t": "box", "hx": round(hx, 2), "hz": round(hz, 2), "h": round(h, 2)}
    if abs(x) > 1e-3 or abs(y_blender) > 1e-3:
        c["x"] = round(x, 2); c["z"] = round(-y_blender, 2)
    if abs(rot) > 1e-3:
        c["rotY"] = round(rot, 3)
    return c


def circ_col(r, h, x=0.0, y_blender=0.0):
    c = {"t": "circle", "r": round(r, 2), "h": round(h, 2)}
    if abs(x) > 1e-3 or abs(y_blender) > 1e-3:
        c["x"] = round(x, 2); c["z"] = round(-y_blender, 2)
    return c


FAMILIES = []


def family(fn):
    FAMILIES.append(fn)
    return fn


def M_at(x=0.0, y=0.0, z=0.0, rz=0.0, ry=0.0, rx=0.0):
    return Matrix.Translation(Vector((x, y, z))) @ rot_matrix(rx, ry, rz)


# ============================================================================================= COLUMNS

PILLAR_R = 0.56


def shaft_radius(z, zs, H, r0):
    t = max(0.0, min(1.0, (z - zs) / H))
    return r0 * (1.0 - 0.15 * t ** 1.5) + 0.018 * math.sin(math.pi * t)


def drum(kit, z0, z1, zs, H, r0, phase=0.0, ch=0.065, flutes=14, spf=3, depth=0.05, mat="M_Stone", warp=0.012,
         rng=None, tilt=(0, 0), shift=(0, 0), caps=True):
    ra, rb = shaft_radius(z0, zs, H, r0), shaft_radius(z1, zs, H, r0)
    prof = [(ra - ch, z0, False), (ra, z0 + ch * 0.8), (rb, z1 - ch * 0.8), (rb - ch, z1, False)]
    bm = bm_lathe(prof, flutes * spf, flutes=flutes, flute_depth=depth, phase=phase, cap_bottom=caps, cap_top=caps)
    set_mi(bm, kit.mi(mat))
    if tilt != (0, 0) or shift != (0, 0):
        xform(bm, Matrix.Translation(Vector((shift[0], shift[1], z0))) @ rot_matrix(tilt[0], tilt[1], 0) @ Matrix.Translation(Vector((0, 0, -z0))))
    ar.warp(bm, warp, 1.1, seed=(rng.random() * 10) if rng else z0)
    return kit.add(bm)


def pillar_base(kit, rng, r0, x=0.0, y=0.0, z=0.0, big=2.15, lseg=20, tiers=2):
    sd, s, g = kit.mi("M_StoneDark"), kit.mi("M_Stone"), kit.mi("M_StoneFloor")
    zz = z
    if tiers >= 2:
        kit.add(stone((big, big, 0.36), (x, y, zz + 0.18), rng, sd, top_mi=g, chips=(2, 4), bev=0.05))
        zz += 0.36
    kit.add(stone((big - 0.38, big - 0.38, 0.3), (x, y, zz + 0.15), rng, s, chips=(1, 3), bev=0.045))
    zb = zz + 0.3
    prof = [(r0 + 0.22, zb), (r0 + 0.27, zb + 0.05), (r0 + 0.27, zb + 0.12), (r0 + 0.2, zb + 0.18),
            (r0 + 0.08, zb + 0.21), (r0 + 0.11, zb + 0.25), (r0 + 0.11, zb + 0.29), (r0 + 0.01, zb + 0.33)]
    bm = bm_lathe(prof, lseg)
    set_mi(bm, s)
    place(bm, (x, y, 0))
    ar.warp(bm, 0.012, 1.0, seed=rng.random() * 9)
    kit.add(bm)
    # 아래쪽 몰딩에는 가는 황동 띠 두 줄. 부러진 기둥과 쓰러진 기둥도 같은 단면을 공유한다.
    for radius, h in ((r0 + 0.27, 0.077), (r0 + 0.11, 0.268)):
        bead = bm_lathe([(radius-0.021, zb+h-0.027), (radius+0.018, zb+h-0.016),
                         (radius+0.018, zb+h+0.016), (radius-0.021, zb+h+0.027)],
                        max(lseg,24), cap_bottom=False, cap_top=False)
        set_mi(bead, kit.mi("M_Gold"))
        kit.add(place(bead, (x,y,0)))
    # 돌로 깎은 아칸서스 장식. 기둥이 파손되면 이 받침도 함께 절단된다.
    for j in range(8):
        f = r0 * (1.38 if j%2 else .91)
        leaf = rib([(r0+.134,.107,.136,.095),(r0+.123,.197,.163,.096),
                    (r0+.062,.37,.156,.097),(r0+.018,.29+f*.48,.112,.079),
                    (r0+.059,.29+f*.81,.067,.062),(r0+.121,.29+f,.009,.014)],
                   j*PI/4,(x,y,zb))
        set_mi(leaf, s)
        kit.add(leaf)
    return zb + 0.33


def pillar_capital(kit, rng, R, zt, x=0.0, y=0.0, gold=True, abacus_w=None, lseg=20, vseg=12, plate=True):
    s = kit.mi("M_Stone")
    parts = []
    if gold:
        gb = bm_lathe([(R - 0.01, zt - 0.22), (R + 0.04, zt - 0.19), (R + 0.05, zt - 0.12), (R + 0.04, zt - 0.05), (R - 0.01, zt - 0.02)], lseg,
                      cap_bottom=False, cap_top=False)
        set_mi(gb, kit.mi("M_Gold"))
        parts.append(kit.add(place(gb, (x, y, 0))))
    prof = [(R - 0.02, zt), (R + 0.04, zt + 0.04), (R + 0.04, zt + 0.08), (R + 0.0, zt + 0.1),
            (R + 0.1, zt + 0.18), (R + 0.24, zt + 0.3), (R + 0.36, zt + 0.42), (R + 0.39, zt + 0.48), (R + 0.3, zt + 0.5)]
    ech = bm_lathe(prof, lseg)
    set_mi(ech, s)
    parts.append(kit.add(place(ech, (x, y, 0))))
    for j in range(8):
        brace = rib([(R-.018,-.485,.023,.049),(R+.028,-.236,.096,.077),
                     (R+.064,.068,.131,.117),(R+.269,.26,.162,.135),
                     (R+.413,.354,.178,.109),(R+.46,.491,.182,.097)], j*PI/4, (x,y,zt))
        set_mi(brace, s)
        parts.append(kit.add(brace))
    L = 2 * R + 0.62
    for sx in (-1, 1):  # ionic bolsters, the spiral faces read as volutes from the front
        vp = [(0.0, -L / 2 - 0.02), (0.1, -L / 2 - 0.02), (0.13, -L / 2 - 0.05), (0.2, -L / 2), (0.25, -L / 2 + 0.06),
              (0.19, -L / 2 + 0.16), (0.215, 0.0), (0.19, L / 2 - 0.16), (0.25, L / 2 - 0.06), (0.2, L / 2),
              (0.13, L / 2 + 0.05), (0.1, L / 2 + 0.02), (0.0, L / 2 + 0.02)]
        vb = bm_lathe(vp, vseg, axis="Y")
        set_mi(vb, s)
        parts.append(kit.add(place(vb, (x + sx * (R + 0.2), y, zt + 0.36))))
    aw = abacus_w or (2 * R + 1.0)
    parts.append(kit.add(stone((aw, aw, 0.34), (x, y, zt + 0.48 + 0.17), rng, s, chips=(1, 3), bev=0.05)))
    if plate:
        parts.append(kit.add(stone((aw - 0.16, aw - 0.16, 0.12), (x, y, zt + 0.82 + 0.06), rng, s, chips=(0, 2), bev=0.03)))
    return (zt + 0.94 if plate else zt + 0.82), parts


def column(kit, rng, x=0.0, y=0.0, z=0.0, r0=PILLAR_R, H=7.5, nd=4, flutes=14, lseg=20, capital=True, gold=True,
           big=2.15, jitter=0.0, upto=None, tiers=2, vseg=12, caps=True, spf=3, plate=True):
    """Full fluted column. Returns (zs, zt, top_z, R_top)."""
    zs = pillar_base(kit, rng, r0, x, y, z, big, lseg, tiers)
    for i in range(nd):
        z0 = zs + H * i / nd; z1 = zs + H * (i + 1) / nd
        if upto is not None and z0 > upto + 0.1:
            break
        j = jitter if i > 0 else 0.0
        drum(kit, z0, z1, zs, H, r0, phase=rng.uniform(-j, j) * 2, rng=rng, flutes=flutes, spf=spf,
             shift=(x + rng.uniform(-j, j), y + rng.uniform(-j, j)), caps=caps or (i == nd - 1 and not capital))
    zt = zs + H
    R = shaft_radius(zt, zs, H, r0)
    top = zt
    if capital and upto is None:
        top, _ = pillar_capital(kit, rng, R, zt, x, y, gold, lseg=lseg, vseg=vseg, plate=plate)
    return zs, zt, top, R


def build_pillar(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    r0 = PILLAR_R
    H = 7.5
    if variant == "A":
        zs, zt, top, R = column(kit, rng)
    elif variant == "B":
        zs, zt, top, R = column(kit, rng, jitter=0.035)
        kit.cut(ar.chunk_cutter((r0 * 0.95, -0.3, zs + H * 0.5), 0.45, seed=seed + 1, squash=(1, 1, 1.3)))
        kit.cut(ar.chunk_cutter((-0.4, -r0 * 0.9, zs + H * 0.76), 0.34, seed=seed + 2, squash=(1, 1, 1.5)))
        aw = 2 * R + 1.0
        kit.cut(ar.chunk_cutter((aw / 2, -aw / 2, zt + 0.7), 0.55, seed=seed + 3))
        kit.cut(ar.chunk_cutter((1.05, 1.05, 0.35), 0.4, seed=seed + 4))
        pts, nr = ar.cylinder_crack_path(rng, shaft_radius(zs + H * 0.9, zs, H, r0) - 0.02, zs + H * 0.97, zs + H * 0.3, -1.75, steps=10)
        kit.cut(ar.crack_cutter(pts, nr, width=0.065, depth=0.18))
    else:
        zc = zs_guess = 0.99 + H * 0.84
        zs, zt, top, R = column(kit, rng, capital=False, jitter=0.03, upto=zc + 0.5)
        kit.cut(ar.fracture_cutter((0, 0, zc), (2.0, 2.0), zc, amp=0.32, seed=seed + 0.5, tilt=(0.42, -0.18), freq=1.1))
        kit.cut(ar.chunk_cutter((-r0, -0.25, zs + H * 0.55), 0.32, seed=seed + 7, squash=(1, 1, 1.6)))
        pts, nr = ar.cylinder_crack_path(rng, shaft_radius(zc, zs, H, r0) - 0.02, zc - 0.1, zs + H * 0.3, -1.3, steps=10)
        kit.cut(ar.crack_cutter(pts, nr, width=0.065, depth=0.18))
        ar.rubble(kit, rng, (0.5, -1.7, 0), 1.0, 4, size=(0.25, 0.5))
        top = zc + 0.6
    ob = kit.finalize(moss=0.45)
    register(ob, "pillar", collider=circ_col(r0 + 0.3, round(top, 1)), tags=["tall", "fluted"])
    return ob


def build_pillar_broken(name, seed, h):
    kit = Kit(name, seed)
    rng = kit.rng
    r0 = PILLAR_R
    H = 7.5
    zs, zt, top, R = column(kit, rng, nd=5, capital=False, jitter=0.05, upto=h + 0.3)
    kit.cut(ar.fracture_cutter((0, 0, h), (2.2, 2.2), h, amp=0.3, seed=seed, freq=1.1,
                               tilt=(rng.choice((-1, 1)) * rng.uniform(0.3, 0.5), rng.uniform(-0.25, 0.25))))
    if h > 2.5:
        pts, nr = ar.cylinder_crack_path(rng, shaft_radius(h, zs, H, r0) - 0.02, h - 0.3, zs + 0.3, rng.uniform(-2.4, -0.8))
        kit.cut(ar.crack_cutter(pts, nr, width=0.06, depth=0.17))
    kit.cut(ar.chunk_cutter((1.07, -1.07, 0.3), 0.42, seed=seed + 3))
    ar.rubble(kit, rng, (rng.uniform(-1, 1), -1.8, 0), 1.0, 5, size=(0.2, 0.55))
    ob = kit.finalize(moss=0.6)
    register(ob, "pillar_broken", collider=circ_col(r0 + 0.35, round(h, 1)), blocks=h > 4.0, tags=["ruin"])
    return ob


def lay_drum(kit, rng, i, x, y, yaw, r0=PILLAR_R, H=7.5, nd=5, roll=0.0):
    zi = H * i / nd
    b = drum(Kit("tmp"), zi, zi + H / nd, 0, H, r0, rng=rng, warp=0.0, phase=rng.uniform(0, 1))
    r = shaft_radius(zi, 0, H, r0)
    xform(b, Matrix.Translation(Vector((x, y, r - 0.07))) @ rot_matrix(0, 0, yaw) @ rot_matrix(roll, PI / 2, 0)
          @ Matrix.Translation(Vector((0, 0, -(zi + H / nd / 2)))))
    set_mi(b, kit.mi("M_Stone"))
    ar.warp(b, 0.015, 1.1, seed=rng.random() * 5)
    return kit.add(b)


def build_pillar_fallen(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    if variant == "A":
        for i, (x, y, yaw) in enumerate(((-2.7, 0.0, 0.05), (-1.12, 0.1, -0.06), (0.5, -0.08, 0.08), (2.5, 0.6, 0.6))):
            lay_drum(kit, rng, i + 1, x, y, yaw)
        kit.cut(ar.chunk_cutter((-1.1, -0.55, 0.95), 0.4, seed=seed + 2))
        kit.cut(ar.chunk_cutter((0.8, 0.0, 1.15), 0.35, seed=seed + 5))
        kit.cut(ar.fracture_cutter((2.85, 0.8, 0.5), (2.0, 2.0), 0.5, amp=0.3, seed=seed, rot=(0, PI / 2, 0.6), freq=1.2))
        ar.rubble(kit, rng, (0.5, -1.1, 0), 1.6, 8, size=(0.18, 0.5))
        col = box_col(3.6, 0.8, 1.1)
    else:
        R = shaft_radius(7.5, 0, 7.5, PILLAR_R)
        _, cap = pillar_capital(kit, rng, R, 0.0, gold=True)
        cap.append(drum(kit, -0.55, 0.0, -7.5 + 0.55, 7.5, PILLAR_R, rng=rng, warp=0.0))
        kit.transform(Matrix.Translation(Vector((-1.7, 0.1, 0.92))) @ rot_matrix(0.1, PI / 2 + 0.15, 0.35) @ Matrix.Translation(Vector((0, 0, -0.47))), cap)
        lay_drum(kit, rng, 4, 0.6, 0.2, -0.12)
        lay_drum(kit, rng, 3, 2.45, -0.45, 0.42)
        kit.cut(ar.fracture_cutter((2.9, -0.62, 0.5), (2.0, 2.0), 0.5, amp=0.3, seed=seed, rot=(0, PI / 2, 0.42), freq=1.2))
        kit.cut(ar.chunk_cutter((-1.3, -0.9, 1.3), 0.5, seed=seed + 1))
        ar.rubble(kit, rng, (0.4, -1.2, 0), 1.4, 7, size=(0.18, 0.5))
        col = box_col(3.4, 1.0, 1.3)
    kit.recenter()
    ob = kit.finalize(moss=0.8)
    register(ob, "pillar_fallen", collider=col, blocks=False, tags=["ruin", "low"])
    return ob


@family
def fam_pillars():
    out = []
    for v, sd in (("A", 11), ("B", 12), ("C", 13)):
        if want(f"Pillar_{v}"):
            out.append(build_pillar(f"Pillar_{v}", sd, v))
    for v, sd, h in (("A", 21, 1.5), ("B", 22, 3.1), ("C", 23, 5.0)):
        if want(f"PillarBroken_{v}"):
            out.append(build_pillar_broken(f"PillarBroken_{v}", sd, h))
    for v, sd in (("A", 31), ("B", 32)):
        if want(f"PillarFallen_{v}"):
            out.append(build_pillar_fallen(f"PillarFallen_{v}", sd, v))
    return out


# ============================================================================================= ARCHES

def pier(kit, rng, x, w, d, z_top, broken_at=None, y=0.0):
    sd, s, g = kit.mi("M_StoneDark"), kit.mi("M_Stone"), kit.mi("M_StoneFloor")
    kit.add(stone((w + 0.5, d + 0.5, 0.5), (x, y, 0.25), rng, sd, top_mi=g, chips=(2, 4), bev=0.05))
    kit.add(stone((w + 0.2, d + 0.2, 0.3), (x, y, 0.65), rng, s, chips=(1, 3), bev=0.045))
    z, ci = 0.8, 0
    lim = broken_at if broken_at else z_top
    while z < z_top - 0.05:
        h = rng.uniform(0.7, 0.88)
        if z_top - (z + h) < 0.45:
            h = z_top - z
        if broken_at and z > broken_at + 0.1:
            break
        mode = ci % 3
        if mode == 0:
            kit.add(stone((w, d, h), (x, y, z + h / 2), rng, s, chips=(1, 3)))
        elif mode == 1:
            f = rng.uniform(0.4, 0.6)
            kit.add(stone((w, d * f, h), (x, y - d / 2 + d * f / 2, z + h / 2), rng, s, chips=(1, 2)))
            kit.add(stone((w, d * (1 - f), h), (x, y + d / 2 - d * (1 - f) / 2, z + h / 2), rng, s, chips=(1, 2)))
        else:
            f = rng.uniform(0.4, 0.6)
            kit.add(stone((w * f, d, h), (x - w / 2 + w * f / 2, y, z + h / 2), rng, s, chips=(1, 2)))
            kit.add(stone((w * (1 - f), d, h), (x + w / 2 - w * (1 - f) / 2, y, z + h / 2), rng, s, chips=(1, 2)))
        z += h
        ci += 1
    if broken_at:
        kit.cut(ar.fracture_cutter((x, y, broken_at), (w + 1, d + 1), broken_at, amp=0.35, seed=x + broken_at, tilt=(0.35, 0.1), freq=1.4))
    return z


def impost(kit, rng, x, w, d, z, y=0.0):
    s, gd = kit.mi("M_Stone"), kit.mi("M_Gold")
    kit.add(stone((w + 0.12, d + 0.12, 0.2), (x, y, z + 0.1), rng, s, chips=(0, 2), bev=0.035))
    kit.add(stone((w + 0.2, d + 0.2, 0.05), (x, y, z + 0.225), rng, gd, chips=None, bev=0.015, micro=False))
    kit.add(stone((w + 0.32, d + 0.32, 0.18), (x, y, z + 0.34), rng, s, chips=(0, 2), bev=0.04))
    kit.add(stone((w + 0.5, d + 0.5, 0.22), (x, y, z + 0.54), rng, s, chips=(1, 3), bev=0.05))
    return z + 0.65


def keystone_rune(kit, rng, x, yface, z, w=0.42, h=0.7, depth=0.06, back=False):
    sgn = 1 if back else -1
    kit.cut(ar.bm_box(w, depth * 2, h, (x, yface, z)), frac_mat="M_StoneDark")
    rmi = kit.mi("M_Rune")
    right = Vector((-1, 0, 0)) if back else Vector((1, 0, 0))
    o = Vector((x, yface - sgn * (depth - 0.012), z))
    ar.glyph(kit, rmi, o, right, (0, 0, 1), h * 0.78, rng, stroke=0.065, thick=0.035)


def build_arch(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    span, w, d = 6.0, 1.55, 1.6
    px = span / 2 + w / 2
    zt = 4.45
    r_in, r_out = span / 2, span / 2 + 1.05
    cols = []
    for sx in (-1, 1):
        broken = 2.9 if (variant == "B" and sx > 0) else None
        pier(kit, rng, sx * px, w, d, zt, broken_at=broken)
        if not broken:
            spring = impost(kit, rng, sx * px, w, d, zt)
        cols.append(box_col(w / 2 + 0.25, d / 2 + 0.25, round(broken or 9.3, 1), x=sx * px))
    spring = zt + 0.65
    depth = 1.45
    if variant == "A":
        ring = ar.arch_ring(kit, rng, 0, spring, r_in, r_out, depth, 11, key_extra=0.32, key_proud=0.1)
        kz = spring + (r_in + r_out + 0.32) / 2
        keystone_rune(kit, rng, 0, -(depth / 2 + 0.1), kz)
        keystone_rune(kit, rng, 0, (depth / 2 + 0.1), kz, back=True)
        # shoulder blocks on the impost outside the ring, give the silhouette a stepped crown
        for sx in (-1, 1):
            kit.add(stone((0.75, depth, 0.7), (sx * (r_out + 0.38), 0, spring + 0.35), rng, kit.mi("M_Stone"), chips=(1, 3)))
    else:
        ring = ar.arch_ring(kit, rng, 0, spring, r_in, r_out, depth, 11, key_extra=0.32, skip=lambda i: i < 7)
        kit.cut(ar.fracture_cutter((-1.0, 0, spring + 3.2), (3, 3), spring + 3.2, amp=0.4, seed=seed,
                                   rot=(0, -1.0, 0), freq=1.2), only=[ring[7]])
        kit.add(stone((0.75, depth, 0.7), (-(r_out + 0.38), 0, spring + 0.35), rng, kit.mi("M_Stone"), chips=(1, 3)))
        # fallen voussoirs + keystone with rune on the ground
        tmp = ar.arch_ring(kit, rng, 0, 0, r_in, r_out, depth, 11, key_extra=0.32, skip=lambda i: i not in (2, 4, 5))
        placements = {2: (3.6, -2.4, 0.35, 1.2), 4: (1.4, -2.9, 0.4, -0.5), 5: (5.4, -1.0, 0.3, 2.0)}
        for i, bm in tmp.items():
            a = PI * (i + 0.5) / 11
            mid = Vector((math.cos(a) * (r_in + r_out) / 2, 0, math.sin(a) * (r_in + r_out) / 2))
            x, y, zz, yaw = placements[i]
            xform(bm, M_at(x, y, zz, rz=yaw, ry=a - PI / 2 + 0.25) @ Matrix.Translation(-mid))
        ar.rubble(kit, rng, (4.2, -1.5, 0), 2.2, 9, size=(0.25, 0.6))
    for sx in (-1, 1):
        for sy in (-1, 1):
            for offset in (-0.52, 0.52):
                h = 1.32 if variant == "B" and sx > 0 else 3.46
                kit.add(stone((0.082, 0.095, h), (sx * px + offset, sy * d/2, 0.82 + h/2),
                              rng, kit.mi("M_Gold"), chips=None, bev=0.018, micro=False))
            for z in (1.05, 1.45, 1.85):
                kit.add(stone((0.19, 0.083, 0.19), (sx * px, sy * d/2, z), rng, kit.mi("M_Gold"),
                              rot=(0, PI/4, 0), chips=None, bev=0.022, micro=False))
    ob = kit.finalize(moss=0.5)
    register(ob, "arch", colliders=cols, tags=["tall", "gate"], extras={"clearSpan": span, "clearHeight": round(spring + r_in, 2)})
    return ob


@family
def fam_arches():
    out = []
    for v, sd in (("A", 41), ("B", 42)):
        if want(f"Arch_{v}"):
            out.append(build_arch(f"Arch_{v}", sd, v))
    return out


# ============================================================================================= COLONNADE

def entablature(kit, rng, x0, x1, z, depth, joints, y=0.0, frieze=True, cornice=True, runes=False, skip=None):
    """Architrave + frieze (triglyphs or rune band) + cornice from x0..x1 at height z. skip(xa, xb, layer) -> True to omit."""
    s, gd, rn = kit.mi("M_Stone"), kit.mi("M_Gold"), kit.mi("M_Rune")
    skip = skip or (lambda xa, xb, layer: False)
    ah = 0.72
    js = [x0] + list(joints) + [x1]
    for xa, xb in zip(js[:-1], js[1:]):
        if skip(xa, xb, "arch"):
            continue
        kit.add(stone((xb - xa - 0.01, depth, ah), ((xa + xb) / 2, y, z + ah / 2), rng, s, chips=(1, 3), bev=0.045))
        kit.add(stone((xb - xa, 0.08, 0.07), ((xa + xb) / 2, y - depth / 2 - 0.02, z + ah - 0.02), rng, gd, chips=None, bev=0.015, micro=False))
    zf = z + ah
    fh = 0.7
    if frieze:
        # frieze blocks with independent joints
        xs = [x0]
        while xs[-1] < x1 - 0.1:
            xs.append(min(x1, xs[-1] + rng.uniform(2.4, 3.4)))
        if x1 - xs[-2] < 0.8:
            xs.pop(-2)
        for xa, xb in zip(xs[:-1], xs[1:]):
            if skip(xa, xb, "frieze"):
                continue
            kit.add(stone((xb - xa - 0.01, depth - 0.12, fh), ((xa + xb) / 2, y, zf + fh / 2), rng, s, chips=(1, 2), bev=0.04))
        if runes:
            n = int((x1 - x0) / 1.15)
            for i in range(n):
                xc = x0 + (i + 0.5) * (x1 - x0) / n
                if skip(xc - 0.3, xc + 0.3, "frieze"):
                    continue
                yfr = y - (depth - 0.12) / 2
                if i % 2 == (n // 2) % 2:
                    ar.glyph(kit, rn, (xc, yfr - 0.01, zf + fh / 2), (1, 0, 0), (0, 0, 1), 0.42, rng, stroke=0.06, thick=0.03)
                else:   # gold rosette between the runes
                    ro = bm_lathe([(0.0, 0.0), (0.17, 0.0), (0.2, 0.04), (0.12, 0.07), (0.0, 0.08)], 8, phase=PI / 8, axis="Y")
                    xform(ro, Matrix.Translation(Vector((xc, yfr + 0.02, zf + fh / 2))) @ Matrix.Rotation(PI, 4, "Z"))
                    kit.add(set_mi(ro, gd))
        else:
            n = int((x1 - x0) / 1.2)
            for i in range(n + 1):
                xc = x0 + 0.3 + i * (x1 - x0 - 0.6) / n
                if skip(xc - 0.3, xc + 0.3, "frieze"):
                    continue
                yfr = y - (depth - 0.12) / 2
                kit.add(stone((0.5, 0.1, fh - 0.08), (xc, yfr - 0.03, zf + fh / 2 - 0.02), rng, s, chips=None, bev=0.025, micro=False, warp_amp=0.006))
                for k in (-1, 1):  # two dark grooves read as the triglyph's channels
                    g_ = bm_box(0.05, 0.02, fh - 0.2, (xc + k * 0.085, yfr - 0.085, zf + fh / 2))
                    kit.add(set_mi(g_, kit.mi("M_StoneDark")))
    zc = zf + (fh if frieze else 0)
    ch = 0.0
    if cornice:
        for layer, (lens, dd, hh, zz) in enumerate((((3.6, 5.2), 0.3, 0.14, zc + 0.07), ((2.8, 3.8), 0.6, 0.26, zc + 0.27))):
            xs = [x0 - 0.3]
            while xs[-1] < x1 + 0.3 - 0.1:
                xs.append(min(x1 + 0.3, xs[-1] + rng.uniform(*lens)))
            if len(xs) > 2 and x1 + 0.3 - xs[-2] < 1.0:
                xs.pop(-2)
            for xa, xb in zip(xs[:-1], xs[1:]):
                if skip(xa, xb, "cornice"):
                    continue
                kit.add(stone((xb - xa - 0.01, depth + dd, hh), ((xa + xb) / 2, y, zz), rng, s, chips=(0, 2) if layer == 0 else (1, 3),
                              bev=0.03 if layer == 0 else 0.045))
        ch = 0.4
    return zc + ch


def build_colonnade(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    xs = (-4.4, 0.0, 4.4)
    r0, H = 0.5, 6.6
    top = 0
    for i, x in enumerate(xs):
        if variant == "B" and i == 2:
            column(kit, rng, x, 0, r0=r0, H=H, nd=4, flutes=12, lseg=16, capital=False, big=1.95, jitter=0.04, upto=3.0)
            kit.cut(ar.fracture_cutter((x, 0, 3.0), (2.2, 2.2), 3.0, amp=0.3, seed=seed + i, tilt=(-0.4, 0.2), freq=1.1))
        else:
            zs, zt, top, R = column(kit, rng, x, 0, r0=r0, H=H, nd=4, flutes=12, lseg=16, big=1.95,
                                    jitter=0.03 if variant == "B" else 0.0, vseg=10, caps=False, spf=2)
    depth = 1.6
    if variant == "A":
        ztop = entablature(kit, rng, -6.0, 6.0, top, depth, joints=(-4.4, 0.0, 4.4))
    else:
        def skip(xa, xb, layer):
            lim = {"arch": 0.0, "frieze": -0.9, "cornice": -1.7}[layer]
            return xb > lim + 0.05
        ztop = entablature(kit, rng, -6.0, 6.0, top, depth, joints=(-4.4, 0.0, 4.4), skip=skip)
        kit.cut(ar.fracture_cutter((-1.6, 0, top + 1.6), (3, 3), top + 1.6, amp=0.35, seed=seed, rot=(0, 1.2, 0), freq=1.3))
        # fallen architrave halves leaning/lying in front of the broken bay
        s = kit.mi("M_Stone")
        a1 = kit.add(stone((4.2, 0.78, 0.72), (0, 0, 0), rng, s, chips=(2, 4)))
        xform(a1, M_at(2.6, -1.9, 0.5, rz=0.25, ry=0.12))
        kit.cut(ar.fracture_cutter((4.0, -1.4, 0.5), (2, 2), 0.5, amp=0.25, seed=seed + 3, rot=(0, PI / 2, 0.25)), only=[a1])
        a2 = kit.add(stone((4.2, 0.78, 0.72), (0, 0, 0), rng, s, chips=(2, 4)))
        xform(a2, M_at(4.7, 0.9, 1.2, rz=-0.1, ry=-0.33))
        cb = kit.add(stone((2.2, 1.9, 0.26), (0, 0, 0), rng, s, chips=(2, 4)))
        xform(cb, M_at(5.4, -2.6, 0.2, rz=0.7, rx=0.15))
        ar.rubble(kit, rng, (3.8, -1.2, 0), 2.4, 10, size=(0.2, 0.6))
    ob = kit.finalize(moss=0.45)
    cols = [circ_col(r0 + 0.3, round(ztop, 1), x=x) for x in xs]
    if variant == "B":
        cols[2]["h"] = 3.0
        cols.append(box_col(2.4, 0.8, 1.6, x=3.6, y_blender=-1.0))
    register(ob, "colonnade", colliders=cols, tags=["tall"])
    return ob


@family
def fam_colonnades():
    out = []
    for v, sd in (("A", 51), ("B", 52)):
        if want(f"Colonnade_{v}"):
            out.append(build_colonnade(f"Colonnade_{v}", sd, v))
    return out


# ============================================================================================= WALLS

def foundation(kit, rng, x0, x1, thick, h=0.45, M=None):
    M = M or Matrix.Identity(4)
    x = x0
    while x < x1 - 0.05:
        L = min(rng.uniform(1.4, 2.2), x1 - x)
        if x1 - (x + L) < 0.7:
            L = x1 - x
        b = stone((L - 0.01, thick + 0.22, h), ((2 * x + L) / 2, 0, h / 2), rng, kit.mi("M_StoneDark"), top_mi=kit.mi("M_StoneFloor"), chips=(1, 3))
        xform(b, M)
        kit.add(b)
        x += L
    return h


def loose_blocks(kit, rng, pts, mat="M_Stone"):
    for x, y, s in pts:
        sz = (s * rng.uniform(1.1, 1.6), s * rng.uniform(0.8, 1.2), s * rng.uniform(0.6, 0.9))
        kit.add(stone(sz, (x, y, sz[2] * 0.45), rng, kit.mi(mat), rot=(rng.uniform(-0.15, 0.15), rng.uniform(-0.2, 0.2), rng.uniform(0, PI)),
                      chips=(2, 4), chip_depth=0.2))


def build_wall(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    T = 1.2
    x0, x1 = -4.0, 4.0
    zf = foundation(kit, rng, x0, x1, T)
    s = kit.mi("M_Stone")
    if variant == "A":   # low broken wall ~2 m
        prof = ar.ruin_profile(rng, x0, x1, 0.9, 2.25, n=4)
        ar.masonry(kit, rng, x0, x1, zf, 2.3, T, course=(0.5, 0.7), blen=(1.0, 1.8),
                   keep=lambda xa, xb, za, zb, ci: zb <= prof((xa + xb) / 2) + 0.15 or zb < 1.0)
        loose_blocks(kit, rng, [(-1.0, -1.5, 0.55), (0.4, -1.9, 0.4), (2.5, 1.5, 0.5), (3.4, -1.4, 0.35)])
        h = 2.3
    elif variant == "B":   # mid wall with crenellated damage
        zc = 3.05
        prof = lambda x: 9.0 if x < 1.8 else 2.3 + (x - 1.8) * 0.12
        ar.masonry(kit, rng, x0, x1, zf, zc, T, course=(0.62, 0.85), blen=(1.3, 2.2), chips=(0, 1),
                   keep=lambda xa, xb, za, zb, ci: zb <= prof((xa + xb) / 2) + 0.1)
        x = x0
        while x < 1.8:   # coping course
            L = min(rng.uniform(1.4, 2.0), 1.8 - x)
            kit.add(stone((L - 0.01, T + 0.2, 0.22), (x + L / 2, 0, zc + 0.11), rng, s, top_mi=kit.mi("M_StoneFloor"), chips=(1, 3)))
            x += L
        for i, mx in enumerate((-3.45, -1.75, -0.05, 1.3)):
            if i == 2:
                continue
            mb = kit.add(stone((1.0, T - 0.05, 0.85), (mx, 0, zc + 0.22 + 0.425), rng, s, chips=(1, 3)))
            if i == 3:
                kit.cut(ar.fracture_cutter((mx, 0, zc + 0.6), (1.6, 1.6), zc + 0.55, amp=0.25, seed=seed, tilt=(0.4, 0)), only=[mb])
        kit.cut(ar.fracture_cutter((2.0, 0, 2.7), (2.6, 2.6), 2.7, amp=0.35, seed=seed + 1, rot=(0, PI / 2 - 0.5, 0), freq=1.2))
        loose_blocks(kit, rng, [(3.0, -1.6, 0.55), (2.1, -2.1, 0.45), (3.6, 1.4, 0.5)])
        h = zc + 1.07
    else:   # tall wall with arched window
        prof = ar.ruin_profile(rng, x0, x1, 5.7, 6.3, n=4)
        ar.masonry(kit, rng, x0, x1, zf, 6.2, T, course=(0.85, 1.15), blen=(1.7, 2.7), chips=(0, 1),
                   keep=lambda xa, xb, za, zb, ci: zb <= prof((xa + xb) / 2) + 0.1 or zb < 5.4)
        sill, spring, rin, rout = 1.9, 4.0, 0.85, 1.38
        arc = [(math.cos(a) * rout, spring + math.sin(a) * rout) for a in [PI * k / 16 for k in range(1, 16)]]
        poly = [(-rin, sill), (rin, sill), (rin, spring), (rout, spring)] + arc + [(-rout, spring), (-rin, spring)]
        kit.cut(ar.bm_prism(poly, -1.0, 1.0))
        ar.arch_ring(kit, rng, 0, spring, rin, rout, T, 9, key_extra=0.2, key_proud=0.06)
        kit.add(stone((2.3, T + 0.2, 0.25), (0, 0, sill - 0.125), rng, s, top_mi=kit.mi("M_StoneFloor"), chips=(1, 2)))
        kit.cut(ar.chunk_cutter((4.0, -0.6, 5.6), 0.8, seed=seed + 2))
        loose_blocks(kit, rng, [(3.3, -1.6, 0.6)])
        h = 6.2
    ob = kit.finalize(moss=0.55)
    register(ob, "wall", collider=box_col(4.0, T / 2 + 0.1, round(h, 1)), tags=["wall"] + (["tall"] if h > 4 else []))
    return ob


def build_wall_corner(name, seed):
    kit = Kit(name, seed)
    rng = kit.rng
    T = 1.2
    s = kit.mi("M_Stone")
    L = 5.0
    profA = ar.ruin_profile(rng, 0, L, 1.6, 3.8, n=3)
    profB = ar.ruin_profile(rng, 0, L, 1.2, 3.6, n=3)
    MA = Matrix.Identity(4)
    MB = M_at(0, 0, 0, rz=PI / 2)
    foundation(kit, rng, -T / 2, L, T, M=MA)
    foundation(kit, rng, T / 2 + 0.11, L, T, M=MB)
    hp = lambda x, p: max(p(x), 3.7 - x * 0.25)
    ar.masonry(kit, rng, -T / 2, L, 0.45, 3.9, T, course=(0.62, 0.85), blen=(1.3, 2.1), M=MA,
               keep=lambda xa, xb, za, zb, ci: zb <= hp((xa + xb) / 2, profA) + 0.1)
    ar.masonry(kit, rng, T / 2 + 0.01, L, 0.45, 3.9, T, course=(0.62, 0.85), blen=(1.3, 2.1), M=MB,
               keep=lambda xa, xb, za, zb, ci: zb <= hp((xa + xb) / 2, profB) + 0.1)
    # quoin cap on the corner
    kit.add(stone((T + 0.15, T + 0.15, 0.3), (0, 0, 4.05), rng, s, top_mi=kit.mi("M_StoneFloor"), chips=(1, 3)))
    loose_blocks(kit, rng, [(3.2, -1.6, 0.5), (1.6, -2.1, 0.4), (-1.6, 3.4, 0.5)])
    off = kit.recenter()
    ob = kit.finalize(moss=0.55)
    cA = box_col(L / 2 + T / 4, T / 2 + 0.1, 3.8, x=(L - T / 2) / 2 + off.x, y_blender=off.y)
    cB = box_col(T / 2 + 0.1, (L - T / 2) / 2, 3.8, x=off.x, y_blender=(L + T / 2) / 2 + off.y)
    register(ob, "wall_corner", colliders=[cA, cB], tags=["wall", "corner"])
    return ob


@family
def fam_walls():
    out = []
    for v, sd in (("A", 61), ("B", 62), ("C", 63)):
        if want(f"Wall_{v}"):
            out.append(build_wall(f"Wall_{v}", sd, v))
    if want("WallCorner_A"):
        out.append(build_wall_corner("WallCorner_A", 64))
    return out


# ============================================================================================= STAIRS

def step_stone(kit, rng, size, loc, wear=0.1):
    """Stair stone: big worn rounded nosing (3 seg), small bevel elsewhere, top = M_StoneFloor."""
    bm = bm_box(*size)
    set_mi(bm, kit.mi("M_Stone"))
    ar.chip_corners(bm, rng, rng.randint(0, 2), 0.1)
    bm.normal_update()
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    nose = [e for e in bm.edges if all(abs(v.co.y + hy) < 1e-3 and abs(v.co.z - hz) < 1e-3 for v in e.verts)]
    if nose:
        bmesh.ops.bevel(bm, geom=nose, offset=wear, segments=3, profile=0.5, affect="EDGES", clamp_overlap=True)
    ar.bevel_sharp(bm, 0.025, 2, 60)
    # sag: worn dip in the middle of the tread near the nose
    for v in bm.verts:
        if v.co.z > hz - 0.12 and v.co.y < -hy + 0.2:
            v.co.z -= 0.03 * math.exp(-(v.co.x / (size[0] * 0.45)) ** 2)
    place(bm, loc)
    ar.warp(bm, 0.018, 1.0, seed=rng.random() * 9)
    mi_by_normal(bm, kit.mi("M_StoneFloor"), 0.6)
    return kit.add(bm)


def stair_flight(kit, rng, x0, x1, n=8, rise=0.25, run=0.5, y0=-2.0, depth_end=2.0, stones=(1.6, 2.4)):
    for i in range(n):
        y = y0 + i * run
        z0 = i * rise
        x = x0
        while x < x1 - 0.05:
            L = min(rng.uniform(*stones), x1 - x)
            if x1 - (x + L) < stones[0] * 0.5:
                L = x1 - x
            st = step_stone(kit, rng, (L - 0.012, depth_end - y, rise), ((2 * x + L) / 2, (y + depth_end) / 2, z0 + rise / 2),
                            wear=rng.uniform(0.07, 0.12))
            c = Vector(((2 * x + L) / 2, (y + depth_end) / 2, z0))
            xform(st, Matrix.Translation(c) @ rot_matrix(0, 0, rng.uniform(-0.012, 0.012)) @ Matrix.Translation(-c))
            x += L


def cheek_wall(kit, rng, x, w, y0, y1, h0, h1, n=4):
    s, g = kit.mi("M_Stone"), kit.mi("M_StoneFloor")
    for i in range(n):
        ya = y0 + (y1 - y0) * i / n; yb = y0 + (y1 - y0) * (i + 1) / n
        ha = h0 + (h1 - h0) * i / n; hb = h0 + (h1 - h0) * (i + 1) / n
        g_ = 0.006
        c = [(x - w / 2, ya + g_, 0), (x + w / 2, ya + g_, 0), (x + w / 2, ya + g_, ha), (x - w / 2, ya + g_, ha),
             (x - w / 2, yb - g_, 0), (x + w / 2, yb - g_, 0), (x + w / 2, yb - g_, hb), (x - w / 2, yb - g_, hb)]
        kit.add(stone(None, (0, 0, 0), rng, s, corners=c, chips=(1, 2), bev=0.045))
        cc = [(x - w / 2 - 0.08, ya, ha), (x + w / 2 + 0.08, ya, ha), (x + w / 2 + 0.08, ya, ha + 0.2), (x - w / 2 - 0.08, ya, ha + 0.2),
              (x - w / 2 - 0.08, yb, hb), (x + w / 2 + 0.08, yb, hb), (x + w / 2 + 0.08, yb, hb + 0.2), (x - w / 2 - 0.08, yb, hb + 0.2)]
        kit.add(stone(None, (0, 0, 0), rng, s, corners=cc, chips=(0, 2), bev=0.035, top_mi=g))


def build_stairs(name, seed, wide):
    kit = Kit(name, seed)
    rng = kit.rng
    W = 8.0 if wide else 4.0
    stair_flight(kit, rng, -W / 2, W / 2, stones=(2.4, 3.6) if wide else (2.6, 4.0))
    s = kit.mi("M_Stone")
    if not wide:
        for sx in (-1, 1):
            cheek_wall(kit, rng, sx * (W / 2 + 0.33), 0.66, -2.0, 2.0, 0.45, 2.45, n=3)
            # newel blocks: low one at the foot, cap block at the head
            kit.add(stone((0.86, 0.86, 0.95), (sx * (W / 2 + 0.33), -2.3, 0.475), rng, s, chips=(1, 3)))
            kit.add(stone((0.98, 0.98, 0.2), (sx * (W / 2 + 0.33), -2.3, 1.05), rng, s, top_mi=kit.mi("M_StoneFloor"), chips=(1, 2)))
            orb = bm_lathe([(0.0, 1.15), (0.16, 1.16), (0.2, 1.22), (0.17, 1.34), (0.08, 1.42), (0.0, 1.5)], 8)
            kit.add(place(set_mi(orb, kit.mi("M_Gold")), (sx * (W / 2 + 0.33), -2.3, 0)))
        col = [box_col(W / 2 + 0.7, 2.3, 2.5)]
        tags = ["stairs", "walkable"]
    else:
        for sx in (-1, 1):   # stepped end plinths so the wide flight reads as built, not extruded
            for k in range(2):
                kit.add(stone((0.7, 2.0, 1.0 * (k + 1)), (sx * (W / 2 + 0.35), -1.0 + k * 2.0, 0.5 * (k + 1)), rng, s, chips=(1, 3),
                              top_mi=kit.mi("M_StoneFloor")))
        col = [box_col(W / 2 + 0.7, 2.0, 2.0)]
        tags = ["stairs", "walkable", "wide"]
    for k in range(3 if wide else 2):   # broken nosings / chipped treads
        i = rng.randint(0, 6)
        kit.cut(ar.chunk_cutter((rng.uniform(-W / 2 + 0.5, W / 2 - 0.5), -2.0 + i * 0.5, (i + 1) * 0.25), rng.uniform(0.25, 0.4),
                                seed=seed + k, squash=(1.6, 1, 0.8)))
    ob = kit.finalize(moss=0.5)
    register(ob, "stairs", collider=None, blocks=False, tags=tags,
             extras={"walkable": True, "rise": 2.0, "run": 4.0, "bottomEdge": "front(+Z)", "footprint": col[0]})
    return ob


@family
def fam_stairs():
    out = []
    if want("Stairs_A"):
        out.append(build_stairs("Stairs_A", 71, False))
    if want("StairsWide_A"):
        out.append(build_stairs("StairsWide_A", 72, True))
    return out


# ============================================================================================= PLINTH / OBELISK / BRAZIER

def build_plinth(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd, rn = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold", "M_Rune"))
    kit.add(stone((2.6, 2.6, 0.3), (0, 0, 0.15), rng, sd, top_mi=g, chips=(2, 4)))
    kit.add(stone((2.2, 2.2, 0.25), (0, 0, 0.425), rng, s, chips=(1, 3)))
    die = kit.add(stone((1.7, 1.7, 1.0), (0, 0, 1.05), rng, s, chips=(1, 2), bev=0.05))
    # recessed panels on the four faces of the die
    for a in range(4):
        R = rot_matrix(0, 0, a * PI / 2)
        c = R @ Vector((0, -0.85, 1.05))
        cut = bm_box(1.2, 0.08, 0.66)
        xform(cut, Matrix.Translation(c) @ R)
        kit.cut(cut, only=[die])
        die = kit.parts[-1]
    ar.glyph(kit, rn, (0, -0.85 + 0.035, 1.05), (1, 0, 0), (0, 0, 1), 0.5, rng, stroke=0.07, thick=0.03)
    kit.add(stone((1.95, 1.95, 0.08), (0, 0, 1.59), rng, gd, chips=None, bev=0.02, micro=False))
    kit.add(stone((2.1, 2.1, 0.18), (0, 0, 1.72), rng, s, chips=(1, 3)))
    top = kit.add(stone((1.9, 1.9, 0.2), (0, 0, 1.9), rng, s, top_mi=g, chips=(1, 2)))
    if variant == "B":
        xform(top, M_at(0.12, -0.08, 0.04) @ M_at(0.9, 0.9, 1.8, rx=0.06, ry=-0.08) @ M_at(-0.9, -0.9, -1.8))
        kit.cut(ar.chunk_cutter((1.0, -1.0, 1.6), 0.6, seed=seed + 1))
        kit.cut(ar.chunk_cutter((-1.2, -1.2, 0.3), 0.45, seed=seed + 2))
        kit.cut(ar.crack_cutter([Vector((-0.86, -0.5 + 0.1 * i, 1.55 - 0.12 * i)) for i in range(9)], [Vector((-1, 0, 0))] * 9, 0.05, 0.12))
        ar.rubble(kit, rng, (1.4, -1.6, 0), 0.8, 5, size=(0.2, 0.4))
    ob = kit.finalize(moss=0.5)
    sock = aa.add_empty("SOCKET_statue_0", (0, 0, 2.0), parent=ob, kind="statue")
    register(ob, "plinth", collider=box_col(1.3, 1.3, 2.0), blocks=False, tags=["prop", "pedestal"], extras={"sockets": [sock.name]})
    return ob


def build_obelisk(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd, rn = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold", "M_Rune"))
    kit.add(stone((2.0, 2.0, 0.35), (0, 0, 0.175), rng, sd, top_mi=g, chips=(2, 4)))
    kit.add(stone((1.55, 1.55, 0.35), (0, 0, 0.525), rng, s, top_mi=g, chips=(1, 3)))
    z0, z1, b0, b1 = 0.7, 5.25, 0.5, 0.31
    c = [(-b0, -b0, z0), (b0, -b0, z0), (b0, b0, z0), (-b0, b0, z0), (-b1, -b1, z1), (b1, -b1, z1), (b1, b1, z1), (-b1, b1, z1)]
    shaft = kit.add(stone(None, (0, 0, 0), rng, s, corners=c, chips=(2, 3), bev=0.05, warp_amp=0.015))
    tilt = math.atan((b0 - b1) / (z1 - z0))
    ch_z0, ch_z1 = 1.15, 4.85
    for a in range(4):
        R = rot_matrix(0, 0, a * PI / 2)
        zc = (ch_z0 + ch_z1) / 2
        hw = b0 + (b1 - b0) * (zc - z0) / (z1 - z0)
        cut = bm_box(0.26, 0.12, ch_z1 - ch_z0)
        xform(cut, Matrix.Translation(R @ Vector((0, -hw, zc))) @ R @ rot_matrix(-tilt, 0, 0))
        kit.cut(cut, frac_mat="M_StoneDark", only=[shaft])
        shaft = kit.parts[-1]
        nrm = R @ Vector((0, -1, 0))
        up = (R @ Vector((0, b0 - b1, z1 - z0))).normalized()
        right = up.cross(nrm).normalized()
        for k in range(5):
            z = ch_z0 + 0.42 + k * (ch_z1 - ch_z0 - 0.84) / 4
            hwz = b0 + (b1 - b0) * (z - z0) / (z1 - z0)
            o = R @ Vector((0, -hwz + 0.045, z))
            ar.glyph(kit, rn, o, right, up, 0.36, rng, stroke=0.05, thick=0.03)
    for j in range(4):
        angle = (j+.5)*PI/2
        buttress = rib([(.761,.686,.227,.263),(.784,.865,.224,.258),
                        (.704,1.062,.19,.208),(.667,1.267,.144,.168),
                        (.633,1.683,.115,.127),(.617,2.388,.016,.04)],angle)
        set_mi(buttress,sd)
        kit.add(buttress)
        if variant == "A":
            horn = rib([(.446,4.557,.023,.056),(.479,4.933,.113,.108),
                        (.527,5.202,.122,.129),(.558,5.443,.08,.071),(.531,5.71,.009,.018)],angle)
            set_mi(horn,gd)
            kit.add(horn)
    if variant == "A":
        pyr = bm_lathe([(b1 * 1.414 + 0.03, z1 - 0.02), (b1 * 1.414 + 0.05, z1 + 0.06), (b1 * 1.414 - 0.02, z1 + 0.1), (0.0, z1 + 0.75)], 4, phase=PI / 4)
        set_mi(pyr, gd)
        ar.bevel_sharp(pyr, 0.02, 2, 40)
        kit.add(pyr)
        top = z1 + 0.75
    else:
        kit.cut(ar.fracture_cutter((0, 0, 3.6), (1.6, 1.6), 3.6, amp=0.3, seed=seed, tilt=(0.5, 0.2), freq=1.4))
        # fallen tip with its gold cap lying beside the stump
        tip = [(-0.38, -0.38, 0), (0.38, -0.38, 0), (0.38, 0.38, 0), (-0.38, 0.38, 0), (-b1, -b1, 1.4), (b1, -b1, 1.4), (b1, b1, 1.4), (-b1, b1, 1.4)]
        t = kit.add(stone(None, (0, 0, 0), rng, s, corners=tip, chips=(2, 3), bev=0.04))
        kit.cut(ar.fracture_cutter((0, 0, 0.12), (1.2, 1.2), 0.12, amp=0.2, seed=seed + 2, rot=(PI, 0, 0)), only=[t])
        t = kit.parts[-1]
        pyr = bm_lathe([(b1 * 1.414 + 0.03, 1.38), (b1 * 1.414 + 0.05, 1.46), (b1 * 1.414 - 0.02, 1.5), (0.0, 2.1)], 4, phase=PI / 4)
        set_mi(pyr, gd)
        kit.add(pyr)
        M = M_at(1.0, -1.6, 0.36, rz=0.5, ry=PI / 2 + 0.05)
        xform(t, M); xform(pyr, M)
        ar.rubble(kit, rng, (-0.8, -1.4, 0), 0.9, 5, size=(0.2, 0.4))
        top = 3.9
    ob = kit.finalize(moss=0.45)
    register(ob, "obelisk", collider=box_col(1.0, 1.0, round(top, 1)), tags=["tall", "rune"] if top > 4 else ["rune"])
    return ob


def build_brazier(name, seed):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd, rn = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold", "M_Rune"))
    kit.add(stone((1.2, 1.2, 0.22), (0, 0, 0.11), rng, sd, top_mi=g, chips=(2, 3)))
    kit.add(stone((0.9, 0.9, 0.2), (0, 0, 0.32), rng, s, chips=(1, 2)))
    bal = bm_lathe([(0.32, 0.42), (0.3, 0.5), (0.2, 0.56), (0.17, 0.75), (0.2, 0.9), (0.16, 1.02), (0.22, 1.08), (0.3, 1.14), (0.26, 1.18)], 8, phase=PI / 8)
    set_mi(bal, s)
    ar.bevel_sharp(bal, 0.015, 2, 50)
    ar.warp(bal, 0.008, 2.0)
    kit.add(bal)
    bowl = bm_lathe([(0.0, 1.17), (0.2, 1.18), (0.42, 1.26), (0.6, 1.42), (0.7, 1.58), (0.74, 1.62), (0.7, 1.65), (0.62, 1.6),
                     (0.52, 1.47), (0.3, 1.38), (0.0, 1.36)], 16)
    set_mi(bowl, gd)
    kit.add(bowl)
    for k in range(4):  # rim lugs / small claws
        a = k * PI / 2 + PI / 4
        claw = rib([(.236,1.167,.05,.062),(.466,1.257,.104,.081),
                    (.656,1.409,.109,.084),(.751,1.604,.085,.066),
                    (.73,1.73,.054,.044),(.647,1.844,.013,.021)],a)
        set_mi(claw,gd)
        kit.add(claw)
    for k in range(9):  # coals + a few hot embers
        a = rng.uniform(0, 2 * PI); r = rng.uniform(0, 0.38)
        mi = rn if k % 3 == 0 else sd
        kit.add(stone((0.18, 0.15, 0.12), (math.cos(a) * r, math.sin(a) * r, 1.42 + rng.uniform(0, 0.06)), rng, mi,
                      rot=(rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, 3)), chips=(1, 2), chip_depth=0.05, bev=0.02, micro=False))
    ob = kit.finalize(moss=0.3)
    aa.add_empty("SOCKET_fire_0", (0, 0, 1.55), parent=ob, kind="fire")
    register(ob, "brazier", collider=None, blocks=False, tags=["prop", "light"], extras={"sockets": ["SOCKET_fire_0"]})
    return ob


@family
def fam_props():
    out = []
    for v, sd in (("A", 81), ("B", 82)):
        if want(f"Plinth_{v}"):
            out.append(build_plinth(f"Plinth_{v}", sd, v))
    for v, sd in (("A", 83), ("B", 84)):
        if want(f"Obelisk_{v}"):
            out.append(build_obelisk(f"Obelisk_{v}", sd, v))
    if want("Brazier_A"):
        out.append(build_brazier("Brazier_A", 85))
    return out


# ============================================================================================= BANNERS

def sigil_paths():
    """Original 'sanctuary star' sigil in metres (x right, z up) around the sigil centre."""
    P = []
    P.append([(0, 0.46), (0.3, 0.0), (0, -0.46), (-0.3, 0.0), (0, 0.46)])          # outer diamond
    P.append([(0, 0.66), (0, 0.2)]); P.append([(0, -0.2), (0, -0.7)])             # spear line through it
    r = 0.15
    P.append([(math.cos(a) * r, math.sin(a) * r) for a in [2 * PI * k / 12 for k in range(13)]])  # central ring
    P.append([(-0.5, 0.16), (-0.38, 0.0), (-0.5, -0.16)]); P.append([(0.5, 0.16), (0.38, 0.0), (0.5, -0.16)])  # chevrons
    P.append([(-0.16, -0.58), (0, -0.48), (0.16, -0.58)])
    return P


def build_cloth(name, W, L, top, yc, seed, tatter=0.12, holes=2, fold=0.07, swallow=0.14):
    kit = Kit(name, seed)
    rng = kit.rng
    mr, mg = kit.mi("M_ClothRed"), kit.mi("M_Gold")
    tr = 0.07 / W
    us = [0.0, tr, tr * 1.8] + [tr * 1.8 + (1 - 3.6 * tr) * i / 9 for i in range(1, 9)] + [1 - tr * 1.8, 1 - tr, 1.0]
    vs = [0.0, 0.018, 0.034] + [0.034 + (1 - 0.034) * i / 28 for i in range(1, 29)]
    jag = {}
    for i, u in enumerate(us):
        jag[i] = rng.uniform(0, 1)

    def shortening(u, i=None):
        sw = swallow * (1 - abs(2 * u - 1)) ** 0.8
        j = tatter * (jag[i] if i is not None else 0.5)
        return sw + j

    def P(u, v, i=None):
        sh = shortening(u, i)
        x = (u - 0.5) * W * (1 - 0.05 * v)
        z = top - L * (v - sh * v ** 5)
        z -= 0.05 * abs(math.sin(PI * 4 * u)) * max(0.0, 1 - v * 12)         # scallops between hanging loops
        y = yc + (0.015 + fold * v ** 0.8) * math.sin(2 * PI * 2.3 * u + 0.7) + 0.05 * math.sin(2 * PI * 1.1 * u + 2.0) * v
        y -= 0.22 * v * v                                                       # bottom billows forward, away from the pole
        return Vector((x, y, z))

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    grid = [[bm.verts.new(P(u, v, i)) for i, u in enumerate(us)] for v in vs]
    holes_at = set()
    for _ in range(holes):   # torn slits running up from the ragged bottom edge
        hu = rng.randint(4, len(us) - 5)
        for j in range(len(vs) - 2 - rng.randint(2, 5), len(vs) - 1):
            holes_at.add((j, hu))
    for j in range(len(vs) - 1):
        for i in range(len(us) - 1):
            if (j, i) in holes_at:
                continue
            f = bm.faces.new([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]])
            u0 = (us[i] + us[i + 1]) / 2; v0 = (vs[j] + vs[j + 1]) / 2
            f.material_index = mg if (u0 < tr or u0 > 1 - tr or v0 < 0.018) else mr
            for l, (uu, vv) in zip(f.loops, ((us[i], vs[j]), (us[i + 1], vs[j]), (us[i + 1], vs[j + 1]), (us[i], vs[j + 1]))):
                l[uvl].uv = (uu, 1.0 - vv)   # glTF flips V: stored 1-v here => exported v = 0 at the top, 1 at the bottom
    # face winding: front must face -Y
    bm.normal_update()
    if sum(f.normal.y for f in bm.faces) > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])

    def N(u, v):
        e = 0.004
        du = P(min(1, u + e), v) - P(max(0, u - e), v)
        dv = P(u, min(1, v + e)) - P(u, max(0, v - e))
        n = dv.cross(du)
        if n.y > 0:
            n = -n
        return n.normalized()
    # raised gold sigil (part of the cloth mesh so it follows the engine's cloth animation via its UVs)
    cz = 0.36
    for path in sigil_paths():
        pts = []
        for (ax, az), (bx, bz) in zip(path[:-1], path[1:]):
            n = max(2, int(math.hypot(bx - ax, bz - az) / 0.07))
            for k in range(n):
                t = k / n
                pts.append((ax + (bx - ax) * t, az + (bz - az) * t))
        pts.append(path[-1])
        w = 0.038 if len(path) < 10 else 0.03
        rows = []
        for k, (px, pz) in enumerate(pts):
            a = pts[max(0, k - 1)]; b = pts[min(len(pts) - 1, k + 1)]
            tx, tz = b[0] - a[0], b[1] - a[1]
            tl = math.hypot(tx, tz) or 1
            nx, nz = -tz / tl, tx / tl
            row = []
            for side in (-1, 1):
                sx, sz = px + nx * w * side, pz + nz * w * side
                u = 0.5 + sx / W; v = cz - sz / L
                base = P(u, v); nn = N(u, v)
                row.append((bm.verts.new(base + nn * 0.004), bm.verts.new(base + nn * 0.022), (u, v)))
            rows.append(row)
        for r0, r1 in zip(rows[:-1], rows[1:]):
            (l0b, l0t, uvl0), (r0b, r0t, uvr0) = r0
            (l1b, l1t, uvl1), (r1b, r1t, uvr1) = r1
            for vs4, uv4 in (((l0t, r0t, r1t, l1t), (uvl0, uvr0, uvr1, uvl1)), ((l0b, l0t, l1t, l1b), (uvl0, uvl0, uvl1, uvl1)),
                             ((r0t, r0b, r1b, r1t), (uvr0, uvr0, uvr1, uvr1))):
                try:
                    f = bm.faces.new(vs4)
                except ValueError:
                    continue
                f.material_index = mg
                for l, (uu, vv) in zip(f.loops, uv4):
                    l[uvl].uv = (uu, 1.0 - vv)
    # orient sigil faces outward (towards -Y)
    for f in bm.faces:
        if f.material_index == mg:
            f.normal_update()
    kit.add(bm)
    ob = kit.finalize(smooth_angle=60, disp=0.0, moss=0.0, ao_samples=12, uv=True)
    return ob


def build_banner(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd, wd = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold", "M_Wood"))
    if variant in ("A", "C"):
        Hp = 7.4 if variant == "A" else 5.8
        W, L = (1.45, 4.6) if variant == "A" else (1.15, 3.3)
        kit.add(stone((1.0, 1.0, 0.4), (0, 0, 0.2), rng, sd, top_mi=g, chips=(2, 4)))
        kit.add(stone((0.66, 0.66, 0.35), (0, 0, 0.575), rng, s, chips=(1, 3)))
        pole = bm_lathe([(0.11, 0.7), (0.11, 0.95), (0.085, 1.0), (0.08, Hp - 0.6), (0.075, Hp)], 8, phase=PI / 8)
        set_mi(pole, wd)
        kit.add(pole)
        for zc in (0.95, Hp - 0.65):
            r = bm_lathe([(0.1, zc - 0.07), (0.125, zc - 0.04), (0.125, zc + 0.04), (0.1, zc + 0.07)], 12)
            set_mi(r, gd); kit.add(r)
        fin = bm_lathe([(0.09, Hp), (0.12, Hp + 0.08), (0.06, Hp + 0.2), (0.13, Hp + 0.36), (0.0, Hp + 0.78)], 6)
        set_mi(fin, gd); ar.bevel_sharp(fin, 0.01, 1, 50); kit.add(fin)
        zb = Hp - 0.75
        bar = bm_lathe([(0.0, -W / 2 - 0.32), (0.06, -W / 2 - 0.3), (0.045, -W / 2 - 0.18), (0.045, W / 2 + 0.18), (0.06, W / 2 + 0.3), (0.0, W / 2 + 0.32)], 8, axis="X")
        set_mi(bar, wd)
        for f in bar.faces:
            if abs(f.calc_center_median().x) > W / 2 + 0.17:
                f.material_index = gd
        kit.add(place(bar, (0, -0.14, zb)))
        top = zb - 0.06
        yc = -0.17
        if variant == "C":
            kit.cut(ar.chunk_cutter((0.5, -0.5, 0.35), 0.35, seed=seed))
        col = circ_col(0.5, Hp)
    else:
        # wall bracket: bronze arms off a wall plate (wall face at y = +0.3)
        zb = 6.0
        W, L = 1.2, 3.7
        kit.add(stone((0.5, 0.25, 0.8), (0, 0.18, zb + 0.0), rng, kit.mi("M_Stone"), chips=(1, 2), bev=0.03))   # stone corbel
        kit.add(stone((1.65, 0.08, 0.22), (0, 0.27, zb + 0.18), rng, gd, chips=None, bev=0.02, micro=False))
        for sx in (-1, 1):
            x = sx * (W / 2 + 0.12)
            kit.add(stone((0.09, 0.85, 0.09), (x, -0.2, zb + 0.18), rng, gd, chips=None, bev=0.02, micro=False))
            br = [(x - 0.04, 0.2, zb - 0.35), (x + 0.04, 0.2, zb - 0.35), (x + 0.04, 0.2, zb - 0.25), (x - 0.04, 0.2, zb - 0.25),
                  (x - 0.04, -0.55, zb + 0.14), (x + 0.04, -0.55, zb + 0.14), (x + 0.04, -0.55, zb + 0.24), (x - 0.04, -0.55, zb + 0.24)]
            kit.add(stone(None, (0, 0, 0), rng, gd, corners=br, chips=None, bev=0.015, micro=False))
            ball = bm_lathe([(0.0, -0.08), (0.06, -0.06), (0.08, 0.0), (0.06, 0.06), (0.0, 0.08)], 8)
            set_mi(ball, gd); kit.add(place(ball, (x, -0.66, zb + 0.18)))
            kit.add(stone((0.24, 0.05, 0.24), (x, 0.2, zb - 0.3), rng, gd, chips=None, bev=0.015, micro=False))
        bar = bm_lathe([(0.0, -W / 2 - 0.2), (0.05, -W / 2 - 0.18), (0.04, -W / 2 - 0.1), (0.04, W / 2 + 0.1), (0.05, W / 2 + 0.18), (0.0, W / 2 + 0.2)], 8, axis="X")
        set_mi(bar, wd)
        kit.add(place(bar, (0, -0.55, zb + 0.08)))
        top = zb + 0.03
        yc = -0.58
        col = None
    ob = kit.finalize(moss=0.25, ao_samples=12)
    cloth = build_cloth(name + "_Cloth", W, L, top, yc, seed + 100, tatter=0.18 if variant == "C" else 0.1,
                        holes=4 if variant == "C" else 1)
    cloth.parent = ob
    aa.set_extras(cloth, cloth=True, clothUV="u: 0 left .. 1 right across the width; v: 0 at the pinned top edge .. 1 at the tattered bottom",
                  pinnedV=0.0, width=W, length=L)
    register(ob, "banner", collider=col, blocks=False, tags=["banner", "animated_cloth"] + (["wall_mount"] if variant == "B" else []),
             extras={"cloth": cloth.name}, children=[cloth])
    return ob


@family
def fam_banners():
    out = []
    for v, sd in (("A", 91), ("B", 92), ("C", 93)):
        if want(f"Banner_{v}"):
            out.append(build_banner(f"Banner_{v}", sd, v))
    return out


# ============================================================================================= BRIDGES  (deck top z = 0)

def deck_paving(kit, rng, x0, x1, y0, y1, z=0.0, t=0.28):
    g = kit.mi("M_StoneFloor")
    y = y0
    while y < y1 - 0.05:
        L = min(rng.uniform(1.5, 2.3), y1 - y)
        if y1 - (y + L) < 0.8:
            L = y1 - y
        splits = [x0, x0 + (x1 - x0) * rng.uniform(0.38, 0.62), x1]
        for xa, xb in zip(splits[:-1], splits[1:]):
            kit.add(stone((xb - xa - 0.015, L - 0.015, t), ((xa + xb) / 2, y + L / 2, z - t / 2 + rng.uniform(-0.015, 0.01)), rng, g,
                          rot=(rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01), 0), chips=(1, 2), bev=0.035, chip_depth=0.1))
        y += L


def parapet(kit, rng, x, y0, y1, h=0.75, t=0.5, keep=None):
    s, g = kit.mi("M_Stone"), kit.mi("M_StoneFloor")
    y = y0
    while y < y1 - 0.05:
        L = min(rng.uniform(2.4, 3.4), y1 - y)
        if y1 - (y + L) < 1.2:
            L = y1 - y
        if keep is None or keep(y, y + L):
            kit.add(stone((t, L - 0.012, h - 0.18), (x, y + L / 2, (h - 0.18) / 2), rng, s, chips=(1, 3)))
            kit.add(stone((t + 0.14, L - 0.012, 0.18), (x, y + L / 2, h - 0.09), rng, s, top_mi=g, chips=(1, 2), bev=0.035))
        y += L


def bridge_body(kit, rng, y0, y1, W=5.0, arch=True):
    """Spandrel masonry + voussoir barrel under the deck (deck underside at z = -0.28)."""
    M = M_at(0, 0, 0, rz=PI / 2)   # masonry local x → world y
    r_in, r_out, cz = 3.15, 3.9, -4.75
    ar.masonry(kit, rng, y0, y1, -6.6, -0.28, W, course=(1.1, 1.5), blen=(2.2, 3.4), M=M, bev=0.05, chips=(1, 2))
    if arch:
        arc = [(math.cos(a) * r_out, cz + math.sin(a) * r_out) for a in [PI * k / 16 for k in range(1, 16)]]
        poly = [(-r_in, -12.0), (r_in, -12.0), (r_in, cz), (r_out, cz)] + arc + [(-r_out, cz), (-r_in, cz)]
        cyl = ar.bm_prism(poly, -W, W)
        xform(cyl, M_at(0, 0, 0, rz=PI / 2))   # opening in the YZ plane, running across the bridge (X)
        kit.cut(cyl, frac_mat="M_Stone")
        # voussoir barrel: proud face rings on both faces + inner barrel stones
        ar.arch_ring(kit, rng, 0, cz, r_in, r_out, W + 0.24, 11, key_extra=0.3, key_proud=0.1, M=M_at(0, 0, 0, rz=PI / 2), bev=0.06)
    # broken hanging bottom (the sanctuary floats — piers end in a fracture, not on ground)
    kit.cut(ar.fracture_cutter((0, (y0 + y1) / 2, -6.3), (W + 2, y1 - y0 + 2), -6.3, amp=0.55, seed=y0 + 3, rot=(PI, 0, 0), freq=0.9))


def build_bridge(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    W, y0, y1 = 5.0, -4.0, 4.0
    deck_paving(kit, rng, -W / 2 + 0.5, W / 2 - 0.5, y0, y1)
    s = kit.mi("M_Stone")
    for sx in (-1, 1):   # projecting string course at deck level: strong horizontal line under the parapets
        y = y0
        while y < y1 - 0.05:
            L = min(rng.uniform(2.6, 4.0), y1 - y)
            if y1 - (y + L) < 1.2:
                L = y1 - y
            kit.add(stone((0.5, L - 0.012, 0.3), (sx * (W / 2 + 0.05), y + L / 2, -0.43), rng, s, chips=(1, 2), bev=0.04))
            y += L
    if variant == "A":
        for sx in (-1, 1):
            parapet(kit, rng, sx * (W / 2 - 0.25), y0, y1, h=0.8)
        bridge_body(kit, rng, y0, y1, W)
        ex = {"deckTop": 0.0, "connects": ["-Z", "+Z"]}
        tags = ["bridge", "walkable"]
    else:
        parapet(kit, rng, -(W / 2 - 0.25), y0, y1, h=0.8, keep=lambda a, b: b < 2.6)
        parapet(kit, rng, (W / 2 - 0.25), y0, y1, h=0.8, keep=lambda a, b: b < 1.4 or a > 3.0)
        bridge_body(kit, rng, y0, y1, W)
        kit.cut(ar.fracture_cutter((0, 2.4, -2.5), (W + 2, 11), -2.5, amp=0.9, seed=seed, rot=(-PI / 2, 0, 0), freq=0.75, tilt=(0.15, 0.0)))
        # hanging slab about to fall
        hb = kit.add(stone((1.4, 1.0, 0.3), (0, 0, 0), rng, kit.mi("M_StoneFloor"), chips=(2, 4)))
        xform(hb, M_at(-1.0, 2.6, -0.45, rx=-0.55, ry=0.1))
        ex = {"deckTop": 0.0, "connects": ["-Z"], "brokenEnd": "+Z"}
        tags = ["bridge", "walkable", "ruin"]
    ob = kit.finalize(moss=0.5)
    register(ob, "bridge", colliders=[box_col(0.35, 4.0, 1.0, x=-(W / 2 - 0.25)), box_col(0.35, 4.0, 1.0, x=(W / 2 - 0.25))],
             blocks=False, tags=tags, extras=ex)
    return ob


def build_bridge_end(name, seed):
    kit = Kit(name, seed)
    rng = kit.rng
    W, y0, y1 = 5.0, -2.0, 2.0
    s, g, gd, sd = kit.mi("M_Stone"), kit.mi("M_StoneFloor"), kit.mi("M_Gold"), kit.mi("M_StoneDark")
    deck_paving(kit, rng, -W / 2 + 0.5, W / 2 - 0.5, y0, y1)
    for sx in (-1, 1):
        parapet(kit, rng, sx * (W / 2 - 0.25), y0 + 0.9, y1, h=0.8)
        # newel post at the landward end, gold cap
        kit.add(stone((0.85, 0.85, 1.15), (sx * (W / 2 - 0.25), y0 + 0.45, 0.575), rng, s, chips=(1, 3)))
        kit.add(stone((1.0, 1.0, 0.2), (sx * (W / 2 - 0.25), y0 + 0.45, 1.25), rng, s, top_mi=g, chips=(1, 2)))
        cap = bm_lathe([(0.0, 1.35), (0.22, 1.36), (0.26, 1.45), (0.18, 1.6), (0.0, 1.72)], 10)
        set_mi(cap, gd)
        kit.add(place(cap, (sx * (W / 2 - 0.25), y0 + 0.45, 0)))
    # battered abutment: courses step outwards going down, wing walls splay to the land side
    M = M_at(0, 0, 0, rz=PI / 2)
    for k, (za, zb, grow) in enumerate(((-1.3, -0.28, 0.0), (-2.4, -1.3, 0.25), (-3.6, -2.4, 0.5))):
        ar.masonry(kit, rng, y0 - grow, y1, za, zb, W + grow * 2, course=(0.5, 0.6), blen=(1.4, 2.4), M=M, chips=(1, 3))
    kit.cut(ar.fracture_cutter((0, 0, -3.4), (W + 4, 7), -3.4, amp=0.5, seed=seed, rot=(PI, 0, 0), freq=0.9))
    ob = kit.finalize(moss=0.6)
    register(ob, "bridge", colliders=[box_col(0.45, 2.0, 1.4, x=-(W / 2 - 0.25)), box_col(0.45, 2.0, 1.4, x=(W / 2 - 0.25))], blocks=False,
             tags=["bridge", "walkable", "abutment"], extras={"deckTop": 0.0, "connects": ["+Z"], "landSide": "-Z"})
    return ob


@family
def fam_bridges():
    out = []
    for v, sd in (("A", 101), ("B", 102)):
        if want(f"Bridge_{v}"):
            out.append(build_bridge(f"Bridge_{v}", sd, v))
    if want("BridgeEnd_A"):
        out.append(build_bridge_end("BridgeEnd_A", 103))
    return out


# ============================================================================================= TEMPLE

def stylobate(kit, rng, hw, d0, d1, steps=3, rise=0.45, tread=0.6, broken=None):
    """Stepped platform; level k spans x ±(hw - k*tread), y d0 + k*tread .. d1. Returns top z."""
    s, g, sd = kit.mi("M_Stone"), kit.mi("M_StoneFloor"), kit.mi("M_StoneDark")
    for k in range(steps):
        x0, x1 = -hw + k * tread, hw - k * tread
        ya, yb = d0 + k * tread, d1 - k * tread * 0.5
        x = x0
        while x < x1 - 0.05:
            L = min(rng.uniform(3.0, 4.4), x1 - x)
            if x1 - (x + L) < 1.4:
                L = x1 - x
            if not (broken and broken(x, x + L, k)):
                b = stone((L - 0.015, yb - ya, rise), ((2 * x + L) / 2, (ya + yb) / 2, k * rise + rise / 2), rng, sd if k == 0 else s,
                          chips=(1, 3), bev=0.06)
                mi_by_normal(b, g, 0.6)
                kit.add(b)
            x += L
    return steps * rise


def pediment(kit, rng, hw, z, yf, depth, rise):
    """Tympanum + raking cornices + acroteria + circular rune window. Returns apex z."""
    s, gd, rn, sd = kit.mi("M_Stone"), kit.mi("M_Gold"), kit.mi("M_Rune"), kit.mi("M_StoneDark")
    # tympanum wall (recessed)
    ty = ar.bm_prism([(-hw + 0.35, z), (hw - 0.35, z), (0, z + rise - 0.25)], yf + 0.3, yf + depth)
    set_mi(ty, s)
    ar.bevel_all(ty, 0.03, 2)
    kit.add(ty)
    # raking cornices
    ang = math.atan2(rise, hw)
    for sx in (-1, 1):
        L = math.hypot(hw + 0.3, rise)
        c = Vector((sx * (hw + 0.3) / 2, yf + depth / 2 - 0.15, z + rise / 2 + 0.12))
        for k in range(2):
            seg = kit.add(stone((L / 2 - 0.02, depth + 0.3, 0.42), (0, 0, 0), rng, s, chips=(1, 2), bev=0.045))
            off = (k - 0.5) * L / 2
            xform(seg, Matrix.Translation(c) @ rot_matrix(0, sx * ang, 0) @ Matrix.Translation(Vector((off, 0, 0))))
        # gold edge on the raking cornice
        gb = kit.add(stone((L, 0.06, 0.06), (0, 0, 0), rng, gd, chips=None, bev=0.015, micro=False))
        xform(gb, Matrix.Translation(c + Vector((0, -(depth + 0.3) / 2 - 0.01, -0.12))) @ rot_matrix(0, sx * ang, 0))
        # corner acroterion
        kit.add(stone((0.6, 0.6, 0.5), (sx * (hw + 0.1), yf + 0.3, z + 0.45), rng, s, chips=(1, 2)))
        ac = bm_lathe([(0.0, 0.0), (0.2, 0.02), (0.25, 0.15), (0.12, 0.35), (0.16, 0.45), (0.0, 0.75)], 8)
        set_mi(ac, gd); kit.add(place(ac, (sx * (hw + 0.1), yf + 0.3, z + 0.7)))
    # apex acroterion
    kit.add(stone((0.8, 0.6, 0.55), (0, yf + 0.3, z + rise + 0.25), rng, s, chips=(1, 2)))
    ac = bm_lathe([(0.0, 0.0), (0.3, 0.02), (0.36, 0.2), (0.15, 0.45), (0.22, 0.6), (0.0, 1.05)], 8)
    set_mi(ac, gd); kit.add(place(ac, (0, yf + 0.3, z + rise + 0.5)))
    # circular rune window: stone ring + gold inner ring + glowing glyph disc behind
    wc = Vector((0, yf + 0.3, z + rise * 0.42))
    ring = bm_lathe([(0.62, -0.18), (0.95, -0.18), (1.02, -0.1), (1.02, 0.1), (0.95, 0.18), (0.62, 0.18), (0.62, -0.18)], 18, axis="Y",
                    cap_bottom=False, cap_top=False)
    set_mi(ring, s); kit.add(place(ring, wc))
    gr = bm_lathe([(0.56, -0.12), (0.64, -0.12), (0.64, 0.12), (0.56, 0.12), (0.56, -0.12)], 18, axis="Y", cap_bottom=False, cap_top=False)
    set_mi(gr, gd); kit.add(place(gr, wc))
    disc = bm_lathe([(0.0, 0.12), (0.58, 0.12)], 18, axis="Y", cap_bottom=False, cap_top=False)
    set_mi(disc, sd); kit.add(place(disc, wc))
    for k in range(8):
        a = 2 * PI * k / 8
        o = wc + Vector((math.cos(a) * 0.38, -0.12 - 0.01 + 0.12, math.sin(a) * 0.38)) + Vector((0, 0.0, 0))
        up = Vector((math.cos(a), 0, math.sin(a)))
        right = up.cross(Vector((0, -1, 0)))
        ar.glyph(kit, rn, o, right, up, 0.2, rng, stroke=0.04, thick=0.02)
    star = [(0, 0.16, 0, -0.16), (-0.16, 0, 0.16, 0), (-0.11, -0.11, 0.11, 0.11), (-0.11, 0.11, 0.11, -0.11)]
    ar.glyph(kit, rn, wc + Vector((0, 0.0, 0)), (1, 0, 0), (0, 0, 1), 1.0, rng, stroke=0.05, thick=0.02, segs=star)
    return z + rise


def roof(kit, rng, hw, z, y0, y1, rise):
    sd, s = kit.mi("M_StoneDark"), kit.mi("M_Stone")
    ang = math.atan2(rise, hw)
    L = math.hypot(hw, rise)
    for sx in (-1, 1):
        sl = kit.add(stone((L + 0.15, y1 - y0, 0.3), (0, 0, 0), rng, sd, chips=(1, 2), bev=0.04))
        c = Vector((sx * hw / 2, (y0 + y1) / 2, z + rise / 2 + 0.12))
        xform(sl, Matrix.Translation(c) @ rot_matrix(0, sx * ang, 0))
        n = 7
        for k in range(n):   # cover-tile ribs running down the slope
            yk = y0 + 0.35 + k * (y1 - y0 - 0.7) / (n - 1)
            rb = kit.add(stone((L - 0.2, 0.16, 0.12), (0, 0, 0), rng, s, chips=None, bev=0.04, segs=1, micro=False, warp_amp=0.01))
            xform(rb, Matrix.Translation(Vector((sx * hw / 2, yk, z + rise / 2 + 0.33))) @ rot_matrix(0, sx * ang, 0))
    ridge = bm_lathe([(0.0, y0), (0.2, y0 + 0.02), (0.2, y1 - 0.02), (0.0, y1)], 8, axis="Y")
    xform(ridge, Matrix.Rotation(PI / 2, 4, "X") @ Matrix.Rotation(-PI / 2, 4, "X"))
    set_mi(ridge, s)
    kit.add(place(ridge, (0, 0, z + rise + 0.3)))


def build_temple_front(name, seed):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd, rn = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold", "M_Rune"))
    hw = 10.0
    zt = stylobate(kit, rng, hw, -4.4, 4.6)
    yc = -2.75
    r0, H = 0.56, 6.9
    top = 0
    for x in (-8.1, -4.86, -1.62, 1.62, 4.86, 8.1):
        zs, zc, top, R = column(kit, rng, x, yc, zt, r0=r0, H=H, nd=4, flutes=12, lseg=12, big=1.95, tiers=1, vseg=6, caps=False, spf=2, plate=False)
    ez = entablature(kit, rng, -9.15, 9.15, top, 1.8, joints=(-8.1, -4.86, -1.62, 1.62, 4.86, 8.1), y=yc, runes=True)
    # side entablature returns back to the cella
    for sx in (-1, 1):
        kit.add(stone((1.8, 5.6, 0.72), (sx * 8.25, yc + 0.9 + 2.8, top + 0.36), rng, s, chips=(1, 3)))
        kit.add(stone((1.9, 5.6, 0.7), (sx * 8.25, yc + 0.9 + 2.8, top + 1.07), rng, s, chips=(1, 3)))
        kit.add(stone((2.3, 5.8, 0.4), (sx * 8.25, yc + 0.9 + 2.8, top + 1.62), rng, s, chips=(1, 2)))
    apex = pediment(kit, rng, 9.45, ez, yc - 1.05, 1.6, 2.0)
    roof(kit, rng, 9.45, ez, yc - 0.6, 4.6, 2.0)
    # cella front wall with doorway
    wy0, wy1 = -0.3, 0.9
    ar.masonry(kit, rng, -7.4, 7.4, zt, top, wy1 - wy0, course=(1.5, 2.0), blen=(2.8, 4.0), M=M_at(0, (wy0 + wy1) / 2, 0), chips=(0, 2))
    dw, dh = 1.5, 5.4
    kit.cut(ar.bm_prism([(-dw, zt - 0.05), (dw, zt - 0.05), (dw, zt + dh), (-dw, zt + dh)], wy0 - 0.5, wy1 + 0.5))
    # door frame: jambs, lintel with gold fillet and a rune, dark interior box
    for sx in (-1, 1):
        kit.add(stone((0.45, 0.35, dh), (sx * (dw + 0.2), wy0 - 0.1, zt + dh / 2), rng, s, chips=(1, 2), bev=0.04))
    kit.add(stone((2 * dw + 1.3, 0.45, 0.7), (0, wy0 - 0.12, zt + dh + 0.35), rng, s, chips=(1, 2)))
    kit.add(stone((2 * dw + 1.5, 0.5, 0.18), (0, wy0 - 0.14, zt + dh + 0.79), rng, s, chips=(0, 2)))
    kit.add(stone((2 * dw + 1.35, 0.05, 0.07), (0, wy0 - 0.36, zt + dh + 0.08), rng, gd, chips=None, bev=0.015, micro=False))
    ar.glyph(kit, rn, (0, wy0 - 0.35, zt + dh + 0.38), (1, 0, 0), (0, 0, 1), 0.42, rng, stroke=0.06, thick=0.03)
    inner = bm_box(2 * dw + 0.6, 2.6, dh + 0.6, (0, wy1 + 1.3, zt + dh / 2))
    bmesh.ops.reverse_faces(inner, faces=inner.faces[:])
    bmesh.ops.delete(inner, geom=[f for f in inner.faces if f.calc_center_median().y < wy1 + 0.01], context="FACES")
    set_mi(inner, sd)
    kit.add(inner)
    # antae / pilasters closing the cella front
    for sx in (-1, 1):
        for k in range(3):
            hh = (top - zt) / 3
            kit.add(stone((0.9, 1.5, hh - 0.01), (sx * 7.75, (wy0 + wy1) / 2, zt + hh * k + hh / 2), rng, s, chips=(1, 2)))
        # side walls returning to the back (short, slightly ruined)
        ar.masonry(kit, rng, wy1, 4.4, zt, top, 1.0, course=(1.6, 2.2), blen=(3.5, 3.6), M=M_at(sx * 7.75, 0, 0, rz=PI / 2), chips=(0, 2))
    # steps' worn moss pockets get help from rubble
    ar.rubble(kit, rng, (6.5, -5.6, 0), 1.5, 3, size=(0.25, 0.6))
    ar.rubble(kit, rng, (-7.5, -5.4, 0), 1.2, 2, size=(0.25, 0.5))
    kit.cut(ar.chunk_cutter((-9.9, -4.3, 0.6), 0.9, seed=seed + 1))
    ob = kit.finalize(moss=0.5, ao_samples=16)
    cols = [box_col(10.0, 4.5, round(zt, 2), y_blender=0.1)]
    cols += [circ_col(r0 + 0.35, round(apex, 1), x=x, y_blender=yc) for x in (-8.1, -4.86, -1.62, 1.62, 4.86, 8.1)]
    cols += [box_col(7.4, 0.65, round(top, 1), y_blender=0.3)]
    aa.add_empty("SOCKET_door_0", (0, wy0, zt), parent=ob, kind="door")
    register(ob, "temple", colliders=cols, tags=["hero", "landmark", "tall"],
             extras={"sockets": ["SOCKET_door_0"], "platformTop": round(zt, 2), "note": "platform walkable at platformTop"})
    return ob


def paving(kit, rng, x0, x1, y0, y1, z, size=(1.7, 2.4), t=0.14, missing=0.15, heave=0.2, keep=None):
    g = kit.mi("M_StoneFloor")
    y = y0
    while y < y1 - 0.1:
        D = min(rng.uniform(*size) * 0.8, y1 - y)
        if y1 - (y + D) < size[0] * 0.4:
            D = y1 - y
        x = x0 + (rng.uniform(-0.6, 0) if y > y0 else 0)
        while x < x1 - 0.1:
            L = min(rng.uniform(*size), x1 - x)
            if x1 - (x + L) < size[0] * 0.4:
                L = x1 - x
            xa = max(x, x0)
            cx, cy = (xa + x + L) / 2, y + D / 2
            if rng.random() > missing and (keep is None or keep(cx, cy)):
                hv = rng.random() < heave
                kit.add(stone((x + L - xa - 0.03, D - 0.03, t), (cx, cy, z + t / 2 + (rng.uniform(0.02, 0.1) if hv else rng.uniform(-0.02, 0.0))), rng, g,
                              rot=((rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(-0.1, 0.1)) if hv else (0, 0, rng.uniform(-0.01, 0.01))),
                              chips=(1, 3), chip_depth=0.18, bev=0.035))
            x += L
        y += D


def build_temple_ruin(name, seed):
    kit = Kit(name, seed)
    rng = kit.rng
    s, sd, g, gd = (kit.mi(m) for m in ("M_Stone", "M_StoneDark", "M_StoneFloor", "M_Gold"))
    hw = 8.0

    def broken(xa, xb, k):
        return (k >= 1 and xb > 5.6 and rng.random() < 0.7) or (k == 1 and xa < -6.8)
    zt = stylobate(kit, rng, hw, -6.0, 6.0, steps=2, broken=broken)
    paving(kit, rng, -7.2, 5.4, -5.3, 5.9, zt, missing=0.22, heave=0.25,
           keep=lambda x, y: not (abs(x) > 3.8 and abs(x) < 5.4 and y > -1.5) and not (y > 4.3 and abs(x) < 5.4))
    zt += 0.14
    # cella footprint, low ruined walls
    for sx in (-1, 1):
        prof = ar.ruin_profile(rng, -1.0, 5.4, 0.6, 3.2, n=3)
        ar.masonry(kit, rng, -1.0, 5.4, zt, 3.4, 1.0, course=(0.6, 0.8), blen=(1.2, 2.0), M=M_at(sx * 4.6, 0, 0, rz=PI / 2),
                   keep=lambda xa, xb, za, zb, ci, p=prof: zb <= zt + p((xa + xb) / 2))
    profb = ar.ruin_profile(rng, -4.1, 4.1, 0.4, 2.4, n=3)
    ar.masonry(kit, rng, -4.1, 4.1, zt, 3.0, 1.0, course=(0.6, 0.8), blen=(1.2, 2.0), M=M_at(0, 4.9, 0),
               keep=lambda xa, xb, za, zb, ci: zb <= zt + profb((xa + xb) / 2))
    profd = ar.ruin_profile(rng, -4.1, 4.1, 0.5, 2.8, n=3)
    ar.masonry(kit, rng, -4.1, 4.1, zt, 3.2, 1.0, course=(0.6, 0.8), blen=(1.2, 2.0), M=M_at(0, -1.0, 0),
               keep=lambda xa, xb, za, zb, ci: (zb <= zt + profd((xa + xb) / 2)) and not (-1.2 < (xa + xb) / 2 < 1.2))
    # front columns: one standing with a cantilevered architrave fragment, the rest stumps
    yc = -3.6
    r0, H = 0.52, 6.6
    zs, zc, top, R = column(kit, rng, -5.2, yc, zt, r0=r0, H=H, nd=4, flutes=12, lseg=16, big=1.9, tiers=1, jitter=0.03, vseg=10)
    a1 = kit.add(stone((3.6, 1.6, 0.72), (-4.4, yc, top + 0.36), rng, s, chips=(2, 3)))
    kit.cut(ar.fracture_cutter((-2.9, yc, top), (2, 2), top, amp=0.25, seed=seed, rot=(0, PI / 2 - 0.3, 0)), only=[a1])
    for x, h in ((-1.75, 1.6), (1.75, 3.6), (5.2, 0.9)):
        column(kit, rng, x, yc, zt, r0=r0, H=H, nd=4, flutes=12, lseg=16, big=1.9, tiers=1, capital=False, jitter=0.05, upto=zt + h)
        kit.cut(ar.fracture_cutter((x, yc, zt + h), (2, 2), zt + h, amp=0.3, seed=seed + x, tilt=(rng.uniform(-0.4, 0.4), 0.2), freq=1.2))
    # fallen pieces: drums, pediment corner fragment, architrave block
    for i, (x, y, yaw) in enumerate(((2.6, -6.9, 0.5), (4.2, -6.4, -0.2))):
        lay_drum(kit, rng, 2 + i, x, y, yaw, r0=r0, H=H, nd=4)
    ped = [(0, -0.8, 0), (3.6, -0.8, 0), (3.6, -0.8, 0.5), (0, -0.8, 1.3), (0, 0.8, 0), (3.6, 0.8, 0), (3.6, 0.8, 0.5), (0, 0.8, 1.3)]
    pb = kit.add(stone(None, (0, 0, 0), rng, s, corners=ped, chips=(2, 3)))
    xform(pb, M_at(-3.8, -7.6, 0.0, rz=0.35, rx=0.12))
    kit.cut(ar.fracture_cutter((-3.2, -7.4, 0.5), (3, 3), 0.5, amp=0.3, seed=seed + 9, rot=(0, -PI / 2, 0.35)), only=[pb])
    ab = kit.add(stone((3.2, 0.9, 0.7), (0, 0, 0), rng, s, chips=(2, 4)))
    xform(ab, M_at(6.9, 2.2, zt * 0 + 0.42, rz=1.3, ry=0.12))
    ar.rubble(kit, rng, (1.0, -6.8, 0), 2.2, 10, size=(0.2, 0.6))
    ar.rubble(kit, rng, (2.4, 2.0, zt), 2.0, 6, size=(0.2, 0.5))
    kit.cut(ar.chunk_cutter((7.9, -5.9, 0.5), 1.1, seed=seed + 4))
    kit.recenter()
    ob = kit.finalize(moss=0.75, ao_samples=16)
    cols = [box_col(8.0, 6.0, round(zt, 2))]
    register(ob, "temple", colliders=cols, tags=["landmark", "ruin", "tall"], extras={"platformTop": round(zt, 2)})
    return ob


@family
def fam_temple():
    out = []
    if want("TempleFront_A"):
        out.append(build_temple_front("TempleFront_A", 111))
    if want("TempleRuin_A"):
        out.append(build_temple_ruin("TempleRuin_A", 112))
    return out


# ============================================================================================= FLOOR SLABS

def build_slabs(name, seed, variant):
    kit = Kit(name, seed)
    rng = kit.rng
    g, s, sd = kit.mi("M_StoneFloor"), kit.mi("M_Stone"), kit.mi("M_StoneDark")
    specs = {
        "A": [((1.2, 0.9, 0.22), (-0.6, 0.2, 0.06), (0.06, -0.03, 0.2)), ((1.0, 1.0, 0.22), (0.55, -0.15, 0.2), (-0.25, 0.08, -0.3)),
              ((0.8, 0.7, 0.2), (0.25, 0.75, 0.08), (0.04, 0.1, 0.6)), ((0.7, 0.5, 0.18), (-0.2, -0.75, 0.05), (0.0, 0.0, 1.0))],
        "B": [((1.4, 1.1, 0.25), (0.0, 0.0, 0.04), (0.03, 0.02, 0.1)), ((1.1, 0.9, 0.22), (0.2, 0.1, 0.27), (0.12, -0.1, 0.5)),
              ((0.9, 0.7, 0.2), (-0.1, -0.2, 0.47), (-0.1, 0.06, 1.2)), ((0.6, 0.5, 0.18), (1.0, -0.6, 0.06), (0.3, 0.2, 2.0)),
              ((0.5, 0.45, 0.16), (-1.0, 0.6, 0.05), (0.0, -0.2, 0.4))],
        "C": [((1.3, 1.0, 0.24), (-0.7, 0.0, 0.02), (0.0, 0.0, 0.0)), ((1.2, 1.0, 0.24), (0.65, 0.05, 0.12), (0.0, 0.35, 0.0)),
              ((1.25, 0.95, 0.24), (-0.65, 1.05, -0.02), (0.02, 0.0, 0.05)), ((1.2, 0.9, 0.24), (0.7, 1.05, 0.05), (-0.15, 0.1, -0.06)),
              ((1.25, 0.9, 0.24), (0.0, -1.05, 0.04), (0.2, 0.0, 0.08))],
    }[variant]
    parts = []
    for (sz, loc, rot) in specs:
        b = kit.add(stone(sz, loc, rng, g, rot=rot, chips=(2, 4), chip_depth=0.16, bev=0.04, warp_amp=0.02))
        parts.append(b)
    # break a couple of slabs
    kit.cut(ar.fracture_cutter((parts and 0.0, 0, 0.3), (3, 3), 0.3, amp=0.25, seed=seed, rot=(0, PI / 2, 0.6 + seed)), only=[parts[0]])
    kit.cut(ar.chunk_cutter((parts and 1.2 or 0, -0.6, 0.1), 0.45, seed=seed + 1))
    top = max(kit.parts, key=lambda p: ar.bbox(p)[1].z)
    lo_, hi_ = ar.bbox(top)
    cz_ = hi_.z - 0.02
    kit.cut(ar.crack_cutter([Vector((lo_.x + (hi_.x - lo_.x) * (0.1 + 0.08 * i), lo_.y + (hi_.y - lo_.y) * (0.5 + 0.18 * math.sin(i * 1.7)), cz_))
                             for i in range(11)], [Vector((0, 0, 1))] * 11, width=0.04, depth=0.09), only=[top])
    ar.rubble(kit, rng, (0, 0, 0), 1.3, 5, size=(0.12, 0.3), mi=s, flat=True)
    for p in kit.parts:
        mi_by_normal(p, g, 0.6)
    kit.recenter()
    ob = kit.finalize(moss=0.9)
    register(ob, "floor_debris", collider=None, blocks=False, tags=["decal_like", "low"])
    return ob


@family
def fam_slabs():
    out = []
    for v, sd in (("A", 121), ("B", 122), ("C", 123)):
        if want(f"FloorSlab_{v}"):
            out.append(build_slabs(f"FloorSlab_{v}", sd, v))
    return out


# ============================================================================================= PREVIEW / EXPORT

PREV = []


def show_only(objs, offsets):
    for m in MODULES:
        for o in [m["obj"]] + m["children"]:
            o.hide_render = True
    for o, off in zip(objs, offsets):
        o.location = Vector(off)
        o.hide_render = False
        for c in o.children_recursive:
            c.hide_render = False
    bpy.context.view_layer.update()


def reset_positions():
    for m in MODULES:
        m["obj"].location = (0, 0, 0)
        m["obj"].hide_render = False
        for c in m["children"]:
            c.hide_render = False
    bpy.context.view_layer.update()


def extent(o):
    lo, hi = ar.world_bbox([o] + list(o.children_recursive))
    return lo - o.location, hi - o.location


def grid_layout(objs, max_w, gap=1.5, lift=0.0, minw=None, row_extra=0.0):
    """Pack objects left→right into rows no wider than max_w; rows recede in +Y. Returns offsets, total width, total depth."""
    rows, cur, w = [], [], 0.0
    for o in objs:
        lo, hi = extent(o)
        ow = max(hi.x - lo.x, (minw or {}).get(o.name, 0.0))
        if cur and w + gap + ow > max_w:
            rows.append(cur); cur, w = [], 0.0
        cur.append(o); w += (gap if len(cur) > 1 else 0) + ow
    if cur:
        rows.append(cur)
    offs = {}
    y = 0.0
    tw = 0.0
    depths = []
    for r in rows:
        ws = [extent(o) for o in r]
        cws = [max(hi.x - lo.x, (minw or {}).get(o.name, 0.0)) for o, (lo, hi) in zip(r, ws)]
        tot = sum(cws) + gap * (len(r) - 1)
        tw = max(tw, tot)
        x = -tot / 2
        dmax = max(hi.y - lo.y for lo, hi in ws)
        for o, (lo, hi), cw in zip(r, ws, cws):
            offs[o.name] = (x + (cw - (hi.x - lo.x)) / 2 - lo.x, y - (lo.y + hi.y) / 2, lift)
            x += cw + gap
        depths.append(dmax)
        y += dmax / 2 + gap * 1.5 + (0)
    # second pass: proper row spacing
    y = 0.0
    out = {}
    for k, r in enumerate(rows):
        if k:
            y += depths[k - 1] / 2 + depths[k] / 2 + gap * 2 + row_extra
        for o in r:
            ox, oy, oz = offs[o.name]
            lo, hi = extent(o)
            out[o.name] = (ox, y - (lo.y + hi.y) / 2, oz)
    td = y
    for k in out:
        out[k] = (out[k][0], out[k][1] - td / 2, out[k][2])
    return [out[o.name] for o in objs], tw, td + (depths[0] + depths[-1]) / 2


def fit(objs, pitch=18.0, pad=1.08):
    lo, hi = ar.world_bbox(objs)
    c = (lo + hi) / 2
    w, h, d = hi.x - lo.x, hi.z - lo.z, hi.y - lo.y
    p = math.radians(pitch)
    vis_h = h * math.cos(p) + d * math.sin(p)
    dist = max(w * 1.42, vis_h * 2.55) * pad + d * 0.5 * math.cos(p)
    return lo, hi, c, dist


def render_family(tag, objs, beauty=None, game=None, gap=1.5, lift=0.0, max_w=40.0, game_w=17.0, res=(1280, 720)):
    if not RENDER or not objs:
        return
    offs, tw, td = grid_layout(objs, max_w, gap, lift)
    show_only(objs, offs)
    bb = dict(yaw_deg=30, pitch_deg=18)
    bb.update(beauty or {})
    lo, hi, c, dist = fit(objs, bb["pitch_deg"])
    b = dict(target=(c.x, c.y, lo.z + (hi.z - lo.z) * 0.42), distance=dist, res=res)
    b.update(bb)
    PREV.append(aa.render_preview(f"arch_{tag}_beauty", **b))
    offs, tw, td = grid_layout(objs, game_w, gap, lift)
    show_only(objs, offs)
    lo, hi, c, _ = fit(objs, 42)
    g = dict(target=(c.x, c.y, 1.0 + lift * 0.6), distance=25.0, yaw_deg=0, pitch_deg=42, res=res)
    g.update(game or {})
    PREV.append(aa.render_preview(f"arch_{tag}_game", **g))
    reset_positions()


RENDER_SPECS = {
    "pillars": dict(max_w=36, game_w=19),
    "arches": dict(max_w=40, game_w=30),
    "colonnades": dict(max_w=40, game_w=30),
    "walls": dict(max_w=40, game_w=20),
    "stairs": dict(max_w=30, game_w=20),
    "props": dict(max_w=30, game_w=18),
    "banners": dict(max_w=20, game_w=18, gap=3.0, beauty=dict(pitch_deg=10, yaw_deg=25)),
    "bridges": dict(max_w=30, game_w=20, lift=7.5, gap=3.0, beauty=dict(pitch_deg=12, yaw_deg=62)),
    "temple": dict(max_w=60, game_w=60, gap=4.0, game=dict(distance=40)),
    "slabs": dict(max_w=16, game_w=14),
}


def contact_sheet():
    objs = [m["obj"] for m in MODULES]
    if not RENDER or not objs:
        return
    minw = {m["obj"].name: (len(m["obj"].name) + 7) * 0.5 for m in MODULES}
    offs, tw, td = grid_layout(objs, 80.0, gap=2.5, minw=minw, row_extra=3.5)
    labels = []
    lift_cat = {m["obj"].name: (6.8 if m["category"] == "bridge" else 0.0) for m in MODULES}
    offs = [(x, y, lift_cat[o.name]) for (x, y, z), o in zip(offs, objs)]
    tm = bpy.data.materials.get("SHEET_txt") or bpy.data.materials.new("SHEET_txt")
    tm.use_nodes = True
    bs = next(n for n in tm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (1.0, 0.92, 0.7, 1)
    bs.inputs["Emission Color"].default_value = (1.0, 0.92, 0.7, 1); bs.inputs["Emission Strength"].default_value = 2.0
    for (x, y, z), o, m in zip(offs, objs, MODULES):
        lo, hi = extent(o)
        cu = bpy.data.curves.new("SHEETTXT_" + o.name, "FONT")
        cu.body = f"{o.name}  {m['tris']}"
        cu.size = 0.95
        cu.align_x = "CENTER"
        cu.materials.append(tm)
        t = bpy.data.objects.new("SHEETTXT_" + o.name, cu)
        bpy.context.scene.collection.objects.link(t)
        t.location = (x + (lo.x + hi.x) / 2, y + lo.y - 1.3, 0.03)
        labels.append(t)
    show_only(objs, offs)
    lo, hi, c, dist = fit(objs + labels, 52, pad=1.0)
    PREV.append(aa.render_preview("env_arch_sheet", target=(c.x, c.y, 1.0), distance=dist, yaw_deg=0, pitch_deg=52, res=(1920, 1080)))
    for t in labels:
        cu = t.data
        bpy.data.objects.remove(t, do_unlink=True)
        bpy.data.curves.remove(cu)
    reset_positions()


def write_manifest(path):
    mods = []
    for m in MODULES:
        d = {"name": m["name"], "category": m["category"], "size": m["size"], "tris": m["tris"]}
        if m["colliders"]:
            d["collider"] = None
            d["colliders"] = m["colliders"]
        else:
            d["collider"] = m["collider"]
        d["blocksCamera"] = m["blocksCamera"]
        d["tags"] = m["tags"]
        if m["extras"]:
            d["extras"] = m["extras"]
        mods.append(d)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"file": "env_arch.glb", "generator": "tools/blender/build_arch.py",
                   "notes": "Blender -Y (front) = glTF +Z. Collider x/z offsets are in glTF space. Bridges: deck top at y=0, structure hangs below.",
                   "modules": mods}, f, indent=1, ensure_ascii=False)
    print("AA_MANIFEST", path)


def main():
    fam_objs = []
    for fam in FAMILIES:
        objs = fam()
        fam_objs.append((fam.__name__[4:], objs))
    print(f"AA_BUILD_DONE {len(MODULES)} modules in {time.time() - T0:.1f}s")
    print("AA_TRIS " + json.dumps({m["name"]: m["tris"] for m in MODULES}))
    for tag, objs in fam_objs:
        render_family(tag, objs, **RENDER_SPECS.get(tag, {}))
    contact_sheet()
    if EXPORT and not ONLY:
        reset_positions()
        roots = [m["obj"] for m in MODULES]
        aa.export_glb("env_arch.glb", roots)
        write_manifest(os.path.join(aa.MODELS_DIR, "env_arch.manifest.json"))
    print(f"AA_TOTAL_TIME {time.time() - T0:.1f}s")


if __name__ == "__main__":
    main()
