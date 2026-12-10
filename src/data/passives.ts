// [W4] Passives: 5 slots, Lv1–3. `levels[i]` is the CUMULATIVE patch at level i+1 (not a delta).
// Lv3 rule flags (reactionCatalyst 'wideReactions', lodestone 'levelVacuum') are documented with their consumers in
// the relics.ts header. levelLines[i] = i18n keys describing level i+1 (`passive.<id>.lv<n>`).
import type { ModPatch, PassiveDef } from './defs';

export const MAX_PASSIVE_SLOTS = 5;

function passive(id: string, nameKo: string, levels: [ModPatch, ModPatch, ModPatch]): PassiveDef {
  const i18n = `passive.${id}`;
  return { id, nameKo, i18n, maxLevel: levels.length, levels, levelLines: levels.map((_, i) => [`${i18n}.lv${i + 1}`]) };
}

export const PASSIVES: Record<string, PassiveDef> = {
  arcaneHaste: passive('arcaneHaste', '마력 가속', [{ cooldown: 0.08 }, { cooldown: 0.16 }, { cooldown: 0.24 }]),
  expansion: passive('expansion', '확장 술식', [{ area: 0.12 }, { area: 0.24 }, { area: 0.38 }]),
  persistence: passive('persistence', '지속의 인장', [
    { duration: 0.1, statusDuration: 0.08 }, { duration: 0.2, statusDuration: 0.16 }, { duration: 0.32, statusDuration: 0.26 },
  ]),
  multicast: passive('multicast', '분열 술식', [
    { projSpeed: 0.12 }, { projSpeed: 0.12, projectiles: 1 }, { projSpeed: 0.2, projectiles: 2 },
  ]),
  amplifier: passive('amplifier', '원소 증폭', [{ damage: 0.1 }, { damage: 0.22 }, { damage: 0.36 }]),
  resonantChain: passive('resonantChain', '연쇄 공명', [
    { chains: 1 }, { chains: 1, pierce: 1 }, { chains: 2, pierce: 2 },
  ]),
  reactionCatalyst: passive('reactionCatalyst', '반응 촉매', [
    { reactionPotency: 0.12, statusPotency: 0.08 }, { reactionPotency: 0.24, statusPotency: 0.16 },
    { reactionPotency: 0.38, statusPotency: 0.26, rules: ['wideReactions'] },
  ]),
  swiftstep: passive('swiftstep', '질풍 걸음', [
    { moveSpeed: 0.08, dashCooldown: 0.08 }, { moveSpeed: 0.16, dashCooldown: 0.16 },
    { moveSpeed: 0.24, dashCooldown: 0.24, dashCharges: 1 },
  ]),
  ward: passive('ward', '수호 결계', [
    { armor: 0.06 }, { armor: 0.12, shieldOnKill: 0.5 }, { armor: 0.2, shieldOnKill: 1 },
  ]),
  lodestone: passive('lodestone', '흡인석', [
    { pickupRadius: 0.15, xpGain: 0.06 }, { pickupRadius: 0.3, xpGain: 0.12 }, { pickupRadius: 0.5, xpGain: 0.2, rules: ['levelVacuum'] },
  ]),
  vitality: passive('vitality', '생명의 샘', [
    { maxHp: 12, regen: 0.15 }, { maxHp: 24, regen: 0.32 }, { maxHp: 40, regen: 0.55 },
  ]),
  deadeye: passive('deadeye', '치명 각인', [
    { critChance: 0.04, critMul: 0.05 }, { critChance: 0.08, critMul: 0.12 }, { critChance: 0.13, critMul: 0.25 },
  ]),
};
