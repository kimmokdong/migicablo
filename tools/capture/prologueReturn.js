// 재회 뒤 장면은 실제 성역과 첫 여정의 지형을 같은 카메라로 촬영한다.
import * as T from 'three';
import { WorldView } from '../../src/render/worldView';
import { WeatherFx } from '../../src/render/weather';
import { generateWorld } from '../../src/world';
import { FIRST_WORLD } from '../../src/ui/journey';

const V=T.Vector3, ease=T.MathUtils.smoothstep;
export function firstSeal(engine,assets) {
  const world=generateWorld(FIRST_WORLD,{startElement:'fire'});
  const seal=world.pois.find(p=>p.kind==='seal' && p.data.order===0);
  if(!seal || seal.arena.kind!=='flood' || world.environment.weather!=='rain') throw Error('첫 여정의 봉인과 날씨를 다시 확인하세요.');
  const field=new WorldView(engine,world,assets), weather=new WeatherFx(engine);
  const base=new V(seal.x,seal.y,seal.z), cam=engine.camera;
  const light=new T.PointLight(0xffaa46,1,8);
  field.group.add(light);
  const spark=new T.Mesh(new T.OctahedronGeometry(.18),new T.MeshBasicMaterial({color:new T.Color(9,3,.32)}));
  field.group.add(spark);
  const shaft=new T.Mesh(new T.CylinderGeometry(.052,.22,13,32,1,true),new T.MeshBasicMaterial({
    color:0xffbf67,transparent:true,blending:T.AdditiveBlending,depthWrite:false
  }));
  field.group.add(shaft);
  const stars=new T.InstancedMesh(new T.OctahedronGeometry(1),spark.material,95);
  const dot=new T.Object3D();
  field.group.add(stars);
  let active=false;
  return (scene,s)=>{
    const show=scene==='seal';
    field.group.visible=weather.group.visible=show;
    if(active!==show) {
      const env=world.environment;
      weather.set(show?env.weather:'clear',env.windDir,show?env.windStrength:.25,true);
      active=show;
    }
    if(!show)return;
    const push=ease(s,-1,13), radius=23-17*push, angle=.12+.94*ease(s,-3,17);
    engine.focus.copy(base);
    cam.position.copy(base).add(new V(radius*Math.sin(angle),2.7+12*(1-push),radius*Math.cos(angle)));
    cam.lookAt(base.clone().add(new V(0,1.25+1.45*push,0)));
    cam.updateMatrixWorld();
    field.update(1/30);
    const heat=1+1.25*ease(s,5.2,7.3)+.4*Math.sin(s*3.5);
    spark.position.copy(base).add(new V(0,3.47+.19*Math.sin(s*2),0));
    spark.rotation.y=s*2.1;
    spark.scale.set(.66,1.3,.66).multiplyScalar(.6+.29*heat);
    light.position.copy(spark.position);
    light.intensity=heat*20;
    shaft.position.copy(spark.position);shaft.position.y+=6.5;
    shaft.material.opacity=heat*.105;
    for(let i=0;i<stars.count;i++){
      const k=(i*.618+s*.225)%1, a=i*2.4+s*1.6, r=(.45+1.8*(1-k))*(.55+.42*Math.sin(i*5.3));
      dot.position.copy(base).add(new V(Math.sin(a)*r,.22+3.23*k,Math.cos(a)*r));
      dot.scale.setScalar(.025*Math.sin(k*Math.PI)*heat*.48);
      dot.updateMatrix(); stars.setMatrixAt(i,dot.matrix);
    }
    stars.instanceMatrix.needsUpdate=true;
  };
}

// 뼈가 향하는 방향을 부모의 좌표계에서 맞춘다. 손에 내려앉는 정령도 손목의 실제 위치를 따라간다.
function pose(bone,end,axis,fraction) {
  const inv=bone.parent.getWorldQuaternion(new T.Quaternion()).invert();
  const dir=end.position.clone().normalize().applyQuaternion(bone.quaternion);
  const delta=new T.Quaternion().setFromUnitVectors(dir,axis.normalize().applyQuaternion(inv));
  bone.quaternion.premultiply(new T.Quaternion().slerp(delta,fraction));
}

export function reunion(engine,hero,player,scene,s) {
  const cam=engine.camera;
  const move=(z,w)=>{
    hero.position.set(0,.18+Math.sin(s*4)*.026,z);
    hero.rotation.y=0;
    player.actions.get('Move').setEffectiveWeight(w*.78);
    player.actions.get('Idle').setEffectiveWeight(1-w*.78);
    player.mixer.update(0);
    engine.focus.copy(hero.position);
  };
  if(scene==='aftermath') {
    const u=ease(s,0,10);
    hero.rotation.y=Math.PI+1.34*ease(s,1,4.5)+1.8*ease(s,6.5,9.4);
    const a=.64-1.11*u, radius=4.95+9.4*u;
    cam.position.set(Math.sin(a)*radius,2+9.5*u,4.35+Math.cos(a)*radius);
    cam.lookAt(-3.4*u,.9,4.35-4.7*u);
    return t=>new V(.72-1.6*ease(t,3,8),1.62+.12*Math.cos(t*2),4.78+.51*Math.sin(t*.85));
  }
  if(scene==='absence'){
    const u=ease(s,-.9,5.25), v=ease(s,0,10);
    move(12.5+6.2*u,1-ease(s,3.55,5.3));
    cam.position.set(-8.8+7.6*v,4.05-.7*v,17-4.8*v);
    cam.lookAt(.9*v,1.25-.57*v,15+6.3*v);
    return t=>new V(-.87+.12*Math.cos(t),1.88+.1*Math.cos(t*2)-.47*ease(t,4.25,7.3),
      12.1+6.62*ease(t,-.7,5.88));
  }
  if(scene==='gate') {
    move(18.7,0);
    hero.rotation.y=2.29*ease(s,0,1.8);
    const approach=ease(s,0,8), dive=ease(s,6.4,10.3);
    cam.position.set(2.1+5*approach+4.92*dive,3.25-.52*approach,20.7-7*approach-7.01*dive);
    cam.lookAt(12,2.54+.21*approach,6.3);
    return t=>new V(-.87+10.5*ease(t,.8,7),1.2+1.4*ease(t,0,4)+.22*Math.sin(t*3),18.72-9.6*ease(t,1,7.3));
  }
  if(scene==='rekindle'){
    const u=ease(s,-2,15);
    cam.position.set(-81+46*u,8+28*u,1+18*u);
    cam.lookAt(-62+9*u,-7-5*u,-75-11*u);
  }
  if(scene==='together') {
    move(18.7,0);
    const u=ease(s,.8,4.55), close=ease(s,4,9.8);
    hero.rotation.y=2.29-1.98*u;
    const bone=n=>hero.getObjectByName(n+'L') || hero.getObjectByName(n+'.L');
    const upper=bone('upperarm'), elbow=bone('forearm'), wrist=bone('hand');
    const reach=ease(s,3.62,5.6);
    pose(upper,elbow,new V(.42,-.65,.71),reach);
    pose(elbow,wrist,new V(.58,.43,.91),reach);
    const hand=wrist.getWorldPosition(new V()).add(new V(.022,.19,.065));
    const head=hero.getObjectByName('head');
    if(head) head.rotateX(.12*ease(s,6.3,8.4));
    const look=new V(3.5,1.12,13.2).lerp(new V(.09,1.58,18.98),u);
    look.lerp(hand.clone().add(new V(-.15,.11,0)),close*.55);
    cam.position.set(-2.18+1.24*u+.21*close,2.35-.57*u,23.3-1.23*u-1.48*close);
    cam.lookAt(look);
    return t=>new V(9.63-9.02*ease(t,-2,3.82)+.17*Math.sin(t*2),
      2.6-.87*ease(t,0,3.6)+.14*Math.cos(t*2.4)+.43*Math.sin(Math.PI*ease(t,5.3,7.5)),
      9.1+10.63*ease(t,-2,4.22)).lerp(hand,ease(t,5.28,7.62));
  }
}
