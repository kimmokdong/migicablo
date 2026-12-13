// [W2] Enemy stats, role geometry and mutations. All distances are metres and timers are seconds.
//
// Role params (EnemyDef.params) — consumed by src/sim/enemyAI.ts:
//   charger  (dartling, sentinel): range (start wind-up when the player is closer), warning (wind-up s), distance (dash m),
//            dashSpeed (m/s), recovery (s), cooldown (s); sentinel adds slamRadius/slamDamage (circle slam at dash end).
//   ranged   (hexwisp): near/range (preferred band), warning (aim s), boltSpeed, boltRadius, boltLife, damage, cooldown.
//   support  (bloomwisp): radius (aura), healRate (fraction of maxHp per s), interval (s between pulses), range (keep-away).
//            (prismCore): radius, shield (fraction of ally maxHp), interval (s), range.
//   defender (bulwark): frontalShield = 1 → EF.Shielded (see enemyAI.ts header for the exact rule).
//   splitter (splitter): children (splitterlings spawned on death).
//   summoner (broodrift): cooldown, warning, radius (summon circle), children, cap (alive children per summoner), range.
//   zone     (devourer): cooldown, radius, life, warning, damage (per second).
//   teleporter (blinker): cooldown, warning, distance (blink m), range (start when closer), radius (arrival burst), damage.
//   turret   (ringOrb): cooldown, warning, life (beam s), length (m), radius (beam half-width), damage, range.
//   warden   (mini-boss): ring → charge → ring → rupture. Longer recovery / combo gaps for seal waves.
import type { Rng } from '../core/rng';
import type { ElementId } from './elements';
import { MutationFlag, type EnemyDef, type EnemyFamily, type MutationDef, type MutationId } from './defs';

// Element matchups (weak 1.25 / resist 0.75). Every element has at least one favoured and one unfavoured family:
//   fire: +wisp −crystal | water: +guardian +construct −rift | ice: +rift −crystal | lightning: +crystal +construct −guardian
//   poison: +rift −wisp −construct | wind: +wisp −guardian | earth: +crystal −wisp | light: +wisp +rift −construct
//   dark: +construct −guardian −rift | gravity: +guardian −wisp
const matchups: Record<EnemyFamily, EnemyDef['elementMul']> = {
  crystal: { earth: 1.25, lightning: 1.25, ice: 0.75, fire: 0.75 },
  wisp: { light: 1.25, wind: 1.25, fire: 1.25, poison: 0.75, gravity: 0.75, earth: 0.75 },
  guardian: { water: 1.25, gravity: 1.25, lightning: 0.75, wind: 0.75, dark: 0.75 },
  rift: { light: 1.25, ice: 1.25, poison: 1.25, water: 0.75, dark: 0.75 },
  construct: { lightning: 1.25, dark: 1.25, water: 1.25, light: 0.75, poison: 0.75 },
  calamity: {},
  collapse: { light: 1.25, dark: 0.75 },
};
const materials: Record<EnemyFamily, string[]> = {
  crystal: ['crystal'], wisp: ['ethereal'], guardian: ['stone', 'metal'],
  rift: ['void'], construct: ['metal', 'crystal'], calamity: ['stone', 'crystal'], collapse: ['ethereal', 'void'],
};

const charge = { range: 9, warning: 0.8, distance: 12, dashSpeed: 16, recovery: 1, cooldown: 2.4 };
export const ENEMY_TYPES: EnemyDef[] = [];
/** Global contact-damage tuning knob (bot-tuned v1: the authored table × 0.7). */
const CONTACT_SCALE = 0.7;

function enemy(
  id: string, nameKo: string, family: EnemyFamily, role: EnemyDef['role'],
  hp: number, speed: number, radius: number, contactDamage: number, xp: number, unlockTime: number,
  tuning: Partial<Pick<EnemyDef, 'armor' | 'mass' | 'scale' | 'hoverHeight' | 'spawnWeight' | 'params' | 'noSpawn'>> = {},
): void {
  const floating = family === 'wisp' || family === 'construct' || family === 'collapse' || family === 'calamity';
  ENEMY_TYPES.push({
    id, index: ENEMY_TYPES.length, nameKo, i18n: 'enemy.' + id, family, role, materials: materials[family],
    hp, speed, radius, contactDamage: Math.round(contactDamage * CONTACT_SCALE * 10) / 10, xp, unlockTime, floating, armor: 0, mass: 1, scale: 1,
    hoverHeight: floating ? 1.25 : 0, spawnWeight: 1, params: {}, elementMul: matchups[family], ...tuning,
  });
}

enemy('shardling', '파편충', 'crystal', 'chaser', 19, 3.2, 0.43, 6, 2, 0, { spawnWeight: 5 });
enemy('dartling', '돌진 파편', 'crystal', 'charger', 27, 3.8, 0.48, 8, 3, 60, { spawnWeight: 2, params: charge });
enemy('geode', '정동석', 'crystal', 'defender', 67, 1.95, 0.75, 9, 5, 120, { armor: 0.32, mass: 2.8, scale: 1.25 });
enemy('splitter', '분열체', 'crystal', 'splitter', 51, 2.65, 0.66, 7, 4, 150, { params: { children: 3 } });
enemy('splitterling', '작은 분열체', 'crystal', 'chaser', 10, 3.7, 0.28, 4, 1, 0, { scale: 0.62, mass: 0.55, noSpawn: true });
enemy('wisp', '마력 정령', 'wisp', 'chaser', 16, 3.35, 0.4, 5, 2, 0, { spawnWeight: 5 });
enemy('hexwisp', '저주 정령', 'wisp', 'ranged', 30, 3.1, 0.48, 5, 4, 90, {
  spawnWeight: 2, params: { near: 10, range: 14, warning: 0.5, boltSpeed: 9, boltRadius: 0.35, boltLife: 2.4, damage: 8, cooldown: 3.2 },
});
enemy('bloomwisp', '개화 정령', 'wisp', 'support', 45, 2.35, 0.53, 5, 6, 240, {
  params: { radius: 7, healRate: 0.04, interval: 0.25, range: 7 },
});
enemy('sentinel', '파수병', 'guardian', 'charger', 125, 2.45, 0.95, 12, 10, 300, {
  armor: 0.2, scale: 1.35, mass: 4, params: { ...charge, warning: 0.95, dashSpeed: 14, slamRadius: 3, slamDamage: 10 },
});
enemy('bulwark', '방벽 수호자', 'guardian', 'defender', 90, 2.1, 0.82, 10, 7, 300, {
  armor: 0.16, mass: 3, spawnWeight: 2, params: { frontalShield: 1, turnRate: 1.0, bash: 1, bashWarn: 0.45, bashReach: 1.3, bashHalfAngle: 1.0, bashCooldown: 1.1 },   // shield turns ≤ 1 rad/s (~57°/s): circling close or dashing past flanks it
});
enemy('blinker', '점멸체', 'rift', 'teleporter', 38, 3.6, 0.47, 8, 4, 240, {
  spawnWeight: 4, params: { cooldown: 3.5, warning: 0.6, distance: 8, range: 13, radius: 1.35, damage: 9 },
});
enemy('devourer', '포식체', 'rift', 'zone', 99, 2.5, 0.85, 12, 9, 330, {
  mass: 2.5, params: { cooldown: 4, radius: 2.2, life: 6, warning: 0.6, damage: 8 },
});
enemy('broodrift', '균열 산란체', 'rift', 'summoner', 120, 1.95, 0.82, 8, 10, 420, {
  mass: 2.5, params: { cooldown: 6, warning: 0.85, radius: 3, children: 3, cap: 12, range: 20 },
});
enemy('ringOrb', '고리 구체', 'construct', 'turret', 69, 1.35, 0.62, 6, 7, 360, {
  spawnWeight: 3, params: { cooldown: 5, warning: 1, life: 0.4, length: 22, radius: 0.65, damage: 9, range: 21 },
});
enemy('prismCore', '프리즘 핵', 'construct', 'support', 93, 1.9, 0.65, 6, 9, 480, {
  params: { radius: 8, shield: 0.25, interval: 8, range: 8 },
});
enemy('warden', '감시자', 'guardian', 'defender', 720, 2.5, 1.22, 18, 30, 0, {
  armor: 0.21, mass: 7, scale: 1.7, noSpawn: true,
  params: {
    cooldown: 3.2, sealCooldown: 5.5, comboHp: 0.5, comboDelay: 0.9, sealComboDelay: 2.2, range: 10,
    warning: 1.1, radius: 8, width: 1.5, life: 0.75, damage: 20,
    chargeWarning: 0.9, distance: 10, dashSpeed: 16,
    ruptureWarning: 0.95, ruptureInterval: 0.35, ruptureRadius: 2, ruptureSpacing: 3.8,
  },
});
enemy('shatteredGuardian', '부서진 세계의 수호자', 'calamity', 'boss', 15000, 0.9, 2.8, 14, 0, 0, {
  scale: 3, mass: 50, hoverHeight: 1.7, noSpawn: true,
});
enemy('collapseWraith', '붕괴의 망령', 'collapse', 'chaser', 29, 5.8, 0.41, 9, 0, 0, { noSpawn: true });

// ---- combat v3 Stage C (2026-12-12): three tiers. Trash is tougher (one costly spell no longer clears a pack, a
// reaction does); a real mid tier unlocks from about 1:00; elites from about 2:00 (DIRECTOR.eliteFirst). The authored
// rows above stay the reference; TIERS scales them here (base hp × hp, unlock overrides in seconds before difficulty).
export const TIERS = {
  // 정예도 이 기본 체력에 정예 배율이 적용된다. 감시자와 재앙은 별도 수치를 유지한다.
  trash: { hp: 2.5, ids: ['shardling', 'dartling', 'wisp', 'hexwisp', 'blinker', 'splitterling', 'collapseWraith'] },
  mid: { hp: 1.69, ids: ['geode', 'splitter', 'bloomwisp', 'bulwark', 'sentinel', 'devourer', 'broodrift', 'ringOrb', 'prismCore'],
    unlock: { geode: 60, splitter: 75, bloomwisp: 90, bulwark: 150 } as Record<string, number> },
} as const;
for (const def of ENEMY_TYPES) {
  if ((TIERS.trash.ids as readonly string[]).includes(def.id)) { def.tier = 'trash'; def.hp = Math.round(def.hp * TIERS.trash.hp); }
  else if ((TIERS.mid.ids as readonly string[]).includes(def.id)) {
    def.tier = 'mid'; def.hp = Math.round(def.hp * TIERS.mid.hp);
    const u = TIERS.mid.unlock[def.id]; if (u !== undefined) def.unlockTime = u;
  } else def.tier = def.role === 'boss' ? 'boss' : 'mid';
}

/** Combat v3 Stage C: pre-primed variants — normal enemies that arrive already carrying a status and re-gain it
 *  `reprime` s after a reaction consumed it, so the matching element alone detonates them. Enemy view `innate`:
 *  1 wet (흠뻑 젖은 → lightning / ice / earth / wind / fire react) · 2 burn (불붙은 → water, wind) · 3 frost (서리 덮인:
 *  Chill 2 → fire, light; heavy hits once frozen). */
export const INNATE = { reprime: 2.5, burnDps: 1, chance: 0.18, from: 40, kinds: [1, 2, 3] as const };
export const INNATE_STATUS = ['', 'wet', 'burn', 'frost'] as const;

export const ENEMY_INDEX: Record<string, number> = Object.assign(Object.create(null), Object.fromEntries(ENEMY_TYPES.map(e => [e.id, e.index])));
export const ENEMY_AI = {
  contactReach: 0.42, minKnockbackInterrupt: 2, minWindupSlow: 0.8,
  strafeCadence: 0.25, strafeSpeed: 0.8, strafeRadial: 0.6, aimDelay: 0.45,
  linkLife: 0.28, trailWarn: 0.45, splitRadius: 2.25, cloneHp: 0.5, cloneScale: 0.72, cloneXp: 0.5,
} as const;

function mutation(
  id: MutationId, nameKo: string, tier: MutationDef['tier'], excludes: MutationId[], params: MutationDef['params'],
  element?: MutationDef['element'],
): MutationDef {
  return { id, flag: MutationFlag[id], i18n: 'mutation.' + id, nameKo, tier, excludes, params, element };
}

export const MUTATIONS: MutationDef[] = [
  mutation('fireCore', '화염 핵', 1, ['frostCore'], { resist: 0.75, cooldown: 1.6, radius: 1.2, life: 2.6, damage: 6, deathRadius: 2, deathWarning: 0.65 }, 'fire'),
  mutation('frostCore', '냉기 핵', 1, ['fireCore'], { resist: 0.75, slow: 0.15, duration: 1.5 }, 'ice'),
  mutation('conductiveHull', '전도성 외피', 1, ['corrosiveHull'], { weakness: 1.5, extraChains: 1 }, 'lightning'),
  mutation('corrosiveHull', '부식성 외피', 1, ['conductiveHull'], { resist: 0.75, cooldown: 2.2, radius: 1.4, life: 3.2, damage: 6, deathWarning: 0.55 }, 'poison'),
  mutation('splitting', '분열', 2, ['volatile'], { threshold: 0.4, children: 2 }),
  mutation('shielded', '보호막', 1, [], { shield: 0.3, delay: 4 }),
  mutation('swift', '고속', 1, ['heavy'], { speed: 1.35, hp: 0.8 }),
  mutation('heavy', '중량', 2, ['swift'], { speed: 0.8, hp: 1.6, scale: 1.15, mass: 2 }),
  mutation('volatile', '원소 폭발', 2, ['splitting'], { warning: 1.2, radius: 3.4, damage: 18 }),
  mutation('empowering', '강화 오라', 3, [], { radius: 6, multiplier: 1.2, interval: 0.2 }),
];
export const MUTATION_PARAMS = Object.fromEntries(MUTATIONS.map(m => [m.id, m.params])) as Record<MutationId, MutationDef['params']>;
export const CONDUCTIVE_CHAIN_FLAG = MutationFlag.conductiveHull;

/** Final element multiplier for an enemy type + mutation mask (for W3's combat). Mutation resists override the family
 *  value for their element (fireCore → fire ×0.75, frostCore → ice ×0.75, corrosiveHull → poison ×0.75);
 *  conductiveHull → lightning ×1.5 total. */
export function elementMultiplier(typeIdx: number, mutation: number, el: ElementId): number {
  let m = ENEMY_TYPES[typeIdx]?.elementMul[el] ?? 1;
  if (mutation) {
    if (el === 'fire' && (mutation & MutationFlag.fireCore)) m = MUTATION_PARAMS.fireCore.resist;
    else if (el === 'ice' && (mutation & MutationFlag.frostCore)) m = MUTATION_PARAMS.frostCore.resist;
    else if (el === 'poison' && (mutation & MutationFlag.corrosiveHull)) m = MUTATION_PARAMS.corrosiveHull.resist;
    else if (el === 'lightning' && (mutation & MutationFlag.conductiveHull)) m = MUTATION_PARAMS.conductiveHull.weakness;
  }
  return m;
}

export function rollMutation(rng: Rng, allowedIds: string[], tierMax: number, count: number): number {
  let mask = 0;
  let excluded = 0;
  for (let roll = 0; roll < count; roll++) {
    let selected: MutationDef | undefined;
    let candidates = 0;
    for (const def of MUTATIONS) {
      if (def.tier > tierMax || (def.flag & excluded) !== 0 || (allowedIds.length > 0 && !allowedIds.includes(def.id))) continue;
      if (++candidates === 1 || rng.int(1, candidates) === 1) selected = def;
    }
    if (!selected) break;
    mask |= selected.flag;
    excluded |= selected.flag;
    for (const id of selected.excludes) excluded |= MutationFlag[id];
  }
  return mask;
}
