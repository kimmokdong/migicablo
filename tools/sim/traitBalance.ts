// node --import tsx tools/sim/traitBalance.ts spell|imprint|build|probe [분할 번호] [총 분할 수] [시드 수] [시작 시드] [첫 마법 ID 목록]
// spell과 imprint는 같은 시드로 대응시킨다. build는 독립 시드와 순환 슬롯으로 재검사한다.
import { SPELLS } from '../../src/data/spells';
import { PASSIVES } from '../../src/data/passives';
import { chainMasteryBonus, isLaunch, spellTraits } from '../../src/data/spellTraits';
import { trial, type Loadout } from './spellTrial';

const [phase, part = '0', parts = '1', count, first, filter] = process.argv.slice(2);
const probe = phase === 'probe';
if (!['spell','imprint','build','probe'].includes(phase)) throw Error('실험 단계 확인');
const iterations = Number(count ?? (phase === 'build' || probe ? 8 : 4));
const start = Number(first ?? (probe ? 1501 : phase === 'build' ? 1301 : 1201));
const mod = (id: string, level = PASSIVES[id].maxLevel): Loadout => ({id, level});
const sets: Record<string, Loadout[]> = {
  base: [], fire: [mod('multicast')], chain: [mod('resonantChain')],
  area: [mod('expansion')], duration: [mod('persistence')],
  power: [mod('amplifier'),mod('deadeye',1)],
  catalyst: [mod('reactionCatalyst')], damage: [mod('amplifier'),mod('deadeye',2)],
  both: [mod('multicast'),mod('resonantChain')],
  wide: [mod('multicast'),mod('expansion'),mod('amplifier',1)],
  spread: [mod('resonantChain'),mod('persistence'),mod('amplifier',1)],
  zone: [mod('expansion'),mod('persistence'),mod('amplifier',2)],
  burst: [mod('reactionCatalyst'),mod('amplifier'),mod('deadeye',2)],
  mana: [mod('multicast'),mod('manaFlow'),mod('arcaneHaste',1)],
};
const compositions = [
  ['greatTsunami','whiteout','frozenTide','stormDeluge'],
  ['sanctumPrisms','rainbowLens','flashRail','arcLash'],
  ['plagueSpores','blackFlame','fungalColony','plagueFlood'],
  ['plagueSpores','blazingBile','wailingGale','blackFlame'],
  ['glacierLances','plasmaOrb','blackFlame','thunderDiscs'],
  ['plagueSpores','eyeOfStorm','mudGolem','fungalColony'],
  ['hellfire','glacierLances','arcLash','greatTsunami'],
  ['plasmaOrb','rimeSkimmer','fungalColony','gravityWell'],
];
// 보스전 최고 조합에서 한두 마법을 제외한 뒤 독립 시드로 재현한다.
const suspects = compositions[7];
const subsets = [15,14,13,11,7,3,5,6,9,10,12].map(mask => suspects.filter((_, i) => mask & (1 << i)));
function modes(id: string, size: number) {
  if (probe) return size === 4 ? ['burst','base','catalyst','damage'] : ['burst'];
  if (phase === 'spell') return ['base'];
  if (phase === 'build') return ['base','both','wide','spread','zone','burst','mana'];
  const keys: string[] = [];
  if (isLaunch(id)) keys.push('fire');
  if (chainMasteryBonus(id)) keys.push('chain');
  if (keys.length) keys.push('power');
  if (spellTraits(id).includes('범위')) keys.push('area');
  if (spellTraits(id).includes('지속')) keys.push('duration');
  return keys;
}
const decks = probe ? subsets : phase === 'build' ? compositions : Object.keys(SPELLS).map(id => [id]);
const rows = [];
let next = 0;
for (const ids of decks) {
  if (filter && !filter.split(',').includes(ids[0])) continue;
  const spells = ids.map(id => ({id,level:SPELLS[id].maxLevel}));
  for (const mode of modes(ids[0], ids.length)) for (const scene of ['horde','boss'] as const) {
    if (probe && scene !== 'boss') continue;
    if (next++ % Number(parts) !== Number(part)) continue;
    const runs = [];
    for (let i = 0; i < iterations; i++) {
      const k = i % spells.length;
      let observed: { stats: import('../../src/sim/api').RunStats } | undefined;
      const r = trial(scene, start + i, [...spells.slice(k), ...spells.slice(0,k)], sets[mode],
        probe ? { observe: sim => { observed = sim; } } : {});
      runs.push({dps:r.hp/r.seconds,kills:r.kills,seconds:r.seconds,casts:r.casts,cleared:r.cleared,
        reactions:observed?.stats.reactionDetails,damage:observed?.stats.damageBySpell});
    }
    rows.push({ids, scene, mode, runs});
  }
}
console.log(JSON.stringify(rows));
