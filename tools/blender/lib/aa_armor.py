"""같은 문명을 공유하는 석상들의 조각 단면. 로컬 좌표의 앞은 -Y, 위는 Z."""
import math
from mathutils import Vector, Euler
from aa_enemy import loft, gem, band, shard, sun_seal
from aa_enemy2 import sweep

SD, ST, MET, GOLD = 'M_StoneDark', 'M_Stone', 'M_Metal', 'M_Gold'
CR, CORE = 'M_Crystal', 'M_CrystalCore'
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def plate(part, mat, center, rows, *, sides=12, power=0.74, rot=(0, 0, 0), mats=None, scale=1.0):
    """각 단면은 (높이, 좌우 반경, 앞뒤 반경, 앞뒤 이동, 앞쪽 처짐)."""
    rings = []
    matrix = Euler(rot).to_matrix()
    def curve(v):
        return math.copysign(abs(v)**power, v)
    for z, rx, ry, y, drop in rows:
        row = []
        for i in range(sides):
            a = math.tau * i / sides
            x, v = math.cos(a), math.sin(a)
            q = Vector((rx * curve(x), y + ry * curve(v), z - drop * max(0, -v)**4))
            row.append(Vector(center) + matrix @ (q * scale))
        rings.append(row)
    loft(part, mat, rings, mats=mats, smooth=True)


def helm(part, c, size):
    # 뒤통수에서 턱으로 좁아지는 내피와 시야를 덮는 차양을 분리한다.
    plate(part, SD, c, [(-.35,.18,.24,-.1,.06),(-.22,.36,.39,-.04,.05),
        (.06,.43,.434,.005,0),(.26,.38,.39,.03,0),(.37,.21,.29,.06,0)], scale=size)
    plate(part, ST, c, [(.12,.49,.516,.004,.065),(.17,.5,.535,.005,.065),
        (.26,.49,.49,.026,.052),(.37,.41,.4,.064,.03),(.445,.27,.325,.092,.02),
        (.48,.105,.21,.108,0)], scale=size, mats=[GOLD,ST], sides=16)
    for side in (-1, 1):
        def path(coords):
            return [c + Vector((x*side, y, z))*size for x,y,z in coords]
        sweep(part, CORE, path([(.022,-.46,-.004),(.11,-.456,.014),(.28,-.412,.053),(.4,-.302,.106)]),
              [0,.044*size,.036*size,0], th=.033*size, normal=Y, tip_start=True, sides=6)
        sweep(part, MET, path([(.455,-.03,.13),(.41,-.225,.014),(.315,-.36,-.119),
              (.23,-.445,-.24),(.108,-.491,-.417)]),
              [r*size for r in (.088,.14,.142,.091,0)], th=.086*size, normal=Y, sides=6, cup=.15)
        sweep(part, GOLD, path([(.4,-.181,.09),(.49,-.08,.23),(.57,.135,.394),(.605,.368,.642)]),
              [r*size for r in (.064,.103,.082,0)], th=.055*size, normal=X, sides=5)
    sweep(part, GOLD, [c + Vector(v)*size for v in [(0,.4,.29),(0,.129,.495),(0,-.21,.448),
          (0,-.45,.295),(0,-.546,.08),(0,-.53,-.21)]],
          [r*size for r in (.024,.07,.076,.065,.052,0)], th=.038*size, normal=X, sides=6)


def pauldron(part, c, side, size=1.0, seal=True):
    rot = (.045, -.155*side, .095*side)
    M = Euler(rot).to_matrix()
    # 하단은 겨드랑이 쪽으로 말려 들어가고 윗조각은 바깥으로 벌어진다.
    plate(part, MET, c, [(-.53,.405,.46,0,.073),(-.47,.51,.534,0,.075),
        (-.25,.65,.62,0,.062),(.027,.56,.526,0,0)], rot=rot, scale=size, mats=[GOLD,MET])
    plate(part, ST, c, [(-.28,.655,.67,0,.102),(-.22,.758,.7,0,.105),
        (-.145,.75,.697,0,.103),(.083,.686,.667,0,.038),(.28,.584,.57,0,0),
        (.424,.431,.44,.035,0),(.484,.266,.325,.05,0)], rot=rot, scale=size,
        mats=[MET,GOLD,ST,ST,ST,MET], sides=16)
    if seal:
        sun_seal(part, c + M @ Vector((0, -.69*size, -.014)), M @ -Y, .328*size)
    for j in range(2):
        pts = [c + M @ (Vector((side*x, y+.48*j, z-.055*j))*size)
               for x,y,z in [(.43,-.465,-.245),(.68,-.31,-.103),(.754,-.22,.103),
                             (.831,-.13,.26),(.957,.065,.435-.105*j)]]
        sweep(part, MET if j else ST, pts, [r*size for r in (.05,.156,.147,.09,0)],
              th=.105*size, normal=Y, sides=6, cup=-.125)


def gauntlet(part, elbow, palm, side, rng, opened=False):
    # 손목을 향해 가늘어지는 완갑. 팔꿈치부터 손바닥까지 이어지는 축을 따른다.
    axis = (elbow-palm).normalized()
    rot = Z.rotation_difference(axis).to_euler()
    length = (elbow-palm).length
    plate(part, ST, palm, [(h*length,r,r*1.04,0,k) for h,r,k in
        [(.17,.29,0),(.265,.344,.054),(.31,.412,.084),(.35,.42,.086),
         (.4,.39,.07),(.64,.512,.03),(.765,.554,.041),(.81,.539,.04),
         (.87,.457,.024),(.945,.314,0)]], rot=rot, sides=16,
         mats=[MET,MET,GOLD,SD,ST,ST,GOLD,MET,SD])
    center = palm.lerp(elbow,.595)
    for sign in (-1, 1):
        sweep(part, MET, [center+rot.to_matrix() @ Vector((x*sign,y,z)) for x,y,z in
              [(.086,-.382,-.46),(.199,-.446,-.16),(.28,-.465,.096),(.37,-.375,.31)]],
              [.055,.101,.113,0], th=.061, normal=Y, sides=6)
    plate(part, SD, palm, [(-.31,.313,.224,.027,0),(-.204,.48,.318,.01,.035),
        (.103,.49,.361,.02,.02),(.264,.416,.317,.022,.026),(.382,.285,.264,.053,0)])
    for j in range(4):
        x = (j-1.5)*.249
        dz = (.016,0,.047,.119)[j]
        def finger(y,z,spread=1):
            return palm + Vector((x*side*spread,y,z+dz))
        knuckle = finger(-.36,-.106)
        sweep(part, ST, [finger(-.17,.21),finger(-.285,.1),knuckle,finger(-.367,-.235,1.04)],
              [.086,.121,.137,.106], th=[.095,.142,.158,.107], normal=X, sides=8, tip_end=False, mats=[SD,ST,MET])
        if opened:
            pts = [finger(-.366,-.23,1.04),finger(-.42,-.417,1.19),finger(-.405,-.593,1.26),
                   finger(-.31,-.719,1.22),finger(-.14,-.794,1.13)]
        else:
            pts = [finger(-.365,-.225,1.04),finger(-.327,-.37),finger(-.184,-.464),
                   finger(.015,-.433),finger(.128,-.303)]
        sweep(part, ST, pts, [.10,.127,.109,.087,0], th=[.097,.115,.106,.089,0], normal=X,
              sides=7, mats=[ST,ST,MET,GOLD])
        shard(part, CR, knuckle-Y*.066, (x*side,-1,.39), .285 if opened else .19, .065, rng=rng, sides=5)
    pts = [palm + Vector((x*side,y,z)) for x,y,z in
           [(-.29,.09,.175),(-.471,-.021,.032),(-.556,-.179,-.1),
            (-.536,-.358,-.203),(-.435,-.51,-.225),(-.232,-.49,-.268)]]
    if opened:
        pts = [q - X*(side*.071*i) for i,q in enumerate(pts)]
    sweep(part, ST, pts, [.12,.16,.155,.128,.107,0], sides=8, mats=[SD,ST,MET,ST,GOLD])
