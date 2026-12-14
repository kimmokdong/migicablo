import { type Animate, type Joint, type Sculpt, joint, crest, gem, ring, drum,
  tau, sin, cos, strike, brace, ease, gold, brass, ivory } from './calamitySculpt';

const red=0xbc2021, wine=0x590d22, flame=0xff6021;

// 폭주하는 태양. 어깨의 큰 날개와 바깥 깃, 목, 꼬리의 시차를 분리한다.
export function phoenix(root:Joint,m:Sculpt):Animate {
  const body=joint(root),head=joint(body,0,1.24,.52);
  const halo=joint(body,0,1.39,-.78);
  const disk=joint(halo);
  m.add(disk,drum(0x080314,0,0,0,1.75,.11,48,true),ring(-flame,0,0,.07,1.78,.084));
  m.add(halo,ring(-gold,0,0,0,1.91,.038),ring(brass,0,0,-.05,2.02,.054));
  for(let i=0;i<16;i++){
    const a=i*tau/16;
    m.add(halo,ring(-gold,0,0,.07,2.13,.034,.29,a),
      gem(-ivory,2.16*sin(a),2.16*cos(a),.08,.053,i%4?.12:.34,.07,-a));
  }

  m.add(body,crest(wine,[0,-1.87,0,.08],[0,-.5,0,1.14,.85],[0,.57,0,1.04,.76],[0,1.73,.36,.46]),
    gem(brass,0,-.42,.8,.78,1.31,.43),gem(gold,0,-.42,1,.59,1.03,.35),
    gem(-flame,0,-.42,1.19,.45,.83,.25),gem(-ivory,0,-.38,1.4,.18,.51,.09));
  m.add(head,gem(red,0,.2,0,.76,.92,.71),
    crest(gold,[0,.28,.67,.29],[0,.02,.97,.33],[0,-.22,1.18,.18],[0,-.56,1.14,0]),
    crest(ivory,[0,.15,1.02,.12],[0,-.11,1.25,.12],[0,-.53,1.14,0]),
    gem(-ivory,0,.84,.48,.12,.49,.14));
  for(let i=0;i<3;i++) m.add(body,gem(i===0?gold:brass,0,.61+i*.22,.87,.53,.39,.14));
  const wings:{wing:Joint;fan:Joint}[]=[],tails:Joint[]=[];
  for(const side of [-1,1]) {
    const chest=joint(body),mask=joint(head);
    chest.scale.x=mask.scale.x=side;
    m.add(mask,crest(wine,[.12,.08,.67,.11],[.51,.19,.5,.22],[.96,.47,.15,0]),
      gem(-ivory,.39,.15,.695,.21,.069,.06,.39),
      crest(gold,[.04,.26,.76,.1],[.57,.48,.61,.19],[1.06,.88,.22,0]),
      crest(brass,[.16,.45,.49,.19],[.51,1,.08,.21],[.82,1.59,-.38,0]),
      crest(-gold,[.14,.65,.56,.064],[.34,1.14,.23,.09],[.42,1.86,-.29,0]));
    for(let i=0;i<3;i++) m.add(chest,
      crest(i===0?gold:brass,[.18,-.12-i*.42,1.11,.085],[.93,.24-i*.4,.69,.23],[1.46,.87-i*.48,.29,0]),
      crest(i===0?ivory:gold,[.06,-.15-i*.42,1.19,.02],[.79,.18-i*.43,.92,.072],[1.27,.55-i*.42,.59,0]));
    m.add(chest,crest(brass,[.46,-1.02,0,.3],[.71,-1.57,.28,.2],[1.02,-1.83,.6,.23]));
    for(let j=0;j<3;j++) m.add(chest,
      crest(gold,[.83+.16*j,-1.7,.44,.112],[.86+.2*j,-1.96,.77,.106],[.77+.22*j,-2.24,.66,0]));
    const wing=joint(chest,.74,.31,-.15),fan=joint(wing,1.66,.49,0);
    wings.push({wing,fan});
    // 외측 깃의 끝은 위로 휘고 아래로 갈수록 짧아진다.
    for(let j=0;j<10;j++){
      const u=j/9, x=4.33-2.3*u*u, y=2.86-5.62*u, z=-.72+.32*u;
      const x0=-1.28+1.66*(1-u),y0=.25-.87*u;
      const xm=x*.64,ym=y*.57-.56,zm=z*.4;
      m.add(fan,
        crest(u>.6?wine:red,[x0,y0,0,.39],[xm-.18,ym-.24,zm,.59,.21],[x+.14,y-.39,z,0]),
        crest(u>.7?red:flame,[x0,y0,.12,.29],[xm,ym,zm+.11,.45,.21],[x,y,z,0]),
        crest(u>.63?-flame:-gold,[xm-.59,ym-.08,zm+.3,.036],[xm+.28,ym+.14,zm+.26,.12],[x,y,z+.05,0]),
        crest(-ivory,[x*.83,y*.79-.2,z+.32,.043],[x,y,z+.066,0]));
    }
    for(let j=0;j<7;j++){
      const u=j/6;
      m.add(wing,crest(j<3?flame:red,[.11,0,.22,.32],[1.45,.52-u*1.26,.49,.45],[3.94-u*1.55,1-u*3.51,.19,0]),
        crest(gold,[.47,.15,.58,.074],[1.41,.52-u*1.25,.77,.074],[3.74-u*1.46,.95-u*3.46,.31,0]));
    }
    m.add(wing,crest(brass,[-.21,.08,.35,.43],[1.51,.94,.26,.51],[2.64,1.63,.1,.31],[3.69,2.57,-.17,0]),
      crest(gold,[.02,.26,.74,.24],[1.47,1.22,.61,.23],[2.63,1.78,.39,.14],[3.69,2.57,-.15,0]),
      crest(-ivory,[.21,.21,.88,.04],[1.47,1.2,.83,.063],[2.7,1.82,.52,0]),
      gem(brass,1.44,.81,.82,.61,.5,.27,.4),gem(-gold,1.44,.81,1.05,.36,.26,.14,.4));
  }
  for(const i of [-2,-1,0,1,2]){
    const tail=joint(body,i*.25,-1,-.44);
    tails.push(tail);
    const y=-3.2+.61*Math.abs(i);
    m.add(tail,crest(i%2?red:flame,[0,0,0,.31],[i*.64,-1,.06,.48],[i*.51+.31,y*.79,.19,.26],[i*.89-.05,y,.3,0]),
      crest(-gold,[0,0,.31,.12],[i*.6,-1,.39,.11],[i*.51+.31,y*.79,.38,.083],[i*.89-.05,y,.32,0]));
  }

  // 측면에서도 두께가 보이는 흉곽과 겹깃. 등 쪽에도 어깨뼈에서 꼬리로 이어지는 금속 깃이 있다.
  m.add(body,gem(wine,0,.16,-.31,1.36,1.75,1.04),gem(brass,0,.05,-1.07,.67,1.16,.34));
  for(const side of [-1,1])for(let j=0;j<5;j++)m.add(body,
    crest(j%2?red:brass,[side*.43,1.14-j*.36,-.58,.38],[side*(1.56-j*.17),.63-j*.4,-.92,.32],[side*.29,-.06-j*.39,-1.36,0]));
  return ({pose,poseT:s,phase,strike:move},t,enter)=>{
    const flare=pose==='solarFlare', ray=pose==='prominenceBeam';
    const at=flare?1.48:pose==='coronaRing'?1.1:pose==='heatDome'?2.05:ray?1.25:pose==='dash'?1.05:1.2;
    const wind=move?0:brace(s,at),lash=move?0:strike(s,at,.8)*(flare?1:.65);
    const beam=ray?ease(s/1.25)*(1-ease((s-3.75)/.4)):0;
    const beat=sin(t*2.4);
    const dive=move?.id==='solarDive'?move:null;
    const fold=dive?dive.blend:0;
    const fly=dive?strike(s,dive.wind+.28,.66,.49):0;
    body.position.y=(.28*beat+.6*wind-.42*lash)*(1-fold);
    body.rotation.set(-.27+.11*lash+1.38*fly,.12*sin(t*1.8),.073*beat+.18*fly);
    head.rotation.set(.18*beat-.44*wind+.65*lash+.4*beam,.15*sin(t*2),0);
    disk.visible=phase===3;
    halo.rotation.z=t*.24;
    halo.scale.setScalar(1+.09*wind+.11*lash);
    for(const {wing,fan} of wings) {
      wing.rotation.z=.09*beat+.27*wind-.38*lash-.74*(1-enter);
      wing.rotation.y=.26+.29*cos(t*2.4)+.38*wind-.61*lash+fold*.53-fly*.75;
      fan.rotation.z=-.29*fold+.14*sin(t*2.4-.94)+.11*wind-.19*lash;
      fan.rotation.y=.18*sin(t*2.4-.61)-.29*lash;
    }
    tails.forEach((tail,i)=>{tail.rotation.z=.16*sin(t*2.3-i*.45);tail.rotation.x=.16*cos(t*3+i)-.28*wind;});
  };
}
