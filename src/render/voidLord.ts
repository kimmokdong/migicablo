import { type Animate, type Joint, type Sculpt, reach, joint, crest, gem, drum,
  sin, cos, strike, brace, ease, ink } from './calamitySculpt';

const amethyst=0x6938a1, granite=0x473562, violet=0xb35cff, lilac=0xcf9bfc, mint=0x63ffed, deep=0x2b104f;

function eye(g:Joint,m:Sculpt) {
  m.add(g,gem(ink,0,0,0,.44,1.18,.22),gem(-mint,0,0,.17,.33,1.04,.18),
    gem(-0xcefff7,0,0,.27,.19,.83,.12),gem(ink,0,0,.37,.103,.74,.09));
}

// 손목에서 각 손가락의 첫 마디와 갈고리 끝까지 서로 다른 축으로 접힌다.
function hand(g:Joint,m:Sculpt) {
  const palm=joint(g);
  m.add(palm,drum(granite,0,0,0,1.11,.67,7,true),
    gem(0x74618c,0,.02,.34,.98,1.04,.22),gem(-mint,0,.03,.52,.53,.7,.11),
    gem(ink,0,.03,.59,.42,.58,.09),gem(-mint,0,.03,.68,.19,.26,.06),
    crest(deep,[0,-.1,-.4,.98],[.5,-1.26,-.84,.75],[1,-2.11,-1.6,0]));
  const digits:{finger:Joint;tip:Joint;dx:number;thumb:boolean}[]=[];
  for(let i=0;i<5;i++){
    const thumb=i===0,dx=thumb?-1:(i-2.5)*.56,dy=thumb?-.17:.83-.13*Math.abs(dx);
    const finger=joint(palm,dx,dy,.11);
    const h=thumb?.72:1.08-Math.abs(i-2)*.14;
    m.add(finger,drum(-mint,0,.02,0,.218,.18,7),
      drum(granite,0,h*.5,0,.274,h*.81,6),gem(0x86649c,0,h*.52,.225,.19,h*.46,.09),
      drum(-mint,0,h,0,.186,.16,6));
    const tip=joint(finger,0,h,0);
    m.add(tip,crest(granite,[0,.07,0,.23,.24],[0,.52,.07,.27,.24],[0,.88,.23,.17],[0,1.08,.62,0]),
      crest(lilac,[-.14,.11,.12,.046],[-.14,.56,.23,.069],[0,1.08,.62,0]));
    digits.push({finger,tip,dx,thumb});
  }
  return (t:number,spread:number,curl:number)=>{
    for(const {finger,tip,dx,thumb} of digits){
      finger.rotation.z=thumb?1.14-.52*curl:-dx*(.57+.26*spread-.34*curl);
      finger.rotation.x=.12+.14*sin(t*2+dx)+curl*1.19-.21*spread;
      tip.rotation.x=.32+curl*1.29+.15*cos(t*3-dx);
      tip.rotation.z=.14*dx;
    }
  };
}

export function voidLord(root:Joint,m:Sculpt):Animate {
  const hood=joint(root),pupil=joint(hood,0,0,1.01);
  const veil=joint(hood,0,0,-.58),extras=joint(hood);
  eye(pupil,m);
  m.add(hood,gem(ink,0,0,0,2.07,2.72,1.07),
    gem(lilac,0,2.04,.87,.53,1.11,.32),gem(deep,0,2.05,1.13,.32,.72,.17),
    gem(-violet,0,2.06,1.24,.13,.39,.15));
  const hands:{wrist:Joint;side:number;move:ReturnType<typeof hand>}[]=[];
  const debris:{piece:Joint;i:number;side:number}[]=[];
  for(const side of [-1,1]) {
    const half=joint(hood);
    half.scale.x=side;
    m.add(half,crest(deep,[0,1.97,.37,.33],[1.14,.93,.58,.48],[1.48,-.4,.72,.51],[.16,-2.33,.83,0]),
      crest(amethyst,[0,1.89,.64,.29],[.86,1.12,.84,.33],[1.32,.28,1,.27],[2.35,-.48,.71,0]),
      crest(0x964bcf,[0,1.86,1,.1],[.91,1.11,1.13,.13],[1.35,.41,1.28,.09],[2.02,.07,1,0]),
      crest(amethyst,[1.7,.26,.52,.31],[1.09,-.95,.89,.38],[.32,-1.8,1,.26],[.13,-3.18,.56,0]),
      crest(violet,[1.4,-.71,1.14,.064],[.56,-1.48,1.29,.13],[.27,-2.56,.93,0]));
    for(let j=0;j<2;j++){
      const horn=joint(half,j*.66,-.65*j,-j*.35);
      horn.scale.setScalar(1-.14*j);
      m.add(horn,crest(granite,[.55,1.37,.51,.25],[1.28,1.98,.23,.39],[1.49,2.8,.18,.31],[.85+j*.58,3.94,.09,0]),
        crest(lilac,[.52,1.51,.72,.065],[1.1,2.05,.57,.098],[1.34,2.81,.44,.099],[.85+j*.58,3.94,.12,0]));
    }
    for(let j=0;j<4;j++){
      const x=.4+j*.65,y=-3.5+j*.55;
      m.add(half,crest(j%2?deep:amethyst,[.8,.34,-.11,.53],[x+.34,-.93,.03,.58],[x-.36,y+.64,.21,.32],[x+.31,y,.37,0]));
    }
    for(let i=0;i<9;i++){
      const x=side*(.18+i*.42),y=4.19-.19*i-.033*i*i+.27*sin(i*5+side);
      m.add(veil,crest(ink,[x*.39,-1.75,0,.18],[x*.93,y-1.12,0,.75],[x,y,0,0]),
        crest(-violet,[x*.82+.43*side,y-1.48,0,.032],[x+.08*side,y-.66,.08,.095],[x,y,.08,0]));
    }
    for(let i=0;i<2;i++){
      const third=joint(extras,side*(2.06+i*.96),1.39-i*.73,.56);
      third.rotation.z=-side*.75;
      third.scale.setScalar(.56-i*.11);
      eye(third,m);
    }
    const wrist=joint(half);
    hands.push({wrist,side,move:hand(wrist,m)});
    // 작은 파편 세 개가 한 궤도를 공유한다. 손가락 관절은 독립적으로 움직인다.
    for(let i=0;i<9;i+=3){
      const piece=joint(half);
      for(let j=0;j<3;j++){
        const r=.08+((i+j)%4)*.053;
        m.add(piece,gem(j===0?amethyst:granite,j*.27,-j*.43,sin(i+j)*.37,r,r*1.7,r,i+j));
      }
      debris.push({piece,i,side});
    }
  }

  const back=joint(hood,0,0,-1.03);
  back.rotation.y=3.14159;
  eye(back,m);
  m.add(back,gem(deep,0,0,-.47,1.99,2.8,.55));
  return ({pose,poseT:s,phase,strike:motion},t,enter)=>{
    const tear=pose==='riftTear', pull=pose==='eventHorizon'||pose==='pull', blink=pose==='phaseBlink'||pose==='blink';
    const at=tear?1.25:pull?1.85:blink?1.35:1.28;
    const wind=brace(s,at),clap=strike(s,at,.78);
    const vanish=blink?strike(s,1.32,.43,.33):0;
    const grip=pull?ease(s/.77)*(1-ease((s-at)/.35)):0;
    const grasp=motion?.id==='voidClasp'?motion:null;
    hood.rotation.set(-.31,.11*sin(t*1.2),.03*cos(t*2));
    hood.position.y=.19*cos(t*2.14)+.52*wind-.55*clap;
    hood.scale.set(1-.77*vanish,1+.15*vanish,1);
    veil.scale.x=1+.05*sin(t*2.7)+.14*wind;
    pupil.scale.x=1+wind*.64+grip*.33;
    pupil.position.x=.13*sin(t*1.5);
    extras.visible=phase===3;
    for(const {wrist,side,move} of hands){
      const hit=pose==='mirrorRift'?strike(s,side<0?1.28:1.8):clap;
      const curl=.21+.19*sin(t*2+side*1.5)+.62*hit+.51*grip;
      wrist.position.set(3.83+.68*wind-(tear?2.37:1.12)*hit-grip,
        -.91+side*.46*cos(t*1.75)+.53*wind-(tear?1.08:.55)*hit-(1-enter)*1.7,1.42+.76*hit+.56*grip);
      wrist.rotation.set(.17+.14*sin(t*2+side),-.31-.45*hit-.36*grip,-.44+.37*hit+.18*sin(t+side));
      if(grasp){
        const point=grasp.points[side<0?0:1];
        reach(wrist,point,root.position.y-3.62*root.scale.y,grasp.blend);
        wrist.rotation.y-=grasp.blend*1.12;
        wrist.rotation.x+=grasp.blend*.38;
        wrist.scale.setScalar(1+.23*grasp.blend);
      }else wrist.scale.setScalar(1);
      move(t+side,grasp?grasp.blend:wind,grasp?ease((s-grasp.wind)/.38)*.75:curl);
    }
    for(const {piece,i,side} of debris){
      const a=t*(.46+i*.027)+i*2.4+side;
      piece.position.set((2.47+i*.41)*(1-.5*grip)+.41*sin(a),2.44*cos(a),1.8*sin(a));
      piece.rotation.set(a,t+i,t*.57+i);
    }
  };
}
