"""ARCANE ASCENSION — enemy pack #2 helpers (extends aa_enemy; same Part/finish/motion contract).

New primitives
  sweep()        : tube/blade swept along a polyline with parallel-transport frames (diamond / round / rect sections,
                   per-point width + thickness, tapered tips, optional closed loop, "cup" curl for petals)
  arc_pts()      : points on a circular arc (for crescents, broken halos, lips, teeth rings)
  egg()          : noise-displaced low-poly ellipsoid (void sacs, cocoon)
  merge_part()   : build in a local frame, then place into another Part with a matrix (material indices remapped)
Review helpers (pack-1 build script is not importable — it runs main() on import — so the bits needed are mirrored here)
  measure(), manifest_entry(), write_manifest(), preview_materials(), stone_floor(), render()

Known aa_common quirks worked around here (aa_common / aa_enemy are intentionally NOT edited):
  * aa.render_preview always adds a ground plane at z=0 -> render() can drop it when a real stone floor is used.
  * aa.set_extras JSON-stringifies lists -> motion extras are written by aa_enemy.finish() as real arrays (unchanged).
  * aa.chip_edges needs bm.normal_update() first -> chip() below does that.
"""
import bpy, bmesh, math, random, os, json
from mathutils import Vector, Matrix, Euler
import aa_common as aa
import aa_enemy as ae
from aa_enemy import Part, loft, basis

TAU = math.tau
X = Vector((1, 0, 0)); Y = Vector((0, 1, 0)); Z = Vector((0, 0, 1))

SUPPORTED = ("M_Crystal", "M_CrystalCore", "M_Rune", "M_StoneDark", "M_Stone", "M_Rock", "M_Gold", "M_Metal",
             "M_Ethereal", "M_Void")


# ----------------------------------------------------------------------------------------------- geometry
def arc_pts(center, normal, radius, a0, a1, n, ref=None, rfn=None, zfn=None):
    """n+1 points on an arc about `normal` from angle a0 to a1 (radians). rfn(t)/zfn(t) modulate radius / offset along normal."""
    N = Vector(normal).normalized()
    u, w = basis(N, ref)
    C = Vector(center)
    out = []
    for i in range(n + 1):
        t = i / n
        a = a0 + (a1 - a0) * t
        r = radius * (rfn(t) if rfn else 1.0)
        out.append(C + (u * math.cos(a) + w * math.sin(a)) * r + N * (zfn(t) if zfn else 0.0))
    return out


def _tangents(pts, closed=False):
    n = len(pts)
    T = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[i - 1]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = (pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        T.append(t.normalized())
    return T


def sweep(part, mat, pts, w, th=None, normal=None, up=None, sides=4, a0=0.0, tip_start=False, tip_end=True,
          closed=False, mats=None, smooth=False, cup=0.0, twist=0.0):
    """Sweep a cross-section along pts.
    w/th: scalar or per-point half-width (across) / half-thickness (along the frame normal).
    normal: fixed vector (projected per point) — e.g. a blade's plane normal; else parallel transport seeded by `up`.
    sides=4 + a0=0 -> diamond (sharp blade edges along `across`); sides=4 + a0=pi/4 -> rectangle-ish; 5-8 -> round.
    tip_*: collapse that end to a point (the end point itself)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    W = list(w) if hasattr(w, "__len__") else [w] * n
    TH = W if th is None else (list(th) if hasattr(th, "__len__") else [th] * n)
    T = _tangents(pts, closed)
    Ns = []
    if normal is not None:
        nv = Vector(normal)
        for t in T:
            v = nv - t * nv.dot(t)
            Ns.append(v.normalized() if v.length > 1e-6 else t.orthogonal().normalized())
    else:
        u = basis(T[0], up)[0] if up is None else (Vector(up) - T[0] * Vector(up).dot(T[0]))
        if u.length < 1e-6:
            u = T[0].orthogonal()
        u.normalize()
        for t in T:
            u = u - t * u.dot(t)
            if u.length < 1e-6:
                u = t.orthogonal()
            u.normalize()
            Ns.append(u.copy())
    rings = []
    i0 = 1 if (tip_start and not closed) else 0
    i1 = n - 1 if (tip_end and not closed) else n
    for i in range(i0, i1):
        N = Ns[i]; A = T[i].cross(N).normalized()
        tw = twist * i / max(1, n - 1)
        ring = []
        for k in range(sides):
            a = a0 + tw + TAU * k / sides
            s = math.sin(a)
            ring.append(pts[i] + N * (math.cos(a) * TH[i] + cup * W[i] * s * s) + A * (s * W[i]))
        rings.append(ring)
    if closed:
        loft(part, mat, rings, closed=True, mats=mats, smooth=smooth)
        return
    loft(part, mat, rings, cap_start=not tip_start, cap_end=not tip_end,
         tip_start=pts[0] if tip_start else None, tip_end=pts[-1] if tip_end else None, mats=mats, smooth=smooth)


def taper(n, w0, wmax, w1, peak=0.4, power=1.0):
    """Width profile list: w0 -> wmax at `peak` -> w1."""
    out = []
    for i in range(n):
        t = i / max(1, n - 1)
        if t <= peak:
            s = t / max(1e-6, peak); out.append(w0 + (wmax - w0) * math.sin(s * math.pi / 2) ** power)
        else:
            s = (t - peak) / max(1e-6, 1 - peak); out.append(wmax + (w1 - wmax) * (1 - math.cos(s * math.pi / 2)) ** power)
    return out


def egg(part, mat, center, size, segs=10, rings=7, disp=0.08, disp_scale=2.2, seed=0.0, rot=(0, 0, 0), smooth=False,
        pinch=0.0):
    """Low-poly ellipsoid with fbm breakup. pinch>0 narrows the top (egg / cocoon)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    off = Vector((seed * 3.7, seed * 1.3, seed * 5.9))
    sx, sy, sz = size
    for v in bm.verts:
        p = v.co.copy()
        k = 1.0 - pinch * max(0.0, p.z) ** 2
        d = 1.0 + aa.fbm(p * disp_scale + off, 3, 1.0) * disp
        v.co = Vector((p.x * sx * k * d, p.y * sy * k * d, p.z * sz * d))
    m = part.mi(mat)
    for f in bm.faces:
        f.material_index = m; f.smooth = smooth
    part.merge(bm, Matrix.Translation(Vector(center)) @ Euler(rot).to_matrix().to_4x4())


def merge_part(dst, src, M=None):
    """Merge Part `src` (built in its own local frame) into `dst` with matrix M."""
    remap = {i: dst.mi(m) for i, m in enumerate(src.mats)}
    for f in src.bm.faces:
        f.material_index = remap.get(f.material_index, 0)
    dst.merge(src.bm, M)


def place(loc, rot=(0, 0, 0), scale=1.0):
    s = scale if hasattr(scale, "__len__") else (scale, scale, scale)
    return Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*s, 1))


def prism_ring(part, mat, center, radius, height, sides=8, a0=0.0, top_scale=1.0, bevel=0.0, chips=0, chip_depth=0.08,
               rng=None, normal=None):
    """Faceted n-gon slab (plinth/disc/hex plate) about +Z (or `normal`). bevel>0 adds chamfer rings; chips = planar
    corner cuts so it never reads as a clean primitive."""
    rng = rng or random.Random(5)
    tmp = Part("_tmp")
    C = Vector((0, 0, 0))
    rings = []
    rr = [radius] * sides
    if bevel > 0:
        rings.append(ae.ring_pts(C - Z * (height / 2), Z, [r - bevel for r in rr], a0))
        rings.append(ae.ring_pts(C - Z * (height / 2 - bevel), Z, rr, a0))
        rings.append(ae.ring_pts(C + Z * (height / 2 - bevel), Z, [r * top_scale for r in rr], a0))
        rings.append(ae.ring_pts(C + Z * (height / 2), Z, [r * top_scale - bevel for r in rr], a0))
    else:
        rings.append(ae.ring_pts(C - Z * (height / 2), Z, rr, a0))
        rings.append(ae.ring_pts(C + Z * (height / 2), Z, [r * top_scale for r in rr], a0))
    loft(tmp, mat, rings)
    for _ in range(chips):
        a = rng.uniform(0, TAU); sz = rng.choice((-1, 1))
        nv = Vector((math.cos(a), math.sin(a), sz * rng.uniform(0.5, 1.2))).normalized()
        p = Vector((math.cos(a) * radius, math.sin(a) * radius, sz * height / 2))
        ae._cut(tmp.bm, p - nv * chip_depth * rng.uniform(0.6, 1.3), nv, 0)
    R = Matrix()
    if normal is not None:
        R = Z.rotation_difference(Vector(normal).normalized()).to_matrix().to_4x4()
    merge_part(part, tmp, Matrix.Translation(Vector(center)) @ R)


def lathe(part, mat, profile, segs, center=(0, 0, 0), rmod=None, zmod=None, a0=0.0, mats=None):
    """Revolve a CLOSED (r, z) profile polygon about +Z -> closed manifold solid (lips, bowls, collars).
    rmod(angle)/zmod(angle) modulate radius scale / z offset per angle (asymmetry)."""
    C = Vector(center)
    rings = []
    for i in range(segs):
        a = a0 + TAU * i / segs
        rs = rmod(a) if rmod else 1.0
        dz = zmod(a) if zmod else 0.0
        ca, sa = math.cos(a), math.sin(a)
        rings.append([C + Vector((ca * r * rs, sa * r * rs, z + dz)) for r, z in profile])
    # loft connects ring i -> i+1 around the profile; closed=True wraps the angular direction
    bm = part.bm
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(profile)
    m = part.mi(mat)
    for i in range(segs):
        r0, r1 = vr[i], vr[(i + 1) % segs]
        for j in range(n):
            f = bm.faces.new((r0[j], r1[j], r1[(j + 1) % n], r0[(j + 1) % n]))
            f.material_index = part.mi(mats[j]) if mats else m


# ----------------------------------------------------------------------------------------------- manifest
META = {}  # id -> dict(hover=.., target=..)


def measure(root):
    rmax, zmax, zmin = 0.0, 0.0, 1e9
    for c in root.children:
        M = c.matrix_world
        for v in c.data.vertices:
            p = M @ v.co
            rmax = max(rmax, math.hypot(p.x, p.y)); zmax = max(zmax, p.z); zmin = min(zmin, p.z)
    return rmax, zmax, zmin


def manifest_entry(eid, root):
    bpy.context.view_layer.update()
    rmax, zmax, zmin = measure(root)
    parts = []
    for c in sorted(root.children, key=lambda o: o.name):
        s = dict(ae.SPECS[c.name]); s["pivot"] = [round(v, 4) for v in ae.REST[c.name]]
        s["tris"] = aa.tri_count([c])
        parts.append(s)
    return dict(id=eid, tris=aa.tri_count(list(root.children)), radius=round(rmax, 3), height=round(zmax, 3),
                hover=META[eid]["hover"], bottom=round(zmin, 3), parts=parts)


MOTION_SPEC_LINES = [
    "bob: offset = axis*amp*sin(ph), ph = 2*pi*(speed*t+phase)",
    "spin: rotate about axis by 2*pi*(speed*t+phase)",
    "swing: rotate about axis by amp*sin(ph)",
    "scuttle: speed*=moveFactor; rotate about axis by amp*sin(ph); lift +up by 0.5*amp*pivot.z*max(0,cos(ph))",
    "pulse: uniform scale 1+amp*sin(ph)",
    "orbit: rotate position and orientation about root up axis by 2*pi*speed*t; offset up by amp*sin(ph)",
    "wobble: tilt about the two axes perpendicular to axis by amp*sin(ph) and amp*sin(1.37*ph+1.7)",
    "attack: a in 0..1..0; swing = rotate about attack.axis by amp*a; lunge = translate along attack.axis by amp*a; flare = lunge + scale 1+0.25*a"]


def write_manifest(fname, glb, entries):
    man = dict(file=glb, axisSpace="blender (glTF = [x, z, -y])",
               motionSpec={k: v for k, v in [l.split(":", 1) for l in MOTION_SPEC_LINES]},
               enemies=entries)
    with open(os.path.join(aa.MODELS_DIR, fname), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    print("AA_MANIFEST", fname)


# ----------------------------------------------------------------------------------------------- previews
def preview_materials():
    """Preview-only look so emissive slots keep their hue under AgX (the game swaps materials by name).
    M_Void gets a facing-ratio driven emission to mimic the in-game fresnel void shader."""
    tw = {"M_Crystal": ((0.42, 0.22, 0.85), (0.55, 0.25, 1.0), 0.9), "M_CrystalCore": ((1.0, 0.75, 0.5), (1.0, 0.6, 0.3), 4.0),
          "M_Rune": ((0.9, 0.6, 0.3), (1.0, 0.55, 0.2), 2.5), "M_Ethereal": ((0.5, 0.75, 1.0), (0.45, 0.75, 1.0), 1.4),
          "M_Void": ((0.02, 0.012, 0.03), (0.75, 0.25, 1.0), 3.0)}
    for n, (base, emi, st) in tw.items():
        m = bpy.data.materials.get(n)
        if not m:
            continue
        nt = m.node_tree
        b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED")
        b.inputs["Emission Color"].default_value = (*emi, 1); b.inputs["Emission Strength"].default_value = st
        for x in nt.nodes:
            if x.type == "RGB":
                x.outputs[0].default_value = (*base, 1)
        if n == "M_Void" and not any(x.type == "LAYER_WEIGHT" for x in nt.nodes):
            lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.5
            pw = nt.nodes.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 3.0
            mr = nt.nodes.new("ShaderNodeMath"); mr.operation = "MULTIPLY"; mr.inputs[1].default_value = st
            nt.links.new(lw.outputs["Facing"], pw.inputs[0])
            nt.links.new(pw.outputs[0], mr.inputs[0])
            nt.links.new(mr.outputs[0], b.inputs["Emission Strength"])
            b.inputs["Roughness"].default_value = 0.4


def stone_floor(size=24.0, tile=1.6, seed=7, center=(0, 0)):
    """Preview-only flagstone floor (top at z=0). Named PREV_* so it is never exported."""
    rng = random.Random(seed)
    p = Part("PREV_floor")
    n = int(size / tile)
    cx, cy = center
    for i in range(n):
        for j in range(n):
            x = cx + (i - n / 2 + 0.5) * tile; y = cy + (j - n / 2 + 0.5) * tile
            sx = tile * rng.uniform(0.9, 0.97); sy = tile * rng.uniform(0.9, 0.97); h = 0.24
            dz = rng.uniform(-0.025, 0.01)
            ae.block(p, "M_StoneFloor", (x + rng.uniform(-0.02, 0.02), y + rng.uniform(-0.02, 0.02), -h / 2 + dz), (sx, sy, h),
                     rot=(rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01), rng.uniform(-0.03, 0.03)),
                     bevel=0.04, chips=1, chip_depth=0.08, edge_chips=1, rng=rng)
    ae.block(p, "M_StoneDark", (cx, cy, -0.3), (size + 4, size + 4, 0.3), bevel=0.0, chips=0, edge_chips=0, rng=rng)
    bm = p.bm
    bm.normal_update()
    me = bpy.data.meshes.new("PREV_floor"); bm.to_mesh(me); bm.free()
    for mname in p.mats:
        me.materials.append(aa.mat(mname))
    ob = bpy.data.objects.new("PREV_floor", me)
    bpy.context.scene.collection.objects.link(ob)
    # cheap AO-only bake so the preview material (which multiplies by Col.R) is not black
    attr = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    for poly in me.polygons:
        shade = 1.0 if poly.normal.z > 0.5 else 0.55
        for li in poly.loop_indices:
            attr.data[li].color = (shade, 0.2, 0.0, 0.0)
    me.color_attributes.active_color = attr
    return ob


def render(name, drop_ground=False, extra_lights=(), samples=32, **kw):
    """Like aa.render_preview but optionally removes its z=0 ground plane (when a real floor is present) and can add
    extra lights: tuples (type, location, rotation_euler, energy, colour, size)."""
    aa.setup_preview(**kw)
    sc = bpy.context.scene
    try:
        sc.eevee.taa_render_samples = samples
    except Exception:
        pass
    if drop_ground:
        g = bpy.data.objects.get("AAPREV_Ground")
        if g:
            bpy.data.objects.remove(g, do_unlink=True)
    for k, (typ, loc, rot, energy, col, size) in enumerate(extra_lights):
        ld = bpy.data.lights.new(f"AAPREV_X{k}", typ); ld.energy = energy; ld.color = col
        if typ == "AREA":
            ld.size = size
        elif typ in ("POINT", "SPOT"):
            ld.shadow_soft_size = size
        lo = bpy.data.objects.new(f"AAPREV_X{k}", ld); sc.collection.objects.link(lo)
        lo.location = loc; lo.rotation_euler = rot
    os.makedirs(aa.PREVIEW_DIR, exist_ok=True)
    path = os.path.join(aa.PREVIEW_DIR, name + ".png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("AA_PREVIEW", path)
    for o in list(bpy.data.objects):
        if o.name.startswith("AAPREV_"):
            bpy.data.objects.remove(o, do_unlink=True)
    return path


def look_at(cam, target):
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
