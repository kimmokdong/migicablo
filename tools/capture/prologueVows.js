import { reunion } from './prologueReturn.js';
// 촬영용 소품과 동작. 원경에서 마지막으로 꺼지는 수로 섬까지 실제 다리의 기울기를 따른다.
import * as T from 'three';

const V = T.Vector3, ease = T.MathUtils.smoothstep;
const glow = c => new T.MeshBasicMaterial({ color:new T.Color(...c) });
const finish = (color, metalness=.12, roughness=.45) => new T.MeshStandardMaterial({color,metalness,roughness});
function add(root,geometry,material,x=0,y=0,z=0) {
  const m = new T.Mesh(geometry,material);
  root.add(m);
  m.position.set(x,y,z);
  return m;
}
function haze(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d'), grad = ctx.createRadialGradient(64,64,0,64,64,64);
  for (const [r,a] of [[0,1],[.11,.6],[.3,.23],[.65,.05],[1,0]]) grad.addColorStop(r,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
  return new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(canvas),color,depthWrite:false,blending:T.AdditiveBlending}));
}
function filament(points,width) {
  return new T.TubeGeometry(new T.CatmullRomCurve3(points),Math.max(26,points.length*2),width,8,false);
}
function fairy(engine) {
  const root=new T.Group(), core=glow([2,10,8]), wing=glow([.4,4,3.8]);
  engine.scene.add(root);
  const gem=add(root,new T.OctahedronGeometry(.086),core);
  gem.scale.y=1.7;
  const aura=haze(0x24ffeb);
  root.add(aura);aura.scale.setScalar(1.25);
  const wings=[];
  for(const d of [-1,1]) for(const h of [1,-1]){
    const leaf=add(root,new T.SphereGeometry(1,18,12),wing,d*.104,h*.076,0);
    leaf.scale.set(.026,h>0?.119:.068,.015); leaf.rotation.z=-d*h*(h===1?.68:1.04);
    wings.push(leaf);
  }
  const lamp=new T.PointLight(0x47ffe6,1,3.4);
  root.add(lamp);
  const tail=Array.from({length:64},()=>add(engine.scene,new T.SphereGeometry(.018,7,5),wing));
  return (path,s,size,brightness=1)=>{
    root.visible=!!path;
    tail.forEach(m=>m.visible=!!path);
    if(!path)return;
    root.position.copy(path(s));root.quaternion.copy(engine.camera.quaternion);
    root.scale.setScalar(size*(1+.06*Math.sin(5*s)));
    gem.rotation.y=s*3;
    wings.forEach((o,i)=>o.rotation.y=(i<2?-1:1)*Math.sin(s*19)*.9);
    aura.material.opacity=brightness;
    lamp.intensity=brightness*size*2;
    core.color.setRGB(2*brightness,10*brightness,8*brightness);
    wing.color.setRGB(.4*brightness,4*brightness,3.8*brightness);
    tail.forEach((m,i)=>{
      const t=i/64;
      m.position.copy(path(Math.max(0,s-t*.61*size)));
      m.position.x+=t*.14*Math.sin(i*7+s*3);
      m.position.y+=t*.18*Math.cos(i*5-s);
      m.scale.setScalar((1-t)*size*.9);
    });
  };
}

export function beacons(links,root) {
  const cities=[links[2][1],links[0][1],links[0][0],links[1][1],links[3][1]];
  const lights=cities.map((city,i)=>{
    const holder=new T.Group();
    root.add(holder); holder.position.copy(city.position);holder.position.y+=[10,12.4,10,9.4,10.4][i];
    add(holder,new T.OctahedronGeometry(.59),glow([12,6,1.4])).scale.y=1.8;
    const flare=haze(0xffb956);flare.scale.setScalar(9);holder.add(flare);
    add(holder,new T.TorusGeometry(1.16,.042,8,60),glow([5,2,.35]));
    return holder;
  });
  const lines=links.map(([a,b],i)=>{
    const road=new T.Group();root.add(road);
    const vector=b.position.clone().sub(a.position),length=vector.length(),v=vector.normalize();
    const width=i===3?length*.48:length-6;
    road.position.copy(a.position).addScaledVector(v,5.5);road.position.y+=.36;
    road.quaternion.setFromUnitVectors(new V(1,0,0),v);
    const mat=glow([7,3,.5]);
    const strip=add(road,new T.BoxGeometry(1,.04,i===3?.062:.09),mat);
    const tip=haze(0xffb447);
    road.add(tip);
    tip.scale.setScalar(9);
    return (s,fade,hope)=>{
      tip.visible=hope;
      const size=i===3?T.MathUtils.lerp(length-11,width-5.5,fade):length-11;
      strip.scale.x=hope ? Math.max(.001,(length-11)*ease(s,i<2?1.1:4.6,i<2?4.8:8.3)) : size;
      strip.position.x=strip.scale.x/2;
      strip.scale.y=hope?6:1;
      strip.scale.z=hope?7:1;
      tip.position.set(strip.scale.x,.32,0);
      tip.material.opacity=hope?Math.sin(Math.PI*strip.scale.x/(length-11)):0;
      mat.color.setRGB(hope?19:5+Math.sin(4*s),hope?8:2.45,.38);
    };
  });
  const far=cities[4];
  far.traverse(o=>{if(o.isMesh&&o.material.isMeshStandardMaterial){o.material=o.material.clone();o.userData.day=o.material.color.clone()}});
  return (scene,s)=>{
    const hope=scene==='rekindle', wait=scene==='islands'?s:9, off=hope?1-ease(s,7.4,9):ease(wait,6.48,7.16);
    lights.forEach((m,i)=>{
      m.visible=scene!=='ruins'|| s<1.33;
      m.scale.setScalar(i===4?Math.max(.001,(1-off)*(1+off*Math.sin(36*s))):1);
      if(hope) m.scale.setScalar(.001+ease(s, .62+Math.abs(i-2)*3.45,1.68+Math.abs(i-2)*3.45)*2.13);
      m.rotation.y=.48*Math.sin(1.64*s+i);
    });
    far.traverse(o=>{if(o.userData.day)o.material.color.copy(o.userData.day).multiplyScalar(1-off*.92)});
    lines.forEach(fn=>fn(s,off,hope));
  };
}

// 장갑 손바닥과 각 마디 사이를 둥글게 잇는다. 손끝이 실에 닿는 위치를 원점으로 잡는다.
function glove(root) {
  const glove=new T.Group();root.add(glove);
  const blue=finish(0x1c488d,.26),cuff=finish(0x142238),hide=finish(0x382842,.18,.64),gold=finish(0xd7a659,.74,.27);
  const sphere=new T.SphereGeometry(1,32,22);
  const oval=(m,x,y,z,w,h,d)=>{const o=add(glove,sphere,m,x,y,z);o.scale.set(w,h,d);return o};
  const sleeve=(x,h,r1,r2,m)=>{
    const o=add(glove,new T.CylinderGeometry(r1,r2,h,48),m,x,-.16,0);o.rotation.z=-Math.PI/2;
  };
  sleeve(1.72,1.62,.49,.224,blue);
  sleeve(.989,.35,.266,.202,cuff);
  for(const x of [.826,.865,1.108,1.16,1.305])sleeve(x,.026,.22+(x-.82)*.19,.222+(x-.82)*.19,gold);
  for(let i=0;i<15;i++){
    const a=i*Math.PI*2/15;
    add(glove,filament([1.15,1.42,1.7,2.4].map((x,k)=>new V(x,-.16+Math.cos(a+k*.06)*(.25+.158*(x-1)),Math.sin(a+k*.06)*(.25+.158*(x-1)))),.015),i%3?blue:gold);
  }
  oval(hide,.75,-.158,0,.31,.145,.17);
  oval(hide,.56,-.15,0,.286,.197,.139);
  oval(cuff,.595,-.14,.074,.216,.166,.083);
  const badge=add(glove,new T.OctahedronGeometry(.116),gold,.62,-.15,.144);badge.scale.set(1,.83,.27);
  const jewel=add(glove,new T.OctahedronGeometry(.07),glow([.16,1.8,2]),.62,-.15,.172);jewel.scale.z=.28;
  const curves=[
    [[.46,-.024,0],[.285,.006,.008],[.115,.009,0],[.038,0,0]],
    [[.41,-.114,0],[.215,-.131,.011],[.143,-.193,.018],[.14,-.266,.024]],
    [[.424,-.205,0],[.283,-.247,.01],[.23,-.32,.033],[.27,-.381,.037]],
    [[.47,-.283,0],[.381,-.35,.018],[.357,-.405,.033],[.4,-.444,.043]],
    [[.695,-.13,-.06],[.512,-.243,-.14],[.404,-.282,-.145],[.343,-.265,-.118]],
  ];
  curves.forEach((c,i)=>{
    const p=c.map(v=>new V(...v)),r=[.049,.054,.05,.041,.075][i];
    add(glove,filament(p,r),hide);
    p.forEach((pt,k)=>{
      const rad=r*(k===3?1:1.13);
      oval(hide,...pt.toArray(),rad,rad,rad);
      if(k===1||k===2){
        const ring=add(glove,new T.TorusGeometry(rad,.005,6,22),i===0&&k===1?gold:cuff,...pt.toArray());
        ring.quaternion.setFromUnitVectors(new V(0,0,1),p[k+1].clone().sub(p[k-1]).normalize());
      }
    });
  });
  return glove;
}

function between(engine) {
  const root=new T.Group();engine.scene.add(root);
  root.position.set(0,110,0);
  const sky=add(root,new T.SphereGeometry(54,36,24),new T.MeshBasicMaterial({color:0x07091d,side:T.BackSide,fog:false}));
  const hand=glove(root), flare=haze(0x46f6ff);root.add(flare);
  const ray=glow([.33,5,4.8]);
  const strands=[];
  for(let i=0;i<6;i++){
    const points=Array.from({length:41},(_,j)=>{
      const a=j/40;
      return new V(-4+4*a,Math.sin(a*8)*.14*(1-a)+Math.sin(i+a*14)*.137*(1-a),Math.cos(i+a*14)*.137*(1-a));
    });
    strands.push(add(root,filament(points,i?.002:.009),ray));
  }
  const spark=new T.PointLight(0x50ffe9,1,4);root.add(spark);
  const rocks=new T.DodecahedronGeometry(1,1),stone=finish(0x252037);
  const debris=Array.from({length:236},(_,i)=>{
    const b=add(root,i%7===0?rocks:new T.IcosahedronGeometry(1),i%7?ray:stone,Math.sin(i*52.4)*9,Math.cos(i*24.1)*5,-1.5-(i%37)*.48);
    b.scale.setScalar(i%7?.002+(i%14)*.001:.25+i%9*.097);
    return b;
  });
  return (scene,s)=>{
    root.visible=scene==='rift'; if(!root.visible)return;
    const t=ease(s,.76,3.53),touch=ease(s,3.43,3.98);
    engine.camera.position.set(-1.64+1.78*ease(s,0,4),110,2.46-.87*ease(s,1.5,4));
    engine.camera.lookAt(-1.55+1.7*ease(s,0,4),109.97,0);
    hand.position.set(1.85*(1-t),-.25*(1-t),0);
    hand.rotation.z=-.23+.17*t;hand.rotation.x=-.31;
    flare.scale.setScalar(.5+.11*Math.cos(s*5)+touch*11);
    spark.intensity=1.24+3.87*t+18*touch;
    strands.forEach((line,i)=>line.rotation.x=s*(i%2?.8:-.4));
    debris.forEach((b,i)=>{b.rotation.set(i+s*.13,i*.43+s*.085,.1*i);b.position.y=Math.cos(i*24.1)*5+s*.06});
  };
}

// 다리에서 손을 들 때 손목과 팔꿈치만 따로 움직이고, 나머지 옷자락은 원본 리그를 쓴다.
export function castVows(engine,player,home,links) {
  const guide=fairy(engine), rift=between(engine),cam=engine.camera;
  const [a,b]=links[3],axis=b.position.clone().sub(a.position),center=a.position.clone().lerp(b.position,.48);
  axis.normalize();
  const cross=new V(-axis.z,0,axis.x), walk=(d,h,l=0)=>center.clone().addScaledVector(axis,d).addScaledVector(cross,l).add(new V(0,h,0));
  const hero=player.root, yaw=Math.atan2(axis.x,axis.z);
  const arm=hero.getObjectByName('forearmL')||hero.getObjectByName('forearm.L');
  const shoulder=hero.getObjectByName('upperarmL')||hero.getObjectByName('upperarm.L');
  return(scene,s)=>{
    rift(scene,s);
    const memory=scene==='memory'||scene==='opening';
    hero.visible=['promise','ember','aftermath','absence','gate','together'].includes(scene);
    let path, size=1, strength=1;
    if(scene==='promise'){
      const back=ease(s,2.6,3.5)-ease(s,4.28,5.18),d=-3.6+4.17*ease(s,-.9,2.65)+2.6*ease(s,4.18,6.65);
      const moving=1-ease(s,1.85,2.66)+ease(s,4.4,5);
      player.actions.get('Move')?.setEffectiveWeight(moving*.85);
      player.actions.get('Idle')?.setEffectiveWeight(1-moving*.85);
      player.mixer?.update(0);
      hero.position.copy(walk(d,.39+.024*Math.sin(6*s)));hero.rotation.y=yaw+2.95*back;
      const wave=ease(s,3.18,3.75)-ease(s,4.08,4.68);
      if(arm&&shoulder){
        shoulder.rotateZ(.77*wave);
        arm.rotateX(-1.37*wave);
        arm.rotateZ(.31*Math.sin(9*s)*wave);
      }
      const push=ease(s,0,4);
      cam.position.copy(walk(-7+push*3.98,2.17-push*.2,-.9+push*1.61));
      cam.lookAt(walk(d+1.55,1.68,-.16));
      engine.focus.copy(center);
      path=t=>walk(-3.96+3.78*ease(t,-.88,2.69)-Math.max(0,t-3.6)*.16,1.87+.13*Math.sin(t*3),-.84+.033*Math.sin(t*32));
      size=1.38;strength=.9+.2*Math.sin(32*s)*ease(s,2,3);
    }
    if(memory){
      const c=home.view.shard.position;
      const open=scene==='opening';
      if(open){
        const u=ease(s,0,3);
        cam.position.set(-1.74+u*1.12,c.y+.12,2.68-1.55*u);
        cam.lookAt(0,c.y,0);
      }
      path=t=>new V(-1.5+1.1*ease(t,0,open?2:1.6)-.42*ease(t,2,4.5)+.55*ease(t,5.9,7.12),
        c.y+.25*Math.cos(t*2)-.42*ease(t,7,8),.95-.56*ease(t,0,open?2:1.7));
      strength=open?1:1-.38*ease(s,7,7.6);
      size=open?.65:.87;
    }
    if(scene==='ember'){
      path=t=>{
        const a=ease(t,3.2,7.7)*7.85;
        const r=1.8-.85*ease(t,1,3)-.33*ease(t,5.7,8);
        return new V(-Math.cos(a)*r,1.5+.19*Math.cos(t*2.4)+.47*Math.sin(a),4.35+Math.sin(a)*r);
      };
      size=.86;strength=.76;
    }
    if(['aftermath','absence','gate','together','rekindle'].includes(scene)){
      path=reunion(engine,hero,player,scene,s);
      if(scene==='together') size=1-.38*ease(s,4,7.6);
    }
    guide(path,s,size,strength);
  };
}
