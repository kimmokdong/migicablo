"""기본 순례자. 기존 캐릭터를 덮어쓰지 않고 공통 몸체와 외형을 따로 출력한다."""
import sys, math, json, shutil
from pathlib import Path
import bpy
from mathutils import Vector, Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_player as p
from build_player import aa, ac, D

OUT = Path(aa.ROOT) / 'character-review'
OUT.mkdir(exist_ok=True)
CLOTH, TRIM, HIDE = 'M_ClothDark', 'M_Gold', 'M_Leather'


def legs():
    # 기존 부유 동작에 간섭하지 않도록 골반을 따라가며, 짧은 옷에서도 쓸 수 있게 무릎과 발목을 분리한다.
    for side, sign in [('L',1), ('R',-1)]:
        points = [(sign*x,y,z) for x,y,z in [(.072,0,.94),(.092,-.033,.557),(.113,.028,.196),(.113,-.107,.117)]]
        parent = 'hips'
        for n,a,b in zip(['thigh','shin','foot'],points,points[1:]):
            name = n+'.'+side
            p.J[name] = (a,b)
            p.PARENT[name] = parent
            p.BONES.append(name)
            parent = name
    ac.set_bone_order(p.BONES)


def foundation():
    # 1.8m 기준의 밀착형 퀼팅 내피. 분리한 외투 아래에서도 몸체를 유지한다.
    suit=ac.Part('lining')
    tab=[(1.52,.054,.05),(1.442,.132,.075),(1.415,.188,.09),(1.365,.194,.095),(1.33,.159,.111),
         (1.235,.148,.10),(1.13,.126,.089),(1.082,.12,.084),(1.05,.128,.089),
         (.99,.132,.098),(.947,.161,.102),(.908,.162,.099),(.875,.149,.08),(.844,.107,.069)]
    rings=[[Vector((x*math.sin(i*math.pi/12),-y*math.cos(i*math.pi/12),z)) for i in range(24)] for z,x,y in tab]
    ac.loft_rings(suit,rings,[[p.norm_top4(p.w_torso(z))]*24 for z,x,y in tab],
        lambda r,c: TRIM if r==7 else HIDE if r==8 else CLOTH,wrap=True,cap_start=True,cap_end=True)
    for side,sign in [('L',1),('R',-1)]:
        def weights(s,v):
            return p.norm_top4(p.seg_weights(-v.z,[('hips',-10,-.952),('thigh.'+side,-.952,-.557),
                ('shin.'+side,-.557,-.196),('foot.'+side,-.196,1)],.052))
        pts=[Vector((sign*x,y,z)) for x,y,z in [(.073,0,.952),(.077,-.003,.862),(.084,-.014,.752),
              (.092,-.033,.575),(.092,-.033,.54),(.098,-.019,.468),(.1,-.012,.441),
              (.101,-.006,.419),(.11,.018,.303),(.113,.028,.20),(.113,.017,.15)]]
        radii=[.062,.072,.073,.054,.052,.062,.067,.065,.054,.043,.046]
        lengths=[0]
        for a,b in zip(pts,pts[1:]): lengths.append(lengths[-1]+(b-a).length)
        radii=[(d/lengths[-1],r) for d,r in zip(lengths,radii)]
        ac.tube(suit,pts,lambda t:p.interp(radii,t),weights,
                lambda t:CLOTH if t<.61 else TRIM if .625<t<.66 else HIDE,cols=14,cap_start=True)
        foot={'foot.'+side:1.0}
        for z,rx,ry,rz,mat in [(.105,.063,.122,.025,CLOTH),(.138,.062,.119,.047,CLOTH),(.141,.064,.078,.05,HIDE)]:
            p.ellipsoid(suit,Vector((sign*.113,-.024,z)),rx,ry,rz,foot,mat,16,8)
        # 부츠의 발등을 가로지르는 가죽띠와 황동 잠금쇠
        at=Vector((sign*.113,-.077,.177))
        p.ellipsoid(suit,at,.06,.021,.012,foot,HIDE)
        p.gem(suit,at+Vector((0,-.018,.003)),.018,.014,.006,foot,TRIM,4)
        # 손목 이전까지의 내피와 장갑. 관절의 기준선은 기존 소매와 같다.
        line=ac.catmull(p.arm_path(side),7)
        arm='upperarm.'+side
        fore='forearm.'+side
        hand='hand.'+side
        p.ellipsoid(suit,Vector((sign*.175,.026,1.393)),.073,.072,.085,{'shoulder.'+side:.65,'chest':.35},CLOTH)
        def aw(t,v):
            return p.norm_top4(p.seg_weights(t,[('chest',-1,.04),('shoulder.'+side,.04,.103),
                (arm,.103,.49),(fore,.49,.85),(hand,.85,2)],.06))
        ac.tube(suit,line,lambda t:p.interp([(0,.044),(.105,.062),(.22,.06),(.46,.042),(.74,.029),(.85,.024),(.94,.024),(1,.012)],t),
                aw,lambda t:CLOTH if t<.83 else HIDE,cols=12,cap_start=True)
        a,b=map(Vector,p.J[hand])
        p.ellipsoid(suit,a.lerp(b,.48),.033,.029,.04,{hand:1},HIDE)
        for j in range(4):
            offset=Vector(((j-1.5)*.015,0,0))
            start=a.lerp(b,.63)+offset
            end=b+offset+Vector((0,-.006,-.011+.006*abs(j-1.5)))
            ac.tube(suit,[start,end,end+Vector((-sign*.006,-.013,.002))],lambda s:.01-.003*s,lambda s,v:{hand:1},lambda s:HIDE,cols=7,cap_start=True)
        p.ellipsoid(suit,a.lerp(b,.47)+Vector((-sign*.029,-.023,0)),.014,.017,.025,{hand:1},HIDE)
        p.ellipsoid(suit,a,.042,.04,.026,{hand:1},TRIM)
    p.parts.append((suit,{}))
    head=ac.Part('face')
    p.ellipsoid(head,Vector((0,0,1.58)),.137,.122,.139,{'head':1},CLOTH,24,16)
    for s in [-1,1]:
        p.ellipsoid(head,Vector((s*.049,-.113,1.583)),.023,.011,.016,{'head':1},'M_CrystalCore',14,8,s*.22)
    p.parts.append((head,{}))


def make_slot(arm, name, build):
    p.parts.clear()
    build()
    objs=[p.finish_object(part,kw,arm) for part,kw in p.parts]
    mesh=aa.join(objs,name) if len(objs)>1 else objs[0]
    mesh.name=mesh.data.name=name
    mesh['slot']=name
    used={f.material_index for f in mesh.data.polygons}
    aa.select_only(mesh)
    for i in reversed(range(len(mesh.material_slots))):
        if i not in used:
            mesh.active_material_index=i
            bpy.ops.object.material_slot_remove()
    aa.compute_masks(mesh,ao_samples=24,ao_dist=.6,moss=0,ground_ao=True)
    for v in mesh.data.color_attributes['Col'].data:
        r,g,_,a=v.color
        v.color=(r,g,0,a)
    mesh.parent=arm
    mesh.modifiers.new('Armature','ARMATURE').object=arm
    return mesh


def hood():
    p.HOOD_TOP=1.87
    p.HOOD_R=[(u,(x*1.12,y*1.13)) for u,(x,y) in p.HOOD_R]
    p.build_hood()
    for v in p.parts[-1][0].co:
        v.y-=.032*p.smoothstep(1.48,1.7,v.z)


def embroidery():
    panel=ac.Part('constellation')
    def at(x,z):
        return Vector((x,-p.coat_radius(z)[1]+.014,z))
    def stitch(points,r):
        ac.tube(panel,[at(x,z) for x,z in points],lambda t:r,lambda t,v:p.w_robe(v),
                lambda s:TRIM,cols=6,cap_start=True)
    stitch([(0,.98),(0,.84),(0,.74)],.005)
    stitch([(0,.74),(.065,.618),(0,.496),(-.065,.618),(0,.74)],.005)
    for z,x,y,mat in [(.806,.013,.03,TRIM),(.618,.029,.068,'M_CrystalCore'),(.446,.015,.03,TRIM),(.378,.009,.015,TRIM)]:
        v=at(0,z)
        p.gem(panel,v,x,y,.012,p.w_robe(v),mat,4)
    p.parts.append((panel,{}))


def clothes():
    p.build_coat()
    p.build_underrobe()
    p.build_torso()
    p.build_belt(straps=False)
    embroidery()
    p.build_core()
    p.build_mantle()
    for part,_ in p.parts:
        if part.name in ('mantle','cowl'):
            for v in part.co:
                if part.name=='cowl' and v.y>0:
                    v.y+=.021*p.smoothstep(.1,.23,v.y)
                v.z-=.112*max(0,1-abs(v.x)/.36)*p.smoothstep(-.04,.12,-v.y)
                v.x*=.94
        if part.name=='cowl':
            part.faces=[(idx,ac.MI[CLOTH] if m==ac.MI['M_ClothBlue'] else m,uv) for idx,m,uv in part.faces]
    p.build_collar()
    p.build_arm('L')
    p.build_arm('R')


def cape():
    p.build_cape()
    for part,_ in p.parts:
        if part.name=='cape':
            for v in part.co:
                # 상단은 어깨 덮개 아래로 수납하고 문장이 있는 등판은 원래 깊이를 유지한다.
                v.y-=.055*p.smoothstep(1.22,1.4,v.z)


def main():
    aa.reset()
    bpy.context.scene.render.fps=p.FPS
    bpy.context.preferences.filepaths.save_version=0
    legs()
    arm=p.make_armature()
    staff,tip=p.build_staff()
    slots=[('Body',foundation),('Robe',clothes),('Hood',hood),('Cape',cape),
           ('Staff',lambda:p.parts.append((staff,{})))]
    pieces=[make_slot(arm,name,builder) for name,builder in slots]
    anchors={'staff_tip':('staff',tip),'core':('chest',(0,-.17,1.30)),'head':('head',(0,-.02,1.62)),
             'back':('chest',(0,.165,1.35)),'waist':('hips',(0,0,1.02))}
    for name,(bone,pos) in anchors.items():
        o=aa.add_empty('SOCKET_'+name,(0,0,0))
        o.empty_display_size=.035
        o.parent=arm
        o.parent_type='BONE'
        o.parent_bone=bone
        bpy.context.view_layer.update()
        o.matrix_world=Matrix.Translation(Vector(pos))
    p.bake_all(arm)
    aa.select_only(arm)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'Pilgrim.blend'))
    path=aa.export_glb(str(OUT/'Pilgrim.glb'),[arm],animations=True)
    ac.strip_anim_channels(path,lambda n:n.startswith(('robe_','cape_')))
    js,_=ac.read_glb(path)
    assert {a['name'] for a in js['animations']}=={c[0] for c in p.CLIPS}
    assert {n['name'] for n in js['nodes'] if 'mesh' in n}=={s[0] for s in slots}
    assert all('skin' in n for n in js['nodes'] if 'mesh' in n)
    # 검사가 끝난 전체 착용 모델만 배포한다. 기존 캐릭터 파일은 보존한다.
    bones=[js['nodes'][i]['name'] for i in js['skins'][0]['joints']]
    assert len(js['skins'])==1 and set(bones)==set(p.BONES)
    dest=Path(aa.MODELS_DIR)/'char_pilgrim.glb'
    meta=dict(file=dest.name, tris=aa.tri_count(pieces), height=p.HOOD_TOP, bones=bones,
              animations=[dict(name=n,duration=d,loop=loop) for n,d,loop,_ in p.CLIPS],
              sockets=['SOCKET_'+n for n in anchors], materials=[m['name'] for m in js['materials']],
              front='+Z', hoverHeight=.15, parts=[name for name,_ in slots])
    shutil.copyfile(path,dest)
    dest.with_suffix('.manifest.json').write_text(json.dumps(meta,indent=2),encoding='utf-8')
    print('검사 완료',aa.tri_count(pieces),len(js['skins']),len(js['skins'][0]['joints']),len(js['animations']))


main()
