import { CAST_PROFILES, SPELLS } from '../../data/spells';
import { t, elementName, spellName } from '../../i18n/index';
import { h, elUi } from '../dom';
import { familyIcon, spellIcon, elementIcon, weatherIcon } from '../icons';
import { starterNotes, terrainObjects } from '../starterNotes';
import { navBtn } from './common';
import type { ScreenFactory } from './types';

export const starterScreen: ScreenFactory = (ctx) => {
  const { world, sim } = ctx.getRun()!;
  const { weather, resonance } = world.environment;
  const level = 1 + (sim.config.research?.starter ?? 0);
  const objects = terrainObjects(world);
  const summary = (svg: string, text: string) => h('span', 'starter-fact', null, h('span', null, { html: svg }), text);
  const notes = (side: 'good' | 'bad', lines: string[]) =>
    h('div', `starter-notes ${side}`, null, h('strong', null, { text: t(`starter.${side}`) }),
      ...lines.map(line => h('div', null, { text: line })));

  const cards = sim.starterChoices.map((id, i) => {
    const el = SPELLS[id].elements[0], profile = CAST_PROFILES[id];
    const channel = profile.input === 'channel';
    const cost = t(channel ? 'cast.manaPerSec' : 'cast.mana', { n: profile.mana[level - 1] });
    const cooldown = sim.spellStats?.(id, level)?.rows.find(row => row.key === 'cooldown')?.value ?? SPELLS[id].levels[level - 1].cd;
    const cadence = channel ? t('starter.channel') : t(profile.input === 'sustained' ? 'starter.after' : 'starter.cooldown', { n: +cooldown.toFixed(2) });
    const { good, bad } = starterNotes(id, world, objects);
    const card = h('button', 'starter-card ornate ornate-s', {
      type: 'button', 'data-nav': '', 'data-autofocus': i === 0, 'data-spell': id, style: `--c:${elUi(el)}`,
    },
      h('span', 'key', { text: `${i + 1}` }),
      h('span', 'starter-element', null, h('span', null, { html: elementIcon(el) }), elementName(el)),
      h('span', 'starter-art', null, h('span', null, { html: spellIcon(id) })),
      h('span', 'starter-name display', { text: spellName(id) + ' Lv.' + level }),
      h('span', 'starter-cast', { text: [t(`input.${profile.input}`), cost, cadence].join(' · ') }),
      h('div', 'starter-details scroll', null,
        h('span', 'starter-desc', { text: t(`spell.${id}.lv1`) + (level === 2 ? ' · ' + t(`spell.${id}.lv2`) : '') }),
        notes('good', good), notes('bad', bad)),
      h('span', 'starter-go display', { text: t('starter.go') }));
    card.addEventListener('click', () => {
      if (!card.isConnected) return;
      ctx.sound('confirm');
      ctx.hooks.onBriefingDone?.(id);
    });
    card.addEventListener('mouseenter', () => { card.focus({ preventScroll: true }); ctx.sound('hover'); });
    return card;
  });
  const back = navBtn(t('starter.back'), () => ctx.nav.back(), 'btn btn-s');
  back.prepend(h('span', 'key', { text: 'Esc' }));
  const el = h('div', 'screen starter-screen scroll', null, h('div', 'backdrop light'),
    h('section', 'starter-wrap rise', null,
      h('h1', 'starter-title display gold-text', { text: t('starter.title') }),
      h('div', 'starter-summary', null,
        summary(weatherIcon(weather), t(`weather.${weather}`)),
        summary(elementIcon(resonance), `${elementName(resonance)} ${t('brief.resonance')}`),
        ...world.ecology.dominant.map(f => summary(familyIcon(f, { small: true }), t(`family.${f}`)))),
      h('div', cards.length === 4 ? 'starter-cards four' : 'starter-cards', null, ...cards),
      h('div', 'starter-footer', null, back, h('span', null, { text: t('starter.instruction') }))));
  return { el, onKey(e) {
    if (e.key === 'Escape' || e.key === 'Backspace') { if (!e.repeat) ctx.nav.back(); return true; }
    if (e.key === 'Enter' && e.repeat) return true;
    const key = /^(?:Digit|Numpad)([1234])$/.exec(e.code);
    if (!key || +key[1] > cards.length || e.altKey || e.ctrlKey || e.metaKey) return false;
    if (!e.repeat) cards[Number(key[1]) - 1]?.click();
    return true;
  } };
};
