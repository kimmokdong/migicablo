import { touchDevice } from './touch';
import { chainMasteryBonus, launchUnit, SPREAD_EFFECTS, spellTraits, spellTraitLabel, shotCount, jumps, pierces } from '../data/spellTraits';
import { PARAM_SCALING } from '../data/spells/scaling';
// Offer screen: renders Offer/OfferCard (sim contract) as ornate cards. Information only — never a recommendation.
// Keys: 1–9 / 0 choose · Z reroll · X banish mode (then 1–4 / click) · C skip · Esc cancels banish mode / closes the panel ·
// Tab opens / closes the 내 상태 panel · F steps through the glossary terms and chips of the focused card (tooltips).
import './offer.css';
import { offerGuide } from './journey';
import type { Offer, OfferCard, PlayerState, RunStats } from '../sim/api';
import type { ElementId } from '../data/elements';
import { memoryRecipe } from '../data/inheritance';
import { SPELLS, CAST_PROFILES } from '../data/spells/index';
import { passiveCap } from '../data/passives';
import { h, frag, elUi, clear } from './dom';
import { t, formatLine, splitStatLine, spellName, passiveName, relicName, anyName, elementName, has } from '../i18n/index';
import { spellIcon, passiveIcon, relicIcon, uiIcon, poiIcon, elementIcon, patternIcon, spellPatternId, weatherIcon } from './icons';
import type { UiHooks } from './types';
import { installGlossary, markTerms, statTerm, enemyTagTip } from './glossary';
import { setTip, tooltip, type TipContent } from './tooltip';
import { TouchOffer } from './touchOffer';
import { StatusPanel } from './statusPanel';
import { markPlayerRows, statApi, changedRows, headlineRows, rowLabel, fmtVal, breakdownTip, diffListTip, levelTableTip, rowDir, betterFirst, lowerIsBetter } from './statView';
import type { CardPreview, StatRow, SpellStats } from '../sim/api';
import { isCompleteForm, fusionPartners, nextStepText } from './growthInfo';
import { installReactionTips, ownedSpells, reactionRow, newReactions, newReactionBadge, spellReactionTip, lawReactionRows } from './reactionView';
import { WORLD_LAWS, type WorldLawId } from '../data/worldLaws';

/** Glossary term behind a stat-row key (the label on the card face gets that term's tooltip). */
const ROW_TERM: Record<string, string> = {
  cooldown: 'cooldown', manaCost: 'mana', manaPerSec: 'costPerSec', manaToStart: 'mana', pierce: 'pierce', chains: 'chain',
  aoe: 'area', radius: 'area', life: 'duration', dur: 'duration', burn: 'burn', area: 'area', duration: 'duration',
  projectiles: 'projectile', critChance: 'crit', critDamage: 'crit', armor: 'armor', lifesteal: 'lifesteal', luck: 'luck',
  shieldOnKill: 'shieldOnKill', maxMana: 'mana', manaRegen: 'mana', manaCostReduction: 'mana', statusPotency: 'statusPotency',
  statusDuration: 'statusDuration', reactionPotency: 'reaction', offerCards: 'offerCards', rerolls: 'reroll', banishes: 'banish',
  autoSlots: 'autoSlot', shield: 'shield', maxShield: 'shield', dpsSustained: 'dpsSustained',
};
const FACE_ROWS = 4;                    // visible stat rows on a card face; the rest go to the "+N 더" tooltip
type Diff = { row: StatRow; before: StatRow | null };
/** Status params that are a length in seconds (the control forms' headline: "정지 2.5초", "공포 1.5초"). */
const CONTROL_SECONDS = new Set(['stasis', 'fear', 'root', 'blind', 'freeze']);
/** ▲ / ▼ after a changed number (shape as well as colour); marks the host up / down for the colour. */
function dirMark(host: HTMLElement, dir: number): HTMLElement {
  if (dir) host.classList.add(dir > 0 ? 'up' : 'down');
  return h('span', 'sv-dir', { text: dir > 0 ? '▲' : dir < 0 ? '▼' : '', 'aria-label': dir ? t(dir > 0 ? 'card.dir.up' : 'card.dir.down') : '' });
}

const REASON_ICON: Record<Offer['reason'], () => string> = {
  levelUp: () => uiIcon('xp'),
  chest: () => poiIcon('chest'),
  altar: () => poiIcon('altar'),
  crucible: () => poiIcon('crucible'),
  seal: () => poiIcon('seal'),
  cursedAltar: () => poiIcon('cursedAltar'),
};
const SPELL_KINDS = new Set(['newSpell', 'spellLevel', 'evolve', 'fuse', 'legendary', 'replaceSpell']);

const LOCKOUT_MS = 750;

export class OfferView {
  private touch?: TouchOffer;
  readonly el: HTMLElement;
  private head: HTMLElement;
  private cardsEl: HTMLElement;
  private actions: HTMLElement;
  private btnReroll!: HTMLButtonElement; private btnBanish!: HTMLButtonElement; private btnSkip!: HTMLButtonElement;
  private offer: Offer | null = null;
  private sig = '';
  private banishMode = false;
  private resolving = false;
  private cardEls: HTMLButtonElement[] = [];
  private player: PlayerState | null = null;
  private firstShowOfId = -1;
  private openedAt = 0;
  private stats: RunStats | null = null;
  private panel: StatusPanel;
  private panelOpen = false;
  private btnPanel!: HTMLButtonElement;
  private inspecting = false;          // F-key term inspection: a click / A on a focused term must not pick the card
  private lastCard: HTMLElement | null = null;
  /** Input lock-out after the screen opens. With manual casting the player is clicking and pressing Q/E/R/S when the
   *  level-up interrupts the fight, so every way of choosing (keys, card click, reroll / banish / skip buttons) waits. */
  private get locked(): boolean { return performance.now() - this.openedAt < LOCKOUT_MS; }

  constructor(private hooks: UiHooks, private sound: (cue: string) => void) {
    this.el = h('div', 'offer');
    this.el.append(h('div', 'o-back'));
    this.head = h('div', 'o-head');
    this.cardsEl = h('div', 'o-cards');
    this.cardsEl.addEventListener('wheel', e => {
      const list = this.cardsEl;
      if (!list.classList.contains('many') || !e.deltaY || e.deltaX || e.shiftKey || e.ctrlKey) return;
      if (list.scrollHeight > list.clientHeight + 1) return;
      e.preventDefault();
      list.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 24 : 1);
    }, { passive: false });
    this.actions = h('div', 'o-actions');
    this.el.append(this.head, this.cardsEl, this.actions);
    installGlossary();
    installReactionTips();
    this.panel = new StatusPanel(() => this.togglePanel(false));
    this.panel.rerender = () => this.panel.render(this.player, this.stats, true);
    this.el.append(this.panel.el);
    if (touchDevice) this.touch = new TouchOffer(this.el, this.cardsEl);
    this.el.style.setProperty('--banish-icon', `url("data:image/svg+xml,${encodeURIComponent(uiIcon('banish', { color: '#ff6d8a', accent: '#ff2f6d' }))}")`);
  }

  get isOpen(): boolean { return !!this.offer; }

  /** Show / refresh / hide. Call every frame with sim.pendingOffer (cheap when unchanged). */
  sync(offer: Offer | null, player: PlayerState | null, stats: RunStats | null = null, teach = false): void {
    this.player = player;
    this.stats = stats;
    if (offer && this.panelOpen) this.panel.render(player, stats);
    if (!offer) { if (this.offer) this.hide(); return; }
    const sig = `${offer.id}:${offer.cards.map(c => c.key).join(',')}:${player?.rerolls}:${player?.banishes}`;
    if (sig === this.sig) return;
    const sameOffer = this.offer?.id === offer.id;
    this.sig = sig;
    this.offer = offer;
    this.resolving = false;
    this.render(offer, sameOffer, teach);
  }

  hide(): void {
    this.touch?.reset();
    this.offer = null; this.sig = ''; this.banishMode = false; this.resolving = false; this.inspecting = false;
    this.el.classList.remove('on', 'banishing', 'legend', 'cursed');
    tooltip()?.hide();
    this.panel.highlight(null);
    this.lastCard = null;
    clear(this.cardsEl);
    this.cardEls = [];
  }

  private render(offer: Offer, refresh: boolean, teach = false): void {
    this.touch?.reset(offer.cards.length);
    const el = this.el;
    el.classList.add('on');
    el.classList.toggle('cursed', offer.reason === 'cursedAltar');
    const hasLegend = offer.cards.some(c => c.kind === 'legendary');
    el.classList.toggle('legend', hasLegend);
    if (!refresh) { this.sound(hasLegend ? 'offer-legendary' : 'offer-open'); this.openedAt = performance.now(); }
    this.banishMode = false;
    el.classList.remove('banishing');
    // header
    clear(this.head);
    const em = h('div', 'o-emblem');
    em.append(h('i', 'e-edge'), h('i', 'e-face'), h('div', 'e-icon', { html: REASON_ICON[offer.reason]() }));
    const title = hasLegend && offer.reason === 'levelUp' ? t('offer.legendaryReveal') : t(`offer.title.${offer.reason}`);
    const altarEl = offer.cards.find(c => c.elements.length)?.elements[0];
    const many = offer.cards.length > 4;
    const guide = teach && !refresh && this.player ? offerGuide(offer, this.player) : undefined;
    const sub = guide ? '✦  ' + guide.text : many && touchDevice ? `총 ${offer.cards.length}장 · 옆으로 밀어 보기`
      : many ? t(offer.cards.length === 10 ? 'offer.browseTen' : 'offer.browse', { n: offer.cards.length }) : t(`offer.sub.${offer.reason}`, { n: this.player?.level ?? 1, element: altarEl ?? 'fire' });
    this.head.classList.toggle('guided-offer', !!guide);
    this.head.append(em, h('div', 'o-title gold-text', { text: title }), h('div', 'o-sub', { text: sub }));
    this.head.dataset.sub = sub;
    if (refresh) this.head.style.animation = 'none';
    else this.head.style.animation = '';
    // cards
    clear(this.cardsEl);
    this.cardsEl.classList.remove('resolving');
    this.cardsEl.classList.toggle('four', offer.cards.length >= 4);
    this.cardsEl.classList.toggle('many', many);
    this.cardsEl.scrollLeft = this.cardsEl.scrollTop = 0;
    this.cardEls = [];
    const firstTime = this.firstShowOfId !== offer.id;
    this.firstShowOfId = offer.id;
    const baseDelay = refresh && !firstTime ? 0 : 160;
    const stagger = refresh && !firstTime ? 60 : 110;
    let legendIdx = -1;
    offer.cards.forEach((c, i) => {
      let delay = baseDelay + i * stagger;
      if (c.kind === 'legendary') { legendIdx = i; delay = baseDelay + offer.cards.length * stagger + 450; }
      const card = this.buildCard(c, i, delay);
      if (guide?.key === c.key) card.classList.add('guided-card');
      this.cardsEl.append(card);
      this.cardEls.push(card);
    });
    if (legendIdx >= 0 && !refresh && !touchDevice) {
      const col = h('div', 'o-lightcol');
      col.style.animationDelay = `${baseDelay + offer.cards.length * stagger + 250}ms`;
      requestAnimationFrame(() => {
        const ce = this.cardEls[legendIdx];
        if (ce) col.style.left = `${ce.offsetLeft + ce.offsetWidth / 2 - col.offsetWidth / 2}px`;
      });
      this.cardsEl.append(col);
    }
    // actions
    clear(this.actions);
    const p = this.player;
    const mkBtn = (key: string, label: string, count: number | null, sub: string | null, on: () => void, enabled: boolean): HTMLButtonElement => {
      const b = h('button', 'btn btn-s', { 'data-nav': true, type: 'button' }) as HTMLButtonElement;
      b.append(h('span', 'key', { text: key }), h('span', null, { text: label }));
      if (count !== null) b.append(h('span', 'btn-count num', { text: `×${count}` }));
      if (sub) b.append(h('span', 'sub', { text: sub }));
      b.disabled = !enabled;
      b.addEventListener('click', () => { if (!this.locked) on(); });
      b.addEventListener('mouseenter', () => this.sound('hover'));
      if (offer.reason !== 'seal') this.actions.append(b);
      return b;
    };
    this.btnReroll = mkBtn('Z', t('offer.reroll'), p?.rerolls ?? 0, null, () => this.reroll(), offer.canReroll && (p?.rerolls ?? 0) > 0);
    this.btnBanish = mkBtn('X', t('offer.banish'), p?.banishes ?? 0, null, () => this.toggleBanish(), offer.canBanish && (p?.banishes ?? 0) > 0 && offer.cards.length > 1);
    const crucible = offer.reason === 'crucible';
    this.btnSkip = mkBtn('C', t(crucible ? 'offer.cancel' : 'offer.skip'), null, t(crucible ? 'offer.cancelHint' : 'offer.skipHint'), () => this.skip(), offer.canSkip);
    this.btnReroll.dataset.tip = 'term:reroll'; this.btnBanish.dataset.tip = 'term:banish';
    if (!crucible) this.btnSkip.dataset.tip = 'term:skip';
    // 내 상태 panel toggle (works during the input lock-out: it changes nothing in the run)
    this.btnPanel = h('button', `btn btn-s o-panel-btn${this.panelOpen ? ' active' : ''}`, { 'data-nav': true, type: 'button' }) as HTMLButtonElement;
    this.btnPanel.append(h('span', 'key', { text: 'Tab' }), h('span', null, { text: t('panel.key') }));
    this.btnPanel.addEventListener('click', () => this.togglePanel());
    this.actions.append(this.btnPanel, touchDevice
      ? h('span', 'touch-tip', null, '탭하여 선택 · 꾹 눌러 상세 보기')
      : h('span', 'o-hint', null, h('span', 'key', { text: 'F' }), t('tip.keys', { key: '' }).trim()));
    this.el.classList.toggle('sp-open', this.panelOpen);
    this.panel.el.classList.toggle('open', this.panelOpen);
    if (this.panelOpen) this.panel.render(p, this.stats, true);
    this.touch?.fit();
    // autofocus the first card (keyboard / gamepad)
    this.cardEls[0]?.setAttribute('data-autofocus', '');
  }

  private buildCard(c: OfferCard, index: number, delay: number): HTMLButtonElement {
    const isSpell = SPELL_KINDS.has(c.kind);
    const els = c.elements as ElementId[];
    const card = h('button', `card ornate ornate-s${c.rarity >= 3 ? ' ornate-hi' : ''} r${c.rarity} k-${c.kind}`, { 'data-nav': true, type: 'button', 'data-key': c.key }) as HTMLButtonElement;
    card.style.setProperty('--delay', `${delay}ms`);
    if (els[0]) card.style.setProperty('--c', elUi(els[0]));
    if (els[1]) card.style.setProperty('--c2', elUi(els[1]));
    else if (c.kind === 'relic') card.style.setProperty('--c', c.rarity >= 3 ? '#ffb648' : '#e6cf96');
    else if (c.kind === 'newPassive' || c.kind === 'passiveLevel') card.style.setProperty('--c', '#d9c8ff');
    else if (c.kind === 'special') card.style.setProperty('--c', '#bfe8ff');
    // c-art = the painted filigree border (card_frame.png) cut into fixed-scale pieces (corners, top / bottom ornaments,
    // side jewels) joined by CSS hairlines, so the ornaments never stretch at the 3- or 4-card width
    const art = h('i', 'c-art');
    for (const k of ['tl', 'tr', 'bl', 'br', 'tc', 'bc', 'ml', 'mr', 'lt1', 'lt2', 'lb1', 'lb2', 'll1', 'll2', 'lr1', 'lr2']) art.append(h('i', k));
    card.append(h('i', 'c-bg'), h('i', 'c-frame'), art);
    card.append(h('span', 'key', { text: String((index + 1) % 10) }));
    card.addEventListener('focus', () => {
      if (card.matches(':focus-visible') && this.cardsEl.classList.contains('many')) {
        card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    const seen = new Set<string>();     // glossary terms already marked on this card (each once)
    const pv: CardPreview | null = statApi()?.previewCard?.(c.key) ?? null;
    const tipEl = <T extends HTMLElement>(el: T, spec: string): T => { el.dataset.tip = spec; el.tabIndex = -1; return el; };
    // evolve / fuse / legendary = the run's power spike into a complete form (no levels, §9.8): an event, not a level-up
    const isEvent = c.kind === 'evolve' || c.kind === 'fuse' || c.kind === 'legendary';
    const isFuse = c.kind === 'fuse' || c.kind === 'legendary';
    const kind = h('div', 'c-kind', null, tipEl(h('span', 'c-kind-t', { text: t(`offer.kind.${c.kind}`) }), `kind:${c.kind}`));
    card.append(kind);
    // fusion and evolution must never be mistaken for each other: the header says in words what happens to the spells
    // (two become one / this one is completed), each kind in its own colour
    if (isEvent) card.append(h('div', 'c-kind-sub', { text: t(isFuse ? 'offer.kindSub.fuse' : 'offer.kindSub.evolve') }));
    const complete = isSpell && isCompleteForm(c.id);
    if (isEvent) card.classList.add('c-event');
    if (c.kind === 'relic') kind.append(h('span', 'c-rarity', null, tipEl(h('span', null, { text: t(`offer.rarity.${c.rarity}`) }), `rarity:${c.rarity}`)));

    // medallion
    const medal = h('div', 'c-medal');
    medal.append(h('i', 'm-glow'), h('i', 'm-rays'), h('i', 'm-edge'), h('i', 'm-face'), h('i', 'm-inner'));
    medal.append(h('div', 'm-icon', { html: this.iconFor(c) }), h('i', 'm-frame'));
    if ((c.kind === 'fuse' || c.kind === 'legendary') && c.consumes && c.consumes.length >= 2) {
      medal.append(h('div', 'm-src a', { html: spellIcon(c.consumes[0]) }), h('div', 'm-src b', { html: spellIcon(c.consumes[1]) }), h('i', 'm-burst'));
      card.classList.add('animate');
    } else if (c.kind === 'evolve' && c.consumes?.[0]) {
      medal.append(h('div', 'm-src a', { html: spellIcon(c.consumes[0]) }), h('i', 'm-burst'));
      card.classList.add('animate');
    } else if (c.kind === 'replaceSpell' && c.consumes?.[0]) {
      // altar replace (sim M2): the owned spell that is given up drops out of the medal, then stays as a struck-out
      // badge at the medal's lower left so the card always says WHICH spell leaves
      const old = c.consumes[0];
      medal.append(h('div', 'm-src a', { html: spellIcon(old) }), h('i', 'm-burst'),
        h('div', 'm-old', { title: spellName(old), style: `--oc:${elUi((SPELLS[old]?.elements[0] ?? 'fire') as ElementId)}` },
          h('span', 'm-old-ico', { html: spellIcon(old) }), h('i', 'm-old-x')));
      card.classList.add('animate');
    }
    const name = h('div', 'c-name', { text: this.nameFor(c) });
    const chips = h('div', 'c-els');
    // a world law is not a spell of that element (the element is the card's colour only): no element chip
    if (c.kind === 'worldLaw') chips.append(tipEl(h('span', 'law-indep', { text: t('law.indep') }), 'term:worldLaw'));
    for (const e of c.kind === 'worldLaw' ? [] : els) {
      const chip = tipEl(h('span', 'el-chip', null, frag(elementIcon(e)), elementName(e)), `el:${e}`);
      // spell cards: the chip explains the element AND lists this spell's reactions (owned partners first)
      if (isSpell && SPELLS[c.id]) setTip(chip, () => spellReactionTip(c.id, c.toLevel || 1, ownedSpells(this.player, [c.id, ...(c.consumes ?? [])]), e));
      chip.style.setProperty('--c', elUi(e));
      chips.append(chip);
    }
    if (touchDevice && !isEvent) card.append(h('div', 'touch-card-head', null, medal, name, chips));
    else card.append(medal, name, chips);
    // how the spell is cast (casting model v2): input model · aim · cost at the level this card gives
    if (SPELL_KINDS.has(c.kind)) {
      const prof = CAST_PROFILES[c.id];
      if (prof) {
        const li = Math.max(0, (c.toLevel || 1) - 1);
        // the effective cost after mana-cost reductions when the sim can say it, else the table value
        const liveMana = pv?.spell?.after.rows.find((r) => r.key === (prof.input === 'channel' ? 'manaPerSec' : 'manaCost'));
        const mana = Math.round(liveMana ? liveMana.value : prof.mana[Math.min(li, prof.mana.length - 1)] ?? 0);
        // combat v3: every spell costs mana (rapid ones a little per cast); 'free' only if the data says 0
        const cost = mana <= 0 ? t('cast.free')
          : prof.input === 'channel' ? t('cast.manaPerSec', { n: mana }) : t('cast.mana', { n: mana });
        // evolve (sim M2): an evolution keeps its cell — say so; a tag that differs from the consumed spell is marked
        const from = c.kind === 'evolve' && c.consumes?.[0] ? CAST_PROFILES[c.consumes[0]] : undefined;
        const inCh = !!from && from.input !== prof.input, aimCh = !!from && from.aim !== prof.aim;
        const chg = t('cast.changed');
        card.append(h('div', 'c-cast', null,
          tipEl(h('span', `c-cast-type in-${prof.input}${inCh ? ' changed' : ''}`, { text: t(`input.${prof.input}`), 'aria-label': inCh ? chg : undefined }), `input:${prof.input}`),
          tipEl(h('span', `c-cast-aim${aimCh ? ' changed' : ''}`, { text: t(`aim.${prof.aim}`), 'aria-label': aimCh ? chg : undefined }), `aim:${prof.aim}`),
          tipEl(h('span', mana <= 0 ? 'c-cast-free' : 'c-cast-mana', { text: cost }), `cost:${mana <= 0 ? 'free' : prof.input === 'channel' ? 'perSec' : 'cast'}`),
          from && !inCh && !aimCh ? tipEl(h('span', 'c-cast-same', { text: t('cast.sameCell') }), 'term:sameCell') : null));
      }
    }

    // level row
    const lvRow = h('div', 'c-lv');
    const max = this.maxLevelFor(c);
    if (isEvent || complete) {
      // one complete form: "<the spell it replaces> → 완성형" (evolve), "→ 완성형" (fuse); no level, no pips, no table
      lvRow.classList.add('form');
      // the recipe stays on the face: fusion = [A] + [B] → 완성형 (both spent), evolution = [A] → 완성형 (same slot)
      const src = (id: string, lv?: number) => tipEl(h('span', 'rc-src', { style: `--sc:${elUi((SPELLS[id]?.elements[0] ?? 'fire') as ElementId)}` },
        h('span', 'rc-ico', { html: spellIcon(id) }), h('span', 'rc-n', { text: lv ? `${spellName(id)} Lv.${lv}` : spellName(id) })), `spell:${id}`);
      if (isFuse && c.consumes && c.consumes.length >= 2) {
        lvRow.classList.add('recipe', 'rc-fuse');
        lvRow.append(src(c.consumes[0]), h('span', 'rc-plus', { text: '+' }), src(c.consumes[1]), h('span', 'arrow', { text: '→' }));
      } else if (c.kind === 'evolve' && c.consumes?.[0]) {
        lvRow.classList.add('recipe', 'rc-evolve');
        lvRow.append(src(c.consumes[0], c.fromLevel), h('span', 'arrow', { text: '→' }));
      } else if (c.kind === 'newSpell') lvRow.append(h('span', 'new', { text: t('offer.new') }));
      lvRow.append(tipEl(h('span', 'complete', { text: t('form.complete') }), 'term:completeForm'));
    } else if (c.kind === 'newSpell' || c.kind === 'newPassive' || c.kind === 'replaceSpell') {
      lvRow.append(h('span', 'new', { text: c.kind === 'newSpell' || c.kind === 'newPassive' ? t('offer.new') : `Lv.${c.toLevel}` }));
    } else if (c.kind === 'spellLevel' || c.kind === 'passiveLevel') {
      lvRow.classList.add('up');
      lvRow.append(h('span', 'from num', { text: `Lv.${c.fromLevel}` }), h('span', 'arrow', { text: '→' }), h('span', 'to num', { text: c.toLevel >= max ? 'MAX' : `Lv.${c.toLevel}` }));
    }
    if (max > 0 && c.kind !== 'relic' && c.kind !== 'special' && !isEvent && !complete) {
      const pips = h('div', 'pips');
      for (let i = 0; i < max; i++) pips.append(h('i', i < c.fromLevel && c.kind !== 'evolve' ? 'pip on' : i < c.toLevel ? 'pip next' : 'pip'));
      lvRow.append(pips);
    }
    const goal = memoryRecipe(statApi()?.config?.memoryGoal);
    if (goal && (c.kind === 'newSpell' || c.kind === 'spellLevel') && SPELLS[c.id]?.tier === 0
        && (c.elements[0] === goal.a || c.elements[0] === goal.b)) {
      lvRow.append(h('span','new',{text:'✦',title:'기억 계승 · 연구 재료','aria-label':'연구 재료'}));
    }
    const tab = SPELL_KINDS.has(c.kind) ? statApi()?.spellLevelTable?.(c.id) ?? null : null;
    if (tab && tab.levels.length > 1 && !complete) {
      lvRow.classList.add('has-table');
      lvRow.tabIndex = -1;
      lvRow.setAttribute('aria-label', t('stat.lvHint'));
      setTip(lvRow, () => levelTableTip(tab, `${this.nameFor(c)} · ${t('stat.lvHint')}`, c.toLevel || 1));
    }
    // "새 반응": this pick lets the build make a reaction it cannot make now
    if (isSpell && SPELLS[c.id]) {
      const fresh = newReactions(c.id, c.toLevel || 1, ownedSpells(this.player), c.consumes ?? []);
      if (fresh.length) lvRow.append(newReactionBadge(fresh));
    }
    if (c.kind !== 'worldLaw') card.append(lvRow);
    card.append(h('div', 'divider'));

    // change lines
    const ul = h('ul', 'c-lines');
    let giveUp: HTMLElement | null = null;
    let lead = false;
    // with a sim preview the stat lines come from the real before → after rows (statBlock); the card's own stat lines
    // are only the fallback (UI sandbox mock, or a card the preview says nothing about)
    const block = pv ? this.statBlock(c, pv, seen, tipEl) : null;
    const lines = (block ? c.lines.filter((raw) => { const k = raw.split('|')[0]; return !k.startsWith('stat.') && !k.startsWith('bonus.'); }) : c.lines)
      // a fusion with the "내주는 것" block already names both parents
      .filter((raw) => !(block && (c.kind === 'fuse' || c.kind === 'legendary') && raw.startsWith('card.fuse.consumes')));
    const descN = lines.findIndex((raw) => raw.split('|')[0].startsWith('card.'));
    const insertAt = descN < 0 ? lines.length : descN;
    if (isEvent) {
      if (block) ul.append(...block);
      // the headline already says the form's first feature clause: its line keeps only the rest
      const clause = block?.find((e) => e.dataset.clause)?.dataset.clause;
      for (const raw of lines) {
        if (clause && raw.split('|')[0] === clause) {
          const rest = formatLine(raw).split(' · ').slice(1).join(' · ');
          if (rest) ul.append(h('li', 'feat', null, markTerms(rest, seen)));
          continue;
        }
        lineOut(raw);
      }
    } else {
      lines.forEach((raw, idx) => {
        if (block && idx === insertAt) ul.append(...block);
        lineOut(raw);
      });
      if (block && insertAt >= lines.length) ul.append(...block);
    }
    function lineOut(raw: string): void {
      const s = formatLine(raw);
      const key = raw.split('|')[0];
      const li = h('li');
      if (key.startsWith('stat.') || key.startsWith('bonus.')) {
        const sp = splitStatLine(s);
        li.className = 'stat';
        if (sp) {
          // label | from | → | to, in fixed columns so the numbers line up down the card
          const term = statTerm(key);
          const lab = h('span', 'sl', { text: sp.label });
          if (term && !seen.has(term)) { seen.add(term); lab.classList.add('term'); tipEl(lab, `term:${term}`); }
          const [from, to] = sp.value.split(' → ');
          li.append(lab, h('span', 'sv-from num', { text: to !== undefined ? from : '' }), h('span', 'sv-arr', { text: to !== undefined ? '→' : '' }), h('b', 'sv-to num', { text: to ?? from }));
        } else li.append(markTerms(s, seen));
      } else {
        li.append(markTerms(s, seen));
        if (isEvent && /\.lv\d$/.test(key)) li.classList.add('feat');                   // a part of the complete form
        else if (!lead && !key.startsWith('card.')) { lead = true; li.classList.add('lead'); }
        if (key === 'card.mastery') li.classList.add('mastery');
        else if (key.startsWith('card.curse')) li.classList.add('curse');
        else if (key === 'card.fuse.consumes' || key === 'card.evolve.from') li.classList.add('consumes');
        else if (key === 'card.replace.from') li.classList.add('replace');
      }
      ul.append(li);
    }
    // information (combat v3, not a danger): after this fusion the build has no rapid-input spell left. The sim's preview
    // decides with the owned spells (CardPreview.losesRapid); without a sim, the per-card rule as a fallback.
    const losesRapid = pv ? !!pv.losesRapid
      : (c.kind === 'fuse' || c.kind === 'legendary') && !!c.consumes?.some((id) => CAST_PROFILES[id]?.input === 'rapid') && CAST_PROFILES[c.id]?.input !== 'rapid'
        && !this.player?.spells.some((s) => !c.consumes?.includes(s.id) && CAST_PROFILES[s.id]?.input === 'rapid');
    if (losesRapid) ul.append(h('li', 'note', null, markTerms(t('card.fuse.loseRapid'), seen)));
    // fusion: one spell slot is freed (sim preview), said plainly
    if ((c.kind === 'fuse' || c.kind === 'legendary') && !pv) ul.append(h('li', 'consumes slot', { text: t('card.fuse.freesSlot') }));
    // evolution: its one honest cost — the evolved spell can no longer fuse (said on the face when a fusion was still
    // reachable in this run; the partners are in the tooltip)
    if (c.kind === 'evolve' && c.consumes?.[0]) {
      const base = c.consumes[0];
      const owned = ownedSpells(this.player, [base]);
      const partners = fusionPartners(base, statApi()?.elementPool, owned)
        .map(f => ({ ...f, level: owned.find(s => s.id === f.partner)?.level ?? 0 }))
        .sort((a, b) => b.level - a.level);
      const state = (f: typeof partners[number]) => f.ready ? t('card.evolve.ready')
        : f.level ? t('card.evolve.left', { n: SPELLS[f.partner].maxLevel - f.level }) : t('card.evolve.missing');
      const closest = partners[0];
      const tip = (): TipContent => ({ kicker: t('form.complete'), title: t('card.evolve.noFuse'), body: [t('card.evolve.noFuse.d', { name: spellName(base) })],
        rows: partners.slice(0, 6).map((f) => ({ label: spellName(f.partner) + ' · ' + state(f), value: spellName(f.result), icon: spellIcon(f.result), cls: f.ready ? 'hi' : undefined })),
        foot: partners.length > 6 ? t('stat.more', { n: partners.length - 6 }) : undefined });
      if (closest?.level) {
        // a fusion partner is owned: the fusion this evolution closes is named ABOVE the numbers with its icon — at
        // full strength when that fusion could be taken right now (the pick that was being mistaken for the fusion)
        giveUp = h('div', `c-giveup${closest.ready ? ' ready' : ''}`, { tabindex: '-1' },
          h('span', 'gu-ico', { html: spellIcon(closest.result) }),
          h('span', 'gu-t', null, h('b', null, { text: t('card.evolve.loseTitle', { name: spellName(closest.result) }) }),
            h('span', null, { text: closest.ready ? t('card.evolve.loseReady') : t('card.evolve.loseLater', { partner: spellName(closest.partner), n: SPELLS[closest.partner].maxLevel - closest.level }) })));
        setTip(giveUp, tip);
      } else {
        const li = h('li', 'note nofuse', { text: t('card.evolve.noFuse'), tabindex: '-1' });
        setTip(li, tip);
        ul.append(li);
      }
    }
    // a base spell reaching its last level: what comes next (진화 가능 / 융합 가능: …)
    if (c.kind === 'spellLevel' && !complete && c.toLevel >= max) {
      const nx = nextStepText(c.id, statApi()?.elementPool, ownedSpells(this.player).map((o) => (o.id === c.id ? { ...o, level: c.toLevel } : o)));
      if (nx) ul.append(h('li', 'next-step', { text: nx }));
    }
    if (giveUp) card.append(giveUp);
    card.append(ul);

    // footer: pattern · partners · environment · matchups
    const foot = h('div', 'c-foot');
    let rows = 0;
    // event cards (evolve / fuse) keep the face for the jump: footer = the reactions only (pattern, weather and enemy
    // matchups stay on ordinary spell cards; the spell's own tooltip still has them)
    if (isSpell && SPELLS[c.id]) {
      const pid = spellPatternId(c.id);
      foot.append(h('div', 'row', null, frag(patternIcon(pid, { color: '#cbbfa8' })), tipEl(h('span', 'lbl tipped spell-traits', { text: spellTraitLabel(c.id) }), `pattern:${pid}`)));
      rows++;
    }
    if ((c.kind === 'newPassive' || c.kind === 'passiveLevel') && this.player) {
      const tags: string[] = [];
      const multiplier = c.toLevel * 0.25;
      const before = (key:string) => pv?.player?.before.find(r=>r.key===key)?.value ?? Math.max(0,multiplier-.25);
      const after = (key:string) => pv?.player?.after.find(r=>r.key===key)?.value ?? multiplier;
      for (const sp of this.player.spells) {
        const def = SPELLS[sp.id], p = def?.levels[sp.level-1];
        if (!p) continue;
        const mod = Object.values(PARAM_SCALING[def.kind] ?? {}).map(x => x.mod);
        const n = shotCount(sp.id,p), jump = jumps(sp.id,p), pass = pierces(sp.id,p);
        let detail = '';
        if (c.id === 'multicast' && n) {
          const from = n*(1+before('projectiles')), to = n*(1+after('projectiles'));
          const unit = launchUnit(sp.id);
          detail = `평균 ${from} → ${to}${unit}`;
        }
        if (c.id === 'resonantChain' && (jump || pass)) {
          const key = jump ? 'chains' : 'pierce', base = jump || pass;
          detail = (jump ? '평균 연쇄 ' : '평균 관통 ') + base*(1+before(key)) + ' → ' + base*(1+after(key));
        }
        if (c.id === 'resonantChain' && SPREAD_EFFECTS[sp.id]) detail = SPREAD_EFFECTS[sp.id];
        if (c.id === 'resonantChain' && c.toLevel === 4 && chainMasteryBonus(sp.id) && !detail) detail = '피해 강화';
        if (c.id === 'expansion') {
          if (sp.id === 'thunderDiscs') detail = '전류 거리·폭';
          else if (sp.id === 'plagueThralls') detail = '표식 범위';
          else if (sp.id === 'toxicCondensate') detail = '흡입 범위';
          else if (sp.id === 'blackFlame') detail = '폭발·전염 거리·횟수';
          else if (sp.id === 'wailingGale') detail = '부채꼴 각도';
          else if (sp.id === 'frostLances' || sp.id === 'glacierLances') detail = p.frostLine ? '파편·서리길 너비' : p.splinter || sp.id === 'glacierLances' ? '파편 너비' : '';
          else if (mod.includes('area') || mod.includes('areaSqrt') || spellTraits(sp.id).includes('범위')) detail = p.width ? '너비' : '범위';
        }
        if (c.id === 'persistence') {
          const duration = spellTraits(sp.id).includes('지속') &&
            (sp.id !== 'fireball' || p.pool) && (sp.id !== 'frostLances' || p.frostLine);
          detail = duration ? '지속' : def.statuses?.some(status => status !== 'purge') ? '상태' : '';
        }
        if (detail) tags.push(spellName(sp.id) + ' ' + detail);
      }
      if (tags.length || ['multicast','resonantChain','expansion','persistence'].includes(c.id)) {
        const label = c.id === 'resonantChain' && c.toLevel < 4 ? '연쇄·관통·전파' : '현재 적용';
        foot.append(h('div','trait-impact', {text: label + '  ·  ' + (tags.join(' / ') || '해당 마법 없음')}));
        rows++;
      }
    }
    const syn = c.synergy;
    if (syn?.partners?.length && c.kind !== 'fuse' && c.kind !== 'evolve' && c.kind !== 'legendary') {
      const pr = h('div', 'partners');
      for (const id of syn.partners.slice(0, 4)) pr.append(tipEl(h('span', null, { html: spellIcon(id), 'aria-label': spellName(id) }), `spell:${id}`));
      foot.append(h('div', 'row', null, tipEl(h('span', 'lbl tipped', { text: t('offer.partners') }), 'term:partners'), pr));
      rows++;
    }
    // reactions with the spells the player owns (not fusion partners: those are the row above, labelled 융합 상대)
    if (isSpell && SPELLS[c.id]) {
      const rr = reactionRow(c.id, c.toLevel || 1, ownedSpells(this.player, [c.id, ...(c.consumes ?? [])]));
      if (rr) { foot.append(rr); rows++; }
    }
    if (c.kind === 'worldLaw') {
      for (const r of lawReactionRows(WORLD_LAWS[c.id as WorldLawId]?.leaves ?? [], ownedSpells(this.player))) { foot.append(r); rows++; }
    }
    if (syn?.env && !isEvent) {
      const wkey = syn.env.split('|')[0].split('.')[1];
      const icon = syn.env.startsWith('env.resonance') ? elementIcon((/element=(\w+)/.exec(syn.env)?.[1] ?? els[0] ?? 'fire') as ElementId) : weatherIcon(wkey, { color: '#cfe6ff' });
      const envSpec = syn.env.startsWith('env.resonance') ? `res:${/element=(\w+)/.exec(syn.env)?.[1] ?? els[0] ?? 'fire'}` : `weather:${wkey}`;
      foot.append(h('div', 'row env', null, frag(icon), tipEl(h('span', 'tipped', { text: formatLine(syn.env) }), envSpec)));
      rows++;
    }
    if ((syn?.favoured?.length || syn?.unfavoured?.length) && !isEvent) {
      const tags = h('div', 'tags');
      for (const id of syn.favoured ?? []) { const tg = h('span', 'tag fav', { tabindex: '-1' }, frag(uiIcon('weak', { color: 'var(--weak)' })), anyName(id)); tags.append(setTip(tg, () => enemyTagTip(id, els, true))); }
      for (const id of syn.unfavoured ?? []) { const tg = h('span', 'tag unf', { tabindex: '-1' }, frag(uiIcon('resist', { color: 'var(--resist)' })), anyName(id)); tags.append(setTip(tg, () => enemyTagTip(id, els, false))); }
      foot.append(h('div', 'row', null, tags));
      rows++;
    }
    if (rows) card.append(foot);
    this.touch?.prepare(card, c, this.iconFor(c), this.nameFor(c));

    card.addEventListener('click', (e) => {
      // a term focused with F (keyboard / gamepad A) is being read, not chosen
      if (this.inspecting && (e.target as HTMLElement).closest('[data-tip]') && e.detail === 0) return;
      this.activate(c.key);
    });
    card.addEventListener('mouseenter', () => { this.inspecting = false; if (!this.resolving) { card.focus({ preventScroll: true }); this.sound('hover'); } });
    card.addEventListener('focusin', () => { this.lastCard = card; this.panel.highlight(c); });
    return card;
  }

  /** Card-face stat rows from the sim preview: only what this pick changes, most important first, at most FACE_ROWS;
   *  the rest behind a "+N 더" tooltip. Each number opens its breakdown (base + every modifier and its source).
   *  Passive / relic / special cards: the player rows that change, then "보유 마법 변화" (owned spells whose rows move).
   *  Returns null when the preview has nothing to show (the card's own lines are used instead). */
  private statBlock(c: OfferCard, pv: CardPreview, seen: Set<string>, tipEl: <T extends HTMLElement>(el: T, spec: string) => T): HTMLElement[] | null {
    const out: HTMLElement[] = [];
    const rowLi = (d: Diff, spell: boolean): HTMLElement => {
      const li = h('li', 'stat pv');
      const lab = h('span', 'sl', { text: rowLabel(d.row).text });
      const term = ROW_TERM[d.row.key.split('.')[0]];
      if (term && !seen.has(term)) { seen.add(term); lab.classList.add('term'); tipEl(lab, `term:${term}`); }
      const to = h('b', `sv-to num${d.row.mods.length ? ' modded' : ''}`, { text: fmtVal(d.row, d.row.value) });
      to.tabIndex = -1;
      setTip(to, () => breakdownTip(d.row, { before: d.before, spell }));
      li.append(lab, h('span', 'sv-from num', { text: d.before ? fmtVal(d.row, d.before.value) : '' }), h('span', 'sv-arr', { text: d.before ? '→' : '' }), to, dirMark(li, rowDir(d.row, d.before?.value)));
      return li;
    };
    const moreLi = (rest: Diff[], title: string, spell: boolean): HTMLElement => {
      const li = h('li', 'more', { text: t('stat.more', { n: rest.length }) });
      li.tabIndex = -1;
      setTip(li, () => diffListTip(title, rest, t('stat.moreHint'), spell));
      return li;
    };
    const face = (list: Diff[], cap: number, title: string, spell: boolean) => {
      // the card face shows labelled rows only (fallback-labelled params stay in the tooltip); flags never on the face
      list = betterFirst(list);
      const shown = list.filter((d) => !rowLabel(d.row).fallback && d.row.kind !== 'flag').slice(0, cap);
      for (const d of shown) out.push(rowLi(d, spell));
      const rest = list.filter((d) => !shown.includes(d));
      if (rest.length) out.push(moreLi(rest, title, spell));
    };
    if (pv.spell && (c.kind === 'evolve' || c.kind === 'fuse' || c.kind === 'legendary')) {
      // what jumps: per-cast damage, size (radius / count …), cooldown, mana — the form next to what it replaces
      // (evolve: the consumed base spell at its level; fuse: each parent shown on its own "내주는 것" row)
      const after = pv.spell.after;
      const parents = pv.consumed ?? [];
      const prev = c.kind === 'evolve' && parents[0] ? new Map(parents[0].rows.map((r) => [r.key, r] as const)) : null;
      const GROUPS = [['dmgPerCast', 'dmg'], ['radius', 'aoe', 'count', 'chains', 'width', 'reach'], ['cooldown'], ['manaCost', 'manaPerSec']];
      const pickIn = (s: SpellStats, keys: string[]) => { for (const k of keys) { const r = s.rows.find((x) => x.key === k); if (r && r.value) return r; } return undefined; };
      const pick = (keys: string[]) => pickIn(after, keys);
      const rows = GROUPS.map(pick).filter((r): r is StatRow => !!r);
      if (!rows.length) return null;
      // the big number is sustained damage per second (cadence, mana and reach included — §9.10), never per cast
      const DPS = ['dpsSustained'];
      const hl = this.jumpHeadline(c, after, parents, pickIn(after, DPS), parents.map((p) => pickIn(p, DPS)));
      if (hl) out.push(hl);
      if (c.kind !== 'evolve' && parents.length >= 2) {
        // fusion: the two parents side by side against the result on the same rows (damage / area / cooldown / mana);
        // damage and mana compare with the parents' SUM (both casts), area and cooldown with the better parent
        out.push(this.fuseTable(after, parents, [DPS, ...GROUPS], pickIn));
        const shown = new Set([...rows.map((r) => r.key), ...DPS]);
        const rest = changedRows(parents[0].rows, after.rows).filter((d) => !shown.has(d.row.key));
        const tail = h('li', 'ev-more ev-tail');
        if (pv.freesSlot !== false) tail.append(h('span', 'give-slot', { text: t('card.fuse.freesSlot') }));
        if (rest.length) {
          const more = h('span', 'ev-n num', { text: t('stat.more', { n: rest.length }), tabindex: '-1' });
          setTip(more, () => diffListTip(this.nameFor(c), rest, t('stat.moreHint'), true));
          tail.append(more);
        }
        if (tail.childElementCount) out.push(tail);
        return out;
      }
      if (c.kind !== 'evolve' && pv.consumed?.length) {
        // "내주는 것": both parents on ONE line (icon · name Lv · per-cast damage in the tooltip)
        const give = h('li', 'give', { tabindex: '-1' }, h('span', 'give-l', { text: t('card.giveUp') }));
        for (const p of pv.consumed) give.append(h('span', 'give-it', { style: `--c:${elUi((p.elements[0] ?? 'fire') as ElementId)}` },
          h('span', 'give-ico', { html: spellIcon(p.id) }), h('span', null, { text: `${spellName(p.id)} Lv.${p.level}` })));
        setTip(give, () => ({ title: t('card.giveUp'), rows: pv.consumed!.map((p) => {
          const r = p.rows.find((x) => x.key === 'dmgPerCast') ?? p.rows.find((x) => x.key === 'dmg');
          return { label: `${spellName(p.id)} Lv.${p.level}`, icon: spellIcon(p.id), value: r ? `${rowLabel(r).text} ${fmtVal(r, r.value)}` : '' };
        }) }));
        if (pv.freesSlot !== false) give.append(h('span', 'give-slot', { text: t('card.fuse.freesSlot') }));
        out.push(give);
      }
      // the damage jump is already the headline: the rows under it are the rest (area, cooldown, mana)
      const evRows = betterFirst(rows.map((r) => ({ row: r, before: prev?.get(r.key) ?? (r.key === 'dmgPerCast' ? prev?.get('dmg') ?? null : null) })));
      for (const d of evRows) out.push(rowLi(d, true));
      // every other number of the form: on the "+N" at the end of the last jump row (keeps the event face short)
      const rest = changedRows(pv.consumed?.[0]?.rows ?? [], after.rows).filter((d) => !rows.includes(d.row) && !(hl && !hl.classList.contains('hl-feat') && DPS.includes(d.row.key)));
      if (rest.length) {
        const more = h('li', 'ev-more num', { text: t('stat.more', { n: rest.length }), tabindex: '-1' });
        setTip(more, () => diffListTip(this.nameFor(c), rest, t('stat.moreHint'), true));
        out.push(more);
      }
      return out;
    }
    if (pv.spell) {
      const after = pv.spell.after;
      let list: Diff[];
      if (pv.spell.before) list = changedRows(pv.spell.before.rows, after.rows);
      else if ((c.kind === 'evolve' || c.kind === 'replaceSpell') && pv.consumed?.[0]) {
        // an evolution / replacement: compare with the spell it replaces where the same row exists
        const prev = new Map(pv.consumed[0].rows.map((r) => [r.key, r] as const));
        list = headlineRows(after).filter((r) => !(r.key === 'manaCost' && r.value <= 0)).map((r) => ({ row: r, before: prev.get(r.key) ?? null }));
      } else list = headlineRows(after).filter((r) => !(r.key === 'manaCost' && r.value <= 0)).map((r) => ({ row: r, before: null }));
      if (!list.length) return null;
      // per-projectile damage that drops because the count rises would read as a downgrade: lead with the per-cast
      // total (stat row dmgPerCast, combat v3) when that is the case
      const dmgD = list.find((d) => d.row.key === 'dmg'), perCast = list.find((d) => d.row.key === 'dmgPerCast');
      if (perCast && dmgD?.before && dmgD.row.value < dmgD.before.value) list = [perCast, ...list.filter((d) => d !== perCast)];
      // a level that changes the cadence or the count: sustained damage per second (§9.10) says the real gain — it leads
      const sus = list.find((d) => d.row.key === 'dpsSustained');
      if (sus?.before && list.some((d) => d.before && (d.row.kind === 'cooldown' || d.row.kind === 'interval' || d.row.kind === 'count'))) list = [sus, ...list.filter((d) => d !== sus)];
      face(list, FACE_ROWS, this.nameFor(c), true);
      return out;
    }
    const pl = pv.player;
    if (pl) { markPlayerRows(pl.before); markPlayerRows(pl.after); }
    const plist = pl ? changedRows(pl.before, pl.after).filter((d) => pl.changed.includes(d.row.key)) : [];
    const aff = pv.affected ?? [];
    if (!plist.length && !aff.length) return null;
    if (plist.length) face(plist, aff.length ? 2 : 3, this.nameFor(c), false);
    if (aff.length) {
      out.push(h('li', 'sub-h', { text: t('stat.spellsChange') }));
      const top = aff.slice(0, 3);
      for (const a of top) {
        const diffs = changedRows(a.before.rows, a.after.rows);
        const lab = diffs.filter((d) => !rowLabel(d.row).fallback && d.row.kind !== 'flag');
        const d0 = lab[0] ?? diffs[0];
        const li = h('li', 'aff', { style: `--c:${elUi((a.after.elements[0] ?? 'fire') as ElementId)}` });
        li.tabIndex = -1;
        li.append(h('span', 'aff-ico', { html: spellIcon(a.id) }), h('span', 'aff-name', { text: spellName(a.id) }));
        if (d0) li.append(h('span', 'aff-row', null, h('span', 'aff-l', { text: rowLabel(d0.row).text }),
          h('span', 'num aff-v', { text: `${d0.before ? fmtVal(d0.row, d0.before.value) + ' → ' : ''}${fmtVal(d0.row, d0.row.value)}` }), dirMark(li, rowDir(d0.row, d0.before?.value))));
        if (diffs.length > 1) li.append(h('span', 'aff-more num', { text: `+${diffs.length - 1}` }));
        setTip(li, () => ({ ...diffListTip(spellName(a.id), diffs, t('stat.spellsChange')), icon: spellIcon(a.id) }));
        out.push(li);
      }
      if (aff.length > top.length) {
        const rest = aff.slice(top.length);
        const li = h('li', 'more', { text: t('stat.more', { n: rest.length }) });
        li.tabIndex = -1;
        setTip(li, () => ({ title: t('stat.spellsChange'), rows: rest.map((a) => ({ label: spellName(a.id), value: `${changedRows(a.before.rows, a.after.rows).length}`, icon: spellIcon(a.id) })) }));
        out.push(li);
      }
    }
    return out;
  }

  /** The one large line above an evolve / fuse card's rows. Damage forms: sustained damage per second (`dpsSustained`,
   *  §9.10) before → after and the ratio (evolve: the base spell at its level; fuse: the two parents ADDED). No row
   *  (control forms) or no real gain: the form's headline feature — never a per-cast number. */
  private jumpHeadline(c: OfferCard, after: SpellStats, parents: SpellStats[], aD: StatRow | undefined, pD: Array<StatRow | undefined>): HTMLElement | null {
    const def = SPELLS[c.id];
    const control = !!def?.tags?.includes('control');
    const li = h('li', 'hl');
    if (!control && aD && parents.length && pD.every((r) => r && r.value > 0)) {
      const base = pD.reduce((s, r) => s + (r?.value ?? 0), 0);
      const x = aD.value / base;
      if (x >= 1.05) {
        const fuse = c.kind !== 'evolve' && parents.length >= 2;
        const vs = fuse ? t('card.hl.vsSum') : t('card.hl.vsBase', { name: spellName(parents[0].id), lv: parents[0].level });
        li.append(h('span', 'hl-k', { text: `${t('card.hl.dps')} · ${vs}` }),
          h('span', 'hl-v num', null, h('span', 'hl-from', { text: fmtVal(aD, base) }), h('span', 'hl-arr', { text: '→' }),
            h('b', 'hl-to', { text: fmtVal(aD, aD.value) }), h('span', 'hl-x', { text: t('card.hl.times', { x: (Math.floor(x * 10) / 10).toFixed(1) }) })));
        li.tabIndex = -1;
        setTip(li, () => ({ title: t('card.hl.dps'), foot: t('term.dpsSustained.d'), rows: [
          ...parents.map((p, i) => ({ label: `${spellName(p.id)} Lv.${p.level}`, icon: spellIcon(p.id), value: pD[i] ? fmtVal(pD[i]!, pD[i]!.value) : '' })),
          { label: spellName(c.id), icon: spellIcon(c.id), value: fmtVal(aD, aD.value), cls: 'hi' }] }));
        return li;
      }
    }
    // a control form: its status at full length, said big ("정지 2.5초"), with the form's first feature under it
    const stName = (k: string) => (has(`status.${k}`) ? t(`status.${k}`) : has(`term.${k}`) ? t(`term.${k}`) : null);
    const st = after.rows.find((r) => CONTROL_SECONDS.has(r.key) && r.value > 0 && stName(r.key));
    const raw = def?.levelLines?.[0]?.[0];
    const feat = raw ? formatLine(raw).split(' · ')[0] : '';
    if (!st && !feat) return null;
    li.classList.add('hl-feat');
    if (st) li.append(h('span', 'hl-v', null, h('b', 'hl-to', { text: `${stName(st.key)} ${fmtVal({ unit: 's', kind: 'duration' }, st.value)}` })));
    if (feat) { li.append(h('span', st ? 'hl-k' : 'hl-v hl-line', { text: feat })); li.dataset.clause = raw; }
    return li;
  }

  /** Fusion: "parent A | parent B | → result" on the same few rows, each result cell marked ▲ / ▼, improving rows first. */
  private fuseTable(after: SpellStats, parents: SpellStats[], groups: string[][], pickIn: (s: SpellStats, k: string[]) => StatRow | undefined): HTMLElement {
    // groups: [dpsSustained], [per-cast damage], [area], [cooldown], [mana]; the 초당 피해 row always stays first
    const LABEL = ['card.fz.dps', 'card.fz.dmg', 'card.fz.area', 'card.fz.cd', 'card.fz.mana'];
    const SUM = [true, true, false, false, true];
    const MIX = [false, true, false, false, false];
    const grid = h('div', 'fz-grid');
    const head = (p: SpellStats) => h('span', 'fz-h fz-p', { style: `--c:${elUi((p.elements[0] ?? 'fire') as ElementId)}` },
      h('span', 'fz-top', null, h('span', 'fz-ico', { html: spellIcon(p.id) }), h('span', 'fz-lv num', { text: `Lv.${p.level}` })), h('span', 'fz-n', { text: spellName(p.id) }));
    grid.append(h('span', 'fz-h fz-give', { text: t('card.giveUp') }), ...parents.slice(0, 2).map(head),
      h('span', 'fz-h fz-r', null, h('span', 'fz-arr', { text: '→' }), h('span', 'fz-ico', { html: spellIcon(after.id) })));
    const lines: Array<{ dir: number; i: number; cells: HTMLElement[] }> = [];
    groups.forEach((keys, gi) => {
      const r = pickIn(after, keys);
      if (!r) return;
      const ps = parents.slice(0, 2).map((p) => pickIn(p, keys));
      // compare with the sum (damage, mana) or with the better parent on the same key (area, cooldown)
      // (damage rows mix per-cast and per-hit keys honestly — both are one cast; mana only sums the same kind of cost)
      const same = ps.filter((x): x is StatRow => !!x && (MIX[gi] || x.key === r.key));
      const ref = !same.length ? null : SUM[gi] ? (same.length === ps.length ? same.reduce((s, x) => s + x.value, 0) : null)
        : lowerIsBetter(r) ? Math.min(...same.map((x) => x.value)) : Math.max(...same.map((x) => x.value));
      const dir = rowDir(r, ref);
      const lab = h('span', 'fz-l', { text: t(LABEL[gi]), tabindex: '-1' });
      setTip(lab, () => ({ title: t(LABEL[gi]), rows: [
        ...parents.slice(0, 2).map((p, i) => ({ label: `${spellName(p.id)} Lv.${p.level}`, icon: spellIcon(p.id), value: ps[i] ? `${rowLabel(ps[i]!).text} ${fmtVal(ps[i]!, ps[i]!.value)}` : '—' })),
        { label: spellName(after.id), icon: spellIcon(after.id), value: `${rowLabel(r).text} ${fmtVal(r, r.value)}`, cls: 'hi' }],
        foot: ref != null ? t(SUM[gi] ? 'card.fz.cmpSum' : 'card.fz.cmpBest') : undefined }));
      const to = h('b', `fz-to num${r.mods.length ? ' modded' : ''}`, { text: fmtVal(r, r.value), tabindex: '-1' });
      setTip(to, () => breakdownTip(r, { before: null, spell: true }));
      const res = h('span', 'fz-c fz-res', null, to);
      const cell = (x: StatRow | undefined) => h('span', `fz-c num${x && !MIX[gi] && x.key !== r.key ? ' alt' : ''}`, { text: x ? fmtVal(x, x.value) : '—' });
      res.append(dirMark(res, dir));
      lines.push({ dir, i: gi, cells: [lab, ...ps.map(cell), res] });
    });
    lines.sort((a, z) => (a.i === 0 ? -1 : z.i === 0 ? 1 : 0) || z.dir - a.dir || a.i - z.i);
    for (const l of lines) { const row = h('span', `fz-row${l.dir > 0 ? ' up' : l.dir < 0 ? ' down' : ''}`); row.append(...l.cells); grid.append(row); }
    return h('li', 'fz', null, grid);
  }

  private iconFor(c: OfferCard): string {
    switch (c.kind) {
      case 'newPassive': case 'passiveLevel': return passiveIcon(c.id);
      case 'relic': return relicIcon(c.id);
      case 'worldLaw': return elementIcon(c.elements[0]);
      case 'special': return c.id === 'heal' ? uiIcon('heart') : c.id === 'reroll' ? uiIcon('reroll') : uiIcon('shard');
      default: return spellIcon(c.id);
    }
  }
  private nameFor(c: OfferCard): string {
    switch (c.kind) {
      case 'newPassive': case 'passiveLevel': return passiveName(c.id);
      case 'relic': return relicName(c.id);
      case 'worldLaw': return t(`law.${c.id}`);
      case 'special': return has(`special.${c.id}.name`) ? t(`special.${c.id}.name`) : c.id;
      default: return spellName(c.id);
    }
  }
  private maxLevelFor(c: OfferCard): number {
    if (c.kind === 'newPassive' || c.kind === 'passiveLevel') return passiveCap(c.id, statApi()?.config?.difficulty ?? 1);
    if (c.kind === 'relic' || c.kind === 'special' || c.kind === 'worldLaw') return 0;
    return SPELLS[c.id]?.maxLevel ?? (c.kind === 'newSpell' || c.kind === 'spellLevel' ? 5 : 3);
  }

  // ── actions ──────────────────────────────────────────────────────────────────────
  private activate(key: string): void {
    if (!this.offer || this.resolving || this.locked) return;
    if (this.banishMode) {
      this.banishMode = false; this.el.classList.remove('banishing');
      this.sound('banish');
      this.hooks.onBanish(key);
      return;
    }
    this.resolving = true;
    const card = this.cardEls.find(c => c.dataset.key === key);
    card?.classList.add('chosen');
    this.cardsEl.classList.add('resolving');
    this.sound('confirm');
    setTimeout(() => this.hooks.onOfferChoice(key), 380);
  }
  private reroll(): void {
    if (!this.offer || this.resolving || this.btnReroll.disabled) return;
    this.sound('reroll');
    this.hooks.onReroll();
  }
  private toggleBanish(): void {
    if (!this.offer || this.resolving || this.btnBanish.disabled) return;
    this.banishMode = !this.banishMode;
    this.el.classList.toggle('banishing', this.banishMode);
    this.btnBanish.classList.toggle('active', this.banishMode);
    const sub = this.head.querySelector('.o-sub');
    if (sub) sub.textContent = this.banishMode ? t('offer.banishMode') : (this.head.dataset.sub ?? '');
    this.sound('toggle');
  }
  private skip(): void {
    if (!this.offer || this.resolving || this.btnSkip.disabled) return;
    this.sound('back');
    this.hooks.onSkip();
  }

  /** Open / close the 내 상태 panel. Keyboard: focus moves into the panel and back to the card it came from. */
  private togglePanel(force?: boolean): void {
    if (!this.offer) return;
    const open = force ?? !this.panelOpen;
    if (open === this.panelOpen) return;
    this.panelOpen = open;
    this.el.classList.toggle('sp-open', open);
    this.panel.el.classList.toggle('open', open);
    this.btnPanel?.classList.toggle('active', open);
    this.sound('toggle');
    if (open) {
      this.panel.render(this.player, this.stats, true);
      const card = this.offer.cards.find(c => c.key === this.lastCard?.dataset.key);
      this.panel.highlight(card ?? null);
    } else {
      tooltip()?.hide();
      if (this.el.contains(document.activeElement) && this.panel.el.contains(document.activeElement)) (this.lastCard ?? this.cardEls[0])?.focus({ preventScroll: true });
    }
  }
  /** F: step through the tooltip targets (terms, chips, tags) of the focused card; wraps around. */
  private inspect(back: boolean): void {
    const active = document.activeElement as HTMLElement | null;
    const card = (active?.closest('.card') as HTMLElement | null) ?? this.lastCard ?? this.cardEls[0];
    if (!card) return;
    let targets = Array.from(card.querySelectorAll<HTMLElement>('[data-tip]'));
    // keyboard nesting: the terms inside the open tip of a target come right after that target
    const tip = tooltip();
    const inner = tip?.innerTargets() ?? [];
    const host = tip?.anchor;
    if (inner.length && host && targets.includes(host)) { const k = targets.indexOf(host); targets = [...targets.slice(0, k + 1), ...inner, ...targets.slice(k + 1)]; }
    if (!targets.length) return;
    const i = active ? targets.indexOf(active) : -1;
    const next = targets[(i + (back ? -1 : 1) + targets.length + (i < 0 && back ? 1 : 0)) % targets.length];
    this.inspecting = true;
    next.focus({ preventScroll: true });
  }

  onKey(e: KeyboardEvent): boolean {
    if (!this.offer) return false;
    if (this.touch?.reading) {
      if (e.key === 'Escape' || e.key === 'Backspace') this.touch.close();
      return true;
    }
    // the panel and term inspection change nothing in the run, so they work during the lock-out too
    if (e.key === 'Tab') { if (!e.repeat) this.togglePanel(); return true; }
    if (e.code === 'KeyF') { if (!e.repeat) this.inspect(e.shiftKey); return true; }
    const active = document.activeElement as HTMLElement | null;
    const inTip = !!active && !!active.closest('.tip');
    const onTip = !!active && !active.hasAttribute('data-nav') && (!!active.closest('.card') || inTip) && active.hasAttribute('data-tip');
    const homeCard = (): HTMLElement | null => (inTip ? (tooltip()?.anchor?.closest('.card') as HTMLElement | null) : (active!.closest('.card') as HTMLElement | null)) ?? this.lastCard;
    if (e.key === 'Escape' && onTip) {
      this.inspecting = false;
      // from a nested term: back to the term whose tip holds it; else back to the card
      if (inTip && tooltip()?.anchor) tooltip()!.anchor!.focus({ preventScroll: true });
      else homeCard()?.focus({ preventScroll: true });
      return true;
    }
    if (e.key === 'Escape' && this.panelOpen && !this.banishMode) { this.togglePanel(false); return true; }
    // arrows from an inspected term: continue from its card
    if (onTip && e.key.startsWith('Arrow')) { this.inspecting = false; homeCard()?.focus({ preventScroll: true }); return false; }
    // swallow held movement keys / auto-repeat right after the screen opens (no accidental picks)
    if (e.repeat || this.locked) return true;
    const k = e.key.toLowerCase();
    if (/^[0-9]$/.test(k)) { const c = this.offer.cards[(+k || 10) - 1]; if (c) this.activate(c.key); return true; }
    // Z / X / C: none of them is a default combat key (R = spell slot 5 and S = move back used to pick these by accident)
    if (e.code === 'KeyZ') { this.reroll(); return true; }
    if (e.code === 'KeyX') { this.toggleBanish(); return true; }
    if (e.code === 'KeyC') { this.skip(); return true; }
    if (k === 'escape' && this.banishMode) { this.toggleBanish(); return true; }
    return false;
  }
}
