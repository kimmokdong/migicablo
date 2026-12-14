import { type Animate, type Joint, type Sculpt, reach, joint, box, crest, gem, drum, ring, sin, cos, PI, tau, strike, brace, ease,
  brass, gold, ivory, ink } from './calamitySculpt';

const steel=0x47546c, silver=0x97a5b5, iron=0x202638, copper=0x935025, heat=0xff651c, arc=0x34eeff;

// 하중을 받는 네 다리와 별개로 상체가 반동하고 흉갑의 양쪽 문이 열린다.
export function furnace(root:Joint,m:Sculpt):Animate {
  const trunk=joint(root),head=joint(trunk,0,1.37,.32),boiler=joint(trunk,0,-.25,1.16);
  m.add(trunk,box(iron,0,0,0,3.87,2.94,2.16),box(brass,0,-1.38,0,3.19,.45,1.74),
    box(steel,0,1.32,0,3.28,.46,1.73));
  m.add(head,drum(brass,0,0,0,.86,.37),box(steel,0,.69,0,1.72,1.16,1.39),
    box(iron,0,.53,.68,1.71,.59,.31),box(-arc,0,.59,.85,1.37,.123,.09),
    box(brass,0,.94,.69,1.9,.17,.59),box(gold,0,.86,.93,1.73,.054,.13),
    box(iron,0,1.31,0,1.28,.18,1.04),gem(gold,0,.34,.96,.23,.3,.12));
  m.add(boiler,gem(copper,0,0,0,1.28,1.65,.62),gem(gold,0,0,.19,1.12,1.59,.57),
    gem(ink,0,0,.38,1.02,1.42,.55),gem(-heat,0,0,.64,.78,1.23,.42),gem(-ivory,0,0,.94,.42,.84,.21));
  const legs:{hip:Joint;knee:Joint;side:number;fore:number}[]=[],shutters:Joint[]=[],cells:Joint[]=[];
  for(const side of [-1,1]){
    const chassis=joint(root),half=joint(trunk);
    chassis.scale.x=half.scale.x=side;
    const door=joint(half,.89,-.26,2.15);
    shutters.push(door);
    m.add(door,crest(steel,[.15,-1.29,0,.17,.28],[-.018,-.22,0,.64,.42],[.02,.72,0,.67,.4],[-.06,1.24,0,.28]),
      crest(brass,[-.07,-1.13,.17,.11],[-.62,-.19,.12,.13],[-.67,.75,.14,.13],[-.3,1.28,.17,.09]));
    for(let i=-1;i<=1;i++)m.add(door,box(-heat,.09,i*.29,.39,.59,.07,.075,.11));
    // 어깨 장갑과 환기구
    const shoulder=joint(half,2.19,.74,0);
    shoulder.rotation.z=-.19;
    m.add(shoulder,drum(iron,0,0,0,1.02,1.84,8,true),drum(brass,0,0,.89,.87,.24,8,true),
      drum(steel,0,0,1.03,.7,.14,8,true),drum(ink,0,0,1.14,.49,.14,8,true),
      drum(-1,0,0,1.23,.29,.07,6,true),box(steel,0,.72,0,2.15,.52,1.88),
      box(brass,0,.54,0,2.26,.19,2.06),box(silver,0,1.13,0,1.62,.12,1.48));
    for(let j=0;j<6;j++){
      const a=tau*j/6;
      m.add(shoulder,drum(gold,.59*sin(a),.59*cos(a),1.15,.081,.09,6,true));
    }
    const chimney=joint(half,1.42,1.03,-.92);
    chimney.rotation.z=-.21;
    m.add(chimney,drum(iron,0,.97,0,.51,2.44),drum(brass,0,2.02,0,.61,.26),
      drum(ink,0,2.19,0,.5,.14),drum(-heat,0,2.27,0,.36,.06));
    for(let j=-1;j<=1;j++){
      m.add(chimney,box(-heat,j*.23,1.39,.53-Math.abs(j)*.075,.087,.78,.08));
    }
    for(let j=0;j<2;j++){
      const cell=joint(half,2.67+j*1.42,2.71-j*.69,-1);
      cells.push(cell);
      const c=side===1?(j?0x98fe69:0x5edaff):(j?0xff9f23:0xba81ff);
      m.add(cell,drum(brass,0,0,0,.72,.51,6,true),drum(ink,0,0,.28,.57,.15,6,true),
        gem(-c,0,0,.43,.37,.48,.24),gem(-ivory,0,0,.61,.12,.25,.08));
    }
    m.add(chassis,box(iron,1.89,-.91,-.79,2.62,.71,.91));
    for(const fore of [-1,1]) {
      const hip=joint(chassis,fore===1?1.23:2.66,-1,fore*.79);
      hip.rotation.y=fore===1?-.83:.96;
      const knee=joint(hip,2.1,-.08,0);
      legs.push({hip,knee,fore,side});
      m.add(hip,box(iron,1.09,-.21,0,2.27,.63,1.02),box(steel,1.28,.16,0,1.98,.5,1.16,.25),
        box(brass,1.22,.38,0,1.74,.14,1.18,.25));
      m.add(knee,drum(brass,0,0,0,.73,1.31,8,true),drum(steel,0,0,.73,.52,.2,8,true),
        drum(gold,0,0,.87,.29,.14,8,true),box(iron,.42,-.98,0,.92,1.83,.97,.39),
        box(steel,.81,-.91,0,.58,1.56,1.13,.39),box(brass,.92,-1.57,0,1.31,.27,1.24,.19),
        box(iron,1.14,-1.98,0,1.52,.62,1.38),box(copper,1.34,-2.29,0,1.78,.23,1.52));
      for(const q of [-1,1])m.add(knee,box(steel,1.94,-2.08,q*.38,.94,.58,.57,-.2),
        box(-heat,2.39,-2.11,q*.38,.078,.14,.42));
    }
  }

  const ram=joint(root,-3.83,-.04,1.27),hammer=joint(ram);
  m.add(ram,
    drum(steel,0,.39,0,1.08,1.65,12),drum(brass,0,1.14,0,1.15,.28,12),
    drum(iron,0,1.39,0,.84,.23),drum(-heat,0,1.54,0,.56,.09),
    drum(gold,0,-.34,0,1.13,.14,12),drum(iron,0,-1,0,.66,1.45));
  for(let j=0;j<8;j++){
    const a=j*PI/4;
    m.add(ram,drum(silver,.77*sin(a),-1.12,.77*cos(a),.13,1.64,6),
      drum(-heat,1.06*sin(a),.4,1.06*cos(a),.072,.85,5));
    m.add(hammer,box(brass,1.05*sin(a),-1.65,1.05*cos(a),.37,.62,.37));
  }
  m.add(hammer,drum(steel,0,-1.73,0,1.16,1.05,12),drum(-heat,0,-2.15,0,1.21,.14,12),
    drum(iron,0,-2.49,0,1.31,.54,12),drum(brass,0,-2.79,0,1.34,.22,12));
  const claw=joint(root,3.77,-.06,1.14),tines:Joint[]=[];
  m.add(claw,
    drum(brass,0,0,0,.98,1.37,8,true),drum(steel,0,0,.71,.76,.24,8,true),
    ring(-arc,0,0,.84,.49,.083),gem(-arc,0,0,.86,.26,.35,.17));
  for(const side of [-1,1]){
    const tine=joint(claw,side*.43,-.34,0);
    tine.scale.x=side;
    tines.push(tine);
    m.add(tine,crest(steel,[0,0,0,.55,.64],[.65,-1,.23,.58,.52],[.49,-1.88,.62,.43,.33],[-.12,-2.68,1,0]),
      crest(gold,[.25,0,.39,.14],[.89,-1,.61,.13],[.77,-1.96,.81,.1],[.14,-2.45,1,0]),
      crest(-arc,[-.19,-.32,.49,.107],[.33,-1,.68,.102],[.25,-1.81,.88,.085],[-.13,-2.68,1.08,0]));
  }
  // 양쪽 어깨와 손목을 잇는 신축 실린더. 끝점은 공격에 쓰는 부위와 일치한다.
  const links=[ram,claw].map((hand,i)=>{
    const rod=joint(root,i?2.21:-2.21,.65,.12);
    m.add(rod,box(iron,0,0,.5,.8,.82,1),box(brass,0,0,.21,1,1.03,.13),
      box(steel,0,0,.68,.92,.9,.23),box(-heat,0,.46,.49,.22,.05,.26));
    return {hand,rod};
  });
  for(let i=-2;i<=2;i++)m.add(trunk,box(steel,.51*i,0,-1.12,.39,2.21,.34),
    box(-heat,.51*i,0,-1.32,.084,1.5,.07));
  return ({pose,poseT:s,phase,fightT,strike:motion},t,enter)=>{
    const slam=pose==='pistonSlam',lash=pose==='conduitLash',vent=pose==='overloadVent';
    const wind=slam?brace(s,1.67):0,hit=slam?strike(s,1.67,.62,.19):0;
    const recoil=vent?strike(s,1.45):0,cycle=pose==='elementCycle'?strike(s,1.1,1.54,.83):0;
    const sweep=lash?ease(s/1.25)*(1-ease((s-3.75)/.53)):0;
    const open=phase===3||motion?.exposed?1:Math.min(1,cycle+recoil+(vent?brace(s,1.45):0)+.15*(phase-1));
    const advance=!!motion && (slam||motion.id==='pincerSweep');
    const step=advance?s*13:fightT*3.5;
    const walk=advance?ease(s/.37)*(1-ease((s-1.1)/.23)):lash||vent?ease((s-(lash?3.75:1.65))/.3):1;
    trunk.rotation.set(-.24-.14*wind+.19*hit,.11*sin(t),-.05*sin(step)*walk-.11*wind+.12*hit);
    trunk.position.y=.12*cos(step)*walk+.24*wind-.32*hit-.28*recoil;
    head.rotation.y=.33*sin(t*1.45);
    boiler.scale.setScalar(1+.05*cos(t*5)+.17*open);
    for(const d of shutters) {d.position.x=.98+.56*open;d.rotation.y=-open*.52;}
    for(const {hip,knee,side,fore} of legs){
      const a=step*.5+side*fore*PI/2;
      const lift=Math.max(0,sin(a))*walk;
      hip.rotation.z=.18*lift;
      hip.rotation.y=(fore===1?-.83:.96)+.16*cos(a)*walk;
      knee.rotation.z=-.19*lift;
    }
    ram.position.set(-3.94-.28*wind+2.83*hit,-.02+wind*1.83-hit*.18,1.23+hit*.56);
    ram.rotation.z=-.19+.49*wind+.19*hit;
    hammer.position.y=.58*wind-.36*hit;
    claw.rotation.set(-.32-.54*sweep,.26*cos(s*2)*sweep,.31+.86*sweep-.36*hit);
    if(motion){
      const ground=root.position.y-3.49*root.scale.y;
      if(slam){
        ram.rotation.z*=1-motion.blend;
        hammer.position.y=0;
        reach(ram,motion.points[0],ground,motion.blend,2.9*root.scale.y);
      }else if(motion.id==='pincerSweep'){
        claw.rotation.set(-.63,-1.44*ease((s-1.4)/.72),.19);
        reach(claw,motion.points[0],ground,motion.blend,1.14);
      }
    }
    for(const {hand,rod} of links){
      const dx=hand.position.x-rod.position.x,dy=hand.position.y-rod.position.y,dz=hand.position.z-rod.position.z;
      rod.rotation.set(-Math.atan2(dy,Math.hypot(dx,dz)),Math.atan2(dx,dz),0,'YXZ');
      rod.scale.z=Math.hypot(dx,dy,dz);
    }
    for(const tine of tines)tine.rotation.z=.12+.23*sweep+.12*cos(t*2);
    cells.forEach((c,i)=>{
      c.position.y=2.77-.74*(i%2)+.17*cos(t*2+i)+.51*cycle-.95*(1-enter);
      c.rotation.set(-.52,.16*sin(t+i),.17*sin(t*1.74+i)+cycle*PI);
    });
  };
}
