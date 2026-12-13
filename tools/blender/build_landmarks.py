"""ARCANE ASCENSION — landmark pack (gameplay POIs: ring gate, seal device, core engine, chests, altars, crucible,
mana spring, echo tablets, resonance crystal, guardian statue).
Run:  blender --background --factory-startup --python tools/blender/build_landmarks.py -- [--no-preview]
Out:  public/assets/models/env_landmarks.glb + env_landmarks.manifest.json, previews in tools/blender/_cache/previews/
Child objects the engine animates: SealRing_0..2 + SealCore (SealDevice_A), CoreRing_0..2 + CoreHeart (CoreEngine_A),
ChestLid (Chest_A / ChestGuarded_A, origin on the back hinge line, opens by rotating about local X).
"""
import sys, os, math, random, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy, bmesh
from mathutils import Vector as V, Matrix, Euler
import aa_common as aa
import aa_nature as nt
from aa_nature import T, xform, merge_bm, set_mat, TAU

ARGS = aa.argv()
t0 = time.time()
aa.reset()
MODULES = []


def add(ob, category, **kw):
    MODULES.append((ob, dict(category=category, **kw)))
    print(f"AA_MODULE {ob.name:22s} {nt.tris(ob):6d} tris")
    return ob


# ============================================================================================ helpers
def box(size, loc=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, T(loc, rot, size))
    return bm


def bbox_bevel(size, loc=(0, 0, 0), rot=(0, 0, 0), w=0.02):
    bm = box(size)
    nt.bevel(bm, w, 1)
    xform(bm, T(loc, rot))
    return bm


def glyph_ring(r, R, band, z, a0=0.0, a1=TAU, cell=0.35, h=0.03, depth=0.05):
    """Flat ring of rune glyphs (dashes, ticks, diamonds) in the band R±band/2, tops at z+h."""
    bm = bmesh.new()
    L = (a1 - a0) * R
    n = max(3, int(L / cell))
    for i in range(n):
        if r.random() < 0.12:
            continue
        a = a0 + (a1 - a0) * (i + 0.5) / n
        da = (a1 - a0) / n
        kind = r.random()
        parts = []
        if kind < 0.4:      # long dash + tick
            parts.append((R + r.uniform(-0.15, 0.15) * band, da * R * 0.75, band * 0.18, 0.0))
            parts.append((R + band * 0.25 * r.choice((-1, 1)), band * 0.12, band * 0.4, r.uniform(-0.3, 0.3) * da))
        elif kind < 0.7:    # two parallel short bars
            for off in (-0.22, 0.22):
                parts.append((R + band * off, da * R * r.uniform(0.35, 0.6), band * 0.14, r.uniform(-0.2, 0.2) * da))
        elif kind < 0.85:   # diamond
            parts.append((R, band * 0.35, band * 0.35, 0.0, math.pi / 4))
        else:               # cross
            parts.append((R, da * R * 0.5, band * 0.14, 0.0))
            parts.append((R, band * 0.14, band * 0.6, 0.0))
        for p in parts:
            rr, lt, lr, dda = p[:4]
            extra = p[4] if len(p) > 4 else 0.0
            aa_ = a + dda
            b = box((lt, lr, depth + h), (0, 0, 0), (0, 0, extra))
            xform(b, Matrix.Rotation(aa_ + math.pi / 2, 4, "Z") @ Matrix.Translation(V((0, 0, 0))))
            xform(b, Matrix.Translation(V((math.cos(aa_) * rr, math.sin(aa_) * rr, z + h - (depth + h) / 2))))
            merge_bm(bm, b)
    hidden = [f for f in bm.faces if f.normal.z < -0.9]   # faces buried in the surface
    if hidden:
        bmesh.ops.delete(bm, geom=hidden, context="FACES_ONLY")
    return bm


def glyph_rows(r, w, h, rows, y, z0, x0=0.0, cell=0.16, depth=0.03):
    """Rows of inscribed rune glyphs on a vertical plane facing -Y (front) at y, spanning w × h from z0."""
    bm = bmesh.new()
    for j in range(rows):
        zc = z0 + h * (j + 0.5) / rows
        x = x0 - w / 2 + r.uniform(0, cell * 0.5)
        while x < x0 + w / 2 - cell * 0.4:
            k = r.random()
            if k < 0.45:
                L = r.uniform(cell * 0.5, cell * 1.6)
                merge_bm(bm, box((L, depth, cell * 0.16), (x + L / 2, y, zc)))
                if r.random() < 0.5:
                    merge_bm(bm, box((cell * 0.14, depth, cell * 0.5), (x + r.uniform(0, L), y, zc + r.choice((-1, 1)) * cell * 0.2)))
                x += L + cell * 0.35
            elif k < 0.7:
                merge_bm(bm, box((cell * 0.3, depth, cell * 0.3), (x + cell * 0.2, y, zc), (0, math.pi / 4, 0)))
                x += cell * 0.7
            else:
                merge_bm(bm, box((cell * 0.14, depth, cell * 0.65), (x, y, zc)))
                merge_bm(bm, box((cell * 0.5, depth, cell * 0.14), (x + cell * 0.2, y, zc + cell * 0.25)))
                x += cell * 0.8
    hidden = [f for f in bm.faces if f.normal.y > 0.9]
    if hidden:
        bmesh.ops.delete(bm, geom=hidden, context="FACES_ONLY")
    return bm


def ring_blocks(r, R_in, R_out, z0, z1, n, gap=0.012, ch=0.05, jit=0.03):
    """Ring of chamfered arc blocks (masonry)."""
    bm = bmesh.new()
    off = r.uniform(0, TAU)
    for i in range(n):
        a0 = off + TAU * i / n + gap
        a1 = off + TAU * (i + 1) / n - gap
        dz = r.uniform(-jit, jit * 0.5)
        b = nt.lathe(nt.rect_profile(R_in, R_out, z0, z1 + dz, ch), max(2, int((a1 - a0) * R_out / 0.6)), a0, a1, closed_profile=True)
        merge_bm(bm, b)
    return bm


def slab_disc(r, R, z0, z1, rings=2, per=8):
    """Concentric paved disc (centre stone + rings of slabs)."""
    bm = nt.lathe(nt.rect_profile(0.001, R / (rings + 1), z0, z1, 0.03), 16, closed_profile=True)
    for k in range(rings):
        ri = R * (k + 1) / (rings + 1); ro = R * (k + 2) / (rings + 1)
        merge_bm(bm, ring_blocks(r, ri + 0.02, ro - 0.02, z0, z1, per * (k + 1), ch=0.03, jit=0.015))
    return bm


def frustum(r, b, t, h, chips=4, bevel_w=0.03, twist=0.0):
    """Square frustum (obelisk / pylon body), base b, top t (full widths), z 0..h."""
    pts = []
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        pts.append(V((sx * b / 2, sy * b / 2, 0)))
        c, s = math.cos(twist), math.sin(twist)
        pts.append(V(((sx * c - sy * s) * t / 2, (sx * s + sy * c) * t / 2, h)))
    planes = []
    for _ in range(chips):
        p = r.choice(pts)
        n = (p - V((0, 0, h / 2))).normalized()
        n = (n + V((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3)))).normalized()
        planes.append((n, p.dot(n) - min(b, t) * r.uniform(0.08, 0.2)))
    bm = nt.hull(nt.clamp_points(pts, planes))
    nt.bevel(bm, bevel_w, 1, min_angle_deg=20)
    return bm


def chain(p0, p1, sag, link=0.22, thick=0.035):
    """Chain of alternating links along a sagging curve from p0 to p1."""
    bm = bmesh.new()
    p0, p1 = V(p0), V(p1)
    L = (p1 - p0).length
    n = max(2, int(L / (link * 0.78)))
    pts = []
    for i in range(n + 1):
        t = i / n
        p = p0.lerp(p1, t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(p)
    for i in range(n):
        a, b = pts[i], pts[i + 1]
        mid = (a + b) / 2
        d = (b - a).normalized()
        lk = nt.lathe(nt.rect_profile(link * 0.28 - thick / 2, link * 0.28 + thick / 2, -thick / 2, thick / 2, 0.0), 5, closed_profile=True)
        xform(lk, T(scale=(1.0, 1.65, 1.0)))         # elongated along Y
        xform(lk, Matrix.Rotation(math.pi / 2 * (i % 2), 4, "Y"))
        rot = V((0, 1, 0)).rotation_difference(d).to_matrix().to_4x4()
        xform(lk, Matrix.Translation(mid) @ rot)
        merge_bm(bm, lk)
    return bm


def frame_x(d, up=V((0, 0, 1))):
    """Rotation matrix whose +X follows d and whose +Z stays as close to 'up' as possible (no roll)."""
    x = V(d).normalized()
    y = up.cross(x).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed()
    return m.to_4x4()


def child(kit, parent, loc, rot=(0, 0, 0), emis_moss=0.0):
    ob = kit.build()
    aa.compute_masks(ob, ao_dist=0.6, moss=emis_moss, ground_ao=False)
    ob.parent = parent
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def finalize(ob, **kw):
    kw.setdefault("moss", 0.35)
    return nt.finalize(ob, **kw)


# ============================================================================================ RingGate_A
def ring_gate():
    r = random.Random(200)
    k = nt.Kit("RingGate_A")
    R_in, R_out, D = 6.4, 8.0, 1.7
    Hc = 9.4
    d = D / 2
    nseg = 14
    gap_seg = {2}            # missing segment (upper right)
    seg_a = TAU / nseg
    stone = bmesh.new(); gold = bmesh.new(); rune = bmesh.new(); dark = bmesh.new()
    Rg1, Rg2 = 6.95, 7.45   # front groove band (rune channel)
    prof = [(R_in, -d + 0.12), (R_in + 0.12, -d), (R_out - 0.12, -d), (R_out, -d + 0.12), (R_out, d - 0.15), (R_out - 0.15, d),
            (Rg2 + 0.08, d), (Rg2, d - 0.14), (Rg1, d - 0.14), (Rg1 - 0.08, d), (R_in + 0.15, d), (R_in, d - 0.15)]
    off = -math.pi / 2 - seg_a / 2   # a joint exactly at the bottom so the cradle hugs two segments
    for i in range(nseg):
        a0 = off + seg_a * i + 0.008
        a1 = off + seg_a * (i + 1) - 0.008
        if i in gap_seg:
            continue
        broken_lo = (i - 1) % nseg in gap_seg
        broken_hi = (i + 1) % nseg in gap_seg
        sb = nt.lathe(prof, 7, a0, a1, closed_profile=True)
        if broken_hi:
            nt.cut(sb, (math.cos(a1 - 0.08) * 7.2, math.sin(a1 - 0.08) * 7.2, 0), (-math.sin(a1 - 0.08), math.cos(a1 - 0.08), 0.25), jag=0.25, r=r)
        if broken_lo:
            nt.cut(sb, (math.cos(a0 + 0.06) * 7.2, math.sin(a0 + 0.06) * 7.2, 0), (math.sin(a0 + 0.06), -math.cos(a0 + 0.06), -0.3), jag=0.25, r=r)
        merge_bm(stone, sb)
        # gold inlay bands on the front face (outer + inner edge)
        for (ra, rb) in ((R_out - 0.32, R_out - 0.2), (R_in + 0.2, R_in + 0.3)):
            g = nt.lathe(nt.rect_profile(ra, rb, d - 0.03, d + 0.025, 0.0), 6, a0 + 0.03, a1 - 0.03, closed_profile=True)
            if broken_hi:
                nt.cut(g, (math.cos(a1 - 0.12) * 7.2, math.sin(a1 - 0.12) * 7.2, 0), (-math.sin(a1 - 0.12), math.cos(a1 - 0.12), 0), fill=True)
            if broken_lo:
                nt.cut(g, (math.cos(a0 + 0.1) * 7.2, math.sin(a0 + 0.1) * 7.2, 0), (math.sin(a0 + 0.1), -math.cos(a0 + 0.1), 0), fill=True)
            merge_bm(gold, g)
        # rune glyphs inside the groove
        ga0 = a0 + (0.12 if broken_lo else 0.04)
        ga1 = a1 - (0.14 if broken_hi else 0.04)
        merge_bm(rune, glyph_ring(r, (Rg1 + Rg2) / 2, Rg2 - Rg1, d - 0.14, ga0, ga1, cell=0.42, h=0.02, depth=0.04))
        # back face: shallow carved panel border (dark stone strip) for the reverse view
        bk = nt.lathe(nt.rect_profile(Rg1, Rg2, -d - 0.02, -d + 0.03, 0.0), 6, a0 + 0.05, a1 - 0.05, closed_profile=True)
        if not (broken_hi or broken_lo):
            merge_bm(dark, bk)
        else:
            bk.free()
    # keystone teeth at every joint (outer), with gold caps — the iconic toothed silhouette
    for i in range(nseg):
        a = off + seg_a * i
        if (i in gap_seg) or ((i - 1) % nseg in gap_seg):
            continue
        if abs(math.sin(a) + 1) < 0.05:   # bottom joint sits in the cradle
            continue
        big = i % 2 == 0
        L = 1.25 if big else 0.8
        tb = frustum(r, 0.95 if big else 0.7, 0.5 if big else 0.4, L, chips=3, bevel_w=0.04)
        xform(tb, T(scale=(1.0, D * 0.9 / 0.95, 1.0)))
        xform(tb, Matrix.Rotation(a - math.pi / 2, 4, "Z") @ Matrix.Translation(V((0, 0, 0))) @ Matrix.Rotation(-math.pi / 2, 4, "X"))
        # frustum axis +Z -> after X(-90) points to +Y; then rotate so it points radially outward
        xform(tb, Matrix.Translation(V((math.cos(a) * (R_out - 0.15), math.sin(a) * (R_out - 0.15), 0))))
        merge_bm(stone, tb)
        cap = frustum(r, 0.52 if big else 0.42, 0.34, 0.22, chips=0, bevel_w=0.02)
        xform(cap, Matrix.Rotation(a - math.pi / 2, 4, "Z") @ Matrix.Rotation(-math.pi / 2, 4, "X"))
        xform(cap, Matrix.Translation(V((math.cos(a) * (R_out + L - 0.25), math.sin(a) * (R_out + L - 0.25), 0))))
        merge_bm(gold, cap)
        # inner clamp blocks (small) at joints
        cl = bbox_bevel((0.36, 0.5, D * 1.04), (0, 0, 0), (0, 0, 0), 0.03)
        xform(cl, Matrix.Translation(V((math.cos(a) * (R_in + 0.15), math.sin(a) * (R_in + 0.15), 0))) @ Matrix.Rotation(a, 4, "Z"))
        merge_bm(gold if big else stone, cl)
    # floating fragments of the missing segment drifting out of the gap
    for j, (frac, drift, rot) in enumerate(((0.25, 0.9, 0.25), (0.62, 1.6, -0.4), (0.88, 0.7, 0.6))):
        i = min(gap_seg)
        aa0 = off + seg_a * (i + frac - 0.14)
        aa1 = off + seg_a * (i + frac + 0.14)
        fb = nt.lathe(prof, 3, aa0, aa1, closed_profile=True)
        am = (aa0 + aa1) / 2
        c = V((math.cos(am) * 7.2, math.sin(am) * 7.2, 0))
        nt.cut(fb, c + V((math.cos(aa1), math.sin(aa1), 0)) * 0.0 + V((-math.sin(am), math.cos(am), 0)) * 0.35, (-math.sin(am), math.cos(am), 0.4), jag=0.2, r=r)
        nt.cut(fb, c - V((-math.sin(am), math.cos(am), 0)) * 0.35, (math.sin(am), -math.cos(am), -0.3), jag=0.2, r=r)
        xform(fb, Matrix.Translation(c) @ Euler((rot, rot * 0.5, rot * 0.7)).to_matrix().to_4x4() @ Matrix.Translation(-c))
        xform(fb, Matrix.Translation(V((math.cos(am), math.sin(am), 0)) * drift + V((0, 0, -0.5 * j))))
        merge_bm(stone, fb)
    # stand the ring up (axis -> -Y, front face toward -Y) and lift to Hc
    M = Matrix.Translation(V((0, 0, Hc))) @ Matrix.Rotation(math.pi / 2, 4, "X")
    for b in (stone, gold, rune, dark):
        xform(b, M)
    # stepped base: three tiers of masonry blocks + front stair
    base = bmesh.new()
    tiers = [(15.0, 7.5, 0.0, 0.55), (12.0, 6.0, 0.55, 1.1), (9.0, 4.6, 1.1, 1.6)]
    for (W, Dp, z0, z1) in tiers:
        nb = int(W / 2.4)
        for bi in range(nb):
            x0 = -W / 2 + W * bi / nb
            b = nt.block(r, (W / nb - 0.04, Dp, z1 - z0), chips=r.randint(1, 3), chip_amt=(0.05, 0.12), bevel_w=0.04, pts_per_face=1)
            xform(b, T((x0 + W / nb / 2, 0, (z0 + z1) / 2 + r.uniform(-0.02, 0.0))))
            merge_bm(base, b)
    # cradle buttresses hugging the bottom of the ring
    for sx in (-1, 1):
        cb = frustum(r, 1.9, 1.0, 2.2, chips=3, bevel_w=0.05)
        xform(cb, T(scale=(1.0, 1.15, 1.0)))
        xform(cb, T((sx * 2.4, 0, 1.45), (0, sx * -0.55, 0)))
        merge_bm(base, cb)
        g = bbox_bevel((1.25, D * 1.25, 0.16), (sx * 2.75, 0, 2.95), (0, sx * -0.55, 0), 0.03)
        merge_bm(gold, g)
    # rune strip along the front edge of the top tier
    merge_bm(rune, glyph_rows(r, 7.6, 0.28, 1, -2.31, 1.18, cell=0.3, depth=0.04))
    k.add(base, "M_Stone", smooth=30)
    k.add(stone, "M_Stone", smooth=30)
    k.add(dark, "M_StoneDark")
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    ob = k.build()
    finalize(ob, seed=1, ao_dist=2.0)
    aa.add_empty("SOCKET_crystal_0", (0, 0, Hc), parent=ob, kind="floatingCrystal")
    return ob


add(ring_gate(), "landmark", collider={"t": "box", "hx": 7.5, "hz": 3.75, "h": 18.0}, blocks=True, tags=["hero", "portal"])


# ============================================================================================ SealDevice_A
def seal_device():
    r = random.Random(210)
    k = nt.Kit("SealDevice_A")
    stone = bmesh.new(); floor = bmesh.new(); gold = bmesh.new(); rune = bmesh.new(); crys = bmesh.new()
    steps = [(5.0, 0.0, 0.28), (4.3, 0.28, 0.56), (3.6, 0.56, 0.84)]
    for i, (R, z0, z1) in enumerate(steps):
        merge_bm(stone, ring_blocks(r, R - 0.75, R, z0, z1, 14 + i * 2, ch=0.05))
    merge_bm(floor, slab_disc(r, 2.9, 0.56, 0.86, rings=2, per=8))
    # inlaid rune ring + gold circles on the top tier
    merge_bm(rune, glyph_ring(r, 3.22, 0.36, 0.84, cell=0.45, h=0.025, depth=0.05))
    for Rr in (3.0, 3.45):
        merge_bm(gold, nt.lathe(nt.rect_profile(Rr - 0.04, Rr + 0.04, 0.8, 0.865, 0.0), 64, closed_profile=True))
    # 4 radial rune spokes on the inner floor
    merge_bm(rune, glyph_ring(r, 1.75, 0.3, 0.86, cell=0.4, h=0.02, depth=0.05))
    # four leaning pylons with crystal tips
    for i in range(4):
        a = TAU * i / 4 + math.pi / 4
        P = V((math.cos(a) * 4.25, math.sin(a) * 4.25, 0.25))
        lean = math.radians(-11)
        M = Matrix.Translation(P) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(-lean, 4, "Y")
        # 하부는 넓게 벌어지고, 중간의 오목한 홈을 지나 상단에서 수정을 감싼다.
        def mount(target, mesh):
            xform(mesh,M)
            merge_bm(target,mesh)
        mount(stone,nt.lathe([(0,-.118),(.515,-.118),(.567,.083),(.567,.246),(.455,.421),
            (.436,.61),(.363,.92),(.306,1.512),(.269,2.412),(.271,2.963),(.314,3.29),
            (.354,3.513),(.31,3.719),(0,3.719)], 24, rmod=lambda t,j: 1+.077*math.cos(t*4)))
        for radius,h in [(.527,.293),(.35,1.061),(.308,3.128),(.389,3.552)]:
            mount(gold,nt.lathe([(radius-.069,h-.094),(radius+.039,h-.051),
                  (radius+.05,h+.015),(radius+.027,h+.063),(radius-.061,h+.08)],
                  20,caps=False,rmod=lambda t,j:1+.06*math.cos(4*t)))
        for j in range(4):
            angle = TAU*(j+.5)/4
            mount(stone,nt.rib([(.384,.23,.201,.161),(.471,.522,.176,.223),
                (.426,.756,.15,.182),(.348,1.14,.128,.129),(.304,1.85,.087,.083),
                (.26,2.62,.076,.067),(.305,3.112,.115,.108),(.41,3.473,.139,.119),
                (.436,3.684,.103,.082),(.369,3.947,.021,.031)],angle))
            mount(gold,nt.rib([(.353,3.344,.024,.037),(.367,3.596,.095,.086),
                 (.323,3.814,.094,.082),(.273,4.046,.061,.057),(.235,4.271,.009,.019)],angle+.786))
        for j in (0,2):
            mount(rune,nt.rib([(.362,1.186,.01,.034),(.342,1.457,.073,.042),
                  (.295,2.34,.062,.035),(.282,2.835,.047,.037),(.294,3.04,.008,.025)],j*math.pi/2))
        # crystal tip (cradled by a gold collar)
        cp = nt.crystal_prism(r, 0.24, 0.7, tip=0.55, core_tip=True)
        xform(cp, M @ Matrix.Translation(V((0, 0, 3.7))))
        merge_bm(crys, cp)
        mount(gold,nt.lathe([(.139,3.573),(.31,3.611),(.334,3.702),(.314,3.788),
                            (.238,3.824),(.118,3.707)],20,closed_profile=True))
    for radius, z in ((4.90,0.273), (4.21,0.278), (4.19,0.553), (2.81,0.858), (1.98,0.858)):
        merge_bm(gold, nt.lathe(nt.rect_profile(radius-0.023, radius+0.023, z-0.034, z+0.014, 0.008), 72, closed_profile=True))
    for i in range(16):
        a = TAU * i / 16
        merge_bm(gold, bbox_bevel((0.21, 0.21, 0.04), (2.41 * math.cos(a), 2.41 * math.sin(a), 0.866),
                                   (0, 0, a + math.pi/4), 0.012))
    # central pedestal (the mechanism floats above it)
    ped = nt.lathe([(0,.84),(.931,.84),(1.014,.913),(1.014,1.01),(.948,1.071),
        (.818,1.101),(.747,1.175),(.636,1.367),(.614,1.463),(.657,1.532),
        (.797,1.621),(.824,1.722),(0,1.722)],32)
    merge_bm(stone, ped)
    for j in range(8):
        merge_bm(stone,nt.rib([(.814,.977,.095,.137),(.883,1.083,.15,.136),
              (.789,1.237,.102,.128),(.717,1.424,.051,.092),(.787,1.585,.078,.061)], TAU*j/8))
    merge_bm(rune, glyph_ring(r, 0.55, 0.3, 1.72, cell=0.25, h=0.02, depth=0.04))
    merge_bm(gold, nt.lathe(nt.rect_profile(0.78, 0.84, 1.58, 1.74, 0.0), 24, closed_profile=True))
    k.add(stone, "M_Stone", smooth=30)
    k.add(floor, "M_StoneFloor", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    k.add(crys, ["M_Crystal", "M_CrystalCore"])
    ob = k.build()
    finalize(ob, seed=2, ao_dist=1.5)
    Hm = 3.3
    # armillary rings (separate children, engine spins them about their local up axis)
    specs = [(1.75, 0.16, 0.12, (math.radians(72), 0, 0)), (1.4, 0.14, 0.11, (0, math.radians(64), math.radians(30))),
             (1.05, 0.12, 0.1, (math.radians(25), math.radians(-20), 0))]
    for i, (R, w, dp, rot) in enumerate(specs):
        kk = nt.Kit(f"SealRing_{i}")
        g = nt.ring_arc(R, w, dp, 0, TAU, 48, ch=0.02)
        kk.add(g, "M_Gold", smooth=40)
        rn = glyph_ring(r, R, w * 0.7, dp / 2, cell=0.26, h=0.012, depth=0.03)
        rn2 = glyph_ring(r, R, w * 0.7, dp / 2, cell=0.34, h=0.012, depth=0.03)
        xform(rn2, Matrix.Rotation(math.pi, 4, "X"))
        merge_bm(rn, rn2)
        kk.add(rn, "M_Rune")
        # orbiting nodes (small gold beads with crystal studs)
        nd = bmesh.new()
        for j in range(3 + i):
            a = TAU * j / (3 + i)
            b = nt.lathe([(0, -0.12), (0.13, -0.05), (0.13, 0.05), (0, 0.12)], 8)
            xform(b, Matrix.Translation(V((math.cos(a) * R, math.sin(a) * R, 0))))
            merge_bm(nd, b)
        kk.add(nd, "M_Gold", smooth=40)
        child(kk, ob, (0, 0, Hm), rot)
    kc = nt.Kit("SealCore")
    core = nt.crystal_prism(random.Random(5), 0.3, 0.75, tip=0.45, double=True, irregular=0.1)
    set_mat(core, 0)
    kc.add(core, "M_CrystalCore")
    child(kc, ob, (0, 0, Hm), (0, 0, 0))
    aa.add_empty("SOCKET_fx_0", (0, 0, Hm), parent=ob, kind="sealCore")
    return ob


add(seal_device(), "landmark", collider={"t": "circle", "r": 1.1, "h": 2.0}, blocks=True, tags=["seal", "animated"], interact="seal",
    extra={"radius": 5.0, "children": ["SealRing_0", "SealRing_1", "SealRing_2", "SealCore"]})


# ============================================================================================ CoreEngine_A
def core_engine():
    r = random.Random(220)
    k = nt.Kit("CoreEngine_A")
    stone = bmesh.new(); dark = bmesh.new(); floor = bmesh.new(); gold = bmesh.new(); rune = bmesh.new(); metal = bmesh.new()
    tiers = [(7.2, 0.0, 0.6), (6.3, 0.6, 1.2), (5.4, 1.2, 1.8)]
    for i, (R, z0, z1) in enumerate(tiers):
        merge_bm(stone if i < 2 else dark, ring_blocks(r, R - 1.0, R, z0, z1, 18 + 2 * i, ch=0.07))
    merge_bm(floor, slab_disc(r, 4.4, 1.2, 1.78, rings=2, per=9))
    # radial channels: rune flows inset between stone curbs, from the rim to the heart
    nch = 8
    for i in range(nch):
        a = TAU * i / nch
        rot = (0, 0, a)
        cx, cy = math.cos(a), math.sin(a)
        merge_bm(rune, box((3.4, 0.22, 0.05), (cx * 3.0, cy * 3.0, 1.79), rot))
        for s in (-1, 1):
            nx, ny = -cy * s * 0.22, cx * s * 0.22
            merge_bm(gold, box((3.4, 0.06, 0.06), (cx * 3.0 + nx, cy * 3.0 + ny, 1.81), rot))
    merge_bm(rune, glyph_ring(r, 4.85, 0.7, 1.8, cell=0.62, h=0.03, depth=0.06))
    merge_bm(gold, nt.lathe(nt.rect_profile(4.42, 4.5, 1.74, 1.84, 0.0), 72, closed_profile=True))
    merge_bm(gold, nt.lathe(nt.rect_profile(5.22, 5.3, 1.74, 1.84, 0.0), 72, closed_profile=True))
    # central socket ring (heavy, dark) in which the heart floats
    merge_bm(dark, nt.lathe([(1.0, 1.75), (1.7, 1.75), (1.7, 2.2), (1.4, 2.55), (1.15, 2.55), (1.0, 2.2)], 24, closed_profile=True))
    merge_bm(rune, nt.lathe(nt.rect_profile(1.15, 1.35, 2.5, 2.58, 0.0), 24, closed_profile=True))
    # six heavy clamps with chains drooping between them
    ncl = 6
    tops = []
    for i in range(ncl):
        a = TAU * i / ncl + TAU / 12
        P = V((math.cos(a) * 6.1, math.sin(a) * 6.1, 0.55))
        M = Matrix.Translation(P) @ Matrix.Rotation(a, 4, "Z")
        lean = M @ Matrix.Rotation(math.radians(-14),4,"Y")
        cl = nt.lathe([(0,-.17),(.753,-.17),(.761,.423),(.674,.824),(.64,1.123),
              (.529,1.673),(.465,2.109),(.457,2.494),(.534,2.781),(.512,3.016),(.356,3.217),
              (0,3.217)],16,rmod=lambda t,j:1+.083*math.cos(4*t))
        xform(cl,lean)
        merge_bm(dark,cl)
        for j in range(4):
            brace = nt.rib([(.64,.307,.229,.246),(.695,.63,.238,.226),(.529,1.245,.166,.185),
                  (.467,1.911,.103,.146),(.492,2.396,.134,.141),(.61,2.9,.183,.164),
                  (.568,3.225,.131,.104),(.426,3.453,.024,.034)],TAU*(j+.5)/4)
            xform(brace,lean)
            merge_bm(dark,brace)
        for zz,rad in [(1,.726),(2.647,.593)]:
            band = nt.lathe(nt.rect_profile(rad-.174,rad,zz-.112,zz+.112,.032),16,closed_profile=True)
            xform(band,lean)
            merge_bm(metal,band)
        hook = nt.lathe(nt.rect_profile(.176,.321,-.078,.078,.024),16,closed_profile=True)
        top = M @ Matrix.Rotation(math.radians(-14), 4, "Y") @ V((0, 0, 3.3))
        xform(hook, Matrix.Translation(top) @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Rotation(a, 4, "Y"))
        merge_bm(metal, hook)
        tops.append(top)
    for i in range(ncl):
        merge_bm(metal, chain(tops[i], tops[(i + 1) % ncl], 1.4, link=0.68, thick=0.1))
    k.add(stone, "M_Stone", smooth=30)
    k.add(dark, "M_StoneDark", smooth=30)
    k.add(floor, "M_StoneFloor", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    k.add(metal, "M_Metal", smooth=40)
    ob = k.build()
    finalize(ob, seed=3, ao_dist=2.0)
    Hc = 7.7
    specs = [(5.2, 0.55, 0.65, 0.0, 1.75 * math.pi, (math.radians(90), 0, 0)),
             (4.35, 0.5, 0.6, 0.3, 1.8 * math.pi, (math.radians(90), 0, math.radians(90))),
             (3.55, 0.45, 0.55, 0.1, 1.7 * math.pi, (math.radians(35), math.radians(35), 0))]
    for i, (R, w, dp, a0, a1, rot) in enumerate(specs):
        kk = nt.Kit(f"CoreRing_{i}")
        rr = random.Random(230 + i)
        s = nt.ring_arc(R, w, dp, a0, a0 + a1, 44, ch=0.06)
        kk.add(s, "M_Stone", smooth=35)
        g = bmesh.new()
        for (ra, rb) in ((R + w / 2 - 0.02, R + w / 2 + 0.05), (R - w / 2 - 0.05, R - w / 2 + 0.02)):
            merge_bm(g, nt.lathe(nt.rect_profile(ra, rb, -dp / 2 - 0.03, dp / 2 + 0.03, 0.0), 44, a0 + 0.04, a0 + a1 - 0.04, closed_profile=True))
        # gold end caps (the arcs end in clawed terminals)
        for ae in (a0, a0 + a1):
            c = nt.lathe(nt.rect_profile(R - w / 2 - 0.1, R + w / 2 + 0.1, -dp / 2 - 0.08, dp / 2 + 0.08, 0.04), 2, ae - 0.05, ae + 0.05, closed_profile=True)
            merge_bm(g, c)
        kk.add(g, "M_Gold", smooth=35)
        rn = glyph_ring(rr, R, w * 0.55, dp / 2, a0 + 0.12, a0 + a1 - 0.12, cell=0.55, h=0.02, depth=0.04)
        rn2 = glyph_ring(rr, R, w * 0.55, dp / 2, a0 + 0.12, a0 + a1 - 0.12, cell=0.9, h=0.02, depth=0.04)
        xform(rn2, Matrix.Rotation(math.pi, 4, "X") @ Matrix.Rotation(-(2 * a0 + a1), 4, "Z"))
        merge_bm(rn, rn2)
        kk.add(rn, "M_Rune")
        mt = bmesh.new()  # iron brackets clamped round the arc
        for j in range(4):
            a = a0 + a1 * (j + 0.5) / 4
            br = bbox_bevel((0.3, w + 0.22, dp + 0.2), (0, 0, 0), (0, 0, 0), 0.03)
            xform(br, Matrix.Rotation(a, 4, "Z") @ Matrix.Translation(V((R, 0, 0))))
            merge_bm(mt, br)
        kk.add(mt, "M_Metal", smooth=40)
        child(kk, ob, (0, 0, Hc), rot)
    kc = nt.Kit("CoreHeart")
    hr = random.Random(240)
    heart = nt.crystal_prism(hr, 0.75, 2.0, tip=1.1, double=True, irregular=0.1)
    for j in range(5):
        a = TAU * j / 5
        sh = nt.crystal_prism(hr, 0.22, 0.6, tip=0.4, double=True)
        xform(sh, Matrix.Translation(V((math.cos(a) * 1.25, math.sin(a) * 1.25, hr.uniform(-0.6, 0.6)))) @ Euler((hr.uniform(-0.5, 0.5), hr.uniform(-0.5, 0.5), a)).to_matrix().to_4x4())
        merge_bm(heart, sh)
    set_mat(heart, 0)
    kc.add(heart, "M_CrystalCore")
    child(kc, ob, (0, 0, Hc), (0, 0, 0))
    aa.add_empty("SOCKET_fx_0", (0, 0, Hc), parent=ob, kind="coreHeart")
    return ob


add(core_engine(), "landmark", collider={"t": "circle", "r": 6.8, "h": 1.8}, blocks=True, tags=["hero", "boss", "animated"], interact="core",
    extra={"children": ["CoreRing_0", "CoreRing_1", "CoreRing_2", "CoreHeart"]})


# ============================================================================================ chests
def chest(name, seed, s=1.0, guarded=False):
    r = random.Random(seed)
    k = nt.Kit(name)
    W, Dp, Hb = 1.3 * s, 0.82 * s, 0.62 * s
    stone = bmesh.new(); dark = bmesh.new(); gold = bmesh.new(); rune = bmesh.new()
    merge_bm(dark, nt.block(r, (W + 0.16 * s, Dp + 0.14 * s, 0.14 * s), chips=3, chip_amt=(0.05, 0.1), bevel_w=0.02))
    xform(dark, Matrix.Translation(V((0, 0, 0.07 * s))))
    body = nt.block(r, (W, Dp, Hb), chips=4, chip_amt=(0.05, 0.1), bevel_w=0.025 * s)
    xform(body, Matrix.Translation(V((0, 0, 0.14 * s + Hb / 2))))
    merge_bm(stone, body)
    zt = 0.14 * s + Hb
    # gold corner posts + rim band + feet
    for sx in (-1, 1):
        for sy in (-1, 1):
            merge_bm(gold, bbox_bevel((0.12 * s, 0.12 * s, Hb + 0.04 * s), (sx * (W / 2 - 0.03 * s), sy * (Dp / 2 - 0.03 * s), 0.14 * s + Hb / 2), w=0.015 * s))
            foot = nt.lathe([(0,0),(.112,0),(.124,.039),(.102,.076),
                             (.084,.097),(.093,.143),(.074,.164),(0,.164)],12)
            xform(foot,T((sx*W/2,sy*Dp/2,0)) @ Matrix.Scale(s,4))
            merge_bm(gold,foot)
    merge_bm(gold, bbox_bevel((W + 0.04 * s, Dp + 0.04 * s, 0.06 * s), (0, 0, zt - 0.04 * s), w=0.015 * s))
    merge_bm(gold, bbox_bevel((W + 0.04 * s, Dp + 0.04 * s, 0.05 * s), (0, 0, 0.17 * s), w=0.015 * s))
    # front panel: gold frame with rune glyph rows + lock plate
    fy = -Dp / 2 - 0.01 * s
    pw, ph = W * 0.7, Hb * 0.55
    for (sz, loc) in (((pw, 0.03 * s, 0.035 * s), (0, fy, 0.14 * s + Hb * 0.2)), ((pw, 0.03 * s, 0.035 * s), (0, fy, 0.14 * s + Hb * 0.2 + ph)),
                      ((0.035 * s, 0.03 * s, ph), (-pw / 2, fy, 0.14 * s + Hb * 0.2 + ph / 2)), ((0.035 * s, 0.03 * s, ph), (pw / 2, fy, 0.14 * s + Hb * 0.2 + ph / 2))):
        merge_bm(gold, box(sz, loc))
    merge_bm(rune, glyph_rows(r, pw * 0.85, ph * 0.8, 2, fy - 0.005, 0.14 * s + Hb * 0.25, cell=0.11 * s, depth=0.02 * s))
    lp = bbox_bevel((0.26 * s, 0.06 * s, 0.26 * s), (0, -Dp / 2 - 0.025 * s, zt - 0.1 * s), (0, math.pi / 4, 0), 0.012)
    merge_bm(gold, lp)
    gem = nt.crystal_prism(r, 0.05 * s, 0.03 * s, tip=0.05 * s, sides=6, double=True)
    xform(gem, Matrix.Translation(V((0, -Dp / 2 - 0.06 * s, zt - 0.1 * s))) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    set_mat(gem, 0)
    if guarded:
        # crystal growths erupting from two corners + rune band around the plinth
        crys = bmesh.new()
        for (sx, sy, h) in ((-1, 1, 1.1), (1, -1, 0.8), (1, 1, 0.6)):
            c = nt.crystal_cluster(r, h * s, n_sec=3, n_small=3, core=True, base=False)
            xform(c, Matrix.Translation(V((sx * W * 0.55, sy * Dp * 0.6, 0.05 * s))) @ Euler((sy * -0.35, sx * 0.35, 0)).to_matrix().to_4x4())
            merge_bm(crys, c)
        k.add(crys, ["M_Crystal", "M_CrystalCore"])
        merge_bm(rune, glyph_rows(r, W * 0.9, 0.06 * s, 1, -Dp / 2 - 0.08 * s, 0.04 * s, cell=0.1 * s, depth=0.02))
    # 모서리 장석과 같은 메시 안에 못과 양쪽 손잡이를 넣는다.
    for sx in (-1, 1):
        for sy in (-1, 1):
            for zh in (0.25, 0.46, 0.67):
                merge_bm(gold, bbox_bevel((0.048*s, 0.04*s, 0.048*s),
                         (sx * (W/2 - 0.03*s), sy * (Dp/2 + 0.035*s), zh*s), (0, math.pi/4, 0), 0.009*s))
            merge_bm(gold, bbox_bevel((0.13*s, 0.064*s, 0.10*s), (sx * (W/2 + 0.054*s), sy * 0.146*s, 0.46*s), w=0.014*s))
        handle = [V((sx*(.703+dx),dy,z))*s for dx,dy,z in
                  [(0,-.151,.469),(.077,-.168,.43),(.105,-.144,.335),
                   (.119,-.077,.285),(.115,.075,.285),(.099,.144,.335),(.073,.168,.43),(0,.151,.469)]]
        merge_bm(gold,nt.tube(handle,[s*w for w in (.035,.033,.03,.037,.037,.03,.033,.035)],8))
    k.add(stone, "M_Wood", smooth=30)
    k.add(dark, "M_StoneDark", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    k.add(gem, ["M_CrystalCore"])
    ob = k.build()
    finalize(ob, seed=seed, ao_dist=0.6)
    # lid: barrel vault, origin on the back hinge line
    kl = nt.Kit("ChestLid")
    lid_h = 0.3 * s
    prof = [(0, 0)]
    n = 20
    for i in range(n, -1, -1):   # back (y=0) -> front (y=-Dp)
        ang = math.pi * i / n
        prof.append((-Dp * 0.5 - Dp * 0.5 * math.cos(ang), lid_h * math.sin(ang) + 0.04 * s))
    prof.append((-Dp, 0))
    # profile in (y, z) relative to the hinge (y=0 at back edge, front at y=-Dp)
    prof = [(y + 0.0, z) for (y, z) in prof]
    lid = nt.extrude_profile(prof, -W / 2 - 0.02 * s, W / 2 + 0.02 * s)
    nt.bevel(lid, 0.02 * s, 1, min_angle_deg=50)
    kl.add(lid, "M_Wood", smooth=40)
    lg = bmesh.new()
    for x in ((-W * 0.36, 0.0, W * 0.36) if guarded else (-W * 0.3, W * 0.3)):
        for i in range(1, 8):
            ang = math.pi * i / 8
            center = (x, -Dp * 0.5 - (Dp * 0.5 + 0.029*s)*math.cos(ang), (lid_h + 0.035*s)*math.sin(ang) + 0.045*s)
            merge_bm(lg, bbox_bevel((0.045*s, 0.04*s, 0.045*s), center, (-ang, 0, 0), 0.011*s))
        bp = [(0.02 * s, 0)] + [(-Dp * 0.5 - (Dp * 0.5 + 0.02 * s) * math.cos(math.pi * i / n), (lid_h + 0.025 * s) * math.sin(math.pi * i / n) + 0.045 * s) for i in range(n, -1, -1)] + [(-Dp - 0.02 * s, 0)]
        band = nt.extrude_profile(bp, x - 0.05 * s, x + 0.05 * s)
        merge_bm(lg, band)
    merge_bm(lg, bbox_bevel((W + 0.06 * s, 0.05 * s, 0.07 * s), (0, -Dp - 0.01 * s, 0.03 * s), w=0.012))
    merge_bm(lg, bbox_bevel((0.16 * s, 0.05 * s, 0.16 * s), (0, -Dp - 0.03 * s, 0.03 * s), (0, math.pi / 4, 0), 0.01))
    # 양끝의 곡면 테두리와 활 모양 손잡이. 경첩의 회전축은 그대로 둔다.
    for sign in (-1,1):
        band = nt.extrude_profile([(y,z+.012*s) for y,z in prof],-.043*s,.043*s)
        xform(band, T((sign*(W/2-.019*s),0,0)))
        nt.bevel(band,.009*s,1,min_angle_deg=50)
        merge_bm(lg,band)
    grip = [V((x,-.41,z))*s for x,z in [(-.25,.321),(-.245,.382),(-.184,.453),
               (-.101,.476),(.101,.476),(.184,.453),(.245,.382),(.25,.321)]]
    merge_bm(lg,nt.tube(grip,[s*w for w in (.047,.033,.025,.037,.037,.025,.033,.047)],8))
    kl.add(lg, "M_Gold", smooth=35)
    if guarded:
        lr = glyph_rows(r, W * 0.5, 0.08 * s, 1, 0, 0, cell=0.09 * s, depth=0.02)
        xform(lr, Matrix.Translation(V((0, -Dp * 0.5, lid_h + 0.045 * s))) @ Matrix.Rotation(-math.pi / 2, 4, "X") @ Matrix.Translation(V((0, 0, 0))))
        kl.add(lr, "M_Rune")
    lid_ob = child(kl, ob, (0, Dp / 2, zt), (0, 0, 0))
    lid_ob.name = "ChestLid" if not guarded else "ChestLid_G"
    return ob


add(chest("Chest_A", 250), "poi", collider={"t": "box", "hx": 0.75, "hz": 0.5, "h": 1.0}, blocks=False, tags=["chest", "animated"], interact="chest",
    extra={"children": ["ChestLid"]})
add(chest("ChestGuarded_A", 251, s=1.4, guarded=True), "poi", collider={"t": "box", "hx": 1.05, "hz": 0.7, "h": 1.4}, blocks=False,
    tags=["chest", "animated", "elite"], interact="guardedChest", extra={"children": ["ChestLid_G"]})


# ============================================================================================ altars
def altar(name, seed, cursed=False):
    r = random.Random(seed)
    k = nt.Kit(name)
    st = bmesh.new(); floor = bmesh.new(); gold = bmesh.new(); rune = bmesh.new(); void = bmesh.new(); metal = bmesh.new()
    merge_bm(floor, slab_disc(r, 1.6, 0.0, 0.12, rings=2, per=7))
    prof = [(0, 0.1), (0.85, 0.1), (0.85, 0.24), (0.7, 0.3), (0.7, 0.42), (0.46, 0.5), (0.4, 0.82), (0.5, 0.86), (0.78, 1.0),
            (0.8, 1.08), (0.64, 1.1), (0.5, 0.96), (0.25, 0.86), (0, 0.84)]
    body = nt.lathe(prof, 8, rmod=None)
    nt.bevel(body, 0.015, 1, min_angle_deg=35)
    merge_bm(st, body)
    merge_bm(rune, glyph_ring(r, 0.36, 0.14, 0.905, cell=0.13, h=0.01, depth=0.03))
    merge_bm(gold, nt.lathe(nt.rect_profile(0.74, 0.82, 1.03, 1.1, 0.0), 8, closed_profile=True))
    # vertical rune strips on the column faces
    for i in range(4):
        a = TAU * i / 4 + TAU / 16
        rs = box((0.05, 0.1, 0.28), (0, 0, 0))
        xform(rs, Matrix.Rotation(a, 4, "Z") @ Matrix.Translation(V((0.43, 0, 0.66))) @ Matrix.Rotation(math.radians(-10), 4, "Y"))
        merge_bm(rune, rs)
    # four gold prongs curving up toward the floating sigil
    for i in range(4):
        a = TAU * i / 4 + TAU / 16
        path = []
        for j in range(7):
            t = j / 6
            rr = 0.78 - 0.32 * t ** 1.5
            path.append(V((math.cos(a) * rr, math.sin(a) * rr, 1.05 + 0.55 * t)))
        merge_bm(gold, nt.tube(path, [0.05 * (1 - 0.7 * j / 6) + 0.01 for j in range(7)], sides=5))
    if cursed:
        # crack: split the altar and shift halves; void veins in the crack and across surfaces; chains
        n = V((1, 0.3, 0)).normalized()
        a_half = nt.copy_bm(st)
        nt.cut(st, (0, 0, 0), n, jag=0.04, r=r)
        nt.cut(a_half, (0, 0, 0), -n, jag=0.04, r=r)
        xform(st, T((0.04, 0.0, -0.01), (0, math.radians(-3), 0)))
        xform(a_half, T((-0.04, 0.0, 0.0), (0, math.radians(2), 0)))
        merge_bm(st, a_half)
        for i in range(7):
            a = r.uniform(0, TAU); z = r.uniform(0.3, 0.95)
            pts = []
            p = V((math.cos(a) * 0.48, math.sin(a) * 0.48, z))
            for j in range(6):
                pts.append(p.copy())
                a += r.uniform(-0.3, 0.3); p = V((math.cos(a) * (0.47 + 0.4 * max(0, 0.45 - p.z)), math.sin(a) * (0.47 + 0.4 * max(0, 0.45 - p.z)), p.z - r.uniform(0.06, 0.14)))
            merge_bm(void, nt.tube(pts, [0.03] * len(pts), sides=3))
        merge_bm(void, box((0.05, 0.9, 1.1), (0, 0, 0.55), (0, 0, math.atan2(n.y, n.x))))
        merge_bm(void, nt.lathe([(0, 1.0), (0.55, 1.03), (0, 1.05)], 8))
        for i in range(3):
            a = TAU * i / 3 + 0.4
            stake = V((math.cos(a) * 1.4, math.sin(a) * 1.4, 0.15))
            sk = frustum(r, 0.18, 0.1, 0.4, chips=0, bevel_w=0.01)
            xform(sk, Matrix.Translation(stake - V((0, 0, 0.1))))
            merge_bm(metal, sk)
            merge_bm(metal, chain(V((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.7)), stake + V((0, 0, 0.25)), 0.25, link=0.14, thick=0.025))
        merge_bm(metal, nt.lathe(nt.rect_profile(0.44, 0.52, 0.6, 0.72, 0.01), 8, closed_profile=True))
        k.add(st, "M_StoneDark", smooth=30)
        k.add(void, "M_Void")
        k.add(metal, "M_Metal", smooth=40)
    else:
        k.add(st, "M_Stone", smooth=30)
        metal.free(); void.free()
    k.add(floor, "M_StoneFloor", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    ob = k.build()
    finalize(ob, seed=seed, ao_dist=0.7)
    aa.add_empty("SOCKET_sigil_0", (0, 0, 1.8), parent=ob, kind="elementSigil")
    return ob


add(altar("Altar_A", 260), "poi", collider={"t": "circle", "r": 0.85, "h": 1.1}, blocks=False, tags=["altar"], interact="altar")
add(altar("AltarCursed_A", 261, cursed=True), "poi", collider={"t": "circle", "r": 0.85, "h": 1.1}, blocks=False, tags=["altar", "cursed"], interact="cursedAltar")


# ============================================================================================ crucible
def bowl(R, z, depth, wall=0.12, seg=16, foot=None):
    prof = [(0, z - depth - wall), (R * 0.55, z - depth - wall), (R + wall * 0.5, z - wall * 0.5), (R + wall, z), (R, z + 0.02),
            (R * 0.92, z), (R * 0.5, z - depth * 0.85), (0, z - depth)]
    return nt.lathe(prof, seg)


def crucible():
    r = random.Random(270)
    k = nt.Kit("Crucible_A")
    st = bmesh.new(); dark = bmesh.new(); floor = bmesh.new(); gold = bmesh.new(); rune = bmesh.new()
    # base platform: stepped oval of blocks
    merge_bm(dark, ring_blocks(r, 2.2, 3.0, 0.0, 0.3, 16, ch=0.05))
    merge_bm(floor, slab_disc(r, 2.2, 0.0, 0.3, rings=2, per=7))
    xform(dark, T(scale=(1.25, 1.0, 1.0))); xform(floor, T(scale=(1.25, 1.0, 1.0)))
    rr = glyph_ring(r, 2.55, 0.5, 0.3, cell=0.4, h=0.025, depth=0.05)
    xform(rr, T(scale=(1.25, 1.0, 1.0)))
    merge_bm(rune, rr)
    # two raised bowls (left/right) on pedestals
    bowls = []
    for sx in (-1, 1):
        P = V((sx * 2.0, 0.65, 0))
        ped = nt.lathe([(0, 0.3), (0.55, 0.3), (0.55, 0.45), (0.35, 0.55), (0.3, 1.0), (0.45, 1.1), (0, 1.1)], 8)
        xform(ped, Matrix.Translation(P))
        merge_bm(st, ped)
        bw = bowl(0.8, 1.6, 0.42, wall=0.13, seg=16)
        xform(bw, Matrix.Translation(P))
        merge_bm(dark, bw)
        g = nt.lathe(nt.rect_profile(0.86, 0.96, 1.58, 1.66, 0.0), 16, closed_profile=True)
        xform(g, Matrix.Translation(P))
        merge_bm(gold, g)
        bowls.append(P + V((0, 0, 1.45)))
    # central basin (front, lower) where the two flows merge
    B = V((0, -0.95, 0))
    bb = bowl(0.9, 0.95, 0.36, wall=0.15, seg=24)
    ped = nt.lathe([(0, 0.3), (0.8, 0.3), (0.6, 0.5), (0.55, 0.6), (0, 0.6)], 12)
    merge_bm(bb, ped)
    xform(bb, Matrix.Translation(B))
    merge_bm(st, bb)
    g = nt.lathe(nt.rect_profile(0.97, 1.07, 0.92, 1.0, 0.0), 24, closed_profile=True)
    xform(g, Matrix.Translation(B))
    merge_bm(gold, g)
    rb = glyph_ring(r, 0.55, 0.18, 0.6, cell=0.18, h=0.0, depth=0.03)
    xform(rb, Matrix.Translation(B))
    merge_bm(rune, rb)
    # channels: sloped U-troughs from each bowl lip down into the basin, molten rune flow inside
    for sx in (-1, 1):
        p0 = V((sx * 1.35, 0.35, 1.62)); p1 = B + V((sx * 0.62, 0.42, 0.98))
        d = p1 - p0
        L = d.length
        prof = [(-0.2, -0.16), (0.2, -0.16), (0.2, 0.08), (0.13, 0.08), (0.11, -0.04), (-0.11, -0.04), (-0.13, 0.08), (-0.2, 0.08)]
        tr = nt.extrude_profile(prof, 0, L)
        rot = frame_x(d)
        xform(tr, Matrix.Translation(p0) @ rot)
        merge_bm(st, tr)
        fl = box((L, 0.18, 0.04), (L / 2, 0, -0.03))
        xform(fl, Matrix.Translation(p0) @ rot)
        merge_bm(rune, fl)
        for yy in (-0.21, 0.21):
            gb = box((L, 0.04, 0.05), (L / 2, yy, 0.09))
            xform(gb, Matrix.Translation(p0) @ rot)
            merge_bm(gold, gb)
        # support strut under each channel
        sp = frustum(r, 0.35, 0.25, 1.0, chips=1, bevel_w=0.02)
        mid = p0.lerp(p1, 0.45)
        xform(sp, T(scale=(1, 1, (mid.z - 0.45) / 1.0)))
        xform(sp, Matrix.Translation(V((mid.x, mid.y, 0.3))))
        merge_bm(st, sp)
    k.add(st, "M_Stone", smooth=30)
    k.add(dark, "M_StoneDark", smooth=30)
    k.add(floor, "M_StoneFloor", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    ob = k.build()
    finalize(ob, seed=7, ao_dist=0.9)
    for i, p in enumerate(bowls + [B + V((0, 0, 0.85))]):
        aa.add_empty(f"SOCKET_fx_{i}", tuple(p), parent=ob, kind="crucibleFx")
    return ob


add(crucible(), "poi", collider={"t": "box", "hx": 3.2, "hz": 2.4, "h": 1.6}, blocks=False, tags=["crucible"], interact="crucible")


# ============================================================================================ mana spring
def mana_spring():
    r = random.Random(280)
    k = nt.Kit("ManaSpring_A")
    st = bmesh.new(); gold = bmesh.new(); rune = bmesh.new(); crys = bmesh.new(); floor = bmesh.new()
    # outer basin: ring of carved blocks (wall) + floor
    merge_bm(st, ring_blocks(r, 1.6, 2.0, 0.0, 0.55, 12, ch=0.05))
    merge_bm(floor, nt.lathe(nt.rect_profile(0.001, 1.62, 0.0, 0.18, 0.0), 24, closed_profile=True))
    merge_bm(gold, nt.lathe(nt.rect_profile(1.68, 1.76, 0.54, 0.6, 0.0), 48, closed_profile=True))
    merge_bm(rune, glyph_ring(r, 1.88, 0.16, 0.55, cell=0.3, h=0.02, depth=0.04))
    # stepped base around the basin
    merge_bm(st, ring_blocks(r, 2.0, 2.45, 0.0, 0.2, 14, ch=0.04))
    # central column with two bowls
    col = nt.lathe([(0, 0.18), (0.45, 0.18), (0.45, 0.32), (0.28, 0.42), (0.24, 1.05), (0.3, 1.1), (0, 1.1)], 8)
    merge_bm(st, col)
    merge_bm(st, bowl(0.85, 1.25, 0.22, wall=0.1, seg=16))
    merge_bm(gold, nt.lathe(nt.rect_profile(0.9, 0.97, 1.23, 1.29, 0.0), 16, closed_profile=True))
    merge_bm(st, nt.lathe([(0, 1.2), (0.16, 1.2), (0.14, 1.65), (0, 1.65)], 8))
    merge_bm(st, bowl(0.42, 1.8, 0.14, wall=0.07, seg=12))
    merge_bm(gold, nt.lathe(nt.rect_profile(0.45, 0.5, 1.78, 1.83, 0.0), 12, closed_profile=True))
    # spouts (4 small gold lion-less spouts on the mid bowl rim)
    for i in range(4):
        a = TAU * i / 4
        sp = box((0.22, 0.08, 0.06), (0, 0, 0))
        xform(sp, Matrix.Rotation(a, 4, "Z") @ Matrix.Translation(V((0.95, 0, 1.24))) @ Matrix.Rotation(0.3, 4, "Y"))
        merge_bm(gold, sp)
    c = nt.crystal_prism(r, 0.09, 0.22, tip=0.2, double=True, core_tip=True)
    xform(c, Matrix.Translation(V((0, 0, 2.05))))
    merge_bm(crys, c)
    k.add(st, "M_Stone", smooth=30)
    k.add(floor, "M_StoneFloor", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(rune, "M_Rune")
    k.add(crys, ["M_Crystal", "M_CrystalCore"])
    ob = k.build()
    finalize(ob, seed=8, ao_dist=0.8)
    aa.add_empty("SOCKET_water_0", (0, 0, 1.78), parent=ob, kind="waterTop")
    aa.add_empty("SOCKET_water_1", (0, 0, 1.2), parent=ob, kind="waterMid")
    aa.add_empty("SOCKET_fx_0", (0, 0, 0.45), parent=ob, kind="poolSurface", radius=1.6)
    return ob


add(mana_spring(), "poi", collider={"t": "circle", "r": 2.1, "h": 0.6}, blocks=False, tags=["spring"], interact="spring")


# ============================================================================================ echo tablets
def tablet(name, seed, kind):
    r = random.Random(seed)
    k = nt.Kit(name)
    st = bmesh.new(); rune = bmesh.new(); rub = bmesh.new()
    W, Th, H = 1.25, 0.32, 2.3
    if kind == "A":
        slab = nt.block(r, (W, Th, H), chips=5, chip_amt=(0.08, 0.2), bevel_w=0.03, broken={"n": (0.5, 0.1, 1), "depth": 0.12})
        xform(slab, Matrix.Translation(V((0, 0, H / 2))))
    else:
        prof = [(-W / 2, 0)] + [(-W / 2 * math.cos(math.pi * i / 10), H - W / 2 + W / 2 * math.sin(math.pi * i / 10)) for i in range(11)] + [(W / 2, 0)]
        slab = nt.extrude_profile([(x, z) for (x, z) in prof], -Th / 2, Th / 2)
        xform(slab, Matrix.Rotation(math.pi / 2, 4, "Z"))   # profile was in (y,z) — rotate so width is along X
        nt.cut(slab, (0, 0, H * 0.62), (0.35, 0.15, 1), jag=0.06, r=r)
        nt.bevel(slab, 0.025, 1, min_angle_deg=40)
    merge_bm(st, slab)
    # inscription: rows of glyphs + a circular sigil near the top
    top = H * (0.88 if kind == "A" else 0.6)
    merge_bm(rune, glyph_rows(r, W * 0.72, top - 0.55, 6 if kind == "A" else 4, -Th / 2 - 0.004, 0.45, cell=0.13, depth=0.03))
    if kind == "A":
        sg = nt.ring_arc(0.22, 0.05, 0.03, 0, TAU, 20)
        xform(sg, Matrix.Translation(V((0, -Th / 2 - 0.005, top + 0.02))) @ Matrix.Rotation(math.pi / 2, 4, "X"))
        merge_bm(rune, sg)
    # lean back and sit into a rubble foot
    M = Matrix.Rotation(math.radians(9 if kind == "A" else -6), 4, "X") @ Matrix.Rotation(math.radians(r.uniform(-4, 4)), 4, "Y")
    xform(st, M); xform(rune, M)
    if kind == "B":   # the fallen upper piece lying at the foot
        up = nt.extrude_profile([(-W / 2 * math.cos(math.pi * i / 10), W / 2 * math.sin(math.pi * i / 10)) for i in range(11)] + [(-W / 2, -0.6)][:0] + [(W / 2, -0.55), (-W / 2, -0.55)], -Th / 2, Th / 2)
        xform(up, Matrix.Rotation(math.pi / 2, 4, "Z"))
        nt.bevel(up, 0.02, 1, min_angle_deg=40)
        g2 = glyph_rows(r, W * 0.55, 0.3, 2, -Th / 2 - 0.004, -0.45, cell=0.12, depth=0.03)
        M2 = Matrix.Translation(V((0.75, -0.75, Th / 2 + 0.02))) @ Matrix.Rotation(math.radians(-88), 4, "X") @ Matrix.Rotation(math.radians(25), 4, "Z")
        xform(up, M2); xform(g2, M2)
        merge_bm(st, up); merge_bm(rune, g2)
    for i in range(r.randint(5, 7)):
        s = r.uniform(0.15, 0.35)
        b = nt.block(r, (s * 1.4, s, s * 0.8), chips=3, bevel_w=0.015)
        a = r.uniform(0, TAU)
        xform(b, T((math.cos(a) * r.uniform(0.6, 0.9), math.sin(a) * r.uniform(0.25, 0.5), s * 0.3), (r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), r.uniform(0, 3))))
        merge_bm(rub, b)
    k.add(st, "M_Stone", smooth=30)
    k.add(rub, "M_Stone", smooth=30)
    k.add(rune, "M_Rune")
    ob = k.build()
    finalize(ob, seed=seed, ao_dist=0.6, moss=0.5)
    return ob


add(tablet("EchoTablet_A", 290, "A"), "poi", collider={"t": "box", "hx": 0.7, "hz": 0.35, "h": 2.3}, blocks=False, tags=["tablet"], interact="tablet")
add(tablet("EchoTablet_B", 291, "B"), "poi", collider={"t": "box", "hx": 0.7, "hz": 0.35, "h": 1.6}, blocks=False, tags=["tablet"], interact="tablet")


# ============================================================================================ resonance crystal
def resonance_crystal():
    r = random.Random(300)
    k = nt.Kit("ResonanceCrystal_A")
    st = bmesh.new(); gold = bmesh.new(); crys = bmesh.new(); rune = bmesh.new()
    merge_bm(st, nt.lathe([(0, 0), (1.0, 0), (1.0, 0.18), (0.82, 0.26), (0.7, 0.5), (0.85, 0.6), (0.85, 0.7), (0, 0.7)], 8))
    merge_bm(rune, glyph_ring(r, 0.93, 0.12, 0.18, cell=0.22, h=0.02, depth=0.04))
    merge_bm(gold, nt.lathe(nt.rect_profile(0.55, 0.88, 0.68, 0.8, 0.03), 8, closed_profile=True))
    main = nt.crystal_prism(r, 0.42, 2.7, tip=1.0, core_tip=True, irregular=0.1)
    xform(main, Matrix.Translation(V((0, 0, 0.75))) @ Matrix.Rotation(0.05, 4, "X"))
    merge_bm(crys, main)
    for i in range(5):
        a = TAU * i / 5 + 0.3
        c = nt.crystal_prism(r, 0.12, r.uniform(0.25, 0.5), tip=0.2)
        xform(c, Matrix.Translation(V((math.cos(a) * 0.55, math.sin(a) * 0.55, 0.75))) @ Euler((0.55 * math.sin(a), -0.55 * math.cos(a), 0)).to_matrix().to_4x4())
        merge_bm(crys, c)
    # four gold claws gripping the crystal
    for i in range(4):
        a = TAU * i / 4
        path = []
        for j in range(9):
            t = j / 8
            rr = 0.75 - 0.35 * math.sin(t * math.pi * 0.62) + 0.1 * t
            path.append(V((math.cos(a) * rr, math.sin(a) * rr, 0.78 + 1.55 * t)))
        merge_bm(gold, nt.tube(path, [0.085 * (1 - 0.75 * j / 8) + 0.015 for j in range(9)], sides=5))
        tip = path[-1]
        tp = nt.crystal_prism(r, 0.05, 0.05, tip=0.12)
        xform(tp, Matrix.Translation(tip) @ nt.align_z(V((-math.cos(a), -math.sin(a), 0.6))))
        set_mat(tp, 0)
        merge_bm(gold, tp)
    merge_bm(gold, nt.lathe(nt.rect_profile(0.48, 0.58, 1.5, 1.6, 0.02), 8, closed_profile=True))
    k.add(st, "M_Stone", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    k.add(crys, ["M_Crystal", "M_CrystalCore"])
    k.add(rune, "M_Rune")
    ob = k.build()
    finalize(ob, seed=9, ao_dist=0.8)
    return ob


add(resonance_crystal(), "poi", collider={"t": "circle", "r": 0.9, "h": 4.4}, blocks=True, tags=["crystal", "destructible"], interact="resCrystal")


# ============================================================================================ statue
def statue():
    r = random.Random(310)
    k = nt.Kit("Statue_A")
    st = bmesh.new(); dark = bmesh.new(); plinth = bmesh.new(); gold = bmesh.new()
    # plinth: two stepped blocks
    p1 = nt.block(r, (2.6, 2.6, 0.45), chips=4, bevel_w=0.04); xform(p1, Matrix.Translation(V((0, 0, 0.225))))
    p2 = nt.block(r, (2.1, 2.1, 0.55), chips=4, bevel_w=0.04); xform(p2, Matrix.Translation(V((0, 0, 0.72))))
    merge_bm(plinth, p1); merge_bm(plinth, p2)
    merge_bm(gold, bbox_bevel((2.14, 2.14, 0.06), (0, 0, 0.95), w=0.01))
    z0 = 1.0
    # robe: lathe with folds, flaring at the hem
    prof = [(0, z0), (0.95, z0), (0.98, z0 + 0.12), (0.85, z0 + 0.8), (0.68, z0 + 1.7), (0.62, z0 + 2.1), (0.74, z0 + 2.75),
            (0.78, z0 + 2.95), (0.6, z0 + 3.12), (0.3, z0 + 3.2), (0, z0 + 3.2)]

    def folds(a, i):
        if i in (1, 2, 3, 4):
            return 1.0 + 0.07 * math.sin(a * 9 + 0.5 * math.sin(a * 3)) * (1.2 - i * 0.2)
        return 1.0
    robe = nt.lathe(prof, 36, rmod=folds)
    xform(robe, T(scale=(1.0, 0.82, 1.0)))
    # hood: pointed, slightly forward-leaning cowl
    hood = nt.lathe([(0, z0 + 2.95), (0.5, z0 + 2.95), (0.58, z0 + 3.3), (0.52, z0 + 3.7), (0.3, z0 + 4.05), (0.0, z0 + 4.25)], 12)
    xform(hood, Matrix.Translation(V((0, -0.08, 0))) @ T(scale=(1.0, 1.05, 1.0)))
    for v in hood.verts:
        tz = (v.co.z - (z0 + 2.95)) / 1.3
        v.co.y -= 0.18 * tz * tz
    # open the cowl: slice the front off the hood, then a dark recess + raised rim frame the (absent) face
    nt.cut(hood, (0, -0.42, z0 + 3.45), (0, -1, -0.15))
    face = nt.lathe([(0, 0), (0.3, 0), (0.26, 0.05), (0, 0.06)], 12)
    xform(face, Matrix.Translation(V((0, -0.43, z0 + 3.42))) @ Matrix.Rotation(math.pi / 2 + 0.15, 4, "X") @ T(scale=(1.0, 1.4, 1.0)))
    merge_bm(dark, face)
    rim = nt.ring_arc(0.34, 0.1, 0.12, 0, TAU, 16, ch=0.02)
    xform(rim, Matrix.Translation(V((0, -0.45, z0 + 3.42))) @ Matrix.Rotation(math.pi / 2 + 0.15, 4, "X") @ T(scale=(1.0, 1.35, 1.0)))
    merge_bm(hood, rim)
    # broken hood tip
    nt.cut(hood, (0, 0, z0 + 4.02), (0.4, 0.3, 1), jag=0.05, r=r)
    merge_bm(st, robe); merge_bm(st, hood)
    # arms: right arm down to the sword hilt; left arm broken at the elbow
    rpath = [V((0.62, -0.1, z0 + 2.85)), V((0.74, -0.28, z0 + 2.35)), V((0.5, -0.62, z0 + 1.95)), V((0.12, -0.78, z0 + 1.9))]
    merge_bm(st, nt.tube(rpath, [0.2, 0.18, 0.16, 0.14], sides=7))
    lpath = [V((-0.62, -0.1, z0 + 2.85)), V((-0.76, -0.25, z0 + 2.4)), V((-0.6, -0.5, z0 + 2.15))]
    la = nt.tube(lpath, [0.2, 0.18, 0.17], sides=7)
    nt.cut(la, V((-0.66, -0.42, z0 + 2.22)), (0.3, -0.7, -0.2), jag=0.05, r=r)
    merge_bm(st, la)
    # sleeves (bell cuffs)
    cuff = nt.lathe([(0.15, 0), (0.24, 0.02), (0.22, 0.22), (0.14, 0.22)], 8, closed_profile=True)
    xform(cuff, Matrix.Translation(rpath[2]) @ nt.align_z(rpath[3] - rpath[2]) @ Matrix.Translation(V((0, 0, -0.1))))
    merge_bm(st, cuff)
    hand = nt.fracture_rock(r, (0.16, 0.14, 0.13), n=20, cuts=3, chips=2, bevel_w=0.015)
    xform(hand, Matrix.Translation(V((0.0, -0.8, z0 + 1.92))))
    merge_bm(st, hand)
    # greatsword planted point-down in front
    sw = bmesh.new()
    blade = nt.hull([V((-0.13, -0.03, 0)), V((0.13, -0.03, 0)), V((-0.13, 0.03, 0)), V((0.13, 0.03, 0)), V((0, -0.05, 0)), V((0, 0.05, 0)),
                     V((-0.1, -0.03, -1.45)), V((0.1, -0.03, -1.45)), V((-0.1, 0.03, -1.45)), V((0.1, 0.03, -1.45)), V((0, 0, -1.7))])
    merge_bm(sw, blade)
    merge_bm(sw, bbox_bevel((0.7, 0.12, 0.1), (0, 0, 0.05), w=0.02))
    merge_bm(sw, nt.lathe([(0, 0.1), (0.05, 0.1), (0.045, 0.5), (0, 0.5)], 6))
    merge_bm(sw, nt.lathe([(0, 0.5), (0.08, 0.53), (0.08, 0.6), (0, 0.65)], 6))
    nt.cut(sw, (0, 0, -0.9), (0.3, 0.1, -1), jag=0.04, r=r)   # blade snapped mid-way...
    tipb = nt.hull([V((-0.1, -0.03, 0)), V((0.1, -0.03, 0)), V((-0.1, 0.03, 0)), V((0.1, 0.03, 0)), V((0, 0, -0.32))])
    xform(tipb, Matrix.Translation(V((0, 0, -1.02))))   # ...lower half sunk into the plinth
    merge_bm(sw, tipb)
    xform(sw, Matrix.Translation(V((0.0, -0.86, z0 + 1.7))))
    k.add(sw, "M_StoneDark", smooth=30)
    # fallen forearm fragment on the plinth
    frag = nt.tube([V((0, 0, 0)), V((0.5, 0.05, 0.02))], [0.16, 0.14], sides=7)
    nt.cut(frag, (0.02, 0, 0), (-1, 0.2, 0.1), jag=0.04, r=r)
    xform(frag, Matrix.Translation(V((-0.65, -0.75, 1.15))) @ Matrix.Rotation(0.6, 4, "Z"))
    merge_bm(st, frag)
    k.add(st, "M_Stone", smooth=34)
    k.add(dark, "M_ClothDark") if False else k.add(dark, "M_StoneDark")
    k.add(plinth, "M_StoneDark", smooth=30)
    k.add(gold, "M_Gold", smooth=30)
    ob = k.build()
    finalize(ob, seed=10, ao_dist=1.0, moss=0.6)
    return ob


add(statue(), "decor", collider={"t": "circle", "r": 1.2, "h": 5.2}, blocks=True, tags=["statue", "plaza"])

print(f"AA_BUILD_TIME {time.time() - t0:.1f}s")

# ============================================================================================ export
roots_objs = [m[0] for m in MODULES]
for o in roots_objs:
    o.location = (0, 0, 0)
entries = [nt.manifest_entry(o, **kw) for (o, kw) in MODULES]
aa.export_glb("env_landmarks.glb", roots_objs)
nt.fix_glb_names("env_landmarks.glb")
nt.write_manifest("env_landmarks.glb", entries)
print("AA_TRIS_TOTAL", sum(e["tris"] for e in entries))

# ============================================================================================ previews
if "--no-preview" not in ARGS:
    for mname, stv in (("M_Crystal", 0.7), ("M_CrystalCore", 3.0), ("M_Rune", 2.5), ("M_Void", 1.0)):
        m = bpy.data.materials.get(mname)
        if m:
            next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value = stv
    get = {o.name: o for o in roots_objs}

    def hide_others(keep):
        for o in roots_objs:
            hid = o not in keep
            o.hide_render = hid
            for c in o.children_recursive:
                c.hide_render = hid

    def solo(name, dist, tz, yaw=35, pitch=20, res=(1280, 960)):
        hide_others([get[name]])
        return nt.render("lm_" + name, target=(0, 0, tz), distance=dist, yaw=yaw, pitch=pitch, res=res)

    solo("RingGate_A", 34, 8.0, yaw=25, pitch=12)
    solo("SealDevice_A", 17, 1.8, pitch=28)
    solo("CoreEngine_A", 30, 5.0, pitch=22)
    # small POIs row
    small = ["Chest_A", "ChestGuarded_A", "Altar_A", "AltarCursed_A", "ManaSpring_A", "EchoTablet_A", "EchoTablet_B", "ResonanceCrystal_A"]
    objs = [get[n] for n in small]
    hide_others(objs)
    x = -0.0
    lay = []
    xs = 0.0
    for o in objs:
        w = max(o.dimensions.x, 1.2)
        lay.append((o, V((xs + w / 2, 0, 0)), 0)); xs += w + 0.9
    lay = [(o, l - V((xs / 2, 0, 0)), rz) for (o, l, rz) in lay]
    sv = nt.place(lay)
    nt.render("lm_pois", target=(0, 0, 0.9), distance=30, yaw=12, pitch=22, res=(1800, 800))
    nt.restore(sv)
    hide_others([get["Crucible_A"], get["Statue_A"]])
    sv = nt.place([(get["Crucible_A"], V((-3.5, 0, 0)), 0), (get["Statue_A"], V((3.5, 0, 0)), 0)])
    nt.render("lm_crucible_statue", target=(0, 0, 1.8), distance=16, yaw=25, pitch=18, res=(1280, 800))
    nt.restore(sv)

    # gameplay camera (pitch 42, 25 m): a plaza vignette with the seal device, chest, altar, tablet, statue + player
    scene = [(get["SealDevice_A"], V((0, 4, 0)), 0), (get["Chest_A"], V((-7, -2, 0)), 20), (get["Altar_A"], V((7, -1, 0)), 0),
             (get["EchoTablet_A"], V((-9, 7, 0)), 15), (get["Statue_A"], V((9, 9, 0)), -20), (get["ResonanceCrystal_A"], V((-4, 12, 0)), 0),
             (get["ManaSpring_A"], V((6, -7, 0)), 0), (get["RingGate_A"], V((0, 26, 0)), 0)]
    hide_others([s[0] for s in scene])
    sv = nt.place(scene)

    def gfx():
        nt.player_proxy((0, -3.5, 0))
    nt.render("landmarks_gameplay", target=(0, 2, 0.5), distance=25, yaw=0, pitch=42, res=(1600, 900), extra_ground=gfx)
    nt.restore(sv)
    hide_others([get["CoreEngine_A"]])
    def gfx2():
        nt.player_proxy((2.5, -8.8, 0))
    nt.render("landmarks_gameplay_core", target=(0, -4.0, 2.0), distance=25, yaw=0, pitch=42, res=(1600, 900), extra_ground=gfx2)
    hide_others(roots_objs)

    def info(o):
        return f"{o.name}  {nt.tris(o)}t  {max(nt.bbox(o)[1] - nt.bbox(o)[0]):.1f}m"
    nt.contact_sheet("env_landmarks_sheet", roots_objs, cols=7, info=info, cell=4.0)
print(f"AA_DONE {time.time() - t0:.1f}s")
