// node --import tsx tools/sim/calamityTrial.ts [시드 수] [난이도]
// 같은 이동 입력과 전투 시간으로 패턴의 압박을 비교한다. 장비·부하·결계 없는 단독전.
// 피격 직후 체력만 복구한다. 연속 피격 방지, 끌어당김, 회피 무적은 게임 규칙 그대로다.
import { CALAMITIES } from '../../src/data/calamities';
import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';

const trials = Number(process.argv[2] ?? 10);
const difficulty = Number(process.argv[3] ?? 0) as 0|1|2;
const seconds = 90, routes = ['근접 선회', '중거리 선회', '방향 전환', '정지 후 대시'];

function sample(type:string, index:number, route:number) {
  const seed = 'calamity-' + index, world = makeArenaWorld(seed);
  const {aspects, patterns} = CALAMITIES[type];
  const start = index % patterns.length;
  world.calamity = {...world.calamity, type, aspect:aspects[0], wards:[],
    patterns:[...patterns.slice(start), ...patterns.slice(0,start)]};
  const sim = createSim({world,seed,characterId:'emberPilgrim',difficulty,dev:{noSpawn:true}});
  const p = sim.ctx.player, {boss:b,enemies:e} = sim.ctx;
  const x = p.x, z = p.z;
  sim.dev.triggerBoss(x,z);
  const offset = index*2.4, sense = index%2 ? -1 : 1;
  const radius = [4,9,10,7][route];
  p.x = x + radius*Math.sin(offset); p.z = z + radius*Math.cos(offset);
  let damage = 0, hits = 0;
  for (let i=0;i<60*seconds;i++) {
    const t=i/60;
    if (i===1800 || i===3600) e.hp[b.hint]=e.maxHp[b.hint]*(i===1800?.54:.21);
    const angle = offset + sense * (route===2 ? 1.7*Math.sin(.58*t) : t*5.8/radius);
    const dx=x+radius*Math.sin(angle)-p.x, dz=z+radius*Math.cos(angle)-p.z;
    const speed = route===3 && (t+index*.39)%4<1.9 ? 0 : 1/Math.max(1,Math.hypot(dx,dz));
    sim.step({moveX:dx*speed,moveZ:dz*speed,dash:route>=2 && (i+17*index)%211===0,
      cast:0,interact:false,ultimate:false});
    for(const ev of sim.drainEvents()) if(ev.t==='playerHit') { damage+=ev.amount; hits++; }
    p.hp=p.maxHp;
  }
  if (!b.active || b.phase!==3 || sim.time<seconds-.1 || !p.alive) throw Error('중단된 전투 '+seed);
  return {damage:damage*60/seconds,hits:hits*60/seconds};
}
for (const type of Object.keys(CALAMITIES)) {
  let total=0,hits=0;
  const byRoute=routes.map((_,r)=>{
    let sum=0;
    for (let i=0;i<trials;i++) {
      const result=sample(type,i,r);
      sum+=result.damage; hits+=result.hits;
    }
    total+=sum;
    return +(sum/trials).toFixed(1);
  });
  const n=trials*routes.length;
  console.log(type, '분당 피해', (total/n).toFixed(1), '분당 피격', (hits/n).toFixed(2), Object.fromEntries(routes.map((s,i)=>[s,byRoute[i]])));
}
