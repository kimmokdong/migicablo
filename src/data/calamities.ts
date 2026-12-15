import type { ElementId } from './elements';

// 생성과 전투에서 같은 기술 목록을 쓴다. 앞의 둘은 월드 시드로 고른 선행 패턴이다.
export const CALAMITIES: Record<string, { aspects: ElementId[]; patterns: string[] }> = {
  shatteredGuardian: { aspects: ['earth', 'lightning', 'ice', 'gravity'], patterns: ['fragmentRain', 'ringSweep', 'shardLance', 'orbitalCrush', 'sealEcho'] },
  rampantSun: { aspects: ['fire', 'light'], patterns: ['solarFlare', 'coronaRing', 'sunspotMines', 'prominenceBeam', 'heatDome'] },
  dimensionalCollapse: { aspects: ['dark', 'gravity', 'poison'], patterns: ['riftTear', 'voidSpiral', 'phaseBlink', 'eventHorizon', 'mirrorRift'] },
  elementalEngine: { aspects: ['fire', 'water', 'ice', 'lightning', 'poison', 'wind', 'earth', 'light', 'dark', 'gravity'], patterns: ['pistonSlam', 'elementCycle', 'conduitLash', 'overloadVent', 'gearStorm'] },
};
// 수호자를 기준으로 같은 경로에서 비교한 접촉·패턴 피해 배율. 체력과 무적 시간은 공통이다.
export const CALAMITY_PRESSURE:Record<string,{touch:number;skill:number}>={
  echoCore:{touch:.81,skill:1.16},
  shatteredGuardian:{touch:.84,skill:.95},
  rampantSun:{touch:1.07,skill:1.26},
  dimensionalCollapse:{touch:.81,skill:1.23},
  elementalEngine:{touch:.79,skill:1},
};
export const WARDS = ['aegisShell', 'regenCore', 'elementalVeil', 'hasteSigil', 'broodCrown', 'reflectPrism'];


export const WARD_INFO: Record<string, [string, string]> = {
  aegisShell: ['수호의 장막', '시작 시 최대 체력의 5%만큼 보호막 · 18초마다 최대 5회 재생'],
  regenCore: ['재생의 핵', '6초마다 최대 체력의 0.6% 회복 · 최대 12회'],
  elementalVeil: ['원소의 장막', '재앙과 같은 원소의 피해 25% 감소'],
  hasteSigil: ['가속의 문양', '공격 사이 대기 시간 15% 감소'],
  broodCrown: ['군체의 왕관', '14초마다 강화된 부하 2마리 소환'],
  reflectPrism: ['반사의 수정', '피격 시 플레이어를 향해 반격 광선 · 재사용 6초'],
};
export interface BossWard { key: string; seal?: number }
export const PATTERN_TIPS: Record<string,string> = {
  fragmentRain:'수정비 · 낙하지점에서 이탈', ringSweep:'대지의 파동 · 청록색 틈으로 이동',
  shardLance:'수정 창 · 세 갈래 길 사이로', orbitalCrush:'궤도 강타 · 빈 부채꼴로 이동', sealEcho:'봉인 메아리 · 균열 사이로',
  solarFlare:'태양의 날개 · 두 불길 사이로', coronaRing:'코로나 · 밝은 틈으로 이동', sunspotMines:'흑점 지뢰 · 어두운 자국 주의',
  prominenceBeam:'홍염 광선 · 회전 방향 확인', heatDome:'열기 장막 · 안쪽으로 이동',
  riftTear:'차원 절단 · 평행선 사이로', voidSpiral:'공허 나선 · 나선 밖으로',
  phaseBlink:'위상 도약 · 낙하지점에서 이탈', eventHorizon:'사건의 지평선 · 바깥으로 대시', mirrorRift:'거울 균열 · 두 광선 사이로',
  pistonSlam:'피스톤 강타 · 팔이 멈추면 옆으로 회피', elementCycle:'원소 전환 · 파동의 틈으로',
  conduitLash:'전선 채찍 · 회전 방향 확인', overloadVent:'과부하 배출 · 십자 범위 주의', gearStorm:'톱니 폭풍 · 원 사이로',
};
export const STRIKE_TIPS:Record<string,string>={
  crystalOrbit:'수정 공전 · 수정 안쪽으로 파고들기',
  solarDive:'불사조 급강하 · 날개를 접으면 옆으로 회피',
  voidClasp:'공허의 아귀 · 끌리기 전에 앞뒤로 대시',
  pistonSlam:PATTERN_TIPS.pistonSlam,
  pincerSweep:'전류 집게 · 팔 안쪽으로 파고들기',
};
export const PATTERN_KEYS = Object.keys(PATTERN_TIPS);
export const FORMS: Record<string, { color:number; light:number; hint:string }> = {
  echoCore:{ color:0xffcb72, light:0x93fff9, hint:'네 재앙의 기술이 이어집니다. 두 손이 모일 때 앞뒤로 피하고 바닥의 틈을 찾으세요.' },
  shatteredGuardian:{ color:0xb18aff, light:0xf5d8ff, hint:'공전하는 수정 안쪽으로 파고들고 파동의 틈을 통과하세요.' },
  rampantSun:{ color:0xff8638, light:0xffed99, hint:'급강하는 옆으로 피하고 열기 장막이 오면 중앙으로 모이세요.' },
  dimensionalCollapse:{ color:0x8460ee, light:0x67e3ff, hint:'두 손이 모이면 앞뒤로 빠지고 끌려갈 때 대시를 쓰세요.' },
  elementalEngine:{ color:0x51dbc1, light:0xffda78, hint:'피스톤이 바닥에 박히면 피해가 35% 증가합니다. 이때 반격하세요.' },
};
