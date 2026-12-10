"""ARCANE ASCENSION — shared Blender helpers (Blender 5.2 LTS, headless).

Usage from a build script (run with:  blender --background --factory-startup --python tools/blender/<script>.py -- [args]):

    import sys, os
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
    import aa_common as aa

Conventions (see docs/TECHNICAL_DESIGN.md §Assets):
  * 1 unit = 1 m, Z up in Blender (exporter converts to Y up), object origin at ground centre, front = -Y in Blender (+Z in glTF).
  * Materials are *named slots* that the game replaces with its own shaders. Use aa.mat("M_Stone") etc.
    Blender-side materials are only previews — do not bake textures per asset unless it is a hero asset.
  * Vertex colour layer "Col" (exported as COLOR_0):  R = ambient occlusion (1 = open), G = edge wear / convexity (1 = sharp exposed edge),
    B = moss / dirt mask (1 = fully mossy), A = emissive mask (1 = glows).
  * One GLB may contain several named root objects (modules/variants). Custom properties on objects are exported as glTF extras.
"""
import bpy, bmesh, os, sys, math, random, json
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
MODELS_DIR = os.path.join(ROOT, "public", "assets", "models")
PREVIEW_DIR = os.path.join(ROOT, "tools", "blender", "_cache", "previews")

# name -> (base colour, metallic, roughness, emission colour, emission strength)  — preview only, game overrides by name.
MATERIALS = {
    "M_Stone":        ((0.36, 0.33, 0.37), 0.0, 0.85, None, 0),      # weathered ruin masonry (walls, pillars, arches)
    "M_StoneDark":    ((0.20, 0.18, 0.22), 0.0, 0.9, None, 0),       # basalt / shadowed foundations / golem body
    "M_StoneFloor":   ((0.42, 0.38, 0.40), 0.0, 0.8, None, 0),       # flagstones, stairs, plinth tops
    "M_Rock":         ((0.27, 0.24, 0.27), 0.0, 0.95, None, 0),      # natural cliff rock, island undersides, boulders
    "M_Gold":         ((0.83, 0.60, 0.25), 1.0, 0.38, None, 0),      # ornamental bronze/gold trims
    "M_Metal":        ((0.30, 0.31, 0.36), 1.0, 0.5, None, 0),       # dark iron
    "M_Crystal":      ((0.55, 0.35, 0.95), 0.0, 0.12, (0.5, 0.25, 1.0), 2.5),   # amethyst mana crystal (emissive)
    "M_CrystalCore":  ((0.9, 0.8, 1.0), 0.0, 0.2, (0.8, 0.6, 1.0), 8.0),         # glowing enemy/device core
    "M_Rune":         ((0.9, 0.7, 0.4), 0.0, 0.4, (1.0, 0.7, 0.3), 4.0),         # glowing engraved runes / sigils
    "M_ClothRed":     ((0.42, 0.07, 0.08), 0.0, 0.9, None, 0),       # banners
    "M_ClothBlue":    ((0.13, 0.16, 0.34), 0.0, 0.85, None, 0),      # mage robe
    "M_ClothDark":    ((0.07, 0.06, 0.10), 0.0, 0.9, None, 0),       # hood interior, dark trims
    "M_Leather":      ((0.22, 0.14, 0.10), 0.0, 0.7, None, 0),
    "M_Wood":         ((0.28, 0.19, 0.13), 0.0, 0.8, None, 0),
    "M_Moss":         ((0.22, 0.30, 0.12), 0.0, 0.95, None, 0),      # explicit moss/vine geometry
    "M_Leaf":         ((0.25, 0.36, 0.14), 0.0, 0.8, None, 0),
    "M_Void":         ((0.02, 0.01, 0.04), 0.0, 0.6, (0.4, 0.1, 0.8), 1.5),      # rift erosion bodies
    "M_Ethereal":     ((0.6, 0.8, 1.0), 0.0, 0.3, (0.5, 0.8, 1.0), 3.0),         # wisp bodies
}


def argv():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def reset():
    """Empty scene, metric units."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    return sc


def mat(name):
    """Get/create a named preview material (the game swaps it for its own shader by name)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    col, metal, rough, emi, emi_s = MATERIALS.get(name, ((0.8, 0.0, 0.8), 0.0, 0.5, None, 0))
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if emi:
        bsdf.inputs["Emission Color"].default_value = (*emi, 1)
        bsdf.inputs["Emission Strength"].default_value = emi_s
    # multiply base colour by vertex-colour AO (R) so previews show the baked masks
    try:
        vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 0.85
        rgb = nt.nodes.new("ShaderNodeRGB"); rgb.outputs[0].default_value = (*col, 1)
        comb = nt.nodes.new("ShaderNodeCombineColor")
        nt.links.new(vc.outputs["Color"], sep.inputs["Color"])
        for k in ("Red", "Green", "Blue"):
            nt.links.new(sep.outputs["Red"], comb.inputs[k])
        nt.links.new(rgb.outputs[0], mix.inputs["A"])
        nt.links.new(comb.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    except Exception as e:  # preview nicety only
        print("aa.mat preview AO link skipped:", e)
    return m


def obj_from_bmesh(bm, name, material="M_Stone", smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if material:
        me.materials.append(mat(material))
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def select_only(ob):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_modifiers(ob):
    select_only(ob)
    for m in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e:
            print("modifier apply failed", ob.name, m.name, e)
            ob.modifiers.remove(m)


def join(objs, name):
    """Join objects into one mesh object (keeps material slots)."""
    objs = [o for o in objs if o is not None]
    select_only(objs[0])
    for o in objs:
        o.select_set(True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def apply_transform(ob, location=True, rotation=True, scale=True):
    select_only(ob)
    bpy.ops.object.transform_apply(location=location, rotation=rotation, scale=scale)


def fbm(p, octaves=4, scale=1.0, lacunarity=2.0, gain=0.5):
    """Deterministic fractal noise in [-1, 1] (mathutils.noise)."""
    v, amp, f, tot = 0.0, 1.0, scale, 0.0
    for _ in range(octaves):
        v += amp * noise.noise(Vector(p) * f)
        tot += amp
        amp *= gain
        f *= lacunarity
    return v / tot


def displace_noise(ob, strength=0.05, scale=1.5, octaves=3, seed=0.0, along_normal=True):
    """Organic surface breakup. Call after bevel/subdivision are applied."""
    me = ob.data
    off = Vector((seed * 13.7, seed * 7.3, seed * 3.1))
    me.calc_loop_triangles()
    normals = [v.normal.copy() for v in me.vertices]
    for v, n in zip(me.vertices, normals):
        d = fbm(v.co + off, octaves, scale) * strength
        v.co += (n if along_normal else Vector((0, 0, 1))) * d
    me.update()


def chip_edges(bm, amount=0.06, prob=0.35, rng=None):
    """Randomly push sharp-edge vertices inward to fake chipped/broken stone edges. Call on a bmesh before bevel."""
    rng = rng or random.Random(1)
    for v in bm.verts:
        if len(v.link_faces) >= 3 and rng.random() < prob:
            v.co -= v.normal * amount * rng.uniform(0.3, 1.0)


def compute_masks(ob, ao_samples=24, ao_dist=2.5, moss=0.5, moss_scale=0.45, emissive_materials=("M_Crystal", "M_CrystalCore", "M_Rune", "M_Void", "M_Ethereal"), seed=0.0, ground_ao=True):
    """Bake per-vertex masks into colour attribute "Col" (R=AO, G=edge wear, B=moss, A=emissive).
    AO uses BVH ray casting (self-occlusion + an implicit ground plane at z=0). Works on the evaluated mesh as-is.
    """
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    bm.normal_update()
    bvh = BVHTree.FromBMesh(bm)
    rng = random.Random(1234)
    dirs = []
    for _ in range(ao_samples):  # cosine-ish hemisphere samples in tangent space
        u, v = rng.random(), rng.random()
        r = math.sqrt(u); th = 2 * math.pi * v
        dirs.append(Vector((r * math.cos(th), r * math.sin(th), math.sqrt(max(0.0, 1 - u)))))
    ao = []; wear = []
    for v in bm.verts:
        n = v.normal if v.normal.length > 0 else Vector((0, 0, 1))
        t = n.orthogonal().normalized(); b = n.cross(t)
        o = v.co + n * 0.01
        occ = 0.0
        for d in dirs:
            w = t * d.x + b * d.y + n * d.z
            hit = bvh.ray_cast(o, w, ao_dist)
            if hit[0] is not None:
                occ += 1.0 - (hit[3] / ao_dist) * 0.7
            elif ground_ao and w.z < -0.05:
                tz = -o.z / w.z
                if 0 < tz < ao_dist:
                    occ += 1.0 - (tz / ao_dist) * 0.7
        ao.append(max(0.0, 1.0 - occ / ao_samples))
        # convexity: neighbours lying below the tangent plane => convex / exposed edge
        c = 0.0
        if v.link_edges:
            for e in v.link_edges:
                ov = e.other_vert(v)
                dv = ov.co - v.co
                L = dv.length
                if L > 1e-6:
                    c += -n.dot(dv) / L
            c /= len(v.link_edges)
        wear.append(min(1.0, max(0.0, c * 2.2)))
    world = ob.matrix_world
    off = Vector((seed * 5.1 + 3.3, seed * 2.7 - 1.9, seed * 9.2))
    mossv = []
    for i, v in enumerate(bm.verts):
        n = v.normal
        wp = world @ v.co
        up = max(0.0, n.z)
        cav = 1.0 - ao[i]
        m = (up * 0.75 + cav * 0.6) * moss + fbm(wp * moss_scale + off, 4, 1.0) * 0.55
        mossv.append(min(1.0, max(0.0, (m - 0.25) * 2.2)))
    # write to face-corner colour attribute
    name = "Col"
    attr = me.color_attributes.get(name)
    if attr:
        me.color_attributes.remove(attr)
    attr = me.color_attributes.new(name, "BYTE_COLOR", "CORNER")
    emis_slots = {i for i, m in enumerate(me.materials) if m and m.name in emissive_materials}
    bm.free()
    for poly in me.polygons:
        e = 1.0 if poly.material_index in emis_slots else 0.0
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            attr.data[li].color = (ao[vi], wear[vi], mossv[vi], e)
    me.color_attributes.active_color = attr
    try:
        me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
    except Exception:
        pass
    return ob


def set_extras(ob, **props):
    """Custom properties → glTF extras (sockets, footprint, tags …)."""
    for k, v in props.items():
        ob[k] = json.dumps(v) if isinstance(v, (dict, list)) else v


def add_empty(name, location, parent=None, **props):
    """Socket / marker empty (exported as an empty node). Name sockets 'SOCKET_<type>_<n>'."""
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.3
    e.location = location
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    set_extras(e, **props)
    return e


def tri_count(objs):
    n = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type == "MESH":
            me = o.evaluated_get(dg).to_mesh()
            me.calc_loop_triangles()
            n += len(me.loop_triangles)
    return n


def export_glb(path, objs=None, animations=False, apply=True):
    """Export selected objects (or whole scene) to GLB with vertex colours + extras. path relative to public/assets/models allowed."""
    if not os.path.isabs(path):
        path = os.path.join(MODELS_DIR, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if objs is not None:
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for o in objs:
            o.select_set(True)
            for c in o.children_recursive:
                c.select_set(True)
    kw = dict(filepath=path, export_format="GLB", use_selection=objs is not None, export_apply=apply and not animations,
              export_extras=True, export_yup=True, export_texcoords=True, export_normals=True,
              export_materials="EXPORT", export_animations=animations, export_cameras=False, export_lights=False)
    # option names differ slightly between exporter versions — try the richest set first
    tries = [dict(export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True),
             dict(export_vertex_color="ACTIVE"), dict(export_colors=True), dict()]
    last = None
    for extra in tries:
        try:
            bpy.ops.export_scene.gltf(**kw, **extra)
            last = None
            break
        except TypeError as e:
            last = e
    if last:
        raise last
    size = os.path.getsize(path)
    print(f"AA_EXPORT {os.path.relpath(path, ROOT)} {size/1024:.1f} KB")
    return path


def setup_preview(target=(0, 0, 1), distance=8.0, yaw_deg=35.0, pitch_deg=28.0, res=(960, 720), ortho=False, dusk=True):
    """Dusk light rig + camera for review renders (EEVEE)."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    for o in list(bpy.data.objects):
        if o.name.startswith("AAPREV_"):
            bpy.data.objects.remove(o, do_unlink=True)
    w = bpy.data.worlds.get("AAPREV_World") or bpy.data.worlds.new("AAPREV_World")
    sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.32, 0.26, 0.42, 1) if dusk else (0.5, 0.55, 0.65, 1)
    bg.inputs[1].default_value = 0.9
    sun_d = bpy.data.lights.new("AAPREV_Sun", "SUN"); sun_d.energy = 5.0; sun_d.color = (1.0, 0.72, 0.5); sun_d.angle = math.radians(3)
    sun = bpy.data.objects.new("AAPREV_Sun", sun_d); sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(62), 0, math.radians(125))
    fill_d = bpy.data.lights.new("AAPREV_Fill", "SUN"); fill_d.energy = 1.0; fill_d.color = (0.55, 0.6, 1.0)
    fill = bpy.data.objects.new("AAPREV_Fill", fill_d); sc.collection.objects.link(fill)
    fill.rotation_euler = (math.radians(50), 0, math.radians(-70))
    try:
        sun_d.use_shadow = True
        sc.eevee.use_gtao = True
    except Exception:
        pass
    # ground
    gm = bpy.data.meshes.new("AAPREV_Ground"); bmg = bmesh.new()
    bmesh.ops.create_grid(bmg, x_segments=1, y_segments=1, size=60); bmg.to_mesh(gm); bmg.free()
    g = bpy.data.objects.new("AAPREV_Ground", gm); sc.collection.objects.link(g)
    gmat = bpy.data.materials.get("AAPREV_GroundMat") or bpy.data.materials.new("AAPREV_GroundMat")
    gmat.use_nodes = True
    next(n for n in gmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.2, 0.19, 0.21, 1)
    gm.materials.append(gmat)
    cam_d = bpy.data.cameras.new("AAPREV_Cam"); cam = bpy.data.objects.new("AAPREV_Cam", cam_d); sc.collection.objects.link(cam)
    cam_d.lens = 50
    if ortho:
        cam_d.type = "ORTHO"; cam_d.ortho_scale = distance
    t = Vector(target); yaw = math.radians(yaw_deg); pitch = math.radians(pitch_deg)
    cam.location = t + Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch))) * distance
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    return cam


def render_preview(name, **kw):
    """Render a review PNG to tools/blender/_cache/previews/<name>.png and return the path. Look at it with an image viewer/Read tool."""
    setup_preview(**kw)
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    path = os.path.join(PREVIEW_DIR, name + ".png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("AA_PREVIEW", path)
    # remove preview helpers so they are never exported
    for o in list(bpy.data.objects):
        if o.name.startswith("AAPREV_"):
            bpy.data.objects.remove(o, do_unlink=True)
    return path
