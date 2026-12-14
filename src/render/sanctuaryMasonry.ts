import * as T from 'three';
import { jewelCut, jewelMaterial } from './sanctuaryFx';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const stone = 0xccb8a2, light = 0xead6b6, dark = 0x826e72, gold = 0xe5ae50, wood = 0x754132;
export const tau = Math.PI * 2;
export type Parent = T.Object3D;
export function group(parent: Parent, x = 0, y = 0, z = 0, yaw = 0) {
  const g = new T.Group();
  parent.add(g); g.position.set(x, y, z); g.rotation.y = yaw;
  return g;
}

// 원기둥을 세로로 파낸 홈이 빛을 받도록 표면과 법선을 같이 바꾼다.
function flutedDrum(broken=false) {
  const g=new T.CylinderGeometry(1,1,1,80);
  const pos=g.attributes.position;
  for (let i=0;i<pos.count;i++) {
    const angle=Math.atan2(pos.getX(i),pos.getZ(i));
    const r=1-.093*Math.sin(angle*8)**2;
    const x=pos.getX(i)*r,z=pos.getZ(i)*r;
    let y=pos.getY(i);
    if (broken && y>0) {
      const edge=Math.hypot(x,z);
      y+=.18*x-.105*z+edge*(.058*Math.sin(5*angle)+.038*Math.sin(13*angle)+.026*Math.cos(21*angle));
    }
    pos.setXYZ(i,x,y,z);
  }
  g.computeVertexNormals();
  return g;
}

// 아치 중심각에 맞춘 쐐기돌. 바깥 모서리의 빛이 끊겨 보이게 미세한 줄눈을 둔다.
function voussoir(tile?:number) {
  const half=Math.PI/34-.009;
  const shape=new T.Shape();
  shape.absarc(0,0,1.095,Math.PI/2-half,Math.PI/2+half,false);
  shape.absarc(0,0,.905,Math.PI/2+half,Math.PI/2-half,true);
  shape.closePath();
  const g=new T.ExtrudeGeometry(shape,{depth:1,bevelSegments:2,bevelSize:.006,bevelThickness:.014,curveSegments:12}).translate(0,0,-.5);
  if(tile===undefined) return g;
  const {position:pos,normal,uv}=g.attributes;
  for(let i=0;i<pos.count;i++){
    // 앞면은 각도와 반지름으로 펴서 쐐기돌 하나에 그림 한 칸을 배치한다.
    const x=pos.getX(i),y=pos.getY(i),d=pos.getZ(i);
    const front=Math.abs(normal.getZ(i))>.5;
    const around=.5+.49*Math.atan2(x,y)/half;
    const along=.5+(Math.hypot(x,y)-1)*5.08;
    const u=front || Math.abs(normal.getY(i))>.5?around:d+.5;
    const v=front || Math.abs(normal.getX(i))>.5?along:d+.5;
    const cell=(!front && tile===4)?2:tile;
    uv.setXY(i,(cell%3+T.MathUtils.clamp(u,.012,.988))/3,(Math.floor(cell/3)+T.MathUtils.clamp(v,.012,.988))/3);
  }
  return g;
}

// 결 방향은 판재의 긴 변을 따라가고, 얇은 선반에는 무늬의 일부만 쓴다.
function timber(upright:boolean) {
  const g=new RoundedBoxGeometry(1,1,1,1,.048);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++){
    const x=uv.getX(i),y=uv.getY(i);
    uv.setXY(i,upright?y:x,(upright?x:y)*.268+(upright?.45:.13));
  }
  return g;
}

// 판석은 아래쪽을 둥글게 깎고 기와는 실제로 굴곡진 단면을 처마 방향으로 뽑는다.
function roofTile(slate:boolean) {
  const s=new T.Shape();
  if(slate) {
    s.moveTo(-.5,.5); s.lineTo(-.5,-.16);
    s.bezierCurveTo(-.5,-.6,.5,-.6,.5,-.16); s.lineTo(.5,.5);
  } else {
    s.moveTo(-.5,-.46);
    s.bezierCurveTo(-.36,.91,.36,.91,.5,-.46);
    s.lineTo(.49,-.73); s.bezierCurveTo(.27,.41,-.28,.41,-.49,-.73);
  }
  s.closePath();
  const g=new T.ExtrudeGeometry(s,{depth:1,curveSegments:6,bevelThickness:.025,bevelSize:.012,bevelSegments:1});
  g.translate(0,0,-.5);
  if(slate) g.rotateX(-Math.PI/2);
  return g;
}

const hues = [0xe9dfd5,0xffefdc,0xd6cccb,0xf4e9d5,0xe1dbd6];

// 건물별로 고정 장식물을 묶는다. 수백 권의 책과 석재를 각각 그리지 않는다.
export class Masonry {
  readonly cube = new RoundedBoxGeometry(1, 1, 1, 1, .045);
  readonly block = new RoundedBoxGeometry(1,1,1,1,.023);
  readonly plank = new T.BoxGeometry();
  readonly limestone = new T.MeshStandardMaterial({roughness:.88});
  readonly walnut = new T.MeshStandardMaterial({roughness:.49});
  readonly cutStone = new T.MeshStandardMaterial({roughness:.82});
  private board = timber(false);
  private post = timber(true);
  private stones = Array.from({length:9},(_,i)=>voussoir(i));
  readonly slate = roofTile(true);
  private tile = roofTile(false);
  // 햇빛 반대편에서도 받침과 바닥의 경계가 읽히도록 접지 그림자를 한 번에 그린다.
  private ground = new T.PlaneGeometry(2,2).rotateX(-Math.PI/2);
  private shade = new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 v;
      void main(){
        v=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec2 v;
      void main(){
        gl_FragColor=vec4(.009,.004,.015,.65*(1.-smoothstep(.21,1.,length(v))));
      }`
  });
  private drum = flutedDrum();
  private fracture = flutedDrum(true);
  private wedge = voussoir();
  readonly cylinder = new T.CylinderGeometry(1, 1, 1, 32);
  // 작은 황동 장식은 윤곽만 둥글게, 빛이 투과하는 보석은 세밀한 연마면까지 그린다.
  readonly gem = new T.LatheGeometry([[0,-1],[.54,-.55],[.97,-.12],[1,.05],[.8,.32],[.47,.64],[0,1]]
    .map(([r,y])=>new T.Vector2(r,y)),10);
  private cut = jewelCut();
  readonly jewel = jewelMaterial();
  readonly bead = new T.SphereGeometry(1,12,8);
  readonly trim = new T.TorusGeometry(1,.05,6,48);
  private lampFoot = new T.LatheGeometry([[0,0],[.327,0],[.365,.068],[.365,.127],[.304,.178],[.257,.22],
    [.216,.475],[.24,.539],[.302,.582],[.327,.652],[0,.66]].map(([r,y])=>new T.Vector2(r,y)),20);
  private lantern = new T.LatheGeometry([[0,1.23],[.237,1.218],[.266,1.25],[.24,1.29],[.148,1.329],
    [.069,1.444],[.036,1.5],[0,1.527]].map(([r,y])=>new T.Vector2(r,y)),24);
  readonly stone = new T.MeshStandardMaterial({roughness:.85});
  readonly brass = new T.MeshStandardMaterial({roughness:.32, metalness:.64});
  readonly canopy = new T.MeshStandardMaterial({side:T.DoubleSide,alphaTest:.33,roughness:.76});
  readonly glow = new T.MeshBasicMaterial({color:new T.Color(3,2.4,1.7)});
  readonly batches = new Map<Parent, Map<T.Material, Map<T.BufferGeometry, { matrix: T.Matrix4; color: number }[]>>>();
  private cursor = new T.Object3D();

  piece(parent: Parent, geo: T.BufferGeometry, color: number, x:number,y:number,z:number, w:number,h:number,d:number, yaw=0, tilt=0, mat:T.Material=color===gold ? this.brass : this.stone, pitch=0) {
    if (geo===this.gem && mat===this.jewel) geo=this.cut;
    if (!this.batches.has(parent)) this.batches.set(parent,new Map());
    const materials=this.batches.get(parent)!;
    if (!materials.has(mat)) materials.set(mat,new Map());
    const shapes=materials.get(mat)!;
    if (!shapes.has(geo)) shapes.set(geo,[]);
    const obj=this.cursor;
    obj.position.set(x,y,z); obj.rotation.set(pitch,yaw,tilt,'YXZ'); obj.scale.set(w,h,d); obj.updateMatrix();
    shapes.get(geo)!.push({matrix:obj.matrix.clone(),color});
  }
  box(p: Parent,c:number,x:number,y:number,z:number,w:number,h:number,d:number,yaw=0,tilt=0) {
    if(c===wood) {
      this.piece(p,h>w?this.post:this.board,0xffffff,x,y,z,w,h,d,yaw,tilt,this.walnut);
      return;
    }
    this.piece(p,this.cube,c,x,y,z,w,h,d,yaw,tilt);
  }
  disc(p: Parent,c:number,x:number,y:number,z:number,r:number,h:number) {
    if(c===wood) {
      this.piece(p,this.cylinder,0xffe7c7,x,y,z,r,h,r,0,0,this.walnut);
      return;
    }
    this.piece(p,this.cylinder,c,x,y,z,r,h,r);
  }
  ashlar(p:Parent,x:number,y:number,z:number,w:number,h:number,d:number,yaw=0,tilt=0,c=light) {
    this.piece(p,this.block,c,x,y,z,w,h,d,yaw,tilt,this.limestone);
  }
  contact(p:Parent,x:number,y:number,z:number,rx:number,rz=rx) {
    this.piece(p,this.ground,0xffffff,x,y+.012,z,rx,1,rz,0,0,this.shade);
  }
  column(p:Parent,x:number,y:number,z:number,r:number,height:number,broken=false) {
    this.contact(p,x,y,z,3.25*r);
    this.ashlar(p,x,y+r*.34,z,r*3.28,r*.68,r*3.28,0,0,stone);
    const ring=(dy:number,scale:number,h:number,color=light)=>{
      this.piece(p,this.cylinder,color,x,y+dy,z,r*scale,r*h,r*scale,0,0,color===gold?this.brass:this.limestone);
    };
    ring(.84*r,1.48,.33); ring(1.14*r,1.25,.29,stone); ring(1.32*r,1.16,.11,gold);
    const span=height-r*(broken?1.36:2.84), n=Math.max(1,Math.round(span/(r*2.35)));
    for(let i=0;i<n;i++) {
      const radius=r*(1-.066*i/n+.04*Math.sin(Math.PI*i/n));
      const center=y+1.36*r+span*(i+.5)/n;
      const last=broken && i===n-1;
      this.piece(p,last?this.fracture:this.drum,hues[(i+2)%5],x,center,z,radius,span/n-.006,radius,0,0,this.limestone);
      if(i>0) ring(1.36*r+i*span/n, .93, .033, dark);
    }
    if (broken) return;
    ring(height-1.41*r,1.1,.15,gold); ring(height-1.15*r,1.22,.38);
    ring(height-.87*r,1.42,.22,stone); ring(height-.67*r,1.5,.18);
    this.ashlar(p,x,y+height-.3*r,z,r*3.27,r*.6,r*3.27);
    for(let i=0;i<12;i++) {
      const a=i*tau/12;
      this.piece(p,this.gem,light,x+1.21*r*Math.sin(a),y+height-1.06*r,z+1.21*r*Math.cos(a),
        .25*r,.46*r,.24*r,a,0,this.limestone,.35);
    }
  }
  arch(p:Parent,x:number,y:number,z:number,r:number,depth:number,yaw=0,missing=0) {
    for (let i=-8;i<=8-missing;i++) {
      const keystone=i===0;
      const tile=[0,3,7,1,6,2,5,8,4,2,6,3,1,5,7,0,8][i+8];
      const large=r>1.5;
      this.piece(p,large?this.stones[tile]:this.wedge,keystone?0xfff4dc:hues[(i+8)%5],
        x,y,z,r,r,depth*(keystone?1.3:1),yaw,i*Math.PI/17,large?this.cutStone:this.limestone);
    }
  }
  portico(p:Parent) {
    // 아치 위의 벽은 아치 안쪽으로 돌이 튀어나오지 않도록 원호를 따라 깎는다.
    const face=new T.Shape();
    face.moveTo(-3.24,0); face.lineTo(-3.24,2.84); face.lineTo(3.24,2.84); face.lineTo(3.24,0);
    face.absarc(0,0,2.79,0,Math.PI,false); face.closePath();
    this.piece(p,new T.ExtrudeGeometry(face,{depth:.61,bevelEnabled:false}),0xd4c5b6,0,2.79,1.43,1,1,1,0,0,this.limestone);
    this.arch(p,0,2.79,1.86,2.8,.78);
    // 처마 아래로 돌출된 머릿돌에 별 문양이 온전히 드러난다.
    this.piece(p,this.stones[4],0xffefdb,0,2.509,2.163,2.8,2.8,1.049,0,0,this.cutStone);
    const molding=new T.TorusGeometry(2.54,.058,8,48,Math.PI);
    this.piece(p,molding,light,0,2.79,2.24,1,1,1,0,0,this.limestone);
    this.piece(p,molding,gold,0,2.79,2.257,1.184,1.184,.73);
    for(const side of [-1,1]) {
      this.box(p,gold,side*2.78,2.63,1.87,1.2,.083,1.21);
      this.piece(p,this.gem,gold,side*2.73,4.97,2.09,.22,.37,.19);
    }
  }
  roof(p:Parent,library:boolean,y:number) {
    // 대서고는 양쪽으로 내려오는 맞배지붕, 공방은 사방으로 이어지는 모임지붕이다.
    const span=library?3.72:2.62, rise=library?2.44:1.68, slope=Math.atan2(rise,span);
    const rows=library?11:8;
    const palette=library?[0x466c92,0x375981,0x4d6a8b,0x456585,0x354b6c]:[0xae5840,0xd47044,0xc96342,0xae4e38,0xc95b43];
    this.ashlar(p,0,y-.3,0,6.91,.32,4.94);
    for (let j=-10;j<=10;j++) this.ashlar(p,j*.317,y-.42,2.43,.169,.22,.243);
    this.box(p,gold,0,y-.074,0,7.11,.097,5.02);
    this.box(p,wood,0,y,0,7.34,.16,5.19);
    for(let side=0;side<4;side++) {
      if(library && side%2===0) continue;
      const a=side*Math.PI/2, dx=Math.sin(a), dz=Math.cos(a);
      const length=side%2?2.62:3.72, width=side%2?3.72:2.62;
      for(let row=0;row<rows;row++) {
        const v=(row+.5)/rows, d=width-v*span;
        const breadth=2*(length-(library?0:v*span));
        const count=Math.max(1,Math.round(breadth/.366)+(library?row%2:0)), w=breadth/count;
        for(let i=0;i<count;i++) {
          const t=(i+.5-count*.5)*w;
          const c=palette[Math.floor(1000*Math.abs(Math.sin(row*71.15+i*13.97+side)))%5];
          this.piece(p,library?this.slate:this.tile,c,dx*d+dz*t,y+.115+v*rise,dz*d-dx*t,
            w,library?.084:.154,Math.hypot(span,rise)/rows+.18,a,0,this.limestone,slope-.126);
          if(!row && !library) {
            this.piece(p,this.bead,0x9a4829,dx*(width+.051)+dz*t,y+.046,dz*(width+.051)-dx*t,
              w*.41,.095,.046,a,0,this.limestone);
          }
        }
      }
    }
    if(library) {
      const gable=new T.Shape();
      gable.moveTo(-3.57,0); gable.lineTo(3.57,0); gable.lineTo(0,rise); gable.closePath();
      const front=new T.ExtrudeGeometry(gable,{depth:4.87,bevelEnabled:false});
      this.piece(p,front,0x94a5b8,0,y,-2.43,1,1,1,0,0,this.limestone);
      for(const sign of [-1,1]) {
        this.box(p,light,sign*span/2,y+rise/2,2.6,Math.hypot(span,rise)+.28,.18,.27,0,-sign*slope);
        this.box(p,gold,sign*span/2,y+rise/2+.1,2.64,Math.hypot(span,rise)+.32,.06,.26,0,-sign*slope);
        this.piece(p,this.gem,gold,0,y+rise+.32,sign*2.46,.16,.59,.16);
      }
      this.box(p,gold,0,y+rise+.14,0,.23,.24,5.45);
      this.piece(p,this.cylinder,0x313254,0,y+.96,2.48,.69,.15,.69,0,0,this.stone,Math.PI/2);
      this.arch(p,0,y+.96,2.56,.75,.22);
      for(let i=0;i<12;i++){
        const a=i*tau/12;
        this.piece(p,this.gem,i%2?0x5797c7:0xffb548,Math.sin(a)*.397,y+.96+Math.cos(a)*.397,2.568,
          .088,.256,.055,0,-a,this.glow);
        this.piece(p,this.bead,0xffbd6b,Math.sin(a+.26)*.558,y+.96+Math.cos(a+.26)*.558,2.582,.046,.046,.038,0,0,this.glow);
      }
      for(const r of [.189,.67,.815]) this.piece(p,this.trim,gold,0,y+.96,2.67,r,r,.65);
      this.piece(p,this.bead,0xffce73,0,y+.96,2.65,.168,.168,.104,0,0,this.glow);
      for(const s of [-1,1]) {
        for(let j=0;j<6;j++) this.box(p,wood,s*(1.11+j*.334),y+.315-j*.039,2.481,.078,.91-.129*j,.111);
        this.box(p,gold,s*1.79,y+.175,2.556,1.558,.047,.065);
        this.box(p,wood,s*1.79,y+.641,2.53,2.145,.127,.11,0,-s*.55);
      }
      for(let i=-5;i<=5;i++) this.piece(p,this.gem,gold,0,y+rise+.236,i*.428,.057,.14,.055);
    } else {
      for(const sx of [-1,1]) for(const sz of [-1,1]) {
        const a=Math.atan2(sx,sz);
        this.piece(p,this.cube,0x8b4835,sx*(3.72-span/2),y+rise/2+.2,sz*span/2,.225,.21,
          Math.hypot(span,span,rise)+.31,a,0,this.limestone,Math.atan2(rise,span*Math.SQRT2));
      }
      this.box(p,wood,0,y+rise+.13,0,2.45,.2,.27);
      for(let i=-3;i<=3;i++) this.piece(p,this.tile,0x944333,i*.35,y+rise+.17,0,.436,.243,.397,Math.PI/2,0,this.limestone);
      for(const s of [-1,1]) {
        this.piece(p,this.bead,gold,s*3.663,y+.183,2.573,.162,.152,.16);
        this.box(p,wood,s*2.28,y-.822,1.816,1.31,.155,.22,0,-s*.7);
        this.box(p,gold,s*2.28,y-.822,1.944,1.22,.033,.046,0,-s*.7);
      }
    }
  }
  lamp(p: Parent,x:number,y:number,z:number) {
    this.piece(p,this.lampFoot,0x72647c,x,y,z,1,1,1,0,0,this.limestone);
    this.disc(p,gold,x,y+.67,z,.305,.069);
    this.disc(p,0x684338,x,y+.753,z,.213,.109);
    this.disc(p,gold,x,y+.8,z,.225,.046);
    this.piece(p,this.bead,0xffc167,x,y+1.018,z,.188,.277,.188,0,0,this.glow);
    for(let i=0;i<4;i++) {
      const a=(i+.5)*Math.PI/2;
      this.piece(p,this.cylinder,0x83532b,x+.192*Math.sin(a),y+1.013,z+.192*Math.cos(a),.022,.449,.022,a,0,this.brass);
    }
    this.piece(p,this.lantern,gold,x,y,z,1,1,1);
    this.piece(p,this.bead,0xffce84,x,y+1.478,z,.059,.067,.059,0,0,this.brass);
  }
  finish() {
    for (const [parent,materials] of this.batches) for (const [mat,shapes] of materials) for (const [geo,parts] of shapes) {
      const m = new T.InstancedMesh(geo,mat,parts.length);
      m.matrixAutoUpdate = false;
      parts.forEach(({matrix,color},i)=>{m.setMatrixAt(i,matrix); m.setColorAt(i,new T.Color(color));});
      m.castShadow = m.receiveShadow = mat!==this.glow && mat!==this.shade;
      parent.add(m);
    }
    this.batches.clear();
  }
}
