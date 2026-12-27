import { BIND, keyLabel } from '../core/bindings';
import { touchDevice } from './touch';
import { spellName } from '../i18n';
import { saveStore } from './saveStore';
import type { Offer, PlayerState } from '../sim/api';
import { pairReactions, reactionName } from './reactionInfo';

// 일반 월드 생성기로 폭우와 연쇄 번개·화염구·해일을 함께 만날 수 있는 세계.
export const FIRST_WORLD = 'LUM-1071';

type Lesson = 'prologue' | 'move' | 'portal' | 'start' | 'cast' | 'xp' | 'level' | 'second' | 'dash' | 'mana'
  | 'react' | 'chest' | 'seal' | 'defeat' | 'research' | 'evolve' | 'fuse' | 'law';

export function journeyEnabled(): boolean {
  const { settings, meta } = saveStore;
  return settings.journey?.enabled ?? (!meta.runs && !meta.lastSeed && !meta.shards);
}
export function learned(step: Lesson): boolean {
  return saveStore.settings.journey?.learned?.includes(step) ?? false;
}
export function guiding(): boolean { return journeyEnabled() && !learned('seal'); }
export function needsPrologue(): boolean {
  // 이전 버전에서 이미 첫 여정을 시작했다면 도중에 서장을 끼워 넣지 않는다.
  return guiding() && !learned('prologue') && !learned('move') && !learned('portal') && !learned('start');
}
export function suggestResearch(): boolean {
  return journeyEnabled() && learned('defeat') && !learned('research') && saveStore.meta.shards > 0;
}

export function setJourney(enabled: boolean, restart = false): void {
  const learned = restart ? [] : saveStore.settings.journey?.learned ?? [];
  saveStore.setSettings({ journey: { enabled, learned } });
}

export function remember(...steps: Lesson[]): void {
  if (!journeyEnabled() || steps.every(learned)) return;
  const previous = saveStore.settings.journey?.learned ?? [];
  saveStore.setSettings({ journey: { enabled: true, learned: [...new Set([...previous, ...steps])] } });
}

export function control(code: string): string {
  if (touchDevice) {
    if (BIND.dash.includes(code)) return '스틱 두 번';
    if (BIND.interact.includes(code)) return '안내 터치';
    if (BIND.slots.includes(code)) return ['큰 버튼', '왼쪽 마법', '왼쪽 위 마법', '위쪽 마법'][BIND.slots.indexOf(code)];
  }
  return ({ Mouse0: '좌클릭', Mouse2: '우클릭', Mouse1: '휠 클릭' } as Record<string, string>)[code] ?? keyLabel(code);
}
export function slotKey(index: number): string { return control(BIND.slots[index]); }

// 실제 카드 중에서만 추천한다. 진화·융합 설명은 첫 봉인 뒤에도 각각 한 번만 보인다.
export function offerGuide(offer: Offer, player: PlayerState) {
  if (!journeyEnabled()) return;
  if (offer.reason === 'seal' && !learned('law')) {
    remember('law');
    return { text:'불씨를 꺼냈어! 어떤 세계 법칙을 깨울까? 이번 모험 내내 힘을 보태 줄 거야.' };
  }
  const fuse = offer.cards.find(c => c.kind === 'fuse' || c.kind === 'legendary');
  if (fuse && !learned('fuse')) {
    remember('fuse');
    return { key: fuse.key, text: '두 마법이 서로 울리고 있어. 하나로 엮어 볼래? 마법 칸도 하나 비게 돼.' };
  }
  const evolve = offer.cards.find(c => c.kind === 'evolve');
  if (evolve && !learned('evolve')) {
    remember('evolve');
    return { key: evolve.key, text: '진화하면 한층 강해져. 이 마법으로 융합하려면 진화를 미뤄 둬.' };
  }
  if (!guiding()) return;
  if (offer.reason === 'chest') {
    if (!learned('chest')) {
      remember('chest');
      return { text: '유물은 이번 모험이 끝날 때까지 힘을 보태 줘.' };
    }
    return;
  }
  if (offer.reason !== 'levelUp' || learned('level')) return;
  remember('level');
  for (const c of offer.cards) {
    if (c.kind !== 'newSpell') continue;
    for (const s of player.spells) {
      const pair = pairReactions(s.id, c.id, s.level, c.toLevel)[0];
      if (pair) return { key: c.key, text: `원소가 하나 더 돌아왔어! ${spellName(pair.primer)} → ${spellName(pair.trigger)} 순서로 써 봐. ‘${reactionName(pair.id)}’ 반응이 일어나!` };
    }
  }
  const choice = offer.cards.find(c => c.kind === 'spellLevel') ?? offer.cards.find(c => c.kind === 'newSpell');
  return { key: choice?.key, text: '원소가 하나 더 돌아왔어! 전투는 잠깐 멈췄으니까, 카드 한 장 천천히 골라 봐.' };
}
