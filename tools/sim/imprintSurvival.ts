import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { grantPassive } from '../../src/sim/mods';
import { damagePlayer, addShield, updatePlayer } from '../../src/sim/player';

// 동일한 피격과 처치 속도에서 생존 시간을 비교한다. 이동·회피·전리품은 제외한다.
function survival(id:string, level:number, kills:number) {
  const {ctx}=createSim({seed:'ward', world:makeArenaWorld('ward'), difficulty:1, characterId:'emberPilgrim',dev:{noSpawn:true}});
  for(let i=0;i<level;i++) if(!grantPassive(ctx,id)) throw Error(id);
  const p=ctx.player;
  p.hp=p.maxHp;
  for(let i=1;i<=60*180;i++){
    ctx.time=i/60;
    updatePlayer(ctx,{moveX:0,moveZ:0,dash:false,ultimate:false,interact:false});
    if(kills && i%(60/kills)===0) addShield(ctx,ctx.mods.shieldOnKill);
    if(i%180===0) damagePlayer(ctx,12,undefined,0,0,'contact');
    if(!p.alive) return i/60;
  }
  return '180초 이상';
}
for(const id of ['ward','vitality']) for(let level=0;level<=3;level++){
  console.log(id,level,...[0,1,2,4].map(k=>survival(id,level,k)));
}
