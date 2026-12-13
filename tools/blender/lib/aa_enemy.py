"""ARCANE ASCENSION — enemy-pack helpers (rigid multi-part creatures for GPU-instanced rendering).

Geometry is authored in ASSEMBLED (root) space into a `Part` (one bmesh per rigid part, multi-material),
then `finish()` bakes vertex masks in place, moves the object origin to the animation pivot and
parents the part to the enemy root empty with the motion spec as custom properties (glTF extras).

Motion spec (engine contract; t = seconds, ph = 2*pi*(speed*t + phase), axes in Blender object space):
  bob     : offset  = axis * amp * sin(ph)
  spin    : rotate about axis by 2*pi*(speed*t + phase)
  swing   : rotate about axis by amp * sin(ph)
  scuttle : speed *= moveFactor; rotate about axis by amp*sin(ph); lift +Z by 0.5*amp*pivot.z*max(0, cos(ph))
  pulse   : uniform scale 1 + amp*sin(ph)
  orbit   : rotate position AND orientation about the root Z axis by 2*pi*(speed*t); offset Z by amp*sin(ph)
  wobble  : tilt about the two axes perpendicular to `axis`: amp*sin(ph) and amp*sin(1.37*ph + 1.7)
  attack (a = 0..1..0 envelope, added on top):
    swing : rotate about attack.axis by attack.amp * a
    lunge : translate along attack.axis by attack.amp * a  (metres)
    flare : translate along attack.axis by attack.amp * a and scale by 1 + 0.25*a
"""
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, Quaternion, noise
import aa_common as aa

TAU = math.pi * 2.0
REST = {}      # object name -> rest local location (for apply_motion)
SPECS = {}     # object name -> motion spec dict


def V(*a):
    return Vector(a[0]) if len(a) == 1 else Vector(a)


def basis(d, hint=None):
    """Right-handed (u, w) with u x w = d."""
    d = Vector(d).normalized()
    if hint is None:
        hint = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    u = Vector(hint).cross(d)
    if u.length < 1e-6:
        u = d.orthogonal()
    u.normalize()
    w = d.cross(u).normalized()
    return u, w


class Part:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def merge(self, src, matrix=None):
        """Copy a temp bmesh into this part (face material_index must already refer to self.mats)."""
        vmap = {}
        for v in src.verts:
            co = matrix @ v.co if matrix is not None else v.co.copy()
            vmap[v] = self.bm.verts.new(co)
        for f in src.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = f.material_index
            nf.smooth = f.smooth
        src.free()


# ----------------------------------------------------------------------------------------------- primitives
def loft(part, mat, rings, cap_start=True, cap_end=True, tip_start=None, tip_end=None, mats=None, smooth=False, closed=False):
    """Skin consecutive rings (each a list of points, CCW about the travel direction)."""
    bm = part.bm
    vr = [[bm.verts.new(Vector(p)) for p in ring] for ring in rings]
    n = len(rings[0])
    segs = len(vr) if closed else len(vr) - 1
    for i in range(segs):
        m = part.mi(mats[min(i, len(mats) - 1)] if mats else mat)
        r0, r1 = vr[i], vr[(i + 1) % len(vr)]
        for j in range(n):
            f = bm.faces.new((r0[j], r0[(j + 1) % n], r1[(j + 1) % n], r1[j]))
            f.material_index = m; f.smooth = smooth
    if closed:
        return
    m_end = part.mi(mats[-1] if mats else mat)
    m_start = part.mi(mats[0] if mats else mat)
    if tip_end is not None:
        t = bm.verts.new(Vector(tip_end))
        for j in range(n):
            f = bm.faces.new((vr[-1][j], vr[-1][(j + 1) % n], t)); f.material_index = m_end; f.smooth = smooth
    elif cap_end:
        f = bm.faces.new(vr[-1]); f.material_index = m_end
    if tip_start is not None:
        t = bm.verts.new(Vector(tip_start))
        for j in range(n):
            f = bm.faces.new((vr[0][(j + 1) % n], vr[0][j], t)); f.material_index = m_start; f.smooth = smooth
    elif cap_start:
        f = bm.faces.new(list(reversed(vr[0]))); f.material_index = m_start


def ring_pts(center, d, radii, a0=0.0, hint=None, sx=1.0, sy=1.0):
    u, w = basis(d, hint)
    n = len(radii)
    return [Vector(center) + (u * math.cos(a0 + TAU * k / n) * sx + w * math.sin(a0 + TAU * k / n) * sy) * radii[k] for k in range(n)]


def shard(part, mat, base, direction, length, radius, sides=6, tip=0.3, taper=0.9, rng=None, jitter=0.18,
          sink=0.15, hint=None, tip_offset=0.25, flat=1.0, chamfer=True, mat_tip=None):
    """Faceted crystal: prism -> chamfer band -> off-centre pyramid tip. flat<1 squashes the cross-section (blades)."""
    rng = rng or random.Random(0)
    d = Vector(direction).normalized()
    b = Vector(base) - d * length * sink
    a0 = rng.random() * TAU
    radii = [radius * (1 + rng.uniform(-jitter, jitter)) for _ in range(sides)]
    r0 = ring_pts(b, d, radii, a0, hint, 1.0, flat)
    sh = b + d * length * (1 - tip)
    rings = [r0, ring_pts(sh, d, [r * taper for r in radii], a0, hint, 1.0, flat)]
    if chamfer:
        rings.append(ring_pts(sh + d * length * tip * 0.18, d, [r * taper * 0.78 for r in radii], a0, hint, 1.0, flat))
    u, w = basis(d, hint)
    tp = b + d * length + (u * rng.uniform(-1, 1) + w * rng.uniform(-1, 1) * flat) * radius * tip_offset
    # 큰 결정의 모서리만 좁게 깎는다. 작은 파편의 삼각형 수와 난수 순서는 유지한다.
    if mat == "M_Crystal" and radius >= 0.105 and chamfer:
        rings = [[p.lerp(row[(j + neighbor) % sides], 0.075)
                  for j, p in enumerate(row) for neighbor in (-1, 1)] for row in rings]
    mats = [mat] * (len(rings) - 1)
    if mat_tip:
        mats[-1] = mat_tip
    loft(part, mat, rings, tip_end=tp, mats=mats + [mat_tip or mat])


def cluster(part, mat, base, up, count, length, radius, spread=0.6, rng=None, sides=6, mat_alt=None, alt_every=0, falloff=0.55):
    """Crystal cluster: one dominant shard + smaller ones fanned around it."""
    rng = rng or random.Random(1)
    up = Vector(up).normalized()
    u, w = basis(up)
    shard(part, mat, base, up, length, radius, sides=sides, rng=rng)
    for k in range(count - 1):
        a = TAU * k / max(1, count - 1) + rng.uniform(-0.4, 0.4)
        s = spread * rng.uniform(0.6, 1.15)
        d = (up + (u * math.cos(a) + w * math.sin(a)) * s).normalized()
        off = (u * math.cos(a) + w * math.sin(a)) * radius * rng.uniform(0.6, 1.3)
        m = mat_alt if (mat_alt and alt_every and k % alt_every == 0) else mat
        shard(part, m, Vector(base) + off, d, length * rng.uniform(falloff * 0.8, falloff * 1.25),
              radius * rng.uniform(0.5, 0.75), sides=max(4, sides - 1), rng=rng)


def gem(part, mat, center, radius, subdiv=1, scale=(1, 1, 1), rot=None, smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    m = part.mi(mat)
    for f in bm.faces:
        f.material_index = m; f.smooth = smooth
    M = Matrix.Translation(Vector(center)) @ (rot.to_matrix().to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*scale, 1))
    part.merge(bm, M)


def uvsphere(part, mat, center, radius, segs=16, rings=10, scale=(1, 1, 1), smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    m = part.mi(mat)
    for f in bm.faces:
        f.material_index = m; f.smooth = smooth
    part.merge(bm, Matrix.Translation(Vector(center)) @ Matrix.Diagonal((*scale, 1)))


def band(part, mat, center, normal, radius, width, thick, segs=32, teeth=0, tooth_h=0.0, smooth=False, studs=None):
    """Flat ring (rectangular cross-section) around `normal`. teeth = outward bumps."""
    n = Vector(normal).normalized()
    u, w = basis(n)
    rings = []
    for k in range(segs):
        a = TAU * k / segs
        rd = u * math.cos(a) + w * math.sin(a)
        r = radius + (tooth_h if teeth and (k // max(1, segs // (2 * teeth))) % 2 == 0 else 0)
        c = Vector(center)
        ri, ro = r - width / 2, r + width / 2
        # cross-section CCW about travel direction (tangent t = n x rd)
        rings.append([c + rd * ro + n * thick / 2, c + rd * ri + n * thick / 2, c + rd * ri - n * thick / 2, c + rd * ro - n * thick / 2])
    loft(part, mat, rings, closed=True, smooth=smooth)


def _cut(bm, co, no, fill_mi):
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
    edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
    if edges:
        r = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        for f in r["faces"]:
            f.material_index = fill_mi


def _noise_disp(bm, amount, scale, seed):
    off = Vector((seed * 7.13, seed * 3.71, seed * 1.37))
    for v in bm.verts:
        v.co += noise.noise_vector(v.co * scale + off) * amount


def boulder(part, mat, center, size, rng=None, subdiv=2, cuts=6, cut_depth=0.18, disp=0.06, disp_scale=2.0,
            rot=(0, 0, 0), flat_bottom=None, cut_bias=None):
    """Faceted rock: displaced ellipsoid with random planar facet cuts (crisp stylized stone)."""
    rng = rng or random.Random(2)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    sx, sy, sz = size
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    _noise_disp(bm, disp, disp_scale, rng.random() * 100)
    m = part.mi(mat)
    for f in bm.faces:
        f.material_index = m
    for _ in range(cuts):
        nv = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 1)))
        if cut_bias is not None:
            nv += Vector(cut_bias)
        nv.normalize()
        r = 1.0 / math.sqrt((nv.x / sx) ** 2 + (nv.y / sy) ** 2 + (nv.z / sz) ** 2)
        _cut(bm, nv * r * (1 - cut_depth * rng.uniform(0.4, 1.0)), nv, m)
    if flat_bottom is not None:
        _cut(bm, Vector((0, 0, -sz * flat_bottom)), Vector((0, 0, -1)), m)
    R = __import__("mathutils").Euler(rot).to_matrix().to_4x4()
    part.merge(bm, Matrix.Translation(Vector(center)) @ R)


def block(part, mat, center, size, rot=(0, 0, 0), bevel=0.05, chips=3, chip_depth=0.12, cuts=0, disp=0.0, disp_scale=1.2,
          rng=None, runes=None, rune_mat="M_Rune", taper=None, edge_chips=2):
    """Bevelled stone block with planar corner/edge chips, optional grid subdivision + noise, and glowing rune grooves.
    runes: list of dict(dir=(x,y,z), cells=[(i,j),...] or None for the centre cell, margin=0.02, groove=0.035, depth=0.035)
    (cells index the (cuts+1)^2 sub-faces of that side).  taper=(top_scale_x, top_scale_y) narrows the top."""
    rng = rng or random.Random(3)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    for v in bm.verts:
        x, y, z = v.co.x * sx, v.co.y * sy, v.co.z * sz
        if taper and v.co.z > 0:
            x *= taper[0]; y *= taper[1]
        v.co = Vector((x, y, z))
    m = part.mi(mat)
    for f in bm.faces:
        f.material_index = m
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=cuts, use_grid_fill=True)
    bm.normal_update()
    sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.9]
    rm = part.mi(rune_mat)
    for rn in (runes or []):
        d = Vector(rn["dir"]).normalized()
        side = [f for f in bm.faces if f.normal.dot(d) > 0.9]
        if not side:
            continue
        if cuts == 0:
            sel = side
        elif rn.get("cells") is None:  # centre cell = face closest to the side's centroid
            cen = sum((f.calc_center_median() for f in side), Vector()) / len(side)
            sel = [min(side, key=lambda f: (f.calc_center_median() - cen).length)]
        else:
            u, w = basis(d)
            cs = [f.calc_center_median() for f in side]
            vs = {v for f in side for v in f.verts}
            u0 = min(v.co.dot(u) for v in vs); u1 = max(v.co.dot(u) for v in vs)
            w0 = min(v.co.dot(w) for v in vs); w1 = max(v.co.dot(w) for v in vs)
            nb = cuts + 1
            cell = lambda c: (min(nb - 1, int((c.dot(u) - u0) / max(1e-6, u1 - u0) * nb)), min(nb - 1, int((c.dot(w) - w0) / max(1e-6, w1 - w0) * nb)))
            sel = [f for f, c in zip(side, cs) if cell(c) in rn["cells"]]
        if not sel:
            continue
        if rn.get("fill"):  # recessed glowing glyph strokes: the selected cells themselves glow
            bmesh.ops.inset_region(bm, faces=sel, thickness=rn.get("margin", 0.05), depth=-rn.get("depth", 0.04))
            for f in sel:
                f.material_index = rm
            continue
        bmesh.ops.inset_region(bm, faces=sel, thickness=rn.get("margin", 0.02), depth=0.0)
        r1 = bmesh.ops.inset_region(bm, faces=sel, thickness=rn.get("groove", 0.035), depth=-rn.get("depth", 0.035))
        r2 = bmesh.ops.inset_region(bm, faces=sel, thickness=0.004, depth=rn.get("depth", 0.035) * 0.9)
        for f in r1["faces"] + r2["faces"]:
            f.material_index = rm
    sharp = [e for e in sharp if e.is_valid]
    if bevel > 0 and sharp:
        bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=1, profile=0.5, affect="EDGES", clamp_overlap=True, material=-1)
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    for _ in range(chips):
        sgn = Vector((rng.choice((-1, 1)), rng.choice((-1, 1)), rng.choice((-1, 1))))
        corner = Vector((sgn.x * hx, sgn.y * hy, sgn.z * hz))
        nv = Vector((sgn.x * rng.uniform(0.6, 1.4), sgn.y * rng.uniform(0.6, 1.4), sgn.z * rng.uniform(0.6, 1.4))).normalized()
        _cut(bm, corner - nv * chip_depth * rng.uniform(0.6, 1.2) * 1.7, nv, m)
    for _ in range(edge_chips):
        axis = rng.randrange(3)
        sgn = [rng.choice((-1, 1)) for _ in range(3)]
        nv = Vector([0 if k == axis else sgn[k] * rng.uniform(0.6, 1.4) for k in range(3)]).normalized()
        p = Vector([rng.uniform(-0.3, 0.3) * size[k] if k == axis else sgn[k] * size[k] / 2 for k in range(3)])
        _cut(bm, p - nv * chip_depth * rng.uniform(0.4, 0.9), nv, m)
    if disp > 0:
        _noise_disp(bm, disp, disp_scale, rng.random() * 100)
    R = __import__("mathutils").Euler(rot).to_matrix().to_4x4()
    part.merge(bm, Matrix.Translation(Vector(center)) @ R)


def shell_patch(part, mat, center, r_out, r_in, az_c, half_fn, pol0, pol1, naz=5, npol=6, disp=0.05, disp_scale=2.0, seed=0.0, jitter=0.0):
    """A thick spherical shell plate. azimuth measured from -Y toward +X; half_fn(polar)->azimuth half width."""
    C = Vector(center)
    off = Vector((seed * 5.3, seed * 1.7, seed * 2.9))
    O, I = [], []
    for i in range(npol + 1):
        p = pol0 + (pol1 - pol0) * i / npol
        h = half_fn(p)
        ro, ri = [], []
        for j in range(naz + 1):
            a = az_c - h + 2 * h * j / naz
            d = Vector((math.sin(a) * math.sin(p), -math.cos(a) * math.sin(p), math.cos(p)))
            nz = aa.fbm(d * 1.7 + off, 3, disp_scale)
            jr = random.Random(int(seed * 1000) + i * 97 + j).uniform(-jitter, jitter) if 0 < j < naz and 0 < i < npol else 0.0
            ro.append(C + d * r_out * (1 + nz * disp + jr))
            ri.append(C + d * r_in * (1 + nz * disp * 0.4))
        O.append(ro); I.append(ri)
    bm = part.bm
    m = part.mi(mat)
    vo = [[bm.verts.new(p) for p in row] for row in O]
    vi = [[bm.verts.new(p) for p in row] for row in I]
    def q(a, b, c, d):
        f = bm.faces.new((a, b, c, d)); f.material_index = m
    for i in range(npol):
        for j in range(naz):
            q(vo[i][j], vo[i + 1][j], vo[i + 1][j + 1], vo[i][j + 1])
            q(vi[i][j], vi[i][j + 1], vi[i + 1][j + 1], vi[i + 1][j])
    for j in range(naz):  # top and bottom rims
        q(vo[0][j], vo[0][j + 1], vi[0][j + 1], vi[0][j])
        q(vo[npol][j], vi[npol][j], vi[npol][j + 1], vo[npol][j + 1])
    for i in range(npol):  # side rims
        q(vo[i][0], vi[i][0], vi[i + 1][0], vo[i + 1][0])
        q(vo[i][naz], vo[i + 1][naz], vi[i + 1][naz], vi[i][naz])
    return O


# ----------------------------------------------------------------------------------------------- assembly
def make_root(eid):
    root = bpy.data.objects.new(eid, None)
    root.empty_display_size = 0.5
    bpy.context.scene.collection.objects.link(root)
    return root


def sun_seal(part, center, forward, radius):
    """성역의 별 문장. 외륜과 여덟 개의 양각 살은 각 관절에 붙여 내보낸다."""
    c, n, r = Vector(center), Vector(forward).normalized(), radius
    u = n.cross(Vector((0, 0, 1))).normalized()
    v = u.cross(n)
    band(part, "M_Metal", c - n * (r * 0.12), n, r * 0.54, r * 0.98, r * 0.28, segs=16)
    band(part, "M_Gold", c, n, r, r * 0.095, r * 0.12, segs=24)
    for j in range(8):
        a = j * TAU / 8
        d = u * math.cos(a) + v * math.sin(a)
        side = n.cross(d)
        tail = c + n * (0.025 * r)
        mid = tail + d * (0.29 * r)
        loft(part, "M_Gold", [[mid + side * (0.115 * r), mid + n * (0.16 * r),
                              mid - side * (0.115 * r), mid - n * (0.05 * r)]],
             tip_start=tail, tip_end=tail + d * (r * (0.95 if j % 2 == 0 else 0.64)))
    gem(part, "M_Crystal", c + n * (r * 0.12), r * 0.27, subdiv=1)


def finish(part, root, pivot, motion="none", axis=(0, 0, 1), amp=0.0, speed=0.0, phase=0.0, attack=None,
           moss=0.15, ao_dist=1.0, ao_samples=24, seed=0.0):
    bm = part.bm
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    me = bpy.data.meshes.new(part.name)
    bm.to_mesh(me); bm.free()
    for mname in part.mats:
        me.materials.append(aa.mat(mname))
    ob = bpy.data.objects.new(part.name, me)
    bpy.context.scene.collection.objects.link(ob)
    # masks are baked with the mesh in its assembled position (object at origin) so the implicit ground plane is right
    aa.compute_masks(ob, ao_samples=ao_samples, ao_dist=ao_dist, moss=moss, seed=seed)
    pv = Vector(pivot)
    me.transform(Matrix.Translation(-pv))
    me.update()
    ob.location = pv
    ob.parent = root
    ax = [round(float(c), 4) for c in Vector(axis).normalized()] if Vector(axis).length > 0 else [0.0, 0.0, 1.0]
    spec = dict(name=part.name, motion=motion, axis=ax, amp=round(float(amp), 4), speed=round(float(speed), 4),
                phase=round(float(phase), 4), attack=None)
    if attack:
        aax = [round(float(c), 4) for c in Vector(attack["axis"]).normalized()]
        spec["attack"] = dict(motion=attack["motion"], axis=aax, amp=round(float(attack["amp"]), 4))
    # real arrays / groups so glTF extras are JSON arrays/objects (not strings)
    ob["motion"] = motion; ob["axis"] = ax; ob["amp"] = spec["amp"]; ob["speed"] = spec["speed"]; ob["phase"] = spec["phase"]
    if spec["attack"]:
        ob["attack"] = spec["attack"]
    ob["pivot"] = [round(float(c), 4) for c in pv]
    REST[ob.name] = pv.copy()
    SPECS[ob.name] = spec
    return ob


def apply_motion(ob, t, move=1.0, attack=0.0):
    s = SPECS[ob.name]
    rest = REST[ob.name]
    m, amp, sp, ph0 = s["motion"], s["amp"], s["speed"], s["phase"]
    axis = Vector(s["axis"])
    if m == "scuttle":
        sp *= move
    ph = TAU * (sp * t + ph0)
    loc = rest.copy(); rot = Quaternion(); scl = 1.0
    if m == "bob":
        loc += axis * amp * math.sin(ph)
    elif m == "spin":
        rot = Quaternion(axis, ph)
    elif m == "swing":
        rot = Quaternion(axis, amp * math.sin(ph))
    elif m == "scuttle":
        rot = Quaternion(axis, amp * math.sin(ph))
        loc.z += 0.5 * amp * rest.z * max(0.0, math.cos(ph))
    elif m == "pulse":
        scl = 1 + amp * math.sin(ph)
    elif m == "orbit":
        a = TAU * sp * t
        loc = Matrix.Rotation(a, 3, "Z") @ rest
        loc.z += amp * math.sin(ph)
        rot = Quaternion((0, 0, 1), a)
    elif m == "wobble":
        u, w = basis(axis)
        rot = Quaternion(u, amp * math.sin(ph)) @ Quaternion(w, amp * math.sin(1.37 * ph + 1.7))
    at = s.get("attack")
    if at and attack:
        ax = Vector(at["axis"]); am = at["amp"] * attack
        if at["motion"] == "swing":
            rot = Quaternion(ax, am) @ rot
        elif at["motion"] == "lunge":
            loc += ax * am
        elif at["motion"] == "flare":
            loc += ax * am; scl *= 1 + 0.25 * attack
    ob.rotation_mode = "QUATERNION"
    ob.location = loc
    ob.rotation_quaternion = rot
    ob.scale = (scl, scl, scl)


def reset_motion(ob):
    ob.rotation_mode = "QUATERNION"
    ob.location = REST[ob.name]
    ob.rotation_quaternion = Quaternion()
    ob.scale = (1, 1, 1)


# ----------------------------------------------------------------------------------------------- review helpers
def duplicate_enemy(root, suffix, location=(0, 0, 0), yaw=0.0):
    nr = root.copy(); nr.name = root.name + suffix
    bpy.context.scene.collection.objects.link(nr)
    nr.location = Vector(location); nr.rotation_euler = (0, 0, yaw); nr.hide_render = False
    kids = []
    for c in root.children:
        nc = c.copy(); nc.name = c.name + suffix
        bpy.context.scene.collection.objects.link(nc)
        nc.parent = nr; nc.hide_render = False
        REST[nc.name] = REST[c.name]; SPECS[nc.name] = SPECS[c.name]
        kids.append(nc)
    return nr, kids


def delete_hierarchy(root):
    for c in list(root.children):
        bpy.data.objects.remove(c, do_unlink=True)
    bpy.data.objects.remove(root, do_unlink=True)


def set_hidden(root, hidden):
    root.hide_render = hidden
    for c in root.children:
        c.hide_render = hidden


def capsule(name="REF_capsule", location=(0, 0, 0), height=1.8, radius=0.3):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=radius)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.z += height - 2 * radius
        v.co.z += radius
    ob = aa.obj_from_bmesh(bm, name, "M_ClothBlue", smooth=True)
    ob.location = location
    return ob


def label(text, location, size=0.3, rot=(math.radians(90), 0, 0)):
    cu = bpy.data.curves.new("LBL_" + text, "FONT")
    cu.body = text; cu.size = size; cu.align_x = "CENTER"
    ob = bpy.data.objects.new("LBL_" + text, cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = location; ob.rotation_euler = rot
    m = bpy.data.materials.get("LBL_mat") or bpy.data.materials.new("LBL_mat")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (1, 0.95, 0.85, 1)
    b.inputs["Emission Color"].default_value = (1, 0.95, 0.85, 1)
    b.inputs["Emission Strength"].default_value = 1.5
    cu.materials.append(m)
    return ob


def compose(paths, out, cols=1, bg=(0.1, 0.1, 0.12, 1)):
    """Stack equally-sized PNGs into a grid (row-major) with numpy. Returns out path."""
    import numpy as np
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p, check_existing=False)
        w, h = im.size
        a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a)
        imgs.append(a.reshape(h, w, 4)); bpy.data.images.remove(im)
    h, w = imgs[0].shape[:2]
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.empty((rows * h, cols * w, 4), dtype=np.float32); sheet[:] = bg
    for k, a in enumerate(imgs):
        r, c = divmod(k, cols)
        r = rows - 1 - r  # Blender images are bottom-up
        sheet[r * h:(r + 1) * h, c * w:(c + 1) * w] = a[:h, :w]
    im = bpy.data.images.new("AA_sheet", cols * w, rows * h, alpha=True)
    im.pixels.foreach_set(sheet.ravel())
    im.filepath_raw = out; im.file_format = "PNG"; im.save()
    bpy.data.images.remove(im)
    return out
