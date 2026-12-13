import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GARDENS } from '../data/sanctuary';
import { GU } from './globals';
import { type Masonry, type Parent, tau, gold, light, stone } from './sanctuaryMasonry';

// 뿌리는 그늘에 묻히고 휘어진 풀잎 끝만 노을을 받는다.
function blade() {
  const pos:number[]=[], colors:number[]=[], uv:number[]=[], faces:number[]=[];
  for(let j=0;j<=4;j++) {
    const t=j/4, width=.081*(1-t*t);
    for(let i=0;i<=1;i++){
      pos.push((2*i-1)*width+t*t*.09,t*(1.62-t*.69),.48*t*t);
      uv.push(i,t);
      const c=.22+.83*t;
      colors.push(c*(.74+.36*t),c,c*(1.12-.19*t));
    }
    if(j) faces.push(2*j-2,2*j,2*j+1,2*j-2,2*j+1,2*j-1);
  }
  const shape=new T.BufferGeometry();
  shape.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  shape.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  shape.setIndex(faces); shape.computeVertexNormals();
  return shape;
}

// 기존 태양광과 그림자는 유지하면서 역광에 비치는 잎 끝에 색을 더한다.
function botanicalMaterial() {
  const mat=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.85});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.breeze=GU.uTime;
    shader.vertexShader='uniform float breeze;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float phase=breeze*1.42+dot(instanceMatrix[3].xz,vec2(.88,.51));
      transformed.x+=uv.y*uv.y*(.072*sin(phase)+.024*sin(2.37*phase));
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      outgoingLight+=diffuseColor.rgb*vec3(.44,.39,.48);
      #include <opaque_fragment>
    `);
  };
  return mat;
}

// 뿌리마다 방향, 흙에 파묻히는 길이, 줄기에서 갈라지는 높이와 휘는 정도가 다르다.
type Root = [angle:number, spread:number, height:number, bend:number];
const rootFlares:Root[][]=[
  [[.83,.55,1.09,-.39],[1.56,.21,.65,.17],[4.28,.33,.81,.25]],
  [[-1.54,.43,.77,.41],[.49,.22,1.24,-.13]],
  [[-.86,.29,.84,.19],[2.23,.48,1.27,-.27],[2.85,.17,.74,.12]],
  [[-1.08,.51,1.24,.39],[.69,.31,.85,-.31],[2.07,.18,1.08,.13]],
];

// 뿌리는 밑동 표면을 흙 가까이에서만 늘려 만든다. 줄기와 뿌리 사이에 이음새가 남지 않는다.
function bough(points:T.Vector3[],start:number,end:number,roots?:Root[]) {
  const path=new T.CatmullRomCurve3(points);
  const sides=roots?44:8, segments=roots?31:7;
  const mesh=new T.TubeGeometry(path,segments,1,sides,false);
  const pos=mesh.attributes.position;
  const color:number[]=[],v=new T.Vector3();
  for(let i=0;i<=segments;i++){
    const t=(i/segments)**(roots?1.64:1), center=path.getPointAt(t);
    for(let j=0;j<=sides;j++){
      const n=i*(sides+1)+j;
      const angle=j*tau/sides;
      const grain=.94+.063*Math.sin(3*angle+t*2)+.038*Math.cos(7*angle-3*t);
      let r=T.MathUtils.lerp(start,end,t**.77)*grain;
      v.fromBufferAttribute(mesh.attributes.normal,n);
      if(roots && center.y<1.8) {
        const azimuth=Math.atan2(v.x,v.z);
        const y=Math.max(0,center.y+v.y*r-.43);
        r+=.096*Math.exp(-5*y);
        for(const [a,length,h,bend] of roots) {
          const u=Math.min(1,y/h);
          const delta=azimuth-a-bend*Math.sin(u*3.6);
          const ridge=Math.exp((Math.cos(delta)-1)*(17-12*u));
          r+=length*ridge*(1-u)**2.8;
        }
      }
      v.multiplyScalar(r).add(center);
      pos.setXYZ(n,v.x,v.y,v.z);
      color.push(.45*grain*grain,.177*grain,.111*grain);
    }
  }
  mesh.setAttribute('color',new T.Float32BufferAttribute(color,3));
  mesh.computeVertexNormals();
  return mesh;
}

export function sanctuaryGardens(p:Parent,k:Masonry,earth:T.MeshStandardMaterial) {
  const grass=blade();
  const plant=botanicalMaterial();
  const spray=new T.PlaneGeometry(1,1,4,4);
  const pos=spray.attributes.position;
  for(let i=0;i<pos.count;i++) pos.setZ(i,.41*pos.getX(i)**2-.45*pos.getY(i)**2);
  spray.computeVertexNormals();
  const wood:T.BufferGeometry[]=[];
  const green=[0x798451,0x959351,0x6e824c,0xada265];
  let seed=71823;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const pick=(colors:number[])=>colors[Math.floor(rand()*colors.length)];
  const soil=new T.SphereGeometry(1,36,12,0,tau,0,Math.PI/2);
  // 흙을 위에서 투영해 가장자리에서 흙결이 늘어지지 않도록 한다.
  const vertices=soil.attributes.position, shades:number[]=[];
  for(let i=0;i<vertices.count;i++) {
    const x=vertices.getX(i), z=vertices.getZ(i);
    soil.attributes.uv.setXY(i,.5+.5*x,.5+.5*z);
    const d=Math.hypot(x,z);
    const shade=(.41+.59*T.MathUtils.smoothstep(d,.18,.53))*(1-.36*T.MathUtils.smoothstep(d,.8,1));
    shades.push(shade,shade,shade);
  }
  soil.setAttribute('color',new T.Float32BufferAttribute(shades,3));
  for(const [i,[x,z,r]] of GARDENS.entries()){
    k.contact(p,x,0,z,r*1.46);
    k.disc(p,stone,x,.145,z,r,.285);
    k.disc(p,light,x,.23,z,r+.046,.093);
    k.piece(p,k.trim,gold,x,.309,z,r-.045,r-.045,.65,0,0,k.brass,Math.PI/2);
    k.piece(p,soil,0xffe1c0,x,.28,z,r-.083,.24,r-.083,i*2,0,earth);
    // 화단의 흙과 뿌리를 보이게 두고 가장자리 몇 군데에만 짧은 풀이 자란다.
    seed=71823+i*347;
    for(let j=0;j<Math.round(r*4.4);j++) {
      const a=j*2.4+i+rand()*.44,d=(.54+.31*rand())*r;
      const px=x+d*Math.sin(a),pz=z+d*Math.cos(a);
      const y=.25+.24*Math.sqrt(Math.max(0,1-(d/(r-.083))**2));
      const size=.19+.18*rand();
      for(let n=0;n<7;n++){
        const b=tau*n/7+rand()*.46, l=size*(.66+rand()*.47);
        k.piece(p,grass,pick(green),px+.044*Math.sin(b),y,pz+.044*Math.cos(b),l,l,l,b,0,plant,rand()*.93-.22);
      }
    }
    seed=29803+i*491;
    if(i>=4){
      // 수정 군락의 밑동을 땅속으로 묻고 방사상으로 기울인다.
      for(let j=0;j<7;j++) {
        const a=j*2.4+i, tilt=j===0?.07:.26+rand()*.73;
        const h=j===0?1.12:.41+rand()*.49, w=h*(.21+rand()*.2);
        const d=j===0?0:.28+h*Math.sin(tilt)*.83;
        k.piece(p,k.gem,[0x8056d5,0x8975bd,0xa88add][j%3],
          x+Math.sin(a)*d,.4+h*Math.cos(tilt)*.83,z+Math.cos(a)*d,w,h,w,a,0,k.jewel,tilt);
      }
      continue;
    }
    const point=(a:number,d:number,h:number)=>new T.Vector3(x+Math.sin(a)*d,h,z+Math.cos(a)*d);
    const trunk=new T.CatmullRomCurve3([point(i,0,.21),point(i,.09,1.03),point(i+.32,.36,2.22),point(i,-.045,3.29),point(i+.16,.22,4.63)]);
    wood.push(bough(trunk.points,.505,.125,rootFlares[i]));
    for(let j=0;j<11;j++){
      const a=j*2.4+i, reach=.78+rand()*1.85;
      const base=trunk.getPoint(.36+.32*rand());
      const h=4.94-.43*reach+.41*rand(), tip=point(a,reach,h);
      const fork=point(a-.26,reach*.57,base.y+(h-base.y)*.52);
      wood.push(bough([base,base.clone().lerp(fork,.43).add(new T.Vector3(.1,.22,0)),fork,tip],.169,.029));
      wood.push(bough([fork,point(a+.18,reach*.76,h-.39),point(a+.38,reach+.13,h)],.083,.012));
      for(let n=0;n<10;n++){
        const b=rand()*tau, radial=.28+rand()*.78, size=1.3+rand()*.99;
        const color=[0xe4a6a2,0xffde98,0xfff0bc,0xffbb98][n%4];
        k.piece(p,spray,color,tip.x+radial*Math.sin(b),h+rand()*.73-radial*.43,
          tip.z+radial*Math.cos(b),size,size*.83,size,b,rand()-.5,k.canopy,.4+rand()*1.31);
      }
    }
  }
  const bark=new T.MeshStandardMaterial({vertexColors:true,roughness:.9,map:k.stone.map,normalMap:k.stone.normalMap});
  const trunks=new T.Mesh(mergeGeometries(wood),bark);
  trunks.castShadow=trunks.receiveShadow=true;
  p.add(trunks);
  for(const part of wood) part.dispose();
}
