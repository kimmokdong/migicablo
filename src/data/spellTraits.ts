// 각인과 도감이 공유하는 분류. 연출용 투사체·파생 파편은 주 발사 수에 포함하지 않는다.
export const TRAITS = {
  투사체: 'fireball frostLances hellfire blackFlame crystalConductor glacierLances plasmaOrb rimeSkimmer thunderDiscs',
  범위: 'fireball tidalWave miasma galeBlades stoneSpires prismRay umbralField gravityWell hellfire greatTsunami plagueSpores eyeOfStorm tectonicShift sanctumPrisms voidVeil singularity infernoTornado stormDeluge emSingularity thermalShock whiteout plagueFlood magmaEruption crystalGlacier artificialSun eventHorizon venomHurricane eclipse plasmaOrb steamGeyser meteorFall solarFocus blackFlame blazingBile abyssGate crystalConductor stasisHex auroraVeil thunderDiscs flashRail fungalColony sinkhole frozenTide waterspout mudGolem rainbowLens tidalLock cometOrbit telluricSurge toxicRadiance toxicCondensate duneWake mirage wailingGale vacuumCorridor sanctuaryMonolith graveGrasp',
  지속: 'miasma galeBlades prismRay umbralField gravityWell hellfire plagueSpores eyeOfStorm sanctumPrisms voidVeil singularity infernoTornado stormDeluge emSingularity thermalShock whiteout plagueFlood magmaEruption crystalGlacier artificialSun eventHorizon venomHurricane eclipse plasmaOrb steamGeyser solarFocus blackFlame abyssGate crystalConductor stasisHex auroraVeil thunderRavens fungalColony sinkhole frozenTide waterspout mudGolem rainbowLens tidalLock rimeSkimmer cometOrbit toxicCurrent plagueThralls toxicCondensate mirage vacuumCorridor sanctuaryMonolith graveGrasp',
  소환: 'infernoTornado artificialSun thunderRavens mudGolem plagueThralls mirage',
  연쇄: 'chainLightning arcLash stormDeluge emSingularity plasmaOrb thunderDiscs flashRail thunderRavens toxicCurrent telluricSurge',
};
const groups = new Map<string, string[]>();
for (const [tag, ids] of Object.entries(TRAITS)) for (const id of ids.split(' ')) {
  const tags = groups.get(id) ?? [];
  tags.push(tag); groups.set(id, tags);
}
export function spellTraits(id: string): readonly string[] { return groups.get(id) ?? []; }
export function isProjectile(id: string) { return spellTraits(id).includes('투사체'); }
export function shotCount(id: string, p: Readonly<Record<string, number>>) {
  return isProjectile(id) ? p.discs ?? p.skimmers ?? p.count ?? 1 : 0;
}
export function jumps(id: string, p: Readonly<Record<string, number>>) {
  return id === 'stormDeluge' ? p.arcMax ?? 6 : id === 'chainLightning' || id === 'arcLash' ? p.chains ?? 0 : 0;
}
export function pierces(id: string, p: Readonly<Record<string, number>>) {
  return id === 'frostLances' || id === 'glacierLances' ? p.pierce ?? 0 : 0;
}
