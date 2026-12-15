// 월드 좌표를 기준으로 몸과 공격 부위를 함께 움직인다. 렌더러도 바로 이 좌표를 읽는다.
// 공격 전의 조준선과 공격 후의 잔광에는 피해 판정이 없다.
import { BALANCE } from '../data/balance';
import { Walk, walkAt } from '../world/types';
import type { SimCtx } from './ctx';
import { enemyColumns } from './director';
import { DK_BOSS, elIndex } from './hostile';
import { damagePlayer } from './player';
import { groundY } from './worldQuery';

const {sin,cos,hypot,PI}=Math;
const clamp=(u:number)=>Math.min(1,Math.max(0,u));
function ease(u:number){u=clamp(u);return u*u*(3-2*u);}

export interface StrikePoint {
  x:number; z:number; up:number; radius:number;
  prevX:number; prevZ:number;
}
export interface BossStrike {
  id:string; age:number; turn:number; wind:number; end:number;
  sx:number; sz:number; tx:number; tz:number; yaw:number;
  amount:number; dealt:boolean; active:boolean; exposed:boolean; impact:boolean;
  lift:number; blend:number; points:StrikePoint[];
}

export function beginStrike(ctx:SimCtx,i:number,round:number,mul:(v:number)=>number) {
  const b=ctx.boss,e=ctx.enemies,p=ctx.player;
  const sx=e.x[i],sz=e.z[i],yaw=Math.atan2(p.x-sx,p.z-sz);
  const alt=round%2!==0;
  const [id,wind,end,base,n]=
    b.type==='shatteredGuardian'?['crystalOrbit',1.26,4.25,24,3] as const:
    b.type==='rampantSun'?['solarDive',1.39,2.87,28,1] as const:
    (b.type==='dimensionalCollapse'||b.type==='echoCore')?['voidClasp',1.52,2.84,26,2] as const:
    alt?['pincerSweep',1.42,2.76,24,1] as const:['pistonSlam',1.67,3.12,32,1] as const;
  const s:BossStrike={id,age:0,wind,end,sx,sz,tx:p.x,tz:p.z,yaw,turn:alt?-1:1,amount:mul(base),
    active:false,dealt:false,exposed:false,impact:false,lift:0,blend:0,
    points:Array.from({length:n},()=>({x:sx,z:sz,up:0,prevX:sx,prevZ:sz,radius:0}))};
  b.pose=id;b.poseT=0;b.strike=s;
  b.patternT=Math.max(end+.33,Math.min(4.65,b.patternT));
  e.wantVx[i]=e.wantVz[i]=0;
  e.yaw[i]=yaw;
  ctx.events.push({t:'burst',kind:'riftSummon',x:sx,y:e.y[i]+1,z:sz,radius:1.6,elements:[b.element],power:.58,hostile:true});
  updateStrike(ctx,i,s);
}

export function updateStrike(ctx:SimCtx,i:number,s:BossStrike) {
  const b=ctx.boss,e=enemyColumns(ctx.enemies),p=ctx.player;
  const t=b.poseT,prev=s.age;
  s.age=t;
  if(t>=s.end){b.strike=null;e.attack[i]=0;return;}
  // 손을 드는 짧은 구간만 시선을 따라간 뒤 방향을 확정한다.
  if(t<.36) {
    s.tx=p.x;s.tz=p.z;
    s.yaw=Math.atan2(p.x-s.sx,p.z-s.sz);
  }
  const dx=sin(s.yaw),dz=cos(s.yaw),d=hypot(s.tx-s.sx,s.tz-s.sz);
  const u=t-s.wind;
  s.blend=ease(t/.55)*(1-ease(1+(t-s.end)/.48));
  s.active=false;
  e.yaw[i]=s.yaw;
  e.wantVx[i]=e.wantVz[i]=e.vx[i]=e.vz[i]=0;
  e.attack[i]=s.blend;
  const move=(x:number,z:number)=>{
    const k=Math.min(1,(b.radius-2.82)/Math.max(.001,hypot(x-b.coreX,z-b.coreZ)));
    x=b.coreX+(x-b.coreX)*k;z=b.coreZ+(z-b.coreZ)*k;
    if(walkAt(ctx.world,x,z)!==Walk.Open)return;
    e.x[i]=e.safeX[i]=x;e.z[i]=e.safeZ[i]=z;
    e.y[i]=groundY(ctx,x,z)+e.hoverY[i];
  };
  const point=(index:number,x:number,z:number,up:number,r:number)=>{
    const a=s.points[index];
    a.prevX=a.x;a.prevZ=a.z;a.x=x;a.z=z;a.up=up;a.radius=r;
  };
  switch(s.id){
    case 'crystalOrbit': {
      // 세 수정이 서로 120도 간격을 유지한다. 회전 도중 궤도가 벌어졌다가 접힌다.
      const sweep=clamp(u/2.35);
      const r=2.4+ease(t/1.2)*(1-ease((u-2.3)/.62))*(Math.min(12,Math.max(5.2,d))-2.4+sin(sweep*PI)*2.2);
      for(let j=0;j<3;j++){
        const a=s.yaw+j*PI*2/3+s.turn*(-.85+4.65*sweep);
        point(j,s.sx+sin(a)*r,s.sz+cos(a)*r,1.02+.31*cos(t*4+j),1.17);
      }
      s.active=u>=0 && u<2.36;
      break;
    }
    case 'solarDive': {
      // 급강하 직후 양쪽 날개에서 여섯 깃이 실제로 날아간다. 대시 후 바로 멈추지 않게 한다.
      if(u>=.47 && prev<s.wind+.47){
        for(const side of [-1,1])for(const bend of [-.58,0,.58]){
          const a=s.yaw+side*PI/2+bend,vx=sin(a),vz=cos(a);
          const feather=ctx.fx.spawn(0,{kind:'enemyBolt',x:e.x[i]+vx*1.24,y:e.y[i],z:e.z[i]+vz*1.24,
            dx:vx,dz:vz,vx:vx*11,vz:vz*11,radius:.63,life:1.46,phase:0,power:1,hostile:true,
            owner:e.id[i],ownerId:'shatteredGuardian',dmg:s.amount*.68});
          if(feather){feather.elements=['fire'];feather.n[5]=DK_BOSS;feather.n[10]=elIndex('fire');feather.data[12]=8;}
        }
      }
      // 상공에서 땅을 스치며 활공. 지나간 자리와 도착지는 안전하다.
      const slide=ease(u/.74),reach=d+5.6;
      s.lift=3.1*ease(t/.88)-5.04*ease((u+.3)/.39)+1.94*ease((u-.66)/.59);
      move(s.sx+dx*slide*reach,s.sz+dz*slide*reach);
      point(0,e.x[i]+dx*1.48,e.z[i]+dz*1.48,.8,2.04);
      s.active=u>=.04&&u<.75;
      break;
    }
    case 'voidClasp': {
      // 두 손 사이의 빈 공간은 마지막 순간까지 안전하다. 목표 양옆에서 안으로 쓸어 잡는다.
      // 횡이동은 양손으로 막고 앞뒤로 달아나는 플레이어는 약하게 빨아들인다. 대시는 흡인을 무시한다.
      if(u>-.85 && u<.24 && !p.dashing){
        const along=(p.x-s.tx)*dx+(p.z-s.tz)*dz;
        const pull=Math.max(-3.5,Math.min(3.5,along*2.9));
        p.pushT=ctx.dt;p.pushVx=-dx*pull;p.pushVz=-dz*pull;
      }
      const reach=ease(t/1.05),close=ease(u/.48);
      const width=3.85+reach*3.15-close*6.09;
      for(let j=0;j<2;j++){
        const off=width*(j?1:-1);
        point(j,s.sx+dx*d*reach+dz*off,s.sz+dz*d*reach-dx*off,3.15-1.91*reach+.4*close,1.34);
      }
      s.active=u>=0&&u<.51;
      break;
    }
    case 'pistonSlam': {
      // 몸통은 목표 앞에 버티고, 뻗어 나간 피스톤의 밑면만 접촉 판정을 갖는다.
      const stride=ease((t-.37)/.95),extend=ease((t-.52)/.93);
      const l=Math.max(0,d-4.08)*stride;
      move(s.sx+dx*l+dz*1.6*stride,s.sz+dz*l-dx*1.6*stride);
      const x=e.x[i]-3.8*dz+dx,z=e.z[i]+3.8*dx+dz;
      point(0,x+(s.tx-x)*extend,z+(s.tz-z)*extend,
        .62+4.42*ease(t/.89)-5.04*ease((u+.23)/.23),1.72);
      s.active=u>=0&&prev<s.wind;
      s.exposed=u>=0&&u<1.24;
      break;
    }
    case 'pincerSweep': {
      const l=Math.max(0,d-5.52)*ease((t-.35)/.84);
      move(s.sx+dx*l,s.sz+dz*l);
      const a=s.yaw+1.23-2.46*ease(u/.72);
      const r=3.65+ease(t/.9)*Math.max(0,Math.min(4.2,d-l-3.65));
      point(0,e.x[i]+sin(a)*r,e.z[i]+cos(a)*r,1.56+.43*cos(t*7),1.43);
      s.active=u>=0&&u<.73;
      break;
    }
  }
  const impact=s.id==='voidClasp'?.43:s.id==='solarDive'?.34:0;
  if(!s.impact && u>=impact) {
    s.impact=true;
    for(const a of s.points)ctx.events.push({t:'burst',kind:'fragmentImpact',x:a.x,y:groundY(ctx,a.x,a.z)+.24,z:a.z,
      radius:a.radius,elements:[b.element],power:.94,hostile:true});
  }
  if(!s.active||s.dealt)return;
  for(const a of s.points){
    // 60 Hz의 두 위치 사이를 쓸어 빠른 활공도 누락하지 않는다.
    const vx=a.x-a.prevX,vz=a.z-a.prevZ;
    const k=clamp(((p.x-a.prevX)*vx+(p.z-a.prevZ)*vz)/Math.max(.00001,vx*vx+vz*vz));
    const x=a.prevX+vx*k,z=a.prevZ+vz*k;
    if(hypot(p.x-x,p.z-z)>a.radius+BALANCE.playerRadius)continue;
    if(damagePlayer(ctx,s.amount,b.element,x,z,'boss',e.id[i],'shatteredGuardian',s.id)){
      s.dealt=true;break;
    }
  }
}
