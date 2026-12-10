"""ARCANE ASCENSION — character helpers (lofting, manual skinning, rig/pose utilities, review renders, GLB inspection).

Built on top of aa_common (never edits it). Blender 5.2 LTS, headless.
Conventions: Z up, character faces -Y, character left = +X (".L").
"""
import bpy, bmesh, math, os, json, struct
from mathutils import Vector, Matrix, Quaternion, Euler
import aa_common as aa

# Fixed material slot order shared by every character part (join merges slots by material anyway).
MATS = ["M_ClothBlue", "M_ClothDark", "M_Gold", "M_Leather", "M_Wood", "M_Metal", "M_CrystalCore", "M_Rune"]
MI = {n: i for i, n in enumerate(MATS)}
UV_SCALE = 0.25  # 1 UV unit = 4 m  -> 1024 px tile = 256 px/m


def smoothstep(a, b, x):
    if b == a:
        return 1.0 if x >= b else 0.0
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def interp(table, x):
    """Piecewise-linear lookup in [(x0, y0), (x1, y1), ...] (y may be a tuple)."""
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0) if x1 > x0 else 0
            t = t * t * (3 - 2 * t)  # smooth between keys
            if isinstance(y0, (tuple, list)):
                return tuple(lerp(a, b, t) for a, b in zip(y0, y1))
            return lerp(y0, y1, t)
    return table[-1][1]


def seg_weights(x, segs, blend):
    """Smooth partition of unity along a 1D parameter. segs = [(bone, a, b), ...] contiguous, ascending."""
    out = {}
    n = len(segs)
    for i, (bone, a, b) in enumerate(segs):
        lo = 1.0 if i == 0 else smoothstep(a - blend, a + blend, x)
        hi = 1.0 if i == n - 1 else 1.0 - smoothstep(b - blend, b + blend, x)
        w = lo * hi
        if w > 1e-4:
            out[bone] = out.get(bone, 0) + w
    return out


def mix_weights(*pairs):
    """mix_weights((wdict, factor), ...) -> combined dict."""
    out = {}
    for wd, f in pairs:
        if f <= 0:
            continue
        for k, v in wd.items():
            out[k] = out.get(k, 0) + v * f
    return out


def norm_top4(wd):
    items = sorted(wd.items(), key=lambda kv: -kv[1])[:4]
    s = sum(v for _, v in items)
    if s <= 0:
        return {}
    return {k: v / s for k, v in items if v / s > 0.002}


class Part:
    """Accumulates geometry for one mesh object: verts (with skin weights), faces (with material), per-loop UVs."""

    def __init__(self, name):
        self.name = name
        self.co = []
        self.w = []
        self.faces = []  # (vert idx tuple, mat idx, uv tuple)

    def v(self, co, weights):
        self.co.append(Vector(co))
        self.w.append(weights)
        return len(self.co) - 1

    def f(self, idx, mat, uvs=None):
        self.faces.append((tuple(idx), MI[mat] if isinstance(mat, str) else mat, uvs))

    def build(self, weld=0.0, solidify=None, outward=None, smooth=True):
        """Create bmesh. solidify = (thickness, inner_mat, rim_mat or None) — shell goes inward (against normals).
        outward(face_center, normal) -> bool  used to orient faces consistently before solidify."""
        bm = bmesh.new()
        dl = bm.verts.layers.deform.verify()
        uvl = bm.loops.layers.uv.verify()
        bverts = []
        for co, wd in zip(self.co, self.w):
            bv = bm.verts.new(co)
            for bone, val in wd.items():
                bv[dl][BONE_INDEX[bone]] = val
            bverts.append(bv)
        for idx, mat, uvs in self.faces:
            if len(set(idx)) < 3:
                continue
            try:
                face = bm.faces.new([bverts[i] for i in idx])
            except ValueError:
                continue
            face.material_index = mat
            face.smooth = smooth
            if uvs:
                for lp, uv in zip(face.loops, uvs):
                    lp[uvl].uv = uv
        if weld > 0:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bm.normal_update()
        if outward is None:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.normal_update()
        else:
            for fc in bm.faces:
                if not outward(fc.calc_center_median(), fc.normal):
                    fc.normal_flip()
            bm.normal_update()
        if solidify:
            thick, inner_mat, rim_mat = solidify[:3]
            thick_fn = solidify[3] if len(solidify) > 3 else (lambda co: thick)
            shell(bm, thick_fn, MI[inner_mat], MI[rim_mat] if rim_mat else None, smooth)
        return bm


def shell(bm, thick_fn, inner_mi, rim_mi, smooth=True):
    """Own solidify: inner shell offset along -normal by thick_fn(co) (variable thickness, no self-intersection at tips),
    reversed faces with the inner material, rim quads on boundary edges. Copies skin weights and UVs."""
    dl = bm.verts.layers.deform.verify()
    uvl = bm.loops.layers.uv.verify()
    bm.normal_update()
    verts = list(bm.verts); faces = list(bm.faces)
    boundary = []
    for e in bm.edges:
        if e.is_boundary:
            f = e.link_faces[0]
            for lp in f.loops:
                if lp.edge == e:
                    boundary.append((lp.vert, lp.link_loop_next.vert, f, lp[uvl].uv.copy(), lp.link_loop_next[uvl].uv.copy()))
    m = {}
    for v in verts:
        nv = bm.verts.new(v.co - v.normal * thick_fn(v.co))
        for k, w in v[dl].items():
            nv[dl][k] = w
        m[v] = nv
    for f in faces:
        lps = list(f.loops)[::-1]
        try:
            nf = bm.faces.new([m[lp.vert] for lp in lps])
        except ValueError:
            continue
        nf.material_index = inner_mi; nf.smooth = smooth
        for nl, ol in zip(nf.loops, lps):
            nl[uvl].uv = ol[uvl].uv
    for a, b, f, ua, ub in boundary:
        try:
            nf = bm.faces.new([b, a, m[a], m[b]])
        except ValueError:
            continue
        nf.material_index = rim_mi if rim_mi is not None else f.material_index
        nf.smooth = smooth
        for lp, uv in zip(nf.loops, (ub, ua, ua + Vector((0, 0.004)), ub + Vector((0, 0.004)))):
            lp[uvl].uv = uv
    bm.normal_update()


def _is_rim(fc, old):
    # rim faces connect original verts to shell verts: they share an edge with an original face
    for e in fc.edges:
        for lf in e.link_faces:
            if lf in old:
                return True
    return False


BONE_INDEX = {}  # filled by set_bone_order()


def set_bone_order(names):
    BONE_INDEX.clear()
    for i, n in enumerate(names):
        BONE_INDEX[n] = i


def part_object(part, bm, bone_names):
    ob = aa.obj_from_bmesh(bm, part.name, material=None, smooth=False)
    for m in MATS:
        ob.data.materials.append(aa.mat(m))
    for n in bone_names:
        ob.vertex_groups.new(name=n)
    return ob


# ---------------------------------------------------------------- loft builders

def ring_dir(phi):
    """phi measured from front (-Y) towards character left (+X); CCW seen from above."""
    return Vector((math.sin(phi), -math.cos(phi), 0.0))


def grid_faces(part, idx, rows, cols, matfn, uvgrid, flip=False, wrap=False):
    """idx[r][c] vertex indices. matfn(r, c) -> material name. uvgrid[r][c] -> (u, v)."""
    cmax = cols if wrap else cols - 1
    for r in range(rows - 1):
        for c in range(cmax):
            c2 = (c + 1) % cols
            q = [idx[r][c], idx[r + 1][c], idx[r + 1][c2], idx[r][c2]]
            uvs = [uvgrid[r][c], uvgrid[r + 1][c], uvgrid[r + 1][c2], uvgrid[r][c2]]
            if wrap and c2 == 0:
                # seam: continue u past the end
                uvs[2] = (uvgrid[r + 1][c][0] + _seg(part, idx[r + 1][c], idx[r + 1][0]) * UV_SCALE, uvgrid[r + 1][0][1])
                uvs[3] = (uvgrid[r][c][0] + _seg(part, idx[r][c], idx[r][0]) * UV_SCALE, uvgrid[r][0][1])
            if flip:
                q = q[::-1]; uvs = uvs[::-1]
            part.f(q, matfn(r, c), uvs)


def _seg(part, a, b):
    return (part.co[a] - part.co[b]).length


def make_uvgrid(part, idx, rows, cols, uoff=0.0):
    """Arc-length UVs (metres * UV_SCALE): u around each row, v down the first column."""
    uv = [[(0.0, 0.0)] * cols for _ in range(rows)]
    vacc = [0.0] * cols
    for r in range(rows):
        u = 0.0
        row = []
        for c in range(cols):
            if c > 0:
                u += _seg(part, idx[r][c], idx[r][c - 1])
            if r > 0:
                vacc[c] += _seg(part, idx[r][c], idx[r - 1][c])
            row.append((u * UV_SCALE + uoff, -vacc[c] * UV_SCALE))
        uv[r] = row
    return uv


def loft_rings(part, rings, weights, matfn, wrap=True, cap_end=False, cap_start=False, cap_mat=None, flip=False, uoff=0.0):
    """rings: list (rows) of list (cols) of Vector. weights: same shape (dicts). Returns idx grid."""
    rows, cols = len(rings), len(rings[0])
    idx = [[part.v(rings[r][c], weights[r][c]) for c in range(cols)] for r in range(rows)]
    uv = make_uvgrid(part, idx, rows, cols, uoff)
    grid_faces(part, idx, rows, cols, matfn, uv, flip=flip, wrap=wrap)
    for cap, r in ((cap_start, 0), (cap_end, rows - 1)):
        if cap:
            cen = sum((rings[r][c] for c in range(cols)), Vector()) / cols
            ci = part.v(cen, weights[r][0])
            for c in range(cols):
                c2 = (c + 1) % cols
                tri = [idx[r][c], idx[r][c2], ci]
                if (r != 0) != flip:
                    tri = tri[::-1]
                part.f(tri, cap_mat or matfn(r, c), [(0, 0), (0.02, 0), (0.01, 0.02)])
    return idx


def path_frames(points, up_hint=Vector((0, -1, 0))):
    """Parallel-transport frames along a polyline. Returns list of (pos, tangent, side, normal)."""
    out = []
    n = len(points)
    prev_side = None
    for i, p in enumerate(points):
        if i == 0:
            t = (points[1] - points[0]).normalized()
        elif i == n - 1:
            t = (points[-1] - points[-2]).normalized()
        else:
            t = (points[i + 1] - points[i - 1]).normalized()
        if prev_side is None:
            nrm = (up_hint - t * up_hint.dot(t)).normalized()
            side = t.cross(nrm).normalized()
        else:
            side = (prev_side - t * prev_side.dot(t)).normalized()
            nrm = side.cross(t).normalized()
        prev_side = side
        out.append((p, t, side, nrm))
    return out


def catmull(points, samples_per_seg):
    pts = [Vector(p) for p in points]
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(samples_per_seg):
            t = s / samples_per_seg
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(pts[-1])
    return out


def tube(part, points, radius_fn, weight_fn, mat_fn, cols=12, up_hint=Vector((0, -1, 0)), cap_start=False, cap_end=True, squash=1.0, cap_mat=None):
    """Loft an elliptical tube along a polyline. radius_fn(s) -> r or (rx, ry); s in [0,1] by arc length."""
    frames = path_frames(points, up_hint)
    L = [0.0]
    for a, b in zip(points, points[1:]):
        L.append(L[-1] + (b - a).length)
    tot = L[-1] or 1.0
    rings, wts = [], []
    for (p, t, side, nrm), l in zip(frames, L):
        s = l / tot
        r = radius_fn(s)
        rx, ry = (r, r * squash) if not isinstance(r, tuple) else r
        ring = []
        for c in range(cols):
            a = 2 * math.pi * c / cols
            ring.append(p + side * math.cos(a) * rx + nrm * math.sin(a) * ry)
        rings.append(ring)
        wd = weight_fn(s, p)
        wts.append([wd] * cols)
    return loft_rings(part, rings, wts, lambda r, c: mat_fn(L[min(r, len(L) - 1)] / tot), wrap=True,
                      cap_start=cap_start, cap_end=cap_end, cap_mat=cap_mat, flip=False)


# ---------------------------------------------------------------- rig utilities

def pose_quat(pb, rot_deg):
    """Armature-frame euler delta (deg, XYZ) -> pose-bone local quaternion."""
    R = Euler([math.radians(a) for a in rot_deg], "XYZ").to_quaternion()
    B = pb.bone.matrix_local.to_quaternion()
    return B.inverted() @ R @ B


def pose_loc(pb, loc):
    B = pb.bone.matrix_local.to_quaternion()
    return B.inverted() @ Vector(loc)


def apply_pose(arm, pose, world_bones=()):
    """pose: {bone: (rx, ry, rz)} degrees in armature frame (relative to the parent), plus optional {bone+'@loc': (x,y,z)}.
    Bones in world_bones are solved last in *armature space*: {bone: (rx, ry, rz)} is the absolute rotation from rest
    (Euler order ZYX, i.e. Z applied first), {bone@loc} a world offset of the bone head, and {bone@abs} + {bone@absw}
    (w, 0, 0) blend the head towards an absolute armature-space position (e.g. a dropped staff)."""
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    for k, v in pose.items():
        b = k.split("@")[0]
        if b in world_bones:
            continue
        if k.endswith("@loc"):
            pb = arm.pose.bones[b]
            pb.location = pose_loc(pb, v)
        else:
            pb = arm.pose.bones[k]
            pb.rotation_quaternion = pose_quat(pb, v)
    if world_bones:
        bpy.context.view_layer.update()
        for b in world_bones:
            pb = arm.pose.bones[b]
            cur = pb.matrix.translation.copy()
            off = Vector(pose.get(b + "@loc", (0, 0, 0)))
            w = pose.get(b + "@absw", (0, 0, 0))[0]
            if w > 0:
                cur = cur.lerp(Vector(pose.get(b + "@abs", (0, 0, 0))), min(1.0, w))
            R = Euler([math.radians(a) for a in pose.get(b, (0, 0, 0))], "ZYX").to_matrix()
            rest = pb.bone.matrix_local.to_3x3()
            pb.matrix = Matrix.Translation(cur + off) @ (R @ rest).to_4x4()
            bpy.context.view_layer.update()


def blend_pose(a, b, t):
    keys = set(a) | set(b)
    out = {}
    for k in keys:
        va = a.get(k, (0, 0, 0)); vb = b.get(k, (0, 0, 0))
        out[k] = tuple(lerp(x, y, t) for x, y in zip(va, vb))
    return out


def add_pose(a, b, f=1.0):
    out = dict(a)
    for k, v in b.items():
        va = out.get(k, (0, 0, 0))
        out[k] = tuple(x + y * f for x, y in zip(va, v))
    return out


def ease_io(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def ease_out(t, p=3):
    t = min(1, max(0, t))
    return 1 - (1 - t) ** p


def ease_in(t, p=2):
    t = min(1, max(0, t))
    return t ** p


def keyed_track(keys, t, ease=ease_io):
    """keys = [(time, pose), ...] -> pose at t (eased between keys)."""
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, p0), (t1, p1) in zip(keys, keys[1:]):
        if t <= t1:
            return blend_pose(p0, p1, ease((t - t0) / (t1 - t0) if t1 > t0 else 1))
    return keys[-1][1]


def bake_action(arm, name, duration, fps, pose_fn, bones, world_bones=()):
    """Create an action and key every frame (body bones only) from pose_fn(t)."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    nframes = int(math.ceil(duration * fps - 1e-6))
    for f in range(nframes + 1):
        t = f / fps
        apply_pose(arm, pose_fn(t), world_bones)
        for bn in bones:
            pb = arm.pose.bones[bn]
            pb.keyframe_insert("rotation_quaternion", frame=f)
            pb.keyframe_insert("location", frame=f)
    try:
        act.use_frame_range = True
        act.frame_start = 0
        act.frame_end = nframes
    except Exception as e:
        print("frame range", e)
    return act


# ---------------------------------------------------------------- review renders

def render_view(name, target, distance, yaw, pitch, res=(960, 720), vfov=None, lens=None, ortho_scale=None):
    """aa.setup_preview + optional vertical-FOV camera, render, clean up. Returns path."""
    cam = aa.setup_preview(target=target, distance=distance, yaw_deg=yaw, pitch_deg=pitch, res=res)
    if vfov:
        cam.data.sensor_fit = "VERTICAL"
        cam.data.sensor_height = 24.0
        cam.data.lens = 12.0 / math.tan(math.radians(vfov) / 2)
    if lens:
        cam.data.lens = lens
    if ortho_scale:
        cam.data.type = "ORTHO"; cam.data.ortho_scale = ortho_scale
    sc = bpy.context.scene
    try:
        sc.eevee.taa_render_samples = 32
    except Exception:
        pass
    os.makedirs(aa.PREVIEW_DIR, exist_ok=True)
    path = os.path.join(aa.PREVIEW_DIR, name + ".png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for o in list(bpy.data.objects):
        if o.name.startswith("AAPREV_"):
            bpy.data.objects.remove(o, do_unlink=True)
    print("AA_PREVIEW", path)
    return path


def composite(paths, out_path, cols, labels=None):
    """Tile PNGs (same size) into a sheet using Blender image pixels (numpy)."""
    import numpy as np
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        arr = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
        imgs.append(arr)
        bpy.data.images.remove(im)
    h, w = imgs[0].shape[:2]
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.zeros((rows * h, cols * w, 4), dtype=np.float32); sheet[..., 3] = 1
    for i, a in enumerate(imgs):
        r, c = divmod(i, cols)
        rr = rows - 1 - r  # blender pixel rows start at bottom
        sheet[rr * h:(rr + 1) * h, c * w:(c + 1) * w] = a
    out = bpy.data.images.new("AA_sheet", cols * w, rows * h, alpha=True)
    out.pixels = sheet.ravel().tolist()
    out.filepath_raw = out_path
    out.file_format = "PNG"
    out.save()
    bpy.data.images.remove(out)
    return out_path


# ---------------------------------------------------------------- GLB inspection / patching

def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, length = struct.unpack_from("<4sII", data, 0)
    off = 12
    js, binc = None, b""
    while off < length:
        clen, ctype = struct.unpack_from("<I4s", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b"JSON":
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == b"BIN\x00":
            binc = chunk
        off += 8 + clen
    return js, binc


def write_glb(path, js, binc):
    jb = json.dumps(js, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    bb = binc + b"\x00" * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(jb) + (8 + len(bb) if bb else 0)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(jb), b"JSON")); f.write(jb)
        if bb:
            f.write(struct.pack("<I4s", len(bb), b"BIN\x00")); f.write(bb)


def strip_anim_channels(path, node_name_filter):
    """Remove animation channels that target nodes whose name matches filter(name) -> True. Returns removed count."""
    js, binc = read_glb(path)
    names = {i: n.get("name", "") for i, n in enumerate(js.get("nodes", []))}
    removed = 0
    for anim in js.get("animations", []):
        keep_ch = []
        for ch in anim["channels"]:
            nd = ch["target"].get("node")
            if nd is not None and node_name_filter(names.get(nd, "")):
                removed += 1
                continue
            keep_ch.append(ch)
        used = sorted({ch["sampler"] for ch in keep_ch})
        remap = {o: i for i, o in enumerate(used)}
        anim["samplers"] = [anim["samplers"][o] for o in used]
        for ch in keep_ch:
            ch["sampler"] = remap[ch["sampler"]]
        anim["channels"] = keep_ch
    write_glb(path, js, binc)
    return removed
