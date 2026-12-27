// node --import tsx tools/sim/masteryTrial.ts [resonantChain|expansion|persistence] [horde|boss]
// 같은 시드에서 이전 마스터 수치와 비교한다. 저장 데이터와 게임 설정 파일은 변경하지 않는다.
import { PASSIVES } from '../../src/data/passives';
import { SPELLS } from '../../src/data/spells';
import { trial, type Loadout } from './spellTrial';

const previous = {
  resonantChain: { damage: 0.28, chains: 1, pierce: 1 },
  expansion: { area: 0.42 },
  persistence: { duration: 0.45, statusDuration: 0.35 },
};
const decks = {
  resonantChain: [
    ['chainLightning'], ['arcLash'], ['frostLances'], ['stormDeluge'],
    ['arcLash','glacierLances','stormDeluge','thunderDiscs'],
    ['glacierLances','plasmaOrb','blackFlame','thunderDiscs'],
  ],
  expansion: [
    ['galeBlades'], ['tidalWave'], ['stoneSpires'], ['stormDeluge'],
    ['greatTsunami','tectonicShift','meteorFall','wailingGale'],
    ['plasmaOrb','rimeSkimmer','fungalColony','gravityWell'],
  ],
  persistence: [
    ['miasma'], ['galeBlades'], ['gravityWell'], ['mudGolem'],
    ['plagueSpores','eyeOfStorm','mudGolem','fungalColony'],
    ['plasmaOrb','rimeSkimmer','fungalColony','gravityWell'],
  ],
};

const id = process.argv[2] as keyof typeof previous;
const scene = process.argv[3];
if (!Object.hasOwn(previous, id) || (scene !== 'horde' && scene !== 'boss')) throw Error('각인과 전투 종류를 확인하세요.');
const { levels, maxLevel } = PASSIVES[id];
const current = levels[maxLevel - 1];
const results = [];
for (const ids of decks[id]) {
  const rows = [];
  for (let j = 0; j < (ids.length === 1 ? 4 : 8); j++) {
    const start = j % ids.length;
    const slots = [...ids.slice(start), ...ids.slice(0, start)].map(id => ({ id, level: SPELLS[id].maxLevel }));
    const run = (mods: Loadout[]) => {
      const r = trial(scene, 801 + j, slots, mods);
      return { dps: r.hp / r.seconds, kills: r.kills, casts: r.casts, seconds: r.seconds };
    };
    const master = [{ id, level: maxLevel }];
    const none = run([]), before = run([{ id, level: maxLevel - 1 }]);
    const after = run(master);
    // 네 칸 빌드는 다른 공격 각인에 같은 수의 카드를 썼을 때와도 비교한다.
    const alternative = ids.length > 1 ? run(maxLevel === 4
      ? [{ id: 'multicast', level: 4 }] : [{ id: 'amplifier', level: 3 }]) : undefined;
    try {
      levels[maxLevel - 1] = previous[id];
      rows.push({ none, before, old: run(master), after, alternative });
    } finally {
      levels[maxLevel - 1] = current;
    }
  }
  results.push({ id, scene, ids, rows });
}
console.log(JSON.stringify(results));
