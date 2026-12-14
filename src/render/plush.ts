import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {Costume} from '../data/skins';

// 같은 관절을 따라가는 솜과 자수는 한 번에 그린다.
type Dye=number|'rind';
class Doll {
  readonly root=new T.Group();
  private shapes:T.BufferGeometry[]=[];
  paint(g:T.BufferGeometry,col:Dye,x:number,y:number,z:number,r=0){
    g.rotateZ(r).translate(x,y,z);
    const shape=g.index?g.toNonIndexed():g;
    shape.deleteAttribute('uv');
    const pos=shape.getAttribute('position');
    const color=new T.Color(col==='rind'?0x6dc946:col),data=new Float32Array(3*pos.count);
    for(let i=0;i<data.length;i+=3)color.toArray(data,i);
    shape.setAttribute('rind',new T.BufferAttribute(new Uint8Array(pos.count).fill(col==='rind'?1:0),1));
    shape.setAttribute('color',new T.BufferAttribute(data,3));
    this.shapes.push(shape);
    if(shape!==g)g.dispose();
  }
  puff(c:Dye,x:number,y:number,z:number,w:number,h=w,d=w,r=0){
    const n=w>.32?60:w>.18||h>.18?42:15;
    this.paint(new T.SphereGeometry(1,n,n*2/3).scale(w,h,d),c,x,y,z,r);
  }
  thread(c:number,width:number,...points:number[][]){
    const path=new T.CatmullRomCurve3(points.map(a=>new T.Vector3(...a)));
    this.paint(new T.TubeGeometry(path,Math.max(5,points.length*3),width,6,false),c,0,0,0);
  }
  patch(c:number,shape:T.Shape,x:number,y:number,z:number,thick:number,round:number,r=0){
    this.paint(new T.ExtrudeGeometry(shape,{depth:thick,bevelThickness:round,bevelSize:round,bevelSegments:3,curveSegments:8}),c,x,y,z,r);
  }
  finish(m:T.Material){
    const mesh=new T.Mesh(mergeGeometries(this.shapes),m);
    mesh.castShadow=true;
    this.root.add(mesh);
    this.shapes.forEach(g=>g.dispose());
    this.shapes.length=0;
  }
}

export function plushSuit(id:Costume,model:T.Object3D,materials:T.Material[],roots:T.Group[],motions:((t:number)=>void)[]){
  const cat=id==='tabby',rabbit=id==='berry',melon=id==='melon';
  const fur=cat?0xffa348:rabbit?0xffc0cf:0x6dc946;
  const milk=cat?0xffefd3:rabbit?0xfff7e7:0xfff5b3;
  const accent=cat?0xbe5220:rabbit?0xd53d68:0x116641;
  const blush=cat?0xff8187:rabbit?0xff7c9d:0xed2643;
  const ink=0x25192c,gold=0xffc234,white=0xfffcf3;
  const rind:Dye=melon?'rind':fur;
  const plush=new T.MeshStandardMaterial({vertexColors:true,roughness:.9,side:T.DoubleSide});
  // 벨벳 표면의 가장자리에 보송한 빛을 더하고 그늘에서도 얼굴을 읽을 수 있게 한다.
  plush.customProgramCacheKey=()=>melon?'plush-melon':'plush';
  plush.onBeforeCompile=shader=>{
    // 후드를 돌려 봐도 등까지 한 줄로 이어지도록 껍질 표면의 각도로 줄무늬를 그린다.
    if(melon){
      shader.vertexShader='attribute float rind; varying vec4 vRind;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n vRind=vec4(position,rind);');
      shader.fragmentShader='varying vec4 vRind;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if(vRind.w>.5){
          float y=vRind.y;
          float wave=sin(10.*atan(vRind.x,vRind.z+.036)+.38*sin(y*32.)+.12*sin(y*79.));
          diffuseColor.rgb=mix(vec3(.006,.133,.053),diffuseColor.rgb,smoothstep(-.46,-.06,wave));
        }`);
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float fuzz=pow(1.0-max(0.0,dot(normal,normalize(vViewPosition))),3.0);
      outgoingLight += diffuseColor.rgb*(0.15+0.44*fuzz)+vec3(.046)*fuzz;
      #include <opaque_fragment>`);
  };
  materials.push(plush);
  const pieces:Doll[]=[];
  function at(name:string,x=0,y=0,z=0){
    const d=new Doll();
    model.getObjectByName(name)!.add(d.root);
    d.root.position.set(x,y,z);pieces.push(d);roots.push(d.root);
    return d;
  }
  // 얼굴과 눈은 원본 모델을 그대로 쓴다. 후드의 단면을 돌려 안쪽까지 열린 솜 테두리를 만든다.
  const head=at('SOCKET_head',0,-.039,0);
  function hoodBand(color:Dye,profile:number[][]){
    const g=new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r,z)),melon?112:64);
    g.rotateX(Math.PI/2);
    const pos=g.getAttribute('position');
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const lift=Math.max(0,Math.hypot(x,y)-.161);
      pos.setXYZ(i,x,y+.41*lift,z+.14*y);
    }
    g.computeVertexNormals();
    head.paint(g,color,0,0,0);
  }
  hoodBand(rind,[[0,-.309],[.11,-.296],[.206,-.264],[.285,-.211],[.338,-.143],[.36,-.059],
    [.357,.013],[.335,.077],[.297,.126],[.25,.153],[.199,.161],[.182,.155]]);
  if(melon){
    hoodBand(milk,[[.312,.105],[.298,.134],[.274,.157],[.26,.16]]);
    hoodBand(blush,[[.275,.155],[.255,.174],[.218,.184],[.193,.176],[.17,.161],[.154,.13]]);
  }else hoodBand(milk,[[.209,.153],[.201,.17],[.184,.177],[.166,.169],[.155,.149],[.154,.123]]);
  hoodBand(0x19162d,[[.156,.133],[.15,.077],[.146,.012],[.124,-.051],[0,-.077]]);
  const body=at('SOCKET_waist');
  body.puff(rind,0,.014,0,melon?.348:.318,.386,melon?.309:.267);
  body.puff(milk,0,.022,.108,melon?.28:.247,.32,melon?.229:.193);
  body.puff(accent,0,.294,0,.292,.064,.255);
  for(const s of [-1,1]){
    // 팔다리는 각 뼈의 Y축을 따라 배치해 기존 시전 동작과 손잡이 위치를 유지한다.
    const side=s<0?'R':'L';
    const arm=at('upperarm'+side),sleeve=at('forearm'+side),paw=at('hand'+side);
    arm.puff(fur,0,.136,0,.109,.19,.112);
    sleeve.puff(fur,0,.105,0,.099,.17,.102);
    sleeve.puff(accent,0,.175,0,.1,.027,.102);
    paw.puff(melon?blush:milk,0,.067,0,.106,.12,.11);
    for(let i=-1;i<=1;i++)paw.puff(melon?blush:milk,.05*i,.145-.013*Math.abs(i),-.026,.045,.048,.06);
    if(!melon){
      paw.puff(blush,0,.07,-.103,.044,.037,.012);
      for(let i=-1;i<=1;i++)paw.puff(blush,.04*i,.118-.011*Math.abs(i),-.092,.014,.015,.013);
    }
    const thigh=at('thigh'+side),leg=at('shin'+side);
    thigh.puff(fur,s*.055,.182,0,.139,.281,.146);
    leg.puff(fur,s*.039,.148,0,.134,.25,.138);
    leg.puff(melon?blush:milk,s*.039,.336,-.081,.152,.143,.192);
    for(let i=-1;i<=1;i++)leg.puff(melon?blush:milk,s*.039+i*.075,.36,-.212,.061,.067,.07);
    if(cat){
      for(const y of [.067,.148])leg.puff(accent,s*.039,y,0,.141,.034,.145);
    }
    if(melon){
      leg.puff(accent,s*.039,.164,0,.143,.045,.149);
      leg.puff(milk,s*.039,.211,-.012,.147,.046,.158);
      for(let i=-1;i<=1;i++)leg.puff(ink,s*.039+i*.058,.298,-.266+.014*Math.abs(i),.009,.016,.012);
      sleeve.puff(milk,0,.207,0,.103,.029,.105);
      continue;
    }
    const ear=at('SOCKET_head',s*.211,.204,-.032);
    if(rabbit){
      const fold=s>0;
      ear.puff(fur,0,.198,0,.104,fold?.268:.333,.093);
      ear.puff(blush,0,.226,.045,.06,fold?.183:.247,.061);
      if(fold){
        ear.puff(fur,-.022,.34,.104,.113,.146,.086,-.32);
        ear.puff(milk,-.039,.264,.145,.099,.079,.047);
      }
      motions.push(t=>ear.root.rotation.z=-s*((fold?.55:.035)+.062*Math.sin(2.4*t+s)));
    }else{
      const tri=new T.Shape();
      tri.moveTo(-.105,0);tri.quadraticCurveTo(-.061,.198,0,.231);
      tri.quadraticCurveTo(.06,.195,.105,0);tri.closePath();
      ear.patch(fur,tri,0,-.03,-.064,.136,.036);
      const inner=new T.Shape();inner.moveTo(-.072,0);inner.lineTo(0,.165);inner.lineTo(.072,0);inner.closePath();
      ear.patch(blush,inner,0,.009,.109,.008,.008);
      motions.push(t=>ear.root.rotation.z=-s*(.31+.075*Math.pow(Math.max(0,Math.sin(t*2.2+s)),10)));
    }
    // 동물의 표정은 후드 이마에 작게 수놓는다.
    head.puff(ink,s*.093,.244,.19,.019,.025,.013);
    head.puff(white,s*.093-.004,.252,.202,.006);
    head.puff(blush,s*.137,.215,.186,.027,.013,.008);
    head.thread(ink,.005,[0,.226,.201],[s*.018,.21,.203],[s*.041,.222,.202]);
    if(cat){
      for(let i=0;i<2;i++)head.thread(ink,.005,[s*.227,.047-i*.058,.162],[s*.29,.066-i*.08,.143],[s*.389,.087-i*.105,.11]);
      head.puff(accent,s*.321,.12,.057,.02,.061,.029,-.53*s);
    }
  }
  if(!melon)head.puff(cat?0xbd5855:ink,0,.23,.202,.015,.01,.01);
  if(cat){
    for(let i=-1;i<=1;i++)head.puff(accent,.049*i,.345,.155,.014,.042-.012*Math.abs(i),.017,.16*i);
    const tail=at('hips',0,-.061,-.162);
    tail.thread(fur,.074,[0,0,0],[.255,-.077,-.14],[.503,.07,-.204],[.525,.318,-.205],[.444,.388,-.193]);
    tail.puff(milk,.451,.382,-.193,.085,.077,.079);
    for(const y of [.095,.177,.259])tail.puff(accent,.523,y,-.205,.078,.022,.079);
    motions.push(t=>tail.root.rotation.z=.19*Math.sin(2.05*t));
    body.puff(gold,0,.231,.292,.088);
    body.puff(ink,0,.222,.379,.02,.018,.006);
    body.thread(ink,.005,[0,.221,.379],[0,.19,.37],[0,.158,.34]);
    body.puff(white,-.028,.27,.358,.018);
  }else if(rabbit){
    body.puff(milk,0,-.039,-.302,.155);
    for(const s of [-1,1])body.puff(accent,s*.094,.254,.267,.092,.072,.047,s*.35);
    body.puff(0xe5344d,0,.233,.314,.082,.103,.061);
    for(const s of [-1,0,1])body.puff(0x448855,s*.04,.314,.359,.043,.019,.024,s*-.48);
    for(let i=-1;i<=1;i++)body.puff(milk,i*.037,.235-i%2*.03,.373,.007,.013,.007);
    head.puff(accent,.201,.248,.145,.038);
    for(const s of [-1,1])head.puff(accent,.201+.053*s,.248,.138,.042,.058,.032,.4*s);
  }else{
    // 과육 단면을 따라 씨앗을 박고, 꼭지의 잎과 덩굴은 걸을 때 살짝 흔들린다.
    body.puff(blush,0,.022,.135,.251,.291,.224);
    for(const [x,y] of [[0,.194],[-.124,.146],[.124,.146],[-.065,.04],[.065,.04],
      [-.162,-.037],[.162,-.037],[0,-.072],[-.087,-.152],[.087,-.152]]){
      const z=.135+.224*Math.sqrt(1-(x/.251)**2-((y-.022)/.291)**2);
      body.puff(ink,x,y,z,.017,.032,.014,x*2.3);
    }
    for(let i=0;i<14;i++){
      const a=2*Math.PI*i/14,x=.225*Math.sin(a),y=.225*Math.cos(a);
      head.puff(ink,x,y+.026,.184+.14*y,.01,.019,.009,-a);
    }
    const vine=at('SOCKET_head',0,.373,-.022);
    vine.thread(accent,.028,[0,-.037,0],[.008,.056,0],[-.028,.117,.01],[-.085,.148,.015]);
    vine.thread(0x68b432,.009,[0,.064,0],[.103,.134,0],[.17,.134,0],[.184,.204,0],[.123,.216,0],[.128,.176,0]);
    for(const s of [-1,1]){
      vine.puff(s<0?0x20944c:0x49bb43,s*.101,.061,.02,.113,.046,.058,s*.33);
      vine.thread(0xacdf50,.005,[0,.034,.052],[s*.088,.057,.078],[s*.178,.087,.052]);
    }
    motions.push(t=>vine.root.rotation.z=.095*Math.sin(t*2.7));
    // 등에는 하얀 속껍질이 둘러진 반달 수박 가방을 단다.
    const bag=at('SOCKET_waist',0,.024,-.281);
    for(const [radius,color,z] of [[.214,accent,-.046],[.19,milk,-.065],[.169,blush,-.079]]){
      const slice=new T.Shape();
      slice.absarc(0,.085,radius,Math.PI,2*Math.PI,false);slice.closePath();
      bag.patch(color,slice,0,(radius-.214)*.26,z,.077,.009);
    }
    for(const x of [-.108,-.055,0,.055,.108])bag.puff(ink,x,-.017+4*x*x,-.091,.009,.016,.008,x*6);
    motions.push(t=>bag.root.rotation.z=.09*Math.sin(t*2.7));
  }
  pieces.forEach(p=>p.finish(plush));
}
