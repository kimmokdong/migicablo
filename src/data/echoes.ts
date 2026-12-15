import type { MetaSave } from '../ui/types';
import { SEAL_ARENAS, type SealArena, type WorldData } from '../world/types';
import { RESTORATION, investedShards } from './sanctuary';

// 원소술사가 읽을 수 있는 순서. 시설의 실제 복원 비용을 기준으로 열리며 파편을 다시 쓰지 않는다.
const pages: Record<number, string> = {
  10: '오늘도 대답 없음. 내일은 조금 더 밝게 보내 볼까.',
  20: '비가 그쳤다. 젖은 책을 펼쳐 놓으니 네가 빌려 간 지도 한 장이 빈다. 돌아오면 연체료부터 받아야지.',
  40: '두 봉화 사이에 서 보았다. 한쪽에 불을 붙이자 다른 쪽이 가만히 대답했다. 너한테도 들리려나.',
  50: '책장 틈에서 옛 악보를 찾았다. 등불마다 다른 음을 냈구나. 그날 밤엔 악보에 없는 낮은 음이 섞여 있었다.',
  60: '네 장갑에 풀린 실을 꿰맸다. 엄지에 매듭이 두 개. 첫 번째는 너무 커서, 두 번째는 풀 줄을 몰라서.',
  80: '수정에 비친 내가 좀 작아 보였다. 기분 탓이겠지.',
  90: '오늘은 문 아래에 금을 그어 뒀다. 내일 아침에 다시 재 볼 거다. 어제 그은 금에는 날개 끝도 닿지 않았다.',
  120: '북쪽 다리의 등잔을 고쳤다. 매일 아침 네가 먼저 건너고 나는 불이 닿는 데까지만 배웅했지. 이번엔 끝까지 가 보고 싶다.',
  165: '탑의 출입부에 네가 떠난 날이 남아 있다. 네 손목시계로는 고작 사흘. 그 아래에는 겨울마다 내가 눌러 그린 눈꽃이 줄지어 있다.',
  180: '문이 처음으로 안쪽에서 울렸다. 바람 소리 사이로 내 이름을 부르는 소리가 났다. 그 뒤론 문 앞에서 잔다.',
  200: '원소술사단의 기록 한 줄. “수정이 기억을 따라 다시 빚은 사람은 그날 떠난 사람과 같은가?” 뒷장은 비어 있다.',
  240: '탑에 올라 등불들을 세었다. 끊어진 길마다 작은 빛이 하나씩. 멀리서 보니 우리가 붙잡은 불씨들이 별자리가 됐다.',
  260: '수정의 옛 이름은 기록의 등불. 잊지 않으려고 새겨 둔 것들이 빛을 만나면 제 모습을 되찾는다. 무너진 서고도, 네 장갑의 매듭도.',
  320: '네가 좋아하던 노래를 흥얼거리다가 멈췄다. 첫 소절이 생각나지 않는다. 분명 어제까지는 알았는데.',
  500: '빛바랜 마지막 쪽. “오늘은 남은 걸 다 보낼 거야. 내가 못 보게 되더라도, 넌 길만 찾으면 돼.”',
  600: '관측탑에서 그 낮은 음을 다시 들었다. 오래전 잊힌 세계가 우리 등불에 대답하고 있었다. 그쪽에도 누군가가 기다리고 있다.',
};
export const JOURNAL = RESTORATION.map(r => ({ ...r, text: pages[r.cost] }));
export const ECHOES: Record<SealArena,string> = {
  plaza: '…누군가, 와 주었구나. 광장의 불씨를 네게 맡긴다.',
  rift: '바깥 등불이 꺼질 때, 바람 아래서 우리와 똑같은 노래가 들렸어.',
  flood: '아이들은 다 건너갔다. 물이 더 차기 전에 이곳의 불씨를 봉인한다.',
  prism: '수정에 낯선 도시가 비쳤다. 사라진 지 오래인 저들의 이름을 누가 기억할까.',
  pass: '협곡 너머로 불빛이 하나 더 간다. 저쪽에 아직 누군가 살아 있어.',
};

// 일반 월드 생성기의 고정 시드. 네 재앙을 찾아 무작위로 다시 시작할 필요가 없다.
export const REGIONS = [
  { id:'shatteredGuardian', seed:'LAMP-100', text:'깨진 투구 안에서 원소술사단의 인장이 나왔다. 마지막까지 다리를 지킨 사람이었다.' },
  { id:'elementalEngine', seed:'LAMP-101', text:'멎은 기관의 바늘이 모두 바깥을 가리킨다. 등불의 빛은 균열 너머로 흘러갔다.' },
  { id:'rampantSun', seed:'LAMP-102', text:'태양 속에서 작은 불씨들이 쏟아졌다. 잃어버린 섬 하나하나의 빛이었다.' },
  { id:'dimensionalCollapse', seed:'LAMP-104', text:'균열이 닫히기 직전, 수많은 목소리가 겹쳐 들렸다. “우리 이름을 불러 줘.”' },
];
export interface Story {
  echoes: SealArena[];
  regions: string[];
  pending?: boolean;
  welcomed?: boolean;
  ending?: boolean;
}
export function storyState(s?: Story): Story {
  return {
    echoes: SEAL_ARENAS.filter(k => Array.isArray(s?.echoes) && s.echoes.includes(k)),
    regions: REGIONS.map(r=>r.id).filter(k => Array.isArray(s?.regions) && s.regions.includes(k)),
    pending:s?.pending===true, welcomed:s?.welcomed===true, ending:s?.ending===true,
  };
}
export function recordEcho(m: MetaSave, kind: SealArena) {
  const s = m.story ??= storyState();
  if (!s.echoes.includes(kind)) s.echoes.push(kind);
}
export function canFinish(m: MetaSave) {
  return investedShards(m.research) >= JOURNAL[JOURNAL.length-1].cost &&
    SEAL_ARENAS.every(k=>m.story?.echoes.includes(k)) && REGIONS.every(r=>m.story?.regions.includes(r.id));
}
export function recordReturn(m: MetaSave, boss: string, won: boolean) {
  const s = m.story ??= storyState();
  s.pending = true;
  if (!won) return;
  if (boss === 'echoCore' && canFinish(m)) s.ending = true;
  if (REGIONS.some(r=>r.id===boss) && !s.regions.includes(boss)) s.regions.push(boss);
}
export function greeting(m: MetaSave) {
  if (!m.story?.pending) return '';
  if (!m.story.welcomed) return '어서 와. …이 말, 이제 몇 번이고 할 수 있겠다.';
  if (m.story.ending) return '어서 와. 오늘은 어떤 얘기부터 적어 둘까?';
  if (canFinish(m)) return '어서 와. 저기 봐, 등불들이 균열 한가운데까지 이어졌어.';
  const n=investedShards(m.research);
  return n>=500 ? '어서 와. 이번엔 내가 덜 기다렸다?' : n>=80 ? '또 왔네. …아니, 잘 왔어.' : '괜찮아? 다친 데 없지?';
}
export function lightStage(spent:number) { return spent>=240 ? 2 : spent>=50 ? 1 : 0; }
export const FINAL_SEED = 'ECHO-000';
export const CORE_PATTERNS = ['sealEcho','solarFlare','riftTear','conduitLash','orbitalCrush','mirrorRift'];
export function finaleWorld(w:WorldData):WorldData {
  return { ...w, calamity:{ ...w.calamity, type:'echoCore', aspect:'light', patterns:[...CORE_PATTERNS] } };
}
