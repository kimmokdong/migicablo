"""서장 촬영용 부유 성도와 천체의. 배포 대상은 이 원본이 아니라 촬영한 영상이다.
blender --background --factory-startup --python tools/blender/build_prologue.py
"""
import os
import random
import sys
from math import sin, cos, pi, tau

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import bpy
import bmesh
import numpy as np
from mathutils import Vector
import aa_common as aa
import aa_nature as nt

aa.reset()
rng = random.Random(581)
palette = {
    "Basalt": "51425c", "Slate": "75647b", "Schist": "988393", "Ash": "b6999e",
    "Gold": "f1b255", "Brass": "ae6642", "Marble": "ffe3ba", "Ivory": "d4bab0",
    "Indigo": "263152", "Turquoise": "388799", "Grass": "53726c", "Jade": "38615b",
    "Bark": "553043", "Russet": "ab3927", "Maple": "ef612c", "Amber": "ffb245",
    "Star": "c8faff", "Mist": "7797ee", "Moss": "658454", "Fern": "9db751",
    "Wheat": "dfc166", "Garnet": "7c1f21", "Vermilion": "fb5722",
    "Sunleaf": "ffce5e", "Cream": "fff1cf", "Loam": "585232",
    "Cedar": "694025", "Ochre": "ad7745", "Honey": "ffda67",
    "Scarlet": "d62719", "Lacquer": "651829", "Petal": "ffafc4", "Rose": "d65583",
    "Nightstone": "352c64", "Amethyst": "9b51fc", "Lilac": "d8beff", "Teal": "337d73",
    "Pine": "1e593a", "Mint": "75c979", "Fernlight": "c9e765", "Cypress": "317850",
}
slot = {name:i for i,name in enumerate(palette)}
materials = {}
for name, hex_color in palette.items():
    mat = bpy.data.materials.new(name)
    rgb = tuple((int(hex_color[i:i+2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    mat.use_nodes = True
    surface = next(node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    surface.inputs["Base Color"].default_value = (*rgb, 1)
    surface.inputs["Roughness"].default_value = .32 if name in ("Gold", "Brass", "Star") else .79
    surface.inputs["Metallic"].default_value = .59 if name in ("Gold", "Brass") else .03
    materials[name] = mat


class Model:
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.ids = [], [], []

    def add(self, part, mat, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        # 부품을 하나의 메시로 합치고 재질별로 묶어 촬영 시 드로 콜을 줄인다.
        base = len(self.points)
        transform = nt.T(pos, rot, scale)
        part.verts.index_update()
        self.points.extend(tuple(transform @ v.co) for v in part.verts)
        self.faces.extend([base + v.index for v in face.verts] for face in part.faces)
        self.ids.extend([slot[mat]] * len(part.faces))
        part.free()

    def ring(self, radius, width, depth, pos, mat, rot=(0, 0, 0), start=0, end=tau, n=72):
        self.add(nt.ring_arc(radius, width, depth, start, end, n, min(width, depth) * .19), mat, pos, rot)

    def turn(self, profile, pos, mat, n=24):
        self.add(nt.lathe(profile, n), mat, pos)

    def orb(self, pos, r, mat, scale=(1, 1, 1)):
        if scale == (1,1,1):
            self.turn([(0,-r), (.73*r,-.48*r), (r,0), (.73*r,.48*r), (0,r)], pos, mat, 8)
        else:
            self.add(nt.lathe([(0,-r), (r,0), (0,r)], 6), mat, pos, scale=scale)

    def blade(self, a,b,c,mat):
        j = len(self.points)
        self.points.extend((a,b,c))
        self.faces.append((j,j+1,j+2))
        self.ids.append(slot[mat])

    def leaf(self, a,b,c,d,mat):
        j = len(self.points)
        self.points.extend((tuple(a),tuple(b),tuple(c),tuple(d)))
        self.faces.extend([(j,j+1,j+2),(j,j+2,j+3)])
        self.ids.extend((slot[mat],slot[mat]))

    def flower(self, x,y,z,mat,w):
        for i in range(5):
            a = tau*i/5
            self.blade((x,y,z),(x+w*cos(a),y+w*sin(a),z+.03),
                       (x+w*cos(a+.94),y+w*sin(a+.94),z+.021),mat)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        for mat in materials.values():
            mesh.materials.append(mat)
        # 재질을 섬마다 바꿔 멀리서도 지붕과 수관, 암벽의 색으로 지점을 구분하게 한다.
        themes = {
            "Mill": ("Ochre","Ash","Honey","Wheat","Amber","Sunleaf"),
            "Pagoda": ("Basalt","Slate","Moss","Jade","Rose","Petal"),
            "Astral": ("Nightstone","Indigo","Teal","Indigo","Amethyst","Lilac"),
            "Aqueduct": ("Teal","Jade","Cypress","Pine","Mint","Fernlight"),
        }
        if self.name in themes:
            deep,rock,grass,soil,leaf,crown = themes[self.name]
            colors = {"Basalt":deep,"Slate":rock,"Loam":soil,"Grass":grass,"Fern":grass,
                      "Moss":grass,"Jade":soil,"Maple":leaf,"Vermilion":leaf,
                      "Russet":leaf,"Garnet":soil,"Sunleaf":crown,"Amber":crown}
            remap = np.array([slot[colors.get(key,key)] for key in palette],dtype=np.int32)
            self.ids = remap[self.ids]
        mesh.polygons.foreach_set("material_index", self.ids)
        mesh.validate()
        mesh.update()
        # 면의 주축으로 투영해 가파른 암벽에서도 돌의 결이 늘어지지 않게 한다.
        uv = mesh.uv_layers.new(name="Stone")
        normals = np.empty(len(mesh.polygons)*3, dtype=np.float32)
        mesh.polygons.foreach_get("normal", normals)
        axes = np.abs(normals.reshape(-1,3)).argmax(axis=1)
        indices = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index",indices)
        counts = np.empty(len(mesh.polygons), dtype=np.int32)
        mesh.polygons.foreach_get("loop_total",counts)
        coord = np.array(self.points,dtype=np.float32)[indices]
        pairs = np.array([[1,2],[0,2],[0,1]])[np.repeat(axes, counts)]
        uv.data.foreach_set("uv",(np.take_along_axis(coord,pairs,axis=1)/3.7).ravel())
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        print("모델", self.name, len(self.faces))
        return obj


def col(m, x, y, base, h, r):
    p = (x, y, base)
    m.turn([(0,0), (r*1.5,0), (r*1.5,.10), (r*1.23,.15), (r,.24), (.81*r,h-.18),
            (1.32*r,h-.1), (1.32*r,h), (0,h)], p, "Marble", 12)
    for z in (.18, h-.15):
        m.ring(r*1.13,.076,.09,(x,y,base+z),"Gold",n=14)


def shrine(m, x, y, base, size):
    # 이중 기단, 빛이 통과하는 열주, 청동 지붕과 금속 늑재.
    r = size
    for z, h, radius, mat in [(0,.27,1.36,"Ivory"),(.27,.13,1.27,"Gold"),(.4,.19,1.2,"Marble"),
                               (2.04,.16,1.24,"Gold"),(2.2,.14,1.28,"Marble"),(2.34,.08,1.32,"Brass")]:
        m.turn([(0,0),(radius*r,0),((radius-.055)*r,h*r),(0,h*r)],(x,y,base+z*r),mat,32)
    for j in range(12):
        a = tau*j/12
        col(m,x+r*cos(a),y+r*sin(a),base+.59*r,1.45*r,.112*r)
    p = (x,y,base+2.42*r)
    m.turn([(0,0),(1.28*r,0),(1.03*r,.15*r),(.98*r,.48*r),(.76*r,.76*r),
            (.36*r,1.03*r),(0,1.35*r)],p,"Turquoise",36)
    for j in range(12):
        a = tau*j/12
        path = [Vector((r*rho*cos(a),r*rho*sin(a),r*z)) for rho,z in
                [(1.29,0),(1.04,.15),(.99,.48),(.77,.76),(.37,1.03),(0,1.36)]]
        m.add(nt.tube(path,[.029*r]*6), "Gold", p)
    m.turn([(0,0),(.21*r,0),(.08*r,.34*r),(0,1.05*r)],(x,y,base+3.58*r),"Gold")
    m.orb((x,y,base+3.99*r),.102*r,"Star")


def tree(m, x, y, z, h):
    # 밑동에서 갈라지는 굽은 줄기와 뿌리. 큰 가지의 끝마다 다시 가지가 나며 잎이 달린다.
    r = random.Random(int(7807*x+5341*y+h*171))
    pos = Vector((x, y, z))
    twist = r.uniform(0,tau)
    trunk = [pos + h*Vector((.046*sin(twist+u*6),.049*cos(twist+u*5),u))
             for u in (-.05,.08,.24,.37,.52,.67,.82)]
    m.add(nt.tube(trunk,[h*k for k in (.097,.063,.049,.043,.034,.019,.006)],12),"Bark")
    for i in range(7):
        a = twist + i*tau/7
        out = Vector((cos(a),sin(a),0))
        m.add(nt.tube([trunk[1],pos+.094*h*out+Vector((0,0,.08)),pos+.22*h*out-Vector((0,0,.05))],
                      [.041*h,.027*h,.004*h],7),"Bark")
    amber = x > 1.9
    tones = ["Garnet","Russet","Maple","Vermilion","Amber","Sunleaf"]
    for j in range(14):
        a = j*2.4 + twist
        axis = Vector((cos(a),sin(a),0))
        across = Vector((-sin(a),cos(a),0))
        base = trunk[2+int(j/3.5)]
        spread = (.39-.017*j)*r.uniform(.83,1.13)
        tip = pos + (axis*spread + Vector((0,0,.52+.033*j)))*h
        elbow = base.lerp(tip,.52)+across*r.uniform(-.09,.09)*h-Vector((0,0,.034*h))
        m.add(nt.tube([base,base.lerp(elbow,.54)+Vector((0,0,.049*h)),elbow,tip],
                      [.031*h,.022*h,.015*h,.006*h],8),"Bark")
        for twig in range(5):
            c = tip + h*(across*r.uniform(-.133,.133) + axis*r.uniform(-.131,.068)
                        + Vector((0,0,r.uniform(-.037,.111))))
            start = elbow.lerp(tip,.18*twig)
            m.add(nt.tube([start,start.lerp(c,.63)-Vector((0,0,.029*h)),c],
                          [.012*h,.008*h,.002*h],5),"Bark")
            # 한 덩어리 대신 각 잎의 기울기·크기·접힘을 달리한다. 위로 갈수록 빛이 투과해 노랗게 보인다.
            radius = h*r.uniform(.089,.15)
            for leaf in range(105):
                a = r.uniform(0,tau)
                b = r.uniform(-1,1)
                radial = (1-b*b)**.5*r.random()**.33
                p = c + radius*Vector((radial*cos(a),radial*sin(a),b*.64))
                length = h*r.uniform(.023,.052)
                stem = Vector((cos(a),sin(a),b*.69+r.uniform(-.6,.6)))*length
                side = Vector((-sin(a),cos(a),r.uniform(-.5,.5)))*length*.54
                mid = p+.45*stem
                value = int(.07*j+1.58+.84*b+1.53*amber+r.uniform(-1.02,1.49))
                mat = tones[min(5,max(0,value))]
                m.leaf(p,mid-side,p+stem,mid+side,mat)


def meadow(m):
    # 별도의 난수 시드로 풀숲이 건축물이나 암벽 배치를 바꾸지 않게 한다.
    r = random.Random(1109+len(m.name))
    greens = ["Jade","Moss","Fern","Grass","Wheat"]
    for j in range(7300):
        a = r.random()*tau
        radius = .99*r.random()**.5
        x,y = cos(a)*9.1*radius,sin(a)*6.64*radius
        if radius < .27 or (abs(x+.44)<1.16 and y < 0 and m.name=="Aerie"):
            continue
        shade = .75*sin(x*1.7+y*.36)+.76*cos(y*2.45-x*.74)
        tuft = r.uniform(.091,.244)*(1+max(0,radius-.68)*2)
        # 잎을 다발로 심어 넓은 장면에서도 잎의 방향과 흙이 드러나는 틈이 보이게 한다.
        for k in range(6):
            angle = k*2.4+a
            dx,dy = sin(angle),cos(angle)
            px,py = x+dx*.12,y+dy*.12
            w = r.uniform(.012,.041)
            h = tuft*r.uniform(.56,1.18)
            color = greens[max(0,min(4,int(1.91+shade+r.uniform(-.9,1.54))))]
            m.blade((px-w*dy,py+w*dx,-.026),(px+w*dy,py-w*dx,-.026),
                    (px+.069+dx*.48*h,py+dy*.5*h,h+.069),color)
        if j%9==0:
            m.flower(x,y,tuft+.074,r.choice(["Cream","Wheat","Amber","Cream"]),.068)
    # 크기가 다른 잎과 작은 꽃 무리가 바깥 절벽을 따라 흐르듯 늘어진다.
    for j in range(96):
        a = j*2.4
        d = r.uniform(.96,1.02)
        base = Vector((9.43*d*cos(a),6.94*d*sin(a),.12))
        along = Vector((cos(a),sin(a),0))
        side = Vector((-sin(a),cos(a),0))
        length = r.uniform(.62,3.52)
        path = [base + along*(.29*sin(t*3.2)) + side*(.15*sin(a+t*8)) - Vector((0,0,length*t))
                for t in (0,.2,.4,.6,.8,1)]
        m.add(nt.tube(path,[.042,.032,.026,.021,.014,.008],5),"Jade")
        for k in range(56):
            t = k/56
            p = path[int(5*t)].lerp(path[int(5*t)+1],(5*t)%1)
            p += along*r.uniform(-.19,.22)+side*r.uniform(-.21,.21)
            v = (side*(-1 if k%2 else 1)+Vector((0,0,-1))+along*.5)*(.19-.091*t)
            w = (.07+.032*sin(k))*(side+Vector((0,0,.4)))
            m.leaf(p,p+v*.4-w,p+v,p+v*.4+w,r.choice(greens[:4]))
    # 난간 바깥은 작게 모여 자라는 관목과 이끼로 덮는다.
    for j in range(148):
        a = j*2.4
        base = Vector((8.85*cos(a),6.56*sin(a),r.uniform(-.08,.19)))
        if m.name=="Aerie" and abs(base.x+.44)<1.18 and base.y<0:
            continue
        size = r.uniform(.26,.77)
        for leaf in range(96):
            az = r.uniform(0,tau)
            d = r.random()**.5
            p = base+Vector((cos(az)*d,sin(az)*d,.63*(1-d*d)))*size
            stem = Vector((cos(az),sin(az),r.uniform(.26,1.2)))*r.uniform(.07,.195)
            side = Vector((-sin(az),cos(az),r.uniform(-.45,.45)))*.07
            m.leaf(p,p+stem*.5-side,p+stem,p+stem*.5+side,r.choice(["Moss","Jade","Moss","Fern","Grass"]))


def mill(m):
    # 초원의 풍차. 회전축과 날개는 한 점을 중심으로 움직이도록 따로 내보낸다.
    m.turn([(0,0),(2.37,0),(2.31,.4),(1.28,7.55),(0,7.55)],(0,1,0),"Cream",32)
    for z in (.39,3.65,6.2,7.35):
        m.ring(2.34-.135*z,.2,.29,(0,1,z),"Cedar",n=32)
    m.turn([(0,0),(1.94,0),(1.56,.47),(1.17,1.2),(0,2.77)],(0,1,7.52),"Russet")
    for x in (-1,1):
        m.add(nt.block(rng,(.64,.29,1.2),bevel_w=.045),"Cedar",(x,-.72,3.06))
    m.add(nt.block(rng,(1.28,.18,2.12),bevel_w=.06),"Bark",(0,-1.28,1))
    for x,y,h in [(-5.09,-.68,3.2),(-3.45,1.13,4.33),(3.68,-1.77,2.93)]:
        tree(m,x,y,0,h)
    rotor = Model("Sails")
    rotor.orb((0,0,0),.51,"Cedar")
    rotor.orb((0,-.34,0),.28,"Gold")
    for i in range(4):
        a = i*pi/2
        def beam(x,z,w,h,d,mat):
            rotor.add(nt.block(rng,(w,.113,h),chips=0,bevel_w=.012),mat,
                      (cos(a)*x+sin(a)*z,d,cos(a)*z-sin(a)*x),(0,a,0))
        beam(0,2.52,.18,5.1,0,"Cedar")
        beam(.61,3.14,1.08,3.46,.06,"Cream")
        for j in range(7):
            beam(.61,1.41+.586*j,1.22,.081,-.043,"Brass")
    rotor.finish()


def pagoda(m):
    # 청기와 신전과 겹치지 않도록 처마가 넓은 삼층 누각을 만든다.
    m.turn([(0,0),(4.18,0),(4.01,.54),(3.79,.74),(0,.74)],(0,1.2,0),"Ash",8)
    for floor in range(3):
        w, z = 2.57-.58*floor, .73+3.1*floor
        m.add(nt.block(rng,(w*1.67,w*1.67,2.44),bevel_w=.057),"Scarlet",(0,1.2,z+1.22))
        for sign in (-1,1):
            for j in range(-2,3):
                t = w*j/2
                for x,y in [(t,sign*w),(sign*w,t)]:
                    m.turn([(0,0),(.146,0),(.116,2.47),(0,2.47)],(x,1.2+y,z),"Scarlet",10)
            for j in range(-1,2):
                m.add(nt.block(rng,(w*.31,.12,.93),chips=0,bevel_w=.028),"Amber",
                      (j*w*.56,1.2+sign*w*.84,z+1.23))
        for sign in (-1,1):
            for flip in (False,True):
                def roof_point(t,d):
                    x = t*(w+1.39)*d
                    y = sign*(w+1.39)*d
                    return Vector((y if flip else x,1.2+(x if flip else y),
                                   z+2.24+1.69*(1-d)**2+.78*t**4*d**2))
                for j in range(24):
                    a,b = j/12-1,(j+1)/12-1
                    for k in range(5):
                        u,v = k*.19+.05,(k+1)*.19+.05
                        m.leaf(roof_point(a,u),roof_point(a,v),roof_point(b,v),roof_point(b,u),"Lacquer")
                    m.add(nt.tube([roof_point(a,k*.19+.05) for k in range(6)],[.045]*6,5),"Brass" if j%6==0 else "Lacquer")
                m.add(nt.tube([roof_point(k/12-1,1) for k in range(25)],[.086]*25,6),"Gold")
    m.turn([(0,0),(.31,0),(.23,1.06),(0,2.68)],(0,1.2,10.63),"Gold")
    for x,y,h in [(-5.21,-.47,4.92),(5.45,1.36,5.44),(-3.2,3.84,3.68)]:
        tree(m,x,y,0,h)


def observatory(m):
    # 어두운 단상 위로 세 겹의 금속 궤도가 빛나는 수정을 감싼다.
    for i in range(4):
        r = 4.1-.52*i
        m.turn([(0,0),(r,0),(r,.48),(0,.48)],(0,1,.46*i),"Nightstone",16)
        m.ring(r,.08,.096,(0,1,.46*i+.38),"Gold",n=32)
    for i in range(3):
        m.ring(3.86-i*.5,.16,.23,(0,1,5.86),"Gold" if i!=1 else "Lilac",
               (pi/2,(-1+i)*.85,.29+i*.4),n=80)
    m.add(nt.lathe([(0,-2.54),(1.26,-.66),(1.32,.88),(0,2.87)],7),"Amethyst",(0,1,5.86))
    for sign in [-1,1]:
        for i in range(5):
            h = 2.6+i*.63
            m.add(nt.lathe([(0,0),(.57,0),(.48,h*.77),(0,h)],6),"Lilac" if i%2 else "Amethyst",
                  (sign*(4.86+.55*sin(i)),i-1,0),(.12,.13*sign,.56*i))
        tree(m,sign*6.27,-1.5,0,3.23)


def citadel(name):
    m = Model(name)
    # 3차원 암벽 층리와 절리가 만든 부유섬. 바닥으로 갈수록 갈라진 암주가 가늘어진다.
    for i, (r,z,d) in enumerate([(9.65,0,1.28),(9.25,-1,1.2),(8.63,-1.92,2.31),
                                (7.8,-3.95,1.9),(6.68,-5.47,2.8),(5.25,-7.7,2.3)]):
        m.add(nt.prism_rock(rng,r,.77*r,z,z-d,n=58,cuts=6,chips=8,taper=.89,
              cut_depth=(.87,.96),zjit=.096,bevel_w=.069), ["Loam","Ash","Schist","Slate","Basalt","Slate"][i])
    for j in range(106):
        a = j*2.399
        d = rng.uniform(.22,1)**.65
        x,y = d*8.9*cos(a), d*6.7*sin(a)
        w = rng.uniform(.36,1.47)
        length = rng.uniform(3.6,9.1)*(1.3-d*.55)
        cliff = nt.shard(rng,length,w,sides=8,cuts=3)
        bmesh.ops.triangulate(cliff,faces=list(cliff.faces))
        bmesh.ops.subdivide_edges(cliff,edges=list(cliff.edges),cuts=3,use_grid_fill=True)
        nt.warp_bm(cliff,w*.23,1.22,seed=j+.2)
        nt.warp_bm(cliff,w*.08,3.43,seed=j+42)
        m.add(cliff,rng.choice(["Slate","Basalt","Schist"]),
              (x,y,-1.15-7*(1-d)),(.19*sin(a),-.16*cos(a),a))
        if j%6 == 0:
            m.add(nt.shard(rng,length*1.24,w*.31,sides=5,cuts=1),"Mist",(x+.33,y-.16,-2.4-7*(1-d)))
    for j in range(38):
        a = j*tau/38
        x,y = 8.9*cos(a),6.61*sin(a)
        m.add(nt.fracture_rock(rng,(1.4,.94,.72),n=24,cuts=3,chips=4,bevel_w=.04),
              rng.choice(["Slate","Ash","Schist"]),(x,y,-.73),(.13,.29,a+pi/2))
    # 짧은 절리, 풍화된 낙석, 부서진 선단을 여러 굵기로 겹쳐 수직 단면의 윤곽을 깬다.
    for j in range(172):
        a = j*2.4
        d = rng.uniform(.57,1)
        w = rng.uniform(.19,.99)
        p = (9.24*d*cos(a),6.87*d*sin(a),-1.23-(1-d)*14.62+rng.uniform(-.99,.12))
        m.add(nt.fracture_rock(rng,(w*1.25,w,w*1.56),n=26,cuts=3,chips=4,bevel_w=.048),
              rng.choice(["Schist","Slate","Ash","Basalt"]),p,(.19,.14,a))
    meadow(m)
    if name=="Mill":
        mill(m)
        return m.finish()
    if name=="Pagoda":
        pagoda(m)
        return m.finish()
    if name=="Astral":
        observatory(m)
        return m.finish()
    if name=="Aqueduct":
        for j in range(5):
            x = 6 - j*3.1
            col(m,x,.3,-.23,4.46,.42)
            if j < 4:
                m.ring(1.52,.52,1.14,(x-1.55,.3,4.06),"Ivory",(pi/2,0,0),0,pi,26)
                m.add(nt.block(rng,(3.12,1.42,.46),chips=3,bevel_w=.046),"Marble",(x-1.55,.3,5.97))
                m.add(nt.block(rng,(3.12,1.45,.12),chips=1,bevel_w=.02),"Gold",(x-1.55,.3,6.24))
        # 수로 섬에는 돔을 반복하지 않고 폭포 양쪽의 숲과 선이 긴 아치만 남긴다.
        tree(m,3.58,-2.17,0,4.25)
        tree(m,-3.85,-2.16,0,3.52)
        tree(m,5.33,2.16,0,7.64)
        tree(m,-1.62,3.02,0,5.19)
        return m.finish()
    # 대각선 진입로 두 곳을 비워 둔 회랑.
    for j in range(24):
        if j in (1,2,3,4,8,9,10,11,15,16,17,18,19,20):
            continue
        a = j*tau/24
        x,y = 7.54*cos(a),5.58*sin(a)
        col(m,x,y,-.15,2.21 if j not in (1,14) else 1.03,.216)
        if j in (0,7,13,14):
            continue
        b = a+pi/24
        w = .97*(sin(b)**2+.548*cos(b)**2)**.5
        m.ring(w,.23,.37,(7.48*cos(b),5.53*sin(b),2.04),"Ivory",
               (pi/2,0,b+pi/2),0,pi,20)
    shrine(m,-1.68,.77,-.06,2.05)
    shrine(m,5.42,.4,-.12,.87)
    for x,y,h in [(-5.1,-2.15,3.82),(3.44,-3.16,3.14),(5.22,-1.4,2.66),(.96,4.44,3.67)]:
        tree(m,x,y,0,h)
    for j in range(11):
        m.add(nt.block(rng,(2.14,.53,.23),chips=2,bevel_w=.047),"Marble",(-.44,-2-.455*j,.67-j*.064))
    for sign in (-1,1):
        x = -.44+sign*1.39
        col(m,x,-5.64,0,1.67,.24)
        m.orb((x,-5.64,1.94),.23,"Star",(1,1,2))
    return m.finish()


def skybridge():
    # 한 경간을 마루 중앙에서 반으로 나눈다. 맞은편 부재를 뒤집어 맞물리면 폭 6.8의 아치가 된다.
    m = Model("Skybridge")
    for j in range(4):
        x = -1.275 + .85*j
        m.add(nt.block(rng,(.852,3.06,.51),chips=2,bevel_w=.037),"Ivory",(x,0,-.255))
        m.add(nt.block(rng,(.846,2.38,.095),chips=1,bevel_w=.017),"Marble",(x,0,.018))
    m.add(nt.block(rng,(3.4,3.17,.126),chips=1,bevel_w=.019),"Brass",(0,0,-.52))
    for j in range(8):
        a = pi/2+j*pi/16
        m.ring(3.4,.58,2.67,(1.7,0,-4.22),"Ivory" if j%2 else "Ash",(pi/2,0,0),a,a+pi/16,4)
    m.ring(3.12,.094,2.73,(1.7,0,-4.22),"Gold",(pi/2,0,0),pi/2,pi,36)
    for sign in (-1,1):
        y = sign*1.36
        for j in range(4):
            x = -1.52+.85*j
            m.turn([(0,0),(.124,0),(.118,.14),(.072,.18),(.071,.59),(.126,.65),(0,.65)],(x,y,0),"Marble",8)
        for z in (.08,.68):
            m.add(nt.block(rng,(3.4,.19,.12),chips=0,bevel_w=.016),"Gold",(0,y,z))
        m.add(nt.block(rng,(.45,.46,1.47),chips=1,bevel_w=.033),"Indigo",(-1.46,y,-.025))
        m.turn([(0,0),(.36,0),(.34,.14),(.21,.25),(0,.25)],(-1.46,y,.68),"Gold",12)
        m.orb((-1.46,y,1.08),.145,"Star",(1,1,1.68))
        for j in range(1,5):
            x = -1.7+j*.33
            h = 3.58-(3.56**2-(1.7-x)**2)**.5
            m.add(nt.block(rng,(.32,.23,h),chips=0,bevel_w=.026),"Ivory",(x,sign*1.18,-.57-h/2))
    return m.finish()


def orrery():
    m = Model("Orrery")
    for r, width, mat in [(.81,.024,"Gold"),(.87,.011,"Star"),(.98,.019,"Brass"),(1.05,.008,"Gold")]:
        m.ring(r,width,.026,(0,0,0),mat,n=96)
    for j in range(48):
        a = j*tau/48
        r = 1.0 if j%6 == 0 else .945
        m.add(nt.lathe([(0,-.084),(.037,0),(0,.139)],4),"Gold",(r*cos(a),r*sin(a),0),
              (0,pi/2,a), (1,1,1 if j%6==0 else .33))
        if j%6 == 0:
            m.orb((cos(a),sin(a),.029),.042,"Star")
    return m.finish()


def wings():
    m = Model("Wings")
    # 차원문을 감싸는 왕관. 각 깃의 양쪽 면을 접고 가장자리를 금으로 두른다.
    for sign in (-1,1):
        for i in range(6):
            x,z = sign*(1.86+.112*i),.62-.232*i
            path = [Vector((x,0,z)),Vector((x+sign*.31,.016,z+.26)),
                    Vector((x+sign*.71,.052,z+.54)),Vector((x+sign*(1.16-.096*i),.13,z+1.66-.201*i))]
            for mat, offset, radii in [("Gold",0,[.084,.24,.153,.006]),("Indigo",-.048,[.067,.182,.102,.003])]:
                m.add(nt.tube(path,radii,6),mat,(0,offset,0),scale=(1,.53,1))
        for i in range(5):
            m.orb((sign*(2.19+i*.168),-.135,1.24-i*.264),.056,"Star",(1,1,1.72))
    for r in (2.32,2.42):
        m.ring(r,.033,.05,(0,.14,0),"Gold",(pi/2,0,0),.27,pi-.27,96)
    for j in range(25):
        a = pi*(.12+.76*j/24)
        m.orb((2.37*cos(a),.106,2.37*sin(a)),.042,"Star")
    m.ring(.39,.054,.086,(0,0,2.58),"Gold",(pi/2,0,0))
    m.orb((0,-.07,2.64),.155,"Mist",(1,1,2.72))
    return m.finish()


# 성역에서 바깥섬으로 향하던 다리. 끊긴 지점에서 바닥돌과 난간이 서로 다른 길이로 남는다.
def broken_bridge():
    m = Model("BrokenBridge")
    for j, end in enumerate((6, 8, 7, 5)):
        y = (j - 1.5) * .77
        for i in range(end):
            x = .41 + i * .82
            tilt = rng.uniform(.04,.26) if i == end-1 else .002
            m.add(nt.block(rng,(.818,.76,.55),chips=8,bevel_w=.03),
                  "Marble" if (i+j)%3 else "Ivory",(x,y,-.26-tilt*.3),(0,tilt,0))
            if i < end-2:
                m.add(nt.block(rng,(.82,.77,.37),chips=3),"Ash",(x,y,-.71))
    for sign, n in ((1,4),(-1,6)):
        y = sign*1.37
        for j in range(n):
            x = .35 + j*.8
            m.turn([(0,0),(.14,0),(.125,.15),(.07,.2),(.07,.54),(.15,.62),(0,.63)],(x,y,0),"Ivory",10)
            for z in (.06,.66):
                m.add(nt.block(rng,(.81,.19,.11),chips=2,bevel_w=.014),"Gold",(x,y,z))
        for x in (.32,2.75):
            m.add(nt.block(rng,(.46,.48,1.48),chips=2),"Indigo",(x,y,0))
            m.turn([(0,0),(.39,0),(.32,.18),(.2,.21),(0,.21)],(x,y,.7),"Gold")
            m.orb((x,y,1.08),.16,"Slate",(1,1,1.67))
        for i in range(6):
            m.ring(3.84,.61,.64,(4.84,y*.84,-4.86),"Ash" if i%2 else "Ivory",
                   (pi/2,0,0),pi/2+(i+2)*pi/16,pi/2+(i+3)*pi/16,5)
        m.ring(3.51,.087,.68,(4.84,y*.84,-4.86),"Gold",(pi/2,0,0),.66*pi,pi,32)
    for i in range(85):
        r = rng.uniform(.03,.19)
        m.add(nt.block(rng,(2*r,r*1.3,r),chips=4,bevel_w=r*.09),
              rng.choice(("Slate","Ivory","Ash","Brass")),
              (rng.uniform(1,5.5),rng.choice((-1,1))*rng.uniform(.68,1.2),r*.48),
              (rng.uniform(-.2,.2),rng.uniform(-.27,.27),rng.uniform(0,pi)))
    return m.finish()


aa.export_glb(os.path.join(aa.ROOT,"captures","prologue","remnant.glb"),[broken_bridge()])
if "--remnant" not in sys.argv:
    rng.seed(581)
    aa.export_glb(os.path.join(aa.ROOT,"captures","prologue","sanctum.glb"),
                  [citadel(n) for n in ("Aerie","Mill","Pagoda","Astral","Aqueduct")] +
                  [bpy.data.objects["Sails"],orrery(),wings(),skybridge()])
