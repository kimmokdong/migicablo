// 분열 술식 4단계 검증. node --import tsx tools/sim/multicastStudy.ts screen boss
// screen은 8초 탐색, detail은 최대 30초 재측정, burst/ward는 칸 순서를 고정한 감시자전이다.
// node --import tsx tools/sim/multicastStudy.ts detail horde 71,65,80,73,12,86 none,s3,s4,s3amp,power,flow,chain,reaction 8 601
// node --import tsx tools/sim/multicastStudy.ts detail boss 80,48,71,84,86 none,s3,s4,s3amp,power,flow,chain,reaction 12 601
// node --import tsx tools/sim/multicastStudy.ts ward warden 80 none,s3,s4,s3amp,power,chain,reaction,cat 128 201
// node --import tsx tools/sim/multicastStudy.ts detail horde 71,86 mana4,mana31,cat4,cat31 8 601
// node --import tsx tools/sim/multicastStudy.ts ward warden 80 mana4,mana31,cat4,cat31,catPower,catCrit,catChain,catFlow 128 201
import { fileURLToPath } from 'node:url';
import { SPELLS } from '../../src/data/spells';
import { isProjectile } from '../../src/data/spellTraits';
import { REACTIONS } from '../../src/data/reactions';
import { Rng } from '../../src/core/rng';
import { pickWard } from '../../src/sim/reactions';
import { enemyColumns } from '../../src/sim/director';
import { limits, trial, type Encounter, type Loadout } from './spellTrial';

export const missiles = Object.keys(SPELLS).filter(isProjectile);
export const original = ['hellfire', 'glacierLances', 'arcLash', 'greatTsunami'];
export const groups: string[][] = [];
function pick(from: number, chosen: string[]) {
  if (chosen.length === 4) {
    // 같은 원소의 기본형과 진화형은 함께 얻지 못한다. 마지막 융합에는 두 칸이 필요하다.
    const single = chosen.map(id => SPELLS[id]).filter(s => s.elements.length === 1);
    if (single.length && new Set(single.map(s => s.elements[0])).size === single.length) groups.push(chosen);
    return;
  }
  for (let i = from; i < missiles.length; i++) pick(i + 1, [...chosen, missiles[i]]);
}
pick(0, []);
export const mixed = [
  original,
  ['hellfire', 'glacierLances', 'chainLightning', 'tidalWave'],
  ['hellfire', 'glacierLances', 'arcLash', 'gravityWell'],
  ['fireball', 'frostLances', 'chainLightning', 'gravityWell'],
  ['hellfire', 'glacierLances', 'plasmaOrb', 'greatTsunami'],
  ['blackFlame', 'thunderDiscs', 'crystalConductor', 'greatTsunami'],
  ['plasmaOrb', 'rimeSkimmer', 'fungalColony', 'gravityWell'],
  ['hellfire', 'glacierLances', 'crystalConductor', 'arcLash'],
];
export const decks = [...groups, ...mixed, ...missiles.map(id => [id])];
for (const deck of decks) {
  const forms = deck.map(id => SPELLS[id]);
  const single = forms.filter(s => s.elements.length === 1);
  if (forms.filter(s=>s.tier===3).length > 3 || new Set(forms.flatMap(s=>s.elements)).size > 7 ||
      single.length !== new Set(single.map(s=>s.elements[0])).size) throw Error('구성 불가능 ' + deck.join());
}
const mod = (id: string, level = 3): Loadout => ({id,level});
export const variants: Record<string, Loadout[]> = {
  none: [], s3: [mod('multicast')], s4: [mod('multicast',4)],
  amp: [mod('amplifier')], crit: [mod('deadeye')], chain: [mod('resonantChain',4)],
  cat: [mod('reactionCatalyst')], mana: [mod('manaFlow')], haste: [mod('arcaneHaste')],
  area: [mod('expansion')], dur: [mod('persistence')],
  power: [mod('amplifier'),mod('deadeye',1)], flow: [mod('manaFlow'),mod('arcaneHaste',1)],
  reaction: [mod('reactionCatalyst'),mod('amplifier',1)],
  s3amp: [mod('multicast'),mod('amplifier',1)],
  mana4: [mod('manaFlow'),mod('multicast',4)],
  mana31: [mod('manaFlow'),mod('multicast'),mod('amplifier',1)],
  cat4: [mod('reactionCatalyst'),mod('multicast',4)],
  cat31: [mod('reactionCatalyst'),mod('multicast'),mod('amplifier',1)],
  catPower: [mod('reactionCatalyst'),mod('amplifier'),mod('deadeye',1)],
  catCrit: [mod('reactionCatalyst'),mod('deadeye'),mod('amplifier',1)],
  catChain: [mod('reactionCatalyst'),mod('resonantChain',4)],
  catFlow: [mod('reactionCatalyst'),mod('manaFlow'),mod('arcaneHaste',1)],
};
export function measure(ids: string[], mode: string, scene: Encounter, seed: number,
  { rotate = 0, trace = false, ward = false, level = ward ? 28 : 10 }:
  { rotate?: number; trace?: boolean; ward?: boolean; level?: number } = {}) {
  const slots = [...ids.slice(rotate), ...ids.slice(0, rotate)].map(id=>mod(id, SPELLS[id].maxLevel));
  if (!Object.hasOwn(variants,mode)) throw Error(mode);
  const hits: unknown[] = [];
  const r = trial(scene, seed, slots, variants[mode], { level, observe(sim) {
    if (ward) {
      const pool = ['fire','water','ice','lightning','earth','wind','gravity'] as const;
      enemyColumns(sim.ctx.enemies).ward[0] = pickWard(pool, new Rng('ward/' + seed));
    }
    if (!trace) return;
    (sim.ctx.hooks.onHit ??= []).push((ctx, i, spec, damage) => {
      const reaction = spec.fromReaction === undefined ? spec.reactionId : REACTIONS[spec.fromReaction]?.id;
      if (ctx.time <= 600.55) hits.push([ctx.tick, spec.spellId, spec.bonusShot ? '+' : '', Math.round(damage), Math.round(ctx.enemies.hp[i]), reaction ?? '']);
    });
  }});
  return {frames: Math.round(r.seconds*60), dps: Math.round(r.hp/r.seconds*10)/10, kills:r.kills, cleared:r.cleared, ...(trace?{hits}:{})};
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [job, scene, which, conditions, n, first, playerLevel] = process.argv.slice(2);
  if (!['screen','detail','burst','ward'].includes(job) || !['boss','horde','warden','elite'].includes(scene) ||
      (job === 'ward' && scene !== 'warden')) throw Error('실험 조건 확인');
  const fight = scene as Encounter;
  const screen = job === 'screen', burst = job === 'burst' || job === 'ward';
  const ids = which ? which.split(',').map(Number) : screen ? decks.map((_,i)=>i) : [groups.length];
  const modes = conditions?.split(',') ?? (burst ? ['none','s3','s4','amp','crit','chain','cat','haste'] : ['none','s3','s4']);
  const count = Number(n ?? (screen ? 4 : burst ? 128 : 12));
  const start = Number(first ?? (screen ? 401 : burst ? 201 : 601));
  if (screen) limits[fight] = 8;
  for (const i of ids) {
    const ids = decks[i];
    const rows = Object.fromEntries(modes.map(mode=>[mode,Array.from({length:count},(_,j)=>
      measure(ids, mode, fight, start+j, {rotate:burst ? 0 : j%ids.length, ward:job==='ward',
        level:playerLevel ? Number(playerLevel) : undefined}))]));
    console.log(JSON.stringify({job,scene,i,ids,start,rows}));
  }
}
