// 테스트 설정 (playtest panel) — DEV / QA BUILDS ONLY. Loaded by src/scenes/game.ts through a dynamic import behind the
// compile-time literal __DEV_TOOLS__, so neither this module, its strings nor its CSS exist in the release bundle.
// F2 (or the corner tag) opens a sheet that pauses the run (Run.paused, the flag the pause screen uses) and lets the
// designer set any spell in any slot, spawn situations, jump time, toggle conveniences, read live measurements,
// tune per-spell damage / mana multipliers and load the watch list. Every sim change goes through sim.dev
// (src/sim/sim.ts; docs/FX_CONTRACT.md § playtest dev hooks).
import './playtest.css';
import { blockTestRun } from '../cloud';
import type { InputState, SimApi } from '../../sim/api';
import type { GameUI } from '../index';
import { h, clear, elUi, fmtTime, fmtNum, LiveText } from '../dom';
import { spellIcon } from '../icons';
import { CALAMITIES } from '../../data/calamities';
import { t as translate, spellName, enemyName, passiveName, elementName } from '../../i18n/index';
import { reactionName } from '../reactionInfo';
import { SPELLS, SPELL_IDS } from '../../data/spells/index';
import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { ENEMY_TYPES } from '../../data/enemies';
import { REACTIONS } from '../../data/reactions';
import { PASSIVES, MAX_PASSIVE_SLOTS, passiveCap } from '../../data/passives';
import { CHARACTERS, DEFAULT_CHARACTER } from '../../data/characters';
import { BIND, keyLabel } from '../../core/bindings';
import { Meter, type MeterView } from './meter';
import { WATCH_LIST, checkWatchList, type Scenario, type WatchEntry } from './watchlist';

/** What the panel needs from the scene's Run (src/scenes/game.ts). */
export interface PlaytestRun { readonly sim: SimApi; paused: boolean; timeScale: number; readonly ended: boolean; readonly input: InputState }
export interface PlaytestHost { ui: GameUI; getRun(): PlaytestRun | null }

type TabId = 'spells' | 'scene' | 'time' | 'comfort' | 'meter' | 'tune' | 'watch';
const TABS: Array<[TabId, string]> = [
  ['spells', '마법 세팅'], ['scene', '상황'], ['time', '시간·성장'], ['comfort', '편의'], ['meter', '계측'], ['tune', '수치 조정'], ['watch', '점검 목록'],
];
const LS_KEY = 'arcane.playtest.v1';
type Loadout = Array<[string, number]>;
interface Saved { presets: Array<Loadout | null>; meter: boolean }

const TRASH = ['shardling', 'wisp', 'dartling'];
const MID = ['geode', 'sentinel', 'splitter'];
const ELITE = 'sentinel';
const INNATE_OPTS: Array<[number, string]> = [[0, '없음'], [1, '젖음'], [2, '불붙음'], [3, '서리']];
const WARD_KINDS = REACTIONS.map((r, k) => ({ r, k })).filter(({ r }) => r.event && r.id !== 'evaporate');
const TIME_JUMPS = [3, 6, 10, 15, 20];
const SPEEDS = [0.5, 1, 2];
const GROUPS: Array<[string, (tier: number) => boolean]> = [['기본', (t) => t === 0], ['진화', (t) => t === 1 || t === 2], ['융합', (t) => t >= 3]];
const SCENARIO_LABEL: Record<Scenario, string> = { trash: '잡몹 무리', mid: '중형 무리', boss: '보스' };

function loadSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as Partial<Saved> | null;
    const presets = Array.isArray(s?.presets) ? s!.presets.slice(0, 3) : [];
    while (presets.length < 3) presets.push(null);
    return { presets, meter: !!s?.meter };
  } catch { return { presets: [null, null, null], meter: false }; }
}
const btn = (label: string, onClick: () => void, cls = '', attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement =>
  h('button', `btn btn-s pt-b ${cls}`, { type: 'button', onclick: (e: Event) => { e.preventDefault(); onClick(); }, ...attrs }, label);
const icon = (id: string, cls = ''): HTMLElement => h('span', `pt-ico ${cls}`, { html: spellIcon(id) });
const mul = (v: number): string => '×' + v.toFixed(2);
const isBase = (id: string): boolean => (SPELLS[id]?.tier ?? 0) === 0;
const lvText = (id: string, level: number): string => (isBase(id) ? `Lv.${level}` : '완성형');

export function installPlaytest(host: PlaytestHost): void {
  const { ui } = host;
  const saved = loadSaved();
  const store = (): void => { try { localStorage.setItem(LS_KEY, JSON.stringify(saved)); } catch { /* private mode */ } };
  const watchProblems = checkWatchList();
  if (watchProblems.length) console.error('[playtest] 점검 목록에 잘못된 마법 id가 있습니다:\n' + watchProblems.join('\n'));

  // ---- per-run panel state (reset when a new run starts)
  let run: PlaytestRun | null = null;
  let open = false, tab: TabId = 'spells', selSlot = 0, pickLevel = 5, elFilter: ElementId | '' = '', query = '';
  let bossPreview='';
  let innate = 0, ward = '', freeType = 'shardling', freeCount = 6, freeElite = false;
  let noSpawn = false, invincible = false, infMana = false, noCd = false, lastJump: number | null = null;
  const muls = new Map<string, { dmg: number; mana: number }>();
  let dir = { x: 0, z: 1 };
  let exportText = '';
  const meter = new Meter();
  let live: Array<() => void> = [];

  // ---- DOM
  const tag = h('button', 'pt-tag', { type: 'button', title: '테스트 설정 (F2)', onclick: () => toggle() }, h('b', null, null, 'F2'), ' 테스트');
  const meterBox = h('div', 'pt-meter');
  const tabsEl = h('div', 'pt-tabs');
  const body = h('div', 'pt-body');
  const msg = h('div', 'pt-msg');
  const timeLbl = new LiveText(h('span', 'pt-head-time'));
  const sheet = h('div', 'pt-sheet',
    null,
    h('div', 'pt-head', null,
      h('div', 'pt-title', null, h('span', 'display gold-text', null, '테스트 설정'), h('span', 'pt-sub', null, '개발·QA 빌드 전용 · 열려 있는 동안 게임 일시정지')),
      timeLbl.el,
      btn('닫기  F2 / Esc', () => close(), 'pt-close')),
    tabsEl, body,
    h('div', 'pt-foot', null, msg));
  const panel = h('div', 'playtest-panel hidden', null, sheet);
  ui.root.append(meterBox, tag, panel);

  const say = (text: string, bad = false): void => { msg.textContent = text; msg.classList.toggle('bad', bad); };

  // ---- helpers over the sim
  const sim = (): SimApi | null => run?.sim ?? null;
  const starter = (s: SimApi): string => s.stats.timeline.find(e => e.type === 'spellNew')?.id
    ?? CHARACTERS[s.config.characterId]?.startSpell ?? CHARACTERS[DEFAULT_CHARACTER]?.startSpell ?? 'fireball';
  const loadout = (s: SimApi): Loadout => s.player.spells.map((v) => [v.id, v.level]);
  /** Make the slots exactly `list` (dense, in order), using the sim's own grant / remove (dev.setSlot / clearSlot). */
  const applyLoadout = (s: SimApi, list: Loadout): void => {
    list.slice(0, BIND.slots.length).forEach(([id, lv], k) => s.dev.setSlot?.(k, id, lv));
    for (let k = s.player.spells.length - 1; k >= list.length; k--) s.dev.clearSlot?.(k);
  };
  const ahead = (dist: number): { x: number; z: number } => { const p = sim()!.player; return { x: p.x + dir.x * dist, z: p.z + dir.z * dist }; };
  const alive = (s: SimApi): number => { const e = s.enemies; let n = 0; for (let i = 0; i < e.count; i++) if (e.state[i] !== 2) n++; return n; };
  /** Spawn `n` enemies in a disc `dist` m ahead along the aim direction captured when the panel opened. */
  const spawnPack = (types: string[], n: number, opts: { elite?: number; ward?: number; innate?: number }, dist = 9): number => {
    const s = sim(); if (!s) return 0;
    const c = ahead(dist), r = n <= 1 ? 0 : 1.15 * Math.sqrt(n), before = alive(s);
    for (let i = 0; i < n; i++) {
      const rr = r * Math.sqrt((i + 0.5) / n), a = i * 2.39996;
      s.dev.spawnEnemy(types[i % types.length], c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, opts);
    }
    return alive(s) - before;
  };
  const wardOpt = (): number | undefined => (ward === '' ? undefined : +ward);
  const spawnBoss = (drill=false): void => {
    const s = sim(); if (!s) return;
    if (s.bossActive) { say('이미 보스전 중입니다.', true); return; }
    const c = ahead(9);
    s.dev.triggerBoss(c.x, c.z, bossPreview,drill);
    if(s.bossActive && drill){say('고유기만 반복합니다. F2로 닫아 보세요. 원소 폭주 기관은 피스톤과 집게를 번갈아 씁니다.');return;}
    say(s.bossActive ? '보스 소환 — 앞쪽 9 m. 첫 공격은 고유기입니다. 보스를 쓰러뜨리면 승리합니다.' : '보스를 부를 수 없음 (이번 판에서 이미 처치했거나 자리가 없음).', !s.bossActive);
  };
  const spawnScenario = (sc: Scenario): void => {
    if (sc === 'boss') { spawnBoss(); return; }
    const n = sc === 'trash' ? spawnPack(TRASH, 12, { innate }) : spawnPack(MID, 6, { innate });
    say(`${SCENARIO_LABEL[sc]} ${n}마리 소환 — 앞쪽 9 m`);
  };
  /** Remove every enemy without ending the run: the boss is dismissed first (dev.killAll alone would count as a victory). */
  const clearEnemies = (s: SimApi): void => { s.dev.dismissBoss?.(); s.dev.killAll(); };
  const setNoSpawn = (v: boolean): void => { noSpawn = v; sim()?.dev.setNoSpawn?.(v); };

  // ---- open / close (pauses through Run.paused, the pause screen's mechanism)
  function canOpen(): boolean { const r = host.getRun(); return !!r && !r.ended && ui.screen === 'hud'; }
  function openPanel(): void {
    if (open || !canOpen()) return;
    blockTestRun();
    run = host.getRun();
    const s = run!.sim, p = s.player, inp = run!.input;
    let dx = 0, dz = 0;
    if (Number.isFinite(inp.targetX) && Number.isFinite(inp.targetZ)) { dx = (inp.targetX as number) - p.x; dz = (inp.targetZ as number) - p.z; }
    if (Math.hypot(dx, dz) < 0.5) { dx = p.aimX; dz = p.aimZ; }
    const l = Math.hypot(dx, dz); dir = l > 1e-3 ? { x: dx / l, z: dz / l } : { x: 0, z: 1 };
    open = true; run!.paused = true;
    panel.classList.remove('hidden'); tag.classList.add('hidden'); meterBox.classList.add('hidden');
    render();
  }
  function close(resume = true): void {
    if (!open) return;
    open = false;
    panel.classList.add('hidden');
    const r = host.getRun();
    if (resume && r && r === run && !r.ended && ui.screen === 'hud') r.paused = false;
  }
  function toggle(): void { if (open) close(); else openPanel(); }

  // keys: F2 toggles; while open nothing reaches the game or the menus (typing in the filter still works)
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.code === 'F2') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) toggle(); return; }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    e.stopImmediatePropagation();
  }, true);

  // ---- rendering
  let shownTab: TabId | null = null;
  function render(): void {
    live = [];
    const keep = shownTab === tab ? body.scrollTop : 0;
    shownTab = tab;
    clear(tabsEl);
    for (const [id, label] of TABS) {
      tabsEl.append(h('button', `pt-tab${id === tab ? ' on' : ''}`, { type: 'button', 'data-tab': id, onclick: () => { tab = id; render(); } }, label));
    }
    clear(body);
    const s = sim(); if (!s) return;
    const f = { spells: tabSpells, scene: tabScene, time: tabTime, comfort: tabComfort, meter: tabMeter, tune: tabTune, watch: tabWatch }[tab];
    body.append(f(s));
    body.scrollTop = keep;
    for (const fn of live) fn();
  }
  const section = (title: string, ...kids: Array<Node | string | null | false>): HTMLElement => h('section', 'pt-sec', null, h('h3', 'pt-h', null, title), ...kids);
  const row = (...kids: Array<Node | string | null | false>): HTMLElement => h('div', 'pt-row', null, ...kids);
  const note = (text: string): HTMLElement => h('p', 'pt-note', null, text);
  const toggleBtn = (label: string, on: boolean, set: (v: boolean) => void): HTMLButtonElement =>
    btn(`${label}  ${on ? '켜짐' : '꺼짐'}`, () => { set(!on); render(); }, on ? 'on' : '');

  // 1 · 마법 세팅 -----------------------------------------------------------------------------------------------
  function tabSpells(s: SimApi): HTMLElement {
    const wrap = h('div');
    const spells = s.player.spells;
    if (selSlot > spells.length) selSlot = spells.length;
    const slotsEl = h('div', 'pt-slots');
    for (let k = 0; k < BIND.slots.length; k++) {
      const v = spells[k];
      const key = keyLabel(BIND.slots[k] ?? '');
      const card = h('div', `pt-slot${k === selSlot ? ' sel' : ''}${v ? '' : ' empty'}`, { 'data-interactive': true, 'data-slot': k, onclick: () => { selSlot = Math.min(k, spells.length); render(); } },
        h('div', 'pt-slot-k', null, `${k + 1}칸 · ${key}`),
        v ? icon(v.id, 'big') : h('span', 'pt-ico big none'),
        h('div', 'pt-slot-n', null, v ? spellName(v.id) : '빈 칸'),
        h('div', 'pt-slot-l', null, v ? lvText(v.id, v.level) : k === spells.length ? '여기에 추가' : '—'),
        v ? h('div', 'pt-slot-el', null, ...v.elements.map((e) => h('span', null, { style: `color:${elUi(e)}` }, elementName(e)))) : null,
        v ? btn('칸 비우기', () => { s.dev.clearSlot?.(k); say(`${k + 1}칸을 비움 — 뒤 칸이 한 칸씩 앞으로 당겨집니다.`); render(); }, 'pt-mini') : null);
      slotsEl.append(card);
    }
    wrap.append(section('지금 가진 마법 — 칸을 누르고 아래에서 고르기', slotsEl));

    // presets
    const pre = row(btn('초기 상태', () => { applyLoadout(s, [[starter(s), 1]]); selSlot = 0; say(`초기 상태: ${spellName(starter(s))} Lv.1만 남김`); render(); }));
    saved.presets.forEach((p, i) => {
      pre.append(h('span', 'pt-preset', null,
        h('span', 'pt-preset-n', { title: p ? p.map(([id, lv]) => `${spellName(id)} ${lvText(id, lv)}`).join(' · ') : '비어 있음' }, `저장한 세팅 ${i + 1}`),
        btn('저장', () => { saved.presets[i] = loadout(s); store(); say(`저장한 세팅 ${i + 1}에 저장`); render(); }, 'pt-mini'),
        btn('불러오기', () => { if (!p) return; applyLoadout(s, p); say(`저장한 세팅 ${i + 1} 불러옴`); render(); }, 'pt-mini', { disabled: !p })));
    });
    wrap.append(section('프리셋', pre));

    // picker
    const target = selSlot < spells.length ? `${selSlot + 1}칸 (${spellName(spells[selSlot].id)}) 바꾸기` : `${spells.length + 1}칸에 추가`;
    const chips = row(h('button', `pt-chip${elFilter === '' ? ' on' : ''}`, { type: 'button', onclick: () => { elFilter = ''; render(); } }, '전체'));
    for (const e of ELEMENT_IDS) chips.append(h('button', `pt-chip${elFilter === e ? ' on' : ''}`, { type: 'button', style: `--c:${elUi(e)}`, onclick: () => { elFilter = e; render(); } }, elementName(e)));
    const levels = h('span', 'pt-levels', null, h('span', 'pt-lbl', null, '기본 마법 레벨'));
    for (let lv = 1; lv <= 5; lv++) levels.append(h('button', `pt-chip${pickLevel === lv ? ' on' : ''}`, { type: 'button', onclick: () => { pickLevel = lv; render(); } }, `Lv.${lv}`));
    const grid = h('div', 'pt-pick');
    const fillGrid = (): void => {
      clear(grid);
      const q = query.trim().toLowerCase();
      for (const [label, test] of GROUPS) {
        const ids = SPELL_IDS.filter((id) => test(SPELLS[id].tier) && (!elFilter || SPELLS[id].elements.includes(elFilter))
          && (!q || spellName(id).toLowerCase().includes(q) || id.toLowerCase().includes(q)));
        const all = SPELL_IDS.filter((id) => test(SPELLS[id].tier)).length;
        grid.append(h('div', 'pt-grp', null, `${label} ${ids.length}/${all}`));
        const g = h('div', 'pt-tiles');
        for (const id of ids) {
          const at = spells.findIndex((v) => v.id === id);
          g.append(h('button', `pt-tile${at >= 0 ? ' owned' : ''}`, { type: 'button', 'data-id': id, title: SPELLS[id].elements.map((e) => elementName(e)).join(' + '), onclick: () => {
            const lv = isBase(id) ? pickLevel : 1;
            const k = s.dev.setSlot?.(selSlot, id, lv) ?? -1;
            if (k < 0) say('넣을 수 없음', true);
            else say(`${k + 1}칸: ${spellName(id)} ${lvText(id, lv)}${at >= 0 && at !== k ? ` (${at + 1}칸과 자리 바꿈)` : ''}`);
            render();
          } }, icon(id), h('span', 'pt-tile-n', null, spellName(id)), at >= 0 ? h('span', 'pt-tile-at', null, `${at + 1}칸`) : null));
        }
        if (!ids.length) g.append(h('span', 'pt-note', null, '없음'));
        grid.append(g);
      }
    };
    const search = h('input', 'pt-search', { type: 'text', placeholder: '이름으로 찾기', value: query, oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; fillGrid(); } });
    fillGrid();
    wrap.append(section(`마법 고르기 — ${target}`, row(search, levels), chips,
      note('고르면 그 칸의 마법이 바로 바뀝니다. 이미 다른 칸에 있는 마법을 고르면 두 칸이 자리를 바꿉니다. 진화·융합 마법은 레벨이 없는 완성형입니다.'), grid));
    return wrap;
  }

  // 2 · 상황 ----------------------------------------------------------------------------------------------------
  function tabScene(s: SimApi): HTMLElement {
    const wrap = h('div');
    const innateSel = h('select', 'pt-sel', { onchange: (e: Event) => { innate = +(e.target as HTMLSelectElement).value; } },
      ...INNATE_OPTS.map(([v, l]) => h('option', null, { value: v, selected: v === innate }, l)));
    const bossSel=h('select','pt-sel',{'aria-label':'재앙 선택',onchange:(e:Event)=>{bossPreview=(e.target as HTMLSelectElement).value;}},
      h('option',null,{value:'',selected:!bossPreview},'이번 세계의 재앙'),
      ...Object.keys(CALAMITIES).map(id=>h('option',null,{value:id,selected:bossPreview===id},translate('calamity.'+id))));
    const wardSel = h('select', 'pt-sel', { onchange: (e: Event) => { ward = (e.target as HTMLSelectElement).value; } },
      h('option', null, { value: '', selected: ward === '' }, '무작위 (보통 규칙)'), h('option', null, { value: '0', selected: ward === '0' }, '결계 없음'),
      ...WARD_KINDS.map(({ r, k }) => h('option', null, { value: k + 1, selected: ward === String(k + 1) }, reactionName(r.id))));
    const aliveLbl = new LiveText(h('span', 'pt-val'));
    live.push(() => aliveLbl.set(`살아 있는 적 ${alive(s)}`));
    wrap.append(section('빠른 소환 — 열 때 조준하던 방향 앞쪽',
      row(btn('잡몹 무리 ×12', () => spawnScenario('trash')), btn('중형 무리 ×6', () => spawnScenario('mid')),
        btn('정예 1', () => { const n = spawnPack([ELITE], 1, { elite: 1, ward: wardOpt(), innate }); say(n ? `정예 ${enemyName(ELITE)} 소환 — 결계: ${ward === '' ? '무작위' : ward === '0' ? '없음' : reactionName(REACTIONS[+ward - 1].id)}` : '소환 실패 (적 수 한도)', !n); }),
        ),
      row(h('label','pt-lbl',null,'재앙 선택'),bossSel,btn('보스 소환', () => spawnBoss()),btn('고유기 연습',()=>spawnBoss(true))),
      row(h('label', 'pt-lbl', null, '정예 결계 (깨는 반응)'), wardSel, h('label', 'pt-lbl', null, '미리 걸린 상태'), innateSel),
      note('미리 걸린 상태는 보스를 뺀 모든 소환에 붙고, 반응으로 사라져도 2.5초 뒤 다시 걸립니다 (게임의 \'흠뻑 젖은 / 불붙은 / 서리 덮인\' 적과 같은 규칙). 적 능력치는 소환하는 순간의 게임 시간으로 정해집니다.')));

    const typeSel = h('select', 'pt-sel', { onchange: (e: Event) => { freeType = (e.target as HTMLSelectElement).value; } },
      ...ENEMY_TYPES.filter((d) => d.role !== 'boss').map((d) => h('option', null, { value: d.id, selected: d.id === freeType }, `${enemyName(d.id)} · ${d.tier === 'trash' ? '잡몹' : '중형'}`)));
    const cnt = new LiveText(h('span', 'pt-val num'));
    cnt.set(freeCount);
    const step = (d: number) => () => { freeCount = Math.max(1, Math.min(30, freeCount + d)); cnt.set(freeCount); };
    wrap.append(section('직접 소환',
      row(typeSel, h('span', 'pt-step', null, btn('−', step(-1), 'pt-mini'), cnt.el, btn('+', step(1), 'pt-mini'), btn('+5', step(5), 'pt-mini')),
        toggleBtn('정예로', freeElite, (v) => { freeElite = v; }),
        btn('소환', () => { const n = spawnPack([freeType], freeCount, { elite: freeElite ? 1 : 0, ward: freeElite ? wardOpt() : undefined, innate }); say(`${enemyName(freeType)} ${n}마리 소환`); }, 'btn-primary'))));

    wrap.append(section('정리',
      row(btn('적 전부 제거', () => { clearEnemies(s); say('적을 모두 제거 (보상 없음, 보스는 승리 없이 퇴장)'); }),
        toggleBtn('자연 스폰', !noSpawn, (v) => { setNoSpawn(!v); say(v ? '자연 스폰 켬' : '자연 스폰 끔 — 파도·무리·보물 수호대가 나오지 않습니다'); }),
        aliveLbl.el)));
    return wrap;
  }

  // 3 · 시간·성장 ------------------------------------------------------------------------------------------------
  function tabTime(s: SimApi): HTMLElement {
    const wrap = h('div');
    const t = new LiveText(h('span', 'pt-val'));
    live.push(() => t.set(`지금 ${fmtTime(s.time)}${lastJump !== null ? ` · 마지막 이동 ${lastJump}분` : ''}`));
    wrap.append(section('시간 이동',
      row(...TIME_JUMPS.map((m) => btn(`${m}분`, () => { s.dev.setTime(m * 60); lastJump = m; say(`${m}:00으로 이동 — 이후 소환되는 적부터 그 시간의 체력·피해로 나옵니다`); render(); }, lastJump === m ? 'on' : '')), t.el),
      note('게임 감독은 시간에 따라 적을 강하게 만듭니다. 이미 있는 적은 그대로이고, 새로 소환되는 적부터 적용됩니다.')));

    const p = s.player;
    wrap.append(section('플레이어 레벨',
      row(btn('−1', () => { s.dev.setLevel(p.level - 1); render(); }, 'pt-mini'), h('span', 'pt-val num big', null, `Lv.${p.level}`),
        btn('+1', () => { s.dev.setLevel(p.level + 1); render(); }, 'pt-mini'), btn('+5', () => { s.dev.setLevel(p.level + 5); render(); }, 'pt-mini'),
        btn('레벨업 선택지 열기', () => { s.dev.forceOffer('levelUp'); close(); }, 'btn-primary')),
      note('레벨은 반응 피해의 기본값에 들어갑니다. 레벨업 선택지를 열면 이 창이 닫히고 카드가 나옵니다.')));

    // growth cards (evolve / fuse eligible now — same filter the offer uses)
    const opts = s.growthOptions?.() ?? [];
    const seen = new Set<string>(), cards: HTMLElement[] = [];
    const blocked = opts.filter((o) => o.blocked);
    for (const o of opts) {
      const results: Array<[string, string]> = [];
      if (o.evolve) results.push([o.evolve, `${spellName(o.spellId)} 진화`]);
      for (const f of o.fuse ?? []) results.push([f.result, `${spellName(o.spellId)} + ${spellName(s.player.spells[f.partnerSlot]?.id ?? '')}`]);
      for (const [id, from] of results) {
        if (seen.has(id)) continue; seen.add(id);
        cards.push(h('button', 'pt-tile wide', { type: 'button', 'data-id': id, onclick: () => {
          close();
          const ok = s.dev.offerGrowth?.(id) ?? false;
          if (!ok) { openPanel(); say(`${spellName(id)}: 지금은 받을 수 없음`, true); }
        } }, icon(id), h('span', 'pt-tile-n', null, spellName(id)), h('span', 'pt-tile-at', null, from)));
      }
    }
    const baseOwned = s.player.spells.filter((v) => v.tier === 0);
    wrap.append(section('원하는 카드 받기 — 진화·융합',
      cards.length ? h('div', 'pt-tiles wide', null, ...cards) : note('지금 받을 수 있는 진화·융합 카드가 없습니다. 기본 마법이 Lv.5여야 진화하고, Lv.5 기본 마법 두 개가 있어야 융합합니다.'),
      blocked.length ? note(`막힌 선택지: ${blocked.map((o) => `${spellName(o.spellId)} (${o.blocked === 'banished' ? '추방됨' : '이번 판 원소에 없음'})`).join(', ')}`) : null,
      row(btn('가진 기본 마법 모두 Lv.5로', () => { baseOwned.forEach((v) => s.dev.setSlot?.(s.player.spells.indexOf(v), v.id, 5)); say('기본 마법을 모두 Lv.5로'); render(); }, '', { disabled: !baseOwned.some((v) => v.level < 5) })),
      note('카드를 고르면 이 창이 닫히고, 실제 선택지와 같은 길(카드 선택)로 적용되어 진화·융합 연출이 나옵니다.')));

    // passives
    const owned = s.player.passives;
    const pas = h('div', 'pt-tiles');
    for (const id of Object.keys(PASSIVES)) {
      const cap = passiveCap(id, s.config.difficulty), have = owned.find((q) => q.id === id), lv = have?.level ?? 0;
      const full = !have && owned.length >= MAX_PASSIVE_SLOTS;
      pas.append(h('button', `pt-tile${have ? ' owned' : ''}`, { type: 'button', disabled: lv >= cap || full, onclick: () => {
        const ok = s.dev.grantPassive?.(id) ?? false; say(ok ? `${passiveName(id)} Lv.${lv + 1}` : `${passiveName(id)}: 올릴 수 없음`, !ok); render();
      } }, h('span', 'pt-tile-n', null, passiveName(id)), h('span', 'pt-tile-at', null, `Lv.${lv}/${cap}`)));
    }
    wrap.append(section(`각인 (패시브) — ${owned.length}/${MAX_PASSIVE_SLOTS}칸`, pas, note('누를 때마다 1레벨씩 올립니다 (선택지에서 고르는 것과 같은 함수). 빼는 기능은 없습니다.')));
    return wrap;
  }

  // 4 · 편의 -----------------------------------------------------------------------------------------------------
  function tabComfort(s: SimApi): HTMLElement {
    const wrap = h('div');
    wrap.append(section('토글',
      row(toggleBtn('무적', invincible, (v) => { invincible = v; s.dev.setInvincible(v); }),
        toggleBtn('마나 무한', infMana, (v) => { infMana = v; s.dev.setInfiniteMana?.(v); }),
        toggleBtn('쿨타임 없음', noCd, (v) => { noCd = v; s.dev.setNoCooldown?.(v); })),
      note('마나 무한: 시전 직전마다 마나를 가득 채웁니다 (마나 사용량은 그대로 계측). 마나가 가득 찬 상태라 반응으로 얻는 마나는 낮게 계측됩니다.'),
      note('쿨타임 없음: 재사용 대기가 0.12초를 넘지 않게 합니다 (누르고 있을 때 매 프레임 시전되지 않도록 둔 최소 간격). 지속형은 효과가 끝나야 다시 쓸 수 있는 규칙이 그대로입니다.')));
    const r = run!;
    wrap.append(section('게임 속도',
      row(...SPEEDS.map((v) => btn(`×${v}`, () => { r.timeScale = v; say(`게임 속도 ×${v}`); render(); }, r.timeScale === v ? 'on' : '')),
        btn('체력·마나 가득', () => { s.dev.refill?.(); say('체력·마나 가득'); }))));
    return wrap;
  }

  // 5 · 계측 -----------------------------------------------------------------------------------------------------
  function tabMeter(s: SimApi): HTMLElement {
    const wrap = h('div');
    const box = h('div', 'pt-meter-in');
    live.push(() => paintMeter(box, meter.view(s), true));
    wrap.append(section('계측 — 최근 10초 (게임 시간)',
      row(toggleBtn('계측 표시 (창 닫아도 화면 왼쪽에)', saved.meter, (v) => { saved.meter = v; store(); }),
        btn('계측 초기화', () => { meter.reset(s); say('계측 초기화'); render(); })),
      box,
      note('모든 값은 게임 기록(sim.stats)의 차이로 계산합니다. 칸별 피해는 그 마법이 직접 준 피해이고, 반응 피해와 지속 피해(연소·중독 등)는 따로 셉니다. 창이 열려 일시정지된 동안은 시간이 흐르지 않습니다.')));
    return wrap;
  }
  function paintMeter(box: HTMLElement, v: MeterView, wide: boolean): void {
    clear(box);
    const line = (k: string, val: string, cls = '') => h('div', `pt-m-row ${cls}`, null, h('span', 'pt-m-k', null, k), h('span', 'pt-m-v num', null, val));
    box.append(h('div', 'pt-m-title', null, `계측 · 최근 ${v.span ? Math.round(v.span) : 0}초`));
    box.append(line('초당 피해', fmtNum(v.dps), 'big'));
    for (const sl of v.slots) box.append(line(`  ${spellName(sl.id)}`, fmtNum(sl.dps), 'sub'));
    box.append(line('  반응 피해', fmtNum(v.dpsRx), 'sub'), line('  지속 피해', fmtNum(v.dpsDot), 'sub'));
    box.append(line('반응', `${v.reactions}회 · ${v.reactPerSec.toFixed(1)}/초`));
    if (v.topReactions.length) box.append(h('div', 'pt-m-rx', null, v.topReactions.map((r) => `${reactionName(r.id)} ${r.n}`).join(' · ')));
    box.append(line('반응으로 얻은 마나', `+${v.manaRxPerSec.toFixed(1)}/초`), line('마나 사용', `${v.manaSpentPerSec.toFixed(1)}/초`));
    box.append(line('처치', `${v.kills}${wide ? ` (초기화 후 ${v.killsSinceReset}, ${fmtTime(v.sinceReset)})` : ` · 누적 ${v.killsSinceReset}`}`));
  }

  // 6 · 수치 조정 -----------------------------------------------------------------------------------------------
  function tabTune(s: SimApi): HTMLElement {
    const wrap = h('div');
    const ids = [...s.player.spells.map((v) => v.id)];
    for (const id of muls.keys()) if (!ids.includes(id)) ids.push(id);
    const list = h('div', 'pt-tune');
    for (const id of ids) {
      const m = muls.get(id) ?? { dmg: 1, mana: 1 };
      const owned = s.player.spells.some((v) => v.id === id);
      const slider = (label: string, key: 'dmg' | 'mana'): HTMLElement => {
        const val = new LiveText(h('span', 'pt-val num'));
        val.set(mul(m[key]));
        const input = h('input', 'pt-range', { type: 'range', min: 0.5, max: 2, step: 0.05, value: m[key], oninput: (e: Event) => {
          const cur = muls.get(id) ?? { dmg: 1, mana: 1 };
          cur[key] = Math.round(+(e.target as HTMLInputElement).value * 100) / 100;
          if (cur.dmg === 1 && cur.mana === 1) muls.delete(id); else muls.set(id, cur);
          s.dev.setSpellMul?.(id, cur.dmg, cur.mana);
          val.set(mul(cur[key]));
        } });
        return h('label', 'pt-slider', null, h('span', 'pt-lbl', null, label), input, val.el);
      };
      list.append(h('div', `pt-tune-row${owned ? '' : ' off'}`, { 'data-id': id }, icon(id), h('span', 'pt-tune-n', null, spellName(id), owned ? null : h('small', null, null, ' (지금 없음)')),
        slider('피해 배율', 'dmg'), slider('마나 배율', 'mana')));
    }
    const ta = h('textarea', 'pt-export', { readonly: true, rows: 10, spellcheck: 'false' });
    ta.value = exportText;
    wrap.append(section('마법별 배율 — 바로 적용',
      list,
      note('피해 배율은 그 마법이 직접 맞힌 피해(지속 피해 포함)에 곱하고, 반응 피해에는 곱하지 않습니다. 마나 배율은 시전·채널 마나에 곱합니다. 이 판에서만 적용되고 저장되지 않습니다.'),
      row(btn('내보내기', () => {
        exportText = buildExport(s); ta.value = exportText; ta.classList.remove('hidden');
        const done = (): void => say('내보내기: 클립보드에 복사했습니다. 아래 글을 그대로 붙여 넣으면 됩니다.');
        const fallback = (): void => { ta.focus(); ta.select(); try { document.execCommand('copy'); done(); } catch { say('복사 실패 — 아래 글을 직접 선택해 복사하세요.', true); } };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(exportText).then(done, fallback); else fallback();
      }, 'btn-primary'), btn('초기화', () => { muls.clear(); s.dev.clearSpellMuls?.(); exportText = ''; say('배율을 모두 ×1.00으로'); render(); })),
      ta));
    if (!exportText) ta.classList.add('hidden');
    return wrap;
  }
  function buildExport(s: SimApi): string {
    const lines: string[] = ['# 테스트 설정 내보내기 — 마법별 배율 (×1.00이 아닌 것만)'];
    if (!muls.size) lines.push('(바꾼 배율 없음)');
    for (const [id, m] of muls) lines.push(`${id} dmg×${m.dmg.toFixed(2)} mana×${m.mana.toFixed(2)}   # ${spellName(id)}`);
    lines.push('', '# 슬롯');
    s.player.spells.forEach((v, k) => lines.push(`${k + 1}. ${v.id}${isBase(v.id) ? ` Lv${v.level}` : ''}   # ${spellName(v.id)}`));
    lines.push('', `# 시간: ${fmtTime(s.time)}${lastJump !== null ? ` (시간 이동 ${lastJump}분 사용)` : ' (시간 이동 안 함)'} · 플레이어 Lv.${s.player.level}`);
    return lines.join('\n');
  }

  // 7 · 점검 목록 -----------------------------------------------------------------------------------------------
  function tabWatch(s: SimApi): HTMLElement {
    const wrap = h('div');
    if (watchProblems.length) wrap.append(h('div', 'pt-error', null, '점검 목록 데이터 오류 — src/ui/playtest/watchlist.ts', ...watchProblems.map((p) => h('div', null, null, p))));
    for (const g of WATCH_LIST) {
      const list = h('div', 'pt-watch');
      for (const e of g.entries) {
        if (!SPELLS[e.id]) continue;
        list.append(h('div', 'pt-watch-row', { 'data-id': e.id }, icon(e.id),
          h('div', 'pt-watch-t', null,
            h('div', 'pt-watch-n', null, spellName(e.id), h('span', 'pt-watch-p', null, e.partner ? ` + 짝: ${spellName(e.partner)}` : '')),
            h('div', 'pt-watch-r', null, e.reason)),
          h('div', 'pt-watch-b', null, ...e.scenarios.map((sc) => btn(`불러오기 · ${SCENARIO_LABEL[sc]}`, () => loadWatch(s, e, sc), 'pt-mini')))));
      }
      wrap.append(section(g.title, list));
    }
    wrap.append(note('불러오기: 1칸 = 시작 마법(지금 레벨 유지), 2칸 = 점검할 마법, 3칸 = 짝 마법(있으면) · 적 정리 · 자연 스폰 끔 · 맞는 무리 소환 · 계측 초기화 후 창을 닫습니다. 목록은 src/ui/playtest/watchlist.ts에서 고칩니다.'));
    return wrap;
  }
  function loadWatch(s: SimApi, e: WatchEntry, sc: Scenario): void {
    const st = starter(s), stLv = s.player.spells.find((v) => v.id === st)?.level ?? 1;
    const lv = e.level ?? 5;
    const list: Loadout = [[st, e.id === st ? lv : stLv]];
    if (e.id !== st) list.push([e.id, isBase(e.id) ? lv : 1]);
    if (e.partner && e.partner !== st && e.partner !== e.id) list.push([e.partner, lv]);
    applyLoadout(s, list);
    clearEnemies(s);
    setNoSpawn(true);
    if (e.manaOff) { infMana = false; s.dev.setInfiniteMana?.(false); }
    s.dev.refill?.();
    spawnScenario(sc);
    meter.reset(s);
    const text = msg.textContent ?? '';
    close();
    say(`불러옴: ${spellName(e.id)} · ${SCENARIO_LABEL[sc]}. ${text}`);
  }

  // ---- per frame
  let meterT = 0;
  const frame = (): void => {
    requestAnimationFrame(frame);
    const r = host.getRun();
    if (r !== run && !open) {
      // a new run (or back to the title): fresh per-run state
      run = r; muls.clear(); exportText = ''; lastJump = null; infMana = false; noCd = false;
      noSpawn = !!r?.sim.config.dev?.noSpawn; invincible = !!r?.sim.config.dev?.invincible; selSlot = 0;
      if (r) meter.reset(r.sim);
    }
    if (open && (!r || r !== run || r.ended || ui.screen !== 'hud')) close(false);
    const inRun = !!r && !r.ended && ui.screen === 'hud';
    tag.classList.toggle('hidden', !inRun || open);
    if (r) meter.sample(r.sim);
    meterBox.classList.toggle('hidden', !inRun || open || !saved.meter);
    const now = performance.now();
    if (now - meterT > 200) {
      meterT = now;
      if (r && inRun && !open && saved.meter) paintMeter(meterBox, meter.view(r.sim), false);
      if (open && r) { timeLbl.set(`${fmtTime(r.sim.time)} · Lv.${r.sim.player.level} · ×${r.timeScale}`); for (const fn of live) fn(); }
    }
    if (open && r) r.paused = true;                       // stays paused while the sheet is up
  };
  requestAnimationFrame(frame);
}
