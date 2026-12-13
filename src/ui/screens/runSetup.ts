// Character select → difficulty → run briefing.
import { h, elUi, fmtTime } from '../dom';
import { t, characterName, elementName } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { CHARACTERS, DEFAULT_CHARACTER } from '../../data/characters';
import { ELEMENT_IDS } from '../../data/elements';
import { difficultyXpMultiplier } from '../../data/director';
import { portraitSvg, elementIcon, uiIcon, timeIcon, weatherIcon, familyIcon } from '../icons';
import { terrainObjects } from '../starterNotes';
import { navBtn, backBtn, escBack, icon } from './common';
import type { ScreenFactory } from './types';
import { weatherText } from '../glossary';
import type { StructuralPattern } from '../../world/types';

interface Slot { id: string; known: boolean; unlocked: boolean; hintKey: string; }

export const characterScreen: ScreenFactory = (ctx) => {
  const unlocked = new Set(saveStore.meta.unlockedCharacters);
  const slots: Slot[] = [
    ...Object.keys(CHARACTERS).map((id) => ({ id, known: true, unlocked: unlocked.has(id) || id === DEFAULT_CHARACTER, hintKey: `char.unlockHint.${id}` })),
    { id: 'slot4', known: false, unlocked: false, hintKey: 'char.unlockHint.slot4' },
    { id: 'slot5', known: false, unlocked: false, hintKey: 'char.unlockHint.slot5' },
  ].slice(0, 5);
  let sel = Math.max(0, slots.findIndex((s) => s.id === ctx.pending.characterId && s.unlocked));

  const portrait = h('div', 'char-portrait');
  const info = h('div', 'char-info scroll');
  const next = navBtn(t('common.next'), () => {
    const s = slots[sel];
    if (!s.unlocked) return;
    ctx.pending.characterId = s.id;
    ctx.sound('confirm');
    ctx.nav.show('difficulty', undefined, true);
  }, 'btn btn-primary btn-l');
  const row = h('div', 'char-slots');
  const slotEls = slots.map((s, i) => {
    const b = h('button', `char-slot${s.unlocked ? '' : ' locked'}`, { 'data-nav': '', type: 'button', 'data-autofocus': i === sel || undefined },
      h('span', 'char-slot-frame'),
      h('span', 'char-slot-art', { html: s.known ? portraitSvg(s.id) : portraitSvg('unknown') }),
      !s.unlocked ? h('span', 'char-slot-lock', { html: uiIcon('lock') }) : null,
      h('span', 'char-slot-name', { text: s.known && s.unlocked ? characterName(s.id) : (s.known ? characterName(s.id) : t('char.unknownName')) }));
    const pick = () => { if (sel !== i) { sel = i; ctx.sound('hover'); render(); } };
    b.addEventListener('click', () => { pick(); if (s.unlocked) next.click(); });
    b.addEventListener('focus', pick);
    b.addEventListener('mouseenter', pick);
    row.append(b);
    return b;
  });

  function render(): void {
    const s = slots[sel];
    slotEls.forEach((b, i) => b.classList.toggle('selected', i === sel));
    portrait.className = `char-portrait${s.unlocked ? '' : ' locked'}`;
    portrait.innerHTML = `<div class="char-halo"></div>${portraitSvg(s.known ? s.id : 'unknown')}`;
    info.replaceChildren();
    info.scrollTop = 0;
    const def = CHARACTERS[s.id];
    if (!def) {
      info.append(h('div', 'char-name display gold-text', { text: t('char.unknownName') }),
        h('div', 'divider'),
        h('div', 'char-locked-hint', null, icon(uiIcon('lock')), h('span', null, { text: t(s.hintKey) })));
      next.disabled = true;
      return;
    }
    const c = elUi(def.element);
    info.append(
      h('div', 'char-elem', { style: `--c:${c}` }, h('span', 'el-chip', { style: `--c:${c}`, html: elementIcon(def.element) }, elementName(def.element))),
      h('div', 'char-name display gold-text', { text: characterName(s.id) }),
      h('div', 'char-lore', { text: t(`character.${s.id}.lore`) }),
      h('div', 'divider'),
      feature(t('char.trait'), uiIcon('star'), t(`character.${s.id}.trait`)),
      feature(t('char.startSpell'), uiIcon('eye'), t('char.chooseStarter', { n: saveStore.meta.research.choice ? 4 : 3 }), c),
      h('div', 'char-stats', null,
        statBar(t('char.hp'), def.baseHp, 80, 120),
        statBar(t('char.speed'), def.moveSpeed, 5.5, 7.5)),
    );
    if (!s.unlocked) info.append(h('div', 'char-locked-hint', null, icon(uiIcon('lock')), h('span', null, { text: t(s.hintKey) })));
    next.disabled = !s.unlocked;
  }
  function feature(label: string, svg: string, text: string, color?: string, sub?: string): HTMLElement {
    return h('div', 'char-feature', null,
      h('span', 'char-feature-ico', { html: svg, style: color ? `color:${color}` : undefined }),
      h('div', null, null, h('div', 'caption', { text: label }), h('div', 'char-feature-text', { text }),
        sub ? h('div', 'caption char-feature-sub', { text: sub }) : null));
  }
  function statBar(label: string, v: number, lo: number, hi: number): HTMLElement {
    const f = Math.max(0.08, Math.min(1, (v - lo) / (hi - lo)));
    return h('div', 'char-stat', null, h('span', 'caption', { text: label }),
      h('span', 'char-stat-bar', null, h('span', 'char-stat-fill', { style: `transform:scaleX(${f})` })),
      h('span', 'num label', { text: String(v) }));
  }
  render();

  const el = h('div', 'screen char-screen', null,
    h('div', 'backdrop light'),
    h('header', 'screen-head', null, h('div', 'screen-title display gold-text', { text: t('char.title') }), h('div', 'divider')),
    h('div', 'char-stage', null, portrait, h('div', 'char-info-plate plate ornate', null, info)),
    row,
    h('div', 'screen-foot', null, backBtn(ctx), next));
  return { el, onKey: escBack(ctx) };
};

const NUMERALS = ['I', 'II', 'III'];
export const difficultyScreen: ScreenFactory = (ctx) => {
  const allowed = new Set(saveStore.meta.unlockedDifficulties);
  let sel = allowed.has(ctx.pending.difficulty) ? ctx.pending.difficulty : 0;
  const start = navBtn(t('common.start'), () => {
    if (!allowed.has(sel) && sel !== 0) return;
    ctx.pending.difficulty = sel;
    ctx.sound('confirm');
    ctx.hooks.onStartRun?.({ seed: ctx.pending.seed, characterId: ctx.pending.characterId, difficulty: sel });
  }, 'btn btn-primary btn-l');
  const banners = ([0, 1, 2] as const).map((d) => {
    const locked = d !== 0 && !allowed.has(d);
    const b = h('button', `diff-banner d${d}${locked ? ' locked' : ''}`, { 'data-nav': '', type: 'button', 'data-autofocus': d === sel || undefined },
      h('span', 'diff-banner-cloth'),
      h('span', 'diff-outline', { html: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="1,1 99,1 99,86 50,99 1,86" vector-effect="non-scaling-stroke"/><polygon class="in" points="4,3.5 96,3.5 96,84.2 50,96 4,84.2" vector-effect="non-scaling-stroke"/></svg>' }),
      h('span', 'diff-tail', { html: uiIcon(d === 2 ? 'skull' : 'seal') }),
      h('span', 'diff-num latin', { text: NUMERALS[d] }),
      h('span', 'diff-sigil', { html: d === 2 ? uiIcon('instability') : d === 1 ? uiIcon('seal') : uiIcon('star') }),
      h('span', 'diff-name display', { text: t(`diff.${d}`) }),
      h('span', 'diff-desc', { text: locked ? t(d === 1 ? 'diff.trialLocked' : 'diff.locked') : t(`diff.${d}.desc`) }),
      !locked ? h('span', 'diff-desc gold-text', { text: t('diff.xp', { rate: difficultyXpMultiplier(d).toFixed(2) }) }) : null,
      locked ? h('span', 'diff-lock', { html: uiIcon('lock') }) : null);
    const pick = () => { if (locked) return; sel = d; banners.forEach((x, i) => x.classList.toggle('selected', i === sel)); };
    b.addEventListener('focus', pick);
    b.addEventListener('mouseenter', pick);
    b.addEventListener('click', () => { pick(); if (!locked) start.click(); });
    return b;
  });
  banners.forEach((x, i) => x.classList.toggle('selected', i === sel));
  const el = h('div', 'screen diff-screen', null,
    h('div', 'backdrop light'),
    h('header', 'screen-head', null, h('div', 'screen-title display gold-text', { text: t('diff.title') }), h('div', 'divider')),
    h('div', 'diff-row', null, ...banners),
    h('div', 'screen-foot', null, backBtn(ctx), start));
  return { el, onKey: escBack(ctx) };
};

// ── Briefing ─────────────────────────────────────────────────────────────────────────────
export const briefingScreen: ScreenFactory = (ctx) => {
  const run = ctx.getRun();
  const el = h('div', 'screen center brief-screen', null, h('div', 'backdrop'));
  if (!run) { el.append(h('div', 'panel', { text: '—' })); return { el }; }
  const w = run.world, env = w.environment;
  const pats = (Object.entries(w.pattern) as Array<[StructuralPattern, number]>).sort((a, b) => b[1] - a[1]).filter((p) => p[1] > 0.05).slice(0, 2);
  const terrain = pats.map((p) => t(`pattern.${p[0]}`)).join(' · ');
  const pool = new Set(run.elementPool);

  // Element ring: 10 glyphs, 3 absent ones dimmed.
  const ring = h('div', 'brief-ring');
  ELEMENT_IDS.forEach((e, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const on = pool.has(e);
    const res = e === env.resonance;
    ring.append(h('div', `brief-ring-el${on ? '' : ' off'}${res ? ' res' : ''}`,
      { style: `--x:${Math.cos(a).toFixed(3)};--y:${Math.sin(a).toFixed(3)};--c:${elUi(e)}`, title: elementName(e) },
      h('span', 'brief-ring-ico', { html: elementIcon(e) }),
      h('span', 'brief-ring-name', { text: elementName(e) })));
  });
  ring.append(h('div', 'brief-ring-core', null, h('span', 'brief-ring-count display', { text: `${pool.size}` }), h('span', 'caption', { text: '/ 10' })));

  const row = (label: string, svg: string, main: string, sub?: string, color?: string) =>
    h('div', 'brief-row', null,
      h('span', 'brief-row-ico', { html: svg, style: color ? `color:${color}` : undefined }),
      h('div', 'brief-row-text', null, h('div', 'caption', { text: label }), h('div', 'brief-row-main', { text: main }), sub ? h('div', 'brief-row-sub', { text: sub }) : null));

  const fam = (ids: string[], cls: string) => h('div', `brief-fams ${cls}`, null, ...ids.map((f) =>
    h('span', 'brief-fam', null, h('span', 'brief-fam-ico', { html: familyIcon(f, { small: true }) }), h('span', null, { text: t(`family.${f}`) }))));

  const calName = t(`calamity.${w.calamity.type}`);
  const objects = terrainObjects(w).slice(0, 3);
  const left = h('div', 'brief-col', null,
    h('div', 'section-title', { text: t('brief.environment') }),
    row(t('brief.terrain'), uiIcon('eye'), terrain || '—'),
    row(t('brief.time'), timeIcon(env.timeOfDay), t(`tod.${env.timeOfDay}`)),
    // weather: name · headline, and the exact rule filled from the sim's WEATHER table (same pattern as resonance)
    row(t('brief.weather'), weatherIcon(env.weather), `${t(`weather.${env.weather}`)}${weatherText(env.weather).head ? ` · ${weatherText(env.weather).head}` : ''}`, weatherText(env.weather).desc),
    // the same facts as the in-run glossary (term.res.*): a short headline + the rule as the sim runs it
    row(t('brief.resonance'), elementIcon(env.resonance), `${elementName(env.resonance)} · ${t(`resonance.${env.resonance}`)}`, t(`term.res.${env.resonance}`), elUi(env.resonance)),
    env.shift?.weather ? row(t('brief.shift'), weatherIcon(env.shift.weather), t(`weather.${env.shift.weather}`),
      env.shift.atSeal ? t('brief.afterSeals', { n: env.shift.atSeal }) : env.shift.atTime ? t('brief.afterTime', { time: fmtTime(env.shift.atTime) }) : undefined) : null,
  );
  const right = h('div', 'brief-col', null,
    h('div', 'section-title', { text: t('brief.pool') }),
    ring,
    h('div', 'brief-pool-hint caption', { text: t('brief.poolHint') }),
  );
  const third = h('div', 'brief-col', null,
    h('div', 'section-title', { text: t('brief.ecology') }),
    h('div', 'caption', { text: t('brief.dominant') }), fam(w.ecology.dominant, 'dom'),
    h('div', 'caption brief-gap', { text: t('brief.minor') }), fam(w.ecology.minor, 'minor'),
    objects.length ? h('div', 'section-title brief-gap2', { text: t('brief.objects') }) : null,
    objects.length ? h('div', 'brief-objects', { text: objects.map(kind => t(`brief.${kind}`)).join(' · ') }) : null,
    h('div', 'section-title brief-gap2', { text: t('brief.calamity') }),
    h('div', 'brief-calamity', null,
      h('span', 'brief-cal-ico', { html: uiIcon('core') }),
      h('div', null, null,
        h('div', 'brief-cal-name display', { text: calName }),
        h('div', 'brief-cal-aspect', null, h('span', 'caption', { text: '속성 ' }), h('span', 'brief-unknown', { text: '?' })),
        h('div', 'brief-row-sub', { text: t('brief.calamityHidden') }))),
  );
  const btn = navBtn(t('brief.begin'), () => { ctx.sound('confirm'); ctx.nav.show('starter', {}, true); }, 'btn btn-primary btn-l', { 'data-autofocus': '' });
  const card = h('div', 'panel ornate brief-card rise', null,
    h('div', 'panel-header', null,
      h('div', 'caption latin brief-kicker', { text: 'Observation' }),
      h('div', 'panel-title gold-text', { text: t('brief.title') }),
      h('div', 'brief-seed', null, h('span', 'caption', { text: t('brief.seed') }), h('span', 'brief-seed-v', { text: w.seed })),
      h('div', 'divider')),
    h('div', 'brief-body', null, left, h('div', 'brief-sep'), right, h('div', 'brief-sep'), third),
    h('div', 'brief-foot', null,
      h('div', 'brief-partial', null, h('span', 'brief-partial-ico', { html: uiIcon('question') }), h('span', null, { text: t('brief.partial') })),
      btn));
  el.append(card);
  // 브리핑을 취소하면 마법 없이 전투에 진입하지 않도록 성역으로 돌아간다.
  return { el, onKey(e) {
    if (e.key !== 'Escape') return false;
    if (!e.repeat) ctx.hooks.onQuitToTitle?.();
    return true;
  } };
};
