import { recordReturn } from '../data/echoes';
import { portrait, touchDevice } from './touch';
import { WARD_INFO, FORMS } from '../data/calamities';
import { reactionInfo, reactionName } from './reactionInfo';
import { SPELLS } from '../data/spells';
import { spellName } from '../i18n/index';
// GameUI — the single entry point the game scene talks to. Plain DOM over the WebGL canvas.
//
//   const ui = new GameUI(document.getElementById('ui')!, hooks);
//   ui.setScreen('title');                      // menus
//   ui.bindRun(sim, world, { characterId, difficulty });  ui.setScreen('briefing');
//   per frame: ui.handleEvents(sim.drainEvents()); ui.update(dt);
//   ui.setWorldToScreen((x, y, z, out) => { …project with the camera… });
//
// Offers are shown automatically from sim.pendingOffer and resolved through hooks.onOfferChoice / onReroll /
// onBanish / onSkip. Escape / Tab in-run calls hooks.onPause(true) and opens the pause screen.
import type { SimApi, SimEvent } from '../sim/api';
import type { WorldData } from '../world/types';
import { ELEMENT_IDS, type ElementId } from '../data/elements';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import { ENEMY_TYPES } from '../data/enemies';
import { installTheme, setUiScale } from './theme';
import { h, prefersReducedMotion } from './dom';
import { setLang, t } from '../i18n/index';
import { saveStore } from './saveStore';
import { finishRun } from './cloud';
import { awardRun } from './progression';
import type { RunMemo } from './runSave';
import { Hud } from './hud';
import { OfferView } from './offer';
import { installTooltip, type Tooltip } from './tooltip';
import { setStatApi } from './statView';
import { legendPanel } from './poiLegend';
import { DamageNumbers, type WorldToScreen } from './damageNumbers';
import { SCREENS, setLoadingProgress } from './screens/index';
import type { Screen, ScreenCtx, RunContext, EndInfo } from './screens/types';
import type { UiHooks, ScreenId, Settings } from './types';

export type { UiHooks, ScreenId, Settings, StartRunOptions } from './types';
export type { WorldToScreen } from './damageNumbers';
export { saveStore } from './saveStore';

const IN_RUN_OVERLAYS = new Set<ScreenId>(['pause', 'settings']);
const HISTORY_CAP = 20;

export interface BindRunOptions { characterId?: string; difficulty?: number; elementPool?: ElementId[]; unlockedSlots?: number; memo?: RunMemo; }

interface StackEntry { id: ScreenId; screen: Screen; params?: Record<string, unknown>; }

export class GameUI {
  readonly root: HTMLElement;
  readonly hud = new Hud();
  private tip!: Tooltip;
  readonly offer: OfferView;
  readonly damage = new DamageNumbers();
  private screensLayer: HTMLElement;
  private stack: StackEntry[] = [];
  private run: RunContext | null = null;
  private end: EndInfo | null = null;
  private ctx: ScreenCtx;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private codexKills = new Map<string, number>();
  private codexSeen = new Set<string>();
  private codexFlushT = 0;
  private discoveries = 0;
  private reward(kind: 'spell' | 'reaction', id: string): boolean {
    if (!saveStore.discoverReward(kind, id)) return false;
    this.discoveries++;
    const note = document.createElement('div');
    note.className = 'discovery-reward';
    note.textContent = '✦ ' + (kind === 'spell' ? spellName(id) : reactionName(id)) + ' 발견 · 기억의 파편 +1';
    this.hud.el.querySelector('.discovery-reward')?.remove();
    this.hud.el.append(note);
    setTimeout(() => note.remove(), 2600);
    return true;
  }
  private pad = { prev: [] as boolean[], axisT: 0 };
  private fsT = 0;
  private keyHandler = (e: KeyboardEvent) => this.handleKey(e);
  /** When true (default), runEnd events open the gameover/victory screen after a short beat. */
  autoEndScreens = true;

  constructor(container: HTMLElement, readonly hooks: UiHooks) {
    installTheme();
    this.root = h('div', 'ui-root');
    container.append(this.root);
    this.offer = new OfferView(hooks, (c) => this.sound(c));
    this.screensLayer = h('div', 'layer ui-screens');
    const dmgLayer = h('div', 'layer');
    dmgLayer.append(this.damage.canvas);
    this.root.append(dmgLayer, this.hud.el, this.offer.el, this.screensLayer);
    this.tip = installTooltip(this.root);
    this.ctx = {
      hooks,
      nav: { show: (id, params, push) => this.setScreen(id, params, push), back: () => this.back() },
      getRun: () => this.run,
      getEnd: () => this.end,
      settings: () => saveStore.settings,
      applySettings: (p) => this.applySettings(p),
      sound: (c) => this.sound(c),
      pending: { characterId: DEFAULT_CHARACTER, difficulty: 0 },
    };
    this.applySettings({}, false);
    window.addEventListener('keydown', this.keyHandler);
  }

  // ── Screens ──────────────────────────────────────────────────────────────────────
  get screen(): ScreenId { return this.stack.length ? this.stack[this.stack.length - 1].id : this.run ? 'hud' : 'none'; }

  /** Show a screen. 'hud' / 'none' clear every menu. `push` keeps the current screen underneath (back() returns). */
  setScreen(id: ScreenId, params?: Record<string, unknown>, push = false): void {
    if (id === 'hud' || id === 'none') { this.clearStack(); this.refreshHud(); return; }
    const f = SCREENS[id];
    if (!f) { console.warn('[ui] unknown screen', id); return; }
    if (!push) this.clearStack();
    else for (const s of this.stack) s.screen.el.style.display = 'none';
    let screen: Screen;
    try { screen = f(this.ctx, params); }
    catch (err) { console.error(err); if (id !== 'error') this.showError(err); return; }
    screen.el.dataset.screen = id;
    // pause: show just the seal guide under the menu
    if (id === 'pause' && this.run) screen.el.querySelector('.pause-left')?.append(legendPanel(this.run.world, this.run.sim, this.hud.minimap.route));
    this.stack.push({ id, screen, params });
    this.screensLayer.append(screen.el);
    this.refreshHud();
    this.focusFirst(screen.el);
  }
  back(): void {
    const top = this.stack.pop();
    if (top) { top.screen.dispose?.(); top.screen.el.remove(); }
    const nt = this.stack[this.stack.length - 1];
    if (nt) { nt.screen.el.style.display = ''; this.focusFirst(nt.screen.el); }
    else if (this.run) this.hooks.onPause?.(false);
    this.sound('back');
    this.refreshHud();
  }
  private clearStack(): void {
    for (const s of this.stack) { s.screen.dispose?.(); s.screen.el.remove(); }
    this.stack.length = 0;
  }
  private refreshHud(): void {
    const inRun = !!this.run && this.stack.every(s => IN_RUN_OVERLAYS.has(s.id));
    this.hud.setVisible(inRun);
    this.offer.el.style.visibility = this.stack.length && !this.stack.every(s => IN_RUN_OVERLAYS.has(s.id)) ? 'hidden' : '';
  }

  showLoading(progress = 0, stepKey?: string): void {
    if (this.screen !== 'loading') this.setScreen('loading', { progress, step: stepKey });
    setLoadingProgress(progress, stepKey);
  }
  showError(err: unknown): void {
    const e = err as { message?: string; stack?: string };
    this.setScreen('error', { message: e?.message ?? String(err), stack: e?.stack ?? '' });
  }

  // ── Run binding ──────────────────────────────────────────────────────────────────
  bindRun(sim: SimApi, world: WorldData, opts: BindRunOptions = {}): void {
    const characterId = opts.characterId ?? sim.config?.characterId ?? this.ctx.pending.characterId;
    const difficulty = opts.difficulty ?? sim.config?.difficulty ?? this.ctx.pending.difficulty;
    const pool = opts.elementPool ?? (sim.elementPool?.length ? sim.elementPool : derivePool(world, characterId));
    this.run = { sim, world, elementPool: [...pool], characterId, difficulty };
    setStatApi(sim);
    this.end = null;
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
    this.hud.bind(sim, world, { characterId, unlockedSlots: opts.unlockedSlots });
    this.damage.clearAll();
    this.codexKills.clear(); this.codexSeen.clear(); this.discoveries = opts.memo?.discoveries ?? 0;
    if (opts.memo) this.hud.minimap.restore(opts.memo);
    this.codexReactSeen = { ...(sim.stats?.reactionCounts ?? {}) };
    // 최종장은 별도 입구가 있다. 같은 시드를 일반 모험으로 다시 열면 재앙이 달라진다.
    if (world.calamity.type !== 'echoCore') saveStore.updateMeta(m => { m.lastSeed = world.seed; });
    this.refreshHud();
  }
  /** 이어하기에 전투와 함께 저장할 화면 쪽 기록. */
  runMemo(): RunMemo { return { discoveries: this.discoveries, ...this.hud.minimap.memo }; }
  unbindRun(): void {
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
    this.flushCodex();
    this.run = null;
    setStatApi(null);
    this.hud.unbind();
    this.offer.hide();
    this.damage.clearAll();
    this.refreshHud();
  }
  setWorldToScreen(fn: WorldToScreen | null): void { this.damage.setWorldToScreen(fn); this.hud.setWorldToScreen(fn); }
  setInteractPrompt(text: string | null | undefined): void { this.hud.setInteractPrompt(text); }
  /** Low-HP intensity callback (0..1), e.g. for a post-processing vignette or heartbeat audio. */
  set onLowHp(fn: ((intensity: number) => void) | null) { this.hud.onLowHp = fn; }
  /** Show a HUD banner manually (i18n'd strings). */
  announce(title: string, sub?: string, danger = false): void { this.hud.banner_(title, sub, danger ? 'danger' : ''); }

  // ── Per frame ────────────────────────────────────────────────────────────────────
  update(dt: number): void {
    this.pollGamepad(dt);
    const run = this.run;
    if (run) {
      this.hud.update(dt, this.screen === 'hud');
      setStatApi(run.sim);
      this.offer.sync(run.sim.pendingOffer, run.sim.player, run.sim.stats ?? null, !!run.sim.config?.chooseStarter);
      this.hud.el.classList.toggle('dim', this.offer.isOpen);
      this.codexFlushT += dt;
      if (this.codexFlushT > 15) { this.codexFlushT = 0; this.flushCodex(); }
    }
    if ((this.fsT -= dt) <= 0) { this.fsT = 1; this.damage.remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; }
    this.damage.update(dt);
    this.tip.update();
    const top = this.stack[this.stack.length - 1];
    top?.screen.update?.(dt);
  }

  handleEvents(events: SimEvent[]): void {
    if (!events.length) return;
    this.damage.handleEvents(events);
    for (const e of events) {
      this.hud.handleEvent(e);
      switch (e.t) {
        case 'spellChange':
          this.discover(e.spellId);
          if (e.change === 'master') saveStore.updateCodex(c => { if (!c.mastered.includes(e.spellId)) c.mastered.push(e.spellId); });
          break;
        case 'cast': if (!this.codexSeen.has(e.spellId)) this.discover(e.spellId); break;
        case 'kill': {
          const id = ENEMY_TYPES[e.enemyType]?.id;
          if (id) this.codexKills.set(id, (this.codexKills.get(id) ?? 0) + 1);
          break;
        }
        case 'reaction':
          if (reactionInfo(e.kind) && this.reward('reaction', e.kind)) this.codexReactSeen[e.kind] = 1;
          break;
        case 'runEnd': this.onRunEnd(e.victory); break;
        default: break;
      }
    }
  }

  private discover(id: string): void {
    if (!id || this.codexSeen.has(id)) return;
    this.codexSeen.add(id);
    if (SPELLS[id]) this.reward('spell', id);
  }
  /** reactionCounts already written to the codex (per run: deltas since the last flush). */
  private codexReactSeen: Record<string, number> = {};
  /** 도감과 처치 수를 저장한다. 이어하기 저장 직전에도 불러 두 번 세거나 빠뜨리지 않게 한다. */
  flushCodex(): void {
    // reactions: add what this run triggered since the last flush (discovery = count > 0 in the reaction codex)
    const rc = this.run?.sim.stats.reactionCounts;
    if (rc) {
      const add: Array<[string, number]> = [];
      for (const [id, n] of Object.entries(rc)) { if (n > 0 && reactionInfo(id) && this.reward('reaction', id)) this.codexReactSeen[id] = 1;
        const d = n - (this.codexReactSeen[id] ?? 0); if (d > 0) add.push([id, d]); }
      if (add.length) {
        this.codexReactSeen = { ...rc };
        saveStore.updateCodex(c => { c.reactions ??= {}; for (const [id, d] of add) c.reactions[id] = (c.reactions[id] ?? 0) + d; });
      }
    }
    if (!this.codexKills.size) return;
    const kills = new Map(this.codexKills);
    this.codexKills.clear();
    saveStore.updateCodex(c => { for (const [id, n] of kills) c.enemies[id] = (c.enemies[id] ?? 0) + n; });
  }

  private onRunEnd(victory: boolean): void {
    const run = this.run; if (!run) return;
    this.flushCodex();
    const s = run.sim.stats;
    saveStore.updateMeta(m => {
      const result = awardRun(m, {
        victory, difficulty: run.difficulty, seals: s.sealsActivated, kills: s.kills, seconds: s.time,
        collected: run.sim.player.shards, hasIce: run.sim.player.spells.some(v => v.elements.includes('ice')),
      });
      this.end = {
        victory, seed: run.world.seed, stats: s, player: run.sim.player, world: run.world, elementPool: run.elementPool,
        shardsEarned: result.shards + this.discoveries, rewardSummary: result.summary + ` · 첫 발견 +${this.discoveries}`, unlocked: result.unlocked, characterId: run.characterId, difficulty: run.difficulty,
      };
      recordReturn(m, run.world.calamity.type, victory);
      m.runs++; m.totalKills += s.kills;
      if (run.world.calamity.type !== 'echoCore') m.lastSeed = run.world.seed;
      if (victory) { m.wins++; if (!m.bestWinTime || s.time < m.bestWinTime) m.bestWinTime = s.time; }
      m.history.unshift({ seed: run.world.seed, characterId: run.characterId, difficulty: run.difficulty, victory, time: s.time, level: s.level, kills: s.kills, date: Date.now() });
      if (m.history.length > HISTORY_CAP) m.history.length = HISTORY_CAP;
    });
    if (this.end) void finishRun(this.end);
    if (this.autoEndScreens) {
      this.endTimer = setTimeout(() => { this.offer.hide(); this.setScreen(victory ? 'victory' : 'gameover'); }, victory ? 2200 : 1400);
    }
  }
  /** Inject an end-of-run summary directly (sandbox / tests / game-driven end flow). */
  setEndInfo(info: EndInfo): void { this.end = info; }

  // ── Settings ─────────────────────────────────────────────────────────────────────
  get settings(): Settings { return saveStore.settings; }
  applySettings(patch: Partial<Settings>, notify = true): void {
    const s = Object.keys(patch).length ? saveStore.setSettings(patch) : saveStore.settings;
    setUiScale(s.uiScale);
    setLang(s.language);
    this.root.classList.toggle('no-keyhints', !s.keyHints);
    this.root.classList.toggle('reduced-motion', prefersReducedMotion());
    this.root.classList.toggle('reduce-flash', s.flashReduction);
    this.damage.enabled = s.damageNumbers;
    if (!s.damageNumbers) this.damage.clearAll();
    if (notify) this.hooks.onSettingsChanged?.(s);
  }

  // ── Input: keyboard + gamepad, spatial focus navigation ─────────────────────────
  private sound(cue: string): void { this.hooks.onUiSound?.(cue); }

  private gate: HTMLDialogElement | null = null;
  askCore(reply: (yes: boolean) => void): void {
    const boss=this.run?.world.calamity;
    const wards=this.run?.sim.bossWards ?? [];
    const dialog = this.gate = h('dialog', 'core-confirm', { 'aria-labelledby':'core-heading' },
      h('div','caption',{text:'◆  '+ (boss?t('calamity.'+boss.type)+' · '+t('element.'+boss.aspect):'중심 기관') +'  ◆'}),
      h('h2',null,{id:'core-heading',text:'재앙에 도전하시겠습니까?'}),
      h('p',null,{text:'결계가 닫히면 전투가 끝날 때까지 탐험할 수 없습니다.'}),
      h('p','caption',{text:'남은 경험치는 자동으로 흡수합니다. 소환된 적은 경험치를 주지 않습니다.'}),
      boss ? h('div','core-wards',null,
        h('b',null,{text:FORMS[boss.type]?.hint ?? ''}),
        h('div','caption',{text:wards.length?'남은 결계 '+wards.length+'개 · 결계마다 최대 체력 +4%':'모든 결계 해제'}),
        ...wards.map(({key})=>h('p',null,{text:(WARD_INFO[key]?.[0] ?? '결계')+'  ·  '+(WARD_INFO[key]?.[1]??'')}))) : null,
      h('div','core-actions',null,
        h('button','btn',{text:'더 탐험하기',onclick:()=>dialog.close()}),
        h('button','btn btn-primary',{text:'진입하기',onclick:()=>dialog.close('go')})));
    dialog.onclose = () => {
      dialog.remove(); this.gate = null;
      reply(dialog.returnValue === 'go');
    };
    this.root.append(dialog);
    dialog.showModal();
  }

  /** 전투를 멈추고 일시정지 화면을 연다. */
  pause(): void {
    if (!this.run || this.screen !== 'hud' || this.gate || this.offer.isOpen || this.run.sim.pendingOffer || this.end) return;
    this.hooks.onPause?.(true);
    this.setScreen('pause');
  }

  handleKey(e: KeyboardEvent): void {
    if (portrait?.matches) return;
    if (this.gate) {
      const btns = this.gate.querySelectorAll('button');
      if (e.key === 'Escape') this.gate.close();
      else if (e.key === 'ArrowLeft') btns[0].focus();
      else if (e.key === 'ArrowRight') btns[1].focus();
      else if (e.key === 'Enter' || e.key === ' ') (this.gate.querySelector('button:focus') as HTMLButtonElement)?.click();
      else return;
      e.preventDefault(); return;
    }
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && (target as HTMLInputElement).type !== 'range';
    const top = this.stack[this.stack.length - 1];
    const arrow = e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    // offers sit above the HUD but below in-run overlays
    if (this.offer.isOpen && (!top)) {
      if (this.offer.onKey(e)) { e.preventDefault(); return; }
      if (arrow) { this.moveFocus(this.offer.el, e.key); e.preventDefault(); }
      return;
    }
    if (top) {
      if (typing && e.key !== 'Escape' && e.key !== 'Enter') return;
      if (top.screen.onKey?.(e)) { e.preventDefault(); return; }
      if (top.id === 'sanctuary') return;
      if (arrow && !typing) { this.moveFocus(top.screen.el, e.key); e.preventDefault(); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.back(); }
      return;
    }
    if (this.run && (e.key === 'Escape' || e.key === 'Tab')) {
      e.preventDefault();
      this.pause();
    }
  }

  private focusFirst(container: HTMLElement): void {
    requestAnimationFrame(() => {
      const el = container.querySelector<HTMLElement>('[data-autofocus]:not([disabled])') ?? container.querySelector<HTMLElement>('[data-nav]:not([disabled])');
      if (!touchDevice || !el?.dataset.tip) el?.focus({ preventScroll: true });
    });
  }
  /** Move focus to the nearest [data-nav] element in the arrow direction (rect-centre based). */
  moveFocus(container: HTMLElement, key: string): void {
    const items = Array.from(container.querySelectorAll<HTMLElement>('[data-nav]:not([disabled])')).filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const cur = document.activeElement as HTMLElement | null;
    if (!cur || !items.includes(cur)) { items[0].focus({ preventScroll: false }); return; }
    const r0 = cur.getBoundingClientRect();
    const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
    const dx0 = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    const dy0 = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      const along = dx * dx0 + dy * dy0;
      if (along <= 2) continue;
      const across = Math.abs(dx * dy0) + Math.abs(dy * dx0);
      const score = along + across * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) { best.focus({ preventScroll: false }); this.sound('hover'); }
  }

  private pollGamepad(dt: number): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find(p => p && p.connected);
    if (!gp) return;
    const pressed = gp.buttons.map(b => b.pressed);
    const edge = (i: number) => pressed[i] && !this.pad.prev[i];
    const fire = (key: string, code = key) => this.handleKey(new KeyboardEvent('keydown', { key, code }));
    const menuOpen = (this.stack.length > 0 && this.screen !== 'sanctuary') || this.offer.isOpen;
    if (menuOpen) {
      if (edge(0)) (document.activeElement as HTMLElement | null)?.click();
      if (edge(1)) fire('Escape');
      if (edge(2) && this.offer.isOpen) fire('z', 'KeyZ');
      if (edge(3) && this.offer.isOpen) fire('x', 'KeyX');
      // offer extras: Select / Back = 내 상태 panel, RB / LB = step through the focused card's terms
      if (edge(8) && (this.offer.isOpen || this.stack[this.stack.length - 1]?.id === 'pause')) fire('Tab');
      if (edge(5) && this.offer.isOpen) fire('f', 'KeyF');
      if (edge(4) && this.offer.isOpen) this.handleKey(new KeyboardEvent('keydown', { key: 'F', code: 'KeyF', shiftKey: true }));
      if (edge(12)) fire('ArrowUp'); if (edge(13)) fire('ArrowDown'); if (edge(14)) fire('ArrowLeft'); if (edge(15)) fire('ArrowRight');
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
      this.pad.axisT -= dt;
      if ((Math.abs(ax) > 0.6 || Math.abs(ay) > 0.6) && this.pad.axisT <= 0) {
        this.pad.axisT = 0.22;
        fire(Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'ArrowRight' : 'ArrowLeft') : (ay > 0 ? 'ArrowDown' : 'ArrowUp'));
      } else if (Math.abs(ax) < 0.3 && Math.abs(ay) < 0.3) this.pad.axisT = 0;
    }
    if (edge(9)) fire('Escape');
    this.pad.prev = pressed;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.keyHandler);
    this.clearStack();
    this.unbindRun();
    this.root.remove();
  }
}

/** Fallback element pool when the sim doesn't expose one: 7 of 10, always incl. resonance + character element. */
function derivePool(world: WorldData, characterId: string): ElementId[] {
  const must = new Set<ElementId>([world.environment.resonance, CHARACTERS[characterId]?.element ?? 'fire']);
  let hsh = 2166136261;
  for (const ch of world.seed) hsh = Math.imul(hsh ^ ch.charCodeAt(0), 16777619);
  const rest = ELEMENT_IDS.filter(e => !must.has(e));
  const out = [...must];
  while (out.length < 7 && rest.length) {
    hsh = Math.imul(hsh ^ (hsh >>> 13), 2246822507) >>> 0;
    out.push(rest.splice(hsh % rest.length, 1)[0]);
  }
  return ELEMENT_IDS.filter(e => out.includes(e));
}

export function uiText(key: string, params?: Record<string, string | number>): string { return t(key, params); }
