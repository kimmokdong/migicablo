// Offer screen: renders Offer/OfferCard (sim contract) as ornate cards. Information only — never a recommendation.
// Keys: 1–4 choose · Z reroll · X banish mode (then 1–4 / click) · C skip · Esc cancels banish mode / closes the panel ·
// Tab opens / closes the 내 상태 panel · F steps through the glossary terms and chips of the focused card (tooltips).
import './offer.css';
import type { Offer, OfferCard, PlayerState, RunStats } from '../sim/api';
import type { ElementId } from '../data/elements';
import { SPELLS, CAST_PROFILES } from '../data/spells/index';
import { PASSIVES } from '../data/passives';
import { h, frag, elUi, clear } from './dom';
import { t, formatLine, splitStatLine, spellName, passiveName, relicName, anyName, elementName, has } from '../i18n/index';
import { spellIcon, passiveIcon, relicIcon, uiIcon, poiIcon, elementIcon, patternIcon, spellPatternId, weatherIcon } from './icons';
import type { UiHooks } from './types';
import { installGlossary, markTerms, statTerm, enemyTagTip } from './glossary';
import { setTip, tooltip } from './tooltip';
import { StatusPanel } from './statusPanel';
import { markPlayerRows, statApi, changedRows, headlineRows, rowLabel, fmtVal, breakdownTip, diffListTip, levelTableTip } from './statView';
import type { CardPreview, StatRow } from '../sim/api';
import { installReactionTips, ownedSpells, reactionRow, newReactions, newReactionBadge, spellReactionTip } from './reactionView';

/** Glossary term behind a stat-row key (the label on the card face gets that term's tooltip). */
const ROW_TERM: Record<string, string> = {
  cooldown: 'cooldown', manaCost: 'mana', manaPerSec: 'costPerSec', manaToStart: 'mana', pierce: 'pierce', chains: 'chain',
  aoe: 'area', radius: 'area', life: 'duration', dur: 'duration', burn: 'burn', area: 'area', duration: 'duration',
  projectiles: 'projectile', critChance: 'crit', critDamage: 'crit', armor: 'armor', lifesteal: 'lifesteal', luck: 'luck',
  shieldOnKill: 'shieldOnKill', maxMana: 'mana', manaRegen: 'mana', manaCostReduction: 'mana', statusPotency: 'statusPotency',
  statusDuration: 'statusDuration', reactionPotency: 'reaction', offerCards: 'offerCards', rerolls: 'reroll', banishes: 'banish',
  catalysts: 'catalyst', autoSlots: 'autoSlot', shield: 'shield', maxShield: 'shield',
};
const FACE_ROWS = 4;                    // visible stat rows on a card face; the rest go to the "+N 더" tooltip
type Diff = { row: StatRow; before: StatRow | null };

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
    this.actions = h('div', 'o-actions');
    this.el.append(this.head, this.cardsEl, this.actions);
    installGlossary();
    installReactionTips();
    this.panel = new StatusPanel(() => this.togglePanel(false));
    this.panel.rerender = () => this.panel.render(this.player, this.stats, true);
    this.el.append(this.panel.el);
    this.el.style.setProperty('--banish-icon', `url("data:image/svg+xml,${encodeURIComponent(uiIcon('banish', { color: '#ff6d8a', accent: '#ff2f6d' }))}")`);
  }

  get isOpen(): boolean { return !!this.offer; }

  /** Show / refresh / hide. Call every frame with sim.pendingOffer (cheap when unchanged). */
  sync(offer: Offer | null, player: PlayerState | null, stats: RunStats | null = null): void {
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
    this.render(offer, sameOffer);
  }

  hide(): void {
    this.offer = null; this.sig = ''; this.banishMode = false; this.resolving = false; this.inspecting = false;
    this.el.classList.remove('on', 'banishing', 'legend', 'cursed');
    tooltip()?.hide();
    this.panel.highlight(null);
    this.lastCard = null;
    clear(this.cardsEl);
    this.cardEls = [];
  }

  private render(offer: Offer, refresh: boolean): void {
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
    const sub = t(`offer.sub.${offer.reason}`, { n: this.player?.level ?? 1, element: altarEl ?? 'fire' });
    this.head.append(em, h('div', 'o-title gold-text', { text: title }), h('div', 'o-sub', { text: sub }));
    this.head.dataset.sub = sub;
    if (refresh) this.head.style.animation = 'none';
    else this.head.style.animation = '';
    // cards
    clear(this.cardsEl);
    this.cardsEl.classList.remove('resolving');
    this.cardsEl.classList.toggle('four', offer.cards.length >= 4);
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
      this.cardsEl.append(card);
      this.cardEls.push(card);
    });
    if (legendIdx >= 0 && !refresh) {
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
      this.actions.append(b);
      return b;
    };
    this.btnReroll = mkBtn('Z', t('offer.reroll'), p?.rerolls ?? 0, null, () => this.reroll(), offer.canReroll && (p?.rerolls ?? 0) > 0);
    this.btnBanish = mkBtn('X', t('offer.banish'), p?.banishes ?? 0, null, () => this.toggleBanish(), offer.canBanish && (p?.banishes ?? 0) > 0 && offer.cards.length > 1);
    this.btnSkip = mkBtn('C', t('offer.skip'), null, t('offer.skipHint'), () => this.skip(), offer.canSkip);
    this.btnReroll.dataset.tip = 'term:reroll'; this.btnBanish.dataset.tip = 'term:banish'; this.btnSkip.dataset.tip = 'term:skip';
    // 내 상태 panel toggle (works during the input lock-out: it changes nothing in the run)
    this.btnPanel = h('button', `btn btn-s o-panel-btn${this.panelOpen ? ' active' : ''}`, { 'data-nav': true, type: 'button' }) as HTMLButtonElement;
    this.btnPanel.append(h('span', 'key', { text: 'Tab' }), h('span', null, { text: t('panel.key') }));
    this.btnPanel.addEventListener('click', () => this.togglePanel());
    this.actions.append(this.btnPanel, h('span', 'o-hint', null, h('span', 'key', { text: 'F' }), t('tip.keys', { key: '' }).trim()));
    this.el.classList.toggle('sp-open', this.panelOpen);
    this.panel.el.classList.toggle('open', this.panelOpen);
    if (this.panelOpen) this.panel.render(p, this.stats, true);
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
    card.append(h('span', 'key', { text: String(index + 1) }));
    const seen = new Set<string>();     // glossary terms already marked on this card (each once)
    const pv: CardPreview | null = statApi()?.previewCard?.(c.key) ?? null;
    const tipEl = <T extends HTMLElement>(el: T, spec: string): T => { el.dataset.tip = spec; el.tabIndex = -1; return el; };
    card.append(h('div', 'c-kind', null, tipEl(h('span', 'c-kind-t', { text: t(`offer.kind.${c.kind}`) }), `kind:${c.kind}`)));
    if (c.kind === 'relic') card.append(h('div', 'c-rarity', null, tipEl(h('span', null, { text: t(`offer.rarity.${c.rarity}`) }), `rarity:${c.rarity}`)));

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
    card.append(medal);

    card.append(h('div', 'c-name', { text: this.nameFor(c) }));
    const chips = h('div', 'c-els');
    for (const e of els) {
      const chip = tipEl(h('span', 'el-chip', null, frag(elementIcon(e)), elementName(e)), `el:${e}`);
      // spell cards: the chip explains the element AND lists this spell's reactions (owned partners first)
      if (isSpell && SPELLS[c.id]) setTip(chip, () => spellReactionTip(c.id, c.toLevel || 1, ownedSpells(this.player, [c.id, ...(c.consumes ?? [])]), e));
      chip.style.setProperty('--c', elUi(e));
      chips.append(chip);
    }
    card.append(chips);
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
    if (c.kind === 'newSpell' || c.kind === 'newPassive' || c.kind === 'fuse' || c.kind === 'legendary' || c.kind === 'evolve' || c.kind === 'replaceSpell') {
      lvRow.append(h('span', 'new', { text: c.kind === 'newSpell' || c.kind === 'newPassive' ? t('offer.new') : `Lv.${c.toLevel}` }));
    } else if (c.kind === 'spellLevel' || c.kind === 'passiveLevel') {
      lvRow.classList.add('up');
      lvRow.append(h('span', 'from num', { text: `Lv.${c.fromLevel}` }), h('span', 'arrow', { text: '→' }), h('span', 'to num', { text: c.toLevel >= max ? 'MAX' : `Lv.${c.toLevel}` }));
    }
    if (max > 0 && c.kind !== 'relic' && c.kind !== 'special') {
      const pips = h('div', 'pips');
      for (let i = 0; i < max; i++) pips.append(h('i', i < c.fromLevel && c.kind !== 'evolve' ? 'pip on' : i < c.toLevel ? 'pip next' : 'pip'));
      lvRow.append(pips);
    }
    const tab = SPELL_KINDS.has(c.kind) ? statApi()?.spellLevelTable?.(c.id) ?? null : null;
    if (tab && tab.levels.length > 1) {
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
    card.append(lvRow);
    card.append(h('div', 'divider'));

    // change lines
    const ul = h('ul', 'c-lines');
    let lead = false;
    // with a sim preview the stat lines come from the real before → after rows (statBlock); the card's own stat lines
    // are only the fallback (UI sandbox mock, or a card the preview says nothing about)
    const block = pv ? this.statBlock(c, pv, seen, tipEl) : null;
    const lines = block ? c.lines.filter((raw) => { const k = raw.split('|')[0]; return !k.startsWith('stat.') && !k.startsWith('bonus.'); }) : c.lines;
    const descN = lines.findIndex((raw) => raw.split('|')[0].startsWith('card.'));
    const insertAt = descN < 0 ? lines.length : descN;
    lines.forEach((raw, idx) => {
      if (block && idx === insertAt) ul.append(...block);
      lineOut(raw);
    });
    if (block && insertAt >= lines.length) ul.append(...block);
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
        if (!lead && !key.startsWith('card.')) { lead = true; li.classList.add('lead'); }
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
    card.append(ul);

    // footer: pattern · partners · environment · matchups
    const foot = h('div', 'c-foot');
    let rows = 0;
    if (isSpell && SPELLS[c.id]) {
      const pid = spellPatternId(c.id);
      foot.append(h('div', 'row', null, frag(patternIcon(pid, { color: '#cbbfa8' })), tipEl(h('span', 'lbl tipped', { text: t(`pattern.${pid}`) }), `pattern:${pid}`)));
      rows++;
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
    if (syn?.env) {
      const wkey = syn.env.split('|')[0].split('.')[1];
      const icon = syn.env.startsWith('env.resonance') ? elementIcon((/element=(\w+)/.exec(syn.env)?.[1] ?? els[0] ?? 'fire') as ElementId) : weatherIcon(wkey, { color: '#cfe6ff' });
      const envSpec = syn.env.startsWith('env.resonance') ? `res:${/element=(\w+)/.exec(syn.env)?.[1] ?? els[0] ?? 'fire'}` : `weather:${wkey}`;
      foot.append(h('div', 'row env', null, frag(icon), tipEl(h('span', 'tipped', { text: formatLine(syn.env) }), envSpec)));
      rows++;
    }
    if (syn?.favoured?.length || syn?.unfavoured?.length) {
      const tags = h('div', 'tags');
      for (const id of syn.favoured ?? []) { const tg = h('span', 'tag fav', { tabindex: '-1' }, frag(uiIcon('weak', { color: 'var(--weak)' })), anyName(id)); tags.append(setTip(tg, () => enemyTagTip(id, els, true))); }
      for (const id of syn.unfavoured ?? []) { const tg = h('span', 'tag unf', { tabindex: '-1' }, frag(uiIcon('resist', { color: 'var(--resist)' })), anyName(id)); tags.append(setTip(tg, () => enemyTagTip(id, els, false))); }
      foot.append(h('div', 'row', null, tags));
      rows++;
    }
    if (rows) card.append(foot);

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
      li.append(lab, h('span', 'sv-from num', { text: d.before ? fmtVal(d.row, d.before.value) : '' }), h('span', 'sv-arr', { text: d.before ? '→' : '' }), to);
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
      const shown = list.filter((d) => !rowLabel(d.row).fallback && d.row.kind !== 'flag').slice(0, cap);
      for (const d of shown) out.push(rowLi(d, spell));
      const rest = list.filter((d) => !shown.includes(d));
      if (rest.length) out.push(moreLi(rest, title, spell));
    };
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
          h('span', 'num aff-v', { text: `${d0.before ? fmtVal(d0.row, d0.before.value) + ' → ' : ''}${fmtVal(d0.row, d0.row.value)}` })));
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

  private iconFor(c: OfferCard): string {
    switch (c.kind) {
      case 'newPassive': case 'passiveLevel': return passiveIcon(c.id);
      case 'relic': return relicIcon(c.id);
      case 'special': return c.id === 'heal' ? uiIcon('heart') : c.id === 'catalyst' ? uiIcon('catalyst') : uiIcon('shard');
      default: return spellIcon(c.id);
    }
  }
  private nameFor(c: OfferCard): string {
    switch (c.kind) {
      case 'newPassive': case 'passiveLevel': return passiveName(c.id);
      case 'relic': return relicName(c.id);
      case 'special': return has(`special.${c.id}.name`) ? t(`special.${c.id}.name`) : c.id;
      default: return spellName(c.id);
    }
  }
  private maxLevelFor(c: OfferCard): number {
    if (c.kind === 'newPassive' || c.kind === 'passiveLevel') return PASSIVES[c.id]?.maxLevel ?? 3;
    if (c.kind === 'relic' || c.kind === 'special') return 0;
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
    if (/^[1-4]$/.test(k)) { const c = this.offer.cards[+k - 1]; if (c) this.activate(c.key); return true; }
    // Z / X / C: none of them is a default combat key (R = spell slot 5 and S = move back used to pick these by accident)
    if (e.code === 'KeyZ') { this.reroll(); return true; }
    if (e.code === 'KeyX') { this.toggleBanish(); return true; }
    if (e.code === 'KeyC') { this.skip(); return true; }
    if (k === 'escape' && this.banishMode) { this.toggleBanish(); return true; }
    return false;
  }
}
