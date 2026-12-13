// Elemental reactions for the UI — the ONE shared module (cards, codex, tooltips, HUD). Pure data + queries, no DOM.
// Everything is derived from DATA so a rule change in the sim shows up here without a hand-written list:
//   src/data/reactions.ts  REACTIONS (id, status the target must carry, triggering element incl. 'heavy', priority order),
//                          REACTION_EXCLUSIONS (a spell's own mechanic replaces a generic reaction), REACTION_PARAMS
//   the statuses each spell applies — the sim's stat rows (`statusDuration.<status>`, §9.3) when a run is bound, else
//                          an element default (UI sandbox / menus without a sim)
//   src/sim/reactions.ts   hasStatus / isHeavy — mirrored in enemyHas() / isHeavySpell() (read only, never imported:
//                          the sim module pulls in combat code)
// Names reuse the combat pop-up texts (`reaction.<id>` without the "!"); the one-sentence explanation is
// `reactionDesc.<id>`, filled with the live REACTION_PARAMS / REACTIONS numbers.
// Barrier Break (Light breaks an enemy shield, sim/reactions.ts barrierBreak) is not in REACTIONS; it is added last as
// a 'shield' entry so codex / counts / pop-ups cover every reaction event the sim emits.
//
// Supersedes the temporary src/ui/reactionUiData.ts (same exported names, plus the coordinator's API below).
import { REACTIONS, REACTION_EXCLUSIONS, REACTION_PARAMS, STATUS, type ReactionRule } from '../data/reactions';
import { SPELLS, spellMakesHeavy } from '../data/spells/index';
import type { ElementId } from '../data/elements';
import type { EnemyStore } from '../sim/api';
import { t, has, elementName } from '../i18n/index';
import { statApi } from './statView';

export type ReactStatus = ReactionRule['status'] | 'shield';
export interface ReactionInfo { id: string; status: ReactStatus; element: ElementId | 'heavy'; /** index in REACTIONS (−1: barrierBreak) */ rule: number }

/** Every reaction the UI explains, in the sim's priority order (+ barrierBreak last). */
export const REACTION_INFO: readonly ReactionInfo[] = [
  ...REACTIONS.map((r, k) => ({ id: r.id, status: r.status, element: r.element, rule: k })),
  { id: 'barrierBreak', status: 'shield', element: 'light', rule: -1 },
];
const BY_ID = new Map(REACTION_INFO.map((r) => [r.id, r] as const));
export function reactionInfo(id: string): ReactionInfo | undefined { return BY_ID.get(id); }

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Combat pop-up name without the "!" (전도 방전, 증기 폭발 …). */
export function reactionName(id: string): string { return has(`reaction.${id}`) ? t(`reaction.${id}`).replace(/!$/, '') : id; }
/** The status a reaction needs, in words ("중독 3겹 이상", "냉기 2겹 이상 또는 빙결" …). */
export function statusNeedName(s: ReactStatus): string { return t(`reactNeed.${s}`); }
/** The short status word for HUD labels ("습윤", "중독", "냉기" …). */
export function statusShortName(s: ReactStatus): string { const term = NEED_TERM[s]; return term && has(`status.${term}`) ? t(`status.${term}`) : statusNeedName(s); }
/** The trigger in words ("화염", "무거운 공격"). */
export function triggerName(el: ElementId | 'heavy'): string { return el === 'heavy' ? t('reactNeed.heavy') : elementName(el); }
/** One true sentence per reaction, numbers read live from the data tables. */
export function reactionDesc(id: string): string {
  const P = REACTION_PARAMS as unknown as Record<string, Record<string, number>>;
  const rule = REACTIONS.find((r) => r.id === id);
  const p: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(P[id] ?? {})) { p[k] = v; p[`${k}Pct`] = Math.round(v * 100); }
  if (rule) { p.max = rule.maxTargets; p.radius = rule.radius; p.hitPct = Math.round((rule.hitMul - 1) * 100); }
  return has(`reactionDesc.${id}`) ? t(`reactionDesc.${id}`, p) : '';
}

/** Status need → glossary term id (colour / icon via glossary termStyle) and the element whose emblem shows it. */
export const NEED_TERM: Readonly<Record<ReactStatus, string>> = {
  freeze: 'freeze', poison: 'poison', poison3: 'poison', wet: 'wet', burn: 'burn', curse: 'curse', airborne: 'airborne',
  shock: 'shock', chill2OrFreeze: 'chill', groundedPull: 'pull', shield: 'shield',
};
export const NEED_ELEMENT: Readonly<Record<ReactStatus, ElementId>> = {
  freeze: 'ice', poison: 'poison', poison3: 'poison', wet: 'water', burn: 'fire', curse: 'dark', airborne: 'wind',
  shock: 'lightning', chill2OrFreeze: 'ice', groundedPull: 'gravity', shield: 'light',
};

// ── what a spell leaves / sets off ──────────────────────────────────────────────────────────────────────────────────
const EL_DEFAULT: Partial<Record<ElementId, string>> = {
  fire: 'burn', water: 'wet', ice: 'chill', lightning: 'shock', poison: 'poison', wind: 'airborne', earth: 'stagger',
  light: 'purge', dark: 'curse', gravity: 'pull',
};
/** Sim status ids spell `id` applies at `level` (default: owned level, else the stat preview's default). */
export function spellStatuses(id: string, level?: number): Set<string> {
  const st = statApi()?.spellStats?.(id, level ?? undefined) ?? null;
  if (st) return new Set(st.rows.filter((r) => r.key.startsWith('statusDuration.')).map((r) => r.key.slice('statusDuration.'.length)));
  const out = new Set<string>(SPELLS[id]?.statuses ?? []);
  // 융합에 사용된 원소가 항상 기본 마법의 상태 이상까지 부여하지는 않는다.
  if (SPELLS[id]?.tier === 0) {
    for (const e of (SPELLS[id]?.elements ?? []) as ElementId[]) { const s = EL_DEFAULT[e]; if (s) out.add(s); }
  }
  if (out.has('chill')) out.add('freeze');
  return out;
}
export function spellElements(id: string): ElementId[] { return ((SPELLS[id]?.elements ?? []) as ElementId[]).slice(); }
/** Heavy hits (Shatter): earth spells and spells whose behaviour code makes heavy hits — the data helper the sim's
 *  SpellSlotView.heavy also uses (§9.6). */
export function isHeavySpell(id: string): boolean { return spellMakesHeavy(id); }

/** Does a set of applied statuses satisfy a reaction's need? (chill builds to Freeze; any Poison can reach 3 stacks.) */
export function leaves(st: Set<string>, need: ReactStatus): boolean {
  switch (need) {
    case 'freeze': return st.has('freeze') || st.has('chill');
    case 'poison': case 'poison3': return st.has('poison');
    case 'chill2OrFreeze': return st.has('chill') || st.has('freeze');
    case 'groundedPull': return st.has('pull') || st.has('grounded');
    case 'shield': return false;                     // enemy shields are not applied by spells
    default: return st.has(need);
  }
}
/** Can spell `id` set off reaction `r` (its element / heaviness, and not excluded for this spell)? */
export function triggers(id: string, r: ReactionInfo): boolean {
  if ((REACTION_EXCLUSIONS[id] ?? []).includes(r.id)) return false;
  return r.element === 'heavy' ? isHeavySpell(id) : spellElements(id).includes(r.element);
}

export interface SpellReactions {
  /** status the spell leaves → the reactions it enables (and which element detonates each). */
  primes: Array<{ status: ReactStatus; reactions: ReactionInfo[] }>;
  /** reactions this spell can set off. */
  detonates: ReactionInfo[];
}
export function spellReactions(id: string, level?: number): SpellReactions {
  const st = spellStatuses(id, level);
  const map = new Map<ReactStatus, ReactionInfo[]>();
  for (const r of REACTION_INFO) if (leaves(st, r.status)) { const a = map.get(r.status) ?? []; a.push(r); map.set(r.status, a); }
  return { primes: [...map].map(([status, reactions]) => ({ status, reactions })), detonates: REACTION_INFO.filter((r) => triggers(id, r)) };
}
/** Coordinator names: each status the spell leaves → the reactions that consume it (r.element = who detonates). */
export function reactionsLeftBy(id: string, level?: number): SpellReactions['primes'] { return spellReactions(id, level).primes; }
/** Reactions spell `id` sets off (r.status = what the enemy must already carry). */
export function reactionsTriggeredBy(id: string): ReactionInfo[] { return REACTION_INFO.filter((r) => triggers(id, r)); }

export interface PairReaction { id: string; primer: string; trigger: string }
/** Reactions spells `a` and `b` make together: `primer` leaves the status, `trigger` sets it off (either order; a == b
 *  gives the reactions one spell makes on its own). Levels: the spells' levels to read statuses at (optional). */
export function pairReactions(a: string, b: string, la?: number, lb?: number): PairReaction[] {
  const sa = spellStatuses(a, la), sb = spellStatuses(b, lb);
  const out: PairReaction[] = [];
  for (const r of REACTION_INFO) {
    if (leaves(sa, r.status) && triggers(b, r)) out.push({ id: r.id, primer: a, trigger: b });
    else if (a !== b && leaves(sb, r.status) && triggers(a, r)) out.push({ id: r.id, primer: b, trigger: a });
  }
  return out;
}
export const reactionsBetween = pairReactions;
/** Every reaction a set of spells can make (all pairs, self included): reaction id → the (primer, trigger) pairs. */
export function buildReactions(spells: Array<{ id: string; level?: number } | string>): Map<string, PairReaction[]> {
  const list = spells.map((s) => (typeof s === 'string' ? { id: s } : s));
  const out = new Map<string, PairReaction[]>();
  for (let i = 0; i < list.length; i++) for (let j = i; j < list.length; j++) {
    for (const p of pairReactions(list[i].id, list[j].id, list[i].level, list[j].level)) {
      const a = out.get(p.id) ?? [];
      if (!a.some((x) => x.primer === p.primer && x.trigger === p.trigger)) a.push(p);
      out.set(p.id, a);
    }
  }
  return out;
}

// ── live enemies (HUD) ──────────────────────────────────────────────────────────────────────────────────────────────
/** The sim's authoritative timers live on the same store object (sim/statuses.ts statusColumns); they are read when
 *  present (exact, = sim hasStatus), else the public 0..1 visual channels (UI mock stores). */
type Timers = Partial<Record<'frozenT' | 'poisonN' | 'wetT' | 'burnT' | 'curseT' | 'airT' | 'shockT' | 'chillAmt' | 'pullT' | 'groundedT', Float32Array>> & { rIcd?: Float32Array[] };
const TOX = REACTION_PARAMS.toxicDetonation.minStacks;
/** Does enemy `i` carry what reaction status `s` needs right now? */
export function enemyHas(e: EnemyStore, i: number, s: ReactStatus): boolean {
  const c = e as EnemyStore & Timers;
  switch (s) {
    case 'freeze': return (c.frozenT ? c.frozenT[i] : e.frozen[i]) > 0;
    case 'poison': return (c.poisonN ? c.poisonN[i] : e.poison[i]) > 0;
    case 'poison3': return c.poisonN ? c.poisonN[i] >= TOX : e.poison[i] * STATUS.poison.maxStacks >= TOX - 1e-3;
    case 'wet': return (c.wetT ? c.wetT[i] : e.wet[i]) > 0;
    case 'burn': return (c.burnT ? c.burnT[i] : e.burn[i]) > 0;
    case 'curse': return (c.curseT ? c.curseT[i] : e.curse[i]) > 0;
    case 'airborne': return (c.airT ? c.airT[i] : e.airborne[i]) > 0;
    case 'shock': return (c.shockT ? c.shockT[i] : e.shock[i]) > 0;
    case 'chill2OrFreeze':
      if (c.chillAmt) return c.chillAmt[i] >= 2 || (c.frozenT ? c.frozenT[i] : e.frozen[i]) > 0;
      return e.chill[i] * (e.elite[i] ? STATUS.chill.eliteThreshold : STATUS.chill.threshold) >= 2 || e.frozen[i] > 0;
    case 'groundedPull': return c.pullT ? c.pullT[i] > 0 || (c.groundedT?.[i] ?? 0) > 0 : (e.grounded?.[i] ?? 0) > 0;
    case 'shield': return e.shield[i] > 0;
  }
}
/** The sim's readiness call (§9.7 `SimApi.reactionReady(slot, reaction, enemy)`): element / heavy, status, the ownership
 *  rule (a spell never detonates a status only it applied), exclusions and the per-target ICD. Set by the HUD each frame
 *  (`setReactionReady(sim.reactionReady?.bind(sim))`); null → the local status + ICD approximation below. */
type ReadyFn = (slot: number, reaction: number, enemy: number) => boolean;
let readyFn: ReadyFn | null = null;
export function setReactionReady(fn: ReadyFn | null): void { readyFn = fn; }
/** Can reaction `r` fire on enemy `i` now? With a slot index and the sim's call: exactly the sim's answer. Without
 *  (no slot / mock sim / barrierBreak, which is not a REACTIONS row): the status AND the per-target re-arm time. */
export function readyOn(e: EnemyStore, i: number, r: ReactionInfo, slot = -1): boolean {
  if (readyFn && slot >= 0 && r.rule >= 0) return readyFn(slot, r.rule, i);
  if (!enemyHas(e, i, r.status)) return false;
  const icd = (e as EnemyStore & Timers).rIcd;
  return !(icd && r.rule >= 0 && icd[r.rule] && icd[r.rule][i] > 0);
}
/** Reactions spell `id` can set off, in priority order (cached; exclusions applied). */
const TRIG = new Map<string, ReactionInfo[]>();
export function triggerList(id: string): readonly ReactionInfo[] {
  let l = TRIG.get(id);
  if (!l) { l = REACTION_INFO.filter((r) => triggers(id, r)); TRIG.set(id, l); }
  return l;
}
/** The reaction spell `id` would set off on enemy `i` now (highest priority; per-target cooldowns ignored), or null. */
export function detonatable(id: string, e: EnemyStore, i: number, slot = -1): ReactionInfo | null {
  const l = triggerList(id);
  for (let k = 0; k < l.length; k++) if (readyOn(e, i, l[k], slot)) return l[k];
  return null;
}

export interface DetonateScan { id: string; status: ReactStatus; count: number; x: number; z: number }
const ALIVE = 1;   // EnemyState.Alive
/** Batch form: for each spell (with a circle cx/cz/r to search), the best reaction it would set off on living enemies in
 *  that circle and how many enemies qualify (best = highest priority; ties → more enemies). One pass over the store,
 *  bounded by `maxScan` enemies. `out[k]` is reused (null = none). Allies are skipped. */
export function scanDetonatable(
  spells: ReadonlyArray<{ id: string; x: number; z: number; r: number } | null>, e: EnemyStore, out: Array<DetonateScan | null>, maxScan = 600,
): void {
  const n = spells.length;
  const lists: Array<readonly ReactionInfo[] | null> = [];
  const best: number[] = [], cnt: number[] = [], sx: number[] = [], sz: number[] = [];
  for (let k = 0; k < n; k++) { const s = spells[k]; lists.push(s ? triggerList(s.id) : null); best.push(1e9); cnt.push(0); sx.push(0); sz.push(0); }
  const N = Math.min(e.count, maxScan);
  for (let i = 0; i < N; i++) {
    if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
    const ex = e.x[i], ez = e.z[i];
    for (let k = 0; k < n; k++) {
      const s = spells[k], l = lists[k];
      if (!s || !l || !l.length) continue;
      const dx = ex - s.x, dz = ez - s.z;
      if (dx * dx + dz * dz > s.r * s.r) continue;
      for (let j = 0; j < l.length && j <= best[k]; j++) {
        if (!readyOn(e, i, l[j], k)) continue;   // k = slot index (spells[] is in slot order)
        if (j < best[k]) { best[k] = j; cnt[k] = 0; sx[k] = 0; sz[k] = 0; }
        cnt[k]++; sx[k] += ex; sz[k] += ez;
        break;
      }
    }
  }
  for (let k = 0; k < n; k++) {
    const l = lists[k];
    if (!l || best[k] >= 1e9) { out[k] = null; continue; }
    const r = l[best[k]];
    const o = out[k] ?? (out[k] = { id: '', status: 'wet', count: 0, x: 0, z: 0 });
    o.id = r.id; o.status = r.status; o.count = cnt[k]; o.x = sx[k] / cnt[k]; o.z = sz[k] / cnt[k];
  }
}
