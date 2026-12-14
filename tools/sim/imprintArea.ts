import { trial } from './spellTrial';
import { SPELLS } from '../../src/data/spells';

// 4칸 조합을 같은 시드로 비교한다. 제어 비율과 피격량도 보존한다.
const decks = [
  ['fireball','frostLances','chainLightning','gravityWell'],
  ['tidalWave','chainLightning','stoneSpires','miasma'],
  ['galeBlades','umbralField','gravityWell','prismRay'],
  ['plasmaOrb','rimeSkimmer','fungalColony','gravityWell'],
];
for (const encounter of ['horde','control','boss'] as const) {
  for (const id of ['','expansion','persistence']) {
    let dps=0, damage=0, control=0, n=0;
    for (const deck of decks) for (let seed=0;seed<6;seed++){
      const r=trial(encounter, seed, deck.map(id=>({id,level:SPELLS[id].maxLevel})),id?{id,level:3}:undefined);
      dps+=r.hp/r.seconds; damage+=r.taken/r.seconds; control+=r.control; n++;
    }
    console.log(encounter,id||'기본',n,dps/n,damage/n,control/n);
  }
}
