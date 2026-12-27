// Builds docs/GAME_MANUAL.html — the player manual — from the game's own data tables and Korean strings, so the numbers
// in the manual are the numbers in the game. Prose is written here; every table is generated.
// Usage: npx tsx tools/docs/build_manual.ts   (screenshots: node tools/docs/shots.mjs first)
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { SPELLS, CAST_PROFILES, EVOLUTIONS, FUSIONS } from '../../src/data/spells/index';
import { MANA } from '../../src/data/spells/cast';
import { spellTraitLabel } from '../../src/data/spellTraits';
import { PASSIVES, MAX_PASSIVE_SLOTS } from '../../src/data/passives';
import { RELICS } from '../../src/data/relics';
import { LAW_IDS, WORLD_LAWS } from '../../src/data/worldLaws';
import { ENEMY_TYPES, MUTATIONS } from '../../src/data/enemies';
import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../../src/data/elements';
import { CHARACTERS, LOCKED_CHARACTERS } from '../../src/data/characters';
import { DIRECTOR, OBJECTIVES, CALAMITY, difficultyXpMultiplier, sealHpMultiplier } from '../../src/data/director';
import { BALANCE, xpNext } from '../../src/data/balance';
import { RESEARCH } from '../../src/data/research';
import { STATUS, COMBAT } from '../../src/data/reactions';
import { reactionDesc } from '../../src/ui/reactionInfo';
import { OFFER_TUNING } from '../../src/sim/offers';
import { DEFAULT_KEYS, keyLabel } from '../../src/core/bindings';
import { t, has, formatLine, spellName } from '../../src/i18n/index';
import { WEATHER, MANA_PHASE } from '../../src/data/environment';

/** Weather sentence with its numbers filled from data — the same parameters as `weatherText` in src/ui/glossary.ts
 *  (that module pulls in DOM code, so the manual builder repeats the small parameter table here). */
function weatherDesc(w: string): string {
  const rule = (WEATHER as Record<string, Record<string, number>>)[w] ?? {};
  const p: Record<string, string | number> = {
    prism: spellName('prismRay'), tidal: spellName('tidalWave'), miasma: spellName('miasma'), umbral: spellName('umbralField'),
    well: spellName('gravityWell'), spires: spellName('stoneSpires'),
    phaseCdPct: Math.round((1 - MANA_PHASE.cooldown) * 100), phaseDmgPct: Math.round((MANA_PHASE.damage - 1) * 100),
  };
  for (const [k, v] of Object.entries(rule)) { p[k] = v; p[`${k}Pct`] = Math.round(Math.abs(v - 1) * 100); p[`${k}Abs`] = Math.abs(v); }
  return has(`weather.${w}.desc`) ? t(`weather.${w}.desc`, p) : '';
}
import type { ModPatch, SpellDef } from '../../src/data/defs';

const esc = (s: unknown): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
const num = (v: number): string => (Math.round(v * 100) / 100).toString();
const pct = (v: number): string => `${Math.round(v * 100)}%`;
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const el = (e: ElementId): string => `<span class="el" style="--c:${hex(ELEMENTS[e].core)}">${esc(ELEMENTS[e].nameKo)}</span>`;
const key = (k: string): string => `<kbd>${esc(k)}</kbd>`;
const K = (a: keyof typeof DEFAULT_KEYS): string => key(keyLabel(DEFAULT_KEYS[a]));
const img = (name: string): string => {
  const p = resolve('docs/screenshots', `manual_${name}.jpg`);
  return existsSync(p) ? `data:image/jpeg;base64,${readFileSync(p).toString('base64')}` : '';
};
const fig = (name: string, caption: string, marks: Array<[number, number, number]> = []): string => {
  const src = img(name); if (!src) return '';
  return `<figure><div class="shot"><img src="${src}" alt="${esc(caption)}">${marks.map(([n, x, y]) => `<i class="mk" style="left:${x}%;top:${y}%">${n}</i>`).join('')}</div><figcaption>${esc(caption)}</figcaption></figure>`;
};
const table = (head: string[], rows: string[][], cls = ''): string =>
  `<div class="tw"><table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const note = (kind: 'now' | 'plan' | 'tip' | 'warn', html: string): string => {
  const label = { now: '현재 빌드', plan: '계획 (아직 없음)', tip: '요령', warn: '주의' }[kind];
  return `<aside class="note ${kind}"><b>${label}</b><div>${html}</div></aside>`;
};

// ── data helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────
const FRACTION = new Set(['damage', 'cooldown', 'area', 'duration', 'projSpeed', 'critChance', 'critMul', 'statusPotency', 'statusDuration',
  'reactionPotency', 'moveSpeed', 'armor', 'pickupRadius', 'dashCooldown', 'xpGain', 'lifesteal', 'manaCost', 'luck',
  'projectiles', 'projectileWidth', 'chains', 'pierce']);
const BONUS_LABEL: Record<string, string> = { cooldown: 'statBonus.cooldown', armor: 'statBonus.armor' };
function patchText(p: ModPatch): string {
  const out: string[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (k === 'rules') { for (const r of v as string[]) out.push(has(`rule.${r}`) ? t(`rule.${r}`) : r); continue; }
    if (k === 'elemDamage') { for (const [e, m] of Object.entries(v as Record<string, number>)) out.push(`${ELEMENTS[e as ElementId].nameKo} 피해 +${pct(m)}`); continue; }
    const label = t(BONUS_LABEL[k] ?? `stat.${k}`), n = v as number;
    out.push(`${label} ${FRACTION.has(k) ? '+' + pct(n) : k === 'regen' || k === 'manaRegen' ? '+' + num(n) + '/초' : '+' + num(n)}`);
  }
  return out.join(' · ');
}
const lv = (xs: number[]): string => { const a = xs[0], b = xs[xs.length - 1]; return a === b ? num(a) : `${num(a)} → ${num(b)}`; };
const INPUT_KO: Record<string, string> = { rapid: '연사', tap: '단발', channel: '집중', sustained: '지속' };
const AIM_KO: Record<string, string> = { direction: '방향', point: '지점', none: '조준 없음' };

function spellCard(s: SpellDef): string {
  const prof = CAST_PROFILES[s.id];
  const isCh = prof?.input === 'channel', isSu = prof?.input === 'sustained';
  const mana = prof ? prof.mana.slice(0, s.levels.length) : [0];
  // base spells: Lv1–5; evolved / fused spells are ONE complete form (no levels): its parts as plain feature lines
  const lines = s.tier >= 1
    ? s.levelLines.flat().map((l) => `<li>${esc(formatLine(l))}</li>`).join('')
    : s.levelLines.map((ls, i) => `<li><b>Lv${i + 1}</b> ${esc(ls.map(formatLine).join(' · '))}</li>`).join('');
  const desc = has(`spell.${s.id}.desc`) ? t(`spell.${s.id}.desc`) : '';
  const st = s.statuses.map((x) => t(`status.${x}`)).join(', ');
  const tierName = s.tier === 0 ? '기본' : s.tier === 3 ? '융합' : s.tier === 4 ? '전설' : '진화';
  return `<article class="spell" style="--c:${hex(ELEMENTS[s.elements[0]].core)};--c2:${hex(ELEMENTS[s.elements[s.elements.length - 1]].core)}">
  <header><h4>${esc(s.nameKo)}</h4><span class="tags">${s.elements.map(el).join('')}<span class="tag">${tierName}</span></span></header>
  <p class="small">${esc(spellTraitLabel(s.id))}</p>
  ${desc ? `<p>${esc(desc)}</p>` : ''}
  <dl>
    <div><dt>입력 × 조준</dt><dd>${prof ? `${INPUT_KO[prof.input]} × ${AIM_KO[prof.aim]}` : '-'}</dd></div>
    <div><dt>마나</dt><dd>${mana.every((m) => m === 0) ? '없음' : isCh ? `초당 ${lv(mana)}` : lv(mana)}</dd></div>
    <div><dt>재사용 대기</dt><dd>${isCh ? '없음 (누르는 동안 유지)' : `${lv(s.levels.map((l) => l.cd))}초${isSu ? ' (효과가 끝난 뒤부터)' : ''}`}</dd></div>
    <div><dt>피해</dt><dd>${lv(s.levels.map((l) => l.dmg))}</dd></div>
    <div><dt>사거리</dt><dd>${prof ? num(prof.range) : num(s.range)}m</dd></div>
    <div><dt>거는 상태</dt><dd>${st || '-'}</dd></div>
  </dl>
  ${s.groundOnly ? '<p class="small">지면 마법 — 떠 있는 적에게는 피해가 절반입니다.</p>' : ''}
  <ul class="levels">${lines}</ul>
</article>`;
}

const all = Object.values(SPELLS);
const base = all.filter((s) => s.tier === 0);
const evolved = all.filter((s) => s.tier === 1 || s.tier === 2);
const fused = all.filter((s) => s.tier === 3);
const INPUTS = ['rapid', 'tap', 'channel', 'sustained'], AIMS = ['direction', 'point', 'none'];
const cell = (id: string): string => { const pr = CAST_PROFILES[id]; return pr ? `${INPUT_KO[pr.input]}&nbsp;×&nbsp;${AIM_KO[pr.aim]}` : '-'; };
const byInput = (i: string, list: SpellDef[] = base): string => list.filter((x) => CAST_PROFILES[x.id]?.input === i).map((x) => esc(x.nameKo)).join(', ') || '—';
const grid = (list: SpellDef[]): string => table(['', '방향', '지점', '조준 없음'], INPUTS.map((i) => [`<b>${INPUT_KO[i]}</b>`,
  ...AIMS.map((a) => list.filter((x) => CAST_PROFILES[x.id]?.input === i && CAST_PROFILES[x.id]?.aim === a).map((x) => esc(x.nameKo)).join(' · ') || '—')]));
const d0 = DIRECTOR.difficulties[0], d1 = DIRECTOR.difficulties[1], d2 = DIRECTOR.difficulties[2];
const sealGoal = `${d0.requiredSeals}개(붕괴 ${d2.requiredSeals}개)`;
const FAMILY = ['crystal', 'wisp', 'guardian', 'rift', 'construct', 'collapse'] as const;
const famMul = (f: string): Partial<Record<ElementId, number>> => ENEMY_TYPES.find((e) => e.family === f)?.elementMul ?? {};
const weak = (m: Partial<Record<ElementId, number>>, w: boolean): string => ELEMENT_IDS.filter((e) => (m[e] ?? 1) !== 1 && ((m[e] ?? 1) > 1) === w).map(el).join('') || '-';
const WEATHERS = ['clear', 'rain', 'gale', 'coldSnap', 'heatWave', 'fog', 'lowGravity', 'manaStorm', 'crystalResonance', 'dimensionalRift'];
const TODS = ['dusk', 'dawn', 'noon', 'blueNight', 'starNight', 'eclipse', 'manaStorm'];
const PATTERNS = ['centralPlaza', 'splitIsles', 'canyon', 'openRuins', 'crystalDense'];
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// ── sections ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const S: Array<{ id: string; title: string; html: string }> = [];
const sec = (id: string, title: string, html: string): void => { S.push({ id, title, html }); };

sec('about', '이 설명서에 대해', `
<p>이 문서는 <b>${today} 기준 빌드</b>가 실제로 어떻게 동작하는지를 설명합니다. 표의 숫자는 게임 데이터에서 그대로 뽑아 만들었으므로 게임 안의 숫자와 같습니다.</p>
<p>지금 빌드는 <b>조작 시제품</b>입니다. 한 판을 처음부터 끝까지(타이틀 → 봉인 → 재앙 → 결과) 할 수 있지만, 내용물은 최종 기획의 일부만 들어 있습니다. 그래서 이 문서는 세 가지 표시를 씁니다.</p>
${note('now', '지금 빌드에서만 해당하는 사정(임시 수치, 미완성 부분)을 알려 줍니다.')}
${note('plan', '기획에는 있지만 아직 게임에 없는 것입니다. 게임에서 찾아도 나오지 않습니다.')}
${note('tip', '알아 두면 편한 플레이 요령입니다.')}
<p><b>1~16장은 지금 빌드의 동작</b>입니다. 봉인 보상으로 고르는 세계 법칙은 5장에서 확인할 수 있습니다. 2026-12-11에 정한 새 시전 체계(입력 방식 4종과 조준 3종, 기본 마법 재배치, 궁극기 삭제, 자동 술식 각인, 시작 마법, 마나 회복, 원소 10개의 1단계 진화, 융합 45종, 융합 접근성)는 이 빌드에 들어가 있습니다. <b>17장에서는 개발 중인 설계</b>를 다룹니다.</p>
<p>실행: 프로젝트 폴더에서 <code>npm run build</code> 후 <code>npm run preview</code> → 브라우저에서 <code>http://127.0.0.1:4173/</code>. 마우스와 키보드가 필요합니다.</p>`);

sec('overview', '1. 한눈에 보기', `
<p><b>아르카노바 (ARCANOVA) — 부서진 세계의 메아리</b>는 위에서 내려다보는 3D 마법 액션 로그라이트입니다. 하늘에 뜬 폐허 <b>황혼의 부유 유적</b>에 떨어져, 몰려오는 적을 마법으로 쓰러뜨리며 강해지고, 봉인 장치를 가동해 세계의 중심에 있는 <b>재앙</b>(보스)을 쓰러뜨리면 승리합니다.</p>
<ul>
<li><b>한 판은 약 20분입니다.</b> 20:00이 되면 세계가 붕괴하기 시작해 더 버티기 어려워집니다.</li>
<li><b>세계는 하나지만 판마다 다시 만들어집니다.</b> 지형, 날씨, 시간대, 등장하는 적, 쓸 수 있는 원소가 시드(세계 번호)에 따라 달라집니다. 같은 시드를 넣으면 같은 세계가 나옵니다.</li>
<li><b>마법은 직접 조준해서 씁니다.</b> 주문 칸 4개가 각각 마우스 버튼과 키에 묶여 있고, 마우스 커서가 조준점입니다.</li>
<li><b>마법과 각인은 한 판 동안 유지됩니다.</b> 경험치로 레벨을 올리고 카드에서 마법과 각인을 고르세요. 기억의 파편으로 연구한 능력은 다음 판에도 이어집니다.</li>
</ul>
${table(['', '조건'], [
  ['<b>승리</b>', `봉인 장치 ${sealGoal} 가동 → 중심 마력 기관 진입 → 재앙 처치`],
  ['<b>패배</b>', '생명력이 0이 됨'],
])}`);

sec('start', '2. 시작하기', `
<p>타이틀 화면에서 <b>새 세계로</b>를 누르면 순례자 선택 → 난이도 → 세계 관측 → 시작 마법 선택 → 전투 순으로 진행됩니다. 세계 관측 화면에서 날씨와 변화 예보, 시간대, 공명 원소, 주로 나오는 적과 지형물, 쓸 수 있는 원소를 확인하세요.</p>
<h3>타이틀 메뉴</h3>
${table(['항목', '하는 일'], [
  ['새 세계로', '무작위 시드로 새 판을 시작합니다.'],
  ['이전 세계 재도전', '마지막으로 했던 세계(같은 시드)를 다시 합니다.'],
  ['시드 입력', '원하는 글자를 시드로 넣습니다. 같은 글자 = 같은 세계. 지형뿐 아니라 적의 등장과 카드도 시드에서 나오므로, 같은 선택을 하면 같은 카드가 나옵니다.'],
  ['마법 도감 / 몬스터 도감', '지금까지 본 마법과 적의 기록입니다.'],
  ['기억 연구', '모은 기억의 파편을 사용해 모든 순례자의 능력과 시작 마법을 강화합니다.'],
  ['기록과 해금', '지난 판 기록과 해금 조건을 봅니다.'],
  ['설정', '그래픽, 소리, 조작(키 변경), 게임 플레이, 인터페이스, 데이터 초기화.'],
])}
<h3>순례자 (캐릭터)</h3>
${table(['이름', '원소', '생명력', '이동 속도', '고유 특성', '해금'], Object.values(CHARACTERS).map((c) => [
  `<b>${esc(c.nameKo)}</b>`, el(c.element), String(c.baseHp), `${c.moveSpeed}m/초`,
  c.id === 'emberPilgrim' ? '연소 지속 +15%' : c.id === 'frostArchivist' ? '냉기 지속 +20%' : '감전 지속 +20%',
  LOCKED_CHARACTERS.has(c.id) ? esc(t(`char.unlockHint.${c.id}`)) : '처음부터 사용 가능',
]))}
<p><b>시작 마법 고르기</b>에서 공명 원소를 포함한 기본 마법 3개를 비교합니다. 기상 효과와 적의 약점·저항, 지형물 활용법을 살펴보세요. Esc로 환경을 다시 확인해도 후보는 그대로입니다. 카드 클릭 또는 표시된 숫자 키로 하나를 고르면 1번 칸에 장착됩니다. 마법 탐색을 연구하면 네 번째 후보가 추가되고, 기초 마법을 연구하면 선택한 마법만 Lv.2로 시작합니다.</p>
${note('tip', '해금은 전투 결과를 정산할 때 적용됩니다. 서리 기록관은 얼음 원소가 포함된 융합마법으로도 해금할 수 있습니다.')}
<h3>난이도</h3>
<p>기본 경험치 배율은 난이도에 따라 한 판 내내 일정합니다. 봉인을 풀면 주변 경험치 결정을 흡수합니다. 각인·유물·연구의 경험치 보너스 합계는 난이도 배율에 곱합니다.</p>
${table(['난이도', '경험치 배율'], ([0, 1, 2] as const).map(d =>
  [esc(t('diff.' + d)), '×' + difficultyXpMultiplier(d).toFixed(2)]))}
${table(['난이도', '설명', '적 체력', '적 피해', '등장량', '그 밖의 차이', '해금'], [
  ['<b>순례</b>', esc(t('diff.0.desc')), `×${d0.hp}`, `×${d0.damage}`, `×${d0.budget}`, `생명력 초당 ${d0.regen} 회복 · 처음 ${d0.opening?.until}초는 적이 ${d0.opening?.alive}마리 이하이고 피해가 더 약함 · 강한 적이 ${d0.unlock}배 늦게 등장 · 재앙 체력 ×${d0.bossHp}`, '처음부터'],
  ['<b>시련</b>', esc(t('diff.1.desc')), `×${d1.startHp} → ×${d1.hp}`, `×${d1.damage}`, `×${d1.budget}`, '자연 회복 없음', '순례 승리'],
  ['<b>붕괴</b>', esc(t('diff.2.desc')), `×${d2.startHp} → ×${d2.hp}`, `×${d2.damage}`, `×${d2.budget}`, `자연 회복 없음 · 재앙 체력 ×${d2.bossHp}`, esc(t('diff.locked'))],
])}
<p>시련과 붕괴에서는 ${DIRECTOR.hpRamp.startMinute}~${DIRECTOR.hpRamp.endMinute}분에 새로 등장하는 적의 체력 배율이 올라갑니다. ${DIRECTOR.densityRamp.startMinute}~${DIRECTOR.densityRamp.endMinute}분에는 필드의 목표 적 수가 순례 대비 각각 ${pct(d1.lateDensity - 1)}, ${pct(d2.lateDensity - 1)}까지 늘어납니다. 재앙의 기본 공격 간격은 각각 ${pct(1 - d1.bossInterval)}, ${pct(1 - d2.bossInterval)} 짧아집니다.</p>
${note('tip', '처음이라면 <b>순례</b>로 시작하세요. 처음 45초 동안 조준과 이동을 익히고 첫 보관함을 찾아보세요.')}`);

sec('controls', '3. 조작', `
${table(['동작', '기본 키', '설명'], [
  ['이동', `${key('W')}${key('A')}${key('S')}${key('D')}`, '화면 기준 위·왼쪽·아래·오른쪽. 바꿀 수 없습니다.'],
  ['주문 1번 칸', K('slot1'), '누르는 법은 그 칸에 든 마법의 입력 방식에 따라 다릅니다 (아래 "입력 방식 4가지").'],
  ['주문 2번 칸', K('slot2'), ''],
  ['주문 3번 칸', K('slot3'), ''],
  ['주문 4번 칸', K('slot4'), ''],
  ['대시', K('dash'), `이동 방향으로 ${BALANCE.dashDistance}m를 순간 이동하듯 달립니다. 시작 후 ${BALANCE.dashInvuln}초 동안 무적. 재사용 ${BALANCE.dashCooldown}초.`],
  ['상호작용', K('interact'), '보관함과 샘을 포함한 모든 탐험 지점에서 안내가 뜰 때 누릅니다.'],
  ['자동 칸 켜기/끄기', `${key('1')} ~ ${key('4')}`, '자동 칸으로 열린 칸의 자동 시전을 켜거나 끕니다. 열리지 않은 칸의 번호를 누르면 "자동 칸이 아님"이 뜹니다. 바꿀 수 없습니다.'],
  ['일시 정지 / 빌드 보기', key('Esc'), '현재 마법·각인·유물을 보고, 주문 칸 순서를 바꾸고, 설정을 엽니다.'],
  ['카메라 확대·축소', '마우스 휠', '휠을 주문 키로 지정하면 그 방향은 시전에 쓰입니다.'],
])}
<p>궁극기는 없습니다. 예전의 원소 폭주(${key('F')})는 삭제되었습니다.</p>
<h3>조준 3가지</h3>
<p>마우스 커서가 가리키는 땅이 조준점입니다. 주문을 쓰면 캐릭터가 잠깐 그쪽을 바라봅니다. 마법마다 조준 방식이 정해져 있고, 방금 누른 마법에 맞는 표시가 땅에 그려집니다.</p>
${table(['조준', '어디서 일어나나', '땅에 그려지는 표시'], [
  ['<b>방향</b>', '캐릭터에서 커서 쪽으로 나갑니다 (탄, 물벽, 광선).', '사거리만큼의 조준선'],
  ['<b>지점</b>', '커서가 가리킨 땅에서 일어납니다. 커서가 사거리보다 멀면 사거리 끝에 맺힙니다. 허공을 찍으면 가장 가까운 땅으로 붙고, 붙을 땅이 없으면 "시전할 수 없는 곳".', '효과 범위만 한 원'],
  ['<b>조준 없음</b>', '내 주변에서 일어납니다. 커서 위치와 무관합니다.', '캐릭터 둘레의 고리'],
])}
<p>자동으로 적을 잡아 주는 조준은 없습니다. 연쇄 번개도 커서 방향으로 나가 처음 닿은 적부터 도약합니다.</p>
<h3>입력 방식 4가지</h3>
<p>마법은 입력 방식 하나와 조준 하나를 가집니다. 카드와 7장의 마법 목록에 "단발 × 방향"처럼 적혀 있습니다.</p>
${table(['입력 방식', '누르는 법', '무엇이 제한하나', '기본 마법'], [
  ['<b>연사</b>', '누르고 있으면 계속 나갑니다.', '짧은 재사용 대기만. 마나를 쓰지 않습니다.', byInput('rapid')],
  ['<b>단발</b>', '누를 때마다(또는 누르고 있으면 재사용 대기가 끝날 때마다) 한 번.', '시전할 때마다 마나. 해일처럼 재사용 대기가 긴 것도 있습니다.', byInput('tap')],
  ['<b>집중</b>', '<b>누르고 있는 동안만</b> 유지됩니다. 떼면 바로 멈춥니다.', `초당 마나. 재사용 대기 없음. 시작하려면 마나가 ${MANA.channelMin} 이상 있어야 하고, 마나가 0이 되면 끊깁니다.`, byInput('channel')],
  ['<b>지속</b>', '한 번 누르면 정해진 시간 동안 효과가 이어집니다.', '시전할 때 마나 + 긴 재사용 대기.', byInput('sustained')],
])}
<ul>
<li><b>지속형의 재사용 대기는 효과가 끝난 뒤부터 셉니다.</b> 효과가 도는 동안에는 다시 쓸 수 없고, 재사용 대기 감소를 아무리 쌓아도 항상 켜 둘 수는 없습니다.</li>
<li><b>집중하는 동안에도 다른 칸의 마법을 쓸 수 있습니다.</b> 한 버튼으로 암흑 영역을 붙잡고 다른 버튼으로 그 안에 쏘는 식입니다.</li>
<li>집중하는 동안에는 이동 속도가 ${pct(MANA.channelSlow)}로 느려집니다.</li>
</ul>
<h3>자동 칸</h3>
<p>자동 시전은 처음부터 다 쓸 수 있는 기능이 아니라 <b>얻어야 열리는 칸</b>입니다.</p>
<ul>
<li>각인 <b>자동 술식</b>(2레벨)을 고르면 레벨마다 자동 칸이 하나씩 열립니다. 조작에 자신 있으면 그 대신 다른 각인을 고르면 됩니다.</li>
<li><b>순례 난이도는 자동 칸 1개를 기본으로</b> 가지고 시작합니다.</li>
<li>자동 칸은 <b>뒤쪽 칸부터</b> 열립니다 (4번 → 3번, 최대 두 칸). 1·2번 칸(마우스 버튼)은 항상 직접 쏩니다.</li>
<li><b>자동은 마법이 아니라 칸에 붙습니다.</b> 무엇을 자동으로 할지는 일시 정지 화면에서 마법을 그 칸으로 옮겨 정합니다. 진화·융합해도 칸의 자동 여부는 바뀌지 않습니다.</li>
<li><b>켜진 자동 칸은 그 칸의 버튼을 계속 누르고 있는 것과 똑같습니다.</b> 적이 없어도 쏘고, 마나를 남겨 두지도 않습니다. 집중형을 자동 칸에 두면 마나가 있는 한 계속 유지됩니다.</li>
<li>새로 열린 자동 칸은 켜진 상태로 시작합니다. 숫자 키나 일시 정지 화면의 버튼으로 끄고 켭니다.</li>
</ul>
${table(['난이도', '기본', '자동 술식 Lv1', '자동 술식 Lv2'], [
  ['순례', K('slot4'), K('slot3') + K('slot4'), 'Lv1에서 최대'],
  ['시련 · 붕괴', '없음', K('slot4'), K('slot3') + K('slot4')],
])}
${note('tip', '자동 칸에는 <b>연사형과 지속형</b>이 잘 맞습니다. 비싼 단발 마법이나 집중형을 자동 칸에 두면 적이 없어도 마나를 다 써 버리므로, 마나를 아껴야 할 때는 숫자 키로 잠깐 끄세요.')}
<h3>키 바꾸기</h3>
<p>설정 › <b>조작</b> 탭에서 주문 4칸, 대시, 상호작용을 다른 키, 마우스 버튼(왼쪽·가운데·오른쪽), 휠 위/아래로 바꿀 수 있습니다. 칸을 누른 뒤 새 입력을 넣으면 되고, 이미 쓰는 키를 넣으면 두 동작이 서로 바뀝니다. 이동(WASD), 숫자 1~4, 카드 키(Z·X·C), Esc·Tab·Enter, Ctrl·Alt·F키는 지정할 수 없습니다.</p>
${fig('controls', '설정 › 조작 탭. 금색 글자는 기본값에서 바꾼 키입니다.')}
<h3>주문 칸 순서 바꾸기</h3>
<p>일시 정지 화면에서 마법 하나를 누르고 다른 마법을 누르면 두 칸이 서로 바뀝니다. 즉 "어느 버튼으로 어느 마법을 쓸지", "어느 마법을 자동 칸에 둘지"를 판 도중에 바꿀 수 있습니다.</p>
${fig('pause', '일시 정지 화면. 왼쪽 키 표시가 그 마법을 쓰는 버튼, 가로 막대는 그 마법이 지금까지 준 피해입니다. 자동 버튼은 자동 칸으로 열린 줄에만 있습니다.')}
${note('now', '게임패드도 연결되어 있지만(오른쪽 스틱 조준, RT/RB/LT/LB/X = 주문 칸, A 대시, B 상호작용) 실제 패드로 시험하지 못했고 키 변경도 안 됩니다.')}`);

sec('hud', '4. 화면 읽기', `
${fig('hud', '전투 중 화면. 번호는 아래 표와 같습니다. 캐릭터 둘레의 바람은 지속형 마법 바람 칼날, 초록 마름모는 켜진 자동 칸입니다. 이 예시 화면은 개편 전이며 현재 주문은 4칸입니다.', [[1, 24.5, 5.4], [2, 21.6, 9.8], [3, 3.9, 15.5], [4, 57, 5.5], [5, 58.5, 11], [6, 85.5, 3], [7, 84.5, 16], [8, 86.5, 28], [9, 16, 82.5], [10, 36, 93], [11, 50, 96], [13, 30.5, 65.5]])}
${table(['번호', '이름', '뜻'], [
  ['1', '생명력', '붉은 막대. 0이 되면 패배. 숫자는 현재/최대. 흰 테두리 부분은 보호막입니다.'],
  ['2', '마나', `푸른 막대. 최대 ${MANA.max}, 초당 ${MANA.regen} 회복. 마나를 쓰는 마법만 소모합니다.`],
  ['3', '레벨', '초상화 아래 숫자가 현재 레벨입니다.'],
  ['4', '경과 시간', '18:00에 붕괴 경고, 20:00에 세계 붕괴가 시작됩니다.'],
  ['5', '이번 세계의 환경', '시간대 · 날씨 · 공명 원소. 날씨와 공명은 마법 효과를 바꿉니다 (12장).'],
  ['6', '보유 수', '왼쪽부터 다시 뽑기 · 제외 · 기억의 파편.'],
  ['7', '미니맵', '흰 화살표가 나. 봉인 장치, 보관함, 제단, 중심 기관 등이 아이콘으로 표시됩니다.'],
  ['8', '봉인', `추가 봉인을 풀면 전체 5개 중 진행도를 표시합니다. 중심 기관 개방 기준은 봉인 ${sealGoal}입니다.`],
  ['9', '주문 칸 4개', '위 글자 = 누르는 키, 아래 Lv = 마법 레벨, 푸른 숫자 = 마나 소모(집중형은 "16/초"처럼 초당 소모). 어둡게 덮인 부분은 재사용 대기 중. <b>지속형</b>은 효과가 도는 동안 칸 둘레의 밝은 테가 줄어들며 남은 시간을 보여 주고, <b>집중형</b>은 유지하는 동안 칸이 밝아집니다. 칸 모서리의 작은 마름모는 자동 칸 표시이며 켜져 있으면 초록색입니다. 마나가 모자라면 숫자가 붉어집니다.'],
  ['10', '각인 5칸', '보유한 각인과 레벨 (8장).'],
  ['11', '경험치', '화면 맨 아래 막대. 가득 차면 레벨이 오르고 카드 화면이 뜹니다.'],
  ['12', '적의 공격 예고', '<b>붉은 도형</b>(원, 띠, 부채꼴, 고리)은 곧 그 자리에 적의 공격이 떨어진다는 뜻입니다. 채워지는 동안 밖으로 나가세요. (위 그림에는 없고, 이 장 끝의 그림에 나옵니다.)'],
  ['13', '피해 숫자', '색 = 원소. <b>▲ 큰 숫자</b> = 적의 약점을 찌름(피해 1.25배), <b>▼ 회색 작은 숫자</b> = 적이 저항함(0.75배). 치명타는 더 크게 나옵니다.'],
])}
<h3>그 밖에 화면에 뜨는 것</h3>
<ul>
<li><b>오른쪽의 짧은 문구</b> ("과부하!", "증기 폭발!" 등) — 원소 반응이 일어났다는 알림입니다 (10장).</li>
<li><b>주문 칸 위의 붉은 글자</b> — 시전이 안 된 이유: <i>마나 부족</i> / <i>시전할 수 없는 곳</i>. 자동 칸이 아닌 번호 키를 누르면 <i>자동 칸이 아님</i>.</li>
<li><b>화면 가장자리가 붉어짐</b> — 방금 맞았거나, 생명력이 30% 아래입니다.</li>
<li><b>보라색 결정</b> — 적이 떨어뜨린 경험치. ${BALANCE.pickupRadius}m 안에 들어가면 끌려옵니다.</li>
<li><b>노란 고리가 그려진 땅</b> — 봉인 장치의 범위 (5장).</li>
<li><b>발밑의 옅은 금색 고리</b> — 내 위치 표시. 효과가 많을 때 캐릭터를 찾기 위한 것입니다.</li>
</ul>
${fig('telegraph', '붉은 띠(광선 예고)와 붉은 원(공격 예고), 날아오는 붉은 탄. 가운데 방패를 든 적이 방벽 수호자입니다.')}`);

sec('run', '5. 한 판의 흐름', `
${table(['시간', '일어나는 일'], [
  ['0:00', '시작 광장에서 시작 마법 1개를 들고 출발합니다.'],
  [`0:00 ~ 0:${d0.opening?.until} (순례)`, `적이 적고 약합니다. 조준과 시전을 익히는 구간.`],
  ['~ 5분', '약한 무리. 레벨업으로 마법 2~3개를 모읍니다. 가까운 보관함·제단을 찾습니다.'],
  ['5 ~ 13분', '새로운 역할의 적(방벽 수호자, 고리 구체 등)과 정예 등장. 첫 마스터(Lv5), 첫 진화·융합. 봉인 1~2개.'],
  [DIRECTOR.surges.map(w => mmss(w.at)).join(' · '), '30초 전에 공세를 예고합니다. 정기 무리 대신 큰 무리가 한 방향에서 몰려옵니다.'],
  [DIRECTOR.wardenAt.map(mmss).join(' · '), '감시자가 등장합니다. 직전 4분 안에 봉인에서 감시자가 나왔다면 해당 등장은 건너뜁니다.'],
  ['13 ~ 20분', `무리가 커집니다. 봉인 ${sealGoal}를 채우면 중심 마력 기관이 열립니다.`],
  [mmss(DIRECTOR.collapseWarningAt), '붕괴 경고가 뜹니다.'],
  [mmss(DIRECTOR.collapseAt) + ' 이후', `<b>세계 붕괴.</b> ${DIRECTOR.collapseWaveInterval}초마다 경험치를 주지 않는 망령 무리가 8마리부터 3마리씩 늘어 최대 50마리까지 몰려옵니다. 동시 생존 상한은 보스 자리 포함 90마리입니다. 붕괴 뒤 새로 등장한 적(재앙 제외)의 체력과 공격력에 분당 1.6배의 추가 배율이 붙습니다.`],
  ['중심부 진입', '재앙(보스)과의 전투. 쓰러뜨리면 승리. <b>보스전 중에는 세계 붕괴가 시작되지 않고</b>, 이미 시작됐다면 붕괴의 망령 무리가 멈춥니다.'],
])}
<p>적은 한 계열이 한 방향에서 <b>무리 단위</b>로 나타납니다. 화면에 보통 20~40마리, 많을 때 60~80마리입니다.</p>
<h3>봉인 장치</h3>
<p>세계에 5개가 있고 그중 <b>${sealGoal}</b>를 가동해야 중심 기관이 열립니다. 미니맵에 표시됩니다.</p>
<ol>
<li>장치에 다가가 ${K('interact')}를 눌러 가동을 시작합니다.</li>
<li>노란 고리(반경 ${OBJECTIVES.sealRadius}m) 안에서 <b>${OBJECTIVES.sealSeconds}초</b>를 버팁니다. 그동안 <b>감시자</b>(봉인을 지키는 큰 적)와 정예 무리가 몰려옵니다.</li>
<li>고리 밖으로 나가면 진행이 <b>멈출 뿐 초기화되지 않습니다.</b> 위험하면 나갔다 돌아오세요.</li>
</ol>
${table(['봉인 완료 보상', '대가'], [[
  '세계 법칙 3개 중 1개 선택 · 필드 경험치 결정 흡수',
  `<b>불안정 +1</b> — 이후 등장하는 필드 적의 체력과 피해가 ${pct(DIRECTOR.instabilityStats)}씩 오릅니다. 감시자 체력은 이 보정을 포함해 봉인 하나당 ${pct(DIRECTOR.instabilityStats + DIRECTOR.wardenHpPerSeal)}씩 오릅니다. 적 생성 예산이 ${pct(DIRECTOR.instabilityBudget)} 늘고 더 위험한 변이가 풀립니다.`,
]])}
<p>위 보정에 더해 새 정예와 감시자의 체력에 아래 배율을 곱합니다. 세 번째 봉인 전투에는 이미 해제한 봉인 2개의 배율이 적용됩니다. 추가 배율은 4개부터 고정되며 공격력과 경험치에는 영향을 주지 않습니다.</p>
${table(['해제한 봉인', '정예 추가 체력 배율', '감시자 추가 체력 배율'], DIRECTOR.sealHp.elite.map((v, i) => [
  i + '개' + (i === DIRECTOR.sealHp.elite.length - 1 ? ' 이상' : ''), '×' + v, '×' + sealHpMultiplier('warden', i),
]))}
<p>세 번째 봉인을 풀면 남은 두 봉인에 재앙의 <b>결계</b>가 하나씩 표시됩니다. 네 번째 봉인은 붕괴에서만 필수이고, 다섯 번째는 모든 난이도에서 선택입니다. 원하는 봉인을 풀어 해당 결계를 벗기고 세계 법칙을 하나 더 고르세요. 남은 결계 하나당 재앙의 체력이 ${pct(CALAMITY.wardHp)}씩 추가됩니다. 필수 개수를 초과한 봉인의 불안정은 필드에만 적용됩니다.</p>
<h3>세계 법칙</h3>
<p>봉인을 해제할 때마다 전장의 규칙을 하나 고릅니다. 이미 고른 법칙은 다시 나오지 않으며, 선택한 법칙은 이번 판이 끝날 때까지 함께 작동합니다. 일시정지 화면에서 법칙 이름에 마우스를 올리면 효과를 다시 볼 수 있습니다.</p>
${table(['세계 법칙', '효과', '발동 간격'], LAW_IDS.map(id => [t(`law.${id}`), t(`law.${id}.d`), `${WORLD_LAWS[id].interval}초`]))}
<h3>탐험 지점</h3>
<p>첫 고대 보관함은 시작 지점에서 30~40m 걸으면 닿는 곳에 있습니다. 미니맵에는 지형이 38m까지 드러나고 탐험 지점은 26m 안에 들어오면 표시됩니다. 봉인 장치와 중심 마력 기관은 처음부터 보입니다.</p>
<p>수호자가 있는 곳은 머리 위에 같은 문양이 뜬 적을 모두 처치한 뒤 ${K('interact')}를 누르세요. 미니맵의 자물쇠가 사라지면 수호자가 모두 쓰러진 것입니다.</p>
${table(['지점', '한 판 수량', '사용법', '효과'], [
  ['고대 보관함', '2~3개', K('interact'), '유물을 고르거나 보유한 각인을 강화합니다.'],
  ['수호된 보관함', '1~2개', K('interact'), '정예 1마리와 일반 2마리를 처치하면 더 높은 등급의 유물을 고를 수 있습니다.'],
  ['원소 제단', '2개', K('interact'), '수호자 3마리를 처치한 뒤 제단의 원소 마법을 얻거나 강화합니다.'],
  ['융합의 도가니', '0~2개', K('interact'), '정예 2마리가 지킵니다. 맵마다 0개(50%), 1개(40%), 2개(10%)가 등장합니다. 가능한 진화·융합 중 하나를 무료로 선택합니다. 취소하면 다시 사용할 수 있습니다.'],
  ['저주받은 제단', '0~1개', K('interact'), '충격파와 독 장판을 쓰는 저주 감시자를 처치하세요. 최대 생명력 감소 또는 불안정 +1을 대가로 유물을 얻습니다.'],
  ['마력 샘', '1~2개', K('interact'), `생명력과 마나를 각각 최대치의 ${pct(OBJECTIVES.healFraction)}만큼 한 번 회복합니다. 둘 다 가득 차면 소모되지 않습니다.`],
  ['메아리 석판', '2~3개', K('interact'), `한 레벨에 필요한 경험치의 ${pct(OBJECTIVES.xpRewards.tablet.fraction)}를 얻습니다. 기본 지급량은 최소 ${OBJECTIVES.xpRewards.tablet.min}입니다.`],
  ['공명 수정', '2~3개', K('interact'), `한 레벨에 필요한 경험치의 ${pct(OBJECTIVES.xpRewards.resCrystal.fraction)}를 얻고 ${OBJECTIVES.resonanceSeconds}초간 공명 원소가 강화됩니다. 기본 지급량은 최소 ${OBJECTIVES.xpRewards.resCrystal.min}입니다.`],
  ['중심 마력 기관', '1개', K('interact'), `봉인 ${sealGoal}를 해제한 뒤 상호작용하면 재앙전이 시작됩니다.`],
])}`);

const mockCard = `
<div class="cardwrap">
<div class="mock">
  <div class="m-kind"><i>1</i>— 새 마법 —</div>
  <div class="m-ico">❄</div>
  <div class="m-name">서리 창</div>
  <div class="m-el">${el('ice')}</div>
  <div class="m-cast"><span>연사</span><span>방향</span><span class="free">마나 없음</span></div>
  <div class="m-lv"><span class="new">NEW</span> ◆◇◇◇◇</div>
  <ul class="m-lines"><li>조준한 방향으로 관통하는 서리 창을 빠르게 연사합니다</li><li class="st"><span>재사용 대기</span><b>0.4초</b></li><li class="st"><span>피해</span><b>9</b></li></ul>
  <div class="m-syn"><div>↗ 투사체</div><div>보유 조합 🔥</div><div>❄ 한파 — 냉기 +25%</div><div><span class="up">▲ 점멸체 ▲ 포식체</span> <span class="dn">▼ 파편충 ▼ 정동석</span></div></div>
</div>
<ol class="callouts">
<li><b>카드 종류</b> — 새 마법 / 강화 / 새 각인 / 각인 강화 / 진화 / 융합 / 유물 / 축복. 왼쪽 위 숫자는 고르는 키.</li>
<li><b>이름과 원소</b> — 원소가 약점·저항·반응·융합 상대를 결정합니다.</li>
<li><b>입력 방식 · 조준 · 마나</b> — 어떻게 누르는지(연사/단발/집중/지속), 어디로 나가는지(방향/지점/조준 없음), 마나를 얼마 쓰는지. 집중형은 "초당 마나"로 적힙니다 (3장).</li>
<li><b>레벨</b> — NEW는 새로 얻는 것. 강화 카드는 "Lv.2 → Lv.3"처럼 나오고, 마름모가 현재/다음/최대 레벨입니다.</li>
<li><b>이번에 달라지는 점</b> — 첫 줄이 이 레벨에서 생기는 동작 변화, 아래는 숫자 변화(강화 카드는 "이전 → 이후").</li>
<li><b>공격 형태</b> — 투사체, 광역, 광선, 연쇄, 장판 등.</li>
<li><b>보유 조합</b> — 지금 가진 마법 중 이 마법과 융합할 수 있는 것.</li>
<li><b>환경 궁합</b> — 이번 세계의 날씨·공명이 이 마법에 주는 영향.</li>
<li><b>유리 ▲ / 불리 ▼</b> — 이번 세계에 나오는 적 중 이 원소에 약한 적(▲)과 저항하는 적(▼).</li>
</ol>
</div>`;

sec('growth', '6. 성장 — 레벨업과 카드', `
<p>적을 쓰러뜨리면 보라색 경험치 결정이 떨어집니다. 주우면 화면 아래 막대가 차고, 가득 차면 <b>레벨이 오르며 게임이 멈추고 카드 화면</b>이 뜹니다. 한 판에 약 30~40번 레벨이 오릅니다. (필요 경험치: 레벨 2까지 ${xpNext(1)}, 레벨 10에서 ${xpNext(10)}, 레벨 30에서 ${xpNext(30)}.)</p>
${fig('offer', '레벨업 카드 화면. 시간이 멈춰 있으니 천천히 읽어도 됩니다.')}
<h3>카드 화면 조작</h3>
${table(['키', '동작', '설명'], [
  ['숫자 키 또는 클릭', '카드 선택 (10번째는 0번, 많은 카드는 가로 스크롤)', '화면이 뜬 직후 0.75초는 입력을 받지 않습니다 (전투 중 누르던 키로 잘못 고르지 않도록).'],
  [key('Z'), '다시 뽑기', `카드를 전부 새로 뽑습니다. 기본 ${OFFER_TUNING.startRerolls}번. 연구로 최대 2회 추가.`],
  [key('X'), '제외', `고른 카드를 이번 판에서 다시 나오지 않게 합니다. 기본 ${OFFER_TUNING.startBanishes}번. 연구로 최대 2회 추가.`],
  [key('C'), '건너뛰기', `도가니에서는 소모 없이 취소합니다. 일반 카드를 건너뛰면 생명력 ${pct(OFFER_TUNING.skipHeal)}를 회복합니다.`],
])}
<h3>카드 한 장 읽는 법</h3>
${mockCard}
<h3>카드 종류</h3>
${table(['종류', '뜻'], [
  ['새 마법', '빈 주문 칸에 새 마법을 Lv1로 얻습니다. 4칸이 다 차면 나오지 않습니다.'],
  ['강화', '가진 마법의 레벨 +1. 레벨마다 숫자뿐 아니라 동작이 달라집니다 (갯수, 모양, 새 규칙).'],
  ['새 각인 / 각인 강화', `각인을 얻거나 한 단계 강화합니다. 최대 ${MAX_PASSIVE_SLOTS}개를 보유하며 완성 단계는 8장에서 확인할 수 있습니다.`],
  ['진화', 'Lv5(마스터) 마법을 같은 원소의 상위 마법으로 바꿉니다. 칸은 그대로이고 <b>입력 방식과 조준도 그대로</b>입니다 (카드에 "조작 그대로" 표시).'],
  ['융합', '마스터한 마법 두 개를 합쳐 새 마법 하나로. 칸 하나가 빕니다. 결과는 레벨 없는 완성형입니다. 융합 뒤에 연사형 마법이 하나도 남지 않으면 카드에 <b>"이 융합 후에는 연사형 마법이 없습니다"</b>라고 안내합니다.'],
  ['교체', '주문 4칸이 다 찼을 때 <b>원소 제단</b>에서만 나옵니다. 제단 원소의 새 마법을 얻는 대신 가진 기본 마법 하나를 내줍니다. 내주는 마법은 카드에 표시되며(레벨이 가장 낮은 것, 하나뿐인 연사형은 되도록 남김), 새 마법은 내준 마법 레벨의 절반(올림)에서 시작하고 같은 칸에 들어갑니다.'],
  ['유물', '보관함·저주받은 제단에서 나옵니다. 9장 참고.'],
  ['세계 법칙', '봉인 해제 시 3개 중 하나를 고릅니다. 5장 참고.'],
  ['축복', `줄 카드가 모자랄 때 나오는 채움 카드: 생명력 ${pct(OFFER_TUNING.specialHeal)} 회복 / 다시 뽑기 +${OFFER_TUNING.specialRerolls} / 기억의 파편 +${OFFER_TUNING.specialShards}.`],
])}
<h3>카드가 나오는 규칙</h3>
<ul>
<li>기본 ${OFFER_TUNING.baseCards}장 (유물 "네 번째 카드"가 있으면 4장).</li>
<li><b>이미 가진 것이 더 잘 나옵니다</b> (가진 마법·각인 중 최대 레벨이 아닌 것은 ${OFFER_TUNING.weightOwned}배).</li>
<li><b>Lv${OFFER_TUNING.fusePartnerFromLevel} 이상인 마법과 융합할 수 있는 원소</b>는 ${OFFER_TUNING.weightFusePartner}배, 이번 세계의 공명 원소는 ${OFFER_TUNING.weightResonance}배. 두 기본 마법을 둘 다 가지고 한쪽이 Lv3 이상이면 해당 강화 카드에 추가로 ${OFFER_TUNING.weightFuseParent}배를 적용합니다.</li>
<li>같은 원소 카드가 3장 동시에 나오지는 않습니다.</li>
<li>진화나 융합이 처음 가능해지면 <b>다음 레벨업에 해당 종류의 카드</b>가 나옵니다. 둘 다 새로 열리면 한 장씩 제시합니다. 이후에는 후보별로 추첨하며(${pct(OFFER_TUNING.masteryChance)})이고, ${OFFER_TUNING.masteryPity}번 연속 두 종류 모두 안 나오면 다음에 적어도 한 장이 보장됩니다.</li>
<li>각인 <b>자동 술식</b>은 아직 없다면 처음 4번의 레벨업 안에 한 번은 반드시 나옵니다.</li>
<li>카드는 정보만 줍니다. "추천" 표시는 없습니다.</li>
</ul>
<h3>레벨업이 아닌 선택 화면</h3>
<p>카드 화면은 <b>고대 보관함</b>(유물), <b>원소 제단</b>(그 원소의 카드), <b>융합의 도가니</b>(가능한 진화·융합 전부), <b>봉인 해제</b>(세계 법칙), <b>저주받은 제단</b>(대가가 붙은 강한 선택)에서도 뜹니다. 세계 법칙은 다시 뽑기, 제외, 건너뛰기를 할 수 없습니다.</p>`);

sec('spells', '7. 마법', `
<h3>기본 규칙</h3>
<ul>
<li><b>주문 칸은 4개.</b> 한 칸에 마법 하나. 칸마다 버튼이 정해져 있습니다.</li>
<li><b>마법마다 입력 방식과 조준이 정해져 있습니다</b> (3장). 연사형은 누르는 동안 한 발마다 마나를 조금 쓰며 계속 쏘고(마나가 바닥나도 회복되는 만큼 이어서 쏩니다), 단발·지속형은 시전할 때 마나를 쓰고, 집중형은 누르는 동안 초당 마나를 씁니다.</li>
<li><b>마나</b>는 최대 ${MANA.max}, 초당 ${MANA.regen} 회복. 예: 마나 28짜리 마법은 가득 찬 상태에서 3번, 그 뒤로는 약 4.7초에 한 번 쓸 수 있습니다.</li>
<li><b>기본 마법은 Lv1~Lv5.</b> Lv5가 되면 <b>마스터</b>이고, 여기서 두 갈래가 열립니다.</li>
</ul>
<h3>기본 마법 10종의 자리</h3>
${grid(base)}
<p>쓰는 박자도 서로 다릅니다. <b>수시</b>(연사형, 1초 미만) · <b>자주</b>(마나가 제한, 1~3초마다) · <b>가끔</b>(긴 재사용 대기: 해일, 바람 칼날, 독안개, 중력장). 네 칸을 전부 같은 박자로 누르지 않게 하려는 구성입니다.</p>
<h3>마나를 되찾는 방법</h3>
${table(['수단', '회복량', '비고'], [
  ['자연 회복', `초당 ${MANA.regen}`, '집중하는 동안에도 계속 찹니다.'],
  ['<b>원소 반응</b>', `반응에 휘말린 적 하나마다 +${MANA.reactionPerEnemy}`, `초당 최대 ${MANA.reactionCapPerSec}.`],
  ['각인 · 유물', '최대 마나, 마나 회복, 마나 소모 감소', `각인 "마력 순환" 등 (8장). 소모 감소는 최대 ${pct(MANA.costCap)}.`],
])}
<p>적중이나 처치로는 마나가 차지 않습니다. 모든 마법이 마나를 쓰고(연사형은 한 발에 조금), 원소 반응을 잘 일으키는 빌드가 마나를 더 법니다. 수치는 모두 임시값입니다.</p>
<h3>마스터 이후: 진화냐 융합이냐</h3>
${table(['', '진화', '융합'], [
  ['재료', '마스터한 마법 1개', '서로 다른 원소의 마스터한 마법 2개'],
  ['결과', '같은 원소의 상위 마법 — 레벨 없는 완성형', '두 원소가 섞인 새 마법 — 레벨 없는 완성형'],
  ['주문 칸', '그대로 1칸', '2칸 → 1칸. <b>한 칸이 비어</b> 새 마법을 또 넣을 수 있음'],
  ['장점', '한 칸의 위력이 가장 높음. 공명·날씨 보너스를 온전히 받음', '두 상태를 함께 걸고 주문 칸 하나를 아낌. 피해는 두 원소가 반씩 나눠 가지며 약점·저항도 반씩 적용됨 (한쪽에 약하고 다른 쪽에 저항하면 1.0배)'],
  ['조작', '<b>그대로</b> (입력 방식·조준·마나 부류 유지)', '바뀔 수 있음. 연사형을 재료로 써서 연사가 사라지면 카드에 경고'],
  ['제한', '진화한 마법은 융합할 수 없음', '융합한 마법은 진화할 수 없음'],
])}
<p>기본 마법 하나가 Lv5에 도달하면 <b>진화</b>가 열립니다. 진화한 마법은 융합 재료로 쓸 수 없습니다. <b>융합</b>을 노린다면 진화를 미루고 서로 다른 기본 마법 두 개를 Lv5까지 키우세요. 다음 레벨업에서 융합을 고를 수 있습니다. 도가니를 만나면 레벨업을 기다리지 않고 완성할 수 있습니다.</p>
<h3>원소 10가지와 세계의 마력</h3>
<p>판마다 10개 원소 중 <b>${OFFER_TUNING.poolSize}개만</b> 등장합니다 (시작 마법의 원소와 공명 원소는 항상 포함). 브리핑 화면에서 확인할 수 있고, 나오지 않는 원소의 카드는 그 판에 뜨지 않습니다.</p>
${table(['원소', '기본 마법', '주로 거는 상태'], ELEMENT_IDS.map((e) => { const s = base.find((b) => b.elements[0] === e); return [el(e), esc(s?.nameKo ?? '-'), esc(ELEMENTS[e].statusKo)]; }))}
<h3>마법에 붙는 숫자들이 뜻하는 것</h3>
${table(['용어', '뜻', '계산'], [
  ['피해', '한 번 맞았을 때 적의 체력을 깎는 양.', `마법 피해 × (1 + 피해 보너스 합) × 약점/저항(${'1.25 / 0.75'}) × 치명타. 융합 마법은 피해를 원소 수로 나눠 원소마다 따로 계산합니다.`],
  ['재사용 대기', '같은 마법을 다시 쓸 수 있을 때까지의 초.', `기본값 × (1 − 재사용 대기 감소 합). 감소는 최대 60%.`],
  ['마나 소모', '한 번 쓸 때 드는 마나. 집중형은 초당 소모.', `기본값 × (1 − 마나 소모 감소 합). 감소는 최대 ${pct(MANA.costCap)}.`],
  ['범위', '폭발, 장판, 고리 같은 효과의 크기(반경).', '반경 × (1 + 범위 보너스 합).'],
  ['지속 시간', '장판, 구름, 기둥처럼 남아 있는 효과가 유지되는 초.', '기본값 × (1 + 지속 보너스 합).'],
  ['발사 수', '한 번에 나가는 탄·파동·광선 수.', '추가분이 1 미만이면 다음 시전에 이월합니다.'],
  ['투사체 속도', '탄이 날아가는 빠르기.', ''],
  ['관통', '투사체 하나가 뚫고 지나갈 수 있는 적의 수.', '관통 2 = 적 2마리를 지나 3번째에서 사라짐.'],
  ['연쇄', '번개 등이 다음 적으로 옮겨 붙는 횟수.', ''],
  ['사거리', '조준점이 닿는 최대 거리.', '날씨 "짙은 안개"에서 −15%.'],
  ['치명타 확률 / 피해', '확률로 더 큰 피해.', `기본 ${pct(COMBAT.critChance)} 확률로 ${COMBAT.critMul}배.`],
  ['상태이상 위력 / 지속', '연소·중독 같은 상태의 세기와 유지 시간.', ''],
  ['원소 반응 위력', '반응(10장)이 주는 피해.', ''],
  ['방어 (받는 피해 감소)', '받는 피해를 비율로 줄임.', `최대 ${pct(BALANCE.maxArmor)}.`],
  ['보호막', '생명력보다 먼저 깎이는 임시 체력.', `최대 생명력의 ${pct(BALANCE.maxShieldFraction)}까지.`],
  ['획득 반경', '경험치 결정이 끌려오는 거리.', `기본 ${BALANCE.pickupRadius}m.`],
  ['행운', '희귀한 카드·유물이 나올 확률을 올림.', ''],
])}
<h3>기본 마법 10종</h3>
${note('now', '기본 마법 10종은 새 시전 체계에 맞춰 다시 만들었고 전용 연출이 있습니다. 다만 <b>마나, 재사용 대기, 피해는 전부 임시값</b>이라 마법 사이의 세기 차이가 큽니다. 특히 집중형(프리즘 광선, 저주의 장)은 마나 회복에 비해 비싸서 오래 유지하기 어렵습니다.')}
<div class="spells">${base.map(spellCard).join('')}</div>
<h3>진화 마법 (현재 ${evolved.length}종)</h3>
${table(['원래 마법', '', '진화'], EVOLUTIONS.map((e) => [esc(SPELLS[e.from].nameKo), '→', `<b>${esc(SPELLS[e.to].nameKo)}</b>`]))}
<div class="spells">${evolved.map(spellCard).join('')}</div>
<h3>융합 마법 (현재 ${fused.length}종)</h3>
${table(['재료 (둘 다 마스터)', '', '융합 결과'], Object.values(FUSIONS).map((f) => [`${el(f.a)} ${esc(base.find((b) => b.elements[0] === f.a)?.nameKo ?? '')} + ${el(f.b)} ${esc(base.find((b) => b.elements[0] === f.b)?.nameKo ?? '')}`, '→', `<b>${esc(SPELLS[f.result].nameKo)}</b>`]))}
<div class="spells">${fused.map(spellCard).join('')}</div>
${note('now', '<b>진화는 원래 마법의 입력 방식·조준·마나 부류를 유지합니다.</b> 원소 10개 모두 1단계 진화가 있고, 전부 이 원칙으로 만들었습니다. 연사형은 진화해도 한 발마다 마나를 조금 쓰는 연사형이고, 집중형은 진화해도 누르는 동안 초당 마나를 쓰는 집중형입니다. 융합은 조작이 바뀔 수 있습니다. 원소 두 개의 모든 조합, 융합 45종이 새 체계로 들어가 있습니다(연사 1 · 단발 14 · 집중 3 · 지속 27). 아래 카드에서 각 융합의 입력 방식·조준·마나를 볼 수 있습니다. 수치는 모두 임시값입니다.')}
${note('plan', '기획상으로는 원소마다 진화 2단계(II, III)와, 융합 마법과 세 번째 마법을 합치는 <b>전설 융합</b> 6~8종이 더 있습니다. 지금은 진화 1단계(II) 10종과 융합 45종이 있고, 전설 융합과 진화 III단계는 없습니다.')}`);

const passiveLevels = Array.from({ length: Math.max(...Object.values(PASSIVES).map(p => p.maxLevel)) }, (_, i) => i);
sec('passives', '8. 각인', `
<p><b>각인은 "상시 능력치 보정"입니다.</b> 버튼을 눌러 쓰는 것이 아니라, 얻는 순간부터 판이 끝날 때까지 자동으로 적용됩니다. 마법이 "무엇을 쏘는가"라면 각인은 "모든 마법이 얼마나 세게, 빠르게, 넓게 나가는가"와 "내가 얼마나 튼튼하고 빠른가"를 바꿉니다.</p>
<ul>
<li>각인 칸은 <b>${MAX_PASSIVE_SLOTS}개</b>이며 완성 단계는 각인마다 다릅니다. 순례는 자동 칸을 하나 가지고 시작하므로 자동 술식은 한 번이면 완성됩니다.</li>
<li>레벨업 카드로 새 각인을 얻거나 강화합니다. 고대 보관함에서도 가끔 보유 각인을 강화할 수 있습니다.</li>
<li>효과는 <b>가진 모든 마법에 함께 적용</b>됩니다. 서로 다른 각인·유물의 같은 종류 보너스는 더해집니다. 아래 표의 값은 <b>그 레벨에서의 총량</b>입니다 (원소 증폭 Lv2의 +22%는 Lv1의 +10%에 더 얹는 것이 아니라 합쳐서 +22%).</li>
<li>각인은 융합·진화의 재료가 아닙니다.</li>
<li>도감의 주력은 발사 17종, 연쇄 10종, 범위 15종, 지속 23종입니다. 뒤에 붙은 보조 특성에도 각인이 적용됩니다. 서리 창은 분열로 발사 수가 늘고 연쇄 공명으로 관통 횟수도 늘어납니다.</li>
<li>분열 술식은 투사체 9종, 파동 4종, 광선 4종의 발사 수를 늘립니다. 추가 파동은 0.35초 간격으로 전진합니다. 해일·대해일의 추가 물벽은 시전 위치 2m 뒤에서 출발하며 너비가 25% 늘어납니다. 결빙 해류의 추가 물결은 각도가 25% 늘어납니다. 세 물결의 추가 타격은 새 적에게 기본 피해의 65%, 같은 시전에서 이미 맞은 적에게 52%를 줍니다. 역류·빙판·프리즘은 복제되지 않습니다. 탄속은 투사체에만 적용됩니다.</li>
<li>연쇄 공명을 완성하면 연쇄·관통 마법의 피해 보너스는 총 +48%입니다. 횟수가 늘어나는 마법은 연쇄 번개·뇌격 사슬·전격 폭우와 서리 창·빙하 창입니다. 흑염 전염, 역병 포자 전파, 수역 확산, 버섯 번식, 맹화 독액의 연쇄 폭발, 공포 전이도 강화됩니다.</li>
<li>확장 술식은 원형 마법의 반경, 파도의 너비 등 마법마다 다른 부분을 넓힙니다. 지속의 인장은 장판·소환물과 상태이상을 연장하고, 완성하면 화상과 중독도 강해집니다. 집중형의 유지 시간은 마나에 달려 있습니다.</li>
<li>화면 왼쪽 아래 주문 칸 옆에 아이콘으로 표시되고, 일시 정지 화면에서 이름과 레벨을 볼 수 있습니다.</li>
</ul>
${table(['각인', ...passiveLevels.map(i => 'Lv' + (i + 1)), '어울리는 경우'], Object.values(PASSIVES).map((p) => [
  `<b>${esc(p.nameKo)}</b>`, ...passiveLevels.map(i => !p.levels[i] ? '—' : p.id === 'autoCast' ? `자동 칸 +${i + 1} (뒤쪽 칸부터)` : esc(patchText(p.levels[i]))),
  ({ arcaneHaste: '재사용 대기가 긴 마법, 연사형 전부', expansion: '폭발·장판·고리형 마법', persistence: '장판·구름·상태이상 위주 빌드', multicast: '투사체·파동·광선',
    amplifier: '무엇에든', resonantChain: '연쇄 번개(연쇄), 서리 창(관통)', reactionCatalyst: '두 원소 이상을 섞어 반응을 노릴 때', swiftstep: '피하기 어려울 때, 넓은 세계',
    ward: '자주 맞을 때', lodestone: '빨리 성장하고 싶을 때', vitality: '생존', deadeye: '연사형처럼 타격 횟수가 많은 마법',
    manaFlow: '집중형이나 비싼 단발 마법 위주 빌드', autoCast: '누를 버튼을 줄이고 싶을 때. 연사형·지속형을 자동 칸에' } as Record<string, string>)[p.id] ?? '',
]))}
${note('tip', '각인은 "이미 가진 마법에 맞는 것"을 고르는 것이 기본입니다. 발사형 마법이 없는데 분열 술식을 고르면 효과가 없습니다.')}`);

sec('relics', '9. 유물', `
<p>유물도 각인처럼 상시 효과지만, <b>칸 제한이 없고 종류마다 한 번만</b> 얻습니다. 레벨업으로는 나오지 않고 <b>보관함과 저주받은 제단</b>에서 3개 중 1개를 고릅니다. 규칙 자체를 바꾸는 유물도 있습니다.</p>
${table(['유물', '희귀도', '효과'], Object.values(RELICS).sort((a, b) => a.rarity - b.rarity).map((r) => [
  `<b>${esc(r.nameKo)}</b>`, `<span class="rar r${r.rarity}">${esc(t(`offer.rarity.${r.rarity}`))}</span>`, esc(r.lines.map(formatLine).join(' · ')),
]))}`);

sec('status', '10. 상태이상과 원소 반응', `
<p>마법은 피해와 함께 <b>상태</b>를 겁니다. 상태가 걸린 적에게 <b>다른 원소</b>로 때리면 <b>원소 반응</b>이 터집니다. 두 원소 이상을 섞어 쓰는 이유입니다.</p>
<h3>상태이상</h3>
${table(['상태', '거는 원소', '효과'], [
  ['연소', el('fire'), `${STATUS.burn.duration}초간 지속 피해. 다시 걸 때마다 열기가 쌓여 피해 +${pct(STATUS.burn.heatDps)} (최대 ${STATUS.burn.heatCap}번).`],
  ['습윤', el('water'), `${STATUS.wet.duration}초. 이동 속도 −${pct(STATUS.wet.slow)}. 그 자체는 약하지만 번개·얼음·불·바람과 반응합니다.`],
  ['냉기 → 빙결', el('ice'), `냉기는 쌓일 때마다 이동 속도 −${pct(STATUS.chill.perStack)}. ${STATUS.chill.threshold}번(정예 ${STATUS.chill.eliteThreshold}번) 쌓이면 ${STATUS.freeze.duration}초 빙결(완전 정지). 보스는 얼지 않습니다.`],
  ['감전', el('lightning'), `${STATUS.shock.duration}초. 걸릴 때 아주 짧게 멈칫. 번개 피해의 ${pct(STATUS.shock.conductFrac)}가 ${STATUS.shock.conductRange}m 안의 다른 감전된 적에게 옮겨 갑니다.`],
  ['중독', el('poison'), `${STATUS.poison.duration}초 지속 피해, 최대 ${STATUS.poison.maxStacks}번 쌓임. 죽으면 주변 ${STATUS.poison.contagionTargets}마리에게 옮습니다.`],
  ['공중 / 밀어내기', el('wind'), `띄워진 적은 ${STATUS.airborne.duration}초간 행동 불가. 밀려난 적은 절벽 밖으로 떨어뜨릴 수 있습니다.`],
  ['경직', el('earth'), `${STATUS.stagger.duration}초간 공격이 끊기고 멈춥니다.`],
  ['정화', el('light'), '보호막 재생과 강화 효과를 벗깁니다. 빛은 보호막에 2배 피해.'],
  ['저주', el('dark'), `${STATUS.curse.duration}초간 받는 피해 +${pct(STATUS.curse.power)}. 저주받은 적에게 암흑 피해를 주면 생명력을 조금 회복.`],
  ['흡인', el('gravity'), '중심으로 끌려옵니다. 끌려오는 동안은 떠 있던 적도 "지면" 취급. 정예는 약하게 끌리고 보스는 끌려오지 않습니다.'],
])}
<h3>원소 반응</h3>
${table(['걸려 있는 상태', '때리는 원소', '반응 (화면 문구)', '결과'], [
  ['빙결', '강한 한 방 (25 이상)', '파쇄!', '얼음이 깨지며 주변 광역 피해'],
  ['중독 3중첩 이상', el('fire'), '독 폭발!', '독이 터져 광역 피해'],
  ['습윤', el('lightning'), '전도 방전!', '주변 젖은 적들에게 번개가 퍼짐'],
  ['습윤', el('ice'), '순간 빙결!', '즉시 얼어붙음'],
  ['연소', el('water'), '증기 폭발!', '증기 광역 피해'],
  ['저주', el('light'), '정화의 섬광!', '빛 폭발'],
  ['공중', el('gravity'), '낙하 강타!', '내리꽂혀 주변 피해'],
  ['감전', el('fire'), '과부하!', '작은 폭발'],
  ['빙결', el('lightning'), '수정 전도!', reactionDesc('crystalConduct')],
  ['냉기 2 이상 / 빙결', el('fire'), '열균열!', reactionDesc('thermalCrack')],
  ['흡인으로 지면에 붙음', el('earth'), '꿰뚫는 송곳!', reactionDesc('crushingSpire')],
  ['연소', el('wind'), '불길 확산!', '불이 주변 적으로 번짐'],
  ['습윤', el('wind'), '냉풍!', '냉기 부여'],
  ['중독', el('water'), '부식 확산!', '독이 주변으로 퍼짐'],
  ['저주', el('poison'), '역병!', '저주와 독이 강화'],
  ['감전', el('gravity'), '자화!', '주변 적을 끌어당김'],
  ['습윤', el('fire'), '증발!', reactionDesc('evaporate')],
])}
<h3>반응이 처리되는 규칙</h3>
<ul>
<li><b>한 번의 타격에 반응은 하나만</b> 일어납니다. 여러 개가 가능하면 위 표에서 위쪽에 있는 반응이 우선합니다.</li>
<li>같은 적에게 같은 반응을 다시 일으키려면 반응마다 정해진 대기 시간이 지나야 합니다.</li>
<li>다음 반응의 피해를 계산할 때는 앞선 타격에서 원소 반응으로 증폭된 부분을 제외합니다.</li>
<li>반응으로 생긴 피해가 다시 반응을 일으킬 수 있지만 <b>두 단계까지만</b> 이어집니다. 무한 연쇄는 없습니다.</li>
<li>지속 피해(연소·중독의 틱)는 반응을 일으키지 않습니다.</li>
<li><b>융합 마법은 자기 재료 두 원소의 반응을 혼자서는 일으키지 못합니다.</b> 전격 폭우(물+번개)는 스스로 전도 방전을 내지 않고, 열충격은 열균열을, 지옥불 토네이도는 불길 확산을 내지 않습니다. 다른 마법으로 이어야 반응이 납니다.</li>
</ul>
${note('tip', '가장 쉬운 조합: <b>물로 적시고 번개</b>(전도 방전), <b>얼리고 대지 송곳</b>(파쇄), <b>불 붙이고 바람</b>(불길 확산).')}`);

sec('enemies', '11. 적', `
<h3>계열과 약점</h3>
<p>적은 계열마다 <b>약한 원소(피해 1.25배)</b>와 <b>저항하는 원소(0.75배)</b>가 있습니다. 판마다 주로 나오는 계열이 다르므로, 브리핑에서 계열을 보고 카드의 ▲▼ 표시를 참고해 원소를 고릅니다.</p>
${table(['계열', '약점 ▲', '저항 ▼'], FAMILY.map((f) => [`<b>${esc(t(`family.${f}`))}</b>`, weak(famMul(f), true), weak(famMul(f), false)]))}
<h3>적 목록</h3>
${table(['이름', '계열', '역할', '체력', '등장 시각 (시련 기준)', '비고'], ENEMY_TYPES.filter((e) => e.family !== 'calamity').map((e) => [
  `<b>${esc(e.nameKo)}</b>`, esc(t(`family.${e.family}`)), e.id === 'warden' ? '중간보스' : esc(t(`role.${e.role}`)), String(e.hp),
  e.id === 'warden' ? '봉인 · 저주받은 제단 · ' + DIRECTOR.wardenAt.map(mmss).join(' · ') : e.noSpawn ? '다른 적이 소환' : mmss(e.unlockTime),
  [e.floating ? '부유 (지면 마법 절반)' : '', e.armor ? `방어 ${pct(e.armor)}` : ''].filter(Boolean).join(' · '),
]))}
<p class="small">순례 난이도에서는 등장 시각이 ${d0.unlock}배 늦습니다 (예: 5:00 → 8:00). 체력은 기본값이고 시간이 지날수록 오릅니다.</p>
<h3>중간보스 감시자</h3>
<p>감시자는 <b>대지 충격파</b> 사이에 <b>결정 돌진</b>과 <b>대지 붕괴</b>를 번갈아 씁니다. 충격파는 고리가 닿기 직전에 대시로 넘고, 돌진은 예고선 옆으로 피하세요. 바짝 붙으면 돌진 대신 대지 붕괴가 나옵니다. 세 원이 보이면 중앙부터 차례로 터지니 원이 없는 방향으로 빠져나오세요.</p>
<p>감시자의 체력이 <b>절반 이하</b>가 되면 두 공격이 이어집니다. 봉인에서 나온 감시자는 필드보다 공격 간격이 깁니다. 봉인 해제는 감시자가 살아 있어도 원 안에서 시간을 채우면 완료됩니다.</p>
<h3>역할별 대처</h3>
${table(['역할', '하는 짓', '대처'], [
  ['추적', '그냥 달려옵니다. 닿으면 피해.', '연사형으로 정리.'],
  ['돌진', '잠깐 멈췄다가 직선으로 돌진.', '옆으로 비켜서기.'],
  ['원거리', '붉은 탄을 쏩니다.', '탄은 느립니다. 옆으로 걷거나 먼저 처치.'],
  ['방어', `<b>방벽 수호자</b>(방패를 든 적)는 <b>정면에서 받는 피해가 ${pct(COMBAT.frontShieldMul)}로 줄어듭니다.</b> 붉은 부채꼴 예고 뒤 방패로 칩니다. 정동석·감시자는 방패 대신 몸 자체가 단단합니다(방어 수치).`, '방벽 수호자는 옆·뒤로 돌아서 쏘기. 대지 송곳과 연쇄 번개는 방패를 무시합니다.'],
  ['분열', '죽으면 작은 것 둘로 나뉩니다.', '지속 피해나 광역으로.'],
  ['소환 / 지원', '다른 적을 부르거나 치유·보호막을 줍니다.', '가장 먼저 처치.'],
  ['포대', '제자리에서 붉은 띠를 그린 뒤 광선을 쏩니다.', '띠 밖으로 나갔다가 접근.'],
  ['순간이동', '사라졌다가 가까이 나타납니다.', '나타나는 순간을 노리기.'],
  ['영역', '바닥에 위험 지대를 깝니다.', '밟지 않기.'],
])}
<h3>정예와 변이</h3>
<p><b>정예</b>는 붉은 테두리 빛이 나는 강한 개체로, 2분부터 등장하며 기억의 파편을 떨어뜨립니다. <b>변이</b>는 일반 적에 붙는 추가 특성이며, 불안정이 오를수록 위험한 변이가 풀립니다.</p>
${table(['변이', '효과', '풀리는 조건'], MUTATIONS.map((m) => [
  `<b>${esc(m.nameKo)}</b>`,
  ({ fireCore: '불 저항. 주변에 불씨를 흘리고 죽을 때 폭발.', frostCore: '얼음 저항. 맞으면 잠깐 느려짐.', conductiveHull: '번개에 1.5배 약함. 대신 번개 연쇄가 한 번 더 튐.', corrosiveHull: '독 저항. 부식 지대를 남김.',
    splitting: '체력이 40% 아래로 떨어지면 둘로 분열.', shielded: '보호막(체력의 30%). 4초간 안 맞으면 재생. 빛에 약함.', swift: '속도 1.35배, 체력 0.8배.', heavy: '속도 0.8배, 체력 1.6배, 잘 밀리지 않음.',
    volatile: '죽을 때 붉은 원 예고 뒤 폭발.', empowering: '주변 6m의 적을 1.2배 강화.' } as Record<string, string>)[m.id] ?? '',
  m.tier === 1 ? '처음부터' : `불안정 ${m.tier - 1} 이상`,
]))}`);

sec('world', '12. 세계와 환경', `
<p>판마다 아래 네 가지가 시드에 따라 정해지고, 브리핑 화면과 화면 위쪽에 표시됩니다.</p>
<h3>지형</h3>
<p>${PATTERNS.map((p) => esc(t(`pattern.${p}`))).join(' · ')} 다섯 가지 틀을 섞어 섬, 다리, 계단, 협곡을 만듭니다. 섬 밖은 허공이라 걸어서 떨어지지는 않지만, <b>적은 밀어서 떨어뜨릴 수 있습니다.</b></p>
<h3>시간대</h3>
<p>${TODS.map((x) => esc(t(`tod.${x}`))).join(' · ')}. 조명과 분위기만 바꾸고 전투 규칙에는 영향이 없습니다.</p>
<h3>날씨</h3>
${table(['날씨', '효과'], WEATHERS.map((w) => [`<b>${esc(t(`weather.${w}`))}</b>`, esc(weatherDesc(w))]))}
<h3>세계 반응 — 마법이 세계의 사물과 반응한다</h3>
<p>마법은 적뿐 아니라 <b>세계에 놓인 것</b>과도 반응합니다. 웅덩이·독구름·잔해처럼 마법이 만들어 내는 것도 있고, 수정·마른 덤불·열기 분출구·마력 도관처럼 지형에 처음부터 놓인 것도 있습니다. 웅덩이는 지형에도 있고, 폭우 날씨에서는 더 커집니다.</p>
${table(['세계의 사물', '닿는 원소', '일어나는 일'], [
  ['<b>웅덩이</b>', el('lightning'), '3초간 감전 웅덩이. 4m 안의 다른 웅덩이로 전류가 건너갑니다.'],
  ['', el('ice'), '6초간 얼음판. 위의 적이 느려지고 냉기가 쌓입니다. 불을 대면 다시 녹습니다.'],
  ['', el('fire'), '증기가 피어오릅니다.'],
  ['', el('poison'), '8초간 부식 웅덩이. 물을 더하면 넓어지고 불을 대면 독연기가 됩니다.'],
  ['', el('earth'), '6초간 진흙. 위의 적이 크게 느려집니다.'],
  ['', el('wind'), '물보라가 튀어 주변 적을 적십니다.'],
  ['', el('gravity'), '물기둥이 솟아 피해를 줍니다.'],
  ['<b>독구름 · 포자 주머니</b>', el('fire'), '가스 폭발.'],
  ['', el('wind'), '구름이 밀려 이동하며 커집니다.'],
  ['', el('light'), '독구름을 태워 없앱니다.'],
  ['<b>마른 덤불</b>', el('fire') + el('lightning'), '8초간 불이 붙어 주변을 태웁니다.'],
  ['<b>수정</b>', el('light'), '빛이 두 줄기로 굴절해 나갑니다.'],
  ['', el('lightning'), '전기를 모았다가 주변 적 4마리에게 방전합니다.'],
  ['', '강한 타격 · ' + el('earth'), '수정이 부서지며 폭발합니다 (20초 뒤 다시 자람).'],
  ['<b>잔해</b>', el('gravity'), '끌려오며 파편 피해를 줍니다.'],
  ['<b>열기 분출구</b>', el('ice'), '급격한 온도차로 폭발.'],
  ['', el('fire'), '분출 (큰 피해).'],
  ['', el('water'), '간헐천이 솟아 적을 띄웁니다.'],
  ['<b>마력 도관</b>', el('dark') + el('lightning') + el('light'), '과부하 폭발 / 충전 / 광선 발사.'],
])}
${note('now', '이 규칙들은 게임에 들어가 있지만, <b>화면에서 얼마나 잘 보이는지는 아직 확인하지 못했습니다.</b> 카드와 브리핑도 날씨를 "습윤 지속 +50%" 같은 수치로만 알려 줘서 이런 현상이 있다는 것을 알기 어렵습니다. 이 부분을 게임의 대표 특징으로 키우기로 했습니다 (17장).')}
<h3>공명 원소</h3>
<p>판마다 원소 하나가 <b>공명</b>합니다. 그 원소의 마법은 아래 추가 효과를 얻고, 그 원소 카드가 더 잘 나옵니다. 공명 수정을 부수면 ${OBJECTIVES.resonanceSeconds}초간 더 강해집니다.</p>
${table(['공명', '추가 효과'], ELEMENT_IDS.map((e) => [el(e), esc(t(`resonance.${e}`))]))}`);

sec('boss', '13. 재앙 (보스)', `
<p>봉인 ${sealGoal}를 가동하면 중심 마력 기관이 열립니다. 기관 앞에서 ${K('interact')}를 누르면 해당 세계의 <b>재앙</b>과 전투가 시작되고, 화면 위에 보스 체력 막대가 생깁니다.</p>
${fig('boss', '재앙과의 전투. 화면 위쪽 붉은 막대가 재앙의 체력입니다.')}
<ul>
<li>체력이 <b>${pct(CALAMITY.phaseTwoAt)}, ${pct(CALAMITY.phaseThreeAt)}</b> 아래로 내려갈 때마다 단계가 올라 공격이 잦아지고 강해집니다.</li>
<li>전투가 ${mmss(CALAMITY.enrageAfter)}을 넘기면 점점 격노합니다. 오래 끌 수 없습니다.</li>
<li>봉인을 4개, 5개 가동했다면 결계가 벗겨져 더 쉬워집니다.</li>
</ul>
${table(['패턴', '예고', '피하는 법'], [
  ['회전 광선', `${CALAMITY.sweepWarn}초 예고 뒤 긴 광선이 돌아갑니다.`, '<b>대시로 광선을 통과</b>하세요 (대시 중 무적). 멀리서 뛰어서는 못 피합니다.'],
  ['고리 파동', `${CALAMITY.ringWarn}초 예고 뒤 고리가 퍼져 나갑니다. 고리에 <b>틈</b>이 있습니다.`, '틈 쪽으로 이동하거나 대시로 통과.'],
  ['낙하 파편', `붉은 원 여러 개, ${CALAMITY.fragmentsWarn}초 뒤 낙하.`, '원 밖으로.'],
  ['소환', '주변에 적 무리를 부릅니다.', '광역 마법으로 정리.'],
])}
${note('now', `재앙은 기획상 4종이지만 지금은 <b>부서진 세계의 수호자 1종</b>만 있습니다. 순례 난이도에서는 체력 ×${d0.bossHp}, 패턴 간격 ×${d0.bossInterval}로 쉽게 맞춰져 있습니다. 보스의 몸에 닿아도 피해를 받는데 예고가 없고, 3단계에서 두 패턴이 겹치면 대시 한 번으로 둘 다 피하기 어렵습니다 — 조정 예정입니다.`)}`);

sec('meta', '14. 판이 끝나면', `
<p>승리하든 패배하든 결과 화면이 뜹니다: 생존 시간, 도달 레벨, 처치 수, 봉인 수, 탐험률, 획득한 <b>기억의 파편</b>. "결과 분석"에서 마법별 피해량을 볼 수 있고, "같은 세계 재도전"은 같은 시드로 다시 시작합니다.</p>
${table(['판 사이에 남는 것', '내용'], [
  ['기억의 파편', '전투 중 모은 파편 + 봉인 하나당 10개 + 승리 시 60개 + 150마리 처치마다 1개 + 생존 2분마다 1개.'],
  ['해금', '새 기록에서는 순례에서 승리하면 시련이, 시련에서 승리하면 붕괴가 열립니다. 기존에 열린 난이도는 유지됩니다.'],
  ['도감', '만난 적과 써 본 마법이 기록됩니다.'],
  ['기록', '지난 판의 시드, 결과, 시간.'],
  ['설정', '그래픽, 소리, 키 설정 등.'],
])}
<p>저장은 이 브라우저 안(localStorage)에만 됩니다. 설정 › 데이터에서 초기화할 수 있습니다.</p>
<h3>기억 연구</h3>
<p>타이틀이나 승패 화면에서 기억 연구를 엽니다. 항목을 고른 다음 연구 버튼을 누르면 표시된 비용이 차감됩니다. 다음 출발부터 모든 순례자에게 적용됩니다. 마법, 각인, 유물은 매번 새로 모읍니다.</p>
${table(['연구 항목', '한 단계 효과', '단계별 비용 (파편)'], Object.values(RESEARCH).map(r => [r.name, r.effect, r.costs.join(' / ')]))}`);

sec('tips', '15. 처음 하는 사람을 위한 요령', `
<ol>
<li><b>첫 마법의 발동 간격을 확인하세요.</b> 지속형은 효과가 끝난 뒤부터 재사용 대기시간이 흐릅니다. 다음 레벨업에서 빠르게 반복할 수 있는 공격을 보충하면 빈틈을 줄일 수 있습니다.</li>
<li><b>움직이면서 쏘세요.</b> 시전 중에도 이동할 수 있습니다 (집중형을 유지하는 동안만 느려짐). 독안개는 지나간 자리에 깔리므로 움직임이 곧 조준입니다.</li>
<li><b>붉은 도형이 보이면 나가는 것이 먼저</b>입니다. 급하면 ${K('dash')} — 대시 시작 ${BALANCE.dashInvuln}초는 무적입니다.</li>
<li><b>버튼이 많게 느껴지면 자동 칸을 쓰세요.</b> 순례 난이도는 4번 칸이 처음부터 자동 칸입니다. 연사형이나 지속형을 그 칸으로 옮겨 두고, 더 필요하면 각인 "자동 술식"을 고르세요.</li>
<li><b>마나형 마법은 무리가 뭉쳤을 때</b> 쓰세요. 한두 마리에게 쓰면 아깝습니다.</li>
<li><b>초반 카드는 "새 마법"을 우선</b>해 칸을 채우고, 그다음 한두 개를 Lv5까지 올려 진화·융합을 여세요.</li>
<li><b>원소를 두 가지 이상 섞으세요.</b> 반응이 터지고, 한 원소에 저항하는 적을 다른 원소로 잡을 수 있습니다.</li>
<li><b>봉인은 미루지 마세요.</b> 5~6분쯤 첫 봉인을 시작하면 16분 전후에 보스에 도착합니다. 20:00 붕괴 전에 보스전을 시작하는 것이 목표입니다.</li>
<li><b>봉인 고리에서 위험하면 나갔다 오세요.</b> 진행은 멈출 뿐 사라지지 않습니다.</li>
<li><b>방패를 든 적(방벽 수호자)은 옆에서.</b> 정면 피해는 4분의 1입니다.</li>
</ol>
<h3>자주 묻는 것</h3>
<dl class="faq">
<dt>버튼을 눌렀는데 마법이 안 나가요.</dt><dd>주문 칸 위의 붉은 글자를 보세요: 마나 부족 / 시전할 수 없는 곳. 칸이 어둡게 덮여 있으면 재사용 대기 중입니다. 지속형은 효과가 끝난 뒤에야 재사용 대기가 시작되고, 집중형은 마나가 10 이상 있어야 시작됩니다.</dd>
<dt>숫자 키를 눌러도 자동 시전이 안 켜져요.</dt><dd>그 칸이 자동 칸이 아닙니다. 자동 칸은 뒤쪽 칸부터 열리며(순례는 4번 칸이 기본), 각인 "자동 술식"으로 늘립니다. 자동으로 돌리고 싶은 마법을 일시 정지 화면에서 자동 칸으로 옮기세요.</dd>
<dt>자동 칸이 마나를 다 써 버려요.</dt><dd>켜진 자동 칸은 버튼을 계속 누르는 것과 같아서 적이 없어도 쏩니다. 마나를 쓰는 마법은 숫자 키로 잠깐 끄거나, 연사형과 자리를 바꾸세요.</dd>
<dt>카드 화면에서 키가 안 먹어요.</dt><dd>화면이 뜬 뒤 0.75초는 입력을 받지 않습니다. 다시 뽑기·제외는 남은 횟수가 0이면 동작하지 않습니다.</dd>
<dt>마스터했는데 진화나 융합 카드가 안 나와요.</dt><dd>먼저 융합 재료 두 개가 모두 Lv5인지, 이미 진화했거나 제외한 카드가 있는지 확인하세요. 처음 제시된 카드를 넘기면 이후에는 추첨합니다. 도가니에서는 지금 가능한 조합을 전부 확인할 수 있습니다.</dd>
<dt>새 마법 카드가 안 나와요.</dt><dd>주문 칸 4개가 다 찼습니다. 융합하면 한 칸이 비고, 원소 제단에서는 가진 마법 하나를 그 제단 원소의 마법으로 <b>교체</b>할 수 있습니다.</dd>
<dt>떠 있는 적에게 피해가 안 들어가요.</dt><dd>대지 송곳, 해일 같은 지면 마법은 부유하는 적에게 절반만 들어갑니다. 흡인(중력)이나 빙결로 끌어내리면 온전히 들어갑니다.</dd>
<dt>세계가 너무 어두워요 / 하얗게 번져요.</dt><dd>일식 시간대는 어둡고, 후반에 마법 네 개가 최고 레벨이면 효과가 겹쳐 밝아집니다. 알려진 문제이며 조정 예정입니다. 설정 › 그래픽의 "섬광 줄이기"가 도움이 됩니다.</dd>
</dl>`);

sec('limits', '16. 현재 빌드의 한계', `
<ul>
<li>기본 마법 10종은 새 시전 체계로 다시 만들었지만 <b>수치는 전부 임시값</b>임 (마나, 재사용 대기, 피해). 집중형은 마나 회복에 비해 비쌈.</li>
<li>진화는 원소마다 1단계(II)만 구현. 전설 융합, 진화 III단계, 재앙 3종은 없음.</li>
<li>포자가 붙은 적(역병 포자), 눈먼 적(공허의 장막)은 적 위에 따로 표시되지 않음.</li>
<li><b>융합에는 진화를 미뤄야 닿습니다.</b> 융합은 진화하지 않은 Lv5 마법 두 개가 필요합니다(이 조건은 그대로 두기로 정함). 마스터한 마법을 바로 진화시키면 그 마법은 융합 재료가 되지 못합니다.</li>
<li>마법 65종 모두 전용 연출과 그림 아이콘이 있음. 다만 융합 3차 18종의 연출은 1차 작업분이라 몇 종(진공 회랑, 무덤의 손아귀, 신기루, 독광 맥동)은 밝은 바닥에서 약하게 보임.</li>
<li>적 상태 중 속박·방사·눈부심·저주 표식은 몸 표면에만 그려져 플레이 거리에서 잘 안 보임.</li>
<li>융합 45종은 자동 시험(강제 융합 후 전투)으로 동작을 확인했지만, 봇의 실제 플레이에 나온 것은 17종. 진흙 골렘·역병 노예·신기루 같은 아군 소환형은 실제 플레이에서 본 적이 없음.</li>
<li>캐릭터가 커서를 보며 옆·뒤로 걷는 전용 동작이 없음.</li>
<li>튜토리얼과 영어 번역은 아직 준비 중입니다.</li>
<li>보스 패턴 일부가 불합리할 수 있음 (13장).</li>
<li>소리는 계측만 했고 귀로 조정하지 않음.</li>
<li>터치 조작 없음. 세로 화면에서는 배치가 겹침.</li>
</ul>
<p class="small">개발 현황은 저장소의 <code>docs/CURRENT_STATE.md</code>, 다음 작업은 <code>docs/NEXT_TASKS.md</code>, 이어받기 안내는 <code>docs/HANDOFF.md</code>에 있습니다.</p>`);

sec('next', '17. 다음에 바뀔 설계 (확정 · 미구현)', `
${note('plan', '이 장은 2026-12-11에 정한 설계 가운데 <b>아직 게임에 없는 부분</b>입니다. 같은 날 정한 입력 방식·조준, 기본 마법 재배치, 궁극기 삭제, 자동 술식, 시작 마법, 마나 회복, 화염·얼음·번개 진화, 융합 접근성(Lv3부터 융합 상대, 제단 교체)은 이미 들어가 3·6·7·8장에 반영했습니다. 영문 원본: <code>docs/GAME_DESIGN.md</code> 맨 위 두 번째 상자, <code>docs/SPELL_DATABASE.md</code> §0.6.')}
<h3>17-1. 진화와 융합의 원칙</h3>
<ul>
<li><b>진화는 같은 칸 안에서 커집니다.</b> 입력 방식, 조준, 마나 부류(0 / 낮음 / 중간 / 높음)를 그대로 유지하고 규모와 동작만 늘어납니다. 연사형은 진화해도 연사형입니다.</li>
<li><b>융합은 다른 칸으로 옮겨 갈 수 있습니다.</b> 손에 익은 조작이 바뀌는 것은 융합에서만 일어납니다. 융합 뒤에 연사형 마법이 하나도 남지 않으면 카드에 안내가 붙습니다.</li>
</ul>
<p>지금 있는 1단계 진화 10종은 모두 이 원칙대로 만들었습니다. 예전의 천둥 폭풍과 절대 영도는 더 이상 얻을 수 없고, 그 동작은 융합 마법에 다시 쓰려고 보관해 두었습니다(천둥 폭풍의 동작은 이미 전격 폭우에 들어갔습니다). 지금 빌드의 진화·융합 마법이 놓인 자리는 아래와 같습니다.</p>
${grid([...evolved, ...fused])}
<h3>17-2. 진화 계열 10개 — 최종 단계가 남음</h3>
<p>1단계(II)는 10개 원소 모두 게임에 있습니다(7장). 아래 표의 화살표 뒤쪽, 최종 단계(III)는 아직 없습니다.</p>
${table(['원소', '칸', '진화 → 최종', '1단계 (구현됨)', '최종 단계 (예정)'], [
  [el('fire'), '단발&nbsp;×&nbsp;방향', '지옥불 → 초신성', '무거운 화염구가 폭발하고 불타는 대지를 남김', '미정'],
  [el('water'), '단발&nbsp;×&nbsp;방향', '대해일 → 심연의 소용돌이', '더 넓고 긴 벽, 되돌아오는 물살이 적을 끌고 옴', '밀고 나간 해일이 끝에서 소용돌이로 말려 적을 가둠'],
  [el('ice'), '연사&nbsp;×&nbsp;방향', '빙하 창 → 영원한 빙하', '굵은 연사 창. 얼린 적이 조각상이 되어 파편으로 부서짐', '미정'],
  [el('lightning'), '연사&nbsp;×&nbsp;방향', '뇌격 사슬 → 신벌', '도약·분기·재타격이 늘어난 연사 번개', '미정'],
  [el('poison'), '지속&nbsp;×&nbsp;조준 없음', '역병 포자 → 부패의 정원', '독길을 지난 적에게 포자가 붙고, 그 적이 죽으면 새 독안개가 터짐', '독길을 따라 시체꽃이 피어남'],
  [el('wind'), '지속&nbsp;×&nbsp;조준 없음', '폭풍의 눈 → 하늘 가르기', '폭풍이 점점 커지며 주기적으로 칼날을 사방으로 던짐', '폭풍이 화면 범위로 커짐'],
  [el('earth'), '단발&nbsp;×&nbsp;지점', '지각 변동 → 거신의 등뼈', '큰 송곳과 단층선을 따라 솟는 송곳, 끝에 돌무더기', '미정'],
  [el('light'), '집중&nbsp;×&nbsp;방향', '성광의 프리즘 → 창세의 빛', '집중 광선이 프리즘을 지나 세 갈래로 갈라짐', '미정'],
  [el('dark'), '집중&nbsp;×&nbsp;지점', '공허의 장막 → 영원한 밤', '영역 안의 적이 눈이 멀고, 안에서 죽은 적에게서 그림자가 일어남', '오래 붙잡을수록 영역이 커지며 약한 적을 처형'],
  [el('gravity'), '지속&nbsp;×&nbsp;지점', '특이점 → 중력 붕괴', '더 오래 끌어당기고 파편이 주위를 돌며 벰', '미정'],
])}
<p>이미 만들어 둔 천둥 폭풍·절대 영도·지옥불의 동작은 버리지 않고, 칸이 맞는 융합 마법에 재활용합니다 (천둥 폭풍의 동작 → 전격 폭우).</p>
<h3>17-3. 융합 45종의 분포</h3>
${table(['입력 방식', '수', '예'], [
  ['연사', '1', '결정 전도체(얼음+번개) — 재료가 둘 다 연사형이라 연사형으로 남음'],
  ['단발', '14', '열충격, 플라스마 구체, 유성 낙하, 섬광 레일 …'],
  ['집중', '3', '맹화 독액(부채꼴 숨결), 태양 초점(커서 지점에 모이는 광선), 무지개 렌즈'],
  ['지속', '27', '지점 16 · 조준 없음 7 · 방향 4'],
])}
<p><b>전격 폭우(물+번개)</b>는 지금의 "지점에 깔리는 비구름"에서 <b>"일정 시간 내 주변 화면 범위에 비와 낙뢰"</b>(지속&nbsp;×&nbsp;조준 없음)로 바뀝니다. 융합은 지속형이 많으므로, 네 칸이 전부 "누르고 잊는" 마법이 되지 않게 조합을 점검하며 만듭니다. 전체 표는 <code>docs/SPELL_DATABASE.md</code> §0.6.</p>
<h3>17-4. 세계가 마법의 재료 — 이 게임의 대표 특징</h3>
<p>12장의 "세계 반응"은 이미 들어 있는 규칙입니다. 새로 만드는 것이 아니라 <b>보이게 하고 키웁니다.</b></p>
<ul>
<li><b>보이게</b>: 브리핑·화면·카드가 수치 대신 현상을 말합니다 ("웅덩이에 번개 → 전류가 번짐"). 세계 반응마다 알아볼 수 있는 연출을 붙입니다.</li>
<li><b>키우게</b>: 날씨마다 직접 써먹을 수 있는 대표 현상을 하나씩 둡니다. 폭우 = 곳곳의 웅덩이가 전류를 전달 · 강풍 = 불과 구름이 바람을 타고 흐르고 바람 마법으로 방향을 바꿈 · 한파 = 웅덩이가 얼어 적이 미끄러짐 · 저중력 = 띄운 적이 떨어지며 충격파.</li>
<li><b>마법 설계에 반영</b>: 새 마법마다 "세계에 무엇을 남기고 무엇과 반응하는지"를 정합니다.</li>
</ul>
<p>같은 화염구라도 어느 세계에서 쓰느냐에 따라 싸우는 방법이 달라지는 것이 목표입니다.</p>
<h3>17-5. 보류와 확인할 것</h3>
<ul>
<li><b>보류</b>: 4·5번째 봉인의 결계 해제를 보스 패턴 제거로 바꾸는 안. 지금처럼 결계 하나당 보스 체력 감소로 둡니다.</li>
<li><b>플레이로 확인</b> · 시작 마법에 따라 첫 1분의 난이도가 얼마나 달라지는지, 자동 칸에 둔 집중형이 마나를 계속 비우는 것이 불편하지 않은지.</li>
<li><b>나중에</b>: 마나, 재사용 대기, 각인 수치의 균형. 마법의 개성을 먼저 정하고 그다음에 맞춥니다.</li>
</ul>`);

// ── page ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const css = `
:root{--bg:#120e1a;--panel:#1b1626;--panel2:#231c31;--line:#3a3050;--text:#e9e2d4;--dim:#a79c8a;--gold:#d4b06a;--gold2:#f3dca4;--blue:#8fc4ff;--red:#ff8f85;--green:#9fe0a8}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:16px}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.75 "Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;word-break:keep-all;overflow-wrap:break-word}
.layout{display:grid;grid-template-columns:260px minmax(0,1fr);max-width:1280px;margin:0 auto}
nav{position:sticky;top:0;align-self:start;height:100vh;overflow:auto;padding:28px 18px;border-right:1px solid var(--line)}
nav .brand{font-weight:800;letter-spacing:.12em;color:var(--gold2);font-size:15px}nav .sub{color:var(--dim);font-size:13px;margin-bottom:18px}
nav a{display:block;padding:5px 10px;color:var(--dim);text-decoration:none;font-size:14.5px;border-left:2px solid transparent}
nav a:hover{color:var(--gold2);border-left-color:var(--gold)}
main{padding:36px 44px 120px;min-width:0}
h1{font-size:34px;line-height:1.25;margin:0 0 6px;color:var(--gold2);letter-spacing:.02em}.lead{color:var(--dim);margin:0 0 30px}
h2{font-size:25px;margin:64px 0 14px;padding-bottom:8px;border-bottom:1px solid var(--line);color:var(--gold2)}
h3{font-size:18.5px;margin:34px 0 10px;color:var(--gold)}h4{margin:0;font-size:18px}
p{margin:10px 0}ul,ol{padding-left:22px;margin:10px 0}li{margin:4px 0}
code{background:#0c0912;border:1px solid var(--line);padding:1px 6px;border-radius:4px;font-size:.9em}
kbd{display:inline-block;min-width:1.9em;text-align:center;padding:1px 7px;margin:0 2px;border:1px solid #6a5a3c;border-bottom-width:3px;border-radius:5px;background:#261f17;color:var(--gold2);font:600 .86em/1.5 ui-monospace,Consolas,monospace;white-space:nowrap}
.tw{overflow-x:auto;margin:12px 0}table{border-collapse:collapse;width:100%;font-size:15px}
th,td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--gold);font-weight:700;background:var(--panel);white-space:nowrap}
tbody tr:hover td{background:#191422}
td:first-child b{white-space:nowrap}
.el{display:inline-block;padding:0 9px;margin:1px 4px 1px 0;border-radius:999px;border:1px solid var(--c);color:var(--c);font-size:.88em;font-weight:700;white-space:nowrap}
.note{display:grid;grid-template-columns:auto 1fr;gap:12px;margin:16px 0;padding:12px 16px;border-radius:8px;background:var(--panel);border-left:4px solid var(--gold)}
.note>b:first-child{white-space:nowrap;font-size:13px;letter-spacing:.04em;color:var(--gold)}
.note.now{border-left-color:var(--blue)}.note.now>b{color:var(--blue)}.note.plan{border-left-color:#9a8cff}.note.plan>b{color:#b9adff}.note.tip{border-left-color:var(--green)}.note.tip>b{color:var(--green)}.note.warn{border-left-color:var(--red)}.note.warn>b{color:var(--red)}
figure{margin:18px 0}.shot{position:relative;border:1px solid var(--line);border-radius:8px;overflow:hidden}.shot img{display:block;width:100%;height:auto}
figcaption{color:var(--dim);font-size:14px;margin-top:6px}
.mk{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#f3dca4;color:#1a1207;font:800 14px/26px system-ui;text-align:center;font-style:normal;box-shadow:0 0 0 2px #1a1207,0 2px 8px #000}
.spells{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px;margin:14px 0}
.spell{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-top:3px solid var(--c);border-image:linear-gradient(90deg,var(--c),var(--c2)) 1;padding:14px 16px}
.spell header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}
.tags{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.tag{font-size:12.5px;padding:0 8px;border-radius:4px;border:1px solid var(--line);color:var(--dim);white-space:nowrap}.tag.ok{color:var(--green);border-color:#3f6b47}.tag.wip{color:#d9b676;border-color:#6a5a3c}
.spell p{margin:6px 0;color:#d6cebf;font-size:15px}.spell dl{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;margin:10px 0;font-size:14.5px}
.spell dl div{display:flex;justify-content:space-between;gap:10px;border-bottom:1px dashed #2f2742;padding:2px 0}.spell dt{color:var(--dim)}.spell dd{margin:0;font-weight:700;text-align:right}
.levels{list-style:none;padding:0;margin:8px 0 0;font-size:14.5px}.levels li{padding:3px 0}.levels b{display:inline-block;min-width:34px;color:var(--gold)}
.small{font-size:14px;color:var(--dim)}
.rar{font-weight:700}.r0{color:#cfc6b4}.r1{color:#7fb6ff}.r2{color:#c79bff}.r3{color:#ffc46a}
.cardwrap{display:grid;grid-template-columns:300px 1fr;gap:26px;align-items:start;margin:14px 0}
.mock{background:linear-gradient(180deg,#2a2140,#1a1528);border:1px solid #6a5a3c;padding:16px 18px 14px;text-align:center;box-shadow:0 8px 30px #0008;counter-reset:c}
.mock>*{position:relative}.mock>*::before{counter-increment:c;content:counter(c);position:absolute;left:-34px;top:50%;transform:translateY(-50%);width:22px;height:22px;border-radius:50%;background:#f3dca4;color:#1a1207;font:800 12px/22px system-ui;text-align:center}
.mock .m-ico{display:none}.m-kind{color:var(--dim);font-size:13px;letter-spacing:.2em}.m-kind i{position:absolute;left:0;top:0;font-style:normal;border:1px solid #6a5a3c;padding:0 6px;font-size:12px;letter-spacing:0;color:var(--gold2)}
.m-name{font-size:23px;font-weight:800;letter-spacing:.12em;margin:10px 0 2px}.m-name::before{display:none}.m-kind::before{top:50%}
.m-el{margin-bottom:2px}.m-cast{display:flex;gap:5px;justify-content:center;margin:8px 0;font-size:12.5px}.m-cast span{border:1px solid #4a3f2c;padding:0 7px;color:#fff4d0}.m-cast .free{color:var(--green)}
.m-lv{color:var(--gold);font-size:14px;margin:6px 0 10px}.m-lv .new{border:1px solid var(--gold);padding:0 8px;font-size:11px;letter-spacing:.2em;margin-right:6px}
.m-lines{list-style:none;padding:10px 0 0;margin:0;text-align:left;font-size:14px;border-top:1px solid #4a3f2c}.m-lines li{margin:4px 0}.m-lines .st{display:flex;justify-content:space-between;color:var(--dim)}.m-lines .st b{color:#fff}
.m-syn{text-align:left;font-size:13px;color:var(--dim);border-top:1px solid #4a3f2c;margin-top:10px;padding-top:8px}.m-syn div{position:relative;margin:3px 0}
.m-syn::before{display:none}.m-syn div::before{counter-increment:c;content:counter(c);position:absolute;left:-34px;top:50%;transform:translateY(-50%);width:22px;height:22px;border-radius:50%;background:#f3dca4;color:#1a1207;font:800 12px/22px system-ui;text-align:center}
.up{color:#ffd87a}.dn{color:#9aa0ad}
.callouts{margin:0;padding-left:24px}.callouts li{margin:7px 0}
.faq dt{font-weight:700;color:var(--gold2);margin-top:14px}.faq dd{margin:4px 0 0 0;color:#d6cebf}
.foot{margin-top:70px;padding-top:16px;border-top:1px solid var(--line);color:var(--dim);font-size:13.5px}
@media(max-width:900px){.layout{grid-template-columns:1fr}nav{position:static;height:auto;border-right:0;border-bottom:1px solid var(--line)}main{padding:24px 18px 80px}.cardwrap{grid-template-columns:1fr}.mock{margin-left:34px}}
`;
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ARCANOVA — 게임 설명서</title><style>${css}</style></head>
<body><div class="layout">
<nav><div class="brand">ARCANOVA</div><div class="sub">게임 설명서 · ${today}</div>
${S.map((s) => `<a href="#${s.id}">${esc(s.title)}</a>`).join('\n')}</nav>
<main>
<h1>게임 설명서</h1>
<p class="lead">아르카노바 (ARCANOVA) — 부서진 세계의 메아리 · 조작 시제품 빌드 (${today})</p>
${S.map((s) => `<section id="${s.id}"><h2>${esc(s.title)}</h2>${s.html}</section>`).join('\n')}
<div class="foot">이 문서는 <code>npx tsx tools/docs/build_manual.ts</code>로 게임 데이터에서 생성됩니다. 게임 수치를 바꾼 뒤 다시 실행하면 표가 갱신됩니다.</div>
</main></div></body></html>`;
writeFileSync(resolve('docs/GAME_MANUAL.html'), html, 'utf-8');
console.log(`docs/GAME_MANUAL.html  ${(html.length / 1024).toFixed(0)} KB  sections ${S.length}  spells ${all.length} (base ${base.length}, evolved ${evolved.length}, fused ${fused.length})  passives ${Object.keys(PASSIVES).length}  relics ${Object.keys(RELICS).length}  enemies ${ENEMY_TYPES.length}`);
