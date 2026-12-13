import type { Poi, SealArena } from '../world/types';
import type { SimApi, SpellSlotView } from '../sim/api';
import { SPELLS } from '../data/spells/index';
import { ENEMY_TYPES } from '../data/enemies';
import { SEAL_PACKS } from '../data/sealPacks';
import { spellName, t } from '../i18n/index';

export const ARENA_COLORS: Record<SealArena, string> = {
  plaza: '#ffce71', rift: '#81efbe', flood: '#73dafa', prism: '#deb0ff', pass: '#ff9976',
};

// 융합 마법은 두 원소 중 일부만 지형에 전달하므로 실제 반응을 일으키는 주문을 구분한다.
const conductive = ['chainLightning', 'arcLash', 'stormDeluge', 'emSingularity', 'crystalConductor', 'flashRail', 'telluricSurge'];
const waterSpells = new Set([...conductive, 'frostLances', 'glacierLances', 'thermalShock', 'whiteout', 'crystalGlacier',
  'frozenTide', 'stasisHex', 'rimeSkimmer', 'plagueFlood', 'venomHurricane', 'toxicRadiance', 'rainbowLens', 'mudGolem']);
const crystalSpells = new Set([...conductive, 'prismRay', 'sanctumPrisms', 'artificialSun', 'eclipse', 'toxicRadiance',
  'stoneSpires', 'tectonicShift', 'magmaEruption', 'crystalGlacier', 'graveGrasp', 'sanctuaryMonolith', 'sinkhole']);

export function matchesArena(kind: SealArena, spell: Pick<SpellSlotView, 'id'>): boolean {
  const tags = SPELLS[spell.id]?.tags ?? [];
  switch (kind) {
    case 'plaza': return tags.some(tag => ['aoe', 'zone', 'nova', 'orbit'].includes(tag));
    case 'rift': return tags.includes('knockback');
    case 'flood': return waterSpells.has(spell.id);
    case 'prism': return crystalSpells.has(spell.id);
    case 'pass': return tags.some(tag => ['line', 'pierce', 'beam', 'wave'].includes(tag));
  }
}

export function arenaHint(kind: SealArena): string { return t('arena.' + kind + '.hint'); }
export function arenaName(kind: SealArena): string { return t('arena.' + kind); }
export function arenaWarden(kind: SealArena): string { return t('arena.warden', { skill: t('arena.' + kind + '.warden') }); }
export function arenaEscorts(kind: SealArena): string {
  const [a, b] = SEAL_PACKS[kind].escorts;
  return ENEMY_TYPES[a].nameKo + (a === b ? ' ×2' : ' · ' + ENEMY_TYPES[b].nameKo);
}

export function arenaMatches(kind: SealArena, sim: SimApi | null): string {
  return sim?.player.spells.filter(s => matchesArena(kind, s)).map(s => spellName(s.id)).join(' · ') ?? '';
}

export function arenaDirection(p: Poi, sim: SimApi): string {
  const x = p.x - sim.player.x, z = p.z - sim.player.z;
  const arrow = '↑↗→↘↓↙←↖'[(Math.round(Math.atan2(x, -z) * 4 / Math.PI) + 8) % 8];
  return t('arena.direction', { arrow, n: Math.round(Math.hypot(x, z)) });
}
