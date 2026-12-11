// In-game glossary: the term table, the term marker for rendered text, and the tooltip resolvers for terms, chips
// (input / aim / mana, element, pattern, kind, rarity, weather), spells, passives and relics.
// Text lives in ko.ts (`term.<id>` name, `term.<id>.d` explanation); every fixed number in it is a sim constant.
import type { ElementId } from '../data/elements';
import type { SpellSlotView } from '../sim/api';
import { SPELLS, CAST_PROFILES } from '../data/spells/index';
import { PASSIVES } from '../data/passives';
import { RELICS } from '../data/relics';
import { ENEMY_TYPES } from '../data/enemies';
import { t, has, formatLine, spellName, passiveName, relicName, enemyName, elementName } from '../i18n/index';
import { spellIcon, passiveIcon, relicIcon, elementIcon, patternIcon, weatherIcon, uiIcon, type PatternId } from './icons';
import { elUi, h } from './dom';
import { registerTip, setTipTextRenderer, type TipContent, type TipRow } from './tooltip';
import { statApi, headlineRows, rowLabel, fmtVal, sourceName } from './statView';
import { catalogEntry } from './catalog';
import { WEATHER, MANA_PHASE } from '../data/environment';
import { STATUS, REACTION_PARAMS } from '../data/reactions';
import { MANA } from '../data/spells/index';
import { INNATE } from '../data/enemies';

/** Numbers for the glossary texts (`term.<id>.d` placeholders), read LIVE from the sim data so a retune needs no
 *  text edit: STATUS (src/data/reactions.ts), MANA (src/data/spells/cast.ts), REACTION_PARAMS.ward, INNATE. */
let TERM_P: Record<string, number> | null = null;
function termParams(): Record<string, number> {
  if (TERM_P) return TERM_P;
  const S = STATUS, pct = (v: number) => Math.round(v * 100), W = REACTION_PARAMS.ward;
  return (TERM_P = {
    burnDur: S.burn.duration, heatPct: pct(S.burn.heatDps), heatCap: S.burn.heatCap,
    wetDur: S.wet.duration, wetSlowPct: pct(S.wet.slow),
    chillPerPct: pct(S.chill.perStack), chillEliteCapPct: pct(S.chill.eliteSlowCap), chillThreshold: S.chill.threshold,
    chillEliteThreshold: S.chill.eliteThreshold, chillDur: S.chill.duration,
    freezeDur: S.freeze.duration, freezeElite: S.freeze.elite, freezeImm: S.freeze.immunity,
    shockDur: S.shock.duration, shockStun: S.shock.stun, shockEliteStun: S.shock.eliteStun, shockIcd: S.shock.stunIcd,
    conductPct: pct(S.shock.conductFrac), conductRange: S.shock.conductRange,
    poisonDps: S.poison.perStackDps, poisonMax: S.poison.maxStacks, poisonDur: S.poison.duration, poisonRange: S.poison.contagionRange,
    curseBasePct: pct(S.curse.power * S.curse.mul), curseBossPct: pct(S.curse.boss), curseDur: S.curse.duration,
    staggerDur: S.stagger.duration, staggerElite: S.stagger.elite, staggerIcd: S.stagger.icd,
    manaMax: MANA.max, manaRegen: MANA.regen, manaPerEnemy: MANA.reactionPerEnemy, manaCap: MANA.reactionCapPerSec,
    wardMulPct: pct(W.mul), wardErodePct: pct(W.erode), wardStun: W.stun,
    innateFrom: INNATE.from, innatePct: pct(INNATE.chance), innateReprime: INNATE.reprime,
  });
}

/** Weather text, filled LIVE from the sim's WEATHER table (src/data/environment.ts), so a retuned rule never leaves a
 *  stale number: `{key}` = the raw value, `{keyPct}` = |value − 1| × 100 for multipliers, `{keyAbs}` = |value| for
 *  additive keys; spell names come from the data. head = one short line, desc = the exact effect. */
export function weatherText(w: string): { head: string; desc: string } {
  const rule = (WEATHER as Record<string, Record<string, number>>)[w] ?? {};
  const p: Record<string, string | number> = {
    prism: spellName('prismRay'), tidal: spellName('tidalWave'), miasma: spellName('miasma'), umbral: spellName('umbralField'),
    well: spellName('gravityWell'), spires: spellName('stoneSpires'),
    phaseCdPct: Math.round((1 - MANA_PHASE.cooldown) * 100), phaseDmgPct: Math.round((MANA_PHASE.damage - 1) * 100),
  };
  for (const [k, v] of Object.entries(rule)) { p[k] = v; p[`${k}Pct`] = Math.round(Math.abs(v - 1) * 100); p[`${k}Abs`] = Math.abs(v); }
  return {
    head: has(`weather.${w}.head`) ? t(`weather.${w}.head`, p) : '',
    desc: has(`weather.${w}.desc`) ? t(`weather.${w}.desc`, p) : '',
  };
}

/** Term id → how it is written in card / HUD text. Order matters: longer / more specific phrases first. */
const TERM_MATCH: Array<[string, RegExp]> = [
  ['loseRapid', /연사형 마법이 없습니다/], ['conduct', /전도 방전|감전 확산/], ['autoSlot', /자동 칸/], ['cooldown', /재사용 대기/],
  ['duration', /지속 시간/], ['statusPotency', /상태이상 위력/], ['statusDuration', /상태이상 지속/], ['reaction', /원소 반응/],
  ['resonance', /원소 공명/], ['shieldOnKill', /처치 시 보호막/],
  ['completeForm', /완성형/], ['innate', /흠뻑 젖은|불붙은|서리 덮인/], ['ward', /원소 결계|결계/], ['enemyTier', /적 등급/],
  ['burn', /연소/], ['wet', /습윤|젖은/], ['chill', /냉기/], ['freeze', /빙결/], ['shock', /감전/], ['poison', /중독/],
  ['curse', /저주/], ['stagger', /경직/], ['airborne', /공중/], ['pull', /흡인|끌어당[가-힣]*/], ['purge', /정화/],
  ['spore', /(?<!독)포자/], ['blackFlame', /흑염/], ['stasis', /정지/], ['fear', /겁에 질[가-힣]*|겁먹[가-힣]*|공포/],
  ['root', /속박|묶어 둡[가-힣]*/], ['corrode', /부식|방어를 무너뜨[가-힣]*/], ['irradiate', /방사능/], ['dazzle', /눈부[가-힣]*/],
  ['blind', /앞을 보지 못[가-힣]*|눈멂/], ['mark', /표식/],
  ['pierce', /관통/], ['projectile', /(?<!적의 |적과 )투사체/], ['area', /범위/], ['mana', /마나/], ['crit', /치명타/], ['shield', /보호막/],
  ['knockback', /넉백|밀어내[가-힣]*|밀려나[가-힣]*/], ['chain', /연쇄/],
  ['mastery', /마스터/], ['evolve', /진화/], ['fuse', /융합/], ['passive', /각인/], ['relic', /유물/], ['catalyst', /촉매/],
  ['rapid', /연사/],
];
/** Every term id with text (for the report / tests). */
export const TERM_IDS: readonly string[] = Object.freeze([
  ...TERM_MATCH.map(([id]) => id),
  'tap', 'channel', 'sustained', 'aimDirection', 'aimPoint', 'aimNone', 'costFree', 'costCast', 'costPerSec', 'sameCell',
  'reroll', 'banish', 'skip', 'replace', 'newSpell', 'spellLevel', 'newPassive', 'passiveLevel', 'special',
  'partners', 'favoured', 'unfavoured', 'weather', 'rarity', 'lifesteal', 'armor', 'luck', 'offerCards', 'dpsSustained',
].filter((v, i, a) => a.indexOf(v) === i));

/** One colour + one icon per term, used everywhere the term appears (card underline, tooltip head, panel chips).
 *  Statuses take the colour / glyph of the element that causes them; mechanics a neutral gold with a pattern / UI glyph. */
const EL_TERM: Record<string, ElementId> = {
  burn: 'fire', blackFlame: 'dark', wet: 'water', chill: 'ice', freeze: 'ice', shock: 'lightning', conduct: 'lightning',
  poison: 'poison', spore: 'poison', corrode: 'poison', irradiate: 'poison', curse: 'dark', blind: 'dark', stasis: 'dark',
  fear: 'wind', airborne: 'wind', knockback: 'wind', stagger: 'earth', root: 'earth', pull: 'gravity', purge: 'light', dazzle: 'light',
};
const PAT_TERM: Record<string, PatternId> = { pierce: 'projectile', projectile: 'projectile', area: 'aoe', chain: 'chain', duration: 'aura', mark: 'summon' };
const UI_TERM: Record<string, Parameters<typeof uiIcon>[0]> = {
  cooldown: 'timer', crit: 'star', shield: 'shield', reroll: 'reroll', banish: 'banish', skip: 'skip', catalyst: 'catalyst',
  mastery: 'star', evolve: 'star', fuse: 'swap', loseRapid: 'swap', armor: 'shield', shieldOnKill: 'shield', lifesteal: 'heart', mana: 'xp',
  relic: 'star', passive: 'star', autoSlot: 'lock', reaction: 'ultimate', resonance: 'core',
  ward: 'shield', enemyTier: 'monster', innate: 'core', completeForm: 'star',
};
export function termStyle(id: string): { color: string; icon: string | undefined } {
  const el = EL_TERM[id];
  if (el) return { color: elUi(el), icon: elementIcon(el) };
  const color = id === 'mana' ? '#8fc8ff' : '#d4b06a';
  if (PAT_TERM[id]) return { color, icon: patternIcon(PAT_TERM[id], { color }) };
  if (UI_TERM[id]) return { color, icon: uiIcon(UI_TERM[id], { color }) };
  return { color, icon: undefined };
}

const GLOBAL = TERM_MATCH.map(([id, re]) => [id, new RegExp(re.source, 'g')] as const);
let names: string[] | null = null;
/** Spell / passive / relic / enemy names: never marked inside ("연쇄 번개" is a name, not the 연쇄 mechanic). */
function protectedNames(): string[] {
  if (names) return names;
  const set = new Set<string>();
  for (const id of Object.keys(SPELLS)) set.add(spellName(id));
  for (const id of Object.keys(PASSIVES)) set.add(passiveName(id));
  for (const id of Object.keys(RELICS)) set.add(relicName(id));
  for (const e of ENEMY_TYPES) set.add(enemyName(e.id));
  names = [...set].filter((s) => s && s.length >= 2).sort((a, b) => b.length - a.length);
  return names;
}

/** Render `text` with glossary terms wrapped in `.term` spans (focusable for keyboard inspection). `seen` = term ids
 *  already marked in this card: each term is marked once per card, so the text does not turn into a sea of underlines. */
export function markTerms(text: string, seen: Set<string> = new Set(), skip?: string): DocumentFragment {
  if (skip) seen.add(skip);
  const taken: Array<[number, number, string | null]> = [];
  const free = (a: number, b: number) => taken.every(([s, e]) => b <= s || a >= e);
  for (const n of protectedNames()) {
    let i = text.indexOf(n);
    while (i >= 0) { if (free(i, i + n.length)) taken.push([i, i + n.length, null]); i = text.indexOf(n, i + n.length); }
  }
  for (const [id, re] of GLOBAL) {
    if (seen.has(id)) continue;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const a = m.index, b = a + m[0].length;
      if (b > a && free(a, b)) { taken.push([a, b, id]); seen.add(id); break; }
    }
  }
  const out = document.createDocumentFragment();
  let pos = 0;
  for (const [a, b, id] of taken.filter((x) => x[2]).sort((x, y) => x[0] - y[0])) {
    if (a > pos) out.append(text.slice(pos, a));
    out.append(h('span', 'term', { 'data-tip': `term:${id}`, tabindex: '-1', text: text.slice(a, b), style: `--term-c:${termStyle(id as string).color}` }));
    pos = b;
  }
  if (pos < text.length) out.append(text.slice(pos));
  return out;
}

// ── tip builders ───────────────────────────────────────────────────────────────────────────────────────────────
export function termTip(id: string): TipContent | null {
  if (!has(`term.${id}.d`)) return null;
  const st = termStyle(id);
  return { kicker: t('tip.kicker.term'), title: t(`term.${id}`), body: [t(`term.${id}.d`, termParams())], accent: st.color, icon: st.icon, termId: id };
}
const STAT_TERM: Record<string, string> = {
  cooldown: 'cooldown', area: 'area', duration: 'duration', projectiles: 'projectile', projSpeed: 'projectile', pierce: 'pierce',
  chains: 'chain', critChance: 'crit', critMul: 'crit', statusPotency: 'statusPotency', statusDuration: 'statusDuration',
  reactionPotency: 'reaction', armor: 'armor', lifesteal: 'lifesteal', luck: 'luck', offerCards: 'offerCards',
  shieldOnKill: 'shieldOnKill', mana: 'mana', maxMana: 'mana', manaRegen: 'mana', manaCost: 'mana',
};
/** The glossary term behind a `stat.<key>` / `bonus.<key>` line, if any. */
export function statTerm(lineKey: string): string | null {
  const k = lineKey.replace(/^(stat|bonus)\./, '');
  return STAT_TERM[k] ?? null;
}
const KIND_TERM: Record<string, string> = {
  newSpell: 'newSpell', spellLevel: 'spellLevel', newPassive: 'newPassive', passiveLevel: 'passiveLevel', evolve: 'evolve',
  fuse: 'fuse', relic: 'relic', special: 'special', replaceSpell: 'replace',
};
const INPUT_TERM: Record<string, string> = { rapid: 'rapid', tap: 'tap', channel: 'channel', sustained: 'sustained' };
const AIM_TERM: Record<string, string> = { direction: 'aimDirection', point: 'aimPoint', none: 'aimNone' };

function fmtNum(n: number): string { return n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : Math.round(n).toLocaleString('ko-KR'); }
const sec = (n: number) => `${Math.round(n * 100) / 100}초`;

/** Spell tooltip: description + how it is cast + (when given) the live slot numbers and run damage. */
export function spellTip(id: string, view?: SpellSlotView | null, totalDamage = 0): TipContent {
  const def = SPELLS[id];
  const els = (def?.elements ?? catalogEntry(id)?.elements ?? []) as ElementId[];
  const tier = def?.tier ?? catalogEntry(id)?.tier ?? 0;
  const prof = CAST_PROFILES[id];
  const rows: TipRow[] = [];
  const live = statApi()?.spellStats?.(id, view?.level) ?? null;
  if (view) {
    const max = view.maxLevel || def?.maxLevel || 5;
    // evolved / fused spells are one complete form (no levels, §9.8)
    rows.push({ label: t('tip.spell.level'), value: tier >= 1 ? t('form.complete') : view.level >= max ? `MAX (${max})` : `${view.level} / ${max}` });
  }
  if (prof) {
    const mana = view ? (view.input === 'channel' ? view.manaPerSec ?? 0 : view.manaCost ?? 0) : prof.mana[0] ?? 0;
    const free = mana <= 0;   // combat v3: rapid spells cost mana too
    // a free spell says so once, in the input row (not "마나 · 마나 없음")
    rows.push({ label: t('tip.spell.input'), value: `${t(`input.${prof.input}`)} · ${t(`aim.${prof.aim}`)}${free ? ` · ${t('cast.free')}` : ''}` });
    if (!free && !live) rows.push({ label: t('tip.spell.cost'), value: prof.input === 'channel' ? t('cast.manaPerSec', { n: Math.round(mana) }) : t('cast.mana', { n: Math.round(mana) }) });
  }
  // live numbers from the sim (labelled headline rows, with where a modifier comes from)
  const sections: TipContent['sections'] = [];
  if (live) {
    const lr: TipRow[] = headlineRows(live).filter((r) => !rowLabel(r).fallback && r.kind !== 'flag' && !(r.key === 'manaCost' && r.value <= 0)).slice(0, 7)
      .map((r) => ({ label: rowLabel(r).text, value: fmtVal(r, r.value), note: r.mods.length ? r.mods.map((m) => sourceName(m)).join(' · ') : undefined }));
    if (lr.length) sections.push({ title: t('tip.spell.now'), rows: lr });
  } else {
    if (view && view.cooldownMax > 0) rows.push({ label: t('tip.spell.cooldown'), value: sec(view.cooldownMax) });
    if (view && (view.range ?? 0) > 0) rows.push({ label: t('tip.spell.range'), value: `${Math.round((view.range ?? 0) * 10) / 10}m` });
  }
  if (view) rows.push({ label: t('tip.spell.damage'), value: fmtNum(view.damageDealt), note: totalDamage > 0 ? t('tip.spell.share', { n: Math.round(view.damageDealt / totalDamage * 100) }) : undefined, cls: 'hi' });
  const desc = has(`spell.${id}.desc`) ? t(`spell.${id}.desc`) : has(`spell.${id}.lv1`) ? t(`spell.${id}.lv1`) : '';
  return {
    kicker: [has(`codex.tier.${tier}`) ? t(`codex.tier.${tier}`) : '', els.map((e) => elementName(e)).join(' · ')].filter(Boolean).join(' · '),
    title: spellName(id), icon: spellIcon(id), accent: els[0] ? elUi(els[0]) : undefined, body: desc ? [desc] : [], rows,
    sections: sections.length ? sections : undefined, foot: live ? t('stat.notModelled') : undefined,
  };
}
export function passiveTip(id: string, level: number): TipContent {
  const def = PASSIVES[id];
  const max = def?.maxLevel ?? 3;
  const keys = def?.levelLines[Math.max(0, Math.min(max, level) - 1)] ?? [];
  return {
    kicker: `${t('term.passive')} · Lv ${level} / ${max}`, title: passiveName(id), icon: passiveIcon(id), accent: '#d9c8ff',
    body: has(`passive.${id}.desc`) ? [t(`passive.${id}.desc`)] : [],
    sections: keys.length ? [{ title: t('tip.passive.now'), rows: keys.map((k) => ({ label: formatLine(k) })) }] : undefined,
  };
}
export function relicTip(id: string): TipContent {
  const def = RELICS[id];
  return {
    kicker: `${t('term.relic')}${def ? ` · ${t(`offer.rarity.${def.rarity}`)}` : ''}`, title: relicName(id), icon: relicIcon(id),
    accent: def && def.rarity >= 3 ? '#ffb648' : '#e6cf96',
    sections: def?.lines.length ? [{ title: t('tip.relic.effect'), rows: def.lines.map((k) => ({ label: formatLine(k) })) }] : undefined,
  };
}
/** ▲ / ▼ enemy tag on a card: the real damage multiplier this enemy takes from the card's elements. */
export function enemyTagTip(enemyId: string, elements: ElementId[], favoured: boolean): TipContent {
  const en = ENEMY_TYPES.find((e) => e.id === enemyId);
  const rows: TipRow[] = elements.map((e) => ({ label: elementName(e), value: `×${en?.elementMul[e] ?? 1}`, icon: elementIcon(e) }));
  return { kicker: t(`term.${favoured ? 'favoured' : 'unfavoured'}`), title: enemyName(enemyId), body: [t(`term.${favoured ? 'favoured' : 'unfavoured'}.d`)], rows };
}

let installed = false;
/** Register the `data-tip` resolvers (idempotent). */
export function installGlossary(): void {
  if (installed) return;
  installed = true;
  setTipTextRenderer((text, skip) => markTerms(text, new Set(), skip));
  registerTip('term', (id) => termTip(id));
  registerTip('stat', (key) => { const id = statTerm(key); return id ? termTip(id) : null; });
  registerTip('kind', (k) => termTip(KIND_TERM[k] ?? k));
  registerTip('input', (k) => termTip(INPUT_TERM[k] ?? k));
  registerTip('aim', (k) => termTip(AIM_TERM[k] ?? k));
  registerTip('cost', (k) => termTip(k === 'free' ? 'costFree' : k === 'perSec' ? 'costPerSec' : 'costCast'));
  registerTip('el', (e) => ({ kicker: t('tip.element'), title: elementName(e as ElementId), icon: elementIcon(e as ElementId), accent: elUi(e as ElementId), body: [t(`element.status.${e}`)] }));
  registerTip('pattern', (p) => ({ kicker: t('tip.pattern'), title: t(`pattern.${p}`), icon: patternIcon(p as PatternId, { color: '#e8dcc2' }), body: [t(`pattern.${p}.d`)] }));
  registerTip('res', (e) => ({ kicker: t('term.resonance'), title: t('env.resonance', { element: e }).split(' — ')[0], icon: elementIcon(e as ElementId), accent: elUi(e as ElementId), body: [t(`term.res.${e}`), t('term.resonance.d')] }));
  registerTip('weather', (w) => ({ kicker: t('term.weather'), title: t(`weather.${w}`), icon: weatherIcon(w, { color: '#cfe6ff' }), body: [weatherText(w).desc, t('term.weather.d')].filter(Boolean) }));
  registerTip('rarity', (r) => ({ kicker: t('term.rarity'), title: t(`offer.rarity.${r}`), body: [t('term.rarity.d')] }));
  registerTip('spell', (id) => spellTip(id));
  registerTip('passive', (arg) => { const [id, lv] = arg.split('@'); return passiveTip(id, +(lv ?? 1) || 1); });
  registerTip('relic', (id) => relicTip(id));
}
