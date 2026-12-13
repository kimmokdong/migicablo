"""ARCANE ASCENSION — enemy pack #1 (rigid multi-part creatures, GPU-instanced in-engine).

Run:  blender --background --factory-startup --python tools/blender/build_enemies.py -- [--only id,id] [--no-render] [--no-export]
Out:  public/assets/models/enemies.glb + enemies.manifest.json, review renders in tools/blender/_cache/previews/
Deterministic: every random choice comes from a seeded random.Random.
"""
import sys, os, math, json, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy
from mathutils import Vector, Matrix, Euler
import aa_common as aa
import aa_enemy as ae
from aa_armor import plate, helm, pauldron, gauntlet
from aa_enemy2 import sweep
from aa_enemy import Part, shard, cluster, gem, uvsphere, band, boulder, block, loft, ring_pts, shell_patch, finish

ARGS = aa.argv()
ONLY = None
if "--only" in ARGS:
    ONLY = ARGS[ARGS.index("--only") + 1].split(",")
RENDER = "--no-render" not in ARGS
EXPORT = "--no-export" not in ARGS and ONLY is None

X = Vector((1, 0, 0)); Y = Vector((0, 1, 0)); Z = Vector((0, 0, 1))
CR, CORE, SD, ST, RK, GOLD, MET, RUNE, ETH = ("M_Crystal", "M_CrystalCore", "M_StoneDark", "M_Stone", "M_Rock",
                                              "M_Gold", "M_Metal", "M_Rune", "M_Ethereal")
META = {}  # id -> dict(hover=..)


def leg_crystal(part, hip, knee, foot, r=0.07, rng=None, upper=SD, lower=CR, sides=5, flat=1.0, hint=None):
    """절지동물의 넓적다리와 발톱은 무릎에서 서로 포개진다."""
    hip, knee, foot = Vector(hip), Vector(knee), Vector(foot)
    out = (knee-hip).normalized()
    down = (foot-knee).normalized()
    side = out.cross(down).normalized()
    joint = knee + Z*r*.86 + out*r*.29
    sweep(part, upper, [hip-out*r*.32, hip.lerp(joint,.41)+Z*r*.33, joint-out*r*.39, joint+out*r*.56],
          [r*f for f in (.8,.99,1.31,.8)], th=r*flat, normal=side, sides=sides, tip_end=False)
    sweep(part, lower, [joint-down*r*.42, joint+down*r*.3, joint.lerp(foot,.39)+out*r*.52,
          joint.lerp(foot,.78)+out*r*.49, foot], [r*f for f in (.71,1.22,1.02,.49,0)],
          th=[r*flat*f for f in (.68,1,.83,.37,0)], normal=side, sides=sides, mats=[upper,upper,lower,lower])


# ============================================================================================= SHARDLING
def build_shardling():
    eid = "shardling"; rng = random.Random(101)
    root = ae.make_root(eid)
    # body: hunched dark-stone carapace with side crystal outcrops
    p = Part(eid + "_body")
    # 뒤쪽으로 갈수록 짧아지는 세 장의 등판
    for k in range(3):
        f = 1-.108*k
        y = -.158+k*.185
        plate(p, SD, (0,y,.487-.048*k), [(-.136,.268,.145,0,.025),(-.052,.35,.206,.005,.058),
            (.026,.343,.223,.022,.052),(.146,.236,.165,.032,.016),(.202,.071,.084,.021,0)],
            scale=f, rot=(-.25,0,0), sides=10, mats=[SD,MET,SD,SD])
    for s in (-1, 1):
        shard(p, CR, (s * 0.24, -0.1, 0.5), (s * 1.0, -0.1, 0.55), 0.24, 0.05, rng=rng)
        shard(p, CR, (s * 0.2, 0.3, 0.42), (s * 0.7, 0.8, 0.4), 0.17, 0.04, rng=rng, sides=5)
    finish(p, root, (0, 0.05, 0.42), "bob", Z, 0.025, 4.0, 0.0, attack=dict(motion="lunge", axis=-Y, amp=0.22))
    # back spike cluster (the silhouette): fan of tall shards leaning back
    p = Part(eid + "_spikes"); rng = random.Random(102)
    b = Vector((0, 0.04, 0.6))
    shard(p, CR, b, (0, 0.3, 1), 0.52, 0.11, rng=rng, sides=6)
    for sgn in (-1, 1):
        shard(p, CR, b + Vector((sgn * 0.1, -0.08, -0.02)), (sgn * 0.6, 0.05, 1), 0.4, 0.09, rng=rng)
        shard(p, CR, b + Vector((sgn * 0.1, 0.16, -0.05)), (sgn * 0.55, 0.8, 0.7), 0.34, 0.08, rng=rng)
    shard(p, CR, b + Vector((0, 0.24, -0.06)), (0, 1, 0.5), 0.3, 0.07, rng=rng)
    finish(p, root, b, "wobble", Z, 0.07, 1.4, 0.2, attack=dict(motion="swing", axis=X, amp=0.25))
    # head: angular stone face, glowing eye-core, crystal brow horns + mandible fangs
    p = Part(eid + "_head"); rng = random.Random(103)
    plate(p, ST, (0,-.396,.459), [(-.135,.106,.121,0,.026),(-.018,.219,.167,0,.035),
        (.072,.231,.156,.015,.016),(.148,.163,.138,.029,.02),(.181,.083,.076,.052,0)], sides=10)
    for s in (-1,1):
        sweep(p, SD, [(s*x,y,z) for x,y,z in [(.17,-.384,.487),(.209,-.483,.422),
              (.21,-.575,.357),(.153,-.646,.313),(.06,-.673,.348)]],
              [.037,.066,.051,.036,0], normal=X, sides=6, mats=[SD,SD,MET,CR])
    # 눈을 감싸는 금속 고리와 겹친 눈썹 껍질
    band(p, GOLD, (0, -0.553, 0.47), -Y, 0.094, 0.024, 0.033, segs=10)
    gem(p, CORE, (0, -0.54, 0.47), 0.083, subdiv=2, scale=(1.06, 0.7, 0.95), smooth=True)
    for s in (-1, 1):
        shard(p, MET, (s * 0.01, -0.548, 0.535), (s, 0.5, 0.48), 0.175, 0.038, sides=4)
    for s in (-1, 1):
        shard(p, CR, (s * 0.08, -0.47, 0.55), (s * 0.55, -0.45, 0.75), 0.2, 0.04, rng=rng, sides=5)   # brow horns
        shard(p, CR, (s * 0.07, -0.5, 0.36), (-s * 0.25, -1, -0.55), 0.15, 0.03, rng=rng, sides=4)  # fangs
    finish(p, root, (0, -0.25, 0.45), "swing", Z, 0.1, 0.6, 0.0, attack=dict(motion="swing", axis=X, amp=-0.5))
    # legs
    for nm, sx, y, ph in (("legFL", -1, -0.2, 0.0), ("legFR", 1, -0.2, 0.5), ("legBL", -1, 0.26, 0.5), ("legBR", 1, 0.26, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(110 + int(ph * 10) + (sx + 1) * 3)
        hip = Vector((sx * 0.2, y, 0.36))
        boulder(p, SD, hip + Vector((sx * 0.03, 0, 0.02)), (0.1, 0.11, 0.09), rng=rng, subdiv=1, cuts=3)
        forward = -1 if y < 0 else 1
        knee = Vector((sx*.461, y+.047*forward, .387 if y<0 else .342))
        leg_crystal(p, hip, knee, (sx*.462, y+.198*forward, 0), r=.071)
        shard(p, CR, knee+Z*.08, (sx*.5,.61,.77), .17, .043, rng=rng, sides=5)
        finish(p, root, hip, "scuttle", X, 0.45, 2.0, ph)
    META[eid] = dict(hover=0.0)
    return root


# ============================================================================================= DARTLING
def build_dartling():
    eid = "dartling"; rng = random.Random(201)
    root = ae.make_root(eid)
    p = Part(eid + "_body")
    # hull: hexagonal cross-sections lofted nose(-Y) -> tail(+Y)
    st = [(-0.46, 0.07, 0.05, 0.04, 0.30), (-0.28, 0.15, 0.11, 0.07, 0.31), (-0.05, 0.19, 0.14, 0.08, 0.32),
          (0.18, 0.15, 0.11, 0.07, 0.31), (0.36, 0.08, 0.06, 0.04, 0.30)]
    rings = []
    for y, hw, top, bot, zc in st:
        pts = [(0, top), (hw * 0.75, top * 0.35), (hw, -bot * 0.3), (0, -bot), (-hw, -bot * 0.3), (-hw * 0.75, top * 0.35)]
        rings.append([Vector((x * 1.25, y, zc + z * 1.3)) for x, z in pts])
    loft(p, SD, rings, tip_start=(0, -0.52, 0.30), tip_end=(0, 0.42, 0.31))
    # arrowhead crystal nose blade
    shard(p, CR, (0, -0.4, 0.31), (0, -1, 0.04), 0.5, 0.16, sides=4, tip=0.55, taper=0.8, flat=0.35, rng=rng, hint=Z, jitter=0.05, tip_offset=0.0, chamfer=False)
    # core stripe along the spine + eyes
    srings = []
    for y, hw, top, bot, zc in st[:4]:
        w = 0.035 if y > -0.4 else 0.02
        c = Vector((0, y, zc + top + 0.005))
        srings.append([c + Vector((0, 0, 0.03)), c + Vector((w, 0, 0)), c + Vector((0, 0, -0.02)), c + Vector((-w, 0, 0))])
    loft(p, CORE, srings, tip_start=(0, -0.5, 0.36), tip_end=(0, 0.32, 0.41))
    for s in (-1, 1):
        gem(p, CORE, (s * 0.1, -0.33, 0.37), 0.035, subdiv=1, scale=(0.8, 1.6, 0.6))
        # dorsal saw: small crystal blades raked back either side of the stripe
        for k, y in enumerate((-0.2, 0.0, 0.18)):
            shard(p, CR, (s * 0.06, y, 0.42 - k * 0.01), (s * 0.35, 1, 0.55), 0.2 - k * 0.03, 0.035, sides=4, flat=0.4, rng=rng, hint=Z)
    finish(p, root, (0, 0, 0.32), "bob", Z, 0.02, 6.0, 0.0, attack=dict(motion="lunge", axis=-Y, amp=0.4))
    # swept fins
    for s, nm in ((-1, "finL"), (1, "finR")):
        p = Part(f"{eid}_{nm}"); rng = random.Random(210 + s)
        piv = Vector((s * 0.16, -0.12, 0.36))
        pts = [piv, piv + Vector((s * 0.2, 0.18, 0.03)), piv + Vector((s * 0.36, 0.42, 0.07)), piv + Vector((s * 0.46, 0.68, 0.1))]
        pts.insert(3,piv+Vector((s*.421,.548,.108)))
        sweep(p, CR, pts, [.084,.156,.131,.072,0], th=[.032,.039,.028,.021,0],
              normal=Z, sides=6, cup=.22, twist=.36*s)
        sweep(p, SD, [v+Z*.018 for v in pts], [.068,.091,.051,.025,0],
              th=[.038,.052,.037,.018,0], normal=Z, sides=5, cup=.27)
        shard(p, CR, piv + Vector((s * 0.12, 0.05, -0.02)), (s * 0.7, 1, -0.1), 0.38, 0.04, sides=4, flat=0.3, rng=rng, hint=Z)
        finish(p, root, piv, "swing", Y * s, 0.12, 1.6, 0.0, attack=dict(motion="swing", axis=Z * s, amp=0.4))
    # blade legs
    for nm, sx, front, ph in (("legFL", -1, True, 0.0), ("legFR", 1, True, 0.5), ("legBL", -1, False, 0.5), ("legBR", 1, False, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(220 + int(ph * 10) + sx)
        if front:
            hip = Vector((sx * 0.13, -0.22, 0.26)); knee = Vector((sx * 0.33, -0.3, 0.34)); foot = Vector((sx * 0.36, -0.5, 0.0))
        else:
            hip = Vector((sx * 0.12, 0.14, 0.26)); knee = Vector((sx * 0.3, 0.22, 0.3)); foot = Vector((sx * 0.34, 0.42, 0.0))
        leg_crystal(p, hip, knee, foot, r=0.05, rng=rng, flat=0.5, sides=4, hint=X * sx)
        finish(p, root, hip, "scuttle", X, 0.55, 3.4, ph)
    # tail blade
    p = Part(eid + "_tail"); rng = random.Random(230)
    piv = Vector((0, 0.36, 0.32))
    shard(p, CR, piv, (0, 1, 0.12), 0.26, 0.06, sides=4, flat=0.35, rng=rng, hint=Z, tip=0.5, jitter=0.05)
    for s in (-1, 1):
        shard(p, CR, piv + Vector((s * 0.03, 0.05, 0.0)), (s * 0.6, 1, 0.1), 0.18, 0.04, sides=4, flat=0.3, rng=rng, hint=Z)
    finish(p, root, piv, "swing", Z, 0.22, 1.8, 0.25)
    META[eid] = dict(hover=0.0)
    return root


# ============================================================================================= GEODE
def build_geode():
    eid = "geode"; rng = random.Random(301)
    root = ae.make_root(eid)
    C = Vector((0, 0, 0.84)); R = 0.74
    # glowing interior: crystal core + radiating shards poking out of the cracks
    p = Part(eid + "_core")
    gem(p, CORE, C + Vector((0, -0.05, 0)), 0.3, subdiv=1)
    for k in range(16):
        a = k * 2.39996 + 0.3; zt = -0.55 + 1.3 * (k + 0.5) / 16
        d = Vector((math.cos(a) * math.sqrt(max(0, 1 - zt * zt)), math.sin(a) * math.sqrt(max(0, 1 - zt * zt)), zt))
        shard(p, CR, C + d * 0.15, d, rng.uniform(0.6, 0.95), 0.08, sides=5, rng=rng)
    finish(p, root, C, "pulse", Z, 0.04, 0.8, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.08), ao_dist=0.6)
    # four thick boulder plates; wide front gap = "mouth"
    plates = (("plateFL", -math.radians(62), 0.0), ("plateFR", math.radians(62), 0.25),
              ("plateBL", -math.radians(132), 0.5), ("plateBR", math.radians(132), 0.75))
    for nm, ac, ph in plates:
        p = Part(f"{eid}_{nm}"); rng = random.Random(310 + int(ph * 8))
        front = abs(ac) < math.pi / 2
        hw = math.radians(36 if front else 31)
        half = lambda pol, hw=hw: hw * (0.62 + 0.38 * math.sin(pol))
        Rp = R * rng.uniform(0.95, 1.05)
        shell_patch(p, RK, C, Rp, Rp - 0.22, ac, half, math.radians(rng.uniform(18, 30)), math.radians(158), naz=4, npol=5, disp=0.12, disp_scale=1.3, seed=ph * 10 + 1, jitter=0.07)
        if front:
            s = 1 if ac>0 else -1
            for j in range(3):
                z = .29-.263*j
                sweep(p, RK, [C+Vector((s*x,y,z+dz)) for x,y,dz in
                    [(.566,-.265,.106),(.502,-.493,.046),(.407,-.636,-.009),
                     (.287,-.696,-.111),(.191,-.694,-.224)]],
                    [.113,.154,.123,.08,0], th=[.104,.118,.11,.069,0],
                    normal=Y, sides=6, mats=[RK,RK,SD,CR])
        # crystals erupting along the crack edges
        for k in range(3):
            pol = math.radians(rng.uniform(45, 110)); edge = rng.choice((-1, 1))
            a = ac + edge * half(pol) * 0.92
            d = Vector((math.sin(a) * math.sin(pol), -math.cos(a) * math.sin(pol), math.cos(pol)))
            shard(p, CR, C + d * (R - 0.05), (d + Vector((0, 0, 0.6))).normalized(), rng.uniform(0.22, 0.36), 0.05, sides=5, rng=rng)
        rd = Vector((math.sin(ac), -math.cos(ac), 0))
        piv = Vector((rd.x * 0.45, rd.y * 0.45, 0.32))
        finish(p, root, piv, "wobble", Z, 0.035, 0.45, ph,
               attack=dict(motion="swing", axis=Z.cross(rd), amp=0.5), ao_dist=0.8)
    for nm, sx, sy, ph in (("legFL", -1, -1, 0.0), ("legFR", 1, -1, 0.5), ("legBL", -1, 1, 0.5), ("legBR", 1, 1, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(330 + int(ph * 10) + sx)
        hip = Vector((sx * 0.44, sy * 0.38, 0.34))
        leg_crystal(p, hip, (sx*.624, sy*.5,.249), (sx*.543, sy*.616,0), r=.118, upper=RK, lower=SD, sides=7)
        for j in (-1,1):
            sweep(p, SD, [(sx*.58,sy*.521,.183),(sx*(.568+j*.057),sy*.595,.114),
                (sx*(.544+j*.073),sy*.636,.067),(sx*(.518+j*.073),sy*.732,.01)],
                [.053,.077,.065,0], normal=X, sides=5)
        finish(p, root, hip, "scuttle", X, 0.25, 1.1, ph)
    META[eid] = dict(hover=0.0)
    return root


# ============================================================================================= WISP
def flame_petal(part, mat, base_dir, base, length, curl, width, rng, lift=0.0):
    """Curved flame tongue: sweeps out from the core then curls upward to a point."""
    d = Vector(base_dir).normalized()
    pts = [base + Z * (-0.08 + lift),
           base + d * length * 0.35 + Z * (length * 0.12 + lift),
           base + d * length * 0.48 + Z * (length * 0.5 + lift),
           base + d * length * (0.48 - curl) + Z * (length * 0.88 + lift),
           base + d * length * (0.36 - curl * 1.6) + Z * (length * 1.15 + lift)]
    tangent = Z.cross(d)
    curve = []
    for i in range(9):
        t = i/8
        q = pts[:]
        while len(q)>1:
            q = [a.lerp(b,t) for a,b in zip(q,q[1:])]
        curve.append(q[0] + tangent * (length*.32*math.sin(t*4.5)*t))
    sweep(part, mat, curve, [width*f for f in (.31,.66,.95,1.08,.946,.71,.447,.225,0)],
          th=[width*f for f in (.15,.24,.31,.33,.25,.18,.124,.067,0)], normal=d-Z*.45,
          sides=6, cup=.3, twist=.75, smooth=True)


def build_wisp():
    eid = "wisp"; rng = random.Random(401)
    root = ae.make_root(eid)
    C = Vector((0, 0, 1.2))
    p = Part(eid + "_core")
    gem(p, ETH, C, 0.2, subdiv=2)
    gem(p, CORE, C + Vector((0, -0.15, 0.03)), 0.095, subdiv=1, scale=(1, 0.75, 1))
    for k, az in enumerate((70, 160, 250, 340)):
        a = math.radians(az); d = Vector((math.sin(a), -math.cos(a), 0))
        flame_petal(p, ETH, d, C + d * 0.08 + Z * 0.08, 0.3 + 0.06 * (k % 2), 0.12, 0.06, rng)
    finish(p, root, C, "bob", Z, 0.07, 0.6, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.12), ao_dist=0.4)
    petals = ((25, 0.62, 0.10, 0.13), (118, 0.5, 0.05, 0.11), (198, 0.7, 0.14, 0.12), (285, 0.44, 0.02, 0.10), (330, 0.36, 0.06, 0.08))
    for k, (az, ln, curl, wd) in enumerate(petals):
        p = Part(f"{eid}_petal{k}"); rng = random.Random(410 + k)
        a = math.radians(az)
        d = Vector((math.sin(a), -math.cos(a), 0))
        base = C + d * 0.17 + Z * (-0.02 * k)
        mat = CR if k in (1, 3) else ETH
        flame_petal(p, mat, d, base, ln, curl, wd, rng)
        finish(p, root, base, "orbit", Z, 0.05 + 0.015 * k, 0.16, k * 0.21, attack=dict(motion="lunge", axis=d, amp=0.12), ao_dist=0.4)
    # tail: trailing shards drifting behind/below
    p = Part(eid + "_tail"); rng = random.Random(420)
    tb = C + Vector((0, 0.05, -0.16))
    sweep(p, ETH, [tb+Vector(v) for v in [(0,0,0),(.032,.03,-.103),(.068,.081,-.21),
        (.045,.142,-.335),(-.068,.233,-.406),(-.155,.313,-.432)]],
        [.047,.086,.072,.051,.033,0], th=.038, sides=6, twist=.78, smooth=True)
    shard(p, ETH, tb + Vector((0.06, 0.05, 0.02)), (0.35, 0.7, -1), 0.34, 0.05, sides=4, rng=rng)
    shard(p, CR, tb + Vector((-0.06, 0.02, 0.02)), (-0.4, 0.5, -1), 0.28, 0.045, sides=4, rng=rng)
    shard(p, ETH, tb + Vector((0.0, 0.1, 0.03)), (0.05, 1, -0.6), 0.36, 0.05, sides=4, rng=rng)
    finish(p, root, tb, "wobble", Z, 0.16, 0.9, 0.3, ao_dist=0.4)
    for k, off in enumerate((Vector((0.2, 0.32, -0.42)), Vector((-0.24, 0.22, -0.6)))):
        p = Part(f"{eid}_mote{k}"); rng = random.Random(430 + k)
        gem(p, ETH, C + off, 0.045 - 0.01 * k, subdiv=0, scale=(1, 1, 1.6))
        finish(p, root, C + off, "bob", Z, 0.08, 0.7 + 0.2 * k, 0.4 * k, ao_dist=0.2)
    META[eid] = dict(hover=1.2)
    return root


# ============================================================================================= RING ORB
def build_ringorb():
    eid = "ringOrb"; rng = random.Random(501)
    root = ae.make_root(eid)
    C = Vector((0, 0, 1.5)); r = 0.4
    p = Part(eid + "_orb")
    uvsphere(p, MET, C, r, segs=28, rings=16)
    for k in range(3):
        a = k * math.pi / 3
        band(p, GOLD, C, (math.cos(a), math.sin(a), 0), r, 0.015, 0.017, segs=24, smooth=True)
    band(p, GOLD, C, Z, r + 0.012, 0.05, 0.07, segs=28)                         # equator band
    band(p, GOLD, C + Vector((0, 0, 0.23)), Z, 0.335, 0.04, 0.05, segs=20)       # upper latitude band
    band(p, GOLD, C - Y * (r - 0.03), -Y, 0.19, 0.06, 0.08, segs=20)             # lens bezel
    band(p, MET, C - Y * (r - 0.02), -Y, 0.135, 0.05, 0.06, segs=16, teeth=8, tooth_h=0.02)  # iris shutter
    shard(p, CR, C+Z*(r-.05), Z, .32, .06, sides=6, rng=rng)
    for j in range(6):
        a = math.tau*(j+.5)/6
        d = X*math.cos(a)+Y*math.sin(a)
        sweep(p, GOLD, [C+d*x+Z*z for x,z in [(.355,.153),(.327,.283),(.216,.391),
              (.118,.437),(.053,.573)]], [.042,.074,.062,.031,0], th=.032,
              normal=Z.cross(d), sides=6)
    for s in (-1, 1):
        shard(p, CR, C + Vector((s * 0.06, 0.04, r - 0.07)), (s * 0.5, 0.3, 1), 0.18, 0.035, sides=5, rng=rng)
    band(p, GOLD, C - Z * (r - 0.02), Z, 0.12, 0.05, 0.06, segs=12)               # spike collar
    shard(p, CR, C - Z * (r - 0.08), -Z, 0.62, 0.09, sides=6, tip=0.6, taper=0.95, rng=rng, jitter=0.05, tip_offset=0.0)
    finish(p, root, C, "bob", Z, 0.06, 0.5, 0.0, attack=dict(motion="lunge", axis=Y, amp=0.12), ao_dist=0.5)
    p = Part(eid + "_lens")
    gem(p, CORE, C - Y * (r - 0.02), 0.13, subdiv=2, scale=(1, 0.45, 1))
    finish(p, root, C - Y * (r - 0.02), "pulse", Z, 0.08, 1.2, 0.0, attack=dict(motion="flare", axis=-Y, amp=0.06), ao_dist=0.3)
    rings = (("ringA", Euler((math.radians(28), math.radians(-12), 0)).to_matrix() @ Z, 0.66, "normal", 0.28, 7),
             ("ringB", Euler((0, math.radians(68), math.radians(20))).to_matrix() @ Z, 0.57, "vertical", -0.4, 5))
    for nm, n, rad, mode, spd, studs in rings:
        p = Part(f"{eid}_{nm}"); rng = random.Random(510 + studs)
        band(p, GOLD, C, n, rad, 0.075, 0.03, segs=32)
        band(p, GOLD, C, n, rad - 0.05, 0.015, 0.045, segs=20)    # inner lip
        u, w = ae.basis(n)
        for k in range(studs):
            a = math.tau * (k + 0.25) / studs
            rd = u * math.cos(a) + w * math.sin(a)
            gem(p, RUNE, C + rd * (rad + 0.04), 0.035, subdiv=0, scale=(1, 1, 1))
        axis = n if mode == "normal" else Z
        finish(p, root, C, "spin", axis, 0.0, spd, 0.0, ao_dist=0.3)
    META[eid] = dict(hover=1.5)
    return root


# ============================================================================================= SENTINEL
def build_sentinel():
    eid = "sentinel"; rng = random.Random(601)
    root = ae.make_root(eid)
    # legs
    for nm, sx, ph in (("legL", -1, 0.0), ("legR", 1, 0.5)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(610 + sx)
        hip = Vector((sx * 0.62, 0.05, 2.02))
        gem(p, RUNE, hip + Vector((0, 0, -0.02)), 0.16, subdiv=1)
        plate(p, ST, (sx*.64,.045,1.55), [(-.37,.238,.251,.012,0),(-.23,.289,.305,0,.04),
            (.093,.355,.38,0,.035),(.29,.361,.344,.023,0),(.392,.278,.3,.04,0)],
            rot=(0,-.09*sx,0), mats=[MET,ST,ST,SD])
        gem(p, RUNE, (sx*.66,.02,1.1), .182, subdiv=2, smooth=True)
        plate(p, SD, (sx*.68,0,0), [(.23,.32,.305,.043,0),(.345,.35,.361,.04,0),
            (.407,.36,.363,.042,0),(.66,.412,.412,.023,.055),(.925,.475,.477,.014,.085),
            (.991,.477,.479,.01,.081),(1.068,.33,.327,0,.033)], mats=[MET,GOLD,SD,SD,GOLD,MET])
        plate(p, ST, (sx*.67,-.362,1.04), [(-.48,.097,.098,-.023,.075),(-.235,.274,.155,-.034,.061),
            (.076,.345,.157,0,.046),(.19,.31,.132,.032,.05),(.269,.139,.086,.052,.022)], mats=[MET,ST,ST,GOLD])
        ae.sun_seal(p, (sx*.67,-.538,1.038), -Y, .212)
        # 발목 보호대 뒤에 뒤꿈치가 남고 앞쪽은 세 갈래로 갈라진다.
        plate(p, SD, (sx*.698,0,0), [(0,.407,.453,-.032,0),(.092,.466,.49,-.048,0),
            (.194,.46,.491,-.052,0),(.333,.383,.402,0,.044),(.412,.246,.279,.028,0)], mats=[MET,SD,ST,ST])
        for j in (-1,0,1):
            plate(p, ST, (sx*.706+.319*j,-.455+.054*abs(j),0),
                  [(0,.143,.31,0,0),(.083,.165,.35,0,0),(.211,.154,.33,.03,.046),(.294,.117,.24,.113,.04)],
                  sides=8, rot=(0,0,.154*j+.045*sx), mats=[MET,ST,ST])
        finish(p, root, hip, "scuttle", X, 0.2, 0.4, ph, moss=0.5, ao_dist=1.5)
    # pelvis + glowing spine gem in the waist gap
    p = Part(eid + "_pelvis"); rng = random.Random(620)
    plate(p, SD, (0,.05,2.24), [(-.23,.532,.341,0,.093),(-.104,.799,.462,0,.085),
        (.101,.852,.492,0,.077),(.176,.832,.48,0,.072),(.288,.592,.4,0,.046)], mats=[SD,MET,GOLD,SD])
    for s in (-1,1):
        plate(p, ST, (s*.674,.05,2.19), [(-.348,.215,.392,0,.065),(-.224,.292,.457,0,.05),
            (.119,.241,.429,0,0),(.204,.137,.329,.03,0)], rot=(0,-s*.337,0), mats=[MET,ST,ST])
    gem(p, RUNE, (0, 0.05, 2.6), 0.2, subdiv=1, scale=(1.3, 1, 0.8))
    finish(p, root, (0, 0.05, 2.24), "bob", Z, 0.03, 0.8, 0.0, moss=0.5, ao_dist=1.5)
    # 허리에서 쇄골까지 넓어지는 흉곽과 중심핵을 감싸는 갈비판
    p = Part(eid + "_torso"); rng = random.Random(630)
    tc = Vector((0, 0.08, 3.46))
    plate(p, ST, tc, [(-.839,.584,.416,0,.034),(-.684,.761,.506,.032,.053),
        (-.458,.809,.579,.033,.055),(-.09,1.046,.661,.019,.053),
        (.344,1.259,.715,.009,.062),(.559,1.202,.687,.036,.047),
        (.729,.93,.546,.052,.064),(.812,.643,.44,0,.056)], mats=[MET,SD,SD,ST,ST,ST,MET], sides=20)
    for s in (-1,1):
        for i in range(3):
            pts = [tc+Vector((s*(x+.11*i),y,z+.241*i)) for x,y,z in
                   [(.13,-.549,-.705),(.509,-.545,-.592),(.793,-.384,-.447),
                    (.932,-.063,-.306),(.764,.401,-.247)]]
            sweep(p, MET if i==0 else ST, pts,[.069,.138,.16,.12,0], th=.126, normal=Y, sides=7)
    for s in (-1, 1):   # crystals growing out of the upper back
        shard(p, CR, tc + Vector((s * 0.45, 0.55, 0.55)), (s * 0.4, 0.7, 1), 0.6, 0.11, rng=rng)
    fwd = Euler((0.12, 0, 0)).to_matrix() @ -Y
    cc = tc + fwd * 0.68 + Z * 0.05
    band(p, SD, cc - fwd * 0.04, fwd, 0.5, 0.2, 0.22, segs=16)
    band(p, GOLD, cc + fwd * 0.062, fwd, 0.58, 0.052, 0.05, segs=32)
    for s in (-1, 1):
        pts = [tc+Vector((s*x,y,z)) for x,y,z in [(.088,-.712,.332),(.42,-.69,.472),
               (.821,-.613,.593),(1.061,-.44,.711),(1.23,-.04,.791),(1.106,.419,.756)]]
        sweep(p, MET, pts,[.073,.143,.184,.182,.134,0], th=.135, normal=Z, sides=8)
        sweep(p, GOLD, [q+Vector((0,-.075,.09)) for q in pts], [.018,.044,.048,.043,.034,0],
              th=.038, normal=Z, sides=6)
    gem(p, CORE, cc + fwd * 0.02, 0.28, subdiv=2, scale=(1, 0.55, 1), rot=Euler((0.12, 0, 0)))
    gem(p, RUNE, tc + Z * 0.82 - Y * 0.15, 0.17, subdiv=1, scale=(1.2, 1, 0.7))   # neck gap glow
    finish(p, root, tc, "bob", Z, 0.04, 0.8, 0.1, attack=dict(motion="swing", axis=X, amp=-0.12), moss=0.6, ao_dist=2.0)
    # core ring mechanism (spins)
    p = Part(eid + "_coreRing"); rng = random.Random(640)
    band(p, GOLD, cc + fwd * 0.08, fwd, 0.41, 0.09, 0.08, segs=48, teeth=8, tooth_h=0.05)
    band(p, GOLD, cc + fwd * 0.1, fwd, 0.31, 0.025, 0.06, segs=32)
    u, w = ae.basis(fwd)
    for k in range(4):
        a = math.tau * k / 4 + 0.4
        gem(p, RUNE, cc + fwd * 0.13 + (u * math.cos(a) + w * math.sin(a)) * 0.41, 0.05, subdiv=0)
    finish(p, root, cc, "spin", fwd, 0.0, 0.22, 0.0, attack=dict(motion="flare", axis=fwd, amp=0.15), ao_dist=0.4)
    # head: craggy boulder sunk between the shoulders, one burning slit, crystal crest
    p = Part(eid + "_head"); rng = random.Random(650)
    hc = Vector((0, -0.42, 4.5))
    helm(p, hc, 1.055)
    shard(p, CR, hc + Vector((0.1, 0.12, 0.2)), (0.25, 0.5, 1), 0.42, 0.08, rng=rng)
    shard(p, CR, hc + Vector((-0.14, 0.15, 0.18)), (-0.5, 0.6, 0.8), 0.28, 0.06, rng=rng, sides=5)
    finish(p, root, hc + Vector((0, 0.15, -0.2)), "wobble", Z, 0.04, 0.35, 0.0, attack=dict(motion="swing", axis=X, amp=0.3), moss=0.5, ao_dist=1.0)
    # shoulders with large crystal growths
    for nm, sx, ph in (("shoulderL", -1, 0.0), ("shoulderR", 1, 0.5)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(660 + sx)
        sc = Vector((sx * 1.55, 0.05, 4.32))
        pauldron(p, sc, sx)
        b = sc + Vector((sx * 0.12, 0.05, 0.32))
        shard(p, CR, b, (sx * 0.35, 0.15, 1), 1.05, 0.17, rng=rng)
        shard(p, CR, b + Vector((sx * 0.22, -0.24, -0.02)), (sx * 0.8, -0.35, 0.8), 0.7, 0.12, rng=rng)
        shard(p, CR, b + Vector((sx * -0.2, 0.22, -0.03)), (sx * 0.1, 0.6, 1), 0.62, 0.11, rng=rng)
        shard(p, CR, b + Vector((sx * 0.32, 0.27, -0.05)), (sx * 1, 0.5, 0.5), 0.5, 0.09, rng=rng)
        shard(p, CR, b + Vector((sx * -0.12, -0.3, -0.04)), (sx * 0.2, -0.7, 0.9), 0.42, 0.08, rng=rng, sides=5)
        finish(p, root, sc, "bob", Z, 0.05, 0.4, ph, moss=0.6, ao_dist=1.5)
    # arms: upper arm + forearm + fist in one rigid part per side
    for nm, sx, ph in (("armL", -1, 0.5), ("armR", 1, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(670 + sx)
        piv = Vector((sx * 1.62, 0.05, 3.84))
        gem(p, RUNE, piv, 0.2, subdiv=2, smooth=True)
        elbow = Vector((sx * 1.72, .02, 2.78))
        plate(p, SD, (sx*1.677,.051,3.28), [(-.414,.236,.227,0,0),(-.329,.293,.294,0,.031),
            (-.068,.344,.37,0,.071),(.146,.381,.384,.017,.047),(.316,.366,.366,.017,0),
            (.429,.248,.276,.021,0)], rot=(0,-sx*.102,0), mats=[MET,SD,ST,ST,MET])
        gem(p, RUNE, elbow, .201, subdiv=2, smooth=True)
        band(p, GOLD, elbow, X, .234, .082, .296, segs=12)
        gauntlet(p, elbow, Vector((sx*1.859,-.231,1.085)), sx, rng)
        shard(p, CR, (sx * 2.08, 0.05, 2.5), (sx * 1, 0.3, 0.6), 0.48, 0.09, rng=rng)
        finish(p, root, piv, "swing", X, 0.14, 0.4, ph, attack=dict(motion="swing", axis=X, amp=-2.4), moss=0.5, ao_dist=1.5)
    # orbiting debris
    for k, (ang, rad, z, sz) in enumerate(((40, 2.6, 2.2, 0.24), (165, 2.4, 3.6, 0.19), (285, 2.7, 4.6, 0.15))):
        p = Part(f"{eid}_debris{k}"); rng = random.Random(680 + k)
        a = math.radians(ang)
        c = Vector((math.sin(a) * rad, -math.cos(a) * rad, z))
        boulder(p, ST, c, (sz, sz * 0.85, sz * 0.8), rng=rng, subdiv=1, cuts=4)
        gem(p, RUNE, c + Vector((0, 0, -sz * 0.6)), sz * 0.3, subdiv=0)
        finish(p, root, c, "orbit", Z, 0.1, 0.1, k / 3, ao_dist=0.4, moss=0.4)
    META[eid] = dict(hover=0.0)
    return root


# ============================================================================================= SPLITTER
def build_splitter():
    eid = "splitter"; rng = random.Random(701)
    root = ae.make_root(eid)
    H = Vector((0, 0.02, 0.5))
    p = Part(eid + "_heart")
    gem(p, CORE, H, 0.2, subdiv=1)
    for k in range(3):   # glowing fracture fins between the lobes
        a = math.radians(60 + 120 * k)
        d = Vector((math.sin(a), -math.cos(a), 0))
        shard(p, CORE, H + d * 0.05, (d + Z * 0.35).normalized(), 0.42, 0.05, sides=4, flat=0.3, rng=rng, hint=Z)
    finish(p, root, H, "pulse", Z, 0.1, 1.4, 0.0, ao_dist=0.3)
    lobes = (("lobeA", 0, 0.0, 0.29, 1.0), ("lobeB", -120, 0.33, 0.27, 0.85), ("lobeC", 120, 0.66, 0.27, 0.9))
    for nm, az, ph, rr, hs in lobes:
        p = Part(f"{eid}_{nm}"); rng = random.Random(710 + int(ph * 10))
        a = math.radians(az)
        d = Vector((math.sin(a), -math.cos(a), 0))
        c = H + d * 0.33 + Z * (-0.02)
        boulder(p, SD, c, (rr, rr * 1.05, rr * 0.82), rng=rng, cuts=6, cut_depth=0.22, flat_bottom=0.6, rot=(0, 0, a))
        up = (Z + d * 0.55).normalized()
        cluster(p, CR, c + Z * rr * 0.55 + d * 0.05, up, 5, 0.85 * hs, 0.11, spread=0.5, rng=rng)
        if nm == "lobeA":
            gem(p, CORE, c + d * (rr * 0.95) + Z * 0.02, 0.08, subdiv=1, scale=(1.1, 0.8, 1))
            for s in (-1, 1):
                shard(p, CR, c + d * rr * 0.85 + Vector((s * 0.09, 0, 0.1)), (s * 0.5, -0.6, 0.7), 0.2, 0.04, rng=rng, sides=5)
        finish(p, root, c, "wobble", Z, 0.06, 1.1, ph, attack=dict(motion="flare", axis=d, amp=0.14), ao_dist=0.7)
    for nm, sx, y, ph in (("legFL", -1, -0.28, 0.0), ("legFR", 1, -0.28, 0.5), ("legBL", -1, 0.36, 0.5), ("legBR", 1, 0.36, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(720 + int(ph * 10) + sx)
        hip = Vector((sx * 0.3, y, 0.3))
        leg_crystal(p, hip, (sx * 0.5, y, 0.24), (sx * 0.5, y + (0.05 if y > 0 else -0.05), 0.0), r=0.065, rng=rng)
        finish(p, root, hip, "scuttle", X, 0.4, 1.5, ph)
    META[eid] = dict(hover=0.0)
    return root


def build_splitterling():
    eid = "splitterling"; rng = random.Random(801)
    root = ae.make_root(eid)
    p = Part(eid + "_body")
    c = Vector((0, 0.02, 0.2))
    boulder(p, SD, c, (0.12, 0.14, 0.09), rng=rng, subdiv=1, cuts=4, flat_bottom=0.7)
    shard(p, CR, c + Vector((0, 0.0, 0.02)), (0, 0.55, 1), 0.42, 0.08, sides=6, rng=rng)       # one big shard
    shard(p, CR, c + Vector((0.07, 0.04, 0.03)), (0.7, 0.5, 0.7), 0.2, 0.045, sides=5, rng=rng)
    shard(p, CR, c + Vector((-0.07, 0.05, 0.02)), (-0.8, 0.6, 0.5), 0.16, 0.04, sides=5, rng=rng)
    gem(p, CORE, c + Vector((0, -0.13, 0.02)), 0.045, subdiv=1, scale=(1.1, 0.8, 1))
    for s in (-1, 1):
        shard(p, CR, c + Vector((s * 0.04, -0.11, 0.06)), (s * 0.5, -0.5, 0.8), 0.1, 0.022, rng=rng, sides=4)
    finish(p, root, c, "bob", Z, 0.015, 6.0, 0.0, attack=dict(motion="lunge", axis=-Y, amp=0.15), ao_dist=0.3)
    for nm, sx, y, ph in (("legFL", -1, -0.07, 0.0), ("legFR", 1, -0.07, 0.5), ("legBL", -1, 0.1, 0.5), ("legBR", 1, 0.1, 0.0)):
        p = Part(f"{eid}_{nm}"); rng = random.Random(810 + int(ph * 10) + sx)
        hip = Vector((sx * 0.08, y, 0.17))
        leg_crystal(p, hip, (sx * 0.17, y, 0.13), (sx * 0.17, y + (0.03 if y > 0 else -0.03), 0.0), r=0.03, rng=rng, sides=4)
        finish(p, root, hip, "scuttle", X, 0.5, 4.0, ph, ao_dist=0.2)
    META[eid] = dict(hover=0.0)
    return root


BUILDERS = [("shardling", build_shardling), ("dartling", build_dartling), ("geode", build_geode), ("wisp", build_wisp),
            ("ringOrb", build_ringorb), ("sentinel", build_sentinel), ("splitter", build_splitter), ("splitterling", build_splitterling)]


# ============================================================================================= manifest / previews
def measure(root):
    dg = bpy.context.evaluated_depsgraph_get()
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


def gameplay_t(root):
    sp = [ae.SPECS[c.name]["speed"] for c in root.children if ae.SPECS[c.name]["motion"] == "scuttle"]
    g = max(sp) if sp else 0.6
    return 0.25 / g, 0.75 / g


def main():
    aa.reset()
    roots = {}
    for eid, fn in BUILDERS:
        if ONLY and eid not in ONLY:
            continue
        roots[eid] = fn()
    bpy.context.view_layer.update()
    entries = [manifest_entry(eid, r) for eid, r in roots.items()]
    for e in entries:
        print(f"AA_ENEMY {e['id']:13s} tris={e['tris']:6d} parts={len(e['parts']):2d} r={e['radius']:.2f} h={e['height']:.2f}")
    if EXPORT:
        aa.export_glb("enemies.glb", objs=list(roots.values()), apply=True)
        man = dict(file="enemies.glb", axisSpace="blender (glTF = [x, z, -y])",
                   motionSpec={k: v for k, v in [l.split(":", 1) for l in [
                       "bob: offset = axis*amp*sin(ph), ph = 2*pi*(speed*t+phase)",
                       "spin: rotate about axis by 2*pi*(speed*t+phase)",
                       "swing: rotate about axis by amp*sin(ph)",
                       "scuttle: speed*=moveFactor; rotate about axis by amp*sin(ph); lift +up by 0.5*amp*pivot.z*max(0,cos(ph))",
                       "pulse: uniform scale 1+amp*sin(ph)",
                       "orbit: rotate position and orientation about root up axis by 2*pi*speed*t; offset up by amp*sin(ph)",
                       "wobble: tilt about the two axes perpendicular to axis by amp*sin(ph) and amp*sin(1.37*ph+1.7)",
                       "attack: a in 0..1..0; swing = rotate about attack.axis by amp*a; lunge = translate along attack.axis by amp*a; flare = lunge + scale 1+0.25*a"]]},
                   enemies=entries)
        with open(os.path.join(aa.MODELS_DIR, "enemies.manifest.json"), "w", encoding="utf-8") as f:
            json.dump(man, f, indent=1)
        print("AA_MANIFEST written")
    if RENDER:
        previews(roots)


def preview_materials():
    """Preview-only tone-down so emissive slots keep their hue under AgX (the game swaps materials by name)."""
    tw = {"M_Crystal": ((0.42, 0.22, 0.85), (0.55, 0.25, 1.0), 0.9), "M_CrystalCore": ((1.0, 0.75, 0.5), (1.0, 0.6, 0.3), 4.0),
          "M_Rune": ((0.9, 0.6, 0.3), (1.0, 0.55, 0.2), 2.5), "M_Ethereal": ((0.5, 0.75, 1.0), (0.45, 0.75, 1.0), 1.4)}
    for n, (base, emi, st) in tw.items():
        m = bpy.data.materials.get(n)
        if not m:
            continue
        b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        b.inputs["Emission Color"].default_value = (*emi, 1); b.inputs["Emission Strength"].default_value = st
        for x in m.node_tree.nodes:
            if x.type == "RGB":
                x.outputs[0].default_value = (*base, 1)


def previews(roots):
    preview_materials()
    sc = bpy.context.scene
    sc.render.resolution_percentage = 100
    try:
        sc.eevee.taa_render_samples = 32
    except Exception:
        pass
    allr = list(roots.values())
    # per enemy: 3/4 view + gameplay camera at 25 m and 12 m
    for eid, root in roots.items():
        for r in allr:
            ae.set_hidden(r, r is not root)
        rmax, zmax, zmin = measure(root)
        size = max(zmax, rmax * 2)
        tgt = (0, 0, (zmax + max(zmin, 0)) * 0.5)
        aa.render_preview(f"{eid}_34", target=tgt, distance=size * 2.6 + 0.6, yaw_deg=35, pitch_deg=22, res=(900, 760))
        cap = ae.capsule(location=(-max(1.2, rmax + 0.9), 0.5, 0))
        aa.render_preview(f"{eid}_game25", target=(0, 0, 0.8), distance=25, yaw_deg=12, pitch_deg=42, res=(960, 540))
        aa.render_preview(f"{eid}_game12", target=(0, 0, 0.8), distance=12, yaw_deg=12, pitch_deg=42, res=(960, 540))
        bpy.data.objects.remove(cap, do_unlink=True)
    for r in allr:
        ae.set_hidden(r, False)
    if ONLY:
        return
    # lineup with 1.8 m reference capsule
    order = ["splitterling", "wisp", "shardling", "ringOrb", "dartling", "splitter", "geode", "REF", "sentinel"]
    x = 0.0; extra = []
    for k in order:
        w = 0.8 if k == "REF" else measure(roots[k])[0]
        x += w
        if k == "REF":
            extra.append(ae.capsule(location=(x, 0, 0)))
        else:
            roots[k].location = (x, 0, 0)
        extra.append(ae.label(k if k != "REF" else "1.8m", (x, -2.2 if k == "sentinel" else -1.0, 0.02), size=0.22))
        x += w + 0.45
    aa.render_preview("enemies_lineup", target=(x / 2, 0, 1.6), distance=x * 1.04, yaw_deg=8, pitch_deg=12, res=(1800, 640), ortho=True)
    for o in extra:
        bpy.data.objects.remove(o, do_unlink=True)
    for r in allr:
        r.location = (0, 0, 0)
    # gameplay crowd shot (25 m, pitch 42) — the real readability test
    rng = random.Random(9)
    dups = []
    pop = [("shardling", 7), ("dartling", 3), ("geode", 2), ("wisp", 4), ("ringOrb", 3), ("sentinel", 1), ("splitter", 2), ("splitterling", 5)]
    for r in allr:
        ae.set_hidden(r, True)
    k = 0
    for eid, n in pop:
        for i in range(n):
            if eid == "sentinel":
                pos = Vector((-4.5, 9.0, 0))
            else:
                a = rng.uniform(-1.9, 1.9); d = rng.uniform(3.5, 11.0)
                pos = Vector((math.sin(a) * d, math.cos(a) * d + 1.0, 0))
            yaw = math.atan2(pos.x, -pos.y) + math.pi + rng.uniform(-0.3, 0.3)
            nr, kids = ae.duplicate_enemy(roots[eid], f".c{k}", pos, yaw); k += 1
            for c in kids:
                ae.apply_motion(c, rng.uniform(0, 3), 1.0, 0.0)
            dups.append(nr)
    cap = ae.capsule(location=(0, 0, 0))
    aa.render_preview("enemies_crowd_game25", target=(0, 4.0, 0.8), distance=25, yaw_deg=0, pitch_deg=42, res=(1600, 900))
    aa.render_preview("enemies_crowd_game12", target=(0, 4.0, 0.8), distance=14, yaw_deg=0, pitch_deg=42, res=(1600, 900))
    bpy.data.objects.remove(cap, do_unlink=True)
    for d in dups:
        ae.delete_hierarchy(d)
    # motion sheet: per enemy one row — move phase A, move phase B, attack peak
    rows = []
    for eid, root in roots.items():
        rmax, zmax, zmin = measure(root)
        sp = max(rmax * 2.4, 1.2)
        ta, tb = gameplay_t(root)
        made = []
        for j, (t, at) in enumerate(((ta, 0.0), (tb, 0.0), (ta, 1.0))):
            nr, kids = ae.duplicate_enemy(root, f".m{j}", ((j - 1) * sp, 0, 0))
            for c in kids:
                ae.apply_motion(c, t, 1.0, at)
            made.append(nr)
        width = sp * 3
        hgt = zmax + 0.4
        scale = max(width, hgt * 3.2 * 1.1)
        aa.render_preview(f"_motion_{eid}", target=(0, 0, hgt * 0.45), distance=scale, yaw_deg=28, pitch_deg=14, res=(1500, 470), ortho=True)
        rows.append(os.path.join(aa.PREVIEW_DIR, f"_motion_{eid}.png"))
        for d in made:
            ae.delete_hierarchy(d)
    ae.compose(rows, os.path.join(aa.PREVIEW_DIR, "enemies_motion.png"), cols=1)
    for r in allr:
        ae.set_hidden(r, False)


main()
