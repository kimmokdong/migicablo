// 고정 조건의 단독 마법 실험. 전투, 이동, 상태 이상과 마나 처리는 게임의 60 Hz 시뮬레이션을 그대로 쓴다.
import { Rng } from '../../src/core/rng';
import { PASSIVES } from '../../src/data/passives';
import { grantPassive } from '../../src/sim/mods';
import { CAST_PROFILES, SPELLS } from '../../src/data/spells';
import { EnemyState, type InputState } from '../../src/sim/api';
import { EF } from '../../src/sim/enemyStore';
import { createSim } from '../../src/sim/sim';
import { statusColumns } from '../../src/sim/statuses';
import { makeArenaWorld } from '../../src/world/testWorld';
import { Surface, Walk, type WorldData } from '../../src/world/types';

export const encounters = ['small', 'horde', 'elite', 'warden', 'boss', 'control'] as const;
export type Encounter = typeof encounters[number];
export const limits: Record<Encounter, number> = { small: 24, horde: 30, elite: 30, warden: 30, boss: 30, control: 15 };
export const counts: Record<Encounter, number> = { small: 5, horde: 32, elite: 3, warden: 1, boss: 1, control: 12 };
export type Loadout = { id: string; level: number };
export const allLevels = Object.values(SPELLS).flatMap(s =>
  Array.from({ length: s.maxLevel }, (_, i) => ({ id: s.id, level: i + 1 })));
const mobs = ['shardling', 'wisp', 'dartling', 'shardling', 'wisp'];
const elites = ['sentinel', 'geode', 'bulwark'];

function makeStage(): WorldData {
  const w = makeArenaWorld('comparison-arena', { environment: { timeOfDay: 'dawn', weather: 'clear', windStrength: 0 } });
  const n = 64, v = (n + 1) ** 2;
  return { ...w, cells: n, height: new Float32Array(v), land: new Float32Array(v).fill(1),
    walk: new Uint8Array(n*n).fill(Walk.Open), surface: new Uint8Array(n*n).fill(Surface.Flagstone),
    region: new Int16Array(n*n), nodes: [], links: [], props: [], colliders: [], envObjects: [], pois: [],
    environment: { ...w.environment, shift: undefined }, calamity: { ...w.calamity, wards: [], patterns: ['sweep','ring','fragments'] } };
}
let stage: WorldData | undefined;

export function setupTrial(loadout: Loadout[], seed: string, difficulty: 0 | 1 | 2 = 1) {
  const sim = createSim({ world: stage ??= makeStage(), seed, difficulty, characterId: 'emberPilgrim', dev: { noSpawn: true } });
  const ctx = sim.ctx;
  ctx.dev.neutralTrial = true;
  ctx.mods.rules.clear();
  sim.dev.removeSpell('fireball');
  for (const { id, level } of loadout) {
    if (!Object.hasOwn(SPELLS, id) || !Number.isInteger(level) || level < 1 || level > SPELLS[id].maxLevel) throw Error('잘못된 마법 또는 레벨 '+id);
    sim.dev.grantSpell(id, level);
  }
  if (sim.player.spells.length !== loadout.length || loadout.some((s,i) => s.id !== sim.player.spells[i].id || s.level !== sim.player.spells[i].level))
    throw Error('시험 장착 불일치');
  sim.dev.setTime(600);
  sim.dev.setLevel(10);
  ctx.player.xpNext = Infinity;
  sim.drainEvents();
  return sim;
}

export interface Trial {
  seconds: number; cleared: boolean; hp: number; pool: number; kills: number; mana: number; casts: number;
  taken: number; control: number; triggers: number; population: number;
}

export function trial(encounter: Encounter, seed: number, loadout: Loadout[], passive?: Loadout | Loadout[],
  options: { level?: number; observe?: (sim: ReturnType<typeof setupTrial>) => void } = {}): Trial {
  const key = 'trial-v1/'+encounter+'/'+seed;
  const sim = setupTrial(loadout, key);
  const { ctx } = sim, e = statusColumns(ctx.enemies), p = ctx.player;
  if (options.level !== undefined) {
    sim.dev.setLevel(options.level);
    p.xpNext = Infinity;
  }
  // 세 번째 봉인에 진입하는 시점. 체력은 실전 생성식을 쓰고 원소 결계는 다른 단독 시험처럼 제외한다.
  if (encounter === 'warden' || encounter === 'elite') {
    ctx.progress.sealsActivated = 2;
    ctx.progress.instability = 2;
  }
  const rules = new Set<string>();
  for (const { id, level } of Array.isArray(passive) ? passive : passive ? [passive] : []) {
    if (!Number.isInteger(level) || !PASSIVES[id]?.levels[level-1]) throw Error('각인 설정 확인 ' + id);
    for (let i = 0; i < level; i++) if (!grantPassive(ctx, id)) throw Error('각인 장착 실패 ' + id);
    // 장착 시 재계산된 캐릭터 고유 효과는 대조군과 동일하게 제외한다.
    ctx.mods.rules.delete('burnDuration');
    for (const rule of PASSIVES[id].levels[level-1].rules ?? []) rules.add(rule);
  }
  const rng = new Rng(key+'/layout'), angle = rng.range(-Math.PI, Math.PI);
  const crowd = encounter === 'horde', control = encounter === 'control', boss = encounter === 'boss';
  const count = counts[encounter], steps = Math.round(limits[encounter]/ctx.dt);
  let pool = 0, spawned = 0, casts = 0, taken = 0, triggers = 0, suppressed = 0, exposure = 0;
  const radius = boss ? rng.range(3, 7) : control ? 3 : 5;
  const cx = -radius*Math.cos(angle), cz = -radius*Math.sin(angle);
  const direction = seed%2 === 0 ? 1 : -1;
  const speed = control ? 0.65 : 0.78;
  const input: InputState = {moveX:0, moveZ:0, dash:false, ultimate:false, interact:false, cast:(1<<loadout.length)-1};
  const spawn = () => {
    const i = e.count;
    if (boss) {
      sim.dev.triggerBoss(cx, cz);
      ctx.boss.introT = 0;
      // 이동과 공격 패턴은 유지하되 잡몹은 보스 단독 시험에서 제외한다.
      ctx.boss.order = ctx.boss.order.filter(x=>x!=='summon');
    } else {
      const elite = encounter==='elite', mini = encounter==='warden';
      const type = elite ? elites[spawned] : mini ? 'warden' : control ? 'shardling' : mobs[spawned % mobs.length];
      const group = crowd ? Math.floor(spawned/8) : 0;
      const a = angle+Math.PI + group*1.57 + rng.range(-0.55,0.55);
      const d = rng.range(5,9);
      sim.dev.spawnEnemy(type,p.x+d*Math.cos(a),p.z+d*Math.sin(a),{elite:elite?1:mini?2:0,flags:mini?EF.Seal:0,ward:0,innate:0});
    }
    if (e.count!==i+1) throw Error(key+' 적 생성 실패');
    // 등장 무적 시간은 제외한다. 제어 시험은 체력 소진에 따른 가짜 피격 감소를 차단한다.
    e.state[i]=EnemyState.Alive;
    if (control) e.hp[i]=e.maxHp[i]=1e6;
    pool+=e.hp[i]; spawned++;
  };
  for(let i=0;i<count;i++) spawn();
  options.observe?.(sim);
  // 최대 체력 비례 공격이 누적돼도 죽지 않도록, 사망 판정 전에 원상 복구한다.
  // 명중 자체와 상태·밀치기는 유지한다. 이 전투의 HP 피해는 지수에 쓰지 않는다.
  if(control) (ctx.hooks.onHit??=[]).push((_,i)=>{e.hp[i]=e.maxHp[i]});
  ctx.hooks.onPlayerHit.push((_,damage)=>{taken+=damage});
  let elapsed=0;
  for(let k=0;k<steps;k++){
    let near=-1, min=Infinity, alive=0;
    for(let i=0;i<e.count;i++){
      if(e.state[i]!==EnemyState.Alive) continue;
      alive++;
      const d=(p.x-e.x[i])**2+(p.z-e.z[i])**2;
      if(d<min){near=i;min=d}
    }
    if(crowd && alive<count){
      for(let i=alive;i<count;i++) spawn();
      if(near<0) near=e.count-1;
      alive=count;
    }
    if(near<0 || ctx.progress.runOver || sim.paused) throw Error(key+' 시험 중단');
    exposure+=alive;
    let x=0,z=0,n=0;
    for(let i=0;i<e.count;i++) if(e.state[i]===EnemyState.Alive && (e.x[i]-e.x[near])**2+(e.z[i]-e.z[near])**2<=6.25){
      x+=e.x[i];z+=e.z[i];n++;
    }
    input.targetX=x/n;input.targetZ=z/n;
    const theta=angle+direction*speed*(k+1)*ctx.dt;
    const dx=cx+radius*Math.cos(theta)-p.x,dz=cz+radius*Math.sin(theta)-p.z;
    const step=Math.max(Math.hypot(dx,dz),p.moveSpeed*ctx.dt);
    input.moveX=dx/step;input.moveZ=dz/step;
    p.hp=p.maxHp;
    sim.step(input);elapsed++;
    for(const ev of sim.drainEvents()){
      if(ev.t==='cast') casts++;
      if(ev.t==='burst' && (ev.kind==='thrallRise'||ev.kind==='sporeBurst')) triggers++;
    }
    if(control){
      for(let i=0;i<e.count;i++) {
        if(e.state[i]!==EnemyState.Alive) throw Error(key+' 제어 표적 소실');
        suppressed += e.fearT[i]>0 ? 1 : Math.max(0,1-e.slowMul[i]);
      }
    }
    if(!crowd && sim.stats.kills===count) break;
  }
  // 피해 이벤트를 더하면 과잉 피해와 연쇄 중복이 섞인다. 소환한 체력에서 살아 있는 잔여분만 뺀다.
  let remaining=0;
  for(let i=0;i<e.count;i++) if(e.state[i]!==EnemyState.Dying) remaining+=Math.max(0,e.hp[i]);
  const result: Trial = {seconds:elapsed*ctx.dt, cleared:!crowd&&sim.stats.kills===count, hp:pool-remaining,pool,
    kills:sim.stats.kills,mana:sim.stats.manaSpent??0,casts,taken,control:suppressed/exposure,triggers,population:exposure/elapsed};
  // 집중형은 첫 타격 다음 프레임부터 마나가 차감된다. 시전 즉시 전멸한 경우만 0을 허용한다.
  const instantChannel = result.cleared && casts===1 && loadout.length===1 && CAST_PROFILES[loadout[0].id].input==='channel';
  if(sim.paused || p.level!==(options.level ?? 10) || !p.alive || ctx.mods.rules.size!==rules.size ||
    [...rules].some(rule=>!ctx.mods.rules.has(rule)) || sim.stats.kills>spawned ||
    (loadout.length && (!casts || (result.mana<=0 && !instantChannel))) || (crowd && result.population!==count) ||
    result.hp<0 || result.hp>pool || Object.values(result).some(v=>typeof v==='number'&&!Number.isFinite(v)))
    throw Error(key+' 유효하지 않은 측정 '+JSON.stringify(result));
  return result;
}
