// 도감과 같은 설명을 사용하고, 레시피의 원소를 실제 일반 마법 ID로 변환한다.
import { BASE_SPELL_BY_ELEMENT, CAST_PROFILES, EVOLUTIONS, FUSIONS, MANA, SPELLS } from '../../src/data/spells';
import { ELEMENTS } from '../../src/data/elements';
import { STATUS } from '../../src/data/reactions';
import { KO } from '../../src/i18n/ko';

const inputNames={rapid:'연사',tap:'단발',sustained:'지속',channel:'집중'};
export function situationCard(id:string){
  const spell=SPELLS[id],recipe=Object.values(FUSIONS).find(f=>f.result===id);
  const base=EVOLUTIONS.find(e=>e.to===id)?.from;
  const parents=recipe?[BASE_SPELL_BY_ELEMENT[recipe.a]!,BASE_SPELL_BY_ELEMENT[recipe.b]!]:base?[base]:[];
  const desc=KO['spell.'+id+'.desc']||KO['spell.'+id+'.lv1'];
  if(!desc||parents.some(p=>!SPELLS[p])||parents.length!==(spell.tier>=3?2:spell.tier===1?1:0))
    throw Error('도감 설명 또는 마법 조합 확인 '+id);
  return {desc,parents,...effectStats(id),input:inputNames[CAST_PROFILES[id].input],
    elements:spell.elements.map(k=>({name:ELEMENTS[k].nameKo,color:'#'+ELEMENTS[k].core.toString(16).padStart(6,'0')})),
    detail:KO['spell.'+id+'.lv'+spell.maxLevel]};
}

// 비교표는 일반 마법 Lv.5, 진화·융합은 완성 단계를 사용한다.
// 중괄호는 마법 레벨 표의 키다. 행동 코드에 고정된 주기와 조건은 해당 효과 옆에 적는다.
const effectLines:Record<string,string[]>={
  fireball:['폭발 피해|{dmg} · 반경 {radius}m','거대 화염구|{greatEvery}발마다 {greatDmg}','거대 폭발 반경|{greatR}m','불씨 지대|{pool}초','화염 고리|{ring}초'],
  tidalWave:['파도 피해|{dmg}','진행 거리|{reach}m','파도 속도|초당 {speed}m','두 번째 파도|{second}초 뒤','웅덩이|반경 {puddleR}m · {puddleLife}초'],
  frostLances:['창 피해|{dmg}','관통|{pierce}회','파편|{splinter}개 · 피해 {shardDmg}','빙하 창|{glacierEvery}발마다 {glacierDmg}','빙하 파편|{glacierShard}개'],
  chainLightning:['첫 타격 피해|{dmg}','번개 수|{bolts}줄기','연쇄|{chains}회 · 반경 {jumpR}m','연쇄 피해 유지|{falloff%}','갈래 확률|{fork%}','낙뢰|{skyEvery}회마다 {skyDmg}'],
  miasma:['중독 부여|{tick}초마다 {stacks}중첩','중독 만료|{poisonTime}초','만료 폭발|중첩당 {burst}','구름 반경|{radius}m','구름 지속|{life}초','생성 지속|{dur}초','중첩 상한|{stackCap}'],
  galeBlades:['회전 접촉 피해|{contact}','회전 칼날|{count}개','회전 반경|{radius}m','지속시간|{dur}초','재타격 간격|{rehit}초','회오리 피해|{cycloneDmg}'],
  stoneSpires:['솟구침 피해|{dmg}','발동 지연|{delay}초','여진|{aftershock}초 뒤','보조 송곳|{ring}개 · 피해 {ringDmg}','기둥 유지|{pillar}초'],
  prismRay:['광선 피해|{tick}초마다 {dmg}','광선 길이|{reach}m','광선 폭|{width}m','광선 수|2줄기'],
  umbralField:['장판 피해|{tick}초마다 {dmg}','반경|{radius}m','이동 속도 감소|{slow%}','잔류 시간|{linger}초'],
  gravityWell:['중력장|{count}개 · {life}초','흡인 반경|{radius}m','흡인 중 피해|0.5초마다 {tickDmg}','붕괴 피해|{dmg} · 반경 {implR}m','대상당 추가 피해|{perEnemy}','연결선 피해|초당 {tetherDps}'],
  hellfire:['폭발 피해|{dmg} · 반경 {radius}m','불구덩이|반경 {pitR}m · {pitLife}초','불구덩이 상한|{maxPits}개','발화 조건|열기 {combustAt}중첩','발화 기본 피해|{combust}'],
  glacierLances:['얼음 창|{count}발 · 각각 {dmg}','관통|{pierce}회','냉기|{chill}중첩','파편|{shards}개 · 각각 {shardDmg}','파편 사거리|{shardRange}m'],
  arcLash:['첫 타격 피해|{dmg}','번개 수|{bolts}줄기','연쇄|{chains}회 · 반경 {jumpR}m','갈래 확률|{fork%}','메아리 지연|{echo}초','메아리 연쇄|{echoChain}회'],
  greatTsunami:['해일 피해|{dmg}','이동 거리|{reach}m','정예·보스 첫 충돌|{crash}배','파도 붕괴 피해|기본의 {breaker%}','역류 피해|기본의 {backDmg%}','역류 거리|{backwash}m','웅덩이 유지|{puddleLife}초'],
  plagueSpores:['중독 부여|{tick}초마다 {stacks}중첩','자취 맥동|{pulse}초마다 +2중첩','구름 만료 폭발|중첩당 {burst}','중독 만료|{poisonTime}초','생성 지속|{dur}초','구름 반경|{radius}m','포자 지속|{sporeDur}초','폭발 구름|반경 {burstR}m · {burstLife}초','최대 중첩|{stackCap}'],
  eyeOfStorm:['회전 접촉 피해|{contact}','회전 칼날|{count}개 · {dur}초','기본 반경|{radius}m','투척 피해|{throwDmg}','투척 거리|{throwRange}m','회오리 피해|{cycloneDmg}'],
  tectonicShift:['중심 피해|{dmg} · 반경 {radius}m','솟구침 지연|{delay}초','균열 피해|{lineDmg}','균열 길이|{lineLen}m','외곽 송곳|{ring}개 · 피해 {ringDmg}'],
  sanctumPrisms:['광선 하나|{tick}초마다 {dmg}','광선 수|{beams}개','광선 길이|{reach}m','프리즘 위치|전방 {prismAt}m'],
  voidVeil:['장판 피해|{tick}초마다 {dmg}','반경|{radius}m','이동 속도 감소|{slow%}','그림자|{shades}개 · {shadeLife}초','그림자 공격|{shadeDmg}','그림자 폭발|{shadeBurst}'],
  singularity:['흡인 반경|{radius}m · {life}초','흡인 중 피해|0.5초마다 {tickDmg}','붕괴 피해|{dmg} · 반경 {implR}m','궤도 파편|{orbit}개 · 피해 {orbitDmg}','방출 피해|{debrisDmg}'],
  infernoTornado:['중심 피해|{tick}초마다 {dmg}','지속시간|{life}초','흡인 반경|{pullR}m','불길 유지|{trailLife}초','방출 피해|{ejectDmg}'],
  stormDeluge:['낙뢰 피해|한 줄기 {dmg}','낙뢰 주기|{interval}초마다 {bolts}줄기','폭우|반경 {radius}m · {life}초','전도 피해|낙뢰의 {arc%}','전도 범위|{arcR}m · 최대 {arcMax}명'],
  emSingularity:['연결 피해|0.25초마다 {dmg}','연결선 피해|0.25초마다 {lineDmg}','연결 범위|{reach}m','극성 반전|{flip}초 뒤','방전 피해|{discharge}','연결당 추가 피해|{perTether}'],
  thermalShock:['냉각 피해|{dmg} · 반경 {radius}m','가열 피해|{delay}초 뒤 {heatDmg}','균열 기본 피해|{fracture}','파편|{shards}개 · 각각 {shard}','불구덩이|반경 {pitR}m · {pitLife}초'],
  whiteout:['전선 피해|{dmg}','진행 거리|{travel}m','전선 폭|{width}m','밀착 피해|{pinned}','실명|{blind}초'],
  plagueFlood:['침수 피해|0.5초마다 {dmg}','지속시간|{life}초','침수 구역|기본 {cells}개 · 반경 {cellR}m','처치로 확산|최대 +{deathCells}개','범람|{riseAt}초 뒤','범람 피해|중독당 침수 피해의 {risePerStack%}','독 중첩 상한|{stackCap}','잔류 수역|{residue}초'],
  magmaEruption:['분출 피해|{dmg}','분화구|{vents}개','화산탄 피해|{bombDmg}','화쇄류 피해|{pyro}'],
  crystalGlacier:['벽 성장 피해|{growDmg}','빙벽 조각|{segments}개 · {life}초','가두기|{encase}초','압착 피해|{smash}','얼음 가시|{spike}','산산조각 피해|{shatter}'],
  artificialSun:['태양 지속|{life}초','행성|{planets}개 · 피해 {planetDmg}','광선 피해|0.5초마다 {rayDmg}','플레어|{flareEvery}초마다 {flare} × 1.5','종료 코로나|3초간 초당 {coronaDps}'],
  eventHorizon:['흡인 반경|{dilation}m · {life}초','사건의 지평선|반경 {horizon}m','기본 피해|0.5초마다 {dmg}','정예 피해|기본의 35% + 최대 체력 3% (상한 150)','일반 적 소멸|체력·보호막 합 {threshold%} 이하','종료 폭발|{hawking}'],
  venomHurricane:['회전 팔|{arms}개 · {life}초','기본 접촉 피해|{dmg}','기존 중독 1중첩당|피해 +25%','최대 보너스|8중첩에 +200%','타격 시 중독|+{stacks}중첩','회전 속도|초당 {spin}°'],
  eclipse:['지속시간|{life}초','그림자 피해|0.5초마다 {umbraDmg}','코로나 피해|0.5초마다 {coronaDmg}','외곽 반경|{corona}m','폭발 피해|{flare}'],
  plasmaOrb:['구체|{count}개 · 피해 {dmg}','구체 속도|초당 {speed}m','반사 한도|{bounces}회','반사 1회당|피해 +8%','과충전 기본 피해|{over}'],
  steamGeyser:['룬 수|{runes}개','룬 대기 시간|최대 {life}초','분출 피해|{dmg}','증기 기둥|2초간 초당 {colDps}','물보라 피해|{splash}'],
  meteorFall:['착탄 대기|{tele}초','충돌 피해|{dmg} · 반경 {radius}m','정예·보스 직격|충돌 피해 {crush}배','파편|{frags}개 · 각각 {frag}','불구덩이 유지|{pitLife}초'],
  solarFocus:['거울|{mirrors}개','초점 피해|0.2초마다 {dmg}','집중 보너스|초당 +10% · 최대 +100%','거울 광선|0.25초마다 {rayDmg}','과열 폭발|2초 이상 집중 후 {heat}'],
  blackFlame:['충돌 피해|{dmg}','흑염 기본 피해|초당 {bf}','전이|{leapR}m 내 {leaps}명','전이 회복|1 HP · 초당 최대 3','6단계 영혼 폭발|{soul}'],
  blazingBile:['분사 피해|0.3초마다 {dmg}','분사 각도|{angle}°','분사 거리|{reach}m','점화 주기|{wave}초','점화 기본 피해|{ign}','중독 1중첩당|점화 피해 +4'],
  abyssGate:['방출 피해|{dmg}','지속시간|{life}초','흡인 반경|{current}m','수용 한도|{cap}명','정예·보스 수압|초당 방출 피해의 {bigCurrent%}','충돌 피해|{collide}','출구 물기둥|1명 이상 이동 시','물기둥 피해|{geyser} × (0.25 + 수용률 × 1.25)'],
  crystalConductor:['창 충돌 피해|{dmg} · 반경 2.2m','명중 시 냉기|1중첩 · 3초','전도탑 설치|4발마다 1개','전도탑 한도|{pylons}개 · 각 {pylonLife}초','연결 거리|최대 9m','울타리 피해|0.25초마다 {fence}','동시 피격 한도|일반 2회 · 보스 1회','파동 피해|2초마다 {pulse}','만료 시 파열|{shatter} · 반경 3m','일반 적 빙결|0.8초'],
  stasisHex:['정지 반경|{radius}m','일반 적 정지|{stasis}초','저장 피해|0.5초마다 {dmg}','해제 피해 배율|일반 {mul}배 · 정예 1.15배','종료 폭발|{nova}'],
  auroraVeil:['장막|{arc}° · {life}초','통과 피해|{dmg}','반사 피해|{refl}','반사 관통|{pierce}회','파동 피해|2초마다 {ripple}'],
  thunderDiscs:['원반 수|{discs}개','원반 피해|{dmg}','비행 거리|편도 {out}m','전류 피해|0.2초마다 {arcDmg}'],
  flashRail:['충전 시간|{charge}초','광선 수|{rails}줄기','광선 피해|{dmg}','광선 크기|길이 {length}m · 폭 {width}m','갈래 피해|기본의 {fork%}'],
  thunderRavens:['뇌조 수|{ravens}마리','지속시간|{life}초','급강하 기본 피해|{dmg}','폭풍 피해|{storm}'],
  fungalColony:['씨앗|{seeds}개','추가 발아 확률|{sprout%}','군락 지속|{life}초','포자 분출 피해|{dmg}','만료 폭발|독 중첩당 3 · 최대 60'],
  sinkhole:['구덩이|{pits}개 · 반경 {radius}m','유지 시간|{life}초','추락 반경|{fallR}m','분출 피해|{eject}','닫힐 때 피해|{close}','날아간 적 충돌|{thrown}'],
  frozenTide:['파도 피해|{dmg}','범위|{angle}° · {reach}m','빙판 지속|{life}초','충돌 기본 피해|{coll}','균열 피해|{crack}'],
  waterspout:['물기둥|{columns}개 · {life}초','반경|{radius}m','회전 피해|0.5초마다 {dmg}','정예·보스|회전 피해 {grind}배','낙하 기본 피해|{slam}','붙잡은 적 1명당|+{perHeld} · 최대 +100'],
  mudGolem:['기본 체력|{hp} HP','경과 1분당|체력 +{hpMin}','소환 유지|{life}초','첫 내려치기|소환 {firstSlam}초 후','내려치기 피해|1.5초마다 {dmg}','내려치기 범위|90° · 4m','진흙 감속|40%'],
  rainbowLens:['광선 수|{rays}줄기','광선 피해|0.1초마다 {dmg}','광선 길이|{reach}m'],
  tidalLock:['장판 반경|{radius}m','지속시간|{life}초','밀물·썰물 전환|{period}초마다','충돌 피해|{coll}','물마루 피해|{crest}'],
  rimeSkimmer:['활강체|{skimmers}개','통과 피해|{dmg}','통과 횟수|{passes}회','흔적 지속|{trail}초'],
  cometOrbit:['혜성 수|{comets}개','지속시간|{life}초','한 바퀴|{period}초','접촉 피해|{dmg}','파동 피해|{pulse}'],
  toxicCurrent:['번개 수|{bolts}줄기','기본 피해|{dmg}','첫 감염|기본의 72% · 중독 {seed}중첩','자동 방전|{chargeStacks}중첩 또는 {overload}초','방전 피해|기본의 75% + 소모 중첩당 {perStack%}','중독 소모|대상당 최대 3중첩','연쇄 상한|{cap}명','감염·방전 처치|가까운 두 적 중 미감염 대상에게 중독 3중첩'],
  telluricSurge:['갈래|{heads}개','기본 피해|{dmg}','중계 피해|{relay}','송곳 피해|{spire}'],
  toxicRadiance:['영역|반경 {radius}m · {life}초','파동 피해|1.2초마다 {dmg}','소형 파동 피해|{mini}','5번째 파동 융해|{melt}'],
  plagueThralls:['저주 대상|최대 {hexN}명','직접 저주|중독 {hexStacks}중첩','노예의 저주|중독 4중첩','노예 상한|{thralls}마리','소환 유지|{thrallLife}초','노예 접촉 피해|초당 {thrallDps}','소멸 폭발|{burst}','부패 피해 배율|정예 {rot}배 · 보스 {bossRot}배'],
  toxicCondensate:['응축 범위|반경 6m','응축 시간|{life}초','영역 피해|0.5초마다 {dmg}','응축핵 기본 피해|{coreDmg}'],
  duneWake:['지속시간|{life}초','이동 시 모래언덕|1.5m마다 생성','정지 시 모래언덕|0.5초마다 생성','모래 감속|35%','순차 돌풍|2초마다 각 {dmg}','마지막 모래폭풍|반경 6m · 3초','모래폭풍 피해|0.5초마다 {storm}'],
  mirage:['분신 수|{mirages}개','분신 지속|{life}초','분신 내구도|피격 {hits}회','돌풍 피해|{gust}','섬광 피해|{flash} · 반경 {flashR}m'],
  wailingGale:['바람 피해|{dmg}','범위|{angle}° · {reach}m','공포|{fear}초','충돌 피해|{coll}'],
  vacuumCorridor:['회랑 수|{corridors}개','길이|{length}m','기본 피해|{dmg}','잔류 기류 피해|초당 {wakeDps}'],
  sanctuaryMonolith:['성역|반경 {radius}m · {life}초','설치 피해|{slam}','영역 피해|0.5초마다 {dmg}','성역 안 회복|0.5초마다 1 HP','받는 피해 감소|20%','광선 피해|{beam}','붕괴 피해|{topple}'],
  graveGrasp:['손 개수|최대 {hands}개','솟아오를 때 피해|{dmg}','속박|일반 {root}초 · 정예 0.5초','끌어내리기 피해|{drag}','일반 적 처형|체력 {exec%} 이하'],
};

export function effectStats(id:string){
  const s=SPELLS[id],lv=s.levels[s.maxLevel-1],profile=CAST_PROFILES[id];
  const mana=profile.mana[Math.min(profile.mana.length,s.maxLevel)-1];
  const stats:string[][]=[];
  if(profile.input==='channel'){
    stats.push(['초당 마나',String(mana)],['시작 조건',MANA.channelMin+' 이상']);
  }else{
    stats.push([profile.input==='rapid'?'발당 마나':'시전 마나',String(mana)],
      [profile.input==='rapid'?'발사 간격':profile.input==='sustained'?'종료 후 대기':'재사용 대기',lv.cd+'초']);
  }
  if(id==='crystalConductor')stats.push(['사거리',profile.range+'m']);
  if(profile.aim==='point')stats.push(['지정 거리',profile.range+'m']);
  const lines=effectLines[id];
  if(!lines||!Number.isFinite(mana))throw Error('마법 수치 누락 '+id);
  const effects=lines.map(line=>{
    const [label,pattern]=line.split('|');
    const value=pattern.replace(/\{(\w+)(%?)\}/g,(_,key:string,pct:string)=>{
      if(key==='contact')return String(lv.dmg*lv.count/3);
      if(key==='poisonTime')return String(STATUS.poison.duration);
      if(!Number.isFinite(lv[key]))throw Error('마법 수치 누락 '+id+'.'+key);
      return pct?Number((lv[key]*100).toFixed(2))+'%':String(lv[key]);
    });
    return [label,value];
  });
  return {stats,effects};
}
