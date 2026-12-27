import { ECHOES, lightStage, recordEcho } from '../data/echoes';
import { investedShards } from '../data/sanctuary';
import { WARD_INFO, PATTERN_KEYS, STRIKE_TIPS, PATTERN_TIPS } from '../data/calamities';
// In-run HUD. Built once per run; update() reads SimApi state and writes only what changed (LiveText/LiveBar).
// Layout: portrait+vitals top-left, clock top-centre, currencies+minimap+seals top-right, spell diamonds bottom-left,
// XP bar along the bottom. Centre stays clear except transient banners (upper third) and the interact prompt.
import './hud.css';
import { CRITICAL_HP, trailProgress, warningOpacity } from '../core/hitFeedback';
import { touchDevice } from './touch';
import './poi.css';
import type { SimApi, SimEvent, SpellSlotView, PoiView, GrowthOption } from '../sim/api';
import { cooldownFraction, nearestPoiIndex } from '../sim/api';
import { guiding, learned, remember } from './journey';
import { GuideLight } from './guideLight';
import { JourneyCoach } from './journeyCoach';
import type { WorldData } from '../world/types';
import type { ElementId } from '../data/elements';
import { SPELLS } from '../data/spells/index';
import { PASSIVES, MAX_PASSIVE_SLOTS, passiveCap } from '../data/passives';
import { h, frag, fmtTime, LiveText, LiveBar, LiveClass, elUi, pulseClass, clear } from './dom';
import { t, characterName, has, spellName } from '../i18n/index';
import { portraitSvg, spellIcon, passiveIcon, uiIcon, timeIcon, weatherIcon, elementIcon, poiIcon } from './icons';
import { Minimap } from './minimap';
import { playerPortraitImage } from './art';
import { saveStore } from './saveStore';
import type { WorldToScreen } from './damageNumbers';
import { setTip } from './tooltip';
import { SealObjective } from './objective';
import { Nameplates } from './nameplates';
import { legendTip } from './poiLegend';
import { arenaHint, arenaName } from './sealGuide';
import { ReactionHud } from './reactionHud';
import { SlotMorph, growthReady, type Growth } from './slotMorph';
import { GrowthMoment } from './growthMoment';
import { poiViewsOf, poiVerb, poiGives, poiReason, interactLabel, preloadPoiEmblems, poiEmblem } from './poiInfo';

import { MAX_SPELL_SLOTS as SLOTS } from '../data/balance';
import { OBJECTIVES, sealHpMultiplier } from '../data/director';
const SEALS_TOTAL = 5;
// 오른쪽 엄지로 누르는 버튼에는 동작만, 하단 안내에는 대상과 보상까지 표시한다.
const TOUCH_ACTION: Record<string, string> = {
  seal: '가동', core: '진입', chest: '열기', guardedChest: '열기', altar: '기도',
  crucible: '사용', cursedAltar: '조사', spring: '마시기', tablet: '해독', resCrystal: '깨기',
};
const COLLAPSE_WARN = 18 * 60, COLLAPSE = 20 * 60;
const TOAST_FIRST_N = 3;

export interface HudOptions { characterId: string; unlockedSlots?: number; }

interface SlotRefs { root: HTMLElement; icon: HTMLElement; lv: LiveText; pips: HTMLElement; cdVar: string; actVar: string; sig: string; cls: LiveClass; key: LiveText; cost: LiveText; fail: HTMLElement; countdown?: LiveText; }

export class Hud {
  readonly el: HTMLElement;
  readonly minimap = new Minimap();
  private sim: SimApi | null = null;
  private world: WorldData | null = null;
  private opts: HudOptions = { characterId: 'emberPilgrim' };

  // refs
  private readonly face = h('div', 'face');
  private lvBadge!: LiveText; private hpNum!: LiveText; private shNum!: LiveText;
  private hpBar!: HTMLElement; private hpFill!: LiveBar; private hpLag!: LiveBar; private shield!: LiveBar;
  private manaBar!: HTMLElement; private manaFill!: LiveBar; private manaNum!: LiveText;
  private morph!: SlotMorph; private growthCard!: GrowthMoment; private growthT = 0; private growthOpts: readonly GrowthOption[] | null = null; private growth: Growth[] = [];
  private manaGain!: HTMLElement; private manaReactLast = -1; private manaGainAcc = 0; private manaGainT = 0;
  /** key labels shown on the four spell slots (set by the game scene from its bindings) */
  slotKeys: string[] = ['LMB', 'RMB', 'Q', 'E'];
  /** key label shown in the interact prompt */
  interactKey = 'G'; dashKey = 'Space';
  readonly touchInteract = touchDevice ? h('button', 'touch-interact', { type: 'button', hidden: true, 'data-ui-click': true }) : null;
  private promptKey!: HTMLElement; private hint!: HTMLElement; private hintT = 0;
  private dashPips: Array<{ el: HTMLElement; fill: HTMLElement; last: number; cls: LiveClass }> = [];
  private time!: LiveText; private timeCls!: LiveClass; private inst!: HTMLElement; private instLast = -1;
  private env!: HTMLElement;
  private bossCue = h('div','boss-cue');
  private boss!: HTMLElement; private bossFill!: LiveBar; private bossLag!: LiveBar; private bossName!: LiveText; private bossPhases!: HTMLElement;
  private bossLagV = 1; private bossPhase = 1; private bossIdx = -1;
  private curShard!: LiveText; private curRe!: LiveText; private curBan!: LiveText;
  private curShardEl!: HTMLElement;
  private lastShard = -1;
  private map!: HTMLElement;
  private arenaHelp!: HTMLElement;
  private sealDias: Array<LiveClass> = []; private sealNum!: LiveText; private core!: HTMLElement; private coreCls!: LiveClass;
  private sealDiaEls: HTMLElement[] = []; private lastSeals = -1;
  readonly objective = new SealObjective();
  readonly plates = new Nameplates();
  private w2s: WorldToScreen | null = null;
  private readonly spirit: GuideLight;
  private coach?: JourneyCoach;
  private voices: { text:string; echo:boolean; wait:number; left:number }[] = [];
  private guidePoint = { x: 0, y: 0, visible: false };
  get journeyPace() { return this.coach?.pace ?? 1; }
  /** elemental reactions: slot cue, aim preview, first-time recipe, crowd labels, feed (reactionHud.ts) */
  rx!: ReactionHud;
  private slots: SlotRefs[] = [];
  private passives!: HTMLElement; private passSig = '';
  private xp!: HTMLElement; private xpFill!: LiveBar;
  private banner!: HTMLElement; private toasts!: HTMLElement;
  private prompt!: HTMLElement; private promptText!: LiveText; private promptSub!: LiveText; private promptIco!: HTMLElement;
  private promptOn = false; private promptOverride: string | null | undefined = undefined;
  private promptSig = ''; private promptId = -1; private promptKind = '';
  private vignette!: HTMLElement; private vigLast = -1;

  // state
  private hpLagStart = 1; private hpLagAge = 1; private lastHp = -1;
  private bannerQueue: Array<{ title: string; sub?: string; cls?: string }> = [];
  private bannerT = 0;
  private toastSeen = new Map<string, number>();
  private clock = 0;
  /** Optional low-HP hook: called with 0..1 intensity when it changes by > 0.05. */
  onLowHp: ((intensity: number) => void) | null = null;

  constructor() {
    this.el = h('div', 'hud hud-hidden');
    this.build();
    this.spirit = new GuideLight(this.el);
    this.rx = new ReactionHud(this.slots.map((s) => s.root));
    this.plates.el.after(this.rx.layer);
    this.el.append(this.rx.feed, this.rx.aim, this.rx.ground);
    this.arenaHelp.after(this.rx.learn);   // 봉인 목표 줄이 늘어나도 가리지 않게 바로 아래에 잇는다
    this.growthCard = new GrowthMoment(this.el, this.morph);
    this.el.append(this.growthCard.el);
  }

  private build(): void {
    const el = this.el;
    // ── defs (gradients for SVG strokes)
    el.append(frag(`<svg width="0" height="0" style="position:absolute"><defs>
      <linearGradient id="hud-ring-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6e3a8"/><stop offset="0.5" stop-color="#a88447"/><stop offset="1" stop-color="#d4b06a"/></linearGradient>
    </defs></svg>`));

    // ── top-left
    const tl = h('div', 'hud-tl');
    const portrait = h('div', 'hud-portrait');
    // portrait frame (the ultimate charge ring was removed with the ultimate — casting model v2)
    const ring = frag(`<svg class="ring" viewBox="0 0 104 104">
      <circle cx="52" cy="52" r="50.5" fill="none" stroke="url(#hud-ring-gold)" stroke-width="1.2"/>
      <circle class="track" cx="52" cy="52" r="46" fill="none" stroke-width="5"/>
      <circle cx="52" cy="52" r="42.5" fill="none" stroke="url(#hud-ring-gold)" stroke-width="1"/>
      ${[0, 90, 180, 270].map(a => `<path transform="rotate(${a} 52 52)" d="M52 0.5l2.6 2.6-2.6 2.6-2.6-2.6z" fill="#f6e3a8"/>`).join('')}
    </svg>`);
    const lv = h('div', 'lvbadge', { text: '1' });
    portrait.append(ring, this.face, h('i', 'pframe'), lv);   // pframe = portrait_frame.png (the SVG ring is the fallback)
    this.lvBadge = new LiveText(lv);
    const vit = h('div', 'hud-vitals');
    const nameRow = h('div', 'hud-namerow');
    const name = h('span', 'hud-name', { text: characterName(this.opts.characterId) });
    const hpNum = h('span', 'hud-hpnum shadowed');
    const hpTxt = h('span'); const shTxt = h('span', 'sh');
    hpNum.append(hpTxt, shTxt);
    nameRow.append(name, hpNum);
    this.hpNum = new LiveText(hpTxt); this.shNum = new LiveText(shTxt);
    this.hpBar = h('div', 'hud-bar');
    const lag = h('i', 'lag'), fill = h('i', 'fill'), sh = h('i', 'shield'), ticks = h('i', 'ticks');
    this.hpBar.append(lag, fill, sh, ticks);
    this.hpFill = new LiveBar(fill); this.hpLag = new LiveBar(lag); this.shield = new LiveBar(sh);
    const sub = h('div', 'hud-subrow');
    const dash = h('div', 'hud-dash');
    for (let i = 0; i < 3; i++) {
      const dp = h('div', 'dp'); const f = h('i'); dp.append(f); dash.append(dp);
      this.dashPips.push({ el: dp, fill: f, last: -1, cls: new LiveClass(dp) });
    }
    sub.append(dash);
    // mana (manual casting): thinner bar under the HP bar; hidden until the sim reports mana
    // (the number sits beside the bar, outside its clip-path, so it is not cut off)
    const manaRow = h('div', 'hud-manarow');
    this.manaBar = h('div', 'hud-bar hud-mana');
    const mfill = h('i', 'fill'); const mnum = h('span', 'mnum shadowed');
    this.manaBar.append(mfill); manaRow.append(this.manaBar, mnum); manaRow.style.display = 'none';
    this.manaFill = new LiveBar(mfill); this.manaNum = new LiveText(mnum);
    // reaction refund cue: "+n" rising beside the number + a brief glow on the bar (the reward for mixing elements)
    this.manaGain = h('span', 'mgain num shadowed'); manaRow.append(this.manaGain);
    vit.append(nameRow, this.hpBar, manaRow, sub);
    tl.append(portrait, vit);

    // ── top-centre
    const tc = h('div', 'hud-tc');
    const clock = h('div', 'hud-clock');
    const world = h('div', 'hud-world', { text: t('game.worldName') });
    const time = h('div', 'hud-time num', { text: '00:00' });
    this.time = new LiveText(time); this.timeCls = new LiveClass(time);
    this.inst = h('div', 'hud-inst');
    clock.append(world, time, this.inst);
    this.env = h('div', 'hud-env shadowed');
    tc.append(clock, this.env, this.objective.el);
    this.boss = h('div', 'hud-boss');
    const bname = h('div', 'bname'); this.bossName = new LiveText(bname);
    const bbar = h('div', 'bbar'); const blag = h('i', 'lag'), bfill = h('i', 'fill'); bbar.append(blag, bfill);
    this.bossFill = new LiveBar(bfill); this.bossLag = new LiveBar(blag);
    this.bossPhases = h('div', 'bphases');
    this.boss.append(bname, bbar, this.bossPhases, this.bossCue);

    // ── top-right
    const tr = h('div', 'hud-tr');
    const cur = h('div', 'hud-cur shadowed');
    const mk = (icon: string, small = false) => { const c = h('span', small ? 'c small' : 'c', null, frag(icon)); const v = h('span', 'num'); c.append(v); cur.append(c); return { c, v: new LiveText(v) }; };
    const re = mk(uiIcon('reroll', { color: '#cbbfa8' }), true); this.curRe = re.v;
    const ban = mk(uiIcon('banish', { color: '#cbbfa8' }), true); this.curBan = ban.v;
    const sha = mk(uiIcon('shard', { accent: '#b9a0ff' })); this.curShard = sha.v; this.curShardEl = sha.c;
    this.map = h('div', 'hud-map');
    this.map.append(this.minimap.canvas, frag(`<svg class="mapring" viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="97" fill="none" stroke="url(#hud-ring-gold)" stroke-width="2"/>
      <circle cx="100" cy="100" r="92" fill="none" stroke="#d4b06a" stroke-opacity=".45" stroke-width="1"/>
      ${Array.from({ length: 24 }, (_, i) => `<line transform="rotate(${i * 15} 100 100)" x1="100" y1="3.5" x2="100" y2="${i % 6 === 0 ? 9.5 : 6.5}" stroke="#d4b06a" stroke-opacity="${i % 6 === 0 ? 0.9 : 0.5}" stroke-width="1"/>`).join('')}
      <path d="M100 -4l6 9h-12z" fill="#f6e3a8"/><text x="100" y="21" text-anchor="middle" font-size="9" font-weight="700" fill="#f6e3a8" font-family="'AA Serif', serif">N</text>
      ${[90, 180, 270].map(a => `<path transform="rotate(${a} 100 100)" d="M100 0l3.5 3.5-3.5 3.5-3.5-3.5z" fill="#d4b06a"/>`).join('')}
    </svg>`));
    const seals = h('div', 'hud-seals shadowed');
    seals.append(h('span', 'sl', { text: t('hud.seals') }));
    const sn = h('span', 'sn num'); this.sealNum = new LiveText(sn); seals.append(sn);
    for (let i = 0; i < SEALS_TOTAL; i++) { const d = h('i', i < 3 ? 'sd req' : 'sd opt'); seals.append(d); this.sealDias.push(new LiveClass(d)); this.sealDiaEls.push(d); }
    this.core = h('span', 'core', { html: poiEmblem('core') }); this.coreCls = new LiveClass(this.core);
    seals.append(this.core);
    // minimap legend: hovering the map (outside a mark) explains every mark; marks open their own object tip
    this.map.append(this.minimap.hitLayer);
    setTip(this.map, () => legendTip(this.world));
    this.arenaHelp = h('div', 'arena-help shadowed', null, t('arena.compare'), h('kbd', null, { text: 'Esc' }));
    tr.append(cur, this.map, this.minimap.goal, seals, this.arenaHelp);
    this.el.append(this.minimap.arrow);

    // ── bottom-left
    const bl = h('div', 'hud-bl');
    this.plates.spellBar = bl;
    const slots = h('div', 'hud-slots');
    for (let i = 0; i < SLOTS; i++) {
      const root = h('div', 'slot empty');
      const wrap = h('div', 'sd-wrap');
      const icon = h('div', 'sicon');
      // 지속 시간은 마름모 바깥 테두리에, 재사용 대기는 아이콘 아래에 표시한다.
      wrap.append(h('i', 'glow'), h('i', 'run'), h('i', 'edge'), h('i', 'face'), icon, h('i', 'frame'));
      const meter = h('i', 'cd-meter', { 'aria-hidden': 'true' });
      const lvEl = h('div', 'lv');
      const pips = h('div', 'pips');
      const keyEl = h('div', 'skey shadowed'), costEl = h('div', 'scost shadowed');
      wrap.append(keyEl, costEl, h('i', 'sauto'));
      const failEl = h('div', 'sfail shadowed');   // why the last press did nothing (castFail)
      root.append(wrap, meter, lvEl, pips, failEl);
      slots.append(root);
      this.slots.push({ root, icon, lv: new LiveText(lvEl), pips, cdVar: '', actVar: '', sig: '#', cls: new LiveClass(root), key: new LiveText(keyEl), cost: new LiveText(costEl), fail: failEl });
      if (touchDevice) this.slots[i].countdown = new LiveText(meter);
    }
    this.passives = h('div', 'hud-passives');
    bl.append(slots, this.passives);
    if (this.touchInteract) bl.append(this.touchInteract);
    slots.style.position = 'relative';
    this.morph = new SlotMorph(this.slots.map((s) => s.root), slots);

    // ── xp
    this.xp = h('div', 'hud-xp');
    const xf = h('i', 'fill');
    this.xp.append(h('i', 'track'), xf, h('i', 'flash'), h('i', 'cap l'), h('i', 'cap r'));
    this.xpFill = new LiveBar(xf);

    // ── overlays
    this.vignette = h('div', 'hud-vignette');
    this.banner = h('div', 'hud-banner shadowed');
    this.toasts = h('div', 'hud-toasts');
    // interact prompt: [key] emblem verb / what it gives — or, when the object is near but cannot be used, why not
    this.prompt = h('div', 'hud-prompt shadowed');
    const pt = h('span', 'pt-main'), ps = h('span', 'pt-sub');
    this.promptKey = h('span', 'key', { text: this.interactKey });
    this.promptIco = h('span', 'pt-ico');
    this.prompt.append(this.promptKey, this.promptIco, h('span', 'pt-col', null, pt, ps));
    this.promptSub = new LiveText(ps);
    // controls hint: shown for the first seconds of every run (manual casting is new to the player)
    this.hint = h('div', 'hud-hint shadowed');
    this.promptText = new LiveText(pt);

    el.append(this.vignette, this.plates.el, this.objective.guide, tl, tc, this.boss, tr, bl, this.xp, this.banner, this.toasts, this.prompt, this.hint);
  }

  /** Call after slotKeys / interactKey … change (key rebinding). */
  refreshKeys(): void { this.promptKey.textContent = this.interactKey; this.plates.key = this.interactKey; this.promptSig = ''; this.buildHint(); }
  /** World → screen projection (the same one the damage numbers use) for nameplates and the seal guide arrow. */
  setWorldToScreen(fn: WorldToScreen | null): void { this.w2s = fn; }
  private buildHint(): void {
    this.hint.innerHTML = '';
    const k = this.slotKeys;
    const row = (keys: string[], text: string): void => { const r = h('span', 'hrow'); for (const key of keys) r.append(h('span', 'key', { text: key })); r.append(h('span', '', { text: text })); this.hint.append(r); };
    row(k.slice(), t('hint.cast')); row([this.dashKey], t('hint.dash')); row(['1–4'], t('hint.auto'));
  }

  refreshPortrait(): void {
    if (!this.sim) return;
    const img = playerPortraitImage(saveStore.meta.wardrobe.equipped);
    const fallback = () => frag(portraitSvg(this.opts.characterId));
    if (img) img.onerror = () => img.replaceWith(fallback());
    this.face.replaceChildren(img ?? fallback());
  }

  bind(sim: SimApi, world: WorldData, opts: HudOptions): void {
    this.sim = sim; this.world = world; this.opts = { ...this.opts, ...opts };
    this.promptKey.textContent = this.interactKey;
    this.spirit.hide();
    const active = sim.config?.chooseStarter && (guiding() || learned('portal'));
    if (active && guiding()) remember('portal');
    this.voices = [];
    this.spirit.orb.dataset.stage = String(lightStage(investedShards(saveStore.meta.research)));
    this.coach = sim.config?.chooseStarter ? new JourneyCoach(sim) : undefined;
    this.hintT = active || world.calamity.type==='echoCore' ? 0 : 28; this.buildHint();
    this.hint.classList.toggle('on', this.hintT > 0);
    this.minimap.bind(world);
    this.arenaHelp.hidden = !world.pois.some(p => p.arena);
    this.refreshPortrait();
    (this.el.querySelector('.hud-name') as HTMLElement).textContent = characterName(this.opts.characterId);
    const env = world.environment;
    clear(this.env);
    this.env.append(
      h('span', null, null, frag(timeIcon(env.timeOfDay, { color: '#cbbfa8', small: true })), t(`tod.${env.timeOfDay}`)),
      h('span', null, null, frag(weatherIcon(env.weather, { color: '#cbbfa8' })), t(`weather.${env.weather}`)),
      h('span', null, { style: `color:${elUi(env.resonance)}` }, frag(elementIcon(env.resonance)), t('hud.resonance', { element: env.resonance })),
    );
    preloadPoiEmblems(); this.core.innerHTML = poiEmblem('core'); this.objective.reset(); this.objective.refreshIcon(); this.plates.reset(); this.plates.refreshIcons();
    this.promptSig = ''; this.promptKind = ''; this.lastSeals = -1; this.plates.key = this.interactKey;
    this.toastSeen.clear(); this.rx.reset(); this.morph.reset(); this.growthCard.reset(); this.growthT = 0; this.manaReactLast = -1; this.manaGainT = 0; this.manaGain.classList.remove('on'); this.bannerQueue.length = 0; clear(this.banner); clear(this.toasts);
    this.hpLagAge = 1; this.lastHp = -1; this.passSig = ''; this.bossIdx = -1;
    this.vigLast = -1; this.vignette.style.opacity = '0'; this.vignette.classList.remove('pulse');
    for (const s of this.slots) s.sig = '#';
    this.el.classList.remove('hud-hidden');
  }
  unbind(): void { this.coach = undefined; this.spirit.hide(); this.sim = null; this.world = null; this.el.classList.add('hud-hidden'); }
  setVisible(v: boolean): void { this.el.classList.toggle('hud-hidden', !v || !this.sim); }
  /** Force the interact prompt (string), hide it (null), or return to automatic POI detection (undefined). */
  setInteractPrompt(text: string | null | undefined): void { this.promptOverride = text; }

  private trackFirstSeal = () => {
    if (!this.sim || !this.world || this.minimap.route.target >= 0) return false;
    const p = this.sim.player;
    const distance = (q: { x:number; z:number }) => Math.hypot(q.x-p.x, q.z-p.z);
    const goal = this.world.pois.filter(q => q.kind === 'seal' && q.arena).sort((a,b) => distance(a)-distance(b))[0];
    if (!goal) return false;
    this.minimap.route.select(this.world, goal);
    return true;
  };

  update(dt: number, playing = true): void {
    const sim = this.sim; if (!sim) return;
    this.clock += dt;
    const p = sim.player;
    const views = poiViewsOf(sim, this.world);
    if (this.coach && playing && !sim.pendingOffer && !sim.paused) {
      const cue = this.coach.tick(dt, this.trackFirstSeal, views);
      if (p.alive && !sim.bossActive) {
        const voice = !cue && this.voices[0];
        if (voice) {
          if (voice.wait > 0) voice.wait -= dt;
          else if ((voice.left -= dt) <= 0) this.voices.shift();
        }
        const speaking = voice && voice.wait <= 0 && voice.left > 0 ? voice : undefined;
        if (guiding() || cue || speaking) this.hint.classList.remove('on');
        this.spirit.say(cue?.text ?? speaking?.text ?? '', cue?.key, speaking?.echo);
        const pt = this.guidePoint, at = cue?.target ?? p;
        this.w2s?.(at.x, at.y + (at === p ? 2.25 : 0), at.z, pt);
        if (!pt.visible && at !== p) this.w2s?.(p.x,p.y+2.25,p.z,pt);
        if (pt.visible) this.spirit.fly(pt.x + (at === p ? 39 : 0), pt.y, 'px');
        else this.spirit.orb.hidden = true;
      } else this.spirit.hide();
    } else if (this.coach) this.spirit.hide();
    // portrait
    this.lvBadge.set(p.level);
    // HP
    const maxHp = Math.max(1, p.maxHp);
    const hpF = Math.max(0, p.hp) / maxHp;
    if (hpF < this.lastHp - .00001) {
      this.hpLagStart = this.lastHp;
      this.hpLagAge = 0;
    } else this.hpLagAge += dt;
    this.lastHp = hpF;
    const trail = Math.max(0, this.hpLagStart - hpF) * (1 - trailProgress(this.hpLagAge));
    this.hpFill.set(hpF); this.hpLag.set(hpF + trail); this.shield.set(p.shield / maxHp);
    this.hpNum.set(`${Math.ceil(Math.max(0, p.hp))} / ${Math.round(p.maxHp)}`);
    this.shNum.set(p.shield > 0.5 ? `+${Math.round(p.shield)}` : '');
    if (p.maxMana !== undefined && p.maxMana > 0) {
      const row = this.manaBar.parentElement!; if (row.style.display === 'none') row.style.display = '';
      this.manaFill.set((p.mana ?? 0) / p.maxMana); this.manaNum.set(`${Math.floor(p.mana ?? 0)}`);
      this.manaGainCue(dt, sim);
    }
    // 가장자리는 잔여 체력만 표시한다. 일반 피격과 보호막 흡수로는 번쩍이지 않는다.
    const lq = p.alive ? warningOpacity(hpF) : 0;
    this.vignette.classList.toggle('pulse', lq > 0 && hpF <= CRITICAL_HP);
    if (lq !== this.vigLast) {
      this.vigLast = lq; this.vignette.style.opacity = String(lq);
      this.onLowHp?.(lq);
    }
    // dash pips: first = current cooldown; show 1 pip per charge (dashCharges not in PlayerState → 1 by default)
    const charges = (p as unknown as { dashCharges?: number }).dashCharges ?? 1;
    for (let i = 0; i < this.dashPips.length; i++) {
      const d = this.dashPips[i];
      d.el.style.display = i < charges ? '' : 'none';
      const f = p.dashCooldownMax > 0 ? 1 - Math.min(1, p.dashCooldown / p.dashCooldownMax) : 1;
      const q = Math.round(f * 40);
      if (q !== d.last) { d.last = q; d.fill.style.transform = `scale(${q / 40})`; }
      d.cls.set('ready', f >= 1);
    }
    // clock
    const tm = sim.time;
    this.time.set(fmtTime(tm));
    const cin = typeof sim.collapseIn === 'number' ? sim.collapseIn : COLLAPSE - tm;
    this.timeCls.set('warn', cin <= COLLAPSE - COLLAPSE_WARN && cin > 0 && !sim.bossActive);
    this.timeCls.set('collapse', cin <= 0 && !sim.bossActive);
    if (sim.instability !== this.instLast) {
      this.instLast = sim.instability;
      clear(this.inst);
      if (sim.instability > 0) {
        this.inst.append(h('span', 'il', { text: t('hud.instability') }));
        for (let i = 0; i < Math.min(8, sim.instability); i++) this.inst.append(h('i', 'ip'));
      }
    }
    // currencies
    this.curRe.set(p.rerolls); this.curBan.set(p.banishes);
    this.curShard.set(p.shards);
    if (this.lastShard >= 0 && p.shards > this.lastShard) pulseClass(this.curShardEl, 'bump');
    this.lastShard = p.shards;
    // objects (sim.poiViews(), §9.4): seals row, seal objective, interact prompt, nameplates — all from the same views
    let chan = false, paused = false;
    for (const v of views) if (v.kind === 'seal') { if (v.state === 'channel') chan = true; else if (v.state === 'paused') paused = true; }
    this.sealNum.set(`${sim.sealsActivated}/${sim.sealsActivated > sim.sealsRequired ? SEALS_TOTAL : sim.sealsRequired}`);
    for (let i = 0; i < SEALS_TOTAL; i++) {
      this.sealDias[i].set('on', i < sim.sealsActivated);
      this.sealDias[i].set('chan', (chan || paused) && i === sim.sealsActivated);
      this.sealDias[i].set('paused', paused && !chan && i === sim.sealsActivated);
    }
    if (this.lastSeals >= 0 && sim.sealsActivated > this.lastSeals) { const d = this.sealDiaEls[sim.sealsActivated - 1]; if (d) pulseClass(d, 'got'); }
    this.lastSeals = sim.sealsActivated;
    this.coreCls.set('open', sim.coreOpen && !sim.bossActive);
    this.coreCls.set('boss', sim.bossActive);
    this.objective.update(dt, views, sim, this.w2s, this.world);
    // minimap
    this.minimap.update(dt, sim, this.map.clientWidth ? this.map.clientWidth * 0.904 : 160);
    // spell slots
    this.updateSlots(p.spells); this.morph.update(p.spells); this.growthCard.update(!!sim.pendingOffer);
    this.rx.keys = this.slotKeys;
    this.rx.update(dt, sim, this.w2s, this.el.classList.contains('dim'));
    this.updatePassives();
    // xp
    this.xpFill.set(p.xpNext > 0 ? p.xp / p.xpNext : 0);
    // boss
    this.updateBoss(dt);
    // banners
    if (this.bannerT > 0) this.bannerT -= dt;
    if (this.bannerT <= 0 && this.bannerQueue.length) this.showBanner(this.bannerQueue.shift()!);
    // prompt, then the nameplates (which stay compact for the object the prompt is about)
    this.plates.el.hidden = sim.bossActive;
    this.prompt.hidden = sim.bossActive;
    this.arenaHelp.hidden = sim.bossActive;
    this.updatePrompt(dt, sim.bossActive ? [] : views);
    this.plates.update(dt, views, sim, this.world, this.w2s, this.promptOn ? this.promptId : -1, this.el.classList.contains('dim'));
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hint.classList.remove('on'); }
  }

  /** Mana refunded by reactions (RunStats.manaIn.reaction, combat v3): accumulated over a short window and shown as
   *  "+n" beside the mana number with a glow on the bar. Regen / other sources stay silent. */
  private manaGainCue(dt: number, sim: SimApi): void {
    const cur = sim.stats?.manaIn?.reaction;
    if (cur === undefined) return;
    if (this.manaReactLast < 0 || cur < this.manaReactLast) { this.manaReactLast = cur; return; }
    const d = cur - this.manaReactLast; this.manaReactLast = cur;
    if (d >= 0.5) {
      this.manaGainAcc = this.manaGainT > 0 ? this.manaGainAcc + d : d;
      this.manaGainT = 1.1;
      this.manaGain.textContent = `+${Math.round(this.manaGainAcc)}`;
      this.manaGain.classList.remove('on'); void this.manaGain.offsetWidth; this.manaGain.classList.add('on');
      pulseClass(this.manaBar, 'gain');
    } else if (this.manaGainT > 0) { this.manaGainT -= dt; if (this.manaGainT <= 0) { this.manaGain.classList.remove('on'); this.manaGainAcc = 0; } }
  }
  private updateSlots(spells: SpellSlotView[]): void {
    const unlocked = this.opts.unlockedSlots ?? SLOTS;
    const p = this.sim!.player, mana = p.mana;
    const autoFrom = SLOTS - (p.autoSlots ?? 0);   // auto slots are the LAST positions (casting model v2)
    // growth options change only with levels / offers: re-read the sim's list a few times a second
    if ((this.growthT -= 1) <= 0) { this.growthT = 15; this.growthOpts = this.sim!.growthOptions?.() ?? null; }
    const growth = growthReady(spells, this.growth, this.growthOpts);
    for (let i = 0; i < SLOTS; i++) {
      const s = this.slots[i];
      const sp = spells[i];
      const sig = sp ? `${sp.id}|${sp.level}|${sp.tier}|${sp.mastered ? 1 : 0}|${growth[i] ?? ''}` : i >= unlocked ? 'locked' : 'empty';
      if (sig !== s.sig) {
        const wasSpell = s.sig.split('|')[0];
        const prevLv = +(s.sig.split('|')[1] ?? 0);
        s.sig = sig;
        this.renderSlot(s, sp, i >= unlocked, growth[i] ?? '');
        if (sp && (wasSpell !== sp.id || sp.level > prevLv) && wasSpell !== '#') pulseClass(s.root, 'flash');
      }
      const capable = sp ? !!sp.autoCapable : i >= autoFrom && i < unlocked;
      const charge = sp?.crystalCharge;
      s.cls.set('crystal-ready', charge === 3);
      if (charge !== undefined && s.pips.dataset.charge !== String(charge)) {
        s.pips.dataset.charge = String(charge);
        for (let j = 0; j < s.pips.children.length; j++) s.pips.children[j].classList.toggle('on', j < charge);
      }
      s.cls.set('autocap', capable);
      // 실제 대기 시간이 끝나야 색을 복구한다.
      const f = sp ? cooldownFraction(sp) : 0;
      s.cls.set('cooling', f > 0);
      s.countdown?.set(sp && f > 0 ? (sp.cooldown < 5 ? (Math.ceil(sp.cooldown * 10) / 10).toFixed(1) : Math.ceil(sp.cooldown)) : '');
      if (sp) {
        const v = (Math.ceil(f * 60) / 60).toFixed(3);
        if (v !== s.cdVar) { s.cdVar = v; s.root.style.setProperty('--cd', v); }
        const input = sp.input ?? 'tap', active = sp.active ?? 0, activeMax = sp.activeMax ?? 0;
        const channeling = input === 'channel' && active > 0, sustaining = input === 'sustained' && active > 0;
        // running ring: sustained = effect time left; channel = mana left at the current drain
        const af = (channeling || sustaining) && activeMax > 0 ? Math.min(1, active / activeMax) : 0;
        const av = (Math.round(af * 90) / 90).toFixed(3);
        if (av !== s.actVar) { s.actVar = av; s.root.style.setProperty('--act', av); }
        s.cls.set('channeling', channeling); s.cls.set('sustaining', sustaining); s.cls.set('inchan', input === 'channel');
        const cost = sp.manaCost ?? 0;
        s.key.set(this.slotKeys[i] ?? '');
        // cost label: channel = mana per second · sustained while running = seconds left · tap / sustained = mana per cast
        s.cost.set(input === 'channel' ? t('hud.perSec', { n: Math.round(sp.manaPerSec ?? 0) })
          : sustaining ? t('hud.secLeft', { n: Math.ceil(active) })
          : cost <= 0 ? '' : String(Math.round(cost)));   // rapid spells cost mana too (combat v3): shown like tap
        s.cls.set('auto', !!sp.auto);
        // a channel needs `manaCost` (MANA.channelMin) to START; once running it drains to 0 without the tint
        s.cls.set('nomana', cost > 0 && mana !== undefined && mana < cost && !channeling && !sustaining);
      } else {
        if (s.cdVar) { s.root.style.removeProperty('--cd'); s.cdVar = ''; }
        s.key.set(i < unlocked ? (this.slotKeys[i] ?? '') : ''); s.cost.set('');
        for (const c of ['auto', 'nomana', 'channeling', 'sustaining', 'inchan']) s.cls.set(c, false);
      }
    }
  }
  /** Number key on a slot position that is not an auto slot: say why nothing happened. */
  autoDenied(slot: number): void {
    const sl = this.slots[slot]; if (!sl) return;
    pulseClass(sl.root, 'deny'); sl.fail.textContent = t('hud.notAutoSlot'); pulseClass(sl.fail, 'on');
  }
  private renderSlot(s: SlotRefs, sp: SpellSlotView | undefined, locked: boolean, growth: Growth = ''): void {
    for (const c of ['empty', 'locked', 'mastered', 'evolved', 'fused', 'legendary', 'form', 'grow-evolve', 'grow-fuse']) s.cls.set(c, false);
    clear(s.pips);
    delete s.pips.dataset.charge;
    if (!sp) {
      s.cls.set(locked ? 'locked' : 'empty', true);
      s.icon.innerHTML = locked ? uiIcon('lock') : '';
      s.lv.set('');
      s.root.style.removeProperty('--c'); s.root.style.removeProperty('--c2');
      s.root.title = t(locked ? 'hud.lockedSlot' : 'hud.empty');
      return;
    }
    const els = sp.elements as ElementId[];
    s.root.style.setProperty('--c', elUi(els[0]));
    s.root.style.setProperty('--c2', elUi(els[1] ?? els[0]));
    s.icon.innerHTML = spellIcon(sp.id);
    const tier = sp.tier;
    if (tier === 1 || tier === 2) s.cls.set('evolved', true);
    else if (tier === 3) s.cls.set('fused', true);
    else if (tier === 4) s.cls.set('legendary', true);
    s.root.title = spellName(sp.id);
    if (tier >= 1) {
      // evolved / fused spells are ONE complete form (§9.8): no level, no pips — a form mark instead
      s.cls.set('form', true);
      if (sp.crystalCharge !== undefined) {
        for (let j = 0; j < 3; j++) s.pips.append(h('i', 'pip'));
      }
      s.lv.set(t(tier === 3 ? 'hud.formFused' : tier === 4 ? 'hud.formLegend' : 'hud.formEvolved'));
      return;
    }
    if (sp.mastered || sp.level >= sp.maxLevel) s.cls.set('mastered', true);
    // a mastered base spell that could evolve / fuse now says so (the offer does the rest)
    if (growth) s.cls.set(growth === 'evolve' ? 'grow-evolve' : 'grow-fuse', true);
    s.lv.set(growth ? t(growth === 'evolve' ? 'hud.canEvolve' : 'hud.canFuse') : sp.level >= sp.maxLevel ? 'MAX' : `Lv.${sp.level}`);
    for (let i = 0; i < sp.maxLevel; i++) s.pips.append(h('i', i < sp.level ? 'pip on' : 'pip'));
  }
  private updatePassives(): void {
    const ps = this.sim!.player.passives;
    let sig = '';
    for (const p of ps) sig += p.id + p.level + ',';
    if (sig === this.passSig) return;
    this.passSig = sig;
    clear(this.passives);
    for (let i = 0; i < MAX_PASSIVE_SLOTS; i++) {
      const p = ps[i];
      const max = p ? passiveCap(p.id, this.sim?.config.difficulty ?? 1) : 3;
      const el = h('div', p ? (p.level >= max ? 'ps max' : 'ps') : 'ps empty');
      el.append(h('i', 'pe'), h('i', 'pf'));
      if (p) { el.append(h('i', 'pi', { html: passiveIcon(p.id) }), h('span', 'pl', { text: String(p.level) })); el.title = PASSIVES[p.id]?.nameKo ?? p.id; }
      this.passives.append(el);
    }
  }

  private updateBoss(dt: number): void {
    const sim = this.sim!;
    if (!sim.bossActive) { if (this.boss.classList.contains('on')) this.boss.classList.remove('on'); this.bossIdx = -1; return; }
    const e = sim.enemies;
    if (this.bossIdx < 0 || this.bossIdx >= e.count || e.elite[this.bossIdx] < 3) {
      this.bossIdx = -1;
      let best = 0;
      for (let i = 0; i < e.count; i++) if (e.elite[i] >= 2 && e.maxHp[i] > best) { best = e.maxHp[i]; this.bossIdx = i; }
      if (this.bossIdx < 0) return;
    }
    if (!this.boss.classList.contains('on')) {
      this.boss.classList.add('on');

      this.bossLagV = 1;
      this.bossPhase = sim.bossArena?.phase ?? 1;   // 보스전 도중에 이어하면 국면 이벤트가 다시 오지 않는다
      this.renderPhases();
    }
    const warning = sim.fx.find(f => f.ownerId === 'shatteredGuardian' && f.phase === 0 && f.kind.startsWith('telegraph'));
    const wardText=(sim.bossWards ?? []).map(w=>WARD_INFO[w.key]?.[0]).filter(Boolean).join(' · ');
    const wardLine = this.boss.querySelector('.boss-ward-info') ?? this.boss.appendChild(h('div','boss-ward-info'));
    const active = sim.bossArena;
    const cal = active?.type || this.world?.calamity.type || 'shatteredGuardian';
    this.bossName.set((has('calamity.'+cal) ? t('calamity.'+cal) : t('calamity.shatteredGuardian'))+'  '+(active?.phase ?? 1)+'단계');
    const power = active && (active.type==='elementalEngine' || wardText.includes('원소의 장막')) ? t('element.'+active.element) : '';
    const shield = e.shield?.[this.bossIdx] ?? 0;
    const text = [power,active?.drill?'고유기 연습':wardText,shield>0?'보호막 '+Math.ceil(shield):''].filter(Boolean).join('  ·  ');
    if (wardLine.textContent!==text) wardLine.textContent=text;
    const strike=active?.strike;
    const hint = strike?.exposed ? '피스톤 고착 · 지금 반격하세요  +35%' :
      strike && strike.age<strike.end-.46 ? STRIKE_TIPS[strike.id] : warning ? (PATTERN_TIPS[PATTERN_KEYS[warning.data[13]-1]] || ['','돌진  ·  옆으로 회피','차원 도약  ·  낙하지점 이탈','붕괴의 인력  ·  바깥으로 대시','잔상 광선','차원문  ·  증원 소환','반사의 수정 · 옆으로 회피','잔상 폭발 · 자리 이탈'][warning.data[12]]
      || (warning.kind === 'telegraphCone' ? '회전 광선  ·  시작선 주의' : warning.kind === 'telegraphRing' ? '충격파  ·  청록색 틈으로 이동' : '파편 낙하  ·  이동 유지')) : '';
    if (this.bossCue.textContent !== hint) this.bossCue.textContent = hint;
    const i = this.bossIdx;
    const f = Math.max(0, e.hp[i]) / Math.max(1, e.maxHp[i]);
    this.bossLagV += (f - this.bossLagV) * Math.min(1, dt * 2.5);
    if (this.bossLagV < f) this.bossLagV = f;
    this.bossFill.set(f); this.bossLag.set(this.bossLagV);
  }
  private renderPhases(): void {
    clear(this.bossPhases);
    for (let i = 1; i <= 3; i++) this.bossPhases.append(h('i', i < this.bossPhase ? 'pp done' : i === this.bossPhase ? 'pp current' : 'pp'));
  }

  /** The prompt is the truth: it shows only where pressing interact works (PoiView.interactRadius) and says what will
   *  happen; an object in reach that cannot be used shows why instead of a dead key. */
  private updatePrompt(dt: number, views: readonly PoiView[]): void {
    let on = false;
    let usable = false;
    const key = interactLabel(this.interactKey, dt);
    if (this.promptOverride !== undefined) {
      if (this.promptOverride) { this.setPrompt(`o|${this.promptOverride}|${key}`, '', this.promptOverride, '', true, key, false); on = true; }
      this.promptId = -1;
    } else if (this.sim) {
      const p = this.sim.player;
      const best = views[nearestPoiIndex(views, p.x, p.z)];
      this.promptId = best ? best.id : -1;
      if (best) {
        const ctx = { sim: this.sim, world: this.world };
        if (best.usable) {
          usable = true;
          const arena = this.world?.pois.find(p => p.id === best.id)?.arena?.kind;
          const main = arena ? t('arena.start', { name: arenaName(arena) }) : poiVerb(best.kind);
          const ward = this.sim?.bossWards?.find(w=>w.seal===best.id);
          const sub = ward && WARD_INFO[ward.key] ? WARD_INFO[ward.key][0]+' 제거 · '+WARD_INFO[ward.key][1] : arena ? arenaHint(arena) + '  ·  ' + poiGives(best, ctx) : poiGives(best, ctx);
          this.setPrompt(`u|${best.kind}|${main}|${sub}|${key}`, best.kind, main, sub, true, key, false);
          on = true;
        } else {
          const why = poiReason(best, ctx);
          const sub = best.reason === 'poi.guarded' ? poiGives(best, ctx) : best.reason === 'poi.crucibleEmpty' ? t('poi.crucibleEmptySub') : '';
          if (why) { this.setPrompt(`r|${best.kind}|${why}|${sub}`, best.kind, why, sub, false, key, true); on = true; }
        }
      }
    }
    if (on !== this.promptOn) { this.promptOn = on; this.prompt.classList.toggle('on', on); if (!on) this.promptSig = ''; }
    if (this.touchInteract && this.touchInteract.hidden === usable) this.touchInteract.hidden = !usable;
  }
  private setPrompt(sig: string, kind: string, main: string, sub: string, showKey: boolean, key: string, blocked: boolean): void {
    if (sig === this.promptSig) return;
    this.promptSig = sig;
    this.promptText.set(main); this.promptSub.set(sub);
    this.promptKey.textContent = key;
    this.promptKey.style.display = showKey ? '' : 'none';
    if (kind !== this.promptKind) { this.promptKind = kind; this.promptIco.innerHTML = kind ? poiEmblem(kind) : ''; }
    if (this.touchInteract && kind && !blocked) {
      this.touchInteract.setAttribute('aria-label', main);
      this.touchInteract.replaceChildren(h('span', 'touch-emblem', { html: poiEmblem(kind), 'aria-hidden': true }), TOUCH_ACTION[kind] ?? '사용');
    }
    this.prompt.classList.toggle('blocked', blocked);
    this.prompt.classList.toggle('has-sub', !!sub);
    if (this.promptOn) pulseClass(this.prompt, 'swap');
  }

  // ── events ───────────────────────────────────────────────────────────────────────
  handleEvent(e: SimEvent): void {
    const taught = this.coach?.observe(e);
    switch (e.t) {
      case 'levelUp': pulseClass(this.xp, 'lvup'); break;
      case 'playerHit': if (e.amount > e.absorbed) pulseClass(this.hpBar, 'hit'); break;
      case 'castFail': {
        const reason: string = (e as { reason?: string }).reason ?? 'mana';
        if (reason === 'mana') pulseClass(this.manaBar, 'hit');
        const sl = this.slots[e.slot];
        if (sl) { pulseClass(sl.root, 'deny'); sl.fail.textContent = t(`castFail.${reason}`); pulseClass(sl.fail, 'on'); }
        break;
      }
      case 'announce': {
        const danger = e.key.startsWith('announce.collapse');
        const minor = e.key === 'announce.relic' || e.key === 'announce.crucibleEmpty';
        if (e.key === 'announce.runStart') break;   // the briefing card covers it
        if (e.key === 'announce.coreOpen') break;   // shown (as danger) by the seal 'done' handler below — not twice
        // 보스 전용 이벤트가 국면 표시와 안내 문구를 함께 갱신한다.
        if (e.key === 'announce.bossIntro' || e.key === 'announce.bossPhase') break;
        if(e.key==='announce.wardRemoved') {
          const info=WARD_INFO[String(e.params?.ward)];
          if(info) this.banner_(info[0]+' 해제','재앙의 능력이 사라졌습니다.','');
          break;
        }
        if (!has(e.key)) break;                     // never show a raw i18n key as a banner (e.g. announce.sealInsight)
        this.banner_(t(e.key, e.params), has(`${e.key}.sub`) ? t(`${e.key}.sub`, e.params) : undefined, danger ? 'danger' : minor ? 'minor' : '');
        break;
      }
      case 'reaction': this.rx.onReaction(e, this.sim?.enemies ?? null, taught !== 'recipe'); break;
      case 'seal':
        // progress / pause / resume are read from poiViews() every frame (objective panel); only the moments get banners
        if (e.stage === 'start') {
          const v = poiViewsOf(this.sim, this.world).find((x) => x.id === e.poi);
          this.banner_(t('objective.start'), t('objective.startSub', { n: Math.round(v?.secondsTotal || 25) }), '');
        } else if (e.stage === 'done') {
          const req = this.sim?.sealsRequired ?? 3;
          const optional = e.count > req;
          const sub = e.count > OBJECTIVES.wardRevealAt ? 'announce.sealDone.ward'
            : e.count === OBJECTIVES.wardRevealAt && e.count < req ? 'announce.sealDone.chooseWard'
            : 'announce.sealDone.sub';
          const kind = this.world?.pois.find(p=>p.id===e.poi)?.arena?.kind;
          if (kind && this.coach) {
            if (!saveStore.meta.story?.echoes.includes(kind)) saveStore.updateMeta(m=>recordEcho(m,kind));
            this.voices.push({text:ECHOES[kind],echo:true,wait:1.5,left:5.5});
          }
          if (e.count===req) this.voices.push({text:'등불이 이어졌어! 이제 중심 마력 기관으로 갈 수 있어. 남은 봉인을 풀면 결계도 약해져.',echo:false,wait:2,left:6});
          this.banner_(t('announce.sealDone', { n: e.count, req: optional ? SEALS_TOTAL : req }),
            t(sub, {
              elite: sealHpMultiplier('elite', e.count),
              warden: sealHpMultiplier('warden', e.count),
            }), '');
          if (e.count === req) this.banner_(t('announce.coreOpen'), t('announce.coreOpen.sub'), 'danger');
        }
        break;
      case 'poi':
        // object states come from poiViews(); only map reveals (echo tablets) are event-driven
        if (e.state === 'revealed') this.minimap.revealPoi(e.poi);
        break;
      case 'boss':
        if (e.stage === 'intro') { this.bossPhase = e.phase; this.renderPhases(); if (this.world?.calamity.type==='echoCore') this.banner_('잔향의 핵', '…우리 이름도 기억해 줘.', 'danger');
          else this.banner_(t('announce.bossIntro'), t('announce.bossIntro.sub'), 'danger'); }
        else if (e.stage === 'phase') { this.bossPhase = e.phase; this.renderPhases(); this.banner_(t('announce.bossPhase', { n: e.phase }), undefined, 'danger minor'); }
        else if (e.stage === 'defeated') this.banner_(this.world?.calamity.type==='echoCore' ? '잔향이 고요해졌다' : t('announce.bossDefeated'), undefined, '');
        break;
      case 'spellChange':
        this.growthT = 0;   // growth options changed with the spell set
        if (e.change === 'master') this.banner_(t('announce.mastered', { id: spellName(e.spellId) }), undefined, 'minor');
        else if (e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary') {
          // the spike: a centre title card, then the icon flies into its slot and the slot transforms (growthMoment.ts)
          this.growthCard.enqueue(e.change, e.spellId, e.slot, e.removedSlot);
        }
        break;
      default: break;
    }
  }

  banner_(title: string, sub?: string, cls?: string): void {
    if (this.bannerQueue.length > 4) this.bannerQueue.shift();
    this.bannerQueue.push({ title, sub, cls });
  }
  private showBanner(b: { title: string; sub?: string; cls?: string }): void {
    clear(this.banner);
    const bn = h('div', `bn ${b.cls ?? ''}`);
    bn.append(h('div', 'bt gold-text', { text: b.title }));
    if (!b.cls?.includes('minor')) bn.append(h('div', 'divider'));
    if (b.sub) bn.append(h('div', 'bs', { text: b.sub }));
    this.banner.append(bn);
    this.bannerT = b.cls?.includes('minor') ? 1.6 : 2.6;
  }
  /** Reaction toast: only the first few times per kind (GDD §6). */
  toast(kind: string, key: string, element?: ElementId): void {
    const n = this.toastSeen.get(kind) ?? 0;
    if (n >= TOAST_FIRST_N) return;
    this.toastSeen.set(kind, n + 1);
    if (this.toasts.childElementCount >= 4) this.toasts.firstElementChild?.remove();
    const tt = h('div', 'tt');
    if (element) { tt.style.setProperty('--c', elUi(element)); tt.append(frag(elementIcon(element))); }
    tt.append(h('span', null, { text: t(key) }));
    this.toasts.append(tt);
    setTimeout(() => tt.remove(), 2700);
  }
}
