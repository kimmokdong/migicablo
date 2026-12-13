// [W4] Characters. `patch.rules` holds the one-rule trait of each character (consumers listed in relics.ts header).
// 일반 플레이는 세계 관측 후 3개 중 하나를 고른다. startSpell은 빠른 실행 및 시뮬레이션용 기본값이다.
// `ultimate` is deprecated (the ultimate was removed); it stays only so the character screen compiles.
import type { CharacterDef } from './defs';

export const CHARACTERS: Record<string, CharacterDef> = {
  /** 재의 순례자 — trait: Burn duration +15% (rule 'burnDuration'). Starts with fireball (tap, mana). */
  emberPilgrim: {
    id: 'emberPilgrim', nameKo: '재의 순례자', i18n: 'character.emberPilgrim', element: 'fire', startSpell: 'fireball',
    baseHp: 100, moveSpeed: 6.5, ultimate: 'overload', patch: { rules: ['burnDuration'] },
  },
  /** 서리 기록관 (locked) — trait: Chill duration +20% (rule 'longChill'). Starts with frostLances (rapid). */
  frostArchivist: {
    id: 'frostArchivist', nameKo: '서리 기록관', i18n: 'character.frostArchivist', element: 'ice', startSpell: 'frostLances',
    baseHp: 108, moveSpeed: 6.2, ultimate: 'overload', patch: { rules: ['longChill'] },
  },
  /** 폭풍 방랑자 (locked) — trait: Shock duration +20% (rule 'longShock'). Starts with chainLightning (rapid). */
  stormWanderer: {
    id: 'stormWanderer', nameKo: '폭풍 방랑자', i18n: 'character.stormWanderer', element: 'lightning', startSpell: 'chainLightning',
    baseHp: 92, moveSpeed: 6.8, ultimate: 'overload', patch: { rules: ['longShock'] },
  },
};
export const DEFAULT_CHARACTER = 'emberPilgrim';

/** Initial availability for the character-select UI. Saves may unlock the remaining entries. */
export const LOCKED_CHARACTERS: ReadonlySet<string> = new Set(['frostArchivist', 'stormWanderer']);
