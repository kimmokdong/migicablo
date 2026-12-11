// Offer screen: renders Offer/OfferCard (sim contract) as ornate cards. Information only — never a recommendation.
// Keys: 1–4 choose · R reroll · B banish mode (then 1–4 / click) · S skip · Esc cancels banish mode.
import './offer.css';
import type { Offer, OfferCard, PlayerState } from '../sim/api';
import type { ElementId } from '../data/elements';
import { SPELLS, CAST_PROFILES } from '../data/spells/index';
import { PASSIVES } from '../data/passives';
import { h, frag, elUi, clear } from './dom';
import { t, formatLine, splitStatLine, spellName, passiveName, relicName, anyName, elementName, has } from '../i18n/index';
import { spellIcon, passiveIcon, relicIcon, uiIcon, poiIcon, elementIcon, patternIcon, spellPatternId, weatherIcon } from './icons';
import type { UiHooks } from './types';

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
    this.el.style.setProperty('--banish-icon', `url("data:image/svg+xml,${encodeURIComponent(uiIcon('banish', { color: '#ff6d8a', accent: '#ff2f6d' }))}")`);
  }

  get isOpen(): boolean { return !!this.offer; }

  /** Show / refresh / hide. Call every frame with sim.pendingOffer (cheap when unchanged). */
  sync(offer: Offer | null, player: PlayerState | null): void {
    this.player = player;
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
    this.offer = null; this.sig = ''; this.banishMode = false; this.resolving = false;
    this.el.classList.remove('on', 'banishing', 'legend', 'cursed');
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
    card.append(h('div', 'c-kind', { text: t(`offer.kind.${c.kind}`) }));
    if (c.kind === 'relic') card.append(h('div', 'c-rarity', { text: t(`offer.rarity.${c.rarity}`) }));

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
      const chip = h('span', 'el-chip', null, frag(elementIcon(e)), elementName(e));
      chip.style.setProperty('--c', elUi(e));
      chips.append(chip);
    }
    card.append(chips);
    // how the spell is cast (casting model v2): input model · aim · cost at the level this card gives
    if (SPELL_KINDS.has(c.kind)) {
      const prof = CAST_PROFILES[c.id];
      if (prof) {
        const li = Math.max(0, (c.toLevel || 1) - 1);
        const mana = Math.round(prof.mana[Math.min(li, prof.mana.length - 1)] ?? 0);
        const cost = prof.input === 'rapid' || mana <= 0 ? t('cast.free')
          : prof.input === 'channel' ? t('cast.manaPerSec', { n: mana }) : t('cast.mana', { n: mana });
        // evolve (sim M2): an evolution keeps its cell — say so; a tag that differs from the consumed spell is marked
        const from = c.kind === 'evolve' && c.consumes?.[0] ? CAST_PROFILES[c.consumes[0]] : undefined;
        const inCh = !!from && from.input !== prof.input, aimCh = !!from && from.aim !== prof.aim;
        const chg = t('cast.changed');
        card.append(h('div', 'c-cast', null,
          h('span', `c-cast-type in-${prof.input}${inCh ? ' changed' : ''}`, { text: t(`input.${prof.input}`), title: inCh ? chg : undefined }),
          h('span', `c-cast-aim${aimCh ? ' changed' : ''}`, { text: t(`aim.${prof.aim}`), title: aimCh ? chg : undefined }),
          h('span', prof.input === 'rapid' || mana <= 0 ? 'c-cast-free' : 'c-cast-mana', { text: cost }),
          from && !inCh && !aimCh ? h('span', 'c-cast-same', { text: t('cast.sameCell') }) : null));
      }
    }

    // level row
    const lvRow = h('div', 'c-lv');
    const max = this.maxLevelFor(c);
    if (c.kind === 'newSpell' || c.kind === 'newPassive' || c.kind === 'fuse' || c.kind === 'legendary' || c.kind === 'evolve' || c.kind === 'replaceSpell') {
      lvRow.append(h('span', 'new', { text: c.kind === 'newSpell' || c.kind === 'newPassive' ? t('offer.new') : `Lv.${c.toLevel}` }));
    } else if (c.kind === 'spellLevel' || c.kind === 'passiveLevel') {
      lvRow.append(h('span', null, { text: `Lv.${c.fromLevel}` }), h('span', 'arrow', { text: '→' }), h('span', 'to', { text: c.toLevel >= max ? 'MAX' : `Lv.${c.toLevel}` }));
    }
    if (max > 0 && c.kind !== 'relic' && c.kind !== 'special') {
      const pips = h('div', 'pips');
      for (let i = 0; i < max; i++) pips.append(h('i', i < c.fromLevel && c.kind !== 'evolve' ? 'pip on' : i < c.toLevel ? 'pip next' : 'pip'));
      lvRow.append(pips);
    }
    card.append(lvRow);
    card.append(h('div', 'divider'));

    // change lines
    const ul = h('ul', 'c-lines');
    for (const raw of c.lines) {
      const s = formatLine(raw);
      const key = raw.split('|')[0];
      const li = h('li');
      if (key.startsWith('stat.') || key.startsWith('bonus.')) {
        const sp = splitStatLine(s);
        li.className = 'stat';
        if (sp) li.append(h('span', null, { text: sp.label }), h('b', 'num', { text: sp.value }));
        else li.textContent = s;
      } else {
        li.textContent = s;
        if (key === 'card.mastery') li.className = 'mastery';
        else if (key.startsWith('card.curse')) li.className = 'curse';
        else if (key === 'card.fuse.consumes' || key === 'card.evolve.from') li.className = 'consumes';
        else if (key === 'card.replace.from') li.className = 'replace';
      }
      ul.append(li);
    }
    // a fusion that eats a rapid (0-mana) spell and does not give one back: the build loses its mana-free attack
    if ((c.kind === 'fuse' || c.kind === 'legendary') && c.consumes?.some((id) => CAST_PROFILES[id]?.input === 'rapid') && CAST_PROFILES[c.id]?.input !== 'rapid') {
      ul.append(h('li', 'warn', { text: t('card.fuse.loseRapid') }));
    }
    card.append(ul);

    // footer: pattern · partners · environment · matchups
    const foot = h('div', 'c-foot');
    let rows = 0;
    if (isSpell && SPELLS[c.id]) {
      const pid = spellPatternId(c.id);
      foot.append(h('div', 'row', null, frag(patternIcon(pid, { color: '#cbbfa8' })), h('span', 'lbl', { text: t(`pattern.${pid}`) })));
      rows++;
    }
    const syn = c.synergy;
    if (syn?.partners?.length && c.kind !== 'fuse' && c.kind !== 'evolve' && c.kind !== 'legendary') {
      const pr = h('div', 'partners');
      for (const id of syn.partners.slice(0, 4)) { const s = h('span', null, { html: spellIcon(id), title: spellName(id) }); pr.append(s); }
      foot.append(h('div', 'row', null, h('span', 'lbl', { text: t('offer.partners') }), pr));
      rows++;
    }
    if (syn?.env) {
      const wkey = syn.env.split('|')[0].split('.')[1];
      const icon = syn.env.startsWith('env.resonance') ? elementIcon((/element=(\w+)/.exec(syn.env)?.[1] ?? els[0] ?? 'fire') as ElementId) : weatherIcon(wkey, { color: '#cfe6ff' });
      foot.append(h('div', 'row env', null, frag(icon), h('span', null, { text: formatLine(syn.env) })));
      rows++;
    }
    if (syn?.favoured?.length || syn?.unfavoured?.length) {
      const tags = h('div', 'tags');
      for (const id of syn.favoured ?? []) tags.append(h('span', 'tag fav', null, frag(uiIcon('weak', { color: 'var(--weak)' })), anyName(id)));
      for (const id of syn.unfavoured ?? []) tags.append(h('span', 'tag unf', null, frag(uiIcon('resist', { color: 'var(--resist)' })), anyName(id)));
      foot.append(h('div', 'row', null, tags));
      rows++;
    }
    if (rows) card.append(foot);

    card.addEventListener('click', () => this.activate(c.key));
    card.addEventListener('mouseenter', () => { if (!this.resolving) { card.focus({ preventScroll: true }); this.sound('hover'); } });
    return card;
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

  onKey(e: KeyboardEvent): boolean {
    if (!this.offer) return false;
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
