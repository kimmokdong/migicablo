import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {plushSuit} from './plush';
import {parts,sets,type Outfit,type Part,type Style} from '../data/skins';

const tau=2*Math.PI;
type Mount='head'|'core'|'back'|'waist'|'staff_tip';
type Motion=(t:number)=>void;

// 고정 장식은 같은 재질끼리 합쳐서 그린다. 움직이는 부분만 독립된 축을 둔다.
class Carving {
  readonly root=new T.Group();
  private surfaces=new Map<T.Material,T.BufferGeometry[]>();
  add(shape:T.BufferGeometry,m:T.Material,x:number,y:number,z:number,rz=0,rx=0,ry=0){
    shape.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x,y,z);
    const flat=shape.index?shape.toNonIndexed():shape;
    flat.deleteAttribute('uv');
    flat.computeVertexNormals();
    if(!this.surfaces.has(m)) this.surfaces.set(m,[]);
    this.surfaces.get(m)!.push(flat);
    if(flat!==shape) shape.dispose();
  }
  jewel(m:T.Material,x:number,y:number,z:number,w:number,h:number,d=w,r=0){
    this.add(new T.OctahedronGeometry(1).scale(w,h,d),m,x,y,z,r);
  }
  ring(m:T.Material,x:number,y:number,z:number,r:number,t:number,rx=0,ry=0,arc=tau,rz=0){
    this.add(new T.TorusGeometry(r,t,6,48,arc),m,x,y,z,rz,rx,ry);
  }
  rod(m:T.Material,a:number[],b:number[],w:number,end=w,n=8){
    const start=new T.Vector3(...a),v=new T.Vector3(...b).sub(start),c=start.addScaledVector(v,.5);
    const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());
    const length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    this.add(new T.CylinderGeometry(end,w,length,n).applyQuaternion(q),m,c.x,c.y,c.z);
  }
  // 깃과 잎의 가운데는 두껍게, 가장자리는 얇게 접어 빛을 받는다.
  blade(m:T.Material,x:number,y:number,z:number,dx:number,dy:number,width:number,bend=0,depth=.025){
    const len=Math.hypot(dx,dy),u=-dy/len,v=dx/len;
    const pt=(t:number,k:number,h:number)=>[x+t*dx+k*u,y+t*dy+k*v,z+h];
    const points=[pt(0,0,0),pt(.38,width+bend,0),pt(1,0,0),pt(.55,-width+bend,0)];
    const data:number[]=[];
    for(let i=0;i<4;i++)for(const sign of [1,-1]){
      data.push(...points[i],...points[(i+sign+4)%4],...pt(.46,bend,sign*depth));
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(data,3));
    this.add(geo,m,0,0,0);
  }
  finish(){
    for(const [mat,geos] of this.surfaces){
      const mesh=new T.Mesh(mergeGeometries(geos),mat);
      this.root.add(mesh);
      geos.forEach(g=>g.dispose());
    }
    this.surfaces.clear();
  }
}

function ornament(style:Style,part:Part,anchor:(s:Mount)=>T.Object3D,materials:T.Material[],roots:T.Group[],motions:Motion[]){
  const palette=sets[style];
  const mat=(color:number,metalness=.15,roughness=.45,glow=0)=>{
    const m=new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide,emissive:color,emissiveIntensity:glow});
    materials.push(m);return m;
  };
  const metal=mat(palette.metal,.61,.29,.32),gem=mat(palette.gem,.22,.22,.9);
  const dark=mat(palette.lining,.13,.66,.21),cloth=mat(palette.cloth,.12,.59,.24);
  const white=mat(0xfff4cf,.38,.3,.46);
  const material:Record<string,T.Material>={M_ClothBlue:cloth,M_ClothDark:dark,M_CrystalCore:gem,M_Rune:gem,M_Gold:metal,M_Leather:dark};
  const shapes:Carving[]=[];
  const attach=(s:Mount,x=0,y=0,z=0)=>{
    const c=new Carving();
    anchor(s).add(c.root);c.root.position.set(x,y,z);
    roots.push(c.root);shapes.push(c);return c;
  };
  const raven=style==='raven',grove=style==='grove',dragon=style==='ember',ice=style==='frost',sun=style==='eclipse';
  if(part==='Hood'){
    const h=attach('head');
    if(raven){
      // 금속 깃을 눈가에 겹쳐 쌓고 중앙에 짧은 부리를 단다.
      for(const s of [-1,1]){
        for(let i=0;i<4;i++){
          h.blade(i===0?metal:dark,s*(.046+i*.028),.012,.142-i*.014,s*(.165+i*.013),.09+i*.075,.038,.016*s);
          h.blade(i===2?gem:cloth,s*.135,-.014,.13,s*(.155-i*.018),-.143+i*.037,.022);
        }
        h.jewel(gem,s*.057,-.031,.125,.034,.011,.012,s*.23);
      }
      h.jewel(metal,0,-.034,.133,.038,.101,.079);
      h.jewel(gem,0,.108,.155,.019,.053);
    }else if(grove){
      // 비스듬히 접힌 고깔과 황동 테두리
      const profile=[[.04,.04],[.35,.038],[.44,.07],[.26,.08],[.255,.13],[.216,.25],[.09,.39],[.005,.56]];
      const hat=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),36);
      const pos=hat.attributes.position;
      for(let i=0;i<pos.count;i++){
        const y=pos.getY(i),x=pos.getX(i);
        pos.setXYZ(i,x+Math.max(0,y-.26)**2*2.2,y,pos.getZ(i)-.045);
      }
      h.add(hat,cloth,0,0,0);
      h.ring(metal,0,.07,-.045,.438,.009,Math.PI/2,0);
      h.add(new T.CylinderGeometry(.24,.262,.063,32),dark,0,.174,-.045);
      h.blade(metal,.146,.135,.136,.19,.27,.045,-.018);
      h.blade(gem,.159,.145,.142,.09,.2,.032);
      h.jewel(gem,0,.175,.212,.036,.043);
    }else if(dragon){
      for(const s of [-1,1]){
        const curve=[[.15,.03,0],[.254,.09,-.06],[.29,.215,-.115],[.26,.32,-.14],[.19,.414,-.1]];
        for(let i=0;i<4;i++){
          const a=curve[i],b=curve[i+1];
          h.rod(i===3?metal:dark,[s*a[0],a[1],a[2]],[s*b[0],b[1],b[2]],.076-i*.018,i===3?0:.06-i*.018);
        }
        h.jewel(metal,.207*s,.07,.026,.054,.087,.063,-s*.6);
        h.blade(gem,.15*s,.018,.084,s*.2,.14,.03);
      }
      h.jewel(gem,0,.144,.162,.024,.049);
    }else if(ice){
      for(let i=-3;i<=3;i++){
        const a=i*.46,x=.218*Math.sin(a),z=.19*Math.cos(a)-.025;
        const len=(i%2===0?.225:.15)+(i===0?.085:0);
        h.blade(i%2===0?metal:cloth,x,.112,z,.135*Math.sin(a),len,.048);
        h.jewel(gem,x,.136,z+.013,.02,.045,.022,-a*.3);
      }
      h.ring(metal,0,.123,-.03,.21,.013,Math.PI/2);
    }else{
      const halo=attach('head',0,.123,-.385);
      halo.ring(metal,0,0,0,.366,.015);
      halo.ring(gem,0,0,0,.326,.004);
      for(let i=0;i<16;i++){
        const a=i*tau/16;
        halo.jewel(i%2?gem:metal,.374*Math.sin(a),.374*Math.cos(a),0,.022,i%2?.038:.101,.022,-a);
      }
      motions.push(t=>halo.root.rotation.z=t*.19);
      for(const s of [-1,1]) for(let i=0;i<3;i++){
        h.blade(i===1?white:metal,s*.148,.015+i*.026,.098-i*.035,s*(.21-i*.04),.105+i*.085,.032);
      }
      h.jewel(metal,0,.17,.163,.046,.098);
      h.jewel(gem,0,.16,.194,.019,.05);
    }
  }
  if(part==='Robe'){
    const chest=attach('core'),belt=attach('waist');
    for(const s of [-1,1]){
      const n=grove?2:dragon?3:ice?4:5;
      for(let i=0;i<n;i++){
        const x=s*(.207+i*.037),y=.105-i*.024;
        if(grove) chest.blade(metal,x,y,.057,s*.093,-.134,.032);
        if(dragon) chest.blade(i===1?metal:dark,x,y,-.078,s*(.137+i*.037),.19-i*.043,.066);
        if(ice) chest.blade(i%2?gem:metal,x,y,-.068,s*(.105+i*.027),.194-i*.026,.041);
        if(raven){
          chest.blade(i%2?dark:metal,x,y,-.016,s*(.204-i*.011),.138-i*.068,.039,-.022*s);
          chest.jewel(gem,x,y-.016,.063,.014,.029);
        }
        if(sun) chest.blade(i%2?metal:white,x,y,-.045,s*.191,.174-i*.051,.045);
      }
      for(let i=0;i<(grove?3:6);i++){
        const a=i*.23;
        belt.jewel(i%2?metal:gem,s*.162*Math.sin(a),-.02-.03*Math.sin(3*a),.143*Math.cos(a),.018,.027,.016);
      }
    }
    if(!grove){
      const medallion=attach('core',0,0,.033);
      medallion.ring(metal,0,0,0,.094,.006);
      for(let i=0;i<8;i++){
        const a=tau*i/8;
        medallion.jewel(i%2?gem:metal,.098*Math.sin(a),.098*Math.cos(a),0,.011,.026,.009,-a);
      }
      if(ice||sun) motions.push(t=>medallion.root.rotation.z=t*.6);
    }
    if(raven){
      for(let i=0;i<3;i++){
        const chain=attach('waist',.164,.03-i*.06,.092);
        chain.ring(metal,0,0,0,.035,.006,0,i%2?.97:0);
        if(i===2)chain.jewel(gem,0,-.076,0,.023,.054);
        motions.push(t=>chain.root.rotation.z=.16*Math.sin(2*t+i*.35));
      }
    }
    if(sun){
      const orbit=attach('waist',0,-.2,0);
      orbit.ring(metal,0,0,0,.433,.006,Math.PI/2);
      for(let i=0;i<12;i++){
        const a=tau*i/12;
        orbit.jewel(i%3?metal:gem,Math.sin(a)*.433,0,Math.cos(a)*.433,.018,i%3?.03:.064);
      }
      motions.push(t=>{orbit.root.rotation.y=t*.52;orbit.root.rotation.z=Math.sin(t)*.12;});
    }
  }
  if(part==='Cape'){
    for(const s of [-1,1]){
      const c=attach('back',s*.15,-.027,-.207);
      if(raven){
        for(let i=0;i<13;i++){
          const t=i/12, x=s*(.97-.59*t),y=.54-1.55*t;
          c.blade(i%3?cloth:dark,0,0,-.014*i,x,y,.117,.108*s,.042);
          c.blade(i%4===0?gem:metal,.26*x,.26*y,.037-.014*i,.63*x,.63*y,.011,.024*s);
          c.blade(i%2?dark:cloth,0,0,.072-.014*i,x*.59,y*.57,.064,.073*s,.03);
        }
        for(let i=0;i<4;i++){
          const mote=attach('back',0,0,-.42);
          mote.jewel(i%2?gem:metal,0,0,0,.014,.041,.013,s*.45);
          motions.push(t=>{
            const q=(t*.31+i*.25)%1;
            mote.root.position.set(s*(.6+.32*Math.sin(q*3+i)),.31-1.3*q,-.45);
            mote.root.scale.setScalar(Math.sin(q*Math.PI));
          });
        }
        motions.push(t=>{c.root.rotation.z=s*.093*Math.sin(1.86*t);c.root.rotation.y=s*.21;});
      }else if(grove){
        for(let i=0;i<4;i++){
          c.blade(i%2?cloth:dark,0,0,-i*.016,s*(.4-i*.118),-.22-i*.175,.085);
          c.blade(metal,0,0,-.03-i*.016,s*(.393-i*.117),-.213-i*.17,.009);
        }
      }else if(dragon){
        const pts=[[0,0],[s*.44,.385],[s*.75,.22],[s*.9,-.065],[s*.73,-.46],[s*.43,-.62],[s*.13,-.65]];
        // 용 날개의 뼈대와 안쪽으로 휘어진 막
        for(let i=2;i<6;i++){
          const a=pts[i],b=pts[i+1],v=pts[1];
          const wing=new T.Shape();
          wing.moveTo(v[0],v[1]);wing.lineTo(a[0],a[1]);
          wing.quadraticCurveTo((a[0]+b[0])*.36,(a[1]+b[1])*.34+.19,b[0],b[1]);
          wing.lineTo(v[0],v[1]);
          c.add(new T.ShapeGeometry(wing),i%2?cloth:dark,0,0,0);
        }
        c.blade(cloth,0,-.03,-.012,s*.35,-.44,.208);
        c.rod(dark,[0,0,0],[s*.44,.385,0],.06,.045);
        c.jewel(gem,s*.44,.385,0,.056,.086);
        for(const [x,y] of pts.slice(2)) c.rod(metal,[s*.44,.385,0],[x,y,-.008],.021,.004);
      }else if(ice){
        for(let i=0;i<6;i++){
          const a=.78-i*.31, r=.84-.033*i;
          const x=s*Math.cos(a),y=Math.sin(a);
          c.blade(i%2?metal:cloth,.176*x,.176*y,-.025*i,r*x,r*y,.092,0,.062);
          c.blade(gem,.26*x,.26*y,.047-.025*i,.45*x,.45*y,.019);
          c.jewel(gem,(r+.27)*x,(r+.27)*y,0,.024,.062,.027,Math.atan2(y,x)-Math.PI/2);
        }
      }else{
        for(let j=0;j<3;j++){
          const wing=attach('back',s*.21,.045-j*.119,-.218-j*.079);
          const a=.67-j*.64;
          for(let i=0;i<8;i++){
            const len=(1.15-.093*i)*(1-.125*j),angle=a-.063*i;
            const x=s*len*Math.cos(angle),y=len*Math.sin(angle);
            wing.blade(i===0||i===7?metal:i%3?white:cloth,0,-i*.017,-.019*i,x,y,.079,.061*s,.03);
            if(i%2===0)wing.blade(gem,x*.57,y*.57-i*.017,-.019*i+.032,x*.36,y*.36,.016);
          }
          wing.jewel(metal,s*.194,.1-j*.066,.06,.087,.168,.04,-s*.47);
          motions.push(t=>wing.root.rotation.z=s*(.076*Math.sin(1.6*t+j*.5)));
        }
      }
      if(ice||dragon) motions.push(t=>{
        c.root.rotation.y=s*(.23+.17*Math.sin(t*1.5));
        c.root.position.y=-.027+(ice?.062:0)*Math.sin(1.7*t);
      });
    }
  }
  if(part==='Staff'){
    // 지팡이 끝은 기존 시전 위치를 유지하며 손잡이 중심은 그 아래 1m에 둔다.
    const wand=attach('staff_tip');
    wand.rod(dark,[0,-1.97,0],[0,-.21,0],.015,.024,12);
    wand.rod(metal,[0,-1.94,0],[0,-2.018,0],.026,.001);
    for(const y of [-1.89,-1.1,-.9,-.48,-.39,-.31,-.24])wand.ring(metal,0,y,0,.024,.006,Math.PI/2);
    if(raven){
      const moon=attach('staff_tip');
      const edge=new T.Shape();
      edge.absarc(0,0,.228,.81,tau-.81,false);
      edge.absarc(.118,0,.17,-1.34,1.34,true);
      moon.add(new T.ExtrudeGeometry(edge,{depth:.036,bevelThickness:.009,bevelSize:.008,bevelSegments:2}),metal,0,0,-.02,-.37);
      moon.jewel(gem,.042,0,0,.047,.106);
      moon.ring(gem,0,0,0,.248,.004,0,0,Math.PI*1.4,.95);
      for(const s of [-1,1])wand.blade(dark,0,-.39,0,s*.147,.204,.038);
      motions.push(t=>moon.root.rotation.z=.19*Math.sin(2*t));
    }else if(grove){
      for(const s of [-1,1]){
        wand.blade(metal,0,-.36,0,s*.13,.4,.026);
        wand.blade(cloth,s*.127,.014,0,-s*.072,.196,.055);
        wand.blade(cloth,0,-.27,0,s*.189,.126,.052);
      }
      wand.add(new T.IcosahedronGeometry(.09,1),gem,0,0,0);
    }else if(dragon){
      for(const s of [-1,1]){
        wand.blade(metal,0,-.35,0,s*.184,.429,.055,-.023*s);
        wand.blade(dark,s*.123,-.13,0,s*.114,.091,.049);
      }
      wand.jewel(gem,0,.014,0,.087,.286,.065);
      wand.jewel(metal,0,-.247,0,.064,.092);
    }else{
      const top=attach('staff_tip');
      if(ice){
        top.jewel(gem,0,0,0,.085,.244);
        for(let i=0;i<6;i++){
          const a=i*tau/6;
          top.jewel(i%2?metal:cloth,.147*Math.cos(a),i%2?-.019:.052,.147*Math.sin(a),.033,.104);
        }
        motions.push(t=>{top.root.rotation.y=t*1.3;top.root.position.y=.033*Math.sin(2*t)});
      }else{
        top.add(new T.IcosahedronGeometry(.114,2),dark,0,0,0);
        top.ring(gem,0,0,0,.124,.014);
        for(let i=0;i<3;i++){
          const r=.169+.045*i,a=i*1.03;
          top.ring(metal,0,0,0,r,.007,a,.2*i);
          top.jewel(i%2?white:gem,r*Math.cos(i*.2),0,-r*Math.sin(i*.2),.027,.043);
        }
        motions.push(t=>{top.root.rotation.z=t*.8;top.root.rotation.y=.48*Math.sin(t*1.6)});
      }
    }
  }
  shapes.forEach(c=>c.finish());
  return material;
}

// 기존 로브의 뼈 가중치를 유지한 채 옷단을 재단한다. 끝단 자수는 정점 색으로 함께 변형된다.
function tailor(source:T.BufferGeometry,style:Style,embroidery:boolean){
  const geo=source.clone();
  const pos=geo.getAttribute('position');
  const shades=new Float32Array(pos.count*3);
  const colors=new T.Color();
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const a=Math.atan2(x,z), k=T.MathUtils.smoothstep(1-y,0,.78);
    const fold=Math.cos(a*(style==='grove'?7:style==='ember'?9:style==='frost'?12:6));
    let width=1,lift=0;
    if(style==='grove'){width=1-.12*k;lift=k*(.102+.057*fold)}
    if(style==='ember'){width=1+.085*k;lift=k*(.084+.065*Math.sin(a*5))}
    if(style==='frost'){width=1+.24*k;lift=k*(.062+.056*fold)}
    if(style==='raven'){width=1+.18*k;lift=k*(.102+.098*Math.sin(a*8))}
    if(style==='eclipse'){width=1+.32*k;lift=k*(.045+.04*fold)}
    pos.setXYZ(i,x*width,y+lift,z);
    if(embroidery){
      const line=Math.abs(y-.575-.038*fold);
      const hue=style==='raven'?0xde3581:style==='frost'?0xb0fdff:style==='grove'?0x8fdb69:style==='ember'?0xff6419:0xffc667;
      const accent=style==='eclipse'?.32+.68*Math.pow(Math.abs(fold),4):.68;
      colors.setHex(0xffffff).lerp(new T.Color(hue),Math.max(0,1-line/.09)*accent);
      if(y<.48)colors.multiplyScalar(.77+.21*fold);
      colors.toArray(shades,i*3);
    }
  }
  if(embroidery)geo.setAttribute('color',new T.BufferAttribute(shades,3));
  geo.computeVertexNormals();geo.computeBoundingSphere();geo.computeBoundingBox();
  return geo;
}

export class SkinView {
  private roots:T.Group[]=[];
  private materials:T.Material[]=[];
  private motions:Motion[]=[];
  private tailored=new Map<T.Mesh,T.BufferGeometry>();
  private original=new Map<T.Mesh,T.Material>();
  private active='';
  private time=0;
  constructor(private model:T.Object3D){
    for(const p of parts) model.getObjectByName(p)!.traverse(o=>{
      if(o instanceof T.Mesh)this.original.set(o,o.material);
    });
  }
  apply(outfit:Outfit){
    const key=(outfit.costume??'')+parts.map(p=>outfit[p]).join('/');
    if(key===this.active)return;
    this.clear();
    this.active=key;
    if(outfit.costume){
      for(const name of ['Hood','Robe','Cape'])this.model.getObjectByName(name)!.visible=false;
      // 몸과 얼굴이 한 메시라 머리뼈에 묶인 면만 남긴다. 원래 얼굴과 눈은 후드 입구에 맞춘다.
      this.model.getObjectByName('Body')!.traverse(o=>{
        if(!(o instanceof T.SkinnedMesh))return;
        const geo=o.geometry.clone();
        const head=o.skeleton.bones.findIndex(b=>b.name==='head');
        const joint=geo.getAttribute('skinIndex');
        const index=geo.getIndex();
        const faces:number[]=[];
        for(let i=0;i<(index?.count??joint.count);i+=3){
          const a=index?index.getX(i):i;
          if(joint.getX(a)===head)faces.push(a,index?index.getX(i+1):i+1,index?index.getX(i+2):i+2);
        }
        geo.setIndex(faces);
        geo.translate(0,0,.067);
        this.tailored.set(o,o.geometry);
        o.geometry=geo;
      });
      plushSuit(outfit.costume,this.model,this.materials,this.roots,this.motions);
    }
    for(const p of parts){
      if(outfit.costume&&p!=='Staff')continue;
      const style=outfit[p];
      if(style==='blue')continue;
      const group=this.model.getObjectByName(p)!;
      const map=ornament(style,p,s=>this.model.getObjectByName('SOCKET_'+s)!,this.materials,this.roots,this.motions);
      if(p==='Staff')group.visible=false;
      else group.traverse(o=>{
        if(o instanceof T.Mesh){
          const n=this.original.get(o)!.name;
          if(map[n])o.material=map[n];
          if(p==='Robe'){
            const embroidery=n==='M_ClothBlue';
            this.tailored.set(o,o.geometry);
            o.geometry=tailor(o.geometry,style,embroidery);
            if(embroidery)map[n].vertexColors=true;
          }
        }
      });
    }
  }
  update(dt:number){
    this.time+=dt;
    for(const f of this.motions)f(this.time);
  }
  clear(){
    for(const name of parts)this.model.getObjectByName(name)!.visible=true;
    this.tailored.forEach((geo,o)=>{o.geometry.dispose();o.geometry=geo});
    this.tailored.clear();
    this.original.forEach((m,o)=>o.material=m);
    for(const root of this.roots){
      root.removeFromParent();
      root.traverse(o=>{if(o instanceof T.Mesh)o.geometry.dispose()});
    }
    this.materials.forEach(m=>m.dispose());
    this.roots=[];this.motions=[];this.materials=[];this.active='';
  }
}
