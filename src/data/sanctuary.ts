import { RESEARCH, researchIds, type Research } from './research';

// 광장 중앙을 원점으로 한다. +z는 화면 아래쪽이다.
export const SITES = {
  crystal: { name: '기억의 수정', x: 0, z: 0, reach: 4.7, height: 3.8 },
  portal: { name: '차원의 문', x: 12, z: 6.3, reach: 4.9, height: 6.3 },
  library: { name: '대서고', x: -21, z: -10.5, reach: 4.8, height: 4.6 },
  workshop: { name: '마도 공방', x: 21, z: -10.5, reach: 4.8, height: 4.6 },
  tower: { name: '마법사의 탑', x: 0, z: -24, reach: 5, height: 3.65 },
} as const;
export type Site = keyof typeof SITES;
export const siteIds = Object.keys(SITES) as Site[];

// 각 시설의 첫 모습부터 최종 외형까지 연구에 누적 투자한 파편으로 결정한다.
export const RESTORE_PATH = {
  crystal: [[0,'수정의 씨앗'],[10,'기억의 고리'],[80,'수정 정원'],[260,'공명 첨탑'],[500,'별의 궤도']],
  portal: [[0,'차원문'],[40,'쌍둥이 봉화'],[180,'천체의 관문']],
  library: [[0,'무너진 서가'],[20,'야외 열람실'],[50,'대서고'],[200,'날개 달린 서고']],
  workshop: [[0,'버려진 실험실'],[60,'간이 작업대'],[120,'마도 공방'],[320,'왕립 의상실']],
  tower: [[0,'무너진 문'],[90,'수호 관문'],[165,'기록 보관탑'],[240,'마법사의 탑'],[600,'천문 관측탑']],
} as const satisfies Record<Site, readonly (readonly [number,string])[]>;

export const RESTORATION = siteIds.flatMap(site => RESTORE_PATH[site].slice(1)
  .map(([cost,name],i) => ({ site, cost, name, level:i+2 }))).sort((a,b)=>a.cost-b.cost);

export function siteLevel(site:Site, spent:number) {
  let level=1;
  const path=RESTORE_PATH[site];
  while (level<path.length && spent>=path[level][0]) level++;
  return level;
}

export function restorationHint(spent:number) {
  const next=RESTORATION.find(r=>spent<r.cost);
  return next ? `다음 복원 · ${SITES[next.site].name} ${next.level}단계  ${spent} / ${next.cost} 파편` : '성역 복원 완료';
}

export function investedShards(research: Research): number {
  let total = 0;
  for (const id of researchIds) {
    for (const price of RESEARCH[id].costs.slice(0, research[id] ?? 0)) total += price;
  }
  return total;
}

export function nearestSite(x: number, z: number): Site | undefined {
  let nearest: Site | undefined, best = Infinity;
  for (const id of siteIds) {
    const site = SITES[id], d = Math.hypot(x - site.x, z - site.z);
    if (d < best && d <= site.reach) { nearest = id; best = d; }
  }
  return nearest;
}

// 돌계단과 광장, 문 앞 테라스. 대시 중에도 같은 지형 경계를 적용한다.
export function plazaHeight(x: number, z: number): number {
  return Math.abs(x) < 5.3 ? Math.min(2.6, Math.max(0, (-15 - z) * .4)) : 0;
}
export function walkable(x: number, z: number): boolean {
  if (z < -15) return (Math.abs(x) < 4.1 && z > -22) ||
    (Math.abs(x)<5.2 && z<=-22 && z > -24.3);
  if (x*x + z*z < 2.56 ** 2) return false;
  if (Math.hypot(x-SITES.portal.x,z-SITES.portal.z)<3.14) return false;
  // 양옆 돌다리의 진행 방향과 가로 방향을 기준으로 난간과 건물을 검사한다.
  const along = (2*Math.abs(x)-z)/Math.sqrt(5), across = (Math.abs(x)+2*z)/Math.sqrt(5);
  if (along>14.8 && along<21.65 && Math.abs(across)<2.36) return true;
  if (along>20.65 && along<22.85 && Math.abs(across)<3.55) return true;
  if (Math.hypot(x,z)>15.3) return false;
  return !GARDENS.some(([gx,gz,r])=>Math.hypot(x-gx,z-gz)<r+.25);
}

export const GARDENS = [
  [-12.3,4.9,2.15], [-7.8,-11.5,1.72], [7.8,-11.5,1.72],
  [-9.2,10.4,1.8], [9.2,10.4,1.8], [13.3,-.9,1.42],
] as const;
