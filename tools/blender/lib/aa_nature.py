"""ARCANE ASCENSION — procedural nature / landmark geometry helpers (Blender 5.2, headless).

Builds on aa_common (never edits it). Everything is deterministic: pass a random.Random.
Geometry vocabulary:
  * fracture hulls  — random point clouds clamped by cut planes then convex-hulled => planar fracture faces
  * blocks          — carved stone blocks with chipped corners (planar chip facets) + bevel
  * lathe / arcs    — revolved profiles (basins, daises, rings, ring segments)
  * crystals        — hexagonal prisms with asymmetric terminations, flat-shaded with bevel highlights
  * Kit             — collects parts (each with one or more named materials) and joins them into one module
"""
import bpy, bmesh, math, random, os, json
from mathutils import Vector, Matrix, Euler, Quaternion, noise
import aa_common as aa

V = Vector
TAU = math.tau


# ----------------------------------------------------------------------------------------------- basics
def rand_dir(r, zbias=0.0):
    z = max(-1.0, min(1.0, r.uniform(-1, 1) * (1 - abs(zbias)) + zbias))
    t = r.uniform(0, TAU)
    s = math.sqrt(max(0.0, 1 - z * z))
    return V((s * math.cos(t), s * math.sin(t), z))


def horiz_dir(r, zjit=0.25):
    t = r.uniform(0, TAU)
    return V((math.cos(t), math.sin(t), r.uniform(-zjit, zjit))).normalized()


def xform(bm, M):
    bmesh.ops.transform(bm, matrix=M, verts=list(bm.verts))
    return bm


def T(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """Matrix from location, euler (radians) and scale."""
    return Matrix.Translation(V(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal(V((*scale, 1.0)))


def align_z(direction):
    """Rotation matrix (4x4) that maps +Z to direction."""
    d = V(direction).normalized()
    return V((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()


def copy_bm(bm):
    me = bpy.data.meshes.new("_tmp")
    bm.to_mesh(me)
    b2 = bmesh.new(); b2.from_mesh(me)
    bpy.data.meshes.remove(me)
    return b2


def merge_bm(dst, src):
    """Append src geometry into dst (keeps face material_index). src is freed."""
    me = bpy.data.meshes.new("_tmp")
    src.to_mesh(me); src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)
    return dst


def clean(bm, dissolve_deg=2.5):
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    if dissolve_deg:
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(dissolve_deg), verts=list(bm.verts), edges=list(bm.edges), delimit=set())
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def hull(points, dissolve_deg=2.5):
    bm = bmesh.new()
    vs = [bm.verts.new(V(p)) for p in points]
    res = bmesh.ops.convex_hull(bm, input=vs, use_existing_faces=False)
    kill = [g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)]
    if kill:
        bmesh.ops.delete(bm, geom=list(set(kill)), context="VERTS")
    return clean(bm, dissolve_deg)


def bevel(bm, width, segments=1, edges=None, min_angle_deg=0.0, profile=0.5):
    es = list(edges if edges is not None else bm.edges)
    if min_angle_deg > 0:
        es = [e for e in es if e.is_manifold and len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(min_angle_deg)]
    if not es or width <= 0:
        return bm
    try:
        bmesh.ops.bevel(bm, geom=es, offset=width, offset_type="OFFSET", segments=segments, profile=profile,
                        affect="EDGES", clamp_overlap=True)
    except Exception as e:  # noqa
        print("bevel failed:", e)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def clamp_points(pts, planes):
    out = []
    for p in pts:
        p = V(p)
        for (n, d) in planes:
            s = p.dot(n) - d
            if s > 0:
                p = p - n * s
        out.append(p)
    return out


def warp_bm(bm, amp, scale, seed=0.0, octaves=2):
    """Low-frequency 3D warp (bends planar fracture faces slightly)."""
    off = V((seed * 11.3, seed * 5.7, seed * 2.9))
    for v in bm.verts:
        p = v.co * scale + off
        v.co += V((noise.noise(p), noise.noise(p + V((17.1, 3.3, 9.2))), noise.noise(p + V((4.4, 21.7, 1.9))))) * amp
    return bm


def cut(bm, co, no, fill=True, jag=0.0, r=None):
    """Bisect and remove the side the normal points to; fill the hole (optionally jagged break)."""
    co, no = V(co), V(no).normalized()
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    res = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no, clear_outer=True, clear_inner=False)
    if fill:
        bnd = [e for e in bm.edges if e.is_boundary]
        if bnd:
            f = bmesh.ops.holes_fill(bm, edges=bnd, sides=0)
            if jag > 0 and r is not None:
                for face in f.get("faces", []):
                    pk = bmesh.ops.poke(bm, faces=[face])
                    for v in pk["verts"]:
                        v.co -= no * jag * r.uniform(0.3, 1.0)
                        v.co += V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * jag * 0.5
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


# ----------------------------------------------------------------------------------------------- rocks
def fracture_rock(r, size, n=44, cuts=6, chips=8, cut_depth=(0.45, 0.8), chip_depth=(0.82, 0.94),
                  flat_top=None, flat_bottom=None, zbias=0.0, bevel_w=None, bevel_seg=1, warp=0.0, extra_planes=(), micro=0):
    """Faceted rock with planar fracture faces. size = half extents. flat_top/bottom = absolute z clamp."""
    sx, sy, sz = size
    pts = []
    for _ in range(n):
        d = rand_dir(r)
        pts.append(V((d.x * sx, d.y * sy, d.z * sz)) * r.uniform(0.8, 1.0))
    planes = list(extra_planes)
    for i in range(cuts + chips + micro):
        nrm = rand_dir(r, zbias)
        h = max(p.dot(nrm) for p in pts)
        frac = r.uniform(*cut_depth) if i < cuts else (r.uniform(*chip_depth) if i < cuts + chips else r.uniform(0.94, 0.985))
        planes.append((nrm, h * frac))
    if flat_top is not None:
        planes.append((V((0, 0, 1)), flat_top))
    if flat_bottom is not None:
        planes.append((V((0, 0, -1)), -flat_bottom))
    pts = clamp_points(pts, planes)
    bm = hull(pts)
    if warp > 0:
        warp_bm(bm, warp, 0.6 / max(sx, sy, sz), seed=r.random() * 10)
    bw = bevel_w if bevel_w is not None else min(sx, sy, sz) * 0.07
    bevel(bm, bw, bevel_seg, min_angle_deg=12)
    return bm


def prism_rock(r, hx, hy, z_top, z_bot, n=34, cuts=6, chips=6, taper=0.8, cut_depth=(0.6, 0.9), bevel_w=None,
               lean=(0.0, 0.0), zjit=0.35, warp=0.0, extra_planes=(), bevel_seg=1, micro=0, sides=None):
    """Stratum slab / cliff mass: elliptic prism z_bot..z_top (flat top & bottom), faceted vertical-ish sides.
    taper = radius multiplier at the bottom; lean = xy shift of the bottom. sides = angular polygonal column."""
    pts = []
    if sides:
        rot = r.uniform(0, TAU)
        for k in range(sides):
            a = rot + TAU * k / sides + r.uniform(-0.35, 0.35) * TAU / sides
            ra = r.uniform(0.8, 1.05)
            pts.append(V((math.cos(a) * hx * ra, math.sin(a) * hy * ra, z_top)))
            a2 = a + r.uniform(-0.3, 0.3)
            rb = r.uniform(0.75, 1.05) * taper
            pts.append(V((math.cos(a2) * hx * rb + lean[0], math.sin(a2) * hy * rb + lean[1], z_bot + r.uniform(0, 0.25) * (z_top - z_bot) * (1 - taper))))
            if r.random() < 0.6:
                t = r.uniform(0.3, 0.7); a3 = a + r.uniform(-0.2, 0.2); m = ((1 - t) + taper * t) * r.uniform(0.95, 1.1)
                pts.append(V((math.cos(a3) * hx * m + lean[0] * t, math.sin(a3) * hy * m + lean[1] * t, z_top + (z_bot - z_top) * t)))
        n = 0
    for _ in range(n):
        a = r.uniform(0, TAU)
        t = r.uniform(0, 1)
        z = z_top + (z_bot - z_top) * t
        m = (1 - t) + taper * t
        rr = r.uniform(0.82, 1.0) * m
        pts.append(V((math.cos(a) * hx * rr + lean[0] * t, math.sin(a) * hy * rr + lean[1] * t, z)))
    for k in range(10 if not sides else 0):  # make sure top & bottom rims exist
        a = TAU * k / 10 + r.uniform(-0.2, 0.2)
        pts.append(V((math.cos(a) * hx * r.uniform(0.85, 1.0), math.sin(a) * hy * r.uniform(0.85, 1.0), z_top)))
        pts.append(V((math.cos(a) * hx * taper * r.uniform(0.8, 1.0) + lean[0], math.sin(a) * hy * taper * r.uniform(0.8, 1.0) + lean[1], z_bot)))
    planes = list(extra_planes)
    for i in range(cuts + chips + micro):
        nrm = horiz_dir(r, zjit) if i < cuts + chips else rand_dir(r)
        h = max(p.dot(nrm) for p in pts)
        frac = r.uniform(*cut_depth) if i < cuts else (r.uniform(0.88, 0.96) if i < cuts + chips else r.uniform(0.95, 0.99))
        planes.append((nrm, h * frac))
    pts = clamp_points(pts, planes)
    bm = hull(pts)
    if warp > 0:
        warp_bm(bm, warp, 0.5 / max(hx, hy), seed=r.random() * 10)
    bw = bevel_w if bevel_w is not None else min(hx, hy, abs(z_top - z_bot)) * 0.08
    bevel(bm, bw, bevel_seg, min_angle_deg=12)
    return bm


def tube(path, radii, sides=5, cap=True):
    """Tapered tube along a polyline (list of Vectors) with per-point radius."""
    bm = bmesh.new()
    rings = []
    up = V((0, 0, 1))
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a)
        ring = [bm.verts.new(p + (a * math.cos(TAU * k / sides) + b * math.sin(TAU * k / sides)) * radii[i]) for k in range(sides)]
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            bm.faces.new([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]])
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def rib(rows, angle=0, center=(0, 0, 0)):
    """방사형 석조 부벽. (바깥쪽 거리, 높이, 반너비, 두께 반경) 단면을 잇는다."""
    bm = bmesh.new()
    d = V((math.cos(angle), math.sin(angle), 0))
    t = V((-d.y, d.x, 0))
    rings = []
    for r, z, w, h in rows:
        o = V(center) + d * r + V((0, 0, z))
        rings.append([bm.verts.new(o + d*(h*x) + t*(w*y)) for x, y in
                      [(-1,-.65),(-.45,-1),(.48,-.87),(1,0),(.48,.87),(-.45,1),(-1,.65)]])
    bm.faces.new(rings[0][::-1])
    for a,b in zip(rings,rings[1:]):
        for j in range(len(a)):
            bm.faces.new([a[j-1],a[j],b[j],b[j-1]])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def extrude_profile(profile, x0, x1):
    """Closed 2D profile [(y, z), ...] extruded along X from x0 to x1 (mouldings, cornices, lintels)."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for (y, z) in profile]
    b = [bm.verts.new((x1, y, z)) for (y, z) in profile]
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([a[i], a[j], b[j], b[i]])
    bm.faces.new(list(reversed(a)))
    bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def bm_bounds(bm):
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    return V((min(xs), min(ys), min(zs))), V((max(xs), max(ys), max(zs)))


def to_ground(bm, embed=0.0, center=True):
    mn, mx = bm_bounds(bm)
    off = V((-(mn.x + mx.x) / 2 if center else 0, -(mn.y + mx.y) / 2 if center else 0, -mn.z - embed))
    return xform(bm, Matrix.Translation(off))


def to_top(bm, center=True):
    mn, mx = bm_bounds(bm)
    off = V((-(mn.x + mx.x) / 2 if center else 0, -(mn.y + mx.y) / 2 if center else 0, -mx.z))
    return xform(bm, Matrix.Translation(off))


def set_mat(bm, idx):
    for f in bm.faces:
        f.material_index = idx
    return bm


def shard(r, length, width, sides=5, tip_jit=0.3, cuts=2, top_cut=True):
    """Hanging / floating sharp shard pointing to -Z, top at z=0 (embedded part)."""
    pts = []
    for k in range(sides):
        a = TAU * k / sides + r.uniform(-0.3, 0.3)
        rr = width * r.uniform(0.7, 1.0)
        pts.append(V((math.cos(a) * rr, math.sin(a) * rr, r.uniform(-0.05, 0.05) * length)))
        a2 = a + r.uniform(-0.2, 0.2)
        rr2 = rr * r.uniform(0.45, 0.7)
        pts.append(V((math.cos(a2) * rr2, math.sin(a2) * rr2, -length * r.uniform(0.45, 0.65))))
    pts.append(V((r.uniform(-1, 1) * width * tip_jit, r.uniform(-1, 1) * width * tip_jit, -length)))
    planes = []
    for _ in range(cuts):
        nrm = horiz_dir(r, 0.6)
        h = max(p.dot(nrm) for p in pts)
        planes.append((nrm, h * r.uniform(0.6, 0.85)))
    bm = hull(clamp_points(pts, planes))
    bevel(bm, width * 0.06, 1, min_angle_deg=15)
    return bm


def block(r, size, chips=5, chip_amt=(0.1, 0.25), bevel_w=0.03, broken=None, pts_per_face=2):
    """Carved stone block centred at origin. size = full extents. Chipped corners = planar facets.
    broken: None or dict(n=normal, depth=0..1 fraction of half-extent along n removed)."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    pts = [V((sx * hx, sy * hy, sz * hz)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    # extra points on edges so chips cut cleanly
    for _ in range(pts_per_face * 6):
        ax = r.randrange(3)
        p = [r.uniform(-1, 1) * hx, r.uniform(-1, 1) * hy, r.uniform(-1, 1) * hz]
        p[ax] = math.copysign((hx, hy, hz)[ax], r.uniform(-1, 1))
        pts.append(V(p))
    planes = []
    m = min(hx, hy, hz)
    for _ in range(chips):
        c = V((r.choice((-1, 1)) * hx, r.choice((-1, 1)) * hy, r.choice((-1, 1)) * hz))
        nrm = V((c.x / hx + r.uniform(-0.5, 0.5), c.y / hy + r.uniform(-0.5, 0.5), c.z / hz + r.uniform(-0.5, 0.5))).normalized()
        d = c.dot(nrm) - m * r.uniform(*chip_amt) * 2
        planes.append((nrm, d))
    if broken:
        nrm = V(broken["n"]).normalized()
        h = max(p.dot(nrm) for p in pts)
        planes.append((nrm, h * (1 - broken.get("depth", 0.3))))
    bm = hull(clamp_points(pts, planes))
    bevel(bm, bevel_w, 1, min_angle_deg=20)
    if bevel_w > 0:
        aa.chip_edges(bm, amount=bevel_w * 0.5, prob=0.25, rng=r)
    return bm


# ----------------------------------------------------------------------------------------------- lathe / arcs
def lathe(profile, seg, a0=0.0, a1=TAU, closed_profile=False, caps=True, rmod=None, zmod=None):
    """Revolve [(r, z), ...] around +Z. rmod(a, i) -> radius multiplier, zmod(a, i) -> z offset."""
    full = abs((a1 - a0) - TAU) < 1e-6
    nring = seg if full else seg + 1
    bm = bmesh.new()
    rings = []
    for k in range(nring):
        a = a0 + (a1 - a0) * k / seg
        ring = []
        for i, (pr, pz) in enumerate(profile):
            m = rmod(a, i) if rmod else 1.0
            dz = zmod(a, i) if zmod else 0.0
            ring.append(bm.verts.new((pr * m * math.cos(a), pr * m * math.sin(a), pz + dz)))
        rings.append(ring)
    npf = len(profile)
    pairs = [(k, (k + 1) % nring) for k in range(nring if full else nring - 1)]
    segs = range(npf if closed_profile else npf - 1)
    for (k0, k1) in pairs:
        for i in segs:
            j = (i + 1) % npf
            quad = [rings[k0][i], rings[k0][j], rings[k1][j], rings[k1][i]]
            if len({v.co.to_tuple(5) for v in quad}) < 3:
                continue
            try:
                bm.faces.new(quad)
            except ValueError:
                pass
    if caps and not full and closed_profile:
        for ring in (rings[0], rings[-1]):
            try:
                bm.faces.new(ring)
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=list(bm.edges))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def rect_profile(r0, r1, z0, z1, ch=0.0):
    """Closed chamfered rectangle profile in (r, z), counter-clockwise."""
    if ch <= 0:
        return [(r0, z0), (r1, z0), (r1, z1), (r0, z1)]
    return [(r0 + ch, z0), (r1 - ch, z0), (r1, z0 + ch), (r1, z1 - ch), (r1 - ch, z1), (r0 + ch, z1), (r0, z1 - ch), (r0, z0 + ch)]


def ring_arc(R, width, depth, a0, a1, seg, ch=0.0, center_z=0.0):
    """Ring (or arc) of rectangular section around +Z: radial width, axial depth, centred at radius R."""
    prof = rect_profile(R - width / 2, R + width / 2, center_z - depth / 2, center_z + depth / 2, ch)
    return lathe(prof, seg, a0, a1, closed_profile=True, caps=True)


def disc_steps(steps, seg, rmod=None):
    """steps = [(radius, z_top), ...] from bottom/outer to top/inner; returns a closed stepped dais profile solid."""
    prof = [(0.0, 0.0)]
    z = 0.0
    for (rad, zt) in steps:
        prof.append((rad, z))
        prof.append((rad, zt))
        z = zt
    prof.append((0.0, z))
    return lathe(prof, seg, rmod=rmod)


# ----------------------------------------------------------------------------------------------- crystals
def crystal_prism(r, radius, length, tip=None, sides=6, irregular=0.18, taper=0.9, embed=0.25, core_tip=False,
                  double=False, bevel_frac=0.07):
    """One crystal growing along +Z from origin. Returns bmesh; faces mat index 0 = crystal, 1 = core (tips)."""
    tip = tip if tip is not None else radius * r.uniform(1.4, 2.4)
    radii = [radius * r.uniform(1 - irregular, 1 + irregular * 0.5) for _ in range(sides)]
    rot0 = r.uniform(0, TAU)
    pts = []
    z0 = -embed * radius * 2 if not double else -length * 0.5
    zs = length if not double else length * 0.5
    shoulder = []
    for k in range(sides):
        a = rot0 + TAU * k / sides
        c, s = math.cos(a), math.sin(a)
        pts.append(V((c * radii[k], s * radii[k], z0 if not double else z0 + r.uniform(0, 0.15) * tip)))
        hz = zs - r.uniform(0.0, 0.35) * tip
        p = V((c * radii[k] * taper, s * radii[k] * taper, hz))
        pts.append(p); shoulder.append(p)
    skew = V((r.uniform(-1, 1), r.uniform(-1, 1), 0)) * radius * 0.35
    large = radius >= .31
    if large and not double:
        # 결정의 끝이 한 점에 모이지 않도록 기울어진 쪼개짐면과 짧은 이차면을 만든다.
        skew *= 1.38
        for j, p in enumerate(shoulder):
            phase = rot0 + TAU * j/sides
            p.z += tip*(.17*math.sin(phase)-.09*math.cos(2*phase))
            q = p*.53 + skew*.47
            q.z = zs + tip*(.58+.29*math.sin(phase+.6))
            pts.append(q)
    apex = V((0, 0, zs + tip)) + skew
    pts.append(apex)
    if double:
        apex2 = V((0, 0, z0 - tip * r.uniform(0.6, 1.0))) - skew * 0.7
        pts.append(apex2)
    bm = hull(pts, dissolve_deg=1.0)
    for f in bm.faces:
        f.material_index = 0
    if core_tip:
        zc = max(p.z for p in shoulder) + tip * 0.15
        for f in bm.faces:
            if f.calc_center_median().z > zc:
                f.material_index = 1
    # 가는 파편은 그대로 두고 굵은 결정에만 모서리를 한 번 더 깎아 반사광이 이어지게 한다.
    bevel(bm, radius * bevel_frac * (1.42 if large else 1), 2 if large else 1, min_angle_deg=10)
    return bm


def crystal_cluster(r, height, base_r=None, n_sec=4, n_small=6, core=False, base=True, base_mat_index=2,
                    max_tilt=55, main_radius_frac=0.17):
    """Cluster growing from a rocky base. mat idx 0 crystal, 1 core, 2 rock. Height = approx total height."""
    bm = bmesh.new()
    L = height * 0.62
    R = height * main_radius_frac
    base_r = base_r or R * 2.6
    if base:
        b = fracture_rock(r, (base_r, base_r * r.uniform(0.75, 1.0), base_r * 0.45), n=36, cuts=4, chips=6,
                          flat_bottom=-base_r * 0.12, bevel_w=base_r * 0.06)
        xform(b, T((0, 0, base_r * 0.1)))
        for f in b.faces:
            f.material_index = base_mat_index
        merge_bm(bm, b)
    top = base_r * 0.35 if base else 0.0
    specs = [(R, L, r.uniform(0, 10), r.uniform(0, TAU), 0.0, core)]
    for i in range(n_sec):
        az = TAU * i / max(1, n_sec) + r.uniform(-0.5, 0.5)
        specs.append((R * r.uniform(0.45, 0.7), L * r.uniform(0.4, 0.75), r.uniform(18, 38), az, R * r.uniform(0.8, 1.4), core and r.random() < 0.4))
    for i in range(n_small):
        az = r.uniform(0, TAU)
        specs.append((R * r.uniform(0.18, 0.36), L * r.uniform(0.15, 0.38), r.uniform(30, max_tilt), az, R * r.uniform(1.2, 2.3), False))
    # 인접한 결정은 같은 결을 공유한다. 큰 결정 사이에 자란 작은 결정은 기울기가 훨씬 작다.
    if height > 1.45 and base:
        _, _, _, facing, _, _ = specs[0]
        growth = random.Random(int(10000*facing))
        for j in range(1, n_sec+1):
            rad, ln, tilt, az, off, ct = specs[j]
            if j%3 == 1:
                specs[j] = (rad*1.11, ln*1.19, tilt*.38, az, off*1.06, ct)
            elif j%3 == 2:
                specs[j] = (rad, ln*.79, min(max_tilt,tilt*1.33), az+.183, off*.94, ct)
        for j in range(3 if height>3 else 1):
            az = facing+1.94*j
            specs.append((R*growth.uniform(.24,.42), L*growth.uniform(.39,.86),
                          growth.uniform(6,16), az, R*.93, False))
        # 단면이 부서져 보이는 모암. 결정 아래에 완전히 파묻히지 않게 바깥쪽을 높인다.
        for j in range(7):
            az = j*2.4 + facing
            w = growth.uniform(.29,.61)*R
            p = fracture_rock(growth, (w,w*.7,w*.83), n=16, cuts=2, chips=2, bevel_w=.054*w)
            set_mat(p, base_mat_index)
            xform(p, T((base_r*.8*math.cos(az),base_r*.8*math.sin(az),top*.54), (.3,-.1,az)))
            merge_bm(bm,p)
    for (rad, ln, tilt, az, off, ct) in specs:
        p = crystal_prism(r, rad, ln, core_tip=ct)
        rot = Euler((math.radians(tilt), 0, 0)).to_matrix().to_4x4()
        rz = Matrix.Rotation(az + math.pi / 2, 4, "Z")
        loc = V((math.cos(az) * off, math.sin(az) * off, top - rad * 0.3))
        xform(p, Matrix.Translation(loc) @ rz @ rot)
        merge_bm(bm, p)
    return bm


# ----------------------------------------------------------------------------------------------- objects
class Kit:
    """Collect material-indexed bmeshes; build() joins them into a single object with named material slots."""

    def __init__(self, name):
        self.name = name
        self.parts = []  # (bm, [mat names by index], smooth_angle_deg or None)

    def add(self, bm, mats, smooth=None):
        if isinstance(mats, str):
            mats = [mats]
        self.parts.append((bm, list(mats), smooth))
        return bm

    def build(self):
        objs = []
        for i, (bm, mats, smooth) in enumerate(self.parts):
            if os.environ.get("AA_DEBUG_TRIS"):
                print(f"   part {self.name}[{i}] {mats[0]:14s} {sum(len(f.verts) - 2 for f in bm.faces)} tris")
            maxi = max((f.material_index for f in bm.faces), default=0)
            for f in bm.faces:
                if f.material_index >= len(mats):
                    f.material_index = 0
            ob = aa.obj_from_bmesh(bm, f"{self.name}__p{i}", mats[0])
            for m in mats[1:]:
                ob.data.materials.append(aa.mat(m))
            if smooth is not None:
                ob.data.shade_smooth()
                ob.data.set_sharp_from_angle(angle=math.radians(smooth))
            objs.append(ob)
        if len(objs) == 1:
            ob = objs[0]; ob.name = self.name; ob.data.name = self.name
        else:
            ob = aa.join(objs, self.name)
        merge_slots(ob)
        return ob


def merge_slots(ob):
    """Merge duplicate material slots after join (same material in several slots)."""
    me = ob.data
    names = [m.name if m else None for m in me.materials]
    uniq = []
    for n in names:
        if n not in uniq:
            uniq.append(n)
    if len(uniq) == len(names):
        return
    remap = [uniq.index(n) for n in names]
    idx = [0] * len(me.polygons)
    me.polygons.foreach_get("material_index", idx)
    idx = [remap[i] for i in idx]
    me.materials.clear()
    for n in uniq:
        me.materials.append(bpy.data.materials.get(n))
    me.polygons.foreach_set("material_index", idx)
    me.update()


def finalize(ob, ground_ao=True, moss=0.5, seed=0.0, ao_dist=None, displace=None):
    """Drop to origin conventions: apply transforms, optional noise displacement, bake masks."""
    aa.apply_transform(ob)
    if displace:
        aa.displace_noise(ob, **displace)
    dims = ob.dimensions
    aa.compute_masks(ob, ao_dist=ao_dist or max(1.0, min(4.0, max(dims) * 0.35)), moss=moss, seed=seed, ground_ao=ground_ao)
    return ob


def bbox(ob, recursive=True):
    objs = [ob] + (list(ob.children_recursive) if recursive else [])
    mn = V((1e9, 1e9, 1e9)); mx = V((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ V(c)
            mn = V((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
            mx = V((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
    return mn, mx


def tris(ob):
    return aa.tri_count([ob] + [c for c in ob.children_recursive if c.type == "MESH"])


def manifest_entry(ob, category, collider="auto", blocks=None, tags=(), interact=None, extra=None):
    mn, mx = bbox(ob)
    d = mx - mn
    size = [round(d.x, 2), round(d.z, 2), round(d.y, 2)]  # glTF x, y(up), z
    h = max(0.0, mx.z)
    if collider == "auto":
        collider = None
    elif collider == "circle":
        collider = {"t": "circle", "r": round(max(d.x, d.y) * 0.42, 2), "h": round(h, 2)}
    elif collider == "box":
        collider = {"t": "box", "hx": round(d.x * 0.45, 2), "hz": round(d.y * 0.45, 2), "h": round(h, 2)}
    e = {"name": ob.name, "category": category, "size": size, "tris": tris(ob), "collider": collider,
         "blocksCamera": bool(blocks if blocks is not None else h > 4.0), "tags": list(tags)}
    if interact:
        e["interact"] = interact
    if extra:
        e.update(extra)
    aa.set_extras(ob, category=category, tags=list(tags), **({"interact": interact} if interact else {}))
    return e


def write_manifest(glb_name, entries):
    path = os.path.join(aa.MODELS_DIR, glb_name.replace(".glb", ".manifest.json"))
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"file": glb_name, "modules": entries}, f, indent=1, ensure_ascii=False)
    print("AA_MANIFEST", path)
    return path


# ----------------------------------------------------------------------------------------------- previews
def _label_mat():
    m = bpy.data.materials.get("AAPREV_Label")
    if m:
        return m
    m = bpy.data.materials.new("AAPREV_Label"); m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (1, 1, 1, 1)
    b.inputs["Emission Color"].default_value = (1, 0.95, 0.85, 1)
    b.inputs["Emission Strength"].default_value = 1.5
    return m


def label(text, loc, size, rot):
    cu = bpy.data.curves.new("AAPREV_lbl", "FONT")
    cu.body = text; cu.size = size; cu.align_x = "CENTER"
    ob = bpy.data.objects.new("AAPREV_lbl_" + text, cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc; ob.rotation_euler = rot
    cu.materials.append(_label_mat())
    return ob


def render(name, target=(0, 0, 1), distance=8.0, yaw=35.0, pitch=28.0, res=(1280, 720), ground=True, ortho=False,
           ortho_scale=None, labels=(), lens=50, extra_ground=None, bg=None, samples=24):
    """Like aa.render_preview but lets us drop the ground plane (hanging geometry), add labels, set lens."""
    cam = aa.setup_preview(target=target, distance=distance, yaw_deg=yaw, pitch_deg=pitch, res=res, ortho=ortho)
    sc = bpy.context.scene
    cam.data.lens = lens
    cam.data.clip_end = 5000
    if ortho and ortho_scale:
        cam.data.ortho_scale = ortho_scale
    if not ground:
        g = bpy.data.objects.get("AAPREV_Ground")
        if g:
            bpy.data.objects.remove(g, do_unlink=True)
    if bg:
        sc.world.node_tree.nodes["Background"].inputs[0].default_value = (*bg, 1)
    try:
        sc.eevee.taa_render_samples = samples
    except Exception:
        pass
    for (txt, loc, sz, rot) in labels:
        label(txt, loc, sz, rot)
    if extra_ground:
        extra_ground()
    os.makedirs(aa.PREVIEW_DIR, exist_ok=True)
    path = os.path.join(aa.PREVIEW_DIR, name + ".png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("AA_PREVIEW", path)
    for o in list(bpy.data.objects):
        if o.name.startswith("AAPREV_"):
            bpy.data.objects.remove(o, do_unlink=True)
    return path


def ground_slab(x0, x1, y0, y1, z=0.0, color=(0.25, 0.23, 0.22)):
    """Preview-only ground rectangle (top at z)."""
    me = bpy.data.meshes.new("AAPREV_slab")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, T(((x0 + x1) / 2, (y0 + y1) / 2, z - 0.5), scale=(x1 - x0, y1 - y0, 1.0)))
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("AAPREV_slab", me)
    bpy.context.scene.collection.objects.link(ob)
    m = bpy.data.materials.get("AAPREV_slabmat") or bpy.data.materials.new("AAPREV_slabmat")
    m.use_nodes = True
    next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*color, 1)
    me.materials.append(m)
    return ob


def player_proxy(loc):
    """1.8 m capsule for scale (preview only)."""
    me = bpy.data.meshes.new("AAPREV_player")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.3)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.z += 1.2
    xform(bm, T((0, 0, 0.3)))
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("AAPREV_player", me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    m = bpy.data.materials.get("AAPREV_playermat") or bpy.data.materials.new("AAPREV_playermat")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.15, 0.25, 0.6, 1)
    me.materials.append(m)
    return ob


def contact_sheet(name, objs, cols, cell=4.0, fill=0.8, pitch=24.0, yaw=35.0, res=(1920, 1080), info=None):
    """Lay all modules out on a grid (normalised to the cell size), rotate them to a 3/4 view, add labels, render ortho.
    Restores transforms afterwards. info(ob) -> label text (computed before normalising)."""
    texts = [info(o) if info else o.name for o in objs]
    saved = [(o, o.location.copy(), o.rotation_euler.copy(), o.scale.copy()) for o in objs]
    rows = math.ceil(len(objs) / cols)
    p = math.radians(pitch)
    row_h = cell * 1.32 / math.cos(p)
    lbls = []
    for i, o in enumerate(objs):
        cx = (i % cols - (cols - 1) / 2) * cell
        cz = -(i // cols) * row_h
        o.rotation_euler = (0, 0, math.radians(yaw))
        o.scale = (1, 1, 1)
        bpy.context.view_layer.update()
        mn, mx = bbox(o)
        dim = max(mx - mn)
        s = cell * fill / max(dim, 1e-3)
        o.scale = (s, s, s)
        bpy.context.view_layer.update()
        mn, mx = bbox(o)
        c = (mn + mx) / 2
        o.location = V((cx, 0, cz + cell * 0.12)) - V((c.x - o.location.x, c.y - o.location.y, c.z - o.location.z))
        bpy.context.view_layer.update()
        lbls.append((texts[i], (cx, 0, cz - cell * 0.5), cell * 0.075, (math.radians(90 - pitch), 0, 0)))
    total_w = cols * cell
    total_h = rows * row_h * math.cos(p)
    scale = max(total_w, total_h * res[0] / res[1]) * 1.01
    mid_z = -(rows - 1) * row_h / 2 - cell * 0.12
    path = render(name, target=(0, 0, mid_z), distance=200, yaw=0, pitch=pitch, res=res, ground=False, ortho=True,
                  ortho_scale=scale, labels=lbls, bg=(0.16, 0.14, 0.2), samples=16)
    for (o, l, r_, s) in saved:
        o.location, o.rotation_euler, o.scale = l, r_, s
    bpy.context.view_layer.update()
    return path


def place(objs_locs):
    saved = []
    for (o, loc, rz) in objs_locs:
        saved.append((o, o.location.copy(), o.rotation_euler.copy(), o.scale.copy()))
        o.location = loc
        o.rotation_euler = (0, 0, math.radians(rz))
    bpy.context.view_layer.update()
    return saved


def restore(saved):
    for (o, l, r_, s) in saved:
        o.location, o.rotation_euler, o.scale = l, r_, s
    bpy.context.view_layer.update()


# ----------------------------------------------------------------------------------------------- GLB post-fix
def fix_glb_names(path, prefixes=("SOCKET_",)):
    """Blender forces unique object names, so a second 'SOCKET_fx_0' becomes 'SOCKET_fx_0.001'.
    Sockets are per-module, so strip the '.NNN' suffix from those node names directly in the GLB JSON chunk."""
    import struct, re
    if not os.path.isabs(path):
        path = os.path.join(aa.MODELS_DIR, path)
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, total = struct.unpack_from("<III", data, 0)
    jlen, jtype = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + jlen].decode("utf-8"))
    rest = data[20 + jlen:]
    n = 0
    for node in js.get("nodes", []):
        nm = node.get("name", "")
        if nm.startswith(prefixes) and re.search(r"\.\d{3}$", nm):
            node["name"] = re.sub(r"\.\d{3}$", "", nm)
            n += 1
    out = json.dumps(js, separators=(",", ":")).encode("utf-8")
    out += b" " * ((4 - len(out) % 4) % 4)
    body = struct.pack("<II", len(out), 0x4E4F534A) + out + rest
    with open(path, "wb") as f:
        f.write(struct.pack("<III", magic, ver, 12 + len(body)) + body)
    print(f"AA_GLB_FIX renamed {n} socket nodes; materials: {[m.get('name') for m in js.get('materials', [])]}")
    return n
