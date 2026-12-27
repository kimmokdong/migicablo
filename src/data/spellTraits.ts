// 주력은 조준·명중·유지 방식 중 플레이를 가장 크게 바꾸는 한 가지다.
// 마스터 시점의 보조 특성까지 모두 적용한다. 연출용 파편은 기본 발사 수에 넣지 않는다.
const missiles = 'fireball frostLances hellfire glacierLances plasmaOrb blackFlame crystalConductor thunderDiscs rimeSkimmer';
const waves = 'tidalWave greatTsunami whiteout frozenTide';
const beams = 'prismRay sanctumPrisms rainbowLens flashRail';
export const PRIMARY_TRAITS = {
  발사: [missiles, waves, beams].join(' '),
  연쇄: 'chainLightning arcLash stormDeluge emSingularity toxicCurrent telluricSurge plagueSpores plagueFlood fungalColony blazingBile',
  범위: 'stoneSpires umbralField gravityWell tectonicShift voidVeil singularity thermalShock magmaEruption meteorFall solarFocus stasisHex toxicCondensate wailingGale vacuumCorridor graveGrasp',
  지속: 'miasma galeBlades eyeOfStorm infernoTornado crystalGlacier artificialSun eventHorizon venomHurricane eclipse steamGeyser abyssGate auroraVeil thunderRavens sinkhole waterspout mudGolem tidalLock cometOrbit toxicRadiance plagueThralls duneWake mirage sanctuaryMonolith',
};
export const TRAITS = {
  발사: PRIMARY_TRAITS.발사,
  연쇄: PRIMARY_TRAITS.연쇄 + ' plasmaOrb crystalConductor thunderDiscs flashRail thunderRavens blackFlame wailingGale',
  범위: PRIMARY_TRAITS.범위 + ' fireball frostLances chainLightning miasma galeBlades hellfire glacierLances arcLash plagueSpores eyeOfStorm infernoTornado stormDeluge emSingularity plagueFlood crystalGlacier artificialSun eventHorizon venomHurricane eclipse plasmaOrb steamGeyser blackFlame abyssGate crystalConductor auroraVeil thunderDiscs fungalColony sinkhole frozenTide waterspout mudGolem tidalLock cometOrbit telluricSurge toxicRadiance plagueThralls duneWake mirage sanctuaryMonolith tidalWave greatTsunami whiteout prismRay sanctumPrisms rainbowLens flashRail blazingBile',
  지속: PRIMARY_TRAITS.지속 + ' fireball tidalWave frostLances stoneSpires gravityWell hellfire greatTsunami singularity stormDeluge thermalShock plasmaOrb meteorFall blazingBile crystalConductor flashRail rimeSkimmer toxicCondensate vacuumCorridor plagueSpores plagueFlood fungalColony frozenTide',
  관통: 'frostLances glacierLances',
  소환: 'infernoTornado artificialSun thunderRavens mudGolem plagueThralls mirage',
};
const groups = new Map<string, string[]>();
for (const [tag, ids] of Object.entries(PRIMARY_TRAITS)) {
  for (const id of ids.split(' ')) groups.set(id, [tag]);
}
for (const [tag, ids] of Object.entries(TRAITS)) for (const id of ids.split(' ')) {
  const tags = groups.get(id);
  if (tags && tags[0] !== tag) tags.push(tag);
}
export function spellTraits(id: string): readonly string[] { return groups.get(id) ?? []; }
export function spellTraitLabel(id: string): string {
  const [main, ...extra] = spellTraits(id);
  return main ? '주력 ' + main + '형' + (extra.length ? '  /  ' + extra.join(' · ') : '') : '';
}
const projectiles = new Set(missiles.split(' '));
const waveIds = new Set(waves.split(' '));
export function launchUnit(id: string) { return isProjectile(id) ? '발' : waveIds.has(id) ? '회' : '줄기'; }
export function isProjectile(id: string) { return projectiles.has(id); }
export function isLaunch(id: string) { return spellTraits(id).includes('발사'); }
export const SPREAD_EFFECTS: Record<string, string> = {
  blackFlame: '흑염 전염', plagueSpores: '포자 전파', plagueFlood: '수역 확산',
  fungalColony: '버섯 번식', blazingBile: '연쇄 폭발', wailingGale: '공포 전이',
};
// 확산은 연쇄 보너스 +100%까지 반영해 각인과 유물 중첩 시에도 증식 상한을 지킨다.
export function spreadPower(chains: number) { return Math.min(1, Math.max(0, chains)); }
// 연쇄 횟수를 직접 늘릴 수 없는 전류·분기형 마법도 마스터 피해 보너스는 받는다.
export function chainMasteryBonus(id: string): number {
  const tags = spellTraits(id);
  return tags.includes('연쇄') || tags.includes('관통') ? 0.2 : 0;
}
export function shotCount(id: string, p: Readonly<Record<string, number>>) {
  if (isProjectile(id)) return p.discs ?? p.skimmers ?? p.count ?? 1;
  if (id === 'prismRay' || id === 'sanctumPrisms') return p.prism ? Math.max(2, p.beams ?? 3) : p.twin ? 2 : 1;
  if (id === 'rainbowLens') return p.rays ?? 7;
  if (id === 'flashRail') return p.rails ?? 1;
  // 전방 물결만 센다. 자연 발생하는 후속 파도, 역류, 후방 눈보라, 빙판은 복제하지 않는다.
  return isLaunch(id) ? 1 : 0;
}
// 무지개 렌즈는 가운데부터 빈 공간을 채운다. 기존 색과 방향은 고정하며 전투와 렌더러가 공유한다.
export function lensRayPosition(index: number, base: number): number {
  if (base < 2) return 0.5;
  if (index < base) return index / (base - 1);
  const gaps = base - 1, k = index - base;
  const gap = (Math.floor(gaps / 2) + (k % 2 ? -1 : 1) * Math.ceil(k / 2) + gaps) % gaps;
  return (gap + (k < gaps ? 0.5 : 0.25)) / gaps;
}
export function jumps(id: string, p: Readonly<Record<string, number>>) {
  return id === 'stormDeluge' ? p.arcMax ?? 6 : id === 'chainLightning' || id === 'arcLash' ? p.chains ?? 0 : 0;
}
export function pierces(id: string, p: Readonly<Record<string, number>>) {
  return id === 'frostLances' || id === 'glacierLances' ? p.pierce ?? 0 : 0;
}
