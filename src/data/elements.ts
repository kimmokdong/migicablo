// The ten elements. Colours follow docs/ART_DIRECTION.md §3 (linear-ish sRGB hex; VFX may push HDR).

export type ElementId = 'fire' | 'water' | 'ice' | 'lightning' | 'poison' | 'wind' | 'earth' | 'light' | 'dark' | 'gravity';

export interface ElementDef {
  id: ElementId; index: number;
  nameKo: string; nameEn: string;
  core: number; secondary: number; dark: number;   // hex colours
  statusKo: string;
}

export const ELEMENTS: Record<ElementId, ElementDef> = {
  fire:      { id: 'fire',      index: 0, nameKo: '화염', nameEn: 'Fire',      core: 0xffb84a, secondary: 0xff5a1f, dark: 0x5a1206, statusKo: '연소' },
  water:     { id: 'water',     index: 1, nameKo: '물',   nameEn: 'Water',     core: 0x4fc3f7, secondary: 0xd8f6ff, dark: 0x0b4a6b, statusKo: '습윤' },
  ice:       { id: 'ice',       index: 2, nameKo: '얼음', nameEn: 'Ice',       core: 0xbeebff, secondary: 0x6fc8ff, dark: 0x1c4f7a, statusKo: '빙결' },
  lightning: { id: 'lightning', index: 3, nameKo: '번개', nameEn: 'Lightning', core: 0xe9e4ff, secondary: 0x7c6cff, dark: 0x2a1f7a, statusKo: '감전' },
  poison:    { id: 'poison',    index: 4, nameKo: '독',   nameEn: 'Poison',    core: 0x9be23c, secondary: 0xd9f25a, dark: 0x2f4a12, statusKo: '중독' },
  wind:      { id: 'wind',      index: 5, nameKo: '바람', nameEn: 'Wind',      core: 0xd8fff2, secondary: 0x8fe8cf, dark: 0x2f6b5c, statusKo: '밀어내기' },
  earth:     { id: 'earth',     index: 6, nameKo: '대지', nameEn: 'Earth',     core: 0xc98b4b, secondary: 0xe6c27a, dark: 0x3a2716, statusKo: '경직' },
  light:     { id: 'light',     index: 7, nameKo: '빛',   nameEn: 'Light',     core: 0xfff3b0, secondary: 0xffd35a, dark: 0x8a6a1c, statusKo: '정화' },
  dark:      { id: 'dark',      index: 8, nameKo: '암흑', nameEn: 'Dark',      core: 0x9d4edd, secondary: 0x1a0b2e, dark: 0x0a0414, statusKo: '저주' },
  gravity:   { id: 'gravity',   index: 9, nameKo: '중력', nameEn: 'Gravity',   core: 0xff7ae0, secondary: 0x2b1b6b, dark: 0x120a33, statusKo: '흡인' },
};
export const ELEMENT_IDS: ElementId[] = ['fire', 'water', 'ice', 'lightning', 'poison', 'wind', 'earth', 'light', 'dark', 'gravity'];

/** Canonical key for an unordered element pair, e.g. pairKey('wind','fire') === 'fire+wind' (ordered by element index). */
export function pairKey(a: ElementId, b: ElementId): string {
  return ELEMENTS[a].index <= ELEMENTS[b].index ? `${a}+${b}` : `${b}+${a}`;
}
