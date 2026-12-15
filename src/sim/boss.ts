import { CORE_PATTERNS } from '../data/echoes';
import { beginStrike, updateStrike, type BossStrike } from './bossStrike';
import { ARENA_RADII, retractsInArena } from '../world/types';
import { createFlow } from './flowfield';
// [W2] Calamity v1: shatteredGuardian (부서진 세계의 수호자), 3 phases, telegraphed patterns, runEnd.
//
// Spawned at the core POI (spawnEnemyOfType, elite 3, EF.Boss). HP = def.hp (= 60 × a 30-hp elite ×4) × the normal
// spawn scaling evaluated at max(time, 20:00) × (1 + CALAMITY.wardHp × unremoved wards). Phases by hp fraction:
// 1 (100–66%), 2 (66–33%), 3 (33–0%) → `boss {stage:'phase'}`. Patterns (all telegraphed, see hostile.ts):
//   sweep     telegraphCone (length 28, data[0] = half-angle, data[1] = sweep sign) → sweepBeam rotating over 2.5 s
//   ring      telegraphRing (radius = max ring radius, data gaps) → ringShock expanding 0 → radius, width 1.5, 2–3 gaps
//   fragments 8–16 telegraphCircle (r 2.5, 1.2 s) → fragmentFall impacts
//   summon    telegraphCircle (r 7) → summons a calamity.summons family pack (EF.Summoned | EF.NoXp)
// Pattern interval per phase CALAMITY.interval; phase 3 fires two patterns at once. The boss hovers slowly toward the
// player but is leashed to CALAMITY.leash m around the core. Status diminishing returns on the boss are applied by W3's
// statuses (reads EF.Boss and EnemyRt.statusDR). Defeat → `boss {stage:'defeated'}`, victory, `runEnd {victory:true}`.

import { CALAMITY, DIRECTOR as D } from '../data/director';
import { ENEMY_INDEX } from '../data/enemies';
import type { SimCtx } from './ctx';
import { groundY } from './worldQuery';
import { EnemyState } from './api';
import { bossInstability, enemyColumns, pickEnemyType, spawnEnemyNear, spawnEnemyOfType } from './director';
import { DYING_TIME, EF, resolveEnemy } from './enemyStore';
import { clearHostileFx, DK_BOSS, FU_FRAGMENT, FU_RING, FU_SWEEP, spawnTelegraph } from './hostile';

import { CALAMITIES, CALAMITY_PRESSURE, PATTERN_KEYS, type BossWard } from '../data/calamities';
import type { ElementId } from '../data/elements';

export interface BossRt {
  type:string; element:ElementId; rotor:number;
  wards:BossWard[]; wardKeys:Set<string>; shieldAt:number; healAt:number; crownAt:number; reflectAt:number; reflectPending:boolean;
  active: boolean;
  fightT: number;                      // seconds of pattern time elapsed (enrage clock)
  enraged: boolean;
  pending: boolean;                    // startBoss requested but the spawn failed (retried each step)
  defeated: boolean;
  enemyId: number; hint: number;
  phase: number;
  coreX: number; coreZ: number; radius: number;
  motion: 'dash' | 'blink' | 'pull' | ''; motionT: number; mx: number; mz: number; action: number;
  strike:BossStrike|null;
  drill:boolean; // F2에서 보스 고유기만 반복할 때 사용
  pose: string; poseT: number;    // 판정과 같은 시뮬레이션 시계로 관절 동작을 재생한다.
  introT: number; patternT: number; cycle: number;
  summonT: number; summonX: number; summonZ: number; summonN: number;
  dmgMul: number;
  order: string[];                     // pattern cycle (world.calamity.patterns first)
}

/** Worldgen pattern ids → boss pattern ids. */
const PATTERN_ALIAS: Record<string, string> = {
  sweepBeam: 'sweep', ringShock: 'ring', fragmentRain: 'fragments', summonWave: 'summon',
};

export function createBoss(ctx: SimCtx): BossRt {
  const cal=ctx.world.calamity;
  const type=cal?.type || 'shatteredGuardian';
  const known=type==='echoCore' ? CORE_PATTERNS : CALAMITIES[type]?.patterns ?? CALAMITY.patterns;
  const order: string[] = [];
  for (const raw of ctx.world.calamity?.patterns ?? []) {
    const pat = PATTERN_ALIAS[raw] ?? raw;
    if (known.includes(pat) && !order.includes(pat)) order.push(pat);
  }
  for (const pat of known) if (!order.includes(pat)) order.push(pat);
  return {
    type, element:cal?.aspect ?? 'earth', rotor:0, wards:(cal?.wards ?? []).slice(0,CALAMITY.wardSlots).map(key=>({key})),
    wardKeys:new Set(), shieldAt:0, healAt:6, crownAt:8, reflectAt:0, reflectPending:false,
    active: false, fightT: 0, enraged: false, pending: false, defeated: false, enemyId: 0, hint: -1, phase: 1, coreX: 0, coreZ: 0,
    radius: ARENA_RADII[0], strike:null, drill:false, motion: '', motionT: 0, mx: 0, mz: 0, action: 0,
    pose: '', poseT: 0, introT: 0, patternT: 0, cycle: 0, summonT: 0, summonX: 0, summonZ: 0, summonN: 0, dmgMul: 1, order,
  };
}

/** `at` (playtest panel only, sim.dev.triggerBoss(x, z)): fight centre instead of the core. */
export function startBoss(ctx: SimCtx, at?: { x: number; z: number }, preview?:string): void {
  const b = ctx.boss;
  if (b.active || b.defeated || ctx.progress.bossDefeated) return;
  const core = ctx.pois.coreIdx >= 0 ? ctx.world.pois[ctx.pois.coreIdx] : undefined;
  b.coreX = at ? at.x : core ? core.x : ctx.player.x + Math.sin(ctx.player.yaw) * 10;
  b.coreZ = at ? at.z : core ? core.z : ctx.player.z + Math.cos(ctx.player.yaw) * 10;
  const i = spawnEnemyOfType(ctx, ENEMY_INDEX.shatteredGuardian, b.coreX, b.coreZ, { elite: 3, flags: EF.Boss });
  if (i < 0) { b.pending = true; return; }
  b.pending = false;
  const e = enemyColumns(ctx.enemies), p = ctx.progress, cal = ctx.world.calamity;
  const selected=preview && at && CALAMITIES[preview] ? preview : '';
  if(selected) {
    b.type=selected;
    b.order=[...CALAMITIES[selected].patterns];
  }
  const wards=b.wards.length;
  b.wardKeys=new Set(b.wards.map(w=>w.key));
  b.shieldAt=0; b.healAt=6; b.crownAt=8; b.reflectAt=0; b.reflectPending=false; b.element=selected?CALAMITIES[selected].aspects[0]:cal.aspect; b.rotor=0;
  // 끌어당긴 직후 반복되는 몸통 접촉은 기술 회피에 비해 부담이 크다.
  const pressure=CALAMITY_PRESSURE[b.type] ?? CALAMITY_PRESSURE.shatteredGuardian;
  e.contactDmg[i]*=pressure.touch;
  b.radius=ARENA_RADII[0]; b.strike=null; b.drill=false; b.action = 0; b.motion = ''; b.motionT = 0;
  if (!at) {
    // 진입 시 기존 적과 적대적 장판을 퇴장시킨다. 처치·보상·사망 효과는 발생하지 않는다.
    clearHostileFx(ctx);
    const hidden = ctx.world.props.filter(q => retractsInArena(q, core));
    if (hidden.length) {
      const colliders = ctx.world.colliders.filter(c => !hidden.some(q => q.x === c.x && q.z === c.z));
      ctx.world = { ...ctx.world, colliders };
      ctx.flow = createFlow(ctx);
    }
    for (let j = 0; j < e.count; j++) if (j !== i) {
      e.state[j] = EnemyState.Dying; e.stateTime[j] = DYING_TIME; e.deathElement[j] = 255; e.flags[j] |= EF.NoXp;
    }
  }
  e.maxHp[i] *= (1 + CALAMITY.wardHp * wards) * (D.difficulties[ctx.cfg.difficulty].bossHp ?? 1) * CALAMITY.hpMul;
  e.hp[i] = e.lastHp[i] = e.maxHp[i];
  b.active = true; b.enemyId = e.id[i]; b.hint = i; b.phase = 1; b.cycle = 0;
  b.pose=''; b.poseT=0;
  b.introT = CALAMITY.intro; b.patternT = .82; b.summonT = 0;
  b.dmgMul = pressure.skill * D.difficulties[ctx.cfg.difficulty].damage * (1 + bossInstability(p) * CALAMITY.instabilityDamage);
  p.bossActive = true;
  ctx.stats.timeline.push({ time: ctx.time, type: 'boss', id: b.type });
  ctx.events.push({ t: 'boss', stage: 'intro', phase: 1 });
  ctx.events.push({ t: 'announce', key: 'announce.bossIntro', params: { calamity: b.type, aspect: b.element, wards } });
}

export function updateBoss(ctx: SimCtx): void {
  const b = ctx.boss;
  if (b.pending && !b.active) startBoss(ctx);
  if (!b.active) return;
  const e = enemyColumns(ctx.enemies), dt = ctx.dt;
  const i = resolveEnemy(e, b.enemyId, b.hint);
  if (i < 0) { defeat(ctx); return; }
  if (e.state[i]===EnemyState.Dying) {b.strike=null;return;}
  b.hint = i;
  b.poseT += dt;

  // phases
  const frac = e.hp[i] / Math.max(1, e.maxHp[i]);
  const want = frac <= CALAMITY.phaseThreeAt ? 3 : frac <= CALAMITY.phaseTwoAt ? 2 : 1;
  if (want > b.phase) {
    b.phase = want;
    if(!b.strike) b.patternT = Math.min(b.patternT, 1.5);
    ctx.events.push({ t: 'boss', stage: 'phase', phase: want });
    ctx.events.push({ t: 'announce', key: 'announce.bossPhase', params: { n: want } });
  }

  b.radius = Math.max(ARENA_RADII[b.phase-1], b.radius - dt * 0.48);
  // movement: hover toward the player, leashed to the core
  if (e.state[i] === EnemyState.Alive) {
    let tx = ctx.player.x, tz = ctx.player.z;
    const cx = tx - b.coreX, cz = tz - b.coreZ, cd = Math.sqrt(cx * cx + cz * cz);
    if (cd > CALAMITY.leash) { tx = b.coreX + cx / cd * CALAMITY.leash; tz = b.coreZ + cz / cd * CALAMITY.leash; }
    const mx = tx - e.x[i], mz = tz - e.z[i], md = Math.sqrt(mx * mx + mz * mz);
    // 날갯짓·강타·광선의 발사점이 예고 도중 미끄러지지 않게 고정한다.
    const braced = (b.pose==='solarFlare' || b.pose==='overloadVent') && b.poseT<1.65 ||
      (b.pose==='prominenceBeam'||b.pose==='conduitLash') && b.poseT<CALAMITY.sweepWarn+CALAMITY.sweepLife;
    const sp = b.introT > 0 || braced || b.motion || md < 0.5 ? 0 : CALAMITY.moveSpeed * (1 + 0.18 * (b.phase - 1));
    // 재앙마다 거리를 좁히는 방법을 다르게 한다. 공격의 경고 위치는 이동과 무관하게 고정한다.
    let vx=md>1e-4 ? mx/md : 0, vz=md>1e-4 ? mz/md : 0;
    if (b.type==='rampantSun' || b.type==='dimensionalCollapse' || b.type==='echoCore') {
      const sun=b.type==='rampantSun';
      const aim=Math.max(-.88, Math.min(.88, (md-(sun?6:4))*.37));
      const orbit=(sun?.64:.72)*(sun?1:Math.cos(b.fightT*.85));
      const u=vx;
      vx=u*aim-vz*orbit; vz=vz*aim+u*orbit;
    } else if (b.type==='elementalEngine') {
      const stride=Math.sin(b.fightT*3.5)>.18 ? 1.42 : .12;
      vx*=stride; vz*=stride;
    }
    const rx=e.x[i]-b.coreX,rz=e.z[i]-b.coreZ;
    if(Math.hypot(rx,rz)>CALAMITY.leash && vx*rx+vz*rz>0) {vx=-rx/CALAMITY.leash;vz=-rz/CALAMITY.leash;}
    e.wantVx[i]=vx*sp; e.wantVz[i]=vz*sp;
    const px = ctx.player.x - e.x[i], pz = ctx.player.z - e.z[i];
    if (px*px+pz*pz>1e-6 && !braced) {
      const turn=Math.atan2(px,pz)-e.yaw[i],limit=dt*(b.type==='elementalEngine'?3.6:6);
      e.yaw[i]+=Math.max(-limit,Math.min(limit,Math.atan2(Math.sin(turn),Math.cos(turn))));
    }
  }
  if (b.introT > 0) { if(!b.drill&&b.wardKeys.has('aegisShell')&&b.shieldAt===0) wardTick(ctx,i); b.introT -= dt; return; }

  b.fightT += dt;
  if(!b.drill) wardTick(ctx,i);
  if (b.motion) resolveMotion(ctx, i);

  // delayed summon
  if (b.summonT > 0) {
    b.summonT -= dt;
    if (b.summonT <= 0) summonPack(ctx);
  }

  if(b.strike){
    updateStrike(ctx,i,b.strike);
    b.patternT=Math.max(.28,b.patternT-dt);
    return;
  }
  b.patternT -= dt;
  e.attack[i] = b.patternT < 1 ? Math.max(0, 1 - b.patternT) : 0;
  if (b.patternT > 0) return;
  // Enrage (anti-stalemate): after CALAMITY.enrageAfter seconds of fight, patterns come faster and hit harder,
  // growing every minute, and phase 3's double pattern is used regardless of phase.

  const enrage = Math.max(0, b.fightT - enrageAt(ctx)) / 60;
  if (enrage > 0 && !b.enraged) { b.enraged = true; ctx.events.push({ t: 'announce', key: 'announce.bossEnrage' }); }
  b.patternT = (b.wardKeys.has('hasteSigil') ? .85 : 1) * CALAMITY.interval[b.phase - 1] * (D.difficulties[ctx.cfg.difficulty].bossInterval ?? 1) / (1 + CALAMITY.enrageSpeed * enrage);
  // 첫 동작과 이후 매 세 번째 차례를 고유기에 할당한다. 나머지 두 칸은 월드별 마법 순서.
  const round=b.action;
  b.action+=b.drill?3:1;
  if(round%3===0){
    beginStrike(ctx,i,round/3,v=>dmg(ctx,v));
    return;
  }
  const count = b.phase >= 3 || enrage > 0 ? 2 : 1;
  let pat=b.order[b.cycle++ % b.order.length];
  if(pat==='pistonSlam' && b.order.length>1)pat=b.order[b.cycle++ % b.order.length];
  if(pat==='pistonSlam') { beginStrike(ctx,i,0,v=>dmg(ctx,v));return; }
  b.pose=pat; b.poseT=0;
  if(!signature(ctx,i,pat)) runPattern(ctx,i,pat);
  // 3단계에는 주 공격 뒤에 한 번만 잔상을 둬 두 안전지대가 상충하지 않게 한다.
  if (count===2 && !b.motion && pat!=='heatDome' && pat!=='prominenceBeam' && pat!=='conduitLash') {
    const f=spawnTelegraph(ctx,{kind:'telegraphCircle',x:ctx.player.x,z:ctx.player.z,radius:2.25,warn:2.6,
      dmg:dmg(ctx,14),dmgKind:DK_BOSS,ownerId:'shatteredGuardian'});
    if(f)f.data[12]=7;
  }
}

function dmg(ctx: SimCtx, base: number): number {
  const b = ctx.boss;
  const enrage = Math.max(0, b.fightT - enrageAt(ctx)) / 60;
  return base * b.dmgMul * (CALAMITY.phaseDamage[b.phase - 1] ?? 1) * (1 + CALAMITY.phaseDamageGrowth * (b.phase - 1)) * (1 + CALAMITY.enrageDamage * enrage);
}


// 체력과 별개로 각 봉인이 담당하는 능력을 갱신한다. 반격은 피격 프레임 뒤에 한 번만 예고한다.
function wardTick(ctx:SimCtx,i:number) {
  const b=ctx.boss,e=enemyColumns(ctx.enemies),p=ctx.player;
  if (e.state[i]!==EnemyState.Alive) return;
  if (b.wardKeys.has('aegisShell') && b.fightT >= b.shieldAt && b.shieldAt <= 90) {
    e.shield[i]=e.maxHp[i]*.05;
    if(e.shieldMax) e.shieldMax[i]=e.shield[i];
    b.shieldAt+=18;
  }
  if (b.wardKeys.has('regenCore') && b.fightT>=b.healAt && b.healAt<=72) {
    b.healAt+=6;
    e.hp[i]=Math.min(e.maxHp[i],e.hp[i]+e.maxHp[i]*.006);
    ctx.events.push({t:'burst',kind:'wardMend',x:e.x[i],y:e.y[i]+1,z:e.z[i],radius:3,elements:['light'],power:1});
  }
  if(b.wardKeys.has('broodCrown') && b.fightT>=b.crownAt && b.summonT<=0) {
    b.crownAt=b.fightT+14;
    b.summonX=b.coreX; b.summonZ=b.coreZ; b.summonN=2; b.summonT=1.25;
    const portal=spawnTelegraph(ctx,{kind:'telegraphCircle',x:b.coreX,z:b.coreZ,radius:CALAMITY.summonRadius,warn:1.25,ownerId:'shatteredGuardian'});
    if(portal)portal.data[12]=5;
  }
  if (b.reflectPending) {
    b.reflectPending=false;
    const a=Math.atan2(p.x-e.x[i],p.z-e.z[i]);
    const f=spawnTelegraph(ctx,{kind:'telegraphLine',x:e.x[i],z:e.z[i],dx:Math.sin(a),dz:Math.cos(a),length:25,radius:.75,
      warn:1.22,ownerId:'shatteredGuardian',dmgKind:DK_BOSS,dmg:dmg(ctx,14)});
    if(f)f.data[12]=6;
  }
}

// data[13]은 HUD와 연출에 전달하는 기술 번호. 위험 범위는 hostile.ts의 실제 공격 도형 한 개로 관리한다.
function signature(ctx: SimCtx, i: number, pat: string): boolean {
  const tag = PATTERN_KEYS.indexOf(pat) + 1;
  if (!tag) return false;
  const b = ctx.boss, e = ctx.enemies, p = ctx.player;
  const x=e.x[i], z=e.z[i], cx=b.coreX, cz=b.coreZ, tau=Math.PI*2;
  const a=Math.atan2(p.x-x,p.z-z), angle=Math.atan2(p.x-cx,p.z-cz);
  const strikeTail=b.type==='shatteredGuardian'?undefined:.46;
  const circle = (u:number, v:number, r:number, warn:number, damage=21) => {
    const f=spawnTelegraph(ctx,{kind:'telegraphCircle',x:u,z:v,radius:r,warn,strikeTail,ownerId:'shatteredGuardian',
      dmgKind:DK_BOSS,dmg:dmg(ctx,damage),element:b.element});
    if (f) f.data[13]=tag;
  };
  const line = (u:number,v:number,dir:number,r:number,len:number,warn:number,damage=20) => {
    const f=spawnTelegraph(ctx,{kind:'telegraphLine',x:u,z:v,dx:Math.sin(dir),dz:Math.cos(dir),radius:r,
      length:len,warn,strikeTail,dmg:dmg(ctx,damage),dmgKind:DK_BOSS,element:b.element,ownerId:'shatteredGuardian'});
    if (f) f.data[13]=tag;
  };
  const orbit = (dir:number, dist:number, r:number, delay:number) =>
    circle(cx+Math.sin(dir)*dist,cz+Math.cos(dir)*dist,r,delay);
  switch(pat) {
    case 'fragmentRain': runPattern(ctx,i,'fragments',tag); break;
    case 'ringSweep': runPattern(ctx,i,'ring',tag); break;
    case 'shardLance':
      for(const side of [-1,0,1]) line(x,z,a+side*.54,1.05,24,1.18+Math.abs(side)*.25);
      break;
    case 'orbitalCrush':
      for(let k=0;k<7;k++) orbit(angle+k*tau/8,7,3.1,1.25+k*.11);
      circle(cx,cz,3.5,2.05,24);
      break;
    case 'sealEcho':
      for(let k=0;k<4;k++){
        const d=a+k*Math.PI/2;
        line(x,z,d,.97,22,1.15); line(x,z,d+.78,.86,22,2.12);
      }
      break;
    case 'solarFlare': {
      // 양쪽 날개가 같은 순간에 부채꼴로 타오른다. 조준선을 따라 앞뒤로 피할 길을 남긴다.
      for (const side of [-1,1]) {
        const dir=a+side*Math.PI/2;
        const f=spawnTelegraph(ctx,{kind:'telegraphCone',x,z,dx:Math.sin(dir),dz:Math.cos(dir),
          length:19,radius:19,warn:1.48,strikeTail,dmg:dmg(ctx,28),dmgKind:DK_BOSS,element:'fire',ownerId:'shatteredGuardian'});
        if(f) { f.data[0]=1.12; f.data[13]=tag; }
      }
      break;
    }
    case 'coronaRing':
      runPattern(ctx,i,'ring',tag);
      // 파동을 흘려보낸 뒤 원점에 짧은 섬광이 남는다.
      circle(x,z,3.8,1.78,21);
      break;
    case 'sunspotMines':
      for(let k=0;k<5+b.phase;k++) orbit(angle+k*2.4, k%2?5:10,2.68,1.4+k*.22);
      circle(p.x,p.z,2.6,1.2);
      circle(p.x+p.vx*1.35,p.z+p.vz*1.35,2.7,1.73);
      break;
    case 'prominenceBeam': runPattern(ctx,i,'sweep',tag); break;
    case 'heatDome':
      for(let k=0;k<12;k++) orbit(angle+k*tau/12,b.radius-1.6,4.35,2.05);
      break;
    case 'riftTear':
      for(const offset of [-7,0,7]){
        line(cx-Math.sin(angle)*b.radius+Math.cos(angle)*offset,cz-Math.cos(angle)*b.radius-Math.sin(angle)*offset,angle,1.52,b.radius*2,1.25+Math.abs(offset)*.06);
      }
      break;
    case 'voidSpiral':
      for(let k=0;k<14;k++) orbit(angle+k*.65,11-k*.68,2.5,1.15+k*.11);
      circle(p.x+p.vx*1.3,p.z+p.vz*1.3,2.76,1.64,24);
      break;
    case 'phaseBlink':
      primeMotion(ctx,i,1,tag);
      // 착지 양옆에 손바닥을 내리친다. 예고 이후에는 추적하지 않는다.
      for(const side of [-1,1]) circle(b.mx+side*5.6*Math.cos(a),b.mz-side*5.6*Math.sin(a),2.55,1.72,19);
      break;
    case 'eventHorizon':
      primeMotion(ctx,i,2,tag);
      // 지평선 가장자리의 두 틈은 계속 달리는 표적의 앞을 막는다.
      for(const side of [-1,1]) orbit(angle+side*1.12,9,2.87,1.54);
      break;
    case 'mirrorRift':
      for (const s of [-1,1]){
        const u=cx+s*10*Math.cos(angle),v=cz-s*10*Math.sin(angle);
        line(u,v,Math.atan2(p.x-u,p.z-v),1.78,28,s<0?1.28:1.8,26);
      }
      break;
    case 'elementCycle':
      b.element=(['fire','ice','lightning','water'] as const)[b.rotor++%4];
      runPattern(ctx,i,'ring',tag);
      break;
    case 'conduitLash':
      runPattern(ctx,i,'sweep',tag);
      for(const s of [-1,1])circle(x+s*5*Math.cos(a),z-s*5*Math.sin(a),1.8,1.2,17);
      break;
    case 'overloadVent':
      for(let k=0;k<4;k++) line(x,z,a+k*Math.PI/2,1.5,23,1.45);
      circle(x,z,3.4,2.14);
      break;
    case 'gearStorm':
      for(let k=0;k<6;k++){
        orbit(angle+k*tau/6,9,2.85,1.3);
        orbit(angle+(k+.5)*tau/6,5,1.8,2.1);
      }
      break;
  }
  return true;
}

function runPattern(ctx: SimCtx, i: number, pat: string, tag=0): void {
  const e = ctx.enemies, b = ctx.boss, rng = ctx.rng.boss, C = CALAMITY;
  const bx = e.x[i], bz = e.z[i], px = ctx.player.x, pz = ctx.player.z;
  const toP = Math.atan2(px - bx, pz - bz);
  switch (pat) {
    case 'sweep': {
      const f = spawnTelegraph(ctx, {
        kind: 'telegraphCone', x: bx, z: bz, dx: Math.sin(toP), dz: Math.cos(toP), radius: C.sweepLength, length: C.sweepLength,
        warn: C.sweepWarn, dmgKind: DK_BOSS, follow: FU_SWEEP, followLife: C.sweepLife, followDmg: dmg(ctx, C.sweepDamage),
        followExtra: C.sweepBeamHalfWidth, ownerId: 'shatteredGuardian',
      });
      if (f) { f.data[13]=tag; f.data[0] = C.sweepAngle / 2; f.data[1] = rng.sign(); }
      if (b.phase === 3) {
        // 잔상은 반대쪽에서 좁은 직선을 별도로 예고한다.
        const x = 2*b.coreX - bx, z = 2*b.coreZ - bz, a = Math.atan2(px-x, pz-z);
        const echo = spawnTelegraph(ctx, { kind:'telegraphLine', x, z, dx:Math.sin(a), dz:Math.cos(a), length:20, radius:0.68,
          dmg:dmg(ctx, 13), dmgKind:DK_BOSS, warn:1.85, ownerId:'shatteredGuardian' });
        if (echo) echo.data[12] = 4;
      }
      break;
    }
    case 'ring': {
      const f = spawnTelegraph(ctx, {
        kind: 'telegraphRing', x: bx, z: bz, radius: C.ringLength, warn: C.ringWarn, element:b.element, dmgKind: DK_BOSS,
        follow: FU_RING, followLife: C.ringLife, followDmg: dmg(ctx, C.ringDamage), ownerId: 'shatteredGuardian',
      });
      if (f) {
        f.data[13]=tag;
        const gaps = b.type==='elementalEngine' ? 3+b.rotor%2 : C.ringGapsPhase[b.phase - 1];
        const off = rng.range(0, Math.PI * 2);
        f.data[0] = C.ringWidth; f.data[1] = C.ringGapHalf; f.data[2] = gaps;
        for (let g = 0; g < gaps; g++) f.data[3 + g] = wrap(off + (g / gaps) * Math.PI * 2 + rng.range(-0.3, 0.3));
      }
      break;
    }
    case 'fragments': {
      const n = Math.min(16, C.fragmentsBase + C.fragmentsGrowth * (b.phase - 1));
      const lx = px + ctx.player.vx * C.fragmentsWarn, lz = pz + ctx.player.vz * C.fragmentsWarn;
      for (let k = 0; k < n; k++) {
        const lead = k < C.fragmentsLead;
        const a = rng.range(0, Math.PI * 2), r = lead ? rng.range(0, 3) : rng.range(2, C.fragmentsSpread);
        const x = (lead ? lx : px) + Math.sin(a) * r, z = (lead ? lz : pz) + Math.cos(a) * r;
        const spot=spawnTelegraph(ctx, {
          kind: 'telegraphCircle', x, z, radius: C.fragmentsRadius, warn: C.fragmentsWarn + k * 0.04, dmgKind: DK_BOSS,
          follow: FU_FRAGMENT, followDmg: dmg(ctx, C.fragmentsDamage), ownerId: 'shatteredGuardian',
        });
        if(spot)spot.data[13]=tag;
      }
      break;
    }
    default: { // summon
      b.summonX = bx + Math.sin(toP) * 4; b.summonZ = bz + Math.cos(toP) * 4;
      b.summonN = C.summonBase + C.summonGrowth * (b.phase - 1);
      b.summonT = C.summonWarn;
      const portal = spawnTelegraph(ctx, { kind: 'telegraphCircle', x: b.summonX, z: b.summonZ, radius: C.summonRadius, warn: C.summonWarn, ownerId: 'shatteredGuardian' });
      if (portal) portal.data[12] = 5;
    }
  }
}

// 경고 위치를 고정한다. 시전 중 방향을 틀어 피한 플레이어를 다시 추적하지 않는다.
function primeMotion(ctx: SimCtx, i: number, mode: number, tag=0): void {
  const b = ctx.boss, p = ctx.player, e = ctx.enemies, x = e.x[i], z = e.z[i];
  const dx = p.x - b.coreX, dz = p.z - b.coreZ;
  const k = Math.min(1, CALAMITY.leash / Math.max(0.01, Math.hypot(dx, dz)));
  b.mx = b.coreX + dx*k; b.mz = b.coreZ + dz*k;
  if (mode === 0 && Math.hypot(b.mx-x, b.mz-z) < 3) mode = 2;
  const dash = mode === 0, pull = mode === 2;
  const len = Math.max(0.01, Math.hypot(b.mx-x,b.mz-z));
  const warn = pull ? 1.85 : dash ? 1.05 : 1.35;
  const f = spawnTelegraph(ctx, {
    kind: dash ? 'telegraphLine' : 'telegraphCircle', x: mode === 1 ? b.mx : x, z: mode === 1 ? b.mz : z,
    dx: (b.mx-x)/len, dz: (b.mz-z)/len, length: dash ? len : 0, radius: dash ? 1.55 : pull ? 4.6 : 3.3,
    warn, dmgKind: DK_BOSS, dmg: dmg(ctx, pull ? 21 : 17), ownerId:'shatteredGuardian',
  });
  if (!f) return;
  if(!tag) { b.pose = dash ? 'dash' : pull ? 'pull' : 'blink'; b.poseT=0; }
  f.data[12] = mode + 1; f.data[13]=tag;
  b.motion = dash ? 'dash' : pull ? 'pull' : 'blink'; b.motionT = warn;
}

function resolveMotion(ctx: SimCtx, i: number): void {
  const b = ctx.boss, p = ctx.player, e = enemyColumns(ctx.enemies);
  b.motionT -= ctx.dt;
  if (b.motion === 'pull' && b.motionT < 1.3 && b.motionT > 0.35 && !p.dashing) {
    const dx = e.x[i] - p.x, dz = e.z[i] - p.z, d = Math.hypot(dx,dz);
    if (d > 1 && d < 12) {
      p.pushT = ctx.dt; p.pushVx = dx/d*3; p.pushVz = dz/d*3;
    }
  }
  if (b.motionT > 0) return;
  if (b.motion !== 'pull') {
    const k = b.motion === 'blink' ? 1 : Math.min(1, ctx.dt / Math.max(ctx.dt, 0.19 + b.motionT));
    e.x[i] = e.safeX[i] = e.x[i] + (b.mx - e.x[i])*k;
    e.z[i] = e.safeZ[i] = e.z[i] + (b.mz - e.z[i])*k;
    e.y[i] = groundY(ctx,e.x[i],e.z[i]) + e.hoverY[i];
    e.vx[i] = e.vz[i] = 0;
    if (k < 1) return;
  }
  ctx.events.push({ t:'burst', kind:'fragmentImpact', x:e.x[i], y:e.y[i], z:e.z[i], radius:3.3, elements:[], power:1, hostile:true });
  b.motion = '';
}

/** Enrage start (s of fight): CALAMITY.enrageAfter × the difficulty's bossEnrage (fourth pass). */
function enrageAt(ctx: SimCtx): number { return CALAMITY.enrageAfter * (D.difficulties[ctx.cfg.difficulty].bossEnrage ?? 1); }

function wrap(a: number): number { a %= Math.PI * 2; return a < 0 ? a + Math.PI * 2 : a; }

function summonPack(ctx: SimCtx): void {
  const b = ctx.boss, rng = ctx.rng.boss;
  const fam = ctx.world.calamity.summons || D.bossSummonFallback;
  const e = enemyColumns(ctx.enemies);
  let alive = 0;
  for (let j = 0; j < e.count; j++) if ((e.flags[j] & EF.Summoned) && e.state[j] !== EnemyState.Dying) alive++;
  const n = Math.min(b.summonN, Math.max(0, (b.wardKeys.has('broodCrown') ? 6 : CALAMITY.summonCap) - alive));   // tops the adds up, never piles them on
  for (let k = 0; k < n; k++) {
    let type = pickEnemyType(ctx, rng, fam, Math.max(ctx.time, 600));
    if (type < 0) type = ENEMY_INDEX.shardling;
    const j = spawnEnemyNear(ctx, rng, type, b.summonX, b.summonZ, 0.5, CALAMITY.summonRadius * 0.8, { flags: EF.Summoned | EF.NoXp });
    if (j < 0) continue;
    const bonus = b.wardKeys.has('broodCrown') ? 1.35 : 1;
    e.hp[j] *= CALAMITY.summonHp * bonus; e.maxHp[j] = e.lastHp[j] = e.hp[j];
    e.dmgMul[j] *= CALAMITY.summonDamage * bonus; e.baseDamage[j] = e.dmgMul[j];
  }
  ctx.events.push({ t: 'burst', kind: 'riftSummon', x: b.summonX, y: groundY(ctx, b.summonX, b.summonZ), z: b.summonZ, radius: CALAMITY.summonRadius, elements: [], power: 1, hostile: true });
}

/** Playtest panel only (sim.dev.dismissBoss): end the fight WITHOUT a victory — the boss leaves (no kill event, no
 *  drops, no runEnd), its hostile effects are cleared and it can be summoned again. */
export function devDismissBoss(ctx: SimCtx): void {
  const b = ctx.boss;
  if (!b.active && !b.pending) return;
  const e = enemyColumns(ctx.enemies), i = resolveEnemy(e, b.enemyId, b.hint);
  if (i >= 0) { e.state[i] = EnemyState.Dying; e.stateTime[i] = DYING_TIME; e.deathElement[i] = 255; }
  b.strike=null; b.active = false; b.pending = false; b.fightT = 0; b.enraged = false;
  const base=createBoss(ctx);
  b.order=base.order; b.type=base.type; b.element=base.element; b.wardKeys.clear();
  ctx.progress.bossActive = false;
  if (ctx.world !== ctx.cfg.world) { ctx.world = ctx.cfg.world; ctx.flow = createFlow(ctx); }
  clearHostileFx(ctx);
}

function defeat(ctx: SimCtx): void {
  const b = ctx.boss, p = ctx.progress;
  b.strike=null; b.active = false; b.defeated = true;
  p.bossActive = false; p.bossDefeated = true; p.victory = true; p.runOver = true;
  clearHostileFx(ctx);
  ctx.stats.timeline.push({ time: ctx.time, type: 'bossDefeated', id: b.type });
  ctx.events.push({ t: 'boss', stage: 'defeated', phase: b.phase });
  ctx.events.push({ t: 'announce', key: 'announce.victory' });
  ctx.events.push({ t: 'runEnd', victory: true });
}
