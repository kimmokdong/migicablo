// 마법 전시장 (spell & reaction gallery) — DEV / QA BUILDS ONLY.
//
//   URL   http://localhost:5173/?scene=gallery            (src/main.ts → createGameScene(…, { gallery: true }))
//         #spell=<id> / #reaction=<id>                     opens that selection (kept in the hash, so reload / share works)
//   Keys  [ / ]  or  PageUp / PageDown   previous / next in the visible list (마법 or 원소 반응 tab)
//         R   다시 배치 (remove every enemy, spawn the chosen formation again)
//         P   일시정지 / 재개          H   패널 숨기기 (gallery docks + HUD) / 다시 보이기
//
// The scene is a REAL run (src/scenes/game.ts Run on the arena world, clear weather): the real sim casts the real spell
// and the real VfxSystem draws it. The gallery only drives it through public hooks: sim.dev.* (setSlot / clearSlot /
// spawnEnemy / killAll / setNoSpawn / setInfiniteMana / setInvincible / setDummies / setUndying — FX_CONTRACT § playtest
// dev hooks), Run.pilot (the autopilot that holds the slot buttons and aims), Run.timeScale / Run.paused. Pending
// level-up offers are skipped before the UI sees them. Korean strings live here (dev tool, not in src/i18n/ko.ts).
import './gallery.css';
import * as THREE from 'three';
import type { InputState, SimApi, SimEvent } from '../../sim/api';
import type { GameUI } from '../index';
import type { VfxSystem } from '../../vfx/system';
import { fallbackDrawsNothing } from '../../vfx/spells/fallback';
import { h, clear, elUi, fmtNum } from '../dom';
import { spellIcon, elementIcon } from '../icons';
import { t, has, spellName, elementName, enemyName } from '../../i18n/index';
import { SPELLS, SPELL_IDS, CAST_PROFILES, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT } from '../../data/spells/index';
import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { REACTIONS, REACTION_PARAMS } from '../../data/reactions';
import { MutationFlag } from '../../data/defs';
import {
  REACTION_INFO, reactionInfo, reactionName, reactionDesc, statusNeedName, triggerName, spellStatuses, leaves, triggers,
  spellReactions, enemyHas, type ReactionInfo,
} from '../reactionInfo';
import { rowLabel, fmtVal, headlineRows, sourceName } from '../statView';
import { summonGuide } from './summons';

// ── host ────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Pilot = { input(sim: SimApi, out: InputState): void; observe(ev: readonly SimEvent[]): void };
/** What the gallery needs from the scene's Run (src/scenes/game.ts). */
export interface GalleryRun { readonly sim: SimApi; paused: boolean; timeScale: number; readonly ended: boolean; pilot: Pilot | null }
export interface GalleryHost {
  ui: GameUI; vfx: VfxSystem;
  rig: { showcase: { x: number; z: number; distance: number }; basis(fwd: THREE.Vector3, right: THREE.Vector3): void };
  getRun(): GalleryRun | null;
}

// ── constants ───────────────────────────────────────────────────────────────────────────────────────────────────────
type Formation = 'trash' | 'mid' | 'elite' | 'single';
const FORMATIONS: Array<[Formation, string]> = [['trash', '잡몹 12'], ['mid', '중형 6'], ['elite', '정예 1'], ['single', '한 마리']];
const PACK: Record<Formation, { types: string[]; n: number; elite: number }> = {
  trash: { types: ['shardling', 'wisp', 'dartling'], n: 12, elite: 0 },
  mid: { types: ['geode', 'sentinel', 'splitter'], n: 6, elite: 0 },
  elite: { types: ['sentinel'], n: 1, elite: 1 },
  single: { types: ['geode'], n: 1, elite: 0 },
};
const SPEEDS = [0.25, 0.5, 1, 2];
const GROUPS: Array<[string, (tier: number) => boolean]> = [['기본', (t) => t === 0], ['진화', (t) => t === 1 || t === 2], ['융합', (t) => t >= 3]];
const LS_KEY = 'arcane.gallery.review.v1';
const MEASURE_WINDOW = 5;
/** chain kinds the shared `chain:*` handler (src/vfx/spells/chainLightning.ts) gives their own style by name; every
 *  other chain kind without its own handler gets the plain shared lightning bolt (= fallback). */
const CHAIN_STYLED = new Set(['chainLightning', 'arcLash', 'stormBolt', 'skyBolt', 'conduct', 'stormArc', 'puddleArc']);
const ALIVE = 1;            // EnemyState.Alive
const DYING = 2;            // EnemyState.Dying

type Mark = '' | 'ok' | 'fix';
interface Rev { s: Mark; memo: string }
interface Reviews { spell: Record<string, Rev>; reaction: Record<string, Rev> }
const MARK_LABEL: Record<Mark, string> = { '': '미확인', ok: '통과', fix: '수정 필요' };

function loadReviews(): Reviews {
  try {
    const r = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as Partial<Reviews> | null;
    return { spell: r?.spell && typeof r.spell === 'object' ? r.spell : {}, reaction: r?.reaction && typeof r.reaction === 'object' ? r.reaction : {} };
  } catch { return { spell: {}, reaction: {} }; }
}

const isBase = (id: string): boolean => (SPELLS[id]?.tier ?? 0) === 0;
const demoLevel = (id: string, baseLv = 5): number => (isBase(id) ? baseLv : 1);
const tierWord = (id: string): string => { const tr = SPELLS[id]?.tier ?? 0; return tr === 0 ? '기본' : tr <= 2 ? '진화' : '융합'; };
const statusWord = (s: string): string => (has(`status.${s}`) ? t(`status.${s}`) : has(`term.${s}`) ? t(`term.${s}`) : s);
const icon = (id: string, cls = ''): HTMLElement => h('span', `gl-ico ${cls}`, { html: spellIcon(id) });
const btn = (label: string, onClick: () => void, cls = '', attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement =>
  h('button', `btn btn-s gl-b ${cls}`, { type: 'button', onclick: (e: Event) => { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); onClick(); }, ...attrs }, label);

/** "기본" / "<base> 진화" / "<a> + <b> 융합" */
function lineage(id: string): string {
  const tr = SPELLS[id]?.tier ?? 0;
  if (tr === 0) return '기본 마법';
  if (tr <= 2) { const ev = EVOLUTIONS.find((e) => e.to === id); return ev ? `${spellName(ev.from)} 진화` : '진화'; }
  const f = Object.values(FUSIONS).find((r) => r.result === id);
  if (!f) return '융합';
  const a = BASE_SPELL_BY_ELEMENT[f.a], b = BASE_SPELL_BY_ELEMENT[f.b];
  return `${a ? spellName(a) : elementName(f.a)} + ${b ? spellName(b) : elementName(f.b)} 융합`;
}

/** Statuses too short to wait for before pressing the trigger (공중 0.8 s; a tap trigger needs ~0.5 s to land): the demo
 *  holds both spells instead of priming first. */
const BRIEF_STATUS = new Set<string>(['airborne']);
/** Reaction demos use a base spell in its plainest form: the lowest level that still leaves the status (a Lv.5 해일
 *  carries the pack 20 m away, a Lv.5 화염구 leaves burning ground that sets off other reactions). The trigger only
 *  needs its element: Lv.1. Evolved / fused spells have no levels. */
function primerLevel(id: string, status: ReactionInfo['status']): number {
  if (!isBase(id)) return 1;
  if (BRIEF_STATUS.has(status)) return 5;      // 공중: the more lifts the better the odds of the trigger landing in time
  for (let lv = 1; lv <= 5; lv++) if (leaves(spellStatuses(id, lv), status)) return lv;
  return 5;
}
// a player-centred trigger (바람 칼날: three short blades and a 12 s cooldown at Lv.1) needs its full reach to meet the targets
const triggerLevel = (id: string, status?: ReactionInfo['status']): number => ((status && BRIEF_STATUS.has(status)) || CAST_PROFILES[id]?.aim === 'none' ? 5 : 1);

// ── reaction pairs ──────────────────────────────────────────────────────────────────────────────────────────────────
interface PairInfo { primers: string[]; triggers: string[]; primer: string; trigger: string; note: string; shield: boolean }
/** Spells that leave the status / set it off (Lv.5 for base spells), and the default pair: ALWAYS two base spells (an
 *  evolved / fused spell carries several statuses and elements, so other reactions fire with it and hide the one being
 *  shown), aimed spells before player-centred ones, longer reach first. barrierBreak needs an enemy shield: the 보호막 mutation. */
function pairInfo(r: ReactionInfo): PairInfo {
  const shield = r.status === 'shield';
  const primers = shield ? [] : SPELL_IDS.filter((id) => leaves(spellStatuses(id, demoLevel(id)), r.status));
  const trig = SPELL_IDS.filter((id) => triggers(id, r));
  const score = (id: string): number => {
    const p = CAST_PROFILES[id];
    // heavy: earth hits are always heavy; other "heavy" spells only on some hits (chainLightning set off 수정 전도 instead)
    return (isBase(id) ? 1000 : 0) + (r.element === 'heavy' && SPELLS[id]?.elements.includes('earth') ? 500 : 0) + (p && p.aim !== 'none' ? 100 : 0) + (p ? Math.min(30, p.range) : 0);
  };
  const order = (l: string[]) => l.slice().sort((a, b) => score(b) - score(a) || SPELL_IDS.indexOf(a) - SPELL_IDS.indexOf(b));
  const P = order(primers), T = order(trig);
  let primer = '', trigger = '';
  if (shield) trigger = T[0] ?? '';
  else outer: for (const p of P) for (const q of T) if (p !== q) { primer = p; trigger = q; break outer; }
  let note = '';
  if (shield) note = '적의 보호막이 필요합니다 — 마법으로는 걸 수 없어 보호막 변이 적(dev.spawnEnemy mutation)으로 시연합니다. 보호막은 4초 동안 맞지 않으면 다시 차오르므로, 시연은 보호막이 있을 때만 빛 마법을 씁니다.';
  else if (!P.length) note = `이 반응에 필요한 상태(${statusNeedName(r.status)})를 남기는 마법이 없습니다 — 어떤 마법 조합으로도 만들 수 없습니다.`;
  else if (!T.length) note = `이 반응을 일으키는 마법(${triggerName(r.element)})이 없습니다 — 어떤 마법 조합으로도 만들 수 없습니다.`;
  else if (!primer) note = '상태를 남기는 마법과 일으키는 마법이 같은 하나뿐입니다 — 한 마법은 자기가 건 상태를 터뜨리지 못합니다.';
  return { primers: P, triggers: T, primer, trigger, note, shield };
}

// ── install ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export function installGallery(host: GalleryHost): (events: SimEvent[], dt: number) => void {
  const { ui, vfx } = host;
  const reviews = loadReviews();
  const saveReviews = (): void => { try { localStorage.setItem(LS_KEY, JSON.stringify(reviews)); } catch { /* private mode */ } };

  // ---- state
  let tab: 'spell' | 'reaction' = 'spell';
  let mode: 'spell' | 'reaction' = 'spell';
  let selSpell = SPELL_IDS[0], selReaction = REACTION_INFO[0].id, baseLevel = 5;
  let elFilter: ElementId | '' = '', query = '';
  let formation: Formation = 'trash';
  let auto = true, dummies = true, undying = true, speedIx = 2, hidden = false;
  const onKill = new Set(['plagueSpores', 'plagueFlood', 'plagueThralls', 'voidVeil', 'blackFlame', 'toxicRadiance', 'eventHorizon']);
  const showsDeaths = (id: string) => onKill.has(id) || (id === 'umbralField' && !!SPELLS[id].levels[baseLevel - 1]?.wraiths);
  const trail = new Set(['miasma', 'plagueSpores', 'duneWake']);
  let undyingOverride: boolean | undefined;
  const pairOverride = new Map<string, { primer?: string; trigger?: string }>();
  const pairCache = new Map<string, PairInfo>();
  let pairCacheLive = false;
  let fwd = { x: 0, z: 1 };
  let formCenter = { x: 0, z: 0 };
  // reaction demo cycle: prime (status only) → fire (trigger only) → rest → a fresh pack, so leftovers never mix in
  let rxPhase: 'prime' | 'fire' | 'rest' = 'prime', rxT0 = 0, rxCount0 = 0, rxHitT = -1, rxRespawn = false, rxSpot = 0;
  let home = { x: 0, z: 0 };
  let started = false, respawnT = 0, pendingApply = true;
  let reportText = '';

  // measurements (reset on every selection / re-spawn)
  interface Snap { t: number; dmg: number; hits: number; kills: number; rx: Record<string, number> }
  let base: Snap | null = null; const window5: Snap[] = [];
  let casts = 0, triggerCasts = 0, clearedKills = 0;
  const seen = { fx: new Map<string, number>(), burst: new Map<string, number>(), chain: new Map<string, number>(), reaction: new Map<string, number>(), other: new Map<string, number>() };

  const run = (): GalleryRun | null => host.getRun();
  const visualOf = (t: 'fx' | 'burst' | 'chain' | 'reaction', kind: string): 'bespoke' | 'fallback' | 'none' => {
    const v = vfx.visualOf(t, kind);
    return t === 'chain' && v === 'fallback' && CHAIN_STYLED.has(kind) ? 'bespoke' : v;
  };
  const sim = (): SimApi | null => run()?.sim ?? null;

  // ---- DOM skeleton
  const stop = (e: Event): void => e.stopPropagation();       // the scene's window listeners must not see dock input
  const tabsEl = h('div', 'gl-tabs');
  const listHead = h('div', 'gl-list-head');
  const listEl = h('div', 'gl-list');
  const progress = h('div', 'gl-progress');
  const left = h('aside', 'gl-dock gl-left', null,
    h('div', 'gl-head', null,
      h('div', 'gl-title', null, h('span', 'display gold-text', null, '마법 전시장'), h('span', 'gl-sub', null, '개발·QA 빌드 전용')),
      h('a', 'gl-home', { href: location.pathname, title: '게임 타이틀로 돌아가기' }, '게임으로')),
    tabsEl, listHead, listEl, progress);
  const info = h('div', 'gl-info');
  const right = h('aside', 'gl-dock gl-right', null, info);
  const bar = h('div', 'gl-bar');
  const toast = h('div', 'gl-toast hidden');
  const root = h('div', 'gallery', null, left, right, bar, toast);
  for (const el of [left, right, bar]) { el.addEventListener('mousedown', stop); el.addEventListener('wheel', stop); el.addEventListener('contextmenu', stop); el.dataset.uiClick = '1'; }
  ui.root.append(root);

  let toastT = 0;
  const say = (text: string, bad = false): void => { toast.textContent = text; toast.classList.toggle('bad', bad); toast.classList.remove('hidden'); toastT = performance.now() + 2600; };

  // ---- sim helpers
  /** Some living target is within the demo spells' reach (+3 m) of the player. */
  const inReach = (s: SimApi): boolean => {
    let reach = 0; for (const id of demoSpells()) reach = Math.max(reach, CAST_PROFILES[id]?.range ?? 0);
    const e = s.enemies, p = s.player, r2 = (reach + 3) ** 2;
    for (let i = 0; i < e.count; i++) if (e.state[i] !== DYING && !e.ally?.[i] && (e.x[i] - p.x) ** 2 + (e.z[i] - p.z) ** 2 <= r2) return true;
    return false;
  };
  const aliveCount = (s: SimApi): number => { const e = s.enemies; let n = 0; for (let i = 0; i < e.count; i++) if (e.state[i] !== DYING && !e.ally?.[i]) n++; return n; };
  const demoSpells = (): string[] => {
    if (mode === 'spell') return [selSpell];
    const p = pair(selReaction);
    return [p.primer, p.trigger].filter(Boolean);
  };
  const pair = (id: string): PairInfo => {
    const live = !!sim();
    if (live && !pairCacheLive) { pairCache.clear(); pairCacheLive = true; }
    let p = pairCache.get(id);
    if (!p) { const r = reactionInfo(id)!; p = pairInfo(r); pairCache.set(id, p); }
    const o = pairOverride.get(id);
    return o ? { ...p, primer: o.primer ?? p.primer, trigger: o.trigger ?? p.trigger } : p;
  };
  /** Slots exactly as the demo needs: spell = slot 0; reaction = primer slot 0, trigger slot 1 (no primer: trigger slot 0). */
  const applyLoadout = (s: SimApi, list: Array<[string, number]>): void => {
    list.forEach(([id, lv], k) => s.dev.setSlot?.(k, id, lv));
    for (let k = s.player.spells.length - 1; k >= list.length; k--) s.dev.clearSlot?.(k);
  };
  const triggerSlot = (): number => (mode === 'reaction' && pair(selReaction).primer ? 1 : 0);

  /** Where to put the pack for the demo spells: a ring around the player for short player-centred auras, else a disc ahead. */
  function geometry(): { ring: boolean; r: number; dist: number } {
    let ring = false, r = 99, dist = 9;
    if (mode === 'spell' && trail.has(selSpell)) return { ring: true, r: 2.6, dist: 0 };
    for (const id of demoSpells()) {
      const p = CAST_PROFILES[id]; if (!p) continue;
      if (p.aim === 'none' && p.range < 6) { ring = true; r = Math.min(r, Math.max(1.6, p.range * 0.8)); }
      else if (p.aim === 'none') dist = Math.min(dist, Math.max(3, p.range * 0.5));
      else dist = Math.min(dist, Math.max(4.5, p.range * (p.aim === 'point' ? 0.6 : 0.55)));
    }
    return { ring, r: ring ? r : 0, dist };
  }

  /** `reset` false (automatic re-spawn): the measurements of the running demo keep counting. */
  function spawnFormation(reset = true): void {
    const s = sim(); if (!s) return;
    const k0 = s.stats.kills;
    s.dev.dismissBoss?.(); s.dev.killAll();
    s.dev.clearField?.();                        // nothing a previous demo left on the ground may react with this pack
    clearedKills += s.stats.kills - k0;          // the gallery's own clean-up is not a kill of the demo
    const p = s.player, f = PACK[formation], g = geometry();
    const rx = mode === 'reaction' ? reactionInfo(selReaction) : undefined;
    // 한 번에 사망하면 상태 이상이 걸리지 않는다. 감염·전염·처형의 준비 단계를 볼 수 있게 한다.
    const galleryHp = undying ? 30000 : mode !== 'spell' ? 0 :
      selSpell === 'eventHorizon' ? 540 : selSpell === 'plagueFlood' ? 1350 : selSpell === 'plagueSpores' ? 155 : 0;
    const opts = { elite: f.elite, ward: 0, innate: 0, galleryHp, mutation: rx?.status === 'shield' ? MutationFlag.shielded : 0 };
    if (g.ring) {
      const rr = g.r;                                  // inside the aura even if the ring is crowded (they push apart a little)
      const a0 = Math.atan2(fwd.x, fwd.z);
      for (let i = 0; i < f.n; i++) {
        const a = a0 + (f.n === 1 ? 0 : (i / f.n) * Math.PI * 2);
        s.dev.spawnEnemy(f.types[i % f.types.length], p.x + Math.sin(a) * rr, p.z + Math.cos(a) * rr, opts);
      }
      formCenter = f.n === 1 ? { x: p.x + fwd.x * rr, z: p.z + fwd.z * rr } : { x: p.x, z: p.z };
    } else {
      // reaction cycle: each fresh pack stands ~50° to the side of the last one, away from the fire / puddles the
      // previous round left on the ground (they would set off other reactions on the new pack)
      const turn = mode === 'reaction' && !reset ? [0, 0.9, -0.9][rxSpot % 3] : 0, cs = Math.cos(turn), sn = Math.sin(turn);
      const dir = { x: fwd.x * cs + fwd.z * sn, z: fwd.z * cs - fwd.x * sn };
      const c = { x: p.x + dir.x * g.dist, z: p.z + dir.z * g.dist };
      const r = f.n <= 1 ? 0 : 1.15 * Math.sqrt(f.n);
      for (let i = 0; i < f.n; i++) {
        const rr = r * Math.sqrt((i + 0.5) / f.n), a = i * 2.39996;
        s.dev.spawnEnemy(f.types[i % f.types.length], c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, opts);
      }
      formCenter = c;
    }
    respawnT = 0;
    rxPhase = 'prime'; rxT0 = s.time; rxHitT = -1; rxRespawn = false;
    if (reset) { rxSpot = 0; home = { x: p.x, z: p.z }; resetMeasure(); }
  }

  // ---- the autopilot: stand still, aim at the pack, hold the demo slots
  /** @returns false when no target is up yet (a fresh pack is still rising: casting now would waste a long cooldown) */
  const aimAt = (s: SimApi, out: { x: number; z: number }): boolean => {
    const e = s.enemies; let best = -1, bd = 1e9;
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
      const d = (e.x[i] - formCenter.x) ** 2 + (e.z[i] - formCenter.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) { out.x = e.x[best]; out.z = e.z[best]; } else { out.x = formCenter.x; out.z = formCenter.z; }
    return best >= 0;
  };
  const aimTmp = { x: 0, z: 0 };
  /** Reaction demo: the trigger is pressed only while some target can react to it now (status on it, ICD ready,
   *  ownership rule — the sim's own reactionReady), so the status is always there before the trigger lands. */
  const readyCount = (s: SimApi): number => {
    const r = reactionInfo(selReaction); if (!r) return 0;
    const slot = triggerSlot(), e = s.enemies; let n = 0;
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
      if (r.rule < 0 ? enemyHas(e, i, r.status) : s.reactionReady?.(slot, r.rule, i) ?? enemyHas(e, i, r.status)) n++;
    }
    return n;
  };
  const triggerReady = (s: SimApi): boolean => readyCount(s) > 0;
  const pilot: Pilot = {
    input(s, out) {
      out.moveX = 0; out.moveZ = 0; out.dash = false; out.interact = false;
      const up = aimAt(s, aimTmp); out.targetX = aimTmp.x; out.targetZ = aimTmp.z;
      if (!up) { out.cast = 0; return; }
      if (mode === 'spell') {
        out.cast = s.player.spells.length ? 1 : 0;
        if (trail.has(selSpell)) {
          // 안개는 실제 이동 자취가 보이도록, 모래는 정지 시 고리와 이동 능선이 모두 보이도록 한다.
          const t = (s.time - rxT0) % 10;
          const a = Math.min(1, Math.max(0, (t - 1.8) / 5.8)) * Math.PI * 2;
          const dx = home.x + 2.8 * Math.sin(a) - s.player.x, dz = home.z + 1.8 * Math.sin(2 * a) - s.player.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.24) { out.moveX = dx / d; out.moveZ = dz / d; }
        }
        return;
      }
      const p = pair(selReaction);
      if (!p.trigger) { out.cast = 0; return; }
      const ts = triggerSlot();
      if (!p.primer) { out.cast = triggerReady(s) ? 1 << ts : 0; return; }      // 보호막: no primer spell
      // One clean cycle per pack, so only the selected reaction shows: the status spell alone until half the pack
      // carries the status, then the trigger alone, then a short rest and a fresh pack (no leftover statuses for the
      // status spell to react with on the next round). A brief status (공중) cannot wait: both are held.
      const t = s.time - rxT0, brief = BRIEF_STATUS.has(reactionInfo(selReaction)?.status ?? '');
      const count = s.stats.reactionCounts?.[selReaction] ?? 0;
      if (rxPhase === 'prime') {
        out.cast = 1;
        const n = readyCount(s);
        if (brief ? t > 0.25 : n >= Math.max(1, Math.ceil(aliveCount(s) * 0.5)) || (n > 0 && t > 3.5) || t > 6) { rxPhase = 'fire'; rxT0 = s.time; rxCount0 = count; rxHitT = -1; }
      } else if (rxPhase === 'fire') {
        out.cast = (brief ? 1 : 0) | (brief || triggerReady(s) ? 1 << ts : 0);
        // a player-centred trigger (바람 칼날 …) whose targets the status spell pushed out of reach: step up to them
        const tp = CAST_PROFILES[p.trigger];
        if (tp?.aim === 'none') {
          const r = reactionInfo(selReaction), e = s.enemies, pl = s.player; let bd = 1e9, bx = 0, bz = 0;
          for (let i = 0; r && i < e.count; i++) {
            if (e.state[i] !== ALIVE || e.ally?.[i] || !(s.reactionReady?.(ts, r.rule, i) ?? enemyHas(e, i, r.status))) continue;
            const d = Math.hypot(e.x[i] - pl.x, e.z[i] - pl.z); if (d < bd) { bd = d; bx = e.x[i] - pl.x; bz = e.z[i] - pl.z; }
          }
          if (bd < 1e9 && bd > Math.max(1.2, tp.range * 0.6)) { out.moveX = bx / bd; out.moveZ = bz / bd; }
        }
        if (count > rxCount0 && rxHitT < 0) rxHitT = s.time;
        if ((rxHitT >= 0 && s.time - rxHitT > (brief ? 1.2 : 0.7)) || t > (brief ? 6 : 3.5)) { rxPhase = 'rest'; rxT0 = s.time; }
      } else {
        out.cast = 0;
        const pl = s.player, dx = home.x - pl.x, dz = home.z - pl.z, d = Math.hypot(dx, dz);
        if (d > 0.3) { out.moveX = dx / d; out.moveZ = dz / d; }             // back to where the demo started
        if (t > 1.1 && (d <= 0.3 || t > 4)) rxRespawn = true;                // done in the frame hook, outside the sim step
      }
    },
    observe() { /* events are read by the frame hook */ },
  };

  // ---- measurements
  const sum = (r: Record<string, number> | undefined): number => { let n = 0; if (r) for (const k in r) n += r[k]; return n; };
  const snap = (s: SimApi): Snap => {
    const st = s.stats, ids = demoSpells();
    let hits = 0; for (const id of ids) hits += st.hitsBySpell?.[id] ?? 0;
    return { t: s.time, dmg: sum(st.damageBySpell), hits, kills: st.kills - clearedKills, rx: { ...st.reactionCounts } };
  };
  function resetMeasure(): void {
    const s = sim(); casts = 0; triggerCasts = 0;
    for (const m of Object.values(seen)) m.clear();
    window5.length = 0; base = s ? snap(s) : null; if (base) window5.push(base);
  }
  function sampleMeasure(s: SimApi): void {
    if (!base) { resetMeasure(); return; }
    const last = window5[window5.length - 1];
    if (s.time - last.t < 0.25) return;
    window5.push(snap(s));
    while (window5.length > 2 && s.time - window5[1].t >= MEASURE_WINDOW) window5.shift();
  }

  // ---- selection
  function applyDemo(): void {
    const s = sim(); if (!s) { pendingApply = true; return; }
    pendingApply = false;
    host.rig.showcase.x = host.rig.showcase.z = host.rig.showcase.distance = 0;
    s.dev.setNoSpawn?.(true); s.dev.setInfiniteMana?.(true); s.dev.setInvincible(true);
    undying = undyingOverride ?? !(mode === 'spell' && showsDeaths(selSpell));
    s.dev.setDummies?.(dummies); s.dev.setUndying?.(undying);
    if (mode === 'spell') applyLoadout(s, [[selSpell, demoLevel(selSpell, baseLevel)]]);
    else {
      const p = pair(selReaction);
      const list: Array<[string, number]> = [];
      const need = reactionInfo(selReaction)?.status;
      if (p.primer) list.push([p.primer, need ? primerLevel(p.primer, need) : demoLevel(p.primer)]);
      if (p.trigger) list.push([p.trigger, isBase(p.trigger) ? triggerLevel(p.trigger, need) : 1]);
      applyLoadout(s, list);
    }
    s.dev.refill?.();
    spawnFormation();
    writeHash();
    renderList(); renderInfo(); renderBar();
  }
  function selectSpell(id: string): void { mode = 'spell'; selSpell = id; if (tab !== 'spell') { tab = 'spell'; renderTabs(); } applyDemo(); }
  function selectReaction(id: string): void { mode = 'reaction'; selReaction = id; if (tab !== 'reaction') { tab = 'reaction'; renderTabs(); } applyDemo(); }
  function writeHash(): void {
    const o = pairOverride.get(selReaction);
    const hsh = mode === 'spell' ? `#spell=${selSpell}`
      : `#reaction=${selReaction}${o?.primer ? `&primer=${o.primer}` : ''}${o?.trigger ? `&trigger=${o.trigger}` : ''}`;
    if (location.hash !== hsh) history.replaceState(null, '', hsh);
  }
  function readHash(): boolean {
    const m = /^#(spell|reaction)=([\w-]+)((?:&(?:primer|trigger)=\w+)*)$/.exec(location.hash);
    if (!m) return false;
    if (m[1] === 'spell' && SPELLS[m[2]]) { mode = tab = 'spell'; selSpell = m[2]; return true; }
    if (m[1] === 'reaction' && reactionInfo(m[2])) {
      mode = tab = 'reaction'; selReaction = m[2];
      // #reaction=<id>&primer=<spell>&trigger=<spell>: a non-default pair (kept when changed in the dock)
      const o: { primer?: string; trigger?: string } = {};
      for (const [, k, v] of m[3].matchAll(/&(primer|trigger)=(\w+)/g)) if (SPELLS[v]) o[k as 'primer' | 'trigger'] = v;
      if (o.primer || o.trigger) pairOverride.set(m[2], o); else pairOverride.delete(m[2]);
      return true;
    }
    return false;
  }
  readHash();
  window.addEventListener('hashchange', () => { if (readHash()) { renderTabs(); applyDemo(); } });

  // ---- left dock -------------------------------------------------------------------------------------------------
  function visibleSpells(): string[] {
    const q = query.trim().toLowerCase();
    return SPELL_IDS.filter((id) => (!elFilter || (SPELLS[id].elements as ElementId[]).includes(elFilter))
      && (!q || spellName(id).toLowerCase().includes(q) || id.toLowerCase().includes(q)));
  }
  const markBadge = (r: Rev | undefined): HTMLElement | null =>
    !r || !r.s ? null : h('span', `gl-mark ${r.s}`, { title: MARK_LABEL[r.s] + (r.memo ? ` — ${r.memo}` : '') }, r.s === 'ok' ? '✓' : '!');
  function renderTabs(): void {
    clear(tabsEl);
    for (const [id, label] of [['spell', '마법'], ['reaction', '원소 반응']] as const) {
      tabsEl.append(h('button', `gl-tab${tab === id ? ' on' : ''}`, { type: 'button', onclick: () => { tab = id; renderTabs(); renderList(); } }, label));
    }
    clear(listHead);
    if (tab === 'spell') {
      const search = h('input', 'gl-search', { type: 'text', placeholder: '이름 또는 id로 찾기', value: query,
        oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; renderList(); } });
      const chips = h('div', 'gl-chips', null, h('button', `gl-chip${elFilter === '' ? ' on' : ''}`, { type: 'button', onclick: () => { elFilter = ''; renderTabs(); renderList(); } }, '전체'));
      for (const e of ELEMENT_IDS) {
        chips.append(h('button', `gl-chip el${elFilter === e ? ' on' : ''}`, { type: 'button', title: elementName(e), style: `--c:${elUi(e)}`,
          onclick: () => { elFilter = elFilter === e ? '' : e; renderTabs(); renderList(); } }, h('span', 'gl-chip-ico', { html: elementIcon(e) }), elementName(e)));
      }
      listHead.append(search, chips);
    } else {
      listHead.append(h('p', 'gl-note', null, '반응을 누르면 상태를 거는 마법(1칸)과 터뜨리는 마법(2칸)으로 실제로 시연합니다.'));
    }
  }
  function renderList(): void {
    clear(listEl);
    if (tab === 'spell') {
      const vis = new Set(visibleSpells());
      for (const [label, test] of GROUPS) {
        const ids = SPELL_IDS.filter((id) => test(SPELLS[id].tier) && vis.has(id));
        const all = SPELL_IDS.filter((id) => test(SPELLS[id].tier)).length;
        listEl.append(h('div', 'gl-grp', null, `${label}`, h('span', 'gl-grp-n', null, `${ids.length}/${all}`)));
        const g = h('div', 'gl-tiles');
        for (const id of ids) {
          const on = mode === 'spell' && id === selSpell;
          g.append(h('button', `gl-tile${on ? ' sel' : ''}`, { type: 'button', 'data-id': id, title: `${spellName(id)} (${id})`,
            onclick: () => selectSpell(id) }, icon(id), h('span', 'gl-tile-n', null, spellName(id)), markBadge(reviews.spell[id])));
        }
        if (!ids.length) g.append(h('span', 'gl-note', null, '없음'));
        listEl.append(g);
      }
    } else {
      for (const r of REACTION_INFO) {
        const on = mode === 'reaction' && r.id === selReaction;
        listEl.append(h('button', `gl-rx${on ? ' sel' : ''}`, { type: 'button', 'data-id': r.id, onclick: () => selectReaction(r.id) },
          h('span', 'gl-rx-n', null, reactionName(r.id)),
          h('span', 'gl-rx-r', null, `${statusNeedName(r.status)} → ${triggerName(r.element)}`),
          markBadge(reviews.reaction[r.id])));
      }
    }
    const sel = listEl.querySelector('.sel') as HTMLElement | null;
    sel?.scrollIntoView({ block: 'nearest' });
    renderProgress();
  }
  function renderProgress(): void {
    const ds = SPELL_IDS.filter((id) => reviews.spell[id]?.s).length, dr = REACTION_INFO.filter((r) => reviews.reaction[r.id]?.s).length;
    clear(progress);
    const ta = h('textarea', `gl-report${reportText ? '' : ' hidden'}`, { readonly: true, rows: 6, spellcheck: 'false' });
    ta.value = reportText;
    progress.append(h('div', 'gl-prog-row', null,
      h('span', 'gl-prog', null, `검수 ${ds}/${SPELL_IDS.length}`, h('small', null, null, ` · 반응 ${dr}/${REACTION_INFO.length}`)),
      btn('검수 결과 복사', () => {
        reportText = buildReport(); ta.value = reportText; ta.classList.remove('hidden');
        const done = (): void => say('검수 결과를 클립보드에 복사했습니다.');
        const fallback = (): void => { ta.focus(); ta.select(); try { document.execCommand('copy'); done(); } catch { say('복사 실패 — 아래 글을 직접 복사하세요.', true); } };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(reportText).then(done, fallback); else fallback();
      }, 'btn-primary gl-mini')), ta);
  }
  function buildReport(): string {
    const ds = SPELL_IDS.filter((id) => reviews.spell[id]?.s).length, dr = REACTION_INFO.filter((r) => reviews.reaction[r.id]?.s).length;
    const items = [
      ...SPELL_IDS.map((id) => ({ kind: '마법', id, name: spellName(id), extra: tierWord(id), r: reviews.spell[id] })),
      ...REACTION_INFO.map((r) => ({ kind: '반응', id: r.id, name: reactionName(r.id), extra: '', r: reviews.reaction[r.id] })),
    ];
    const lines = [`# 마법 전시장 검수 결과 — 마법 ${ds}/${SPELL_IDS.length} · 반응 ${dr}/${REACTION_INFO.length}`];
    for (const m of ['fix', 'ok', ''] as Mark[]) {
      const list = items.filter((x) => (x.r?.s ?? '') === m);
      lines.push('', `## ${MARK_LABEL[m]} (${list.length})`);
      for (const x of list) {
        const memo = x.r?.memo?.trim();
        lines.push(`- [${x.kind}${x.extra ? ' · ' + x.extra : ''}] ${x.name} (${x.id})${memo ? `: ${memo.replace(/\s*\n\s*/g, ' / ')}` : ''}`);
      }
      if (!list.length) lines.push('- 없음');
    }
    return lines.join('\n');
  }

  // ---- right dock -------------------------------------------------------------------------------------------------
  const sec = (title: string, ...kids: Array<Node | string | null | false>): HTMLElement => h('section', 'gl-sec', null, h('h3', 'gl-h', null, title), ...kids);
  const kv = (k: string, v: string | Node, cls = ''): HTMLElement => h('div', `gl-kv ${cls}`, null, h('span', 'gl-k', null, k), h('span', 'gl-v', null, v));
  const note = (text: string, cls = ''): HTMLElement => h('p', `gl-note ${cls}`, null, text);
  const elChips = (els: readonly ElementId[]): HTMLElement => h('span', 'gl-els', null, ...els.map((e) => h('span', 'gl-el', { style: `--c:${elUi(e)}` }, h('span', 'gl-chip-ico', { html: elementIcon(e) }), elementName(e))));
  let liveFx: HTMLElement | null = null, liveMeasure: HTMLElement | null = null, liveCounter: HTMLElement | null = null;

  function reviewBlock(kind: 'spell' | 'reaction', id: string): HTMLElement {
    const store = reviews[kind];
    const cur = store[id] ?? { s: '', memo: '' };
    const row = h('div', 'gl-review-row');
    for (const m of ['', 'ok', 'fix'] as Mark[]) {
      row.append(h('button', `gl-rv ${m || 'none'}${cur.s === m ? ' on' : ''}`, { type: 'button', onclick: () => {
        const r = store[id] ?? { s: '', memo: '' }; r.s = m; store[id] = r; saveReviews(); renderInfo(); renderList();
      } }, MARK_LABEL[m]));
    }
    const memo = h('textarea', 'gl-memo', { rows: 2, placeholder: '메모 (무엇이 이상한지 — 검수 결과 복사에 들어갑니다)', spellcheck: 'false' });
    memo.value = cur.memo;
    memo.addEventListener('input', () => { const r = store[id] ?? { s: '', memo: '' }; r.memo = memo.value; store[id] = r; saveReviews(); });
    memo.addEventListener('change', () => renderList());
    return sec('검수', row, memo);
  }

  function renderInfo(): void {
    clear(info); liveFx = liveMeasure = liveCounter = null;
    const s = sim();
    if (mode === 'spell') renderSpellInfo(s); else renderReactionInfo(s);
    paintLive();
  }

  function renderSpellInfo(s: SimApi | null): void {
    const id = selSpell, def = SPELLS[id], prof = CAST_PROFILES[id];
    const lv = demoLevel(id, baseLevel);
    const els = def.elements as ElementId[];
    info.append(h('div', 'gl-hero', { style: `--c:${els[0] ? elUi(els[0]) : 'var(--gold)'}` },
      icon(id, 'big'),
      h('div', 'gl-hero-t', null,
        h('div', 'gl-hero-n display', null, spellName(id)),
        h('div', 'gl-hero-id', null, id),
        elChips(els),
        h('div', 'gl-hero-l', null, lineage(id)))));
    if (isBase(id)) {
      const lvRow = h('div', 'gl-lv', null, h('span', 'gl-k', null, '레벨'));
      for (let k = 1; k <= Math.min(5, def.maxLevel || 5); k++) {
        lvRow.append(h('button', `gl-chip${baseLevel === k ? ' on' : ''}`, { type: 'button', onclick: () => { baseLevel = k; applyDemo(); } }, `Lv.${k}`));
      }
      info.append(lvRow);
    }
    const desc = has(`spell.${id}.desc`) ? t(`spell.${id}.desc`) : '';
    if (desc) info.append(h('p', 'gl-p', null, desc));
    const guide = summonGuide(id, lv);
    if (guide) {
      const list = h('ul', 'gl-lines gl-abilities');
      for (const [label, text] of guide.rows) {
        list.append(h('li', null, null, h('b', null, null, label), h('span', null, null, text)));
      }
      info.append(sec(guide.title, list, guide.taunt && dummies ? note('도발을 보려면 하단의 ‘허수아비’를 꺼 주세요.') : null));
    }
    if (id === 'thunderRavens' && undying) info.append(note('뇌조의 증원을 보려면 하단의 불사를 꺼 주세요.'));
    if (showsDeaths(id)) info.append(note(undying ? '처치 효과를 보려면 하단의 불사를 꺼 주세요.' : '처치 효과를 볼 수 있도록 불사가 꺼져 있습니다.'));
    if (trail.has(id) && auto) info.append(note('자동 시연에서는 잠시 멈췄다가 표적 사이를 이동합니다.'));
    info.append(reviewBlock('spell', id));
    liveFx = h('div', 'gl-fx');
    info.append(sec('이펙트 — 시연 중 실제로 나온 것', liveFx));
    liveMeasure = h('div', 'gl-measure');
    info.append(sec('계측 — 선택 후', liveMeasure));

    // cast profile (live slot view when the slot is up)
    const v = s?.player.spells[0]?.id === id ? s.player.spells[0] : null;
    if (prof) {
      const mana = v ? (v.input === 'channel' ? v.manaPerSec ?? 0 : v.manaCost ?? 0) : prof.mana[Math.min(prof.mana.length, lv) - 1] ?? 0;
      info.append(sec('시전',
        kv('입력', `${t(`input.${prof.input}`)} (${prof.input})`),
        kv('조준', `${t(`aim.${prof.aim}`)} (${prof.aim}) · ${prof.shape}`),
        kv('마나', mana > 0 ? (prof.input === 'channel' ? `${fmtNum1(mana)}/초 (시작에 10 필요)` : `${fmtNum1(mana)} / 회`) : '없음'),
        kv('재사용', v ? `${fmtNum1(v.cooldownMax)}초` : '—'),
        kv('사거리', `${fmtNum1(prof.range)} m${prof.aoe > 0 ? ` · 범위 ${fmtNum1(prof.aoe)} m` : ''}`),
        prof.input === 'sustained' ? kv('지속 효과', '효과 종료 후 재사용 대기 시작') : null));
    }
    const lvLines = h('ol', 'gl-lines');
    for (let k = 1; isBase(id) && k <= (def.maxLevel || 5); k++) {
      if (!has(`spell.${id}.lv${k}`)) continue;
      lvLines.append(h('li', k === lv ? 'on' : k > lv ? 'off' : '', null, h('b', null, null, `Lv.${k} `), t(`spell.${id}.lv${k}`)));
    }
    if (lvLines.childElementCount) info.append(sec('레벨별 특징', lvLines));

    // live numbers from the sim's stat rows
    const st = s?.spellStats?.(id, lv) ?? null;
    if (st) {
      const rows = headlineRows(st);
      const box = h('div', 'gl-stats');
      for (const r of rows) {
        const lb = rowLabel(r);
        box.append(h('div', `gl-kv${lb.fallback ? ' dim' : ''}${r.primary ? ' hi' : ''}`, { title: r.key + (r.mods.length ? ' · ' + r.mods.map((m) => sourceName(m)).join(', ') : '') },
          h('span', 'gl-k', null, lb.text), h('span', 'gl-v', null, fmtVal(r, r.value))));
      }
      info.append(sec(isBase(id) ? `현재 수치 · Lv.${st.level}` : `현재 수치 · ${tierWord(id)}`, box));
    }

    // statuses / reactions
    const sts = [...spellStatuses(id, lv)];
    if (id === 'blackFlame') sts.push('blackFlame');
    const sr = spellReactions(id, lv);
    info.append(sec('상태 · 반응',
      kv('거는 상태', sts.length ? sts.map(statusWord).join(', ') : '없음'),
      h('div', 'gl-kv col', null, h('span', 'gl-k', null, '준비시키는 반응'),
        h('span', 'gl-v', null, sr.primes.length ? sr.primes.map((p) => `${statusNeedName(p.status)} → ${p.reactions.map((r) => `${reactionName(r.id)}(${triggerName(r.element)})`).join(', ')}`).join(' · ') : '없음')),
      h('div', 'gl-kv col', null, h('span', 'gl-k', null, '터뜨리는 반응'),
        h('span', 'gl-v', null, sr.detonates.length ? sr.detonates.map((r) => `${reactionName(r.id)}(${statusNeedName(r.status)})`).join(', ') : '없음'))));
  }

  function renderReactionInfo(s: SimApi | null): void {
    const r = reactionInfo(selReaction)!;
    const p = pair(r.id);
    info.append(h('div', 'gl-hero rx', null,
      h('div', 'gl-hero-t', null,
        h('div', 'gl-hero-n display', null, reactionName(r.id)),
        h('div', 'gl-hero-id', null, r.id),
        h('div', 'gl-hero-l', null, `${statusNeedName(r.status)} → ${triggerName(r.element)}`))));
    liveCounter = h('div', 'gl-counter');
    info.append(liveCounter);
    if (p.note) info.append(note(p.note, p.primer || p.shield ? '' : 'bad'));
    info.append(reviewBlock('reaction', r.id));

    // the pair (changeable)
    const pick = (label: string, list: string[], cur: string, set: (id: string) => void, lvOf: (id: string) => number): HTMLElement => {
      const sel = h('select', 'gl-sel', { onchange: (e: Event) => set((e.target as HTMLSelectElement).value) },
        h('optgroup', null, { label: '기본 마법 — 이 반응만 보입니다' }, ...list.filter(isBase).map((id) => h('option', null, { value: id, selected: id === cur }, `${spellName(id)} · Lv.${lvOf(id)}`))),
        h('optgroup', null, { label: '진화·융합 — 다른 반응이 섞여 나옵니다' }, ...list.filter((id) => !isBase(id)).map((id) => h('option', null, { value: id, selected: id === cur }, `${spellName(id)} · ${tierWord(id)}`))));
      return h('label', 'gl-pick', null, h('span', 'gl-k', null, label), list.length ? sel : h('span', 'gl-v bad', null, '없음'));
    };
    const setPair = (k: 'primer' | 'trigger', id: string): void => {
      const o = pairOverride.get(r.id) ?? {}; o[k] = id; pairOverride.set(r.id, o); applyDemo();
    };
    info.append(sec('시연 조합',
      p.shield ? kv('상태 거는 쪽', '보호막 변이 적 (마법 아님)') : pick('1칸 · 상태 거는 마법', p.primers, p.primer, (id) => setPair('primer', id), (id) => primerLevel(id, r.status)),
      pick(`${p.primer ? '2칸' : '1칸'} · 터뜨리는 마법`, p.triggers, p.trigger, (id) => setPair('trigger', id), (id) => triggerLevel(id, r.status)),
      p.primer && p.primer === p.trigger ? note('같은 마법끼리는 반응하지 않습니다 (자기가 건 상태는 못 터뜨림).', 'bad') : null,
      note('기본 마법은 그 상태를 걸 수 있는 가장 낮은 레벨로 씁니다 (높은 레벨의 부가 효과가 다른 반응을 일으키지 않도록).'),
      note('자동 시연은 기본 마법 두 개로 한 번씩 끊어서 보여 줍니다: 1칸으로 상태를 건다 → 2칸으로 터뜨린다 → 잠깐 쉰 뒤 새 무리로 다시. 남은 상태가 다음 차례에 다른 반응을 일으키지 않게 하려는 것입니다. 순서가 바뀌면 다른 반응이 되거나 아무 일도 일어나지 않습니다.')));
    liveFx = h('div', 'gl-fx');
    info.append(sec('이펙트 — 시연 중 실제로 나온 것', liveFx));
    liveMeasure = h('div', 'gl-measure');
    info.append(sec('계측 — 선택 후', liveMeasure));
    const d = reactionDesc(r.id);
    if (d) info.append(sec('설명', h('p', 'gl-p', null, d)));

    // rule numbers
    const rule = r.rule >= 0 ? REACTIONS[r.rule] : null;
    const P = (REACTION_PARAMS as unknown as Record<string, Record<string, number>>)[r.id] ?? {};
    info.append(sec('규칙 수치 (src/data/reactions.ts)',
      kv('필요한 상태', `${statusNeedName(r.status)} (${r.status})`),
      kv('발동', `${triggerName(r.element)} (${r.element})`),
      rule ? kv('반경', rule.radius > 0 ? `${rule.radius} m` : '없음 (맞은 적 하나)') : null,
      rule ? kv('최대 대상', String(rule.maxTargets)) : null,
      rule ? kv('대상별 재발동 대기', `${rule.icd}초`) : null,
      rule ? kv('무리 폭발', rule.crowd ? '예 — 반경 안의 같은 상태 적도 함께 터짐' : '아니오') : null,
      rule ? kv('맞힌 공격 배율', rule.hitMul !== 1 ? `×${rule.hitMul}` : '없음 (별도 피해)') : null,
      Object.keys(P).length ? kv('세부 값', Object.entries(P).map(([k, v]) => `${k} ${v}`).join(' · ')) : null));
    void s;
  }

  /** Live parts of the right dock (every 250 ms). */
  function paintLive(): void {
    const s = sim(); if (!s) return;
    if (liveFx) {
      clear(liveFx);
      const rows: HTMLElement[] = [];
      const add = (t: 'fx' | 'burst' | 'chain' | 'reaction', label: string, map: Map<string, number>): void => {
        for (const [key, n] of map) {
          const kind = key.includes('|') ? key.split('|')[1] : key;
          const owner = key.includes('|') ? key.split('|')[0] : '';
          const v = visualOf(t, kind);
          const none = t === 'fx' && v === 'fallback' && fallbackDrawsNothing(kind);
          const tag = v === 'bespoke' ? h('span', 'gl-tag ok', null, '전용 이펙트')
            : none ? h('span', 'gl-tag mid', null, '그리지 않음 (다른 효과로 보임)')
            : v === 'fallback' ? h('span', 'gl-tag bad', null, t === 'chain' ? '공용 번개 연결 (대체)' : '기본 대체 이펙트') : h('span', 'gl-tag bad', null, '이펙트 없음');
          rows.push(h('div', `gl-fx-row${v === 'bespoke' || none ? '' : ' warn'}`, null,
            h('span', 'gl-fx-t', null, label), h('span', 'gl-fx-k', { title: owner ? `${owner} 소유` : '' }, kind, owner && mode === 'reaction' ? h('small', null, null, ` · ${spellName(owner)}`) : null),
            tag, h('span', 'gl-fx-n', null, `×${n}`)));
        }
      };
      add('fx', '지속체', seen.fx); add('burst', '폭발', seen.burst); add('chain', '연결', seen.chain); add('reaction', '반응', seen.reaction);
      if (rows.length) liveFx.append(...rows);
      else liveFx.append(note(casts ? '시전했지만 이펙트 기록이 아직 없습니다.' : '아직 시전하지 않았습니다.'));
      if (seen.other.size) liveFx.append(note(`주인 없는 효과: ${[...seen.other.keys()].join(', ')}`));
      const fb = rows.filter((r) => r.classList.contains('warn')).length;
      if (fb) liveFx.prepend(h('div', 'gl-fx-warn', null, `기본 대체 이펙트 ${fb}종 — 전용 이펙트가 없는 효과가 있습니다`));
    }
    if (liveMeasure && base) {
      clear(liveMeasure);
      const now = snap(s), old = window5[0] ?? now;
      const span = now.t - old.t, since = now.t - base.t;
      const dps = span > 0.3 ? (now.dmg - old.dmg) / span : 0;
      const rx: Array<[string, number]> = [];
      for (const k in now.rx) { const n = now.rx[k] - (base.rx[k] ?? 0); if (n > 0) rx.push([k, n]); }
      rx.sort((a, b) => b[1] - a[1]);
      liveMeasure.append(
        kv('초당 피해 (최근 5초)', fmtNum(dps), 'hi'),
        kv('시전', `${casts}회${mode === 'reaction' ? ` (터뜨리기 ${triggerCasts}회)` : ''}`),
        kv('적중', `${fmtNum(now.hits - base.hits)}회`),
        kv('처치', `${now.kills - base.kills}${undying ? ' (불사 켜짐)' : ''}`),
        kv('반응', rx.length ? rx.map(([k, n]) => `${reactionName(k)} ${n}`).join(' · ') : '없음'),
        kv('경과', `${since.toFixed(1)}초 (게임 시간)`));
      if (mode === 'spell' && since > 3 && casts === 0) liveMeasure.append(note('3초가 지나도 시전하지 않았습니다.', 'bad'));
      else if (mode === 'spell' && since > 4 && now.dmg - base.dmg <= 0) liveMeasure.append(note('시전했지만 아직 피해가 없습니다.', 'bad'));
    }
    if (liveCounter && base) {
      const n = (s.stats.reactionCounts[selReaction] ?? 0) - (base.rx[selReaction] ?? 0);
      clear(liveCounter);
      liveCounter.classList.toggle('zero', n <= 0);
      liveCounter.append(h('span', 'gl-counter-l', null, '이번 시연에서'), h('b', 'gl-counter-n', null, String(n)), h('span', 'gl-counter-l', null, '회 발생'));
    }
  }

  // ---- bottom bar -------------------------------------------------------------------------------------------------
  function renderBar(): void {
    clear(bar);
    const r = run();
    const tog = (label: string, on: boolean, set: (v: boolean) => void, title = ''): HTMLButtonElement =>
      btn(`${label} ${on ? '켜짐' : '꺼짐'}`, () => { set(!on); renderBar(); }, on ? 'on' : '', { title });
    bar.append(
      h('div', 'gl-grp-b', null, tog('자동 시연', auto, (v) => { auto = v; const rr = run(); if (rr) rr.pilot = v ? pilot : null; renderInfo(); say(v ? '자동으로 표적을 조준하고 시전합니다' : '수동: 평소 조작으로 직접 시전합니다'); },
        '켜짐: 마법에 맞게 표적을 조준하고 시전 · 꺼짐: 평소 조작')),
      h('div', 'gl-grp-b', null, h('span', 'gl-k', null, '적 배치'),
        ...FORMATIONS.map(([f, label]) => btn(label, () => { formation = f; spawnFormation(); renderBar(); }, formation === f ? 'on' : '')),
        btn('다시 배치 (R)', () => { spawnFormation(); say('적을 다시 배치했습니다'); })),
      h('div', 'gl-grp-b', null,
        tog('허수아비', dummies, (v) => { dummies = v; sim()?.dev.setDummies?.(v); renderInfo(); }, '켜짐: 적이 다가오지도 공격하지도 않음 (밀려나기·끌려오기·띄우기는 그대로)'),
        tog('불사', undying, (v) => { undyingOverride = undying = v; sim()?.dev.setUndying?.(v); spawnFormation(); renderInfo(); }, '켜짐: 적이 죽지 않고 체력이 다시 참 · 꺼짐: 죽고, 모두 죽으면 잠시 뒤 다시 배치')),
      h('div', 'gl-grp-b', null, h('span', 'gl-k', null, '속도'),
        ...SPEEDS.map((v, k) => btn(`×${v}`, () => { speedIx = k; const rr = run(); if (rr) rr.timeScale = v; renderBar(); }, speedIx === k ? 'on' : '')),
        btn(r?.paused ? '재개 (P)' : '일시정지 (P)', () => togglePause(), r?.paused ? 'on' : '')),
      h('div', 'gl-grp-b', null, btn('패널 숨기기 (H)', () => toggleHidden())));
  }
  function togglePause(): void { const r = run(); if (!r || r.ended) return; r.paused = !r.paused; renderBar(); say(r.paused ? '일시정지' : '재개'); }
  function toggleHidden(): void {
    hidden = !hidden;
    root.classList.toggle('gl-off', hidden);
    ui.hud.el.classList.toggle('hidden', hidden);
    if (!hidden) renderBar();
  }
  function step(d: number): void {
    const list = tab === 'spell' ? visibleSpells() : REACTION_INFO.map((r) => r.id);
    if (!list.length) return;
    let k = mode === tab ? list.indexOf(tab === 'spell' ? selSpell : selReaction) : -1;
    if (k < 0) k = d > 0 ? -1 : 0;
    const id = list[(k + d + list.length) % list.length];
    if (tab === 'spell') selectSpell(id); else selectReaction(id);
  }

  // ---- keys (capture phase: the scene's window listeners never see the gallery keys or typing in the docks)
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg && tg.closest?.('input, textarea, select')) {
      if (e.key === 'Escape') (tg as HTMLElement).blur();
      e.stopImmediatePropagation();
      return;
    }
    const act: Record<string, () => void> = {
      BracketLeft: () => step(-1), PageUp: () => step(-1), BracketRight: () => step(1), PageDown: () => step(1),
      KeyR: () => { spawnFormation(); say('적을 다시 배치했습니다'); }, KeyP: () => togglePause(), KeyH: () => toggleHidden(),
    };
    const f = act[e.code];
    if (!f) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat || e.code.startsWith('Bracket') || e.code.startsWith('Page')) f();
  }, true);

  renderTabs(); renderBar();

  // automated checks (tools / Playwright): what the current demo produced so far
  (window as unknown as { __gallery: unknown }).__gallery = {
    spellIds: SPELL_IDS.slice(), reactionIds: REACTION_INFO.map((r) => r.id),
    report() {
      const s = sim(); if (!s || !base) return null;
      const now = snap(s);
      const kinds = (t: 'fx' | 'burst' | 'chain' | 'reaction', m: Map<string, number>) => [...m].map(([key, n]) => {
        const kind = key.includes('|') ? key.split('|')[1] : key;
        const v = visualOf(t, kind);
        return { t, kind, owner: key.includes('|') ? key.split('|')[0] : '', n, visual: t === 'fx' && v === 'fallback' && fallbackDrawsNothing(kind) ? 'none-by-design' : v };
      });
      const rx: Record<string, number> = {};
      for (const k in now.rx) { const n = now.rx[k] - (base.rx[k] ?? 0); if (n > 0) rx[k] = n; }
      return {
        mode, id: mode === 'spell' ? selSpell : selReaction, spells: demoSpells(), since: now.t - base.t, casts, triggerCasts,
        damage: now.dmg - base.dmg, hits: now.hits - base.hits, kills: now.kills - base.kills, reactions: rx,
        counter: mode === 'reaction' ? rx[selReaction] ?? 0 : undefined, note: mode === 'reaction' ? pair(selReaction).note : undefined,
        kinds: [...kinds('fx', seen.fx), ...kinds('burst', seen.burst), ...kinds('chain', seen.chain), ...kinds('reaction', seen.reaction)],
        other: [...seen.other.keys()], alive: aliveCount(s),
      };
    },
  };

  // ---- per frame (called by the scene after the run stepped, before the UI handles events / offers)
  const vf = new THREE.Vector3(), vr = new THREE.Vector3();
  let liveT = 0, lastPaused = false;
  return (events: SimEvent[], dt: number): void => {
    const r = run(); if (!r) return;
    const s = r.sim;
    if (!started) {
      started = true;
      host.rig.basis(vf, vr);
      const l = Math.hypot(vf.x, vf.z); if (l > 1e-3) fwd = { x: vf.x / l, z: vf.z / l };
      r.pilot = auto ? pilot : null;
      const sp = SPEEDS[speedIx]; r.timeScale = sp;
    }
    if (pendingApply) applyDemo();
    const view = host.rig.showcase;
    if (auto && mode === 'spell' && selSpell === 'greatTsunami') {
      view.x = fwd.x * 6.8; view.z = fwd.z * 6.8; view.distance = 7;
    } else if (auto && mode === 'spell' && selSpell === 'abyssGate') {
      // 유지 시간이 끝나도 마지막 분수가 보이도록 다음 시전까지 구도를 유지한다.
      const inlet = s.fx.find(f => f.kind === 'abyssGateA');
      const outlet = s.fx.find(f => f.kind === 'abyssGateB');
      if (inlet && outlet) {
        view.x = inlet.x * 0.42 + outlet.x * 0.58 - s.player.x;
        view.z = inlet.z * 0.42 + outlet.z * 0.58 - s.player.z;
        view.distance = Math.min(23, Math.max(6, Math.hypot(inlet.x - outlet.x, inlet.z - outlet.z) + 2));
      }
    } else { view.x = view.z = view.distance = 0; }
    // level-ups (enemies dying with 불사 off drop XP) must not open the card screen: skip before the UI sees the offer
    if (s.pendingOffer) s.skipOffer();
    // what the demo produced
    const ids = demoSpells(), trig = mode === 'reaction' ? pair(selReaction).trigger : '';
    for (const ev of events) {
      switch (ev.t) {
        case 'cast': if (ids.includes(ev.spellId)) { casts++; if (ev.spellId === trig) triggerCasts++; } break;
        case 'burst': if (!ev.hostile) seen.burst.set(ev.kind, (seen.burst.get(ev.kind) ?? 0) + 1); break;
        case 'chain': seen.chain.set(ev.kind, (seen.chain.get(ev.kind) ?? 0) + 1); break;
        case 'reaction': seen.reaction.set(ev.kind, (seen.reaction.get(ev.kind) ?? 0) + 1); break;
      }
    }
    // fx entities: each new id counted once, by kind (reaction demo: by owner too)
    const fx = s.fx;
    for (let k = 0; k < fx.length; k++) {
      const f = fx[k];
      if (f.hostile || seenIds.has(f.id)) continue;
      seenIds.add(f.id);
      if (ids.includes(f.spellId)) { const key = mode === 'reaction' ? `${f.spellId}|${f.kind}` : f.kind; seen.fx.set(key, (seen.fx.get(key) ?? 0) + 1); }
      else if (!f.spellId) seen.other.set(f.kind, (seen.other.get(f.kind) ?? 0) + 1);
    }
    if (seenIds.size > 20000) seenIds.clear();
    sampleMeasure(s);
    if (rxRespawn) { rxRespawn = false; if (mode === 'reaction' && auto && !r.paused) { rxSpot++; spawnFormation(false); } }
    // 불사 off: the pack comes back a moment after everything is dead
    // … and also when knockback has carried every target out of reach (auto demo only: manual play may walk away on purpose)
    const finishing = mode === 'spell' && s.fx.some(f => f.spellId === selSpell &&
      (f.kind === 'plagueFlood' || f.kind === 'abyssGateA' || f.kind === 'sandstorm' || f.kind === 'eventHorizon' ||
       f.kind === 'tidalWave' || f.kind === 'sporeBurst' || f.kind === 'miasmaMini'));
    if (!r.paused && !finishing && (aliveCount(s) === 0 || (auto && !inReach(s)))) {
      respawnT += dt * r.timeScale;
      if (respawnT > 1.5) spawnFormation(false);
    } else respawnT = 0;
    if (r.paused !== lastPaused) { lastPaused = r.paused; renderBar(); }
    if (toastT && performance.now() > toastT) { toastT = 0; toast.classList.add('hidden'); }
    liveT += dt;
    if (liveT > 0.25 && !hidden) { liveT = 0; paintLive(); }
  };
}
const seenIds = new Set<number>();
function fmtNum1(n: number): string { return (Math.round(n * 10) / 10).toLocaleString('ko-KR'); }
