// [W4] Relics. Relics have no slot limit; a relic can be owned once.
//
// RULE FLAGS (ModPatch.rules → ctx.mods.rules, a Set: owning two sources of one flag never doubles it).
// Every flag below names the module that MUST read it. "W4 (done)" = already consumed inside src/sim/offers.ts hooks;
// everything else must be wired by the module owner / lead (`ctx.mods.rules.has('<flag>')`).
//
// | flag               | source(s)                          | consumer (module)                 | effect                                                                 |
// |--------------------|------------------------------------|-----------------------------------|------------------------------------------------------------------------|
// | burnSpreadsOnDeath | relic emberHeart                   | W2 deaths.ts (killEnemy)          | burning enemy dies → its remaining Burn spreads to ≤ 3 alive enemies within 3 m (applyStatus, combat stream) |
// | fastFreeze         | relic frostCrown                   | W3 statuses.ts (chill → freeze)   | Chill freezes at 0.7 accumulated instead of 1.0                         |
// | dashNova           | relic dashBoots                    | W4 (done) offers.ts onDash hook   | dash start releases a 3 m fire nova: 12 base dmg (scaled by mods via hitEnemy), burst 'dashNova' |
// | eliteCatalystUp    | relic catalystShard                | W2 deaths.ts (elite drops)        | non-guaranteed elite Catalyst drop odds ×1.5                            |
// | echoCast           | relic twinCast                     | W3 spells/index.ts (updateSpells) | after a successful cast, 15% chance (combat stream) to cast the same spell once more immediately |
// | fusionBoost        | relic fusionConvergence            | W3 combat.ts (hitEnemy)           | hits from tier 3–4 spells ×1.20 damage                                  |
// | evolveBoost        | relic evolutionTome                | W3 combat.ts (hitEnemy)           | hits from tier 1–2 spells ×1.20 damage                                  |
// | wideReactions      | passive reactionCatalyst Lv3       | W3 reactions.ts                   | reaction radius ×1.15 (normal target caps)                              |
// | levelVacuum        | passive lodestone Lv3              | W4 (done) offers.ts onLevelUp     | each level-up pulls every XP gem to the player (pickups.vacuumXp)        |
// | burnDuration       | character emberPilgrim             | W3 statuses.ts (applyStatus)      | Burn duration ×1.15                                                     |
// | longChill          | character frostArchivist           | W3 statuses.ts (applyStatus)      | Chill duration ×1.20                                                    |
// | longShock          | character stormWanderer            | W3 statuses.ts (applyStatus)      | Shock duration ×1.20                                                    |
//
// Non-rule stat fields are consumed as documented in defs.ts ModValues. Additionally consumed inside W4:
// shieldOnKill (offers.ts onKill hook → player.addShield), offerCards + luck (offers.ts), maxHp/moveSpeed/pickupRadius/
// dashCharges/armor (mods.ts writes PlayerRt). W1 must read regen, xpGain, dashCooldown, maxMana, manaRegen; W3 the
// combat stats and manaCost. (ultCharge was removed with the ultimate, casting model v2 2026-12-11.)
//
// One-shot grants (RELIC_GRANTS) are applied by mods.ts grantRelic at pickup; persistent max-HP multipliers
// (RELIC_MAX_HP_MULTIPLIERS) are applied in recomputeMods after flat maxHp.
import type { ModPatch, RelicDef } from './defs';

type Source = NonNullable<RelicDef['source']>;
const STANDARD: Source = ['chest', 'seal'];
const CURSED: Source = ['cursedAltar'];

function relic(id: string, nameKo: string, rarity: RelicDef['rarity'], patch: ModPatch, source: Source = STANDARD): RelicDef {
  const i18n = `relic.${id}`;
  return { id, nameKo, rarity, patch, i18n, source, lines: [`${i18n}.effect`] };
}

export const RELICS: Record<string, RelicDef> = {
  fourthCard: relic('fourthCard', '네 번째 카드', 2, { offerCards: 1 }),
  emberHeart: relic('emberHeart', '불꽃의 심장', 2, { elemDamage: { fire: 0.08 }, rules: ['burnSpreadsOnDeath'] }),
  stormEye: relic('stormEye', '폭풍의 눈', 1, { chains: 2 }),
  frostCrown: relic('frostCrown', '서리 왕관', 2, { rules: ['fastFreeze'] }),
  voidChalice: relic('voidChalice', '공허의 성배', 2, { lifesteal: 0.025 }),
  dashBoots: relic('dashBoots', '질주의 장화', 1, { dashCooldown: 0.12, rules: ['dashNova'] }),
  balanceScales: relic('balanceScales', '균형의 저울', 0, { damage: 0.16, maxHp: -12 }),
  glassCannon: relic('glassCannon', '유리 대포', 2, { damage: 0.4 }),       // + max HP ×0.7 (RELIC_MAX_HP_MULTIPLIERS)
  pilgrimLantern: relic('pilgrimLantern', '순례자의 등불', 0, { pickupRadius: 0.28, xpGain: 0.12 }),
  catalystShard: relic('catalystShard', '촉매 결정', 1, { rules: ['eliteCatalystUp'] }), // + 1 catalyst now
  twinCast: relic('twinCast', '이중 주문', 3, { rules: ['echoCast'] }),
  fusionConvergence: relic('fusionConvergence', '원소 수렴', 2, { rules: ['fusionBoost'] }),
  evolutionTome: relic('evolutionTome', '진화의 서', 2, { rules: ['evolveBoost'] }),
  wayfarerCompass: relic('wayfarerCompass', '길잡이 나침반', 0, { luck: 0.15 }),   // + 1 reroll, + 1 banish now
  quickeningSand: relic('quickeningSand', '가속의 모래', 1, { cooldown: 0.08, projSpeed: 0.15 }),
  wardStone: relic('wardStone', '수호석', 0, { armor: 0.06, shieldOnKill: 0.4 }),
  // Legendary tier — cursed altar only (choosing one also applies a curse cost, see offers.ts).
  cursedCrown: relic('cursedCrown', '저주받은 왕관', 3, { damage: 0.45, area: 0.22 }, CURSED),
  hollowScepter: relic('hollowScepter', '공허의 홀', 3, { cooldown: 0.2, projectiles: 1 }, CURSED),
  riftHourglass: relic('riftHourglass', '균열의 모래시계', 3, { duration: 0.3, reactionPotency: 0.4 }, CURSED),
};

/** Persistent max-HP multipliers applied after the flat HP modifiers. */
export const RELIC_MAX_HP_MULTIPLIERS: Partial<Record<string, number>> = { glassCannon: 0.7 };

/** Resources awarded once on acquisition (mods.ts grantRelic). */
export const RELIC_GRANTS: Partial<Record<string, { rerolls?: number; banishes?: number; catalysts?: number }>> = {
  catalystShard: { catalysts: 1 },
  wayfarerCompass: { rerolls: 1, banishes: 1 },
};
