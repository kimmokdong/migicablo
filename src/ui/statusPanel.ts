import { breakdown, damageTip, damageSources, sourceName as damageSourceName } from './damageView';
// "내 상태" panel (offer screen and pause screen): what the player owns right now, so a card can be compared before it
// is picked (layer 3 of the offer screen: the card shows what matters, tooltips the detail, this panel the comparison).
// - 나: the player's numbers from sim.playerStats() grouped 공격 / 생존 / 이동·마나 / 성장 / 특수 규칙; rows that differ
//   from the default are shown, the rest fold behind "기본값 N개 보기". Each number opens its breakdown tooltip.
// - 마법: owned spells (painted icon, level, input / aim / mana, damage with a share bar, dps · casts · kills from
//   sim.runRecord()); the tooltip adds hits, time owned, the statuses and reactions the spell caused, its live numbers.
// - 그 밖의 피해: spells no longer owned, DoTs, the world, reactions. Then passives with levels, relics.
// Without the sim queries (UI sandbox mock) it falls back to PlayerState / RunStats.
// Hovering or focusing an offer card outlines the rows that card changes (gold outline, no label: a label read as
// "this row is swapped for the card") and labels the rows it consumes ("이 카드에 쓰임").
import type { OfferCard, PlayerState, RunStats, SpellSlotView, StatRow, RunRecord, SpellRecord } from '../sim/api';
import type { ElementId } from '../data/elements';
import { passiveCap, MAX_PASSIVE_SLOTS as MAX_PASSIVES } from '../data/passives';
import { h, clear, elUi, scrollMoreButton } from './dom';
import { touchDevice } from './touch';
import { t, has, spellName, passiveName, relicName } from '../i18n/index';
import { spellIcon, passiveIcon, relicIcon } from './icons';
import { setTip, type TipContent, type TipRow } from './tooltip';
import { spellTip, passiveTip, relicTip, termTip, termStyle } from './glossary';
import { buildReactionBlock } from './reactionView';
import { nextStepText } from './growthInfo';
import { statApi, rowLabel, fmtVal, breakdownTip, markPlayerRows, sourceName } from './statView';

import { MAX_SPELL_SLOTS as MAX_SLOTS } from '../data/balance';
const fmtDmg = (n: number) => n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : Math.round(n).toLocaleString('ko-KR');
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Base spells: Lv.N / MAX; evolved / fused spells are one complete form (no levels, §9.8). */
function lvText(s: { tier: number; level: number; maxLevel: number }): string {
  if (s.tier >= 1) return t('form.complete');
  return s.level >= s.maxLevel ? 'MAX' : `Lv.${s.level}`;
}

type Group = 'attack' | 'survival' | 'move' | 'growth' | 'rules';
const GROUP_OF: Record<string, Group> = {
  damage: 'attack', cooldownReduction: 'attack', area: 'attack', duration: 'attack', projSpeed: 'attack', projectileWidth: 'attack', projectiles: 'attack',
  pierce: 'attack', chains: 'attack', critChance: 'attack', critDamage: 'attack', statusPotency: 'attack', statusDuration: 'attack',
  reactionPotency: 'attack', elemDamage: 'attack',
  maxHp: 'survival', hp: 'survival', regen: 'survival', armor: 'survival', shield: 'survival', maxShield: 'survival',
  shieldOnKill: 'survival', lifesteal: 'survival',
  moveSpeed: 'move', dashCooldown: 'move', dashCharges: 'move', maxMana: 'move', manaRegen: 'move', manaCostReduction: 'move',
  pickupRadius: 'move',
  xpGain: 'growth', luck: 'growth', offerCards: 'growth', rerolls: 'growth', banishes: 'growth',
  shards: 'growth', autoSlots: 'growth', difficultyXp: 'growth',
  rule: 'rules',
};
const GROUPS: Group[] = ['attack', 'survival', 'move', 'growth', 'rules'];
const isDefault = (r: StatRow) => !r.mods.length && Math.abs(r.value - r.base) < 1e-6;
const label = (id: string, prefix: string) => (has(`${prefix}.${id}`) ? t(`${prefix}.${id}`).replace(/!$/, '') : null);

export class StatusPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private rows = new Map<string, HTMLElement>();
  private highlighted: OfferCard | null = null;
  private sig = '';
  private showAll = false;

  constructor(private onClose: () => void) {
    this.el = h('aside', 'sp plate ornate ornate-s tip-avoid', { 'aria-label': t('panel.title') });
    const head = h('div', 'sp-head', null,
      h('span', 'sp-title gold-text', { text: t('panel.title') }),
      h('button', 'sp-x btn btn-s', { type: 'button', 'data-nav': '' }, h('span', 'key', { text: 'Tab' }), t('panel.close')));
    head.querySelector('button')!.addEventListener('click', () => this.onClose());
    this.body = h('div', 'sp-body');
    if (touchDevice) head.insertBefore(scrollMoreButton(this.body), head.lastChild);
    this.el.append(head, this.body);
  }

  /** Rebuild when the player / stats changed (cheap signature check). */
  render(p: PlayerState | null, stats: RunStats | null, force = false): void {
    if (!p) return;
    const sig = JSON.stringify([p.level, p.xp, p.hp, p.shield, p.mana, p.spells.map(s => [s.id, s.level, Math.round(s.damageDealt)]), p.passives, p.relics.length, p.rerolls, p.banishes, p.autoSlots, this.showAll]);
    if (sig === this.sig && !force) return;
    this.sig = sig;
    // keep the scroll position and the focused row across a rebuild
    const scroll = this.body.scrollTop;
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.spk;
    clear(this.body);
    this.rows.clear();
    const b = this.body;
    const api = statApi();
    const record: RunRecord | null = api?.runRecord?.() ?? null;
    const ps0 = api?.playerStats?.();
    const pstats: StatRow[] | null = ps0 ? markPlayerRows(ps0) : null;

    // ── 나 ──
    b.append(this.section(t('panel.player')));
    b.append(this.vitals(p, stats));
    if (pstats) b.append(this.playerBlock(pstats));
    else b.append(this.simpleStats(p));

    // ── 마법 ──
    const spells = p.spells.filter(s => s && s.id);
    const owned = new Set(spells.map(s => s.id));
    const recOf = new Map((record?.spells ?? []).map((r) => [r.id, r] as const));
    const total = Math.max(1, record ? record.damage : stats ? Object.values(stats.damageBySpell).reduce((a, v) => a + v, 0) : spells.reduce((a, s) => a + s.damageDealt, 0));
    const top = Math.max(1, ...spells.map(s => recOf.get(s.id)?.damage ?? s.damageDealt));
    b.append(this.section(`${t('panel.spells')}  ${spells.length}/${MAX_SLOTS}`));
    const list = h('div', 'sp-list');
    for (const s of spells) {
      const rec = recOf.get(s.id) ?? null;
      const dmg = rec?.damage ?? s.damageDealt;
      const split = stats && breakdown(stats, s.id, dmg);
      const c = elUi((s.elements[0] ?? 'fire') as ElementId);
      const cost = !(s.manaCost || s.manaPerSec) ? t('cast.free') : s.input === 'channel' ? t('cast.manaPerSec', { n: Math.round(s.manaPerSec ?? 0) }) : t('cast.mana', { n: Math.round(s.manaCost ?? 0) });
      const sub2 = rec ? `${t('panel.dps')} ${fmtDmg(rec.dps)} · 반응 ${split?.percent ?? 0}% · ${t('panel.kills')} ${rec.kills.toLocaleString('ko-KR')}` : '';
      const row = h('div', 'sp-row sp-spell', { 'data-nav': '', tabindex: '-1', style: `--c:${c}`, 'data-spk': s.id },
        h('span', 'sp-ico', { html: spellIcon(s.id) }),
        h('span', 'sp-main', null,
          h('span', 'sp-name', null, h('b', null, { text: spellName(s.id) }), h('span', 'sp-lv', { text: lvText(s) })),
          h('span', 'sp-sub', { text: [s.input ? t(`input.${s.input}`) : '', s.aim ? t(`aim.${s.aim}`) : '', cost].filter(Boolean).join(' · ') }),
          sub2 ? h('span', 'sp-sub sp-rec num', { text: sub2 }) : null,
          // a base spell at max level: the next step the data allows (진화 가능 · 융합 가능: …)
          s.tier === 0 && s.level >= s.maxLevel ? ((nx) => nx ? h('span', 'sp-sub sp-next', { text: nx }) : null)(nextStepText(s.id, statApi()?.elementPool, spells.map((o) => ({ id: o.id, level: o.level, tier: o.tier })))) : null),
        h('span', 'sp-dmg', null,
          h('b', 'num', { text: fmtDmg(dmg) }),
          h('span', 'sp-pct num', { text: `${Math.round(dmg / total * 100)}%` }),
          h('i', 'sp-bar', null, h('i', null, { style: `width:${dmg / top * 100}%;background:linear-gradient(90deg,var(--c) ${100 - (split?.percent ?? 0)}%,#ffbd62 0)` }))),
        h('span', 'sp-flag'));
      setTip(row, () => this.spellRowTip(s, rec, total, stats));
      this.rows.set(s.id, row);
      list.append(row);
    }
    if (!spells.length) list.append(h('div', 'sp-none', { text: t('panel.none') }));
    b.append(list);

    // ── 그 밖의 피해: spells no longer owned, DoTs, world, reactions ──
    const past: Array<{ id: string; damage: number; spell: boolean }> = stats ? damageSources(stats).filter(([id]) => !owned.has(id)).map(([id,damage])=>({ id, damage, spell:id !== 'world' })) : [];
    past.sort((a, z) => z.damage - a.damage);
    if (past.length) {
      const pl = h('div', 'sp-past');
      pl.append(h('span', 'sp-past-l', { text: t('panel.otherDmg') }));
      for (const o of past.slice(0, 7)) {
        const name = damageSourceName(o.id);
        const it = h('span', 'sp-past-i', o.spell ? { 'data-tip': `spell:${o.id}` } : null,
          o.spell ? h('span', 'sp-past-ico', { html: spellIcon(o.id) }) : null, `${name} ${fmtDmg(o.damage)} (${Math.round(o.damage / total * 100)}%)`);
        pl.append(it);
      }
      b.append(pl);
    }

    // ── 가능한 반응: every reaction the build can make, with this run's count (never-triggered ones marked) ──
    b.append(this.section(t('react.build')));
    b.append(buildReactionBlock(spells.map((s) => ({ id: s.id, level: s.level })), stats?.reactionCounts));

    // ── 각인 ──
    b.append(this.section(`${t('panel.passives')}  ${p.passives.length}/${MAX_PASSIVES}`));
    const pg = h('div', 'sp-list');
    for (const ps of p.passives) {
      const max = passiveCap(ps.id, statApi()?.config?.difficulty ?? 1);
      const pips = h('span', 'pips');
      for (let i = 0; i < max; i++) pips.append(h('i', i < ps.level ? 'pip on' : 'pip'));
      const row = h('div', 'sp-row sp-passive', { 'data-nav': '', tabindex: '-1', 'data-spk': ps.id },
        h('span', 'sp-ico small', { html: passiveIcon(ps.id) }), h('span', 'sp-name', null, h('b', null, { text: passiveName(ps.id) })), pips, h('span', 'sp-flag'));
      setTip(row, () => passiveTip(ps.id, ps.level));
      this.rows.set(ps.id, row);
      pg.append(row);
    }
    if (!p.passives.length) pg.append(h('div', 'sp-none', { text: t('panel.none') }));
    b.append(pg);

    // ── 유물 ──
    b.append(this.section(t('panel.relics')));
    const rl = h('div', 'sp-relics');
    for (const r of p.relics) {
      const it = h('span', 'sp-relic', { 'data-nav': '', tabindex: '-1', 'data-spk': `relic:${r.id}` }, h('span', 'sp-ico small', { html: relicIcon(r.id) }), relicName(r.id));
      setTip(it, () => relicTip(r.id));
      rl.append(it);
    }
    if (!p.relics.length) rl.append(h('div', 'sp-none', { text: t('panel.none') }));
    b.append(rl);
    if (this.highlighted) this.highlight(this.highlighted);
    this.body.scrollTop = scroll;
    if (focusKey) this.body.querySelector<HTMLElement>(`[data-spk="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  /** One line of vitals: level (xp), HP (+shield), mana, kills, time. */
  private vitals(p: PlayerState, stats: RunStats | null): HTMLElement {
    const v = (lab: string, val: string, term?: string) => {
      const c = h('span', 'sp-vital', null, h('span', 'sp-vital-l', { text: lab }), h('b', 'num', { text: val }));
      if (term) setTip(c, () => termTip(term));
      return c;
    };
    return h('div', 'sp-vitals', null,
      v('Lv', `${p.level}`),
      v(t('panel.hp'), `${Math.ceil(p.hp)}/${Math.ceil(p.maxHp)}${p.shield > 0 ? `+${Math.ceil(p.shield)}` : ''}`, p.shield > 0 ? 'shield' : undefined),
      v(t('panel.mana'), `${Math.floor(p.mana ?? 0)}/${Math.floor(p.maxMana ?? 0)}`, 'mana'),
      stats ? v(t('panel.kills'), stats.kills.toLocaleString('ko-KR')) : null,
      stats ? v(t('panel.time'), fmtTime(stats.time)) : null);
  }

  /** Modified player stats as a compact two-column list, the special rules as sentences (what the rule does and where it
   *  comes from), and ONE toggle that shows every stat by group. */
  private playerBlock(rows: StatRow[]): HTMLElement {
    const wrap = h('div', 'sp-groups');
    const isRule = (r: StatRow) => r.key.startsWith('rule.');
    const stats = rows.filter((r) => !isRule(r) && r.key !== 'hp');
    const rules = rows.filter((r) => isRule(r) && r.value > 0);
    const modified = stats.filter((r) => r.mods.length > 0 || Math.abs(r.value - r.base) > 1e-6);
    if (this.showAll) {
      for (const g of GROUPS) {
        const gr = stats.filter((r) => (GROUP_OF[r.key.split('.')[0]] ?? 'rules') === g);
        if (!gr.length) continue;
        const grid = h('div', 'sp-stats');
        for (const r of gr) grid.append(this.statCell(r));
        wrap.append(h('div', 'sp-grp', null, h('div', 'sp-grp-t', { text: t(`panel.grp.${g}`) }), grid));
      }
    } else if (modified.length) {
      const grid = h('div', 'sp-stats');
      for (const r of modified) grid.append(this.statCell(r));
      wrap.append(grid);
    } else wrap.append(h('div', 'sp-none', { text: t('panel.noMods') }));
    if (rules.length) {
      const rl = h('div', 'sp-rules');
      for (const r of rules) {
        const flag = r.key.slice(5);
        const src = r.mods.map((m) => sourceName(m)).join(' · ');
        const it = h('div', 'sp-rule', { tabindex: '-1', 'data-nav': '', 'data-spk': `stat:${r.key}` },
          h('i'), h('span', 'sp-rule-t', { text: has(`rule.${flag}`) ? t(`rule.${flag}`) : t('statRow.rule') }), src ? h('span', 'sp-rule-s', { text: src }) : null);
        setTip(it, () => breakdownTip(r, { kicker: t('panel.grp.rules') }));
        rl.append(it);
      }
      wrap.append(rl);
    }
    const tg = h('button', 'sp-more', { type: 'button', 'data-nav': '', 'data-spk': 'showAll', text: this.showAll ? t('panel.hideAll') : t('panel.showAll', { n: stats.length }) });
    tg.addEventListener('click', () => { this.showAll = !this.showAll; this.sig = ''; this.rerender?.(); });
    wrap.append(tg);
    return wrap;
  }
  /** Set by the owner: rebuild now with the last player / stats (used by the fold toggles). */
  rerender: (() => void) | null = null;

  private statCell(r: StatRow): HTMLElement {
    const l = rowLabel(r).text;
    const value = fmtVal(r, r.value);
    const c = h('div', `sp-stat${r.mods.length ? ' modded' : ''}${isDefault(r) ? ' dflt' : ''}`, { tabindex: '-1', 'data-nav': '', 'data-spk': `stat:${r.key}` },
      h('span', 'sp-stat-l', { text: l }), h('span', 'sp-stat-v num', { text: value }));
    setTip(c, () => breakdownTip(r, { kicker: t('panel.player') }));
    return c;
  }
  private simpleStats(p: PlayerState): HTMLElement {
    const grid = h('div', 'sp-stats');
    const cell = (lab: string, value: string, term?: string) => {
      const c = h('div', 'sp-stat', null, h('span', 'sp-stat-l', { text: lab }), h('span', 'sp-stat-v num', { text: value }));
      if (term) setTip(c, () => termTip(term));
      grid.append(c);
    };
    cell(t('panel.hp'), `${Math.ceil(p.hp)} / ${Math.ceil(p.maxHp)}${p.shield > 0 ? `  +${Math.ceil(p.shield)}` : ''}`, p.shield > 0 ? 'shield' : undefined);
    cell(t('panel.mana'), `${Math.floor(p.mana ?? 0)} / ${Math.floor(p.maxMana ?? 0)}`, 'mana');
    cell(t('panel.manaRegen'), `${Math.round((p.manaRegen ?? 0) * 10) / 10}/초`, 'mana');
    cell(t('panel.autoSlots'), `${p.autoSlots ?? 0}`, 'autoSlot');
    cell(t('panel.rerolls'), `${p.rerolls}`, 'reroll');
    cell(t('panel.banishes'), `${p.banishes}`, 'banish');
    return grid;
  }

  /** Spell row tooltip: the spell (description, cast, live numbers) + this run's record. */
  private spellRowTip(s: SpellSlotView, rec: SpellRecord | null, total: number, stats: RunStats | null): TipContent {
    const base = spellTip(s.id, s, total);
    if (!rec) return base;
    const recRows: TipRow[] = [
      { label: t('tip.spell.damage'), value: fmtDmg(rec.damage), note: t('tip.spell.share', { n: Math.round(rec.damage / total * 100) }), cls: 'hi' },
      { label: t('panel.dps'), value: fmtDmg(rec.dps) },
      { label: t('panel.casts'), value: rec.casts.toLocaleString('ko-KR') },
      { label: t('panel.hits'), value: rec.hits.toLocaleString('ko-KR') },
      { label: t('panel.kills'), value: rec.kills.toLocaleString('ko-KR') },
      { label: t('panel.ownedFor'), value: fmtTime(rec.ownedFor) },
    ];
    const st = Object.entries(rec.statuses).filter(([, n]) => n > 0).sort((a, z) => z[1] - a[1]);
    const re = Object.entries(rec.reactions).filter(([, n]) => n > 0).sort((a, z) => z[1] - a[1]);
    const sections = [...(base.sections ?? []), { title: t('panel.dmgTotal'), rows: recRows }];
    if (st.length) sections.push({ title: t('panel.statuses'), rows: st.map(([id, n]) => ({ label: label(id, 'status') ?? label(id, 'term') ?? id, value: n.toLocaleString('ko-KR'), icon: termStyle(id).icon })) });
    const detail = stats && damageTip(stats, s.id, breakdown(stats,s.id));
    if (detail?.sections?.length) sections.push(...detail.sections);
    else if (re.length) sections.push({ title: t('panel.reactions'), rows: re.map(([id, n]) => ({ label: label(id, 'reaction') ?? id, value: n.toLocaleString('ko-KR') })) });
    // the record replaces the slot view's single damage row
    return { ...base, rows: (base.rows ?? []).filter((r) => r.label !== t('tip.spell.damage')), sections };
  }

  private section(title: string): HTMLElement { return h('div', 'sp-sec', null, h('i'), h('span', null, { text: title })); }

  /** Mark the rows a card changes (same id, or owned spells a passive / relic changes) or consumes. */
  highlight(card: OfferCard | null): void {
    this.highlighted = card;
    for (const r of this.rows.values()) { r.classList.remove('hl-change', 'hl-consume'); const f = r.querySelector('.sp-flag'); if (f) f.textContent = ''; }
    if (!card) return;
    const mark = (id: string, cls: string, lab = '') => {
      const r = this.rows.get(id); if (!r) return;
      r.classList.add(cls); const f = r.querySelector('.sp-flag'); if (f) f.textContent = lab;
    };
    for (const id of card.consumes ?? []) mark(id, 'hl-consume', t('panel.consumes'));
    if (card.kind === 'spellLevel' || card.kind === 'passiveLevel') mark(card.id, 'hl-change');
    if (card.kind === 'newPassive' || card.kind === 'passiveLevel' || card.kind === 'relic' || card.kind === 'special') {
      for (const a of statApi()?.previewCard?.(card.key)?.affected ?? []) mark(a.id, 'hl-change');
    }
  }

  /** First focusable row (keyboard entry point). */
  firstRow(): HTMLElement | null { return this.body.querySelector<HTMLElement>('[data-nav]'); }
}
