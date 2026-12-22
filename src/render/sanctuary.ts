import * as T from 'three';
import { assetUrl } from '../core/assetUrl';
import { Masonry, group, stone, light, dark, gold, wood, tau, type Parent } from './sanctuaryMasonry';
import { GU } from './globals';
import type { Assets } from './assets';
import { eveningSky, gateSurface, memoryShard, sparks } from './sanctuaryFx';
import { RESTORE_PATH, SITES, type Site } from '../data/sanctuary';
import { sanctuaryGardens } from './sanctuaryGardens';
import { furnishLibrary } from './sanctuaryLibrary';
import { ORNAMENTS, type Ornament } from '../data/ornaments';

export class SanctuaryView {
  readonly root = new T.Group();
  readonly ready: Promise<void>;
  private kit = new Masonry();
  private wall = new T.MeshStandardMaterial({roughness:.91});
  private earth = new T.MeshStandardMaterial({roughness:.98,vertexColors:true});
  private slab = new T.MeshStandardMaterial({color:0xf0e5dc, roughness:.74});
  private textures: T.Texture[] = [];
  private bindings:T.Texture;
  private folio:T.Texture;
  private owned = new Set<T.BufferGeometry | T.Material>();
  private orbit = group(this.root);
  private tint = new T.Color();
  private shard = memoryShard(this.tint);
  private decorations = { dawn:this.orbit, sun:group(this.root), moon:group(this.root), stars:group(this.root) };
  private design?: Ornament;
  private gateway = gateSurface();
  private crystalLight = new T.PointLight(0xb851ff,14,7);
  private sections: {root:T.Group; from:number; until:number; lift:number; progress:number}[]=[];
  private energy=0;
  private constellation?:T.Group;
  private dial?:T.Group;

  // 분리된 건축물만 새로 솟아오른다. 이전 단계와 공유하는 부분은 그대로 둔다.
  private section(parent:Parent, site:Site, level:number, until?:number, lift=4) {
    const path=RESTORE_PATH[site],root=group(parent);
    root.name=site+'-'+level;
    this.sections.push({root,from:path[level-1][0],until:until?path[until-1][0]:Infinity,lift,progress:0});
    return root;
  }
  private bits: T.Object3D[] = [];
  private clock = 0;

  constructor(private assets: Assets) {
    this.root.name = '성역';
    const manager = new T.LoadingManager();
    this.ready = new Promise(resolve=>{ manager.onLoad=()=>resolve(); });
    const loader = new T.TextureLoader(manager);
    const texture = (file:string, color = true, repeat = 1) => {
      const tex = loader.load(assetUrl('textures/'+file));
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.repeat.set(repeat,repeat); tex.anisotropy=8;
      if (color) tex.colorSpace=T.SRGBColorSpace;
      this.textures.push(tex);
      return tex;
    };
    this.bindings=texture('sanctuary_bindings.webp');
    this.folio=texture('sanctuary_folio.webp');
    this.slab.map=texture('sanctuary_paving.webp');
    this.slab.bumpMap=this.slab.map;
    this.slab.bumpScale=.16;
    this.slab.normalMap=texture('stone_normal.webp',false,7);
    this.slab.normalScale.set(.34,.34);
    this.earth.map=texture('dirt_albedo.webp');
    this.earth.normalMap=texture('dirt_normal.webp',false);
    this.earth.color.setRGB(1.54,1.47,1.44);
    this.wall.map=texture('masonry_albedo.webp');
    this.wall.normalMap=texture('masonry_normal.webp',false);
    for(const map of [this.wall.map,this.wall.normalMap]) map.repeat.set(4,1.6);
    this.wall.normalScale.set(1.8,1.8);
    this.wall.color.setRGB(1.65,1.56,1.42);
    const {stone,brass,canopy,limestone,walnut,cutStone}=this.kit;
    walnut.map=texture('sanctuary_walnut.webp');
    walnut.bumpMap=walnut.map; walnut.bumpScale=.028;
    walnut.color.setRGB(1.31,1.36,1.4);
    cutStone.map=texture('sanctuary_voussoirs.webp');
    cutStone.bumpMap=cutStone.map; cutStone.bumpScale=.09;
    cutStone.color.setRGB(1.46,1.61,1.87);
    limestone.map=texture('sanctuary_limestone.webp');
    limestone.bumpMap=limestone.map;
    limestone.bumpScale=.057;
    limestone.color.setRGB(1.33,1.41,1.58);
    stone.map=texture('stone_albedo.webp');
    stone.normalMap=texture('stone_normal.webp',false);
    stone.normalScale.set(.58,.58);
    stone.color.setRGB(1.65,1.67,1.72);
    brass.normalMap=texture('gold_normal.webp',false);
    brass.normalScale.set(.32,.32);
    brass.envMapIntensity=1.55;
    canopy.map=texture('sanctuary_maple.webp');
    canopy.emissiveMap=canopy.map;
    canopy.emissive.setRGB(.24,.2,.13);
    this.root.add(eveningSky(texture('sanctuary_sky.webp')));
    this.horizon();
    this.plaza();
    this.crystal();
    this.portal();
    this.tower(texture('sanctuary_standard.webp'));
    this.shop(-1); this.shop(1);
    this.kit.finish();
    this.root.traverse(o=>{
      if (o.userData.shared) return;
      const mesh=o as T.Mesh;
      if (mesh.geometry) { this.owned.add(mesh.geometry); this.owned.add(mesh.material as T.Material); }
    });
  }

  private prop(p:Parent, id:string,x:number,y:number,z:number,s=1,yaw=0) {
    const obj=this.assets.instantiate(id) ?? new T.Group();
    // 멀리 있는 배경과 부유섬 아랫면은 플레이 공간에 그림자를 드리우지 않는다.
    const distant = id.startsWith('DistantIsle_') || id === 'IslandUnder_A' || id === 'TempleRuin_A';
    obj.traverse(o=>{o.userData.shared=true; if(distant) o.castShadow=false;});
    obj.position.set(x,y,z); obj.rotation.y=yaw; obj.scale.setScalar(s);
    p.add(obj);
    return obj;
  }
  private circle(p:Parent,r:number,y:number,thickness:number,color=gold) {
    const rim=new T.Mesh(new T.TorusGeometry(r,thickness,8,96),new T.MeshStandardMaterial({color, metalness:.48,roughness:.33}));
    rim.position.y=y; rim.rotation.x=Math.PI/2;
    p.add(rim);
    return rim;
  }
  private horizon() {
    const p=this.root;
    // 배경은 멀리 있는 바위와 폐허의 실루엣을 살리고 가운데는 탑이 보이게 비운다.
    for (const [i,[x,y,z,s]] of [
      [-62,-8,-46,.16],[-30,-16,-69,.06],[34,-16,-51,.12],[72,-2,-76,.18],
      [-86,-17,-69,.17],[18,-21,-61,.058],[49,-12,-15,.1],[-47,-14,-9,.16],
      [-57,-16,-122,.18],[26,-24,-117,.12],[83,-10,-142,.23],
    ].entries()) {
      this.prop(p,'DistantIsle_'+('ABC'[i%3]),x,y,z,s,.5*Math.sin(i));
      if(i%2===0) this.prop(p,'TempleRuin_A',x,y,z,s*3.2,i);
      if ([0,2,3,7].includes(i)) {
        const waterfall=new T.Mesh(new T.PlaneGeometry(1.38,29),new T.ShaderMaterial({
          uniforms:{time: GU.uTime}, transparent:true,depthWrite:false,side:T.DoubleSide,
          vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader:`varying vec2 st;uniform float time;
            void main(){
              float stream=.54+.21*sin(36.*st.x+1.7*sin(st.y*17.+time*3.))+.14*sin(st.y*37.+time*6.);
              float fade=smoothstep(.0,.69,st.y)*smoothstep(.0,.24,.5-abs(st.x-.5));
              gl_FragColor=vec4(.68,.79,1.48,stream*fade);
            }`,
        }));
        waterfall.position.set(x,y-14.45,z+s*38);
        p.add(waterfall);
      }
    }
    for(let i=0;i<32;i++) {
      const a=i*2.4;
      if (Math.sin(a)>.65) continue;
      const o=this.prop(p,'FloatRock_'+('BCDE'[i%4]),36*Math.cos(a),Math.sin(i*4)*6,28*Math.sin(a)-11,.23+(i%5)*.13,a);
      this.bits.push(o);
    }
  }

  private paving(p:Parent,x:number,y:number,z:number,radius:number) {
    const floor=new T.Mesh(new T.CircleGeometry(radius,96),this.slab);
    floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; floor.position.set(x,y,z); p.add(floor);
    this.kit.disc(p,dark,x,y-.69,z,radius,1.37);
    this.kit.disc(p,stone,x,y-.36,z,radius+.1,.26);
    this.prop(p,'IslandUnder_A',x,y-.81,z,radius/19);
  }

  private plaza() {
    const k=this.kit,p=this.root;
    this.paving(p,0,0,0,16.52);
    for(const r of [2.9,5.62,5.91,9.75,9.94,15.85]) this.circle(p,r,.012,r===5.62?.054:.024);
    for(let i=0;i<96;i++) {
      const a=i*tau/96, x=Math.sin(a), z=Math.cos(a);
      k.box(p,gold,x*5.77,.031,z*5.77,.052,.036,i%4===0?.79:.28,a);
      if(i%12===0) {
        for(const [c,h,w,r] of [[gold,.043,.46,2.02],[0x35234c,.067,.31,1.76],[gold,.089,.08,1.52]])
          k.piece(p,k.gem,c,x*7.3,h,z*7.3,w,.039,r,a);
      } else if(i%4===0) k.piece(p,k.gem,gold,x*9.81,.03,z*9.81,.23,.048,.48,a);
      if(z<-.945 || (Math.abs(z+.45)<.199 && z<0)) continue;
      k.box(p,i%3?light:stone,x*16.16,.08,z*16.16,1.046,.26,.74,a);
      if(i%6===0) k.lamp(p,x*16.14,.18,z*16.14);
      else if (z<.6) k.box(p,stone,x*16.17,.36,z*16.17,1.04,.42,.42,a);
    }
    for(const s of [-1,1]) {
      const bridge=group(p,0,0,0,Math.atan2(s*2,-1));
      k.box(bridge,dark,0,-.88,18.55,5.83,1.6,8);
      for(let i=0;i<9;i++) {
        for (let j=-2;j<=2;j++)
          k.box(bridge,(i+j)%3?stone:light,j*1.06,-.087,16+i*.75,1.053,.27,.746);
        for(const edge of [-1,1]) {
          k.box(bridge,light,edge*2.7,.17,16+i*.75,.51,.39,.75);
          if(i%4===0) k.lamp(bridge,edge*2.7,.32,16+i*.75);
          k.box(bridge,gold,edge*2.15,.068,16+i*.75,.08,.027,.76);
        }
      }
      this.prop(p,'Banner_A',s*4.81,0,-14.6,.78);
      k.column(p,s*15.47,0,-2.37,.47,s===1?2.42:3.75,true);
      if (s<0) k.column(p,s*12,0,9.34,.53,3.27,true);
    }
    sanctuaryGardens(p,k,this.earth);
  }
  private crystal() {
    const p=this.root,k=this.kit;
    k.contact(p,0,0,0,3.24);
    // 돌을 둥글게 깎아 청금석과 황동을 박은 받침대.
    const dais=new T.LatheGeometry([[.001,0],[2.08,0],[2.12,.04],[2.115,.096],[2.08,.132],[1.97,.157],
      [1.895,.204],[1.864,.26],[1.77,.292],[1.74,.36],[1.698,.403],[1.613,.438],[.001,.439]]
      .map(([r,y])=>new T.Vector2(r,y)),96);
    k.piece(p,dais,0xc2b4b9,0,0,0,1,1,1,0,0,k.limestone);
    k.disc(p,0x332b53,0,.46,0,1.59,.082);
    for(const [r,y,t] of [[2.068,.147,.018],[1.785,.293,.027],[1.58,.49,.041],[1.23,.51,.016],[.8,.505,.023]])
      this.circle(p,r,y,t);
    for(let i=0;i<48;i++){
      const a=tau*i/48,x=Math.sin(a),z=Math.cos(a);
      k.piece(p,k.gem,gold,x*1.39,.513,z*1.39,i%3?.028:.085,.018,i%3?.068:.149,a);
      if(i%3===0) k.piece(p,k.bead,0xa999ff,x*1.391,.537,z*1.391,.036,.032,.043,a,0,k.glow);
    }
    for(let i=0;i<8;i++){
      const a=tau*i/8;
      k.piece(p,k.trim,gold,Math.sin(a)*.57,.517,Math.cos(a)*.57,.195,.62,.24,a,0,k.brass,Math.PI/2);
    }
    const g=this.section(p,'crystal',2);
    const garden=this.section(p,'crystal',3), spires=this.section(p,'crystal',4);
    const constellation=this.constellation=group(this.section(p,'crystal',5),0,2.87,0);
    for(let i=0;i<6;i++){
      const a=i*tau/6,x=Math.sin(a),z=Math.cos(a);
      for(const side of [-1,1]){
        const b=a+side*.126;
        k.piece(garden,k.gem,0x88dcff,Math.sin(b)*1.91,.68,Math.cos(b)*1.91,.18,.49,.17,b,0,k.jewel,.33);
      }
      k.disc(spires,light,x*2.03,.49,z*2.03,.226,.76);
      k.disc(spires,gold,x*2.03,.91,z*2.03,.256,.11);
      k.piece(spires,k.gem,0xb782ff,x*2.03,1.43,z*2.03,.237,.62,.237,a,0,k.jewel);
      k.piece(constellation,k.gem,0xffc565,x*2.11,0,z*2.11,.115,.27,.115,a,0,k.glow);
    }
    this.circle(constellation,2.11,0,.034);
    this.circle(constellation,2.03,0,.013);
    constellation.rotation.z=.35;
    this.circle(garden,2.13,.35,.034,0xaa90ff);
    for(let i=0;i<6;i++) {
      const a=(i+.5)*tau/6,x=1.67*Math.sin(a),z=1.67*Math.cos(a);
      k.disc(g,gold,x,.435,z,.195,.123);
      k.piece(g,k.gem,0xc7abff,x,.779,z,.144,.329,.144,a,0,k.jewel);
      for(let j=0;j<5;j++){
        const b=tau*j/5;
        k.piece(g,k.gem,gold,x+.135*Math.sin(b),.61,z+.135*Math.cos(b),.081,.211,.052,b,0,k.brass,.52);
      }
    }
    for(let i=0;i<3;i++){
      const o=group(this.orbit,0,0,0,i*tau/3);
      this.circle(o,1.39,0,.026).rotation.x=.63+i*.31;
      k.piece(o,k.gem,gold,1.4,0,0,.095,.14,.095);
    }
    this.crystalLight.position.y=1.65;
    p.add(this.shard,this.crystalLight,sparks(this.tint));
    this.ornaments();
  }
  private ornaments() {
    const {sun,moon,stars}=this.decorations, k=this.kit;
    // 태양의 관은 톱니마다 세공한 금빛 광선과 호박석을 번갈아 배치한다.
    for(const r of [1.36,1.53]) this.circle(sun,r,0,.038).rotation.x=0;
    for(let i=0;i<24;i++) {
      const a=i*tau/24, x=Math.sin(a), y=Math.cos(a);
      k.piece(sun,k.gem,gold,x*1.73,y*1.73,0,.135,i%2?.26:.55,.1,0,-a);
      k.piece(sun,k.gem,0xffb14f,x*1.46,y*1.46,.04,.058,.096,.09,0,-a,k.glow);
    }
    // 달의 요람은 실제 두께가 있는 초승달과 별 세 개로 구성한다.
    const shape=new T.Shape();
    shape.moveTo(-1.96,.42);
    shape.bezierCurveTo(-1.7,-2.6,1.7,-2.6,1.96,.42);
    shape.bezierCurveTo(1.48,-1.85,-1.48,-1.85,-1.96,.42);
    const crescent=new T.ExtrudeGeometry(shape,{depth:.16,bevelSize:.035,bevelThickness:.05,curveSegments:40});
    k.piece(moon,crescent,0xd2edff,0,.13,0,1,1,1,0,-.26,k.brass);
    for(const x of [-1,0,1]) {
      const y=1.98-Math.abs(x)*.58;
      k.piece(moon,k.gem,0x8af3ff,x,y,0,.104,.26,.094,0,0,k.glow);
      k.piece(moon,k.gem,0x8af3ff,x,y,0,.22,.068,.082,0,0,k.glow);
    }
    for(let j=0;j<3;j++){
      const track=group(stars,0,0,0,j*tau/3);
      track.rotation.x=.18+j*.55;
      const radius=1.55+j*.24;
      this.circle(track,radius,0,.032,0xb9e0da);
      for(let i=0;i<7;i++){
        const a=tau*i/7, r=i===0?.19:.065;
        k.piece(track,k.gem,i?0x52ffd5:0xf9ed96,Math.cos(a)*radius,0,Math.sin(a)*radius,r,r*1.4,r,0,0,k.glow);
      }
    }
  }
  private portal() {
    const {x,z}=SITES.portal;
    const p=group(this.root,x,0,z,-.58), k=this.kit;
    p.scale.setScalar(1.27);
    k.disc(p,dark,0,-.4,0,3.05,.78); k.disc(p,stone,0,-.04,0,3.1,.23);
    k.disc(p,0x686182,0,.081,0,2.57,.026);
    this.circle(p,2.72,.099,.04);
    this.circle(p,2.41,.104,.025);
    const arch=group(p,0,2.18,0);
    arch.add(this.gateway);
    const frame=new T.LatheGeometry([[1.69,.11],[1.72,.214],[1.799,.239],[1.834,.188],[2.06,.188],
      [2.121,.24],[2.22,.16],[2.24,.01],[2.19,-.175],[1.76,-.18],[1.69,-.095],[1.69,.11]]
      .map(([r,d])=>new T.Vector2(r,d)),96);
    k.piece(arch,frame,0x625575,0,0,0,1,1,1,0,0,k.limestone,Math.PI/2);
    for(const [r,d,t] of [[1.702,.16,.04],[1.79,.24,.026],[2.103,.24,.03],[2.225,.137,.037]]) {
      const rim=this.circle(arch,r,0,t);
      rim.rotation.x=0; rim.position.z=d;
    }
    for(let i=0;i<96;i++){
      const a=tau*i/96,x=Math.sin(a),y=Math.cos(a);
      if(i%12===0){
        k.piece(arch,k.gem,gold,x*1.956,y*1.956,.247,.252,.451,.154,0,-a);
        k.piece(arch,k.gem,0x7540f5,x*1.956,y*1.956,.346,.169,.336,.124,0,-a,k.jewel);
        for(const s of [-1,1]){
          const b=a+s*.137;
          k.piece(arch,k.gem,gold,Math.sin(b)*1.98,Math.cos(b)*1.98,.231,.059,.217,.065,0,-b+s*.68);
        }
      } else if(i%12===6) k.piece(arch,k.bead,0x9adaff,x*1.951,y*1.951,.242,.066,.073,.065,0,-a,k.glow);
      else k.piece(arch,k.gem,gold,x*1.95,y*1.95,.201,.024,.11,.038,0,-a);
    }
    for(const s of [-1,1]) {
      k.box(p,dark,s*1.76,.3,0,.98,.6,1);
      k.contact(p,s*1.76,.101,0,1.28,1.23);
      k.box(p,light,s*1.76,.68,0,1.1,.18,1.12);
      k.lamp(p,s*2.32,0,.7);
    }
    const beacons=this.section(p,'portal',2), halo=this.section(arch,'portal',3);
    for(const sign of [-1,1]){
      const x=sign*2.55;
      k.column(beacons,x,.14,-.41,.26,2.8);
      k.disc(beacons,gold,x,2.98,-.41,.38,.15);
      k.piece(beacons,k.gem,0x5bedff,x,3.56,-.41,.295,.68,.295,0,0,k.jewel);
      for(const s of [-1,1]) k.piece(beacons,k.gem,gold,x+s*.3,3.29,-.41,.093,.42,.132,0,-s*.21);
    }
    for(const r of [2.46,2.62]){
      const arc=new T.TorusGeometry(r,.041,8,64,Math.PI);
      k.piece(halo,arc,gold,0,0,-.26,1,1,1);
    }
    for(let i=-6;i<=6;i++){
      const a=i*Math.PI/12, x=Math.sin(a), y=Math.cos(a);
      k.piece(halo,k.gem,gold,x*2.54,y*2.54,-.25,.128,i%3?.225:.53,.1,0,-a);
      if(i%3===0) k.piece(halo,k.gem,0x8eeaff,x*2.58,y*2.58,-.17,.093,.276,.071,0,-a,k.glow);
    }
    const portalLight=new T.PointLight(0x528cff,24,6);
    portalLight.position.set(0,1.7,.75); p.add(portalLight);
  }

  private tower(standard:T.Texture) {
    const k=this.kit,p=this.root;
    for(let i=0;i<13;i++) {
      for(let j=-3;j<=3;j++) k.ashlar(p,j*1.3,.1+i*.2,-15.25-i*.5,1.29,.21,.5,0,0,(i+j)%3?light:stone);
      k.box(p,dark,0,-.98+i*.1,-15.25-i*.5,8.95,1.93+i*.2,.47);
      k.box(p,0x9a2740,0,.12+i*.2,-15.23-i*.5,3.5,.246,.524);
      for(const s of [-1,1]) k.box(p,gold,s*1.58,.15+i*.2,-15.21-i*.5,.063,.225,.518);
    }
    this.paving(p,0,2.56,-29.9,8.56);
    k.box(p,stone,0,2.38,-22.16,9.2,.39,1.42);
    const ruins=this.section(p,'tower',1,3);
    const level=(from:number,until?:number,lift=10)=>{
      const obj=group(this.section(p,'tower',from,until,lift),0,.32,-10.94);
      obj.scale.setScalar(1.4);
      return obj;
    };
    for (const s of [-1,1]) {
      for (let i=0;i<4;i++) k.lamp(p,s*4.43,.18+i*.8,-15.25-i*2);
      this.prop(ruins,'Banner_A',s*5.63,2.55,-23.83,1.07);
    }
    const old=level(1,2), gate=level(2,3), hall=level(3,4), entry=level(3), built=level(4,undefined,22);
    // 2단계에서 먼저 무너진 기둥과 아치를 잇고, 3단계에 기록 보관층과 정문을 올린다.
    for(const sign of [-1,1]){
      k.column(gate,sign*2.62,1.59,-11.3,.54,3.64);
      k.column(gate,sign*3.84,1.59,-10.68,.4,2.94);
      k.piece(gate,k.gem,0xffb651,sign*3.84,5,-10.68,.29,.57,.29,0,0,k.jewel);
      this.prop(gate,'Brazier_A',sign*2.6,1.6,-9.8,.74);
    }
    k.arch(gate,0,5.23,-11.3,2.62,1.11);
    k.piece(gate,k.gem,gold,0,7.89,-10.71,.48,.79,.18);
    k.piece(gate,k.gem,0x75dfef,0,7.89,-10.56,.31,.6,.15,0,0,k.jewel);
    k.piece(hall,k.cylinder,0xf1dfc6,0,4.62,-14.8,5.1,6.17,5.1,0,0,this.wall);
    k.disc(hall,stone,0,7.66,-14.8,5.35,.39);
    k.disc(hall,gold,0,7.91,-14.8,5.37,.13);
    for(let j=0;j<24;j++){
      const a=j*tau/24,x=Math.sin(a),z=Math.cos(a);
      k.ashlar(hall,x*5,8.18,-14.8+z*5,.96,.53,.66,a);
      if(j%2 && Math.min(j,24-j)>2){
        k.box(hall,dark,x*5.08,4.54,-14.8+z*5.08,.87,2.39,.21,a);
        k.piece(hall,k.cube,0xffb34c,x*5.2,4.54,-14.8+z*5.2,.62,2.13,.06,a,0,k.glow);
        k.box(hall,gold,x*5.26,4.54,-14.8+z*5.26,.079,2.24,.056,a);
      }
    }
    const sky=level(5);
    // 5단계 천문 관측탑은 지붕뿐 아니라 광장에서 보이는 낮은 위치에도 천구와 보조 첨탑을 단다.
    for(const sign of [-1,1]){
      const x=sign*5.48;
      k.column(sky,x,1.6,-13.12,.56,8.25);
      k.disc(sky,gold,x,10,-13.12,.88,.26);
      k.piece(sky,k.gem,0x84c6ff,x,11.35,-13.12,.67,1.62,.67,0,0,k.jewel);
      this.circle(group(sky,x,11.3,-13.12),1.06,0,.085).rotation.x=.82;
    }
    const cosmos=this.dial=group(sky,0,10.2,-9.22);
    for(const r of [1.56,2.13])this.circle(cosmos,r,0,.075).rotation.x=0;
    for(let i=0;i<12;i++){
      const a=tau*i/12;
      k.piece(cosmos,k.gem,gold,1.84*Math.sin(a),1.84*Math.cos(a),0,.154,i%3?.39:.78,.115,0,-a);
    }
    k.piece(cosmos,k.bead,0x9a8aff,0,0,0,.78,.78,.78,0,0,k.jewel);
    this.circle(cosmos,1.13,0,.053).rotation.z=.7;
    this.circle(sky,6.47,15.53,.089).position.z=-14.8;
    k.column(old,-2.62,1.59,-11.3,.54,3.64);
    k.column(old,2.62,1.59,-11.3,.54,2.57,true);
    k.arch(old,0,5.23,-11.3,2.62,1.11,Math.PI,10);
    k.column(old,-3.84,1.59,-10,.4,1.82,true);
    this.prop(old,'PillarFallen_A',-1.2,1.6,-11,.68,.33);
    this.prop(old,'Rubble_C',2.55,1.6,-9.72,.73);
    k.piece(built,k.cylinder,0xfceee0,0,8,-14.8,5.1,13,5.1,0,0,this.wall);
    for(let row=0;row<3;row++) {
      for(let i=0;i<32;i++) {
        const a=(i+row*.5)*tau/32,r=5.1+row*.12;
        k.ashlar(built,r*Math.sin(a),13.77+row*.33,-14.8+r*Math.cos(a),
          row===0?.52:r*.195,.32,.45,a,0,(i+row)%3?light:stone);
      }
    }
    k.disc(built,gold,0,14.78,-14.8,5.59,.28);
    // 원뿔형 처마에서 꼭대기까지 겹쳐 올린 청회색 슬레이트.
    const profile:T.Vector2[]=[],ridge:T.Vector3[]=[];
    const radius=(v:number)=>5.76*(1-v)**1.27;
    for(let i=0;i<=15;i++) {
      const t=i/15,r=radius(t),y=5.15*t;
      profile.push(new T.Vector2(r,y));
      ridge.push(new T.Vector3(0,y+.217,r+.047));
      if(i===15) break;
      const dr=r-radius((i+1)/15),mid=r-dr/2,n=Math.max(5,Math.round(mid*tau/.59));
      for(let j=0;j<n;j++){
        const a=(j+.5*(i%2))*tau/n;
        const tint=[0x374777,0x556594,0x3d5280,0x4d628e][(i+j*3)%4];
        k.piece(built,k.slate,tint,mid*Math.sin(a),15.144+y,-14.8+mid*Math.cos(a),mid*tau/n,.088,
          Math.hypot(dr,5.15/15)+.157,a,0,k.limestone,Math.atan2(5.15/15,dr)-.087);
      }
    }
    k.piece(built,new T.LatheGeometry(profile,64),0x263456,0,14.87,-14.8,1,1,1,0,0,k.limestone);
    const seam=new T.TubeGeometry(new T.CatmullRomCurve3(ridge),28,.046,8,false);
    for(let j=0;j<12;j++) {
      const a=tau*j/12;
      k.piece(built,seam,gold,0,14.87,-14.8,1,1,1,a);
      k.piece(built,k.bead,gold,5.78*Math.sin(a),15.026,-14.8+5.78*Math.cos(a),.141,.141,.141);
    }
    for(const [y,r] of [[19.59,.61],[19.79,.447],[20.09,.33]]) k.disc(built,gold,0,y,-14.8,r,.16);
    k.disc(built,gold,0,19.96,-14.8,.23,1.72);
    k.piece(built,k.gem,0xba83ff,0,21,-14.8,.54,1.12,.54,0,0,k.jewel);
    const crown=group(built,0,17,-14.8);
    this.circle(crown,5.95,0,.079).rotation.x=1.19;
    this.circle(crown,5.95,0,.052).rotation.x=1.93;
    for(const y of [1.9,6.46,11.43,13.44]) {
      k.disc(built,light,0,y,-14.8,5.25,.26);
      k.disc(built,gold,0,y+.17,-14.8,5.29,.083);
    }
    for(let i=-5;i<=5;i++){
      const a=i*.5;
      if(!i) continue;
      const x=Math.sin(a),z=Math.cos(a);
      k.column(built,x*5.08,1.6,-14.8+z*5.08,.31,12.01);
      for (const y of [3.91,8.94]){
        const b=a-Math.sign(i)*.25;
        if(Math.abs(i)===1 && y<5) continue;
        const sx=Math.sin(b),sz=Math.cos(b);
        k.piece(built,k.cube,0xffb047,sx*5.12,y,-14.8+sz*5.12,.74,1.86,.16,b,0,k.glow);
        k.piece(built,k.cylinder,0xffb047,sx*5.12,y+.93,-14.8+sz*5.12,.372,.16,.372,b,0,k.glow,Math.PI/2);
        k.arch(built,sx*5.16,y+.93,-14.8+sz*5.16,.438,.31,b);
        for(const dx of [-.44,.44]) k.ashlar(built,sx*5.16+sz*dx,y,-14.8+sz*5.16-sx*dx,.14,1.9,.27,b);
        k.ashlar(built,sx*5.17,y-.94,-14.8+sz*5.17,1.33,.2,.51,b);
        k.box(built,wood,sx*5.22,y+.19,-14.8+sz*5.22,.067,2.22,.053,b);
        k.box(built,wood,sx*5.22,y+.63,-14.8+sz*5.22,.79,.085,.052,b);
      }
    }
    // 석조 입구가 원통 벽에 묻히지 않게 문틀과 창살을 전면으로 내민다.
    k.arch(entry,0,5.445,-9.223,2.116,.85);
    const cloth=new T.MeshStandardMaterial({map:standard,emissiveMap:standard,emissive:0xffd68f,
      emissiveIntensity:.21,bumpMap:standard,bumpScale:.011,side:T.DoubleSide,roughness:.84});
    const silk=new T.PlaneGeometry(1.496,3.49,28,16);
    const {position:pos,uv}=silk.attributes;
    for(let i=0;i<pos.count;i++) {
      const u=uv.getX(i),v=uv.getY(i),half=Math.abs(u-.5);
      // 하단의 금실 테두리를 따라 V자로 재단한다. 봉에서 멀어질수록 주름이 깊어진다.
      const hem=.358*half, t=hem+(1-hem)*v;
      uv.setY(i,t);
      pos.setY(i,3.49*(t-.5));
      pos.setZ(i,(1-v)*(.168+.099*Math.sin(u*tau*2+t*2)+.051*Math.cos(u*tau*4-t)));
    }
    silk.computeVertexNormals();
    for (const s of [-1,1]) {
      k.piece(entry,silk,0xfff6e8,s*3.9,5.007,-10.237,1,1,1,0,0,cloth);
      k.box(entry,wood,s*3.9,6.77,-10.59,.18,.159,.94);
      k.piece(entry,k.cylinder,gold,s*3.9,6.77,-10.231,.062,1.87,.062,0,Math.PI/2);
      for(const edge of [-.94,.94]) k.piece(entry,k.bead,gold,s*3.9+edge,6.77,-10.231,.102,.102,.102);
      k.column(entry,s*2.12,1.59,-9.24,.375,3.856);
      k.column(entry,s*3.9,1.6,-11,.45,6.01);
      k.disc(entry,gold,s*3.9,7.68,-11,.517,.16);
      k.piece(entry,k.gem,0xe8ac59,s*3.9,8.2,-11,.321,.55,.321,0,0,k.jewel);
    }
    k.piece(entry,k.cylinder,0x3d2932,0,5.42,-9.6,2.045,.42,2.045,0,0,k.stone,Math.PI/2);
    k.box(entry,0x372334,0,3.52,-9.6,3.99,3.86,.423);
    const casing=new T.TorusGeometry(1.728,.101,10,48,Math.PI);
    k.piece(entry,casing,gold,0,5.42,-9.126,1,1,1);
    k.piece(entry,casing,light,0,5.42,-9.182,1.074,1.074,1,0,0,k.limestone);
    for (let i=-6;i<=6;i++) {
      const h=3.82+Math.sqrt(1.75**2-(i*.263)**2);
      k.box(entry,wood,i*.263,1.61+h/2,-9.29,.257,h,.235);
    }
    k.box(entry,gold,0,4.31,-9.139,.047,5.42,.057);
    for(const s of [-1,1]) {
      k.box(entry,gold,1.704*s,3.51,-9.134,.148,3.85,.171);
      for(const y of [2.038,3.19,5.71]) {
        k.box(entry,0x392a36,s*.9,y,-9.117,1.47,.122,.084);
        for(const d of [.3,.8,1.4]) k.piece(entry,k.bead,gold,s*d,y,-9.054,.05,.05,.05);
      }
      k.piece(entry,k.trim,gold,s*.287,3.577,-9.011,.142,.174,.684);
    }
    const dial=group(entry,0,5.186,-8.839);
    k.piece(dial,k.cylinder,0x233055,0,0,-.173,1.183,.163,1.183,0,0,k.stone,Math.PI/2);
    this.circle(dial,1.15,0,.06).rotation.x=0;
    for(let j=0;j<32;j++) {
      const a=tau*j/32;
      k.piece(dial,k.gem,gold,Math.sin(a)*.977,Math.cos(a)*.977,-.045,j%4?.026:.069,j%4?.073:.165,.061,0,-a);
    }
    this.circle(dial,.85,0,.032).rotation.x=.55;
    k.piece(dial,k.gem,0xffb240,0,0,0,.37,.59,.34,0,0,k.jewel);
    for(const s of [-1,1]) this.prop(entry,'Brazier_A',s*2.551,1.6,-8.22,.765);
  }
  private shop(s:number) {
    const library=s<0, site=library ? SITES.library : SITES.workshop;
    const k=this.kit, yaw=-s*.67;
    const place=(parent:Parent)=>{
      const g=group(parent,site.x+s*2.25,0,site.z-2.15,yaw);
      g.scale.setScalar(1.38); return g;
    };
    const base=place(this.root);
    const kind=library?'library':'workshop';
    const old=place(this.section(this.root,kind,1,2));
    const interim=place(this.section(this.root,kind,2,3));
    const interior=place(this.section(this.root,kind,2));
    const house=place(this.section(this.root,kind,3,undefined,10));
    const master=place(this.section(this.root,kind,4));
    // 간이 시설은 노출된 들보와 석재 기초 위에서 먼저 영업을 시작한다.
    for(const side of [-1,1]){
      k.ashlar(interim,side*2.91,.29,-.54,.81,.55,3.43);
      k.column(interim,side*2.88,.04,1.66,.32,2.51);
      k.lamp(interim,side*2.87,.04,2.33);
      k.box(interim,wood,side*2.65,1.93,-1.48,.24,3.85,.24);
      k.box(interim,wood,side*2.65,3.16,.08,.15,.17,3.49,0,0);
      k.box(interim,wood,side*2.65,2.88,1.61,.22,.75,.22);
    }
    k.box(interim,wood,0,3.78,-1.48,5.69,.24,.28);
    k.box(interim,wood,0,3.19,1.62,5.79,.19,.23);
    for(let i=0;i<4;i++) k.box(interim,wood,0,.39+i*.76,-1.58,5.54,.21,.16);
    this.paving(base,0,.015,0,5.05);
    k.contact(base,0,.015,-.57,4.65,2.88);
    this.circle(base,4.8,.038,.047);
    for(const x of [-3,3]) {
      k.column(old,x,.03,1.22,.368,x===3?2.64:1.75,true);
      this.prop(old,'Rubble_A',x*.83,.03,.18,.87);
      k.column(house,x*.933,.03,1.86,.36,library?2.76:4.13);
      k.lamp(house,x,.05,2.68);
      // 엇갈리는 줄눈과 두꺼운 측벽, 모서리의 부벽.
      const h=library?.49:.457;
      for(let row=0;row<(library?11:9);row++) {
        const c=[0xf9e4cb,0xe3d6c6,0xcebfba,0xf2ddc9][row%4];
        const y=.03+(row+.5)*h;
        const count=row%2?3:2, d=(library?3.25:2.13)/count;
        for(let j=0;j<count;j++) k.ashlar(house,x,y,-2.18+(j+.5)*d,.52,h-.018,d-.013,0,0,c);
        k.ashlar(house,x*1.05,y,-1.97,.77,h-.009,.84,0,0,row%2?light:stone);
      }
      k.ashlar(house,x,.19,-.72,.94,.35,3.23);
    }
    if(library) {
      furnishLibrary(k,base,old,interim,house,this.bindings,this.folio);
      // 펼쳐진 책과 청금석 깃이 지붕의 윤곽을 넓힌다.
      for(const sign of [-1,1]){
        const x=sign*3.63;
        k.column(master,x,.12,.47,.38,5.86);
        k.disc(master,gold,x,6.07,.47,.57,.17);
        k.piece(master,k.gem,0x58dfff,x,6.79,.47,.38,.83,.38,0,0,k.jewel);
        for(let i=0;i<5;i++){
          const reach=2.56+i*.433;
          const y=6.1+i*.32;
          k.piece(master,k.gem,gold,sign*reach,y,.49,.43,1.41,.23,0,-sign*.58);
          k.piece(master,k.gem,0x4ba0d6,sign*reach,y,.68,.29,1.23,.112,0,-sign*.58,k.jewel);
        }
        k.box(master,gold,sign*.59,8.76,0,1.28,.18,1.51,0,sign*.37);
        k.box(master,0xffefd0,sign*.59,8.91,0,1.18,.17,1.36,0,sign*.37);
        for(let i=0;i<4;i++) k.box(master,gold,sign*.59,9.01,-.41+i*.235,.77,.021,.046,0,sign*.37);
      }
      k.disc(master,gold,0,8.53,0,.186,.67);
      k.piece(master,k.gem,0x78d9ff,0,9.52,0,.21,.42,.21,0,0,k.glow);
    } else {
      this.prop(old,'Wall_B',0,.02,-1.42,.58);
      k.contact(base,0,.015,1.09,3.17,1.42);
      const copper=0xc07a4e;
      const vessel=new T.LatheGeometry([[.58,0],[.65,.12],[.85,.5],[.83,.84],[.71,1.03],[.35,1.25],[.35,1.57],[.43,1.62],[.42,1.73],[.31,1.73],[.31,1.51]].map(([r,y])=>new T.Vector2(r,y)),32);
      for(const g of [interior,old]) {
        const intact=g===interior;
        const vat=group(g,intact?.26:.91,intact?.99:.52,1.11);
        vat.rotation.z=intact?0:-.38;
        k.piece(vat,vessel,copper,0,0,0,1,1,1,0,0,k.brass);
        for(const dy of [.43,.83]) k.disc(vat,gold,0,dy,0,.857,.057);
        k.disc(vat,0x462e32,0,1.47,0,.335,.03);
        k.disc(vat,gold,0,1.6,0,.45,.079);
        const stand=group(g,-1.26,intact?1:.05,1.13,.21);
        k.disc(stand,wood,0,.12,0,.59,.24);
        k.disc(stand,gold,0,.22,0,.52,.075);
        for(let j=0;j<3;j++) {
          const ring=this.circle(stand,.72+j*.1,1.07,.046);
          ring.rotation.set(.65*j,.86*j,.27);
        }
        k.piece(stand,k.gem,0x32ffcc,0,1.06,0,.31,.585,.31,0,0,k.jewel);
      }
      k.ashlar(old,1.13,.24,1.16,1.79,.45,1.6);
      // 구리 관이 증류 솥에서 선반 위를 감아 돌며 냉각통으로 이어진다.
      const coil=[new T.Vector3(.26,2.564,1.11),new T.Vector3(.26,3.056,1.11),
        new T.Vector3(.56,3.294,1.218),new T.Vector3(1.088,3.294,1.596)];
      for(let j=0;j<=42;j++) {
        const a=tau*3*j/42;
        coil.push(new T.Vector3(1.473+.343*Math.sin(a),3.195-j*.022,1.25+.343*Math.cos(a)));
      }
      coil.push(new T.Vector3(1.68,2.23,1.25),new T.Vector3(1.69,1.94,.49));
      k.piece(interior,new T.TubeGeometry(new T.CatmullRomCurve3(coil),128,.053,9,false),0xf6a767,0,0,0,1,1,1,0,0,k.brass);
      k.piece(interior,k.cylinder,0x54817a,1.692,1.48,.477,.337,.952,.337,0,0,k.brass);
      for(const y of [1.12,1.82,1.95]) k.disc(interior,gold,1.692,y,.477,.365,.056);
      for(let i=0;i<18;i++){
        const a=tau*i/18;
        k.piece(interior,k.bead,gold,.26+.855*Math.sin(a),1.819,1.11+.855*Math.cos(a),.037,.037,.037);
      }
      k.box(interior,wood,0,.48,1.13,4.7,.97,1.2);
      k.box(interior,wood,0,.969,1.13,4.91,.11,1.482);
      for(const y of [.16,.96]) k.box(interior,gold,0,y,1.13,4.82,.079,1.26);
      for(const x of [-1.59,0,1.59]) {
        k.box(interior,0x392335,x,.55,1.753,1.492,.657,.076);
        k.box(interior,wood,x,.55,1.806,1.403,.568,.094);
        for(const dx of [-.59,.59]) for(const dy of [-.183,.183])
          k.piece(interior,k.bead,gold,x+dx,.55+dy,1.868,.037,.037,.032);
        k.piece(interior,k.gem,gold,x,.597,1.877,.124,.123,.048);
        k.piece(interior,k.trim,gold,x,.515,1.938,.134,.132,.56);
      }
      const flask=new T.LatheGeometry([[0,0],[.104,0],[.152,.041],[.171,.144],[.15,.257],[.082,.331],
        [.064,.377],[.064,.44],[.089,.452],[.089,.49],[0,.49]].map(([r,y])=>new T.Vector2(r,y)),16);
      for (let j=0;j<3;j++) {
        k.box(house,wood,0,1.33+j*.88,-1.46,5.4,.14,.86);
        k.box(house,gold,0,1.34+j*.88,-1.012,5.41,.027,.025);
        for (let i=0;i<9;i++) {
          const x=(i-4)*.55, y=1.4+j*.88, h=.81+.31*Math.abs(Math.sin(i*1.68+j));
          k.piece(house,flask,[0x448e83,0xb05e42,0x595e99][(i+j)%3],x,y,-1.43,1,h,1,0,0,k.brass);
          k.disc(house,gold,x,y+.517*h,-1.43,.064,.078);
        }
      }
      for(const x of [1.41,1.95]) {
        k.piece(house,k.gem,0x51ffce,x,1.32,1.34,.22,.42,.22,0,0,k.jewel);
        k.disc(house,gold,x,1.7,1.34,.082,.22);
      }
      for(const x of [1.53,2.3]) {
        const h=x<2?7.17:6.59;
        k.piece(house,k.cylinder,copper,x,h/2,-1,.29,h,.29,0,0,k.brass);
        for(const y of [h-.742,h-.213]) k.disc(house,gold,x,y,-1,.336,.081);
        for(const y of [h-.592,h-.359]) k.disc(house,0x664439,x,y,-1,.318,.103);
        k.disc(house,0x37242e,x,h,-1,.236,.04);
        k.piece(house,k.trim,gold,x,h+.023,-1,.29,.29,.75,0,0,k.brass,Math.PI/2);
      }
    }
    if(!library){
      // 양쪽에 천을 늘어뜨리고 서로 다른 마법사 예복을 입힌 재단용 마네킹을 놓는다.
      for(const sign of [-1,1]){
        const fabric=sign<0?0x375cbb:0xb43759;
        const x=sign*3.35;
        k.box(master,wood,x,2.48,.21,.17,4.94,.17);
        k.piece(master,k.cylinder,gold,x,4.81,.87,.061,1.73,.061,0,0,k.brass,Math.PI/2);
        const cloth=new T.PlaneGeometry(1.42,3.07,12,13);
        const pos=cloth.getAttribute('position');
        for(let i=0;i<pos.count;i++){
          const xx=pos.getX(i),yy=pos.getY(i);
          pos.setXYZ(i,xx,yy+Math.abs(xx)*.55*Math.max(0,-yy/1.535),.095*Math.cos(xx*12));
        }
        cloth.computeVertexNormals();
        k.piece(master,cloth,fabric,x,3.26,.92,1,1,1);
        k.piece(master,k.gem,gold,x,3.48,1.05,.31,.55,.08);
        const doll=group(master,sign*2.33,0,2.43,sign*-.23);
        k.disc(doll,wood,0,.11,0,.5,.21);
        k.disc(doll,gold,0,.61,0,.062,1.11);
        const gown=new T.LatheGeometry([[.01,.58],[.53,.58],[.285,1.34],[.426,1.81],[.467,1.91],[.17,2.06],[.01,2.08]]
          .map(([r,y])=>new T.Vector2(r,y)),24);
        k.piece(doll,gown,fabric,0,0,0,1,1,.81);
        for(const [y,r] of [[.63,.53],[1.35,.307],[2.05,.193]])k.disc(doll,gold,0,y,0,r,.078);
        k.piece(doll,k.bead,0xffe3bb,0,2.26,0,.24,.28,.24);
        k.disc(doll,fabric,0,2.45,0,.57,.065);
        k.piece(doll,new T.ConeGeometry(.36,.85,18),fabric,0,2.84,0,1,1,1,0,sign*.18);
        k.piece(doll,k.gem,gold,0,1.86,.393,.115,.182,.05);
      }
      const sign=group(master,0,5.62,1.96);
      this.circle(sign,.85,0,.086).rotation.x=0;
      for(const s of [-1,1]) {
        k.piece(sign,k.cylinder,gold,0,0,0,.05,2.47,.05,0,s*.67);
        k.piece(sign,k.gem,0xffc467,s*.71,.93,.01,.136,.356,.136,0,-s*.67,k.jewel);
      }
      k.piece(sign,k.gem,0x68ffcf,0,0,0,.27,.43,.22,0,0,k.glow);
    }
    k.box(house,wood,0,2.15,-1.93,6,4.3,.38);
    k.roof(house,library,library?5.95:4.5);
    const warm=new T.PointLight(library?0xffd5a2:0xffb775,library?15:12,7.4);
    warm.position.set(0,2.94,library?1.46:2.41);
    base.add(warm);
    for (const x of [-1.86,1.86]) {
      k.disc(house,gold,x,library?4:3.91,1.6,.034,library?1.06:.65);
      k.piece(house,k.cylinder,0xffb649,x,3.34,1.6,.155,.48,.155,0,0,k.glow);
      for(const y of [3.08,3.59]) k.disc(house,gold,x,y,1.6,.24,.08);
      for(const dx of [-.13,.13]) k.box(house,wood,x+dx,3.33,1.73,.033,.47,.035);
      k.piece(house,k.gem,gold,x,3.64,1.6,.21,.19,.21);
    }
  }
  update(dt:number, invested:number, instant:boolean, ornament:Ornament) {
    const t=this.clock+=dt;
    for(const stage of this.sections){
      const show=invested>=stage.from&&invested<stage.until;
      stage.root.visible=show;
      stage.progress=!show?0:instant?1:Math.min(1,stage.progress+dt*1.16);
      if(show) stage.root.position.y=-stage.lift*(1-stage.progress)**3;
    }
    const target=RESTORE_PATH.crystal.reduce<number>((n,[price],i)=>invested>=price?i:n,0);
    this.energy=instant?target:T.MathUtils.damp(this.energy,target,5,dt);
    const size=Math.min(1,this.energy);
    this.shard.scale.setScalar(.62+.41*size+.08*Math.max(0,this.energy-1));
    if(this.constellation) this.constellation.rotation.y=t*.34;
    if(this.dial) this.dial.rotation.z=t*.16;
    this.shard.position.y=1.72+size*.8+Math.sin(t*1.8)*.13;
    this.shard.rotation.y=t*.64; this.orbit.rotation.y=-t*.47;
    this.orbit.position.y=this.shard.position.y;
    if (this.design !== ornament) {
      this.design=ornament;
      for (const [id,g] of Object.entries(this.decorations)) g.visible=id===ornament;
      this.tint.setHex(ORNAMENTS[ornament].color);
      this.crystalLight.color.copy(this.tint);
    }
    this.orbit.visible=ornament==='dawn' && size>0;
    this.orbit.scale.setScalar(size);
    const mount=this.decorations[ornament];
    mount.position.y=this.shard.position.y;
    if (ornament!=='dawn') {
      mount.scale.setScalar(.62+.38*size);
      if (ornament==='stars') mount.rotation.y=t*.43;
      else mount.rotation.y=Math.sin(t*.55)*.31;
      if (ornament==='sun') mount.rotation.z=-t*.14;
    }
    this.crystalLight.intensity=8+size*17+Math.sin(t*2)*2;
    this.bits.forEach((b,i)=>{b.rotation.z=t*.11+i; b.position.y+=Math.sin(t*.8+i)*dt*.28;});
  }
  dispose() {
    this.root.removeFromParent();
    this.root.traverse(o=>{ if (o instanceof T.InstancedMesh) o.dispose(); });
    for (const res of this.owned) res.dispose();
    for (const tex of this.textures) tex.dispose();
  }
}
