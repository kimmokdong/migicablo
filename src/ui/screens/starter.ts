import { CAST_PROFILES, SPELLS } from '../../data/spells';
import { t, elementName, spellName } from '../../i18n/index';
import { h, elUi } from '../dom';
import { familyIcon, spellIcon, elementIcon, weatherIcon } from '../icons';
import { starterNotes, terrainObjects } from '../starterNotes';
import { navBtn } from './common';
import { light } from '../guideLight';
import { setJourney, slotKey } from '../journey';
import { spellPreviewUrl } from '../art';
import type { ScreenFactory } from './types';

const firstSpells: Record<string, string> = {
  chainLightning: '적 사이로 번개가 튀어. 비에 젖은 무리를 노려 봐.',
  fireball: '꾹 누르면 불덩이가 계속 날아가. 젖은 적에게 더 강해.',
  tidalWave: '적을 밀어내는 파도야. 비가 오면 더 넓게 퍼져.',
};

export const starterScreen: ScreenFactory = (ctx, params) => {
  const simple = !!params?.journey;
  const backToWorld = () => simple ? ctx.nav.show('briefing') : ctx.nav.back();
  const video = h('video', 'first-preview', { loop: true, playsinline: true, 'aria-hidden': true });
  video.muted = true;
  const stop = () => {
    if (!video.hasAttribute('src')) return;
    video.pause(); video.removeAttribute('src'); video.load(); video.remove();
  };
  const preview = (card: HTMLElement, id: string) => {
    stop();
    const url = spellPreviewUrl(id);
    if (!url || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    card.querySelector('.first-art')?.append(video);
    video.src = url;
    void video.play().catch(() => { if (video.src === url) stop(); });
  };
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
    const { good, bad } = simple ? { good: [], bad: [] } : starterNotes(id, world, objects);
    const card = h('button', 'starter-card ornate ornate-s', {
      type: 'button', 'data-nav': '', 'data-autofocus': i === 0, 'data-spell': id, style: `--c:${elUi(el)}`,
    },
      h('span', 'key', { text: `${i + 1}` }),
      h('span', 'starter-element', null, h('span', null, { html: elementIcon(el) }), elementName(el)),
      h('span', simple ? 'first-art' : 'starter-art', null, h('span', null, { html: spellIcon(id) })),
      h('span', 'starter-name display', { text: spellName(id) + ' Lv.' + level }),
      h('span', 'starter-cast', { text: simple ? slotKey(0) + '  ·  ' + t(`input.${profile.input}`) : [t(`input.${profile.input}`), cost, cadence].join(' · ') }),
      simple ? h('span','first-desc', { text: firstSpells[id] ?? t(`spell.${id}.lv1`) }) : h('div', 'starter-details scroll', null,
        h('span', 'starter-desc', { text: t(`spell.${id}.lv1`) + (level === 2 ? ' · ' + t(`spell.${id}.lv2`) : '') }),
        notes('good', good), notes('bad', bad)),
      h('span', 'starter-go display', { text: t('starter.go') }));
    card.addEventListener('click', () => {
      if (!card.isConnected) return;
      ctx.sound('confirm');
      ctx.hooks.onBriefingDone?.(id);
    });
    card.addEventListener('mouseenter', () => { card.focus({ preventScroll: true }); ctx.sound('hover'); });
    if (simple) {
      card.addEventListener('focus', () => preview(card, id));
      card.addEventListener('blur', stop);
    }
    return card;
  });
  const back = navBtn(simple ? '세계 관측 기록' : t('starter.back'), backToWorld, 'btn btn-s');
  back.prepend(h('span', 'key', { text: 'Esc' }));
  const el = h('div', 'screen starter-screen scroll', null, h('div', 'backdrop light'),
    h('section', simple ? 'starter-wrap rise first-pick' : 'starter-wrap rise', null,
      h('h1', 'starter-title display gold-text', { text: simple ? '첫 여정' : t('starter.title') }),
      simple ? h('div','starter-summary',null,light(), '원소가 많이 흩어졌구나. 하나만 먼저 붙잡아 봐. 비 오는 날엔 마법이 다르게 통해.') : h('div', 'starter-summary', null,
        summary(weatherIcon(weather), t(`weather.${weather}`)),
        summary(elementIcon(resonance), `${elementName(resonance)} ${t('brief.resonance')}`),
        ...world.ecology.dominant.map(f => summary(familyIcon(f, { small: true }), t(`family.${f}`)))),
      h('div', cards.length === 4 ? 'starter-cards four' : 'starter-cards', null, ...cards),
      h('div', 'starter-footer', null, back, h('span', null, { text: simple ? '카드에 마우스를 올려 시전 모습을 보고 하나를 골라 봐.' : t('starter.instruction') }),
        simple && navBtn('안내 건너뛰기', () => { setJourney(false); backToWorld(); }, 'btn btn-s'))));
  return { el, dispose: stop, onKey(e) {
    if (e.key === 'Escape' || e.key === 'Backspace') { if (!e.repeat) backToWorld(); return true; }
    if (e.key === 'Enter' && e.repeat) return true;
    const key = /^(?:Digit|Numpad)([1234])$/.exec(e.code);
    if (!key || +key[1] > cards.length || e.altKey || e.ctrlKey || e.metaKey) return false;
    if (!e.repeat) cards[Number(key[1]) - 1]?.click();
    return true;
  } };
};
