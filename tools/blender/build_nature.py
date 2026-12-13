"""ARCANE ASCENSION — nature pack (rocks, cliffs, island undersides, crystals, distant isles, vines).
Run:  blender --background --factory-startup --python tools/blender/build_nature.py -- [--no-preview]
Out:  public/assets/models/env_nature.glb + env_nature.manifest.json, previews in tools/blender/_cache/previews/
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
MODULES = []   # (object, manifest kwargs)


def add(ob, category, **kw):
    MODULES.append((ob, dict(category=category, **kw)))
    print(f"AA_MODULE {ob.name:20s} {nt.tris(ob):6d} tris")
    return ob


# ============================================================================================ boulders
def boulder(name, seed, size, extra=0, split=None):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = nt.fracture_rock(r, size, n=64, cuts=5, chips=10, micro=14, flat_bottom=-size[2] * 0.55, zbias=0.1,
                          warp=min(size) * 0.05, bevel_seg=2, bevel_w=min(size) * 0.05)
    for i in range(extra):  # fused secondary fragments: size hierarchy
        s2 = [c * r.uniform(0.35, 0.55) for c in size]
        b2 = nt.fracture_rock(r, s2, n=40, cuts=4, chips=6, micro=6, flat_bottom=-s2[2] * 0.5, bevel_seg=2)
        a = r.uniform(0, TAU)
        xform(b2, T((math.cos(a) * size[0] * 0.95, math.sin(a) * size[1] * 0.95, -size[2] * 0.3), (0, r.uniform(-0.3, 0.3), r.uniform(0, TAU))))
        merge_bm(bm, b2)
    if split:  # cleaved boulder: two halves pulled apart along a fracture plane, smaller half tilted
        other = nt.copy_bm(bm)
        n = V(split).normalized()
        nt.cut(bm, (0, 0, 0), n, jag=min(size) * 0.06, r=r)
        nt.cut(other, (0, 0, 0), -n, jag=min(size) * 0.06, r=r)
        xform(other, T((n.x * 0.22, n.y * 0.22, 0.0), (0.1, -0.12, 0)))
        merge_bm(bm, other)
    # 평행한 층리와 쪼개진 가장자리. 바위마다 퇴적 방향과 두께를 다르게 한다.
    axis = r.uniform(0, TAU)
    for i in range(3 if extra else 1):
        f = .64-.121*i
        slab = nt.fracture_rock(r, (size[0]*f,size[1]*f*.76,size[2]*.243),
              n=26, cuts=3, chips=3, bevel_w=.043*min(size))
        offset = .66-.133*i
        xform(slab,T((math.cos(axis)*size[0]*offset,math.sin(axis)*size[1]*offset,
              size[2]*(-.227+.24*i)), (.146, .223-.05*i, axis)))
        merge_bm(bm,slab)
    nt.to_ground(bm, embed=size[2] * 0.08)
    k.add(bm, "M_Rock", smooth=20)
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.55, displace=dict(strength=min(size) * 0.025, scale=1.2, seed=seed))
    return ob


B = [boulder("Boulder_A", 11, (1.5, 1.2, 0.95), extra=2), boulder("Boulder_B", 12, (0.75, 0.55, 0.5), extra=1),
     boulder("Boulder_C", 13, (1.1, 0.9, 1.0), extra=1, split=(1, 0.3, 0.15)), boulder("Boulder_D", 14, (0.45, 0.38, 0.32))]
# 층리 돌출부는 통행 판정에서 제외한다.
for b, footprint in zip(B, [(1.47,1.4),(.48,.69),(.86,1.29),None]):
    col = {"t":"circle","r":footprint[0],"h":footprint[1]} if footprint else None
    add(b, "rock", collider=col, tags=["boulder"])


# ============================================================================================ cliff chunks
def cliff(name, seed, width, depth, hang):
    """Edge piece: top flat at z=0, back (+Y) flat against the island, outward face = front (-Y).
    Built from faceted vertical rock columns of varying protrusion/length, broken by strata steps."""
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = bmesh.new()
    hy = depth / 2
    # core mass behind the columns (keeps the piece solid from above)
    core = nt.prism_rock(r, width * 0.5, hy * 0.85, 0.0, -hang * 0.7, cuts=6, chips=4, taper=0.45, zjit=0.3, sides=7,
                         extra_planes=[(V((0, 1, 0)), hy * 0.8)], bevel_w=0.06, bevel_seg=2)
    xform(core, T((0, hy * 0.2, 0)))
    merge_bm(bm, core)
    x = -width / 2
    ci = 0
    while x < width / 2 - 0.3:
        w = min(r.uniform(0.9, 1.7), width / 2 - x + 0.2)
        cx = x + w / 2
        edge = 1 - abs(cx) / (width / 2)          # columns near the sides are shorter
        length = hang * r.uniform(0.45, 1.0) * (0.55 + 0.45 * edge)
        prot = r.uniform(-0.35, 0.25)              # front protrusion (-Y = out)
        dcol = depth * r.uniform(0.45, 0.75)
        z = 0.0
        nseg = 2 if length > 2.5 else 1
        lean = r.uniform(-0.15, 0.15)
        for sgi in range(nseg):
            seg_len = length / nseg * r.uniform(0.85, 1.15)
            last = sgi == nseg - 1
            tap = r.uniform(0.3, 0.55) if last else r.uniform(0.8, 0.95)
            c = nt.prism_rock(r, w / 2 * (0.97 ** sgi) * 1.15, dcol / 2, z, z - seg_len, cuts=3, chips=3, micro=2, sides=r.randint(4, 6),
                              taper=tap, zjit=0.45, cut_depth=(0.75, 0.95), bevel_w=0.05, bevel_seg=2,
                              lean=(lean, r.uniform(0.0, 0.35) if last else 0.0))
            sx = r.uniform(-0.06, 0.06)
            xform(c, T((cx + sx + lean * sgi, -hy + dcol / 2 + prot - 0.12 * sgi + 0.05, 0)))
            merge_bm(bm, c)
            z -= seg_len * 0.97
        ci += 1
        x += w * r.uniform(0.7, 0.85)
    # lip boulders + one hanging fang under the deepest point
    for i in range(r.randint(1, 2)):
        s = r.uniform(0.3, 0.55)
        b2 = nt.fracture_rock(r, (s, s * 0.8, s * 0.6), n=30, cuts=4, chips=4, micro=4, flat_bottom=-s * 0.4, bevel_seg=2)
        xform(b2, T((r.uniform(-0.6, 0.6) * width / 2, -hy * r.uniform(0.4, 0.7), s * 0.2), (0, 0, r.uniform(0, 6))))
        merge_bm(bm, b2)
    # 절벽 기둥 여러 개를 가로지르는 얇은 바위턱
    for i in range(3):
        x = width * (-.25+.21*i)
        for j in range(2):
            ledge = nt.fracture_rock(r,(width*r.uniform(.18,.27),.77-.14*j,.29-.065*j),
                      n=24,cuts=3,chips=3,bevel_w=.041)
            xform(ledge,T((x,-hy+.27-.144*j,-.53-i*.34-j*.43),(.12,.09,-.071*i)))
            merge_bm(bm,ledge)
    mn, mx = nt.bm_bounds(bm)
    xform(bm, Matrix.Translation(V((-(mn.x + mx.x) / 2, 0, 0))))
    # clamp anything poking above the top plane / behind the back plane
    for v in bm.verts:
        if v.co.y > hy:
            v.co.y = hy
    k.add(bm, "M_Rock", smooth=18)
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.45, ground_ao=False, displace=dict(strength=0.05, scale=0.9, seed=seed))
    return ob


for i, (w, d, h) in enumerate([(6.0, 4.0, 5.5), (4.5, 3.2, 4.0), (8.0, 5.5, 6.0), (5.5, 4.5, 3.2), (7.0, 3.5, 5.0)]):
    add(cliff(f"CliffChunk_{'ABCDE'[i]}", 30 + i, w, d, h), "cliff", collider=None, blocks=False, tags=["edge", "hanging"])


# ============================================================================================ crystals
def crystal_bm(r, height, **kw):
    return nt.crystal_cluster(r, height, **kw)


def crystal(name, seed, height, n_sec, n_small, core=False, base=True, frac=0.17, tilt=55):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = nt.crystal_cluster(r, height, n_sec=n_sec, n_small=n_small, core=core, base=base, main_radius_frac=frac, max_tilt=tilt)
    nt.to_ground(bm, embed=height * 0.03)
    k.add(bm, ["M_Crystal", "M_CrystalCore", "M_Rock"])
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.25)
    return ob


CS = [crystal("Crystal_S_A", 50, 0.6, 2, 3), crystal("Crystal_S_B", 51, 0.8, 3, 4, core=True),
      crystal("Crystal_S_C", 52, 1.0, 2, 2, base=True, frac=0.15)]
CM = [crystal("Crystal_M_A", 53, 1.7, 4, 6, core=True), crystal("Crystal_M_B", 54, 2.3, 3, 5),
      crystal("Crystal_M_C", 55, 2.9, 5, 7, core=True, frac=0.15)]
CL = [crystal("Crystal_L_A", 56, 4.8, 5, 8, core=True, frac=0.15), crystal("Crystal_L_B", 57, 6.6, 6, 9, core=True, frac=0.13, tilt=50)]
for o in CS:
    add(o, "crystal", collider=None, tags=["crystal", "emissive", "small"])
# 원래 판정 크기를 유지해 결정의 모따기나 연마가 맵 생성과 통행에 영향을 주지 않도록 한다.
CRYSTAL_COLLIDERS = {
    "Crystal_M_A": (0.68, 1.55), "Crystal_M_B": (0.89, 2.13), "Crystal_M_C": (1.05, 2.51),
    "Crystal_L_A": (1.90, 4.26), "Crystal_L_B": (2.16, 5.97),
}
for o in CM + CL:
    radius, height = CRYSTAL_COLLIDERS[o.name]
    add(o, "crystal", collider={"t": "circle", "r": radius, "h": height},
        tags=["crystal", "emissive"] + (["tall"] if o in CL else []))


def crystal_float(name, seed, length, sats):
    r = random.Random(seed)
    k = nt.Kit(name)
    rad = length * 0.16
    bm = nt.crystal_prism(r, rad, length * 0.55, tip=length * 0.28, double=True, core_tip=True, irregular=0.12)
    for i in range(sats):
        a = TAU * i / sats + r.uniform(-0.4, 0.4)
        L2 = length * r.uniform(0.18, 0.3)
        s = nt.crystal_prism(r, L2 * 0.17, L2 * 0.55, tip=L2 * 0.3, double=True)
        xform(s, T((math.cos(a) * rad * 3.2, math.sin(a) * rad * 3.2, r.uniform(-0.25, 0.25) * length), (r.uniform(-0.6, 0.6), r.uniform(-0.6, 0.6), a)))
        merge_bm(bm, s)
    nt.to_ground(bm)
    k.add(bm, ["M_Crystal", "M_CrystalCore"])
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.0, ground_ao=False)
    return ob


for o in (crystal_float("CrystalFloat_A", 60, 3.0, 4), crystal_float("CrystalFloat_B", 61, 1.8, 3)):
    add(o, "crystal", collider=None, blocks=False, tags=["crystal", "emissive", "floating"])


# ============================================================================================ floating rocks
def drum(r, rad, h, flutes=12, broken=True):
    seg = flutes * 2
    bm = nt.lathe([(0, 0), (rad, 0), (rad, h), (0, h)], seg, rmod=lambda a, i: 1.0 - 0.07 * (0.5 + 0.5 * math.cos(a * flutes)) if i in (1, 2) else 1.0)
    if broken:
        nt.cut(bm, (0, 0, h * r.uniform(0.55, 0.8)), (r.uniform(-0.6, 0.6), r.uniform(-0.6, 0.6), 1), jag=rad * 0.12, r=r)
    nt.bevel(bm, rad * 0.04, 1, min_angle_deg=50)
    xform(bm, T((0, 0, -h / 2)))
    return bm


def moulding(L, h, d):
    """Cornice / entablature fragment profile (y, z), extruded along X."""
    prof = [(0, 0), (d, 0), (d, h * 0.4), (d * 1.25, h * 0.46), (d * 1.25, h * 0.6), (d * 1.05, h * 0.64),
            (d * 1.05, h * 0.78), (d * 1.45, h * 0.86), (d * 1.45, h), (0, h)]
    return nt.extrude_profile([(d * 0.6 - y, z) for (y, z) in reversed(prof)], -L / 2, L / 2)


def float_rock(name, seed, size, ruin=None):
    """Floating debris: broken top + sharp inverted shard. ruin = None | 'floor' | 'column' | 'cornice'."""
    r = random.Random(seed)
    k = nt.Kit(name)
    sx, sy, sz = size
    bm = nt.prism_rock(r, sx, sy, 0.0, -sz * 1.7, sides=r.randint(5, 7), cuts=5, chips=5, micro=6, taper=0.12, zjit=0.6,
                       cut_depth=(0.55, 0.85), bevel_w=min(sx, sy) * 0.04, bevel_seg=2,
                       lean=(r.uniform(-0.4, 0.4) * sx, r.uniform(-0.4, 0.4) * sy))
    if not ruin:  # natural chunk: lumpy broken top
        top = nt.fracture_rock(r, (sx * 0.85, sy * 0.8, sz * 0.45), n=34, cuts=4, chips=6, micro=6, flat_bottom=-0.05, zbias=0.3, bevel_seg=2)
        merge_bm(bm, top)
    k.add(bm, "M_Rock", smooth=18)
    if ruin == "floor" or ruin == "column":
        tiles = bmesh.new()
        ts = max(0.4, min(sx, sy) * 0.42)
        nx, ny = int(sx * 2 / ts) + 1, int(sy * 2 / ts) + 1
        for i in range(nx):
            for j in range(ny):
                cx = -sx + ts * (i + 0.5) + (ts * 0.5 if j % 2 else 0)
                cy = -sy + ts * (j + 0.5)
                if (cx / sx) ** 2 + (cy / sy) ** 2 > 0.6 or r.random() < 0.12:
                    continue
                tb = nt.block(r, (ts * r.uniform(0.9, 0.97), ts * r.uniform(0.9, 0.97), ts * 0.35), chips=r.randint(1, 3), bevel_w=0.02 * ts / 0.5)
                xform(tb, T((cx, cy, ts * 0.12 + r.uniform(-0.02, 0.03)), (r.uniform(-0.04, 0.04), r.uniform(-0.04, 0.04), r.uniform(-0.03, 0.03))))
                merge_bm(tiles, tb)
        if ruin == "column":
            dr = min(sx, sy) * 0.42
            d = drum(r, dr, sz * 1.9, flutes=10)
            nt.cut(d, (0, 0, sz * 0.5), (0.8, 0.3, 1.0))
            xform(d, T((r.uniform(-0.2, 0.2) * sx, r.uniform(-0.2, 0.2) * sy, ts * 0.3 + sz * 0.95)))
            merge_bm(tiles, d)
        k.add(tiles, "M_Stone", smooth=30)
    if ruin == "cornice":
        L = sx * 1.9
        mb = moulding(L, sz * 0.9, sy * 0.9)
        nt.cut(mb, (L * 0.5 * r.uniform(0.55, 0.8), 0, 0), (1, r.uniform(-0.4, 0.4), r.uniform(-0.5, 0.5)), jag=sz * 0.15, r=r)
        nt.cut(mb, (-L * 0.5 * r.uniform(0.55, 0.8), 0, 0), (-1, r.uniform(-0.4, 0.4), r.uniform(-0.5, 0.5)), jag=sz * 0.15, r=r)
        nt.bevel(mb, sz * 0.02, 1, min_angle_deg=40)
        xform(mb, T((0, sy * 0.1, -sz * 0.15), (r.uniform(-0.1, 0.1), 0, r.uniform(-0.2, 0.2))))
        k.add(mb, "M_Stone", smooth=30)
    ob = k.build()
    mn, mx = nt.bbox(ob)  # origin at bottom centre
    ob.data.transform(Matrix.Translation(V((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z))))
    nt.finalize(ob, seed=seed, moss=0.35, ground_ao=False)
    return ob


FR = [float_rock("FloatRock_A", 70, (0.4, 0.3, 0.3)), float_rock("FloatRock_B", 71, (0.9, 0.7, 0.55)),
      float_rock("FloatRock_C", 72, (1.2, 0.95, 0.7), ruin="floor"), float_rock("FloatRock_D", 73, (0.85, 0.7, 0.5), ruin="cornice"),
      float_rock("FloatRock_E", 74, (1.8, 1.4, 0.9), ruin="column")]
for o in FR:
    add(o, "floatRock", collider=None, blocks=False, tags=["floating", "debris"])


# ============================================================================================ rubble
def rubble(name, seed, foot, height, n_blocks, n_drums):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = bmesh.new()
    R = foot / 2

    def hgt(x, y):
        d = math.hypot(x / R, y / (R * 0.8))
        return height * max(0.0, 1 - d * d)

    items = []
    for i in range(n_blocks):
        s = r.uniform(0.35, 0.95) * (1.0 if i < n_blocks // 2 else 0.6)
        items.append(("b", s))
    for i in range(n_drums):
        items.append(("d", r.uniform(0.32, 0.45)))
    items.sort(key=lambda t: -t[1])
    placed = []  # (x, y, top, radius)
    for j, (kind, s) in enumerate(items):
        frac = j / len(items)
        a = r.uniform(0, TAU); d = R * (r.uniform(0.1, 0.7) if frac < 0.4 else r.uniform(0.0, 0.45))
        x, y = math.cos(a) * d, math.sin(a) * d * 0.8
        if kind == "b":
            dims = (s * r.uniform(1.1, 1.7), s * r.uniform(0.7, 1.0), s * r.uniform(0.45, 0.7))
            b = nt.block(r, dims, chips=r.randint(3, 6), bevel_w=0.025,
                         broken={"n": (r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.3, 0.5)), "depth": r.uniform(0.15, 0.4)} if r.random() < 0.6 else None)
            hz = dims[2] / 2; rad = dims[0] / 2
        else:
            hh = s * r.uniform(0.9, 1.4)
            b = drum(r, s, hh)
            lying = r.random() < 0.6
            xform(b, T(rot=(math.pi / 2 if lying else 0.0, 0, 0)))
            hz = s if lying else hh / 2; rad = max(s, hh / 2)
        base = 0.0
        for (px, py, top, pr) in placed:
            if math.hypot(px - x, py - y) < (pr + rad) * 0.85:
                base = max(base, top - hz * 0.5)
        base = min(base, hgt(x, y))   # keep it a heap, not a cairn
        tilt = 0.12 if base == 0 else 0.35
        xform(b, T((x, y, base + hz * 0.9), (r.uniform(-tilt, tilt), r.uniform(-tilt, tilt), r.uniform(0, TAU))))
        placed.append((x, y, base + hz * 1.8, rad))
        merge_bm(bm, b)
    # pebbles / small chips around the foot
    for i in range(r.randint(5, 8)):
        s = r.uniform(0.08, 0.18)
        p = nt.fracture_rock(r, (s, s * 0.8, s * 0.6), n=14, cuts=2, chips=2, bevel_w=0.0)
        a = r.uniform(0, TAU); d = R * r.uniform(0.7, 1.15)
        xform(p, T((math.cos(a) * d, math.sin(a) * d * 0.8, s * 0.3)))
        merge_bm(bm, p)
    nt.to_ground(bm, embed=0.05)
    k.add(bm, "M_Stone", smooth=40)
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.6)
    return ob


RB = [rubble("Rubble_A", 80, 3.0, 0.9, 11, 1), rubble("Rubble_B", 81, 2.2, 0.6, 7, 2), rubble("Rubble_C", 82, 4.0, 1.2, 15, 2)]
for o in RB:
    add(o, "rubble", collider="box", blocks=False, tags=["rubble"])


# ============================================================================================ island undersides
def island_under(name, seed, R=20.0, D=30.0, n_spires=8, n_crystals=3, lobes=2):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = bmesh.new()

    def prof(t):  # radius fraction at depth fraction t (bulky top, sharp bottom)
        return max(0.06, (1 - t) ** 0.6)

    def mass(cx, cy, Rm, Dm, z0, nlay, ledges=True, first=False):
        z = z0
        th0 = Dm / nlay
        info = []
        for li in range(nlay):
            t0 = (z0 - z) / Dm
            th = th0 * r.uniform(0.8, 1.2)
            t1 = min(0.97, t0 + th / Dm)
            rt = Rm * prof(t0) * (1.0 if (li == 0 and first) else r.uniform(0.98, 1.08))
            rb = Rm * prof(t1)
            el = r.uniform(0.85, 0.97)
            s = nt.prism_rock(r, rt, rt * el, z, z - th, n=40 if li < 2 else 30, cuts=9, chips=7, micro=6 if li < 3 else 0,
                              taper=rb / rt, zjit=0.4, cut_depth=(0.8, 0.95), warp=rt * 0.025, bevel_w=0.22)
            xform(s, T((cx, cy, 0), (0, 0, r.uniform(0, TAU))))
            merge_bm(bm, s)
            info.append((z, z - th, rt, cx, cy))
            if ledges and li > 0:
                for i in range(r.randint(2, 4)):
                    a = r.uniform(0, TAU)
                    cs = rt * r.uniform(0.12, 0.2)
                    c = nt.prism_rock(r, cs * 1.5, cs, z - th * 0.05, z - th * r.uniform(0.9, 1.6), n=20, cuts=4, chips=2, taper=0.12, bevel_w=0.12,
                                      lean=(0, r.uniform(0.0, cs * 0.6)))
                    xform(c, T((cx + math.cos(a) * rt * 0.9, cy + math.sin(a) * rt * 0.88, 0), (0, 0, a + math.pi / 2)))
                    merge_bm(bm, c)
            z -= th * 0.92
        return info

    layers = mass(0, 0, R, D * 0.85, 0.0, 6, first=True)
    for i in range(lobes):  # secondary hanging lobes: asymmetric silhouette
        a = r.uniform(0, TAU)
        li = r.randint(1, 2)
        zt, zb, rl, lx, ly = layers[li]
        d = rl * r.uniform(0.45, 0.65)
        layers += mass(math.cos(a) * d, math.sin(a) * d, rl * r.uniform(0.35, 0.5), D * r.uniform(0.35, 0.5), zt - 0.5, 3, ledges=False)
    zc, zbc, radc, oxc, oyc = layers[5]
    main = nt.shard(r, max(3.0, D + zbc + 0.5), radc * 0.7, sides=6, cuts=2)
    xform(main, T((oxc, oyc, zbc + 1.0)))
    merge_bm(bm, main)
    for i in range(n_spires):
        li = r.randint(1, len(layers) - 1)
        zt, zb, rl, lx, ly = layers[li]
        a = r.uniform(0, TAU)
        d = rl * r.uniform(0.4, 0.8)
        L = r.uniform(0.15, 0.35) * D + 1.5
        sp = nt.shard(r, L, rl * r.uniform(0.1, 0.2) + 0.4, sides=5, cuts=2)
        xform(sp, T((lx + math.cos(a) * d, ly + math.sin(a) * d, zb + 0.8), (r.uniform(-0.12, 0.12), r.uniform(-0.12, 0.12), 0)))
        merge_bm(bm, sp)
    nt.to_top(bm, center=False)
    k.add(bm, "M_Rock", smooth=20)
    for i in range(n_crystals):
        li = r.randint(1, 4)
        zt, zb, rl, lx, ly = layers[li]
        a = r.uniform(0, TAU)
        c = nt.crystal_cluster(r, r.uniform(5.0, 8.0), n_sec=4, n_small=4, core=i == 0, base=False)
        dirv = V((math.cos(a), math.sin(a), -0.45)).normalized()
        xform(c, Matrix.Translation(V((lx + math.cos(a) * rl * 0.86, ly + math.sin(a) * rl * 0.8, zb + 0.3))) @ nt.align_z(dirv))
        k.add(c, ["M_Crystal", "M_CrystalCore"])
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.35, ground_ao=False, ao_dist=6.0, displace=dict(strength=0.2, scale=0.15, seed=seed))
    return ob


IU = [island_under("IslandUnder_A", 90), island_under("IslandUnder_B", 91, R=20, D=26, n_spires=10, n_crystals=4, lobes=3),
      island_under("IslandUnder_C", 92, R=21, D=33, n_spires=7, n_crystals=2, lobes=1)]
for o in IU:
    add(o, "islandUnder", collider=None, blocks=False, tags=["hanging", "scaleNonUniform"])


# ============================================================================================ distant isles
def column(r, rad, h, sides=6, broken=0.0):
    bm = nt.lathe([(0, 0), (rad * 1.3, 0), (rad * 1.3, rad * 0.8), (rad, rad * 0.9), (rad * 0.9, h), (0, h)], sides)
    if broken:
        nt.cut(bm, (0, 0, h * (1 - broken)), (r.uniform(-0.5, 0.5), r.uniform(-0.5, 0.5), 1))
    return bm


def distant_isle(name, seed, W, sockets):
    r = random.Random(seed)
    k = nt.Kit(name)
    R = W / 2
    bm = bmesh.new()
    z = 0.0; rad = R
    ox = oy = 0.0
    for li in range(5):
        th = R * (r.uniform(0.1, 0.14) if li == 0 else r.uniform(0.14, 0.22))
        s = nt.prism_rock(r, rad, rad * r.uniform(0.6, 0.72), z, z - th, n=28, cuts=7, chips=4, taper=r.uniform(0.78, 0.88),
                          cut_depth=(0.75, 0.92), bevel_w=0.0, zjit=0.4)
        xform(s, T((ox, oy, 0)))
        merge_bm(bm, s)
        z -= th * 0.9; rad *= r.uniform(0.74, 0.84)
        ox += r.uniform(-0.08, 0.08) * rad; oy += r.uniform(-0.05, 0.05) * rad
    fang = nt.shard(r, R * r.uniform(0.35, 0.55), rad * 1.1, sides=6, cuts=1)
    xform(fang, T((ox, oy, z + 2)))
    merge_bm(bm, fang)
    for i in range(4):
        a = r.uniform(0, TAU)
        sp = nt.shard(r, R * r.uniform(0.25, 0.45), R * 0.06, sides=4, cuts=1)
        xform(sp, T((math.cos(a) * R * 0.45, math.sin(a) * R * 0.3, -R * 0.2)))
        merge_bm(bm, sp)
    # top hills (silhouette breakup)
    for i in range(3):
        a = r.uniform(0, TAU); d = R * r.uniform(0.2, 0.6)
        hs = R * r.uniform(0.12, 0.2)
        h = nt.fracture_rock(r, (hs, hs * 0.8, hs * 0.5), n=20, cuts=3, chips=2, flat_bottom=0, bevel_w=0.0)
        xform(h, T((math.cos(a) * d, math.sin(a) * d * 0.6, -0.5)))
        merge_bm(bm, h)
    k.add(bm, "M_Rock", smooth=40)
    ruins = bmesh.new()
    s = W / 160.0  # scale factor for architecture
    # colonnade: a row of columns with partial lintels
    n = r.randint(6, 9)
    ang = r.uniform(-0.4, 0.4)
    x0 = -R * 0.45
    dirc = V((math.cos(ang), math.sin(ang), 0))
    pos0 = V((x0, R * 0.12, 0))
    sp = 9.0 * s
    hcol = 20 * s * r.uniform(0.9, 1.1)
    for i in range(n):
        br = 0 if r.random() < 0.55 else r.uniform(0.2, 0.7)
        c = column(r, 1.4 * s, hcol, broken=br)
        xform(c, Matrix.Translation(pos0 + dirc * sp * i))
        merge_bm(ruins, c)
        if i < n - 1 and br == 0 and r.random() < 0.7:
            l = nt.block(r, (sp + 2.5 * s, 3.0 * s, 2.0 * s), chips=0, bevel_w=0.0, pts_per_face=0)
            xform(l, Matrix.Translation(pos0 + dirc * sp * (i + 0.5) + V((0, 0, hcol + 1.0 * s))) @ Matrix.Rotation(ang, 4, "Z"))
            merge_bm(ruins, l)
    # towers
    for t in range(r.randint(1, 2)):
        th = r.uniform(38, 60) * s
        tr = r.uniform(4.5, 6.5) * s
        tw = nt.lathe([(0, 0), (tr * 1.25, 0), (tr * 1.25, th * 0.1), (tr, th * 0.12), (tr * 0.92, th), (tr * 1.15, th), (tr * 1.15, th * 1.06), (0, th * 1.06)], 8)
        nt.cut(tw, (0, 0, th * r.uniform(0.75, 0.95)), (r.uniform(-0.7, 0.7), r.uniform(-0.7, 0.7), 1))
        a = r.uniform(0, TAU)
        xform(tw, T((R * r.uniform(0.15, 0.4) * (1 if t == 0 else -1), -R * r.uniform(0.05, 0.25), 0)))
        merge_bm(ruins, tw)
    # arch (vertical semicircle on two piers)
    span = r.uniform(26, 34) * s
    ar = nt.ring_arc(span / 2, 3.5 * s, 3.5 * s, 0, math.pi, 10)
    xform(ar, T((0, 0, 0), (math.pi / 2, 0, 0)))
    hp = r.uniform(10, 14) * s
    for sx_ in (-1, 1):
        p = nt.block(r, (3.5 * s, 3.5 * s, hp), chips=0, bevel_w=0.0, pts_per_face=0)
        xform(p, Matrix.Translation(V((sx_ * span / 2, 0, hp / 2))))
        merge_bm(ar, p)
    xform(ar, Matrix.Translation(V((0, 0, hp))))
    nt.cut(ar, (span * 0.18, 0, hp + span * 0.42), (0.7, 0, 1)) if r.random() < 0.6 else None
    xform(ar, T((R * r.uniform(-0.1, 0.25), R * r.uniform(-0.35, -0.2), 0), (0, 0, r.uniform(-0.5, 0.5))))
    merge_bm(ruins, ar)
    k.add(ruins, "M_Stone", smooth=None)
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.3, ground_ao=False, ao_dist=12.0)
    # waterfall sockets on the rim (front-ish side)
    for i in range(sockets):
        a = -math.pi / 2 + (i - (sockets - 1) / 2) * 0.9 + r.uniform(-0.2, 0.2)
        aa.add_empty(f"SOCKET_waterfall_{i}", (math.cos(a) * R * 0.92, math.sin(a) * R * 0.62, -1.0), parent=ob, kind="waterfall")
    return ob


DI = [distant_isle("DistantIsle_A", 100, 160, 2), distant_isle("DistantIsle_B", 101, 125, 1), distant_isle("DistantIsle_C", 102, 195, 2)]
for o in DI:
    add(o, "distantIsle", collider=None, blocks=False, tags=["background", "lod"])


# ============================================================================================ vines / roots
def vine(name, seed, width, length, strands):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = bmesh.new()
    for s in range(strands):
        x = (s / max(1, strands - 1) - 0.5) * width + r.uniform(-0.1, 0.1)
        L = length * r.uniform(0.45, 1.0)
        # path: drapes over a wall lip (starts behind on top, rolls over the front edge, hangs down the -Y face)
        path = [V((x, 0.35, 0.04)), V((x, 0.05, 0.06)), V((x, -0.06, -0.08))]
        nseg = max(4, int(L / 0.3))
        ph = r.uniform(0, TAU)
        for i in range(1, nseg + 1):
            t = i / nseg
            path.append(V((x + math.sin(ph + t * 5) * 0.12 * t, -0.07 - 0.03 * math.sin(t * 7 + ph), -0.08 - L * t)))
        stem = nt.tube(path, [0.022 * (1 - 0.6 * i / len(path)) for i in range(len(path))], sides=3)
        merge_bm(bm, stem)
        # leaves along the stem
        for i in range(len(path) - 1):
            for j in range(3 if i > 1 else 2):
                t = r.random()
                p = path[i].lerp(path[i + 1], t)
                if p.z < -L * 0.95 - 0.08:
                    continue
                sz = r.uniform(0.09, 0.17) * (1.0 - 0.35 * (-p.z / (length + 0.1)))
                side = r.choice((-1, 1))
                ang = r.uniform(0, TAU)
                d = V((math.cos(ang), 0, math.sin(ang)))
                n = V((d.z * side * 0.3, -1, 0)).normalized()
                tip = p + V((side * sz * 1.1 + r.uniform(-0.03, 0.03), r.uniform(-0.12, 0.0), -sz * 0.4 + r.uniform(-0.05, 0.05)))
                mid = p.lerp(tip, 0.5)
                perp = (tip - p).cross(n).normalized() * sz * 0.42
                v = [bm.verts.new(p), bm.verts.new(mid + perp + V((0, -0.02, 0))), bm.verts.new(tip), bm.verts.new(mid - perp + V((0, -0.02, 0)))]
                f = bm.faces.new(v)
                f.material_index = 0
    k.add(bm, "M_Leaf")
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.0, ground_ao=False, ao_dist=0.4)
    return ob


VN = [vine("Vine_A", 110, 1.6, 2.8, 9), vine("Vine_B", 111, 2.4, 4.0, 12)]
for o in VN:
    add(o, "vine", collider=None, blocks=False, tags=["foliage", "hanging", "doubleSided"])


def roots(name, seed):
    r = random.Random(seed)
    k = nt.Kit(name)
    bm = bmesh.new()
    # 절벽 윗면에서 절단면이 보이지 않도록 땅속에서 시작해 비탈의 바깥쪽으로 휘어진다.
    for i in range(4):
        x = r.uniform(-1.25, 1.25)
        L, n = r.uniform(1.65, 4.2), 13
        path = [V((x + 0.24, 0.56, -0.51)), V((x + 0.1, 0.18, -0.32)), V((x, -0.47, -0.20))]
        cx, cy = x, -0.66
        for j in range(1, n + 1):
            cx += r.uniform(-0.13, 0.13); cy += r.uniform(-0.11, 0.024)
            path.append(V((cx, cy - 0.28 * math.sin(j/n * math.pi), -0.17 - L * j / n)))
        rad0 = r.uniform(0.073, 0.14)
        sizes = [rad0 * (1 - j / (len(path)-1)) ** 1.15 + 0.005 for j in range(len(path))]
        merge_bm(bm, nt.tube(path, sizes, sides=8))
        for branch in (3, r.randint(6,10)):
            start = path[branch]
            side = r.choice((-1, 1))
            shoot = [start + V((side * t * 0.12, -0.056*t, -0.036*t*t)) for t in range(6)]
            merge_bm(bm, nt.tube(shoot, [sizes[branch]*0.6*(1-j/5)+0.004 for j in range(6)], sides=5))
    k.add(bm, "M_Wood", smooth=60)
    ob = k.build()
    nt.finalize(ob, seed=seed, moss=0.5, ground_ao=False, ao_dist=0.5)
    return ob


add(roots("Roots_A", 120), "vine", collider=None, blocks=False, tags=["hanging", "roots"])

print(f"AA_BUILD_TIME {time.time() - t0:.1f}s")

# ============================================================================================ export
roots_objs = [m[0] for m in MODULES]
for o in roots_objs:
    o.location = (0, 0, 0)
entries = [nt.manifest_entry(o, **kw) for (o, kw) in MODULES]
aa.export_glb("env_nature.glb", roots_objs)
nt.fix_glb_names("env_nature.glb")
nt.write_manifest("env_nature.glb", entries)
print("AA_TRIS_TOTAL", sum(e["tris"] for e in entries))

# ============================================================================================ previews
if "--no-preview" not in ARGS:
    # preview-only: tame emission so facets stay readable under AgX (the game uses its own crystal shader)
    for mname, st in (("M_Crystal", 0.7), ("M_CrystalCore", 3.0), ("M_Rune", 2.0)):
        m = bpy.data.materials.get(mname)
        if m:
            next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value = st
    def by(prefix):
        return [o for o in roots_objs if o.name.startswith(prefix)]

    def row(objs, gap=0.6, y=0.0):
        widths = [o.dimensions.x for o in objs]
        total = sum(widths) + gap * (len(objs) - 1)
        x = -total / 2
        out = []
        for o, w in zip(objs, widths):
            out.append((o, V((x + w / 2, y, 0)), 0))
            x += w + gap
        return out

    def hide_others(keep):
        for o in roots_objs:
            hid = o not in keep
            o.hide_render = hid
            for c in o.children_recursive:
                c.hide_render = hid

    def beauty(name, objs, gap, dist, tz, pitch=22, yaw=14, ground=True, lift=False):
        hide_others(objs)
        layout = row(objs, gap)
        total = sum(o.dimensions.x for o in objs) + gap * (len(objs) - 1)
        dist = max(dist, total * 1.25)
        if lift:
            layout = [(o, l + V((0, 0, -nt.bbox(o)[0].z)), rz) for (o, l, rz) in layout]
        sv = nt.place(layout)
        p = nt.render(name, target=(0, 0, tz), distance=dist, yaw=yaw, pitch=pitch, ground=ground)
        nt.restore(sv)
        return p

    beauty("nature_boulders", B + RB, 0.8, 19, 0.7)
    beauty("nature_crystals", CS + CM + CL, 0.5, 22, 1.8)
    beauty("nature_cliffs", by("CliffChunk"), 0.6, 40, -2.5, pitch=8, yaw=20, ground=False)
    beauty("nature_floatrocks", FR + by("CrystalFloat"), 0.8, 17, 1.2, pitch=18, ground=False)
    beauty("nature_islands", IU, 4, 150, -12, pitch=-10, ground=False)
    beauty("nature_distant", DI, 15, 520, -10, pitch=8, ground=False)
    beauty("nature_vines", VN + by("Roots_A"), 0.5, 7, -1.8, pitch=5, yaw=10, ground=False)

    # gameplay-camera vignette: island edge with cliffs hanging below, crystals, boulders, rubble, player for scale
    hide_others(roots_objs)
    for o in roots_objs:
        o.hide_render = True
    scene = []
    edge_y = 9.0
    xs = -15.0
    for i, c in enumerate(by("CliffChunk")):
        w = c.dimensions.x
        scene.append((c, V((xs + w / 2, edge_y + c.dimensions.y / 2 - 0.4, 0)), 180))
        xs += w - 0.9
    picks = [(B[0], (-6, 3, 0), 20), (B[1], (-4.4, 4.6, 0), 80), (B[3], (5.5, -1.5, 0), 0), (CM[0], (-8, 6, 0), 0),
             (CS[1], (4, 6.5, 0), 40), (CS[0], (-2, 7.5, 0), 0), (CL[0], (9, 7.5, 0), 10), (RB[0], (2, 4, 0), 30),
             (CM[2], (-11, 1, 0), 70), (B[2], (11, 3, 0), 0), (FR[2], (-4, 17, -1.5), 25), (FR[1], (7, 16, -3.0), 60),
             (FR[4], (2, 22, -4.0), 10), (FR[3], (-9, 21, -2.5), 40), (by("CrystalFloat_A")[0], (-1, 15, 0.5), 0), (IU[0], (6, 52, -9), 0),
             (DI[0], (-60, 420, -120), 0)]
    for (o, l, rz) in picks:
        scene.append((o, V(l), rz))
    objs_on = [s[0] for s in scene]
    for o in objs_on:
        o.hide_render = False
    sv = nt.place(scene)

    def ground_fx():
        nt.ground_slab(-40, 40, -40, edge_y + 0.3, 0.0)
        nt.player_proxy((0, 0, 0))

    nt.render("nature_gameplay", target=(0, 6, 0.0), distance=25, yaw=0, pitch=42, ground=False, lens=50,
              extra_ground=ground_fx, res=(1600, 900))
    nt.render("nature_edge_view", target=(0, 10, -2.0), distance=30, yaw=160, pitch=-6, ground=False, lens=40,
              extra_ground=ground_fx, res=(1600, 900))
    nt.restore(sv)
    for o in roots_objs:
        o.hide_render = False
        for c in o.children_recursive:
            c.hide_render = False

    def info(o):
        return f"{o.name}  {nt.tris(o)}t  {max(o.dimensions):.1f}m"

    nt.contact_sheet("env_nature_sheet", roots_objs, cols=9, info=info)
print(f"AA_DONE {time.time() - t0:.1f}s")
