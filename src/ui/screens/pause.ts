// Pause menu (with build overview) and settings.
import { h, elUi, fmtNum, fmtTime } from '../dom';
import { t, spellName, passiveName, relicName } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { guiding, journeyEnabled, setJourney } from '../journey';
import { spellIcon, passiveIcon, relicIcon, uiIcon, weatherIcon, timeIcon, elementIcon } from '../icons';
import { fullscreenButton } from '../fullscreen';
import { breakdown, damageBar, damageLegend, damageTip, leadingReaction } from '../damageView';
import { setTip } from '../tooltip';
import { WORLD_LAWS } from '../../data/worldLaws';
import { navBtn, backBtn, escBack, pips, pagedSection } from './common';
import type { ScreenFactory, ScreenCtx } from './types';
import { StatusPanel } from '../statusPanel';
import type { Settings } from '../types';
import { QUALITY_LEVELS, type GraphicsMode } from '../../core/graphics';
import { RELICS } from '../../data/relics';
import { MAX_PASSIVE_SLOTS, passiveCap } from '../../data/passives';
import { ACTIONS, BIND, DEFAULT_KEYS, bindable, keyDiff, keyLabel, keyMap, rebind, type ActionId } from '../../core/bindings';
import { touchDevice } from '../touch';

export const pauseScreen: ScreenFactory = (ctx) => {
  const run = ctx.getRun();
  const resume = () => { ctx.sound('confirm'); ctx.hooks.onPause?.(false); ctx.nav.show('hud'); };
  const menu = h('nav', 'pause-menu');
  const mi = (label: string, fn: () => void, extra?: HTMLElement | null, auto = false, disabled = false) => {
    const b = h('button', 'menu-item', { 'data-nav': '', type: 'button', 'data-autofocus': auto || undefined, disabled: disabled || undefined },
      h('span', 'menu-label', { text: label }), extra ?? null);
    b.addEventListener('click', fn);
    menu.append(b);
    return b;
  };
  mi(t('pause.resume'), resume, h('span', 'key', { text: 'Esc' }), true);
  // 내 상태 (the offer screen's panel): player numbers with breakdowns, the run record per spell
  let panelOpen = false;
  const panel = new StatusPanel(() => togglePanel(false));
  const togglePanel = (open = !panelOpen) => {
    if (!run || open === panelOpen) return;
    panelOpen = open;
    ctx.sound('toggle');
    panel.el.classList.toggle('open', open);
    el.classList.toggle('sp-open', open);
    if (open) {
      panel.render(run.sim.player, run.sim.stats, true);
      if (!touchDevice) requestAnimationFrame(() => panel.firstRow()?.focus({ preventScroll: true }));
    }
    else statusBtn.focus({ preventScroll: true });
  };
  panel.rerender = () => { if (run) panel.render(run.sim.player, run.sim.stats, true); };
  const statusBtn = mi(t('panel.pauseKey'), () => togglePanel(), h('span', 'key', { text: 'Tab' }), false, !run);
  mi(t('pause.settings'), () => { ctx.sound('confirm'); ctx.nav.show('settings', undefined, true); });
  if (guiding()) {
    const skip = mi('첫 여정 안내 건너뛰기', () => { setJourney(false); ctx.nav.back(); });
    skip.classList.add('journey-skip');
  }
  const screenMode = fullscreenButton('menu-item');
  menu.append(screenMode.button);
  const confirm = h('div', 'pause-confirm hidden', null,
    h('div', 'pause-confirm-text', { text: t('pause.abandonConfirm') }),
    h('div', 'pause-confirm-btns', null,
      navBtn(t('common.cancel'), () => { confirm.classList.add('hidden'); abandon.focus(); }, 'btn btn-s'),
      navBtn(t('pause.abandon'), () => { ctx.sound('confirm'); ctx.hooks.onAbandon?.(); }, 'btn btn-s btn-danger')));
  const abandon = mi(t('pause.abandon'), () => { confirm.classList.remove('hidden'); (confirm.querySelector('button') as HTMLButtonElement)?.focus(); });
  abandon.classList.add('danger');
  menu.append(confirm);

  const build = h('div', 'build-body');
  let refreshBuild: (() => void) | null = null, bindSig = BIND.slots.join();
  if (run) {
    const p = run.sim.player;
    // Spell rows: click one, then another, to swap their slots (= which button casts them); the right-hand toggle is
    // that slot POSITION's auto-cast and exists only on unlocked auto slots (casting model v2: the flag stays with the row
    // index when spells are swapped). Both go straight to the sim (rules: docs/GAME_DESIGN.md, CASTING MODEL v2 box).
    const spells = h('div', 'build-spells');
    let picked = -1;
    const renderSpells = (focus = -1): void => {
      const stats = run.sim.stats;
      const record = run.sim.runRecord?.();
      const data = p.spells.map(s => breakdown(stats, s.id, s.damageDealt));
      const total = Math.max(1, ...data.map(d => d.total));
      spells.replaceChildren();
      const autoFrom = BIND.slots.length - (p.autoSlots ?? 0);
      for (let i = 0; i < BIND.slots.length; i++) {
        const s = p.spells[i];
        const keyTag = h('span', 'build-key key', { text: touchDevice ? String(i + 1) : keyLabel(BIND.slots[i] ?? '') });
        if (!s) {
          spells.append(h('div', 'build-spell-wrap', null,
            h('div', 'build-spell empty', null, keyTag, h('span', 'build-dia empty'), h('span', 'caption', { text: t('hud.empty') })),
            i >= autoFrom ? h('span', 'build-auto-need caption', { text: t('pause.autoSlot') }) : null));
          continue;
        }
        const d = data[i];
        const c = elUi(s.elements[0]);
        const c2 = elUi(s.elements[1] ?? s.elements[0]);
        const row = h('button', `build-spell tier${s.tier}${s.mastered ? ' mastered' : ''}${picked === i ? ' picked' : ''}`, { 'data-nav': '', type: 'button', style: `--c:${c};--c2:${c2}` },
          keyTag,
          h('span', 'build-dia', { html: spellIcon(s.id) }),
          h('div', 'build-spell-main', null,
            h('div', 'build-spell-top', null,
              h('span', 'build-spell-name display', { text: spellName(s.id) }),
              s.tier ? h('span', 'build-tier caption', { text: t(`codex.tier.${s.tier}`) }) : null,
              s.input ? h('span', `build-input caption in-${s.input}`, { text: `${t(`input.${s.input}`)} · ${t(`aim.${s.aim ?? 'direction'}`)}` }) : null,
              h('span', 'dmg-leading', { text: leadingReaction(stats, s.id) }),
              h('span', 'dmg-ratio num', { text: `반응 ${fmtNum(d.reaction)} · ${d.percent}%` }),
              s.tier >= 1 ? h('span', 'build-complete caption', { text: t('form.complete') }) : pips(s.level, s.maxLevel)),
            h('div', 'build-dmg', null,
              damageBar(d, total), h('span', 'num build-dmg-v', { text: fmtNum(d.total) }))));
        setTip(row, () => damageTip(stats, s.id, d, record?.spells.find(r => r.id === s.id)));
        row.addEventListener('click', () => {
          if (picked < 0) { picked = i; ctx.sound('tick'); renderSpells(i); return; }
          if (picked !== i) { run.sim.swapSlots?.(picked, i); ctx.sound('confirm'); } else ctx.sound('tick');
          picked = -1; renderSpells(i);
        });
        const capable = s.autoCapable ?? i >= autoFrom;
        let auto: HTMLElement;
        if (capable) {
          auto = h('button', `build-auto${s.auto ? ' on' : ''}`, { 'data-nav': '', type: 'button', title: touchDevice ? '이 칸의 마법을 자동 시전합니다. 직접 조준하면 그 방향을 따릅니다.' : t('pause.autoHint') }, t(s.auto ? 'pause.autoOn' : 'pause.autoOff'));
          auto.addEventListener('click', () => { run.sim.setAutoCast?.(i, !p.spells[i]?.auto); ctx.sound('tick'); renderSpells(); auto.blur(); });
        } else auto = h('span', 'build-auto-need caption', { text: t('pause.autoNeed') });
        spells.append(h('div', 'build-spell-wrap', null, row, auto));
        if (focus === i) queueMicrotask(() => row.focus());
      }
    };
    renderSpells();
    refreshBuild = () => { const sig = BIND.slots.join(); if (sig !== bindSig) { bindSig = sig; renderSpells(); } };
    const passives = h('div', 'build-icons');
    for (let i = 0; i < MAX_PASSIVE_SLOTS; i++) {
      const ps = p.passives[i];
      passives.append(ps
        ? h('div', 'build-chip', { 'data-tip': `passive:${ps.id}@${ps.level}` }, h('span', 'build-chip-ico', { html: passiveIcon(ps.id) }),
            h('div', null, null, h('div', 'build-chip-name', { text: passiveName(ps.id) }), pips(ps.level, passiveCap(ps.id, run.sim.config.difficulty))))
        : h('div', 'build-chip empty', null, h('span', 'build-chip-ico'), h('span', 'caption', { text: t('hud.empty') })));
    }
    const relics = h('div', 'build-relics build-loot');
    if (!p.relics.length) relics.append(h('span', 'caption', { text: t('pause.noRelics') }));
    for (const r of p.relics) {
      const rar = RELICS[r.id]?.rarity ?? 0;
      relics.append(h('div', `build-relic r${rar}`, { 'data-tip': 'relic:' + r.id }, h('span', 'build-relic-ico', { html: relicIcon(r.id) }), h('span', 'build-relic-name', { text: relicName(r.id) })));
    }
    const env = run.world.environment;
    build.append(
      h('div', 'build-head', null, h('div', 'panel-title gold-text', { text: t('pause.build') }),
        h('div', 'build-meta', null,
          touchDevice && h('span', 'build-meta-i', { text: '파편 ' + p.shards }),
          h('span', 'build-meta-i', { html: `<span class="ico-inline">${uiIcon('timer')}</span>${fmtTime(run.sim.time)}` }),
          h('span', 'build-meta-i', { html: `<span class="ico-inline">${timeIcon(env.timeOfDay, { small: true })}</span>${t('tod.' + env.timeOfDay)}` }),
          h('span', 'build-meta-i', { html: `<span class="ico-inline">${weatherIcon(env.weather)}</span>${t('weather.' + env.weather)}` }),
          h('span', 'build-meta-i seed', { text: run.world.seed }))),
      h('div', 'divider'),
      h('div', 'section-title', null, t('pause.spells'), damageLegend()),
      spells,
      h('div', 'caption build-swap-hint', { text: t('pause.swapHint') }),
      h('div', 'section-title', { text: t('pause.passives') }), passives,
      ...pagedSection(t('pause.relics'), relics, 10));
    if (run.sim.worldLaws?.length) {
      const laws = h('div', 'build-relics');
      for (const id of run.sim.worldLaws) {
        const { element, interval } = WORLD_LAWS[id];
        const title = t(`law.${id}`), icon = elementIcon(element), accent = elUi(element);
        const chip = h('span', 'build-relic build-law', { 'data-nav': '', tabindex: '0', style: `--rc:${accent}` },
          h('span', 'build-relic-ico', { html: icon }), title);
        laws.append(setTip(chip, () => ({ title, icon, accent, kicker: t('term.worldLaw'),
          body: [t(`law.${id}.d`)], foot: t('law.interval', { n: interval }) })));
      }
      build.append(h('div', 'section-title', { text: t('term.worldLaw') }), laws);
    }
  }
  const el = h('div', 'screen pause-screen', null, h('div', 'backdrop'),
    h('div', 'pause-left', null, h('div', 'pause-title display gold-text', { text: t('pause.title') }), h('div', 'rule'), menu),
    h('div', 'pause-build plate ornate', null, build), panel.el);
  return {
    el,
    dispose: screenMode.dispose,
    update: () => refreshBuild?.(),   // key labels follow a rebinding made in settings
    onKey: (e) => {
      if (e.key === 'Tab') { if (!e.repeat) togglePanel(); return true; }
      if (e.key === 'Escape' && panelOpen) { togglePanel(false); return true; }
      if (e.key === 'Escape') {
        if (!confirm.classList.contains('hidden')) { confirm.classList.add('hidden'); abandon.focus(); return true; }
        resume(); return true;
      }
      return false;
    },
  };
};

/** Ends a key capture in progress (settings › controls); null when idle. */
let stopCapture: (() => void) | null = null;

// ── Settings ─────────────────────────────────────────────────────────────────────────────
type Tab = 'controls' | 'graphics' | 'audio' | 'gameplay' | 'interface' | 'data';
export const settingsScreen: ScreenFactory = (ctx, params) => {
  let tab: Tab = (params?.tab as Tab) ?? 'graphics';
  const body = h('div', 'settings-body scroll');
  const tabs = h('div', 'tabs settings-tabs');
  const TABS: Tab[] = ['graphics', 'audio', 'controls', 'gameplay', 'interface', 'data'];
  const tabEls = TABS.map((k) => {
    const b = h('button', 'tab', { 'data-nav': '', type: 'button', 'data-autofocus': k === tab || undefined }, t(`settings.tab.${k}`));
    b.addEventListener('click', () => { tab = k; ctx.sound('tick'); render(); });
    tabs.append(b);
    return b;
  });
  const set = (patch: Partial<Settings>) => { ctx.applySettings(patch); };

  function render(): void {
    tabEls.forEach((b, i) => b.classList.toggle('active', TABS[i] === tab));
    body.replaceChildren(...rows(ctx, tab, set, render));
    body.scrollTop = 0;
  }
  render();
  const screenMode = fullscreenButton('btn btn-s');
  const p = h('div', 'panel ornate settings-panel', null,
    h('div', 'panel-header', null, h('div', 'panel-title gold-text', { text: t('settings.title') }), h('div', 'divider')),
    tabs, h('div', 'rule settings-rule'), body,
    h('div', 'panel-footer', null, backBtn(ctx), screenMode.button));
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx), dispose: () => { stopCapture?.(); screenMode.dispose(); } };
};

function rows(ctx: ScreenCtx, tab: Tab, set: (p: Partial<Settings>) => void, rerender: () => void): HTMLElement[] {
  const s = ctx.settings();
  const row = (label: string, control: HTMLElement, desc?: string) =>
    h('div', 'set-row', null, h('div', 'set-label', null, h('span', null, { text: label }), desc ? h('span', 'caption set-desc', { text: desc }) : null), h('div', 'set-ctl', null, control));
  const seg = <T extends string | boolean>(opts: Array<[T, string]>, cur: T, fn: (v: T) => void) => {
    const g = h('div', 'seg');
    for (const [v, label] of opts) {
      const b = h('button', v === cur ? 'active' : '', { 'data-nav': '', type: 'button' }, label);
      b.addEventListener('click', () => { fn(v); ctx.sound('tick'); g.querySelectorAll('button').forEach((x) => x.classList.remove('active')); b.classList.add('active'); });
      g.append(b);
    }
    return g;
  };
  const toggle = (cur: boolean, fn: (v: boolean) => void) => seg<boolean>([[true, t('common.on')], [false, t('common.off')]], cur, fn);
  const slider = (v: number, min: number, max: number, step: number, fmt: (v: number) => string, fn: (v: number) => void) => {
    const wrap = h('div', 'set-slider');
    const inp = h('input', 'slider', { 'data-nav': '', type: 'range', min, max, step, value: v });
    const out = h('span', 'set-val num', { text: fmt(v) });
    const fill = () => inp.style.setProperty('--fill', `${((+inp.value - min) / (max - min)) * 100}%`);
    fill();
    inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); fill(); fn(+inp.value); });
    wrap.append(inp, out);
    return wrap;
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  switch (tab) {
    case 'graphics': {
      const modes: GraphicsMode[] = ['auto', ...QUALITY_LEVELS];
      const status = (mode: GraphicsMode) => mode === 'auto'
        ? `${t('settings.automatic')} · ${t(`settings.preset.${ctx.hooks.currentQuality?.() ?? 'high'}`)}`
        : mode === 'very-low' || mode === 'low' || mode === 'medium' ? t(`settings.${mode}`) : t('settings.manual');
      const preset = row(t('settings.preset'), seg<GraphicsMode>(modes.map((p) => [p, t(`settings.preset.${p}`)]), s.graphics, (v) => {
        set({ graphics: v });
        preset.querySelector('.set-desc')!.textContent = status(v);
      }), status(s.graphics));
      preset.classList.add('graphics-presets');
      return [
        preset,
        row(t('settings.resScale'), slider(s.resolutionScale, 0.5, 1, 0.05, pct, (v) => set({ resolutionScale: v }))),
        row(t('settings.flashReduce'), toggle(s.flashReduction, (v) => set({ flashReduction: v }))),
      ];
    }
    case 'controls': {
      const help = touchDevice ? [
        ['이동 · 대시', '왼쪽 스틱을 같은 방향으로 빠르게 두 번 미세요. 이동 중에는 스틱을 중앙으로 당겼다가 다시 밀어도 됩니다.'],
        ['자동 조준', '마법을 누르면 이동과 관계없이 가장 가까운 적을 겨눕니다. 주변에 적이 없으면 마지막으로 이동한 방향을 향합니다. 연사와 집중은 꾹 누르세요.'],
        ['직접 조준', '마법을 끌어 방향과 거리를 정하세요. 단발과 지속은 손을 떼면 시전하고 × 위에서 놓으면 취소합니다.'],
        ['화면 거리', '빈 곳에서 두 손가락을 벌리면 가까워지고 모으면 멀어집니다.'],
        ['상호작용', '봉인이나 상자에 가까이 가면 마법 버튼 옆에 금빛 버튼이 나타납니다. 왼손으로 이동하면서 오른손으로 누르세요.'],
        ['일시정지', '두 줄 버튼을 누르면 주문 위치를 바꾸거나 해금한 칸의 자동 시전을 켤 수 있습니다.'],
      ].map(([label, text]) => h('div', 'touch-help', null, h('b', null, null, label), text)) : [];
      // Click a key button, then press the new key / mouse button / wheel notch. A key already in use swaps places.
      let map = keyMap(s.keys);
      const note = h('div', 'caption bind-note', { text: t('bind.hint') });
      const grid = h('div', 'bind-grid');
      const btns = new Map<ActionId, HTMLElement>();
      const paint = (): void => { for (const a of ACTIONS) { const b = btns.get(a)!; b.textContent = keyLabel(map[a]); b.classList.toggle('changed', map[a] !== DEFAULT_KEYS[a]); b.classList.remove('listening'); } };
      const commit = (m: typeof map): void => { map = m; set({ keys: keyDiff(m) }); paint(); };
      const hint = (warn = false): void => { note.textContent = t(warn ? 'bind.reserved' : 'bind.hint'); note.classList.toggle('warn', warn); };
      const listen = (a: ActionId): void => {
        stopCapture?.();
        const b = btns.get(a)!; b.classList.add('listening'); b.textContent = t('bind.listen'); hint();
        const since = performance.now();
        // Whatever the captured press goes on to produce (the click of a mouse button, the context menu of the right
        // button, the activation of a focused button by Space) is swallowed until that button / key is released.
        const block = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation(); };
        const BLOCKED = ['click', 'auxclick', 'contextmenu', 'dblclick'] as const;
        const unblock = (): void => { for (const n of BLOCKED) removeEventListener(n, block, true); };
        const unblockAfter = (release: 'mouseup' | 'keyup' | null): void => {
          let done = false;
          const fin = (): void => { if (done) return; done = true; if (release) removeEventListener(release, onRelease, true); setTimeout(unblock, 80); };
          const onRelease = (): void => fin();
          if (release) { addEventListener(release, onRelease, true); setTimeout(fin, 4000); } else fin();
        };
        const take = (code: string, e: Event, release: 'mouseup' | 'keyup' | null): void => {
          e.preventDefault(); e.stopImmediatePropagation();
          if (code === 'Escape') { end(); unblockAfter('keyup'); paint(); hint(); return; }
          if (!bindable(code)) { hint(true); return; }
          end(); unblockAfter(release); commit(rebind(map, a, code)); hint(); ctx.sound('confirm');
        };
        const kd = (e: KeyboardEvent): void => { if (!e.repeat) take(e.code, e, 'keyup'); else { e.preventDefault(); e.stopImmediatePropagation(); } };
        const md = (e: MouseEvent): void => {
          // pressing another control (back, a tab, reset, another key button) means "never mind": cancel and let it act
          const other = (e.target as HTMLElement | null)?.closest?.('button, a, input');
          if (other && other !== b) { end(); unblock(); paint(); hint(); return; }
          // second half of a double-click on the key button itself: swallow it, keep listening
          if (other === b && performance.now() - since < 400) { e.preventDefault(); e.stopImmediatePropagation(); return; }
          take('Mouse' + e.button, e, 'mouseup');
        };
        const wh = (e: WheelEvent): void => { if (e.deltaY !== 0) take(e.deltaY < 0 ? 'WheelUp' : 'WheelDown', e, null); };
        const end = (): void => {
          removeEventListener('keydown', kd, true); removeEventListener('mousedown', md, true); removeEventListener('wheel', wh, true);
          stopCapture = null;
        };
        addEventListener('keydown', kd, true); addEventListener('mousedown', md, true); addEventListener('wheel', wh, { capture: true, passive: false });
        for (const n of BLOCKED) addEventListener(n, block, true);
        stopCapture = () => { end(); unblock(); paint(); };
      };
      for (const a of ACTIONS) {
        const b = h('button', 'keybind', { 'data-nav': '', type: 'button' });
        b.addEventListener('click', () => { ctx.sound('tick'); listen(a); });
        btns.set(a, b);
        grid.append(h('div', 'bind-row', null, h('span', 'bind-label', { text: t(`bind.${a}`) }), b));
      }
      const fixed = (label: string, keys: string): HTMLElement => h('div', 'bind-row fixed', null, h('span', 'bind-label', { text: label }), h('span', 'keybind fixed', { text: keys }));
      grid.append(fixed(t('bind.move'), 'W A S D'), fixed(t('bind.auto'), '1 – 4'), fixed(t('bind.pause'), 'Esc'), fixed(t('bind.zoom'), t('bind.zoomKey')));
      paint();
      const reset = navBtn(t('bind.reset'), () => { stopCapture?.(); commit({ ...DEFAULT_KEYS }); hint(); }, 'btn btn-s');
      const bindings = [grid, h('div', 'bind-foot', null, note, reset)];
      return touchDevice ? [...help, h('details', 'touch-bindings', null, h('summary', null, null, '외부 키보드 · 마우스 설정'), ...bindings)] : bindings;
    }
    case 'audio':
      return [
        row(t('settings.master'), slider(s.masterVolume, 0, 1, 0.05, pct, (v) => set({ masterVolume: v }))),
        row(t('settings.music'), slider(s.musicVolume, 0, 1, 0.05, pct, (v) => set({ musicVolume: v }))),
        row(t('settings.sfx'), slider(s.sfxVolume, 0, 1, 0.05, pct, (v) => set({ sfxVolume: v }))),
      ];
    case 'gameplay':
      return [
        row('빛의 정령 안내', toggle(journeyEnabled(), v => setJourney(v)), '배운 내용은 기억하고 다음 모험에서 이어 가요.'),
        row('첫 여정', navBtn('처음부터 다시 배우기', () => { setJourney(true, true); rerender(); }, 'btn btn-s'),
          '모험 기록은 그대로 두고 성역에서 서장과 정령 안내를 다시 시작해요.'),
        ...(!ctx.getRun() && ctx.hooks.sanctuary ? [
          row('부서진 세계의 메아리', navBtn('서장 다시 보기', () => ctx.nav.show('prologue', { replay: true }, true), 'btn btn-s'),
            '정령 안내와 모험 기록은 그대로 유지돼요.'),
        ] : []),
        row(t('settings.shake'), slider(s.screenShake, 0, 1, 0.05, pct, (v) => set({ screenShake: v }))),
        row(t('settings.damageNumbers'), toggle(s.damageNumbers, (v) => set({ damageNumbers: v }))),
      ];
    case 'interface':
      return [
        row(t('settings.uiScale'), slider(s.uiScale, 0.8, 1.3, 0.05, pct, (v) => set({ uiScale: v }))),
        row(t('settings.language'), seg<'ko' | 'en'>([['ko', t('settings.lang.ko')], ['en', t('settings.lang.en')]], s.language, (v) => { set({ language: v }); rerender(); })),
        row(t('settings.keyHints'), toggle(s.keyHints, (v) => set({ keyHints: v }))),
      ];
    case 'data': {
      const note = h('span', 'caption set-done', { text: '' });
      const confirmRow = h('div', 'set-confirm hidden', null,
        h('span', 'set-confirm-text', { text: t('settings.resetConfirm') }),
        navBtn(t('common.cancel'), () => confirmRow.classList.add('hidden'), 'btn btn-s'),
        navBtn(t('settings.reset'), () => {
          saveStore.reset(); ctx.hooks.updateOutfit?.(); confirmRow.classList.add('hidden'); note.textContent = t('settings.resetDone'); ctx.applySettings({ ...saveStore.settings });
        }, 'btn btn-s btn-danger'));
      const btn = navBtn(t('settings.reset'), () => { confirmRow.classList.remove('hidden'); (confirmRow.querySelector('button') as HTMLButtonElement)?.focus(); }, 'btn btn-s btn-danger');
      return [row(t('settings.reset'), h('div', 'set-reset', null, btn, note), t('settings.resetDesc')), confirmRow];
    }
  }
}
