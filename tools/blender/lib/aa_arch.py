"""ARCANE ASCENSION — architecture helpers (cut stone, lathes, masonry, fractures, runes, cloth).

Everything works on *parts*: small standalone bmeshes whose face.material_index already points into the
module's material list (Kit.mats).  Parts are cut (booleans) individually, then merged into one mesh object
by Kit.finalize(), which also marks sharp edges by angle, applies aa.displace_noise, bakes aa.compute_masks
and biases moss towards low surfaces.
"""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise
import aa_common as aa

UP = Vector((0, 0, 1))


# ----------------------------------------------------------------------------------------------- kit / module

class Kit:
    """Collects parts for one module."""

    def __init__(self, name, seed=0):
        self.name = name
        self.mats = []
        self.parts = []
        self.rng = random.Random(seed)
        self.seed = seed

    def mi(self, mat_name):
        if mat_name not in self.mats:
            self.mats.append(mat_name)
        return self.mats.index(mat_name)

    def add(self, bm):
        if bm is not None:
            self.parts.append(bm)
        return bm

    def cut(self, cutter, frac_mat="M_Stone", only=None):
        """Boolean-difference a cutter bmesh from every overlapping part (or from `only` parts). Frees the cutter."""
        fm = self.mi(frac_mat)
        targets = self.parts if only is None else only
        new = boolean_parts(targets, cutter, len(self.mats), fm)
        if only is None:
            self.parts = new
        else:
            keep = [p for p in self.parts if p not in only]
            self.parts = keep + new
        return new

    def bbox(self):
        lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
        for p in self.parts:
            a, b = bbox(p)
            lo = Vector((min(lo[i], a[i]) for i in range(3))); hi = Vector((max(hi[i], b[i]) for i in range(3)))
        return lo, hi

    def recenter(self):
        """Move all parts so the XY bbox centre sits on the origin (ground centre convention). Returns the offset."""
        lo, hi = self.bbox()
        off = Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, 0))
        for p in self.parts:
            xform(p, Matrix.Translation(off))
        return off

    def transform(self, M, parts=None):
        for p in (parts or self.parts):
            xform(p, M)

    def finalize(self, smooth_angle=40.0, disp=0.012, moss=0.5, ao_samples=20, moss_height=None, uv=False):
        bm = bmesh.new()
        if uv:
            bm.loops.layers.uv.new("UVMap")
        for p in self.parts:
            bm_merge(bm, p)
            p.free()
        self.parts = []
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
        mark_sharp(bm, smooth_angle)
        ob = aa.obj_from_bmesh(bm, self.name, material=None)
        for m in self.mats:
            ob.data.materials.append(aa.mat(m))
        if disp:
            aa.displace_noise(ob, strength=disp, scale=1.3, octaves=3, seed=self.seed * 0.37)
        aa.compute_masks(ob, ao_samples=ao_samples, ao_dist=2.5, moss=moss, seed=self.seed * 0.11)
        moss_bias(ob, moss_height)
        return ob


# ----------------------------------------------------------------------------------------------- bmesh basics

def bm_merge(dst, src):
    uv_s = src.loops.layers.uv.active
    uv_d = dst.loops.layers.uv.active
    vmap = {}
    for v in src.verts:
        vmap[v] = dst.verts.new(v.co)
    for f in src.faces:
        try:
            nf = dst.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            continue
        nf.material_index = f.material_index
        nf.smooth = True
        if uv_s is not None and uv_d is not None:
            for ls, ld in zip(f.loops, nf.loops):
                ld[uv_d].uv = ls[uv_s].uv


def mark_sharp(bm, angle_deg):
    lim = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    for e in bm.edges:
        if len(e.link_faces) != 2:
            e.smooth = False
            continue
        try:
            a = e.calc_face_angle()
        except ValueError:
            a = math.pi
        e.smooth = a < lim


def bbox(bm):
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    if not xs:
        return (Vector((0, 0, 0)), Vector((0, 0, 0)))
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def bbox_overlap(a, b, pad=0.01):
    return all(a[0][i] - pad <= b[1][i] and b[0][i] - pad <= a[1][i] for i in range(3))


def set_mi(bm, mi):
    for f in bm.faces:
        f.material_index = mi
    return bm


def mi_by_normal(bm, mi_top, thresh=0.7):
    bm.normal_update()
    for f in bm.faces:
        if f.normal.z > thresh:
            f.material_index = mi_top
    return bm


def xform(bm, M):
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts[:])
    return bm


def rot_matrix(rx=0.0, ry=0.0, rz=0.0):
    return (Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X"))


def place(bm, loc=(0, 0, 0), rot=(0, 0, 0)):
    return xform(bm, Matrix.Translation(Vector(loc)) @ rot_matrix(*rot))


def bm_box(sx, sy, sz, center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    c = Vector(center)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz)) + c
    return bm


def bm_hexa(c):
    """Hexahedron from 8 corners: c[0..3] one quad loop, c[4..7] the matching opposite loop."""
    bm = bmesh.new()
    vs = [bm.verts.new(Vector(p)) for p in c]
    for idx in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        bm.faces.new([vs[i] for i in idx])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def bm_prism(poly2d, y0, y1):
    """Extrude a 2-D polygon in the XZ plane (list of (x, z)) along Y from y0 to y1. Closed manifold."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in poly2d]
    b = [bm.verts.new((x, y1, z)) for x, z in poly2d]
    n = len(poly2d)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([a[i], b[i], b[j], a[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def bm_lathe(profile, segs, flutes=0, flute_depth=0.0, cap_bottom=True, cap_top=True, phase=0.0, axis="Z"):
    """Surface of revolution. profile = [(r, z) or (r, z, fluted)], bottom→top. Flutes are concave scallops."""
    bm = bmesh.new()
    spf = max(1, segs // flutes) if flutes else 1
    rings = []
    for p in profile:
        r, z = p[0], p[1]
        fl = p[2] if len(p) > 2 else True
        ring = []
        if r <= 1e-6:
            ring = [bm.verts.new((0, 0, z))]
        else:
            for j in range(segs):
                a = 2 * math.pi * j / segs + phase
                rr = r
                if flutes and fl:
                    t = (j % spf) / spf
                    rr = r - flute_depth * (math.sin(math.pi * t) ** 0.7)
                ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
        rings.append(ring)
    for r0, r1 in zip(rings[:-1], rings[1:]):
        if len(r0) == 1 and len(r1) == 1:
            continue
        if len(r0) == 1:
            for j in range(segs):
                bm.faces.new([r0[0], r1[j], r1[(j + 1) % segs]])
        elif len(r1) == 1:
            for j in range(segs):
                bm.faces.new([r0[j], r1[0], r0[(j + 1) % segs]][::-1])
        else:
            for j in range(segs):
                k = (j + 1) % segs
                bm.faces.new([r0[j], r0[k], r1[k], r1[j]])
    if cap_bottom and len(rings[0]) > 1:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 1:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if axis == "X":
        xform(bm, Matrix.Rotation(math.pi / 2, 4, "Y"))
    elif axis == "Y":
        xform(bm, Matrix.Rotation(-math.pi / 2, 4, "X"))
    return bm


# ----------------------------------------------------------------------------------------------- stone finishing

def chip_corners(bm, rng, n, depth):
    """Planar chips: slice random corners off (bisect + fill). Crisp, readable 'hand-cut / damaged' facets."""
    for _ in range(n):
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        cands = [v for v in bm.verts if len(v.link_faces) >= 3]
        if not cands:
            return
        v = rng.choice(cands)
        nrm = Vector((0, 0, 0))
        for f in v.link_faces:
            nrm += f.normal
        if nrm.length < 1e-6:
            continue
        nrm.normalize()
        jit = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * 0.45
        pn = (nrm + jit).normalized()
        d = depth * rng.uniform(0.55, 1.0)
        co = v.co - pn * d
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        try:
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=pn, clear_outer=True, dist=1e-5)
        except Exception:
            continue
        bnd = [e for e in bm.edges if e.is_boundary]
        if bnd:
            try:
                r = bmesh.ops.contextual_create(bm, geom=bnd)
                mi = v.link_faces[0].material_index if v.is_valid and v.link_faces else None
                for f in r.get("faces", []):
                    if mi is not None:
                        f.material_index = mi
            except Exception:
                bmesh.ops.holes_fill(bm, edges=bnd, sides=0)
    # fill any remaining holes and make face material consistent with the majority
    bnd = [e for e in bm.edges if e.is_boundary]
    if bnd:
        bmesh.ops.holes_fill(bm, edges=bnd, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def bevel_all(bm, width, segs=2, profile=0.5):
    if width <= 0:
        return bm
    bmesh.ops.bevel(bm, geom=bm.verts[:] + bm.edges[:], offset=width, offset_type="OFFSET", segments=segs,
                    profile=profile, affect="EDGES", clamp_overlap=True)
    return bm


def bevel_sharp(bm, width, segs=2, angle_deg=50.0, profile=0.5):
    bm.normal_update()
    lim = math.radians(angle_deg)
    edges = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            try:
                if e.calc_face_angle() > lim:
                    edges.append(e)
            except ValueError:
                pass
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=segs, profile=profile,
                        affect="EDGES", clamp_overlap=True)
    return bm


_NO = (Vector((0.0, 0.0, 0.0)), Vector((31.4, 17.2, 5.9)), Vector((-12.7, 44.1, 23.3)))


def _nvec(p):
    """Deterministic vector noise. (mathutils.noise.noise_vector depends on the global random seed in Blender 5.x,
    so it changes between processes; scalar noise.noise does not.)"""
    return Vector((noise.noise(p + _NO[0]), noise.noise(p + _NO[1]), noise.noise(p + _NO[2])))


def warp(bm, amp=0.02, scale=1.0, seed=0.0):
    """World-position vector noise — coincident vertices of different parts move together (no cracks)."""
    if amp <= 0:
        return bm
    off = Vector((seed * 3.17, seed * 1.71, seed * 2.33))
    for v in bm.verts:
        p = v.co * scale + off
        d = _nvec(p) + _nvec(p * 2.3 + Vector((5.2, 1.3, 7.7))) * 0.45
        v.co += d * amp
    return bm


def micro_chip(bm, rng, amount=0.012, prob=0.3):
    """Shared helper from aa_common: random inward pushes on hard-edge verts."""
    bm.normal_update()
    aa.chip_edges(bm, amount=amount, prob=prob, rng=rng)
    return bm


def stone(size, loc, rng, mi, rot=(0, 0, 0), top_mi=None, chips=(1, 3), chip_depth=0.14, bev=0.045, segs=2,
          warp_amp=0.022, warp_scale=0.9, taper=0.0, corners=None, micro=True):
    """A finished cut-stone block: planar chips → 2-segment bevel → micro chips → placement → world warp."""
    if corners is not None:
        bm = bm_hexa(corners)
        mind = min((Vector(corners[0]) - Vector(corners[1])).length, (Vector(corners[0]) - Vector(corners[4])).length,
                   (Vector(corners[1]) - Vector(corners[2])).length)
    else:
        bm = bm_box(*size)
        mind = min(size)
        if taper:
            for v in bm.verts:
                if v.co.z > 0:
                    v.co.x *= (1 - taper); v.co.y *= (1 - taper)
    set_mi(bm, mi)
    n = rng.randint(*chips) if chips else 0
    if n:
        chip_corners(bm, rng, n, min(chip_depth, mind * 0.32))
    bevel_all(bm, min(bev, mind * 0.2), segs)
    if micro:
        micro_chip(bm, rng, amount=min(0.014, mind * 0.04), prob=0.25)
    place(bm, loc, rot)
    warp(bm, warp_amp, warp_scale, seed=rng.random() * 10)
    if top_mi is not None:
        mi_by_normal(bm, top_mi)
    return bm


def rubble(kit, rng, center, radius, count, size=(0.25, 0.7), mi=None, flat=False):
    """Scatter of small broken chunks around a point (ground contact z≈0)."""
    mi = kit.mi("M_Stone") if mi is None else mi
    out = []
    for i in range(count):
        a = rng.uniform(0, 2 * math.pi); r = radius * math.sqrt(rng.random())
        s = rng.uniform(*size)
        sx, sy, sz = s * rng.uniform(0.8, 1.4), s * rng.uniform(0.7, 1.2), s * rng.uniform(0.45, 0.85) * (0.6 if flat else 1)
        loc = (center[0] + math.cos(a) * r, center[1] + math.sin(a) * r, sz * 0.42)
        b = stone((sx, sy, sz), loc, rng, mi, rot=(rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(0, 6.28)),
                  chips=(2, 4), chip_depth=s * 0.35, bev=0.03, warp_amp=0.03, warp_scale=2.0)
        out.append(kit.add(b))
    return out


# ----------------------------------------------------------------------------------------------- booleans

_BOOLMATS = []


def _bool_mats(n):
    while len(_BOOLMATS) < n:
        _BOOLMATS.append(bpy.data.materials.new(f"_aabool{len(_BOOLMATS)}"))
    return _BOOLMATS[:n]


def _tmp_obj(bm, name, nmats):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    for m in _bool_mats(nmats):
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _free_obj(ob):
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)


SOLVER = "EXACT"


def boolean_parts(parts, cutter, n_mats, frac_mi, op="DIFFERENCE"):
    """Apply a boolean to each part that overlaps the cutter. Cutter faces → frac_mi. Returns the new part list."""
    for f in cutter.faces:
        f.material_index = n_mats
    cbb = bbox(cutter)
    cob = _tmp_obj(cutter, "_aacut", n_mats + 1)
    cutter.free()
    out = []
    for p in parts:
        if not bbox_overlap(bbox(p), cbb):
            out.append(p)
            continue
        ob = _tmp_obj(p, "_aapart", n_mats + 1)
        md = ob.modifiers.new("b", "BOOLEAN")
        md.object = cob
        md.operation = op
        md.solver = SOLVER
        if hasattr(md, "material_mode"):
            md.material_mode = "TRANSFER"
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        nb = bmesh.new()
        nb.from_mesh(me)
        ev.to_mesh_clear()
        _free_obj(ob)
        p.free()
        for f in nb.faces:
            if f.material_index >= n_mats:
                f.material_index = frac_mi
        if len(nb.faces):
            out.append(nb)
        else:
            nb.free()
    _free_obj(cob)
    return out


def fracture_cutter(center, size_xy, z, amp=0.35, seed=0.0, res=9, up=40.0, tilt=(0.0, 0.0), freq=1.6, rot=None):
    """Closed solid whose *bottom* is a jagged noisy surface at height z (local +Z = removed side).
    rot: optional (rx, ry, rz) applied around `center` (for vertical breaks)."""
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=res, y_segments=res, size=0.5)
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.9))
    for v in bm.verts:
        lx, ly = v.co.x * size_xy[0], v.co.y * size_xy[1]
        p = Vector((lx, ly, 0)) * freq + off
        n1 = noise.noise(p)
        n2 = noise.noise(p * 2.7 + Vector((3.1, 7.2, 1.1)))
        h = amp * (0.75 * n1 + 0.45 * math.copysign(abs(n2) ** 0.6, n2)) + tilt[0] * lx + tilt[1] * ly
        v.co = Vector((lx, ly, z - center[2] + h))
    r = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
    nv = [g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)]
    for v in nv:
        v.co.z += up
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    M = Matrix.Translation(Vector(center))
    if rot:
        M = M @ rot_matrix(*rot)
    xform(bm, M)
    return bm


def chunk_cutter(center, radius, seed=0.0, squash=(1, 1, 1), rough=0.35):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    off = Vector((seed * 2.3, seed * 5.9, seed * 1.3))
    for v in bm.verts:
        d = v.co.normalized()
        k = 1.0 + rough * noise.noise(d * 1.7 + off) + rough * 0.5 * noise.noise(d * 4.1 + off)
        v.co = Vector((d.x * squash[0], d.y * squash[1], d.z * squash[2])) * radius * k
    xform(bm, Matrix.Translation(Vector(center)))
    return bm


def crack_cutter(points, normals, width=0.05, depth=0.14, lift=0.12):
    """Triangular tube along a surface path → V-groove crack when subtracted."""
    bm = bmesh.new()
    n = len(points)
    tris = []
    for i in range(n):
        p = Vector(points[i]); nm = Vector(normals[i]).normalized()
        t = (Vector(points[min(i + 1, n - 1)]) - Vector(points[max(i - 1, 0)])).normalized()
        s = t.cross(nm).normalized()
        k = i / (n - 1)
        w = width * (0.25 + 0.75 * math.sin(math.pi * k) ** 0.6)
        dp = depth * (0.3 + 0.7 * math.sin(math.pi * k) ** 0.5)
        a = bm.verts.new(p + nm * lift + s * w)
        b = bm.verts.new(p + nm * lift - s * w)
        c = bm.verts.new(p - nm * dp)
        tris.append((a, b, c))
    for (a0, b0, c0), (a1, b1, c1) in zip(tris[:-1], tris[1:]):
        bm.faces.new([a0, a1, b1, b0]); bm.faces.new([b0, b1, c1, c0]); bm.faces.new([c0, c1, a1, a0])
    bm.faces.new(list(tris[0])); bm.faces.new(list(reversed(tris[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def cylinder_crack_path(rng, radius, z_top, z_bot, theta0, steps=9):
    pts, nrms = [], []
    th = theta0
    for i in range(steps):
        z = z_top + (z_bot - z_top) * i / (steps - 1)
        th += rng.uniform(-0.22, 0.22)
        d = Vector((math.cos(th), math.sin(th), 0))
        pts.append(d * radius + Vector((0, 0, z)))
        nrms.append(d)
    return pts, nrms


# ----------------------------------------------------------------------------------------------- runes

def rune_segments(rng):
    """Original angular glyph from a small grammar: stem + 1–3 branches (+ optional crossbar / tick)."""
    segs = [(0.0, -0.5, 0.0, 0.5)]
    ys = rng.sample([0.4, 0.15, -0.1, -0.35], rng.randint(1, 3))
    for y in ys:
        side = rng.choice((-1, 1))
        dy = rng.choice((0.22, -0.22, 0.0))
        segs.append((0.0, y, side * 0.36, y + dy))
        if rng.random() < 0.35:
            segs.append((side * 0.36, y + dy, side * 0.36, y + dy - 0.25))
    if rng.random() < 0.4:
        segs.append((-0.3, -0.45, 0.3, -0.45))
    return segs


def glyph(kit, mi, origin, right, up, size, rng, stroke=0.07, thick=0.03, segs=None):
    """Add rune strokes as thin boxes lying on a plane (origin, right, up). Normal = right × up."""
    right = Vector(right).normalized(); up = Vector(up).normalized(); nrm = right.cross(up).normalized()
    out = []
    for x0, y0, x1, y1 in (segs or rune_segments(rng)):
        p0 = Vector(origin) + right * x0 * size + up * y0 * size
        p1 = Vector(origin) + right * x1 * size + up * y1 * size
        d = p1 - p0
        L = d.length
        if L < 1e-4:
            continue
        dx = d.normalized(); dz = nrm; dy = dz.cross(dx)
        bm = bm_box(L + stroke, stroke, thick)
        M = Matrix((
            (dx.x, dy.x, dz.x, 0), (dx.y, dy.y, dz.y, 0), (dx.z, dy.z, dz.z, 0), (0, 0, 0, 1)))
        xform(bm, Matrix.Translation((p0 + p1) * 0.5) @ M)
        set_mi(bm, mi)
        out.append(kit.add(bm))
    return out


# ----------------------------------------------------------------------------------------------- masonry

def masonry(kit, rng, x0, x1, z0, z1, thick, course=(0.55, 0.8), blen=(0.9, 1.7), keep=None, mat="M_Stone",
            top_mat=None, M=None, chips=(0, 2), bev=0.045, y_jitter=0.035, warp_amp=0.022, chip_depth=0.1):
    """Coursed ashlar wall in local XZ (thickness along Y, centred on y=0), transformed by M.
    keep(xa, xb, za, zb, course_index) -> False to skip the block (ruin profile). Returns list of (bm, (xa,xb,za,zb))."""
    mi = kit.mi(mat)
    tmi = kit.mi(top_mat) if top_mat else None
    M = M or Matrix.Identity(4)
    blocks = []
    z = z0
    ci = 0
    while z < z1 - 0.12:
        h = rng.uniform(*course)
        if z1 - (z + h) < course[0] * 0.6:
            h = z1 - z
        x = x0
        first = True
        while x < x1 - 0.05:
            L = rng.uniform(*blen)
            if first:
                L *= rng.uniform(0.35, 1.0) if ci % 2 else 1.0
                first = False
            if x1 - (x + L) < blen[0] * 0.45:
                L = x1 - x
            xa, xb, za, zb = x, min(x + L, x1), z, z + h
            x += L
            if keep and not keep(xa, xb, za, zb, ci):
                continue
            g = 0.006
            loc = M @ Vector(((xa + xb) / 2, rng.uniform(-y_jitter, y_jitter), (za + zb) / 2))
            rz = rng.uniform(-0.012, 0.012)
            R = M.to_3x3().to_euler()
            bm = stone((xb - xa - g, thick * rng.uniform(0.96, 1.0), h - g), (0, 0, 0), rng, mi,
                       chips=chips, chip_depth=chip_depth, bev=bev, warp_amp=0, top_mi=None)
            xform(bm, Matrix.Translation(loc) @ rot_matrix(R.x, R.y, R.z + rz))
            warp(bm, warp_amp, 0.9, seed=rng.random() * 10)
            if tmi is not None:
                mi_by_normal(bm, tmi)
            kit.add(bm)
            blocks.append((bm, (xa, xb, za, zb)))
        z += h
        ci += 1
    return blocks


def ruin_profile(rng, x0, x1, base, top, n=5, drop=0.6):
    """Piecewise broken top-height function h(x) for ruined masonry."""
    xs = [x0 + (x1 - x0) * i / n for i in range(n + 1)]
    hs = [rng.uniform(base, top) for _ in xs]

    def h(x):
        t = (x - x0) / (x1 - x0) * n
        i = max(0, min(n - 1, int(t)))
        f = t - i
        return hs[i] * (1 - f) + hs[i + 1] * f
    return h


def arch_ring(kit, rng, cx, cz, r_in, r_out, depth, count, mat="M_Stone", a0=0.0, a1=math.pi, key_extra=0.25,
              key_proud=0.1, skip=None, M=None, bev=0.04):
    """Voussoir ring in the XZ plane (depth along Y). Middle stone = keystone (taller + proud). Returns dict idx->bm."""
    mi = kit.mi(mat)
    M = M or Matrix.Identity(4)
    out = {}
    key = count // 2
    for i in range(count):
        if skip and skip(i):
            continue
        g = 0.006
        t0 = a0 + (a1 - a0) * i / count + g / r_in
        t1 = a0 + (a1 - a0) * (i + 1) / count - g / r_in
        ro = r_out + (key_extra if i == key else rng.uniform(-0.03, 0.06))
        d = depth / 2 + (key_proud if i == key else 0)
        if i == key:  # keystone flares outward
            sp = (t1 - t0) * 0.18
            to0, to1 = t0 - sp, t1 + sp
        else:
            to0, to1 = t0, t1

        def P(r, t, y):
            return M @ Vector((cx + math.cos(t) * r, y, cz + math.sin(t) * r))
        c = [P(r_in, t0, -d), P(r_in, t1, -d), P(ro, to1, -d), P(ro, to0, -d),
             P(r_in, t0, d), P(r_in, t1, d), P(ro, to1, d), P(ro, to0, d)]
        bm = stone(None, (0, 0, 0), rng, mi, corners=[tuple(v) for v in c], chips=(1, 2), chip_depth=0.12, bev=bev,
                   warp_amp=0.015)
        out[i] = kit.add(bm)
    return out


# ----------------------------------------------------------------------------------------------- masks / misc

def moss_bias(ob, height=None):
    """More moss on low and upward surfaces (multiplies the B channel by a height falloff)."""
    me = ob.data
    attr = me.color_attributes.get("Col")
    if attr is None:
        return
    zs = [v.co.z for v in me.vertices]
    if not zs:
        return
    z0 = min(0.0, min(zs))
    H = height or max(1.0, max(zs) - z0)
    for poly in me.polygons:
        up = max(0.0, poly.normal.z)
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            z = me.vertices[vi].co.z
            f = max(0.0, min(1.0, 1.0 - (z - z0) / H))
            c = attr.data[li].color
            b = c[2] * (0.45 + 0.8 * f) + 0.18 * f * f * up
            attr.data[li].color = (c[0], c[1], max(0.0, min(1.0, b)), c[3])


def world_bbox(objs):
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector((min(lo[i], w[i]) for i in range(3)))
            hi = Vector((max(hi[i], w[i]) for i in range(3)))
    return lo, hi
