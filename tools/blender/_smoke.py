"""Headless Blender smoke test: procedural mesh + material, EEVEE preview render, Cycles bake check, GLB export.
Run: blender --background --factory-startup --python tools/blender/_smoke.py -- <outdir>
"""
import bpy, sys, os, time, bmesh

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = argv[0] if argv else os.path.join(os.getcwd(), "tools", "blender", "_cache")
os.makedirs(out, exist_ok=True)
log = {}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
log["engines"] = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]

# mesh
bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 1))
ob = bpy.context.active_object
bev = ob.modifiers.new("bev", "BEVEL"); bev.width = 0.08; bev.segments = 3
sub = ob.modifiers.new("sub", "SUBSURF"); sub.levels = 2
tex = bpy.data.textures.new("n", "CLOUDS"); tex.noise_scale = 0.6
dis = ob.modifiers.new("dis", "DISPLACE"); dis.texture = tex; dis.strength = 0.12
bpy.ops.object.shade_smooth()

mat = bpy.data.materials.new("stone"); mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
log["bsdf_inputs"] = [i.name for i in bsdf.inputs]
noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 6
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.18, 0.16, 0.2, 1); ramp.color_ramp.elements[1].color = (0.5, 0.46, 0.5, 1)
nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
ob.data.materials.append(mat)

bpy.ops.mesh.primitive_plane_add(size=20)
# light + camera
bpy.ops.object.light_add(type="SUN", location=(4, -4, 6)); sun = bpy.context.active_object
sun.data.energy = 4; sun.rotation_euler = (0.9, 0, 0.7)
bpy.ops.object.camera_add(location=(6, -6, 4.5)); cam = bpy.context.active_object
scene.camera = cam
con = cam.constraints.new("TRACK_TO"); con.target = ob
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.2, 0.35, 1)

scene.render.resolution_x = 640; scene.render.resolution_y = 480
for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH", "CYCLES"):
    if eng not in log["engines"]:
        continue
    try:
        scene.render.engine = eng
        if eng == "CYCLES":
            scene.cycles.samples = 16
        scene.render.filepath = os.path.join(out, f"smoke_{eng}.png")
        t = time.time(); bpy.ops.render.render(write_still=True)
        log[f"render_{eng}"] = round(time.time() - t, 2)
    except Exception as e:  # noqa
        log[f"render_{eng}"] = f"ERR {e}"

# cycles devices
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    devs = {}
    for ct in ("HIP", "OPTIX", "CUDA", "ONEAPI", "METAL"):
        try:
            prefs.compute_device_type = ct
            prefs.get_devices()
            devs[ct] = [d.name for d in prefs.devices]
        except Exception as e:  # noqa
            devs[ct] = f"n/a"
    log["cycles_devices"] = devs
except Exception as e:  # noqa
    log["cycles_devices"] = f"ERR {e}"

# export
bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
try:
    t = time.time()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "smoke.glb"), export_format="GLB", use_selection=True, export_apply=True)
    log["export"] = round(time.time() - t, 2)
except Exception as e:  # noqa
    log["export"] = f"ERR {e}"
import json
print("SMOKE_RESULT " + json.dumps(log))
