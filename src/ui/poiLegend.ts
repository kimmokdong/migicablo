// Map legend: what each minimap mark means. Two places use it:
//   - hovering the minimap (outside a mark) opens it as a tooltip (marks themselves open their own object tip);
//   - the pause screen shows it as a compact panel under the menu (index.ts appends it).
// Every icon is drawn by the minimap's own drawPoiMark, so the legend can never disagree with the map.
import type { PoiView, SimApi } from '../sim/api';
import { ARENA_COLORS, arenaDirection, arenaEscorts, arenaHint, arenaMatches, arenaName, arenaWarden } from './sealGuide';
import type { WorldData } from '../world/types';
import type { TipContent, TipRow } from './tooltip';
import { h } from './dom';
import { t } from '../i18n/index';
import { drawPoiMark, type MarkState } from './minimap';
import { POI_KINDS, poiName, poiGives, poiEmblemImage, poiViewsOf, poiStateLabel } from './poiInfo';
import { OBJECTIVES } from '../data/director';

const ICON = 30;   // px (device pixels of the swatch canvas)

function swatch(kind: string, st: MarkState, progress: number): string {
  const c = document.createElement('canvas'); c.width = ICON; c.height = ICON;
  const g = c.getContext('2d')!;
  drawPoiMark(g, kind, st, progress, ICON / 2, ICON / 2, ICON * 0.72, 1.6, 0.4);
  return c.toDataURL('image/png');
}
const img = (src: string): string => `<img class="lg-sw" src="${src}" alt="">`;

const STATE_ROWS: Array<[string, MarkState, number, string]> = [
  ['seal', 'idle', 0, 'poi.legend.sealIdle'], ['seal', 'channel', 0.55, 'poi.legend.sealChannel'],
  ['seal', 'paused', 0.55, 'poi.legend.sealPaused'], ['seal', 'done', 1, 'poi.legend.sealDone'],
  ['core', 'locked', 0, 'poi.legend.coreLocked'], ['core', 'open', 0, 'poi.legend.coreOpen'],
  ['guardedChest', 'locked', 0, 'poi.legend.guarded'], ['chest', 'used', 1, 'poi.legend.used'],
];

/** Kinds that exist in this world (all kinds when unknown), seal and core first. */
function kindsOf(world: WorldData | null): string[] {
  const have = new Set(world ? world.pois.map((p) => p.kind) : POI_KINDS);
  return POI_KINDS.filter((k) => have.has(k) && k !== 'seal' && k !== 'core');
}
function givesLine(kind: string): string {
  if (kind === 'altar') return t('poi.gives.altarAny');
  const v = { kind, state: 'idle', element: null, secondsTotal: OBJECTIVES.sealSeconds, usable: true } as unknown as PoiView;
  return poiGives(v, { sim: null, world: null });
}
/** True once every emblem the legend draws has decoded (else the swatches would be empty rings). */
function emblemsReady(kinds: string[]): boolean {
  return ['seal', 'core', ...kinds].every((k) => { const i = poiEmblemImage(k); return i.complete && i.naturalWidth > 0; });
}

/** Tooltip content for hovering the minimap. */
export function legendTip(world: WorldData | null): TipContent {
  const kinds = kindsOf(world);
  const states: TipRow[] = STATE_ROWS.map(([k, st, pr, key]) => ({ label: t(key), icon: img(swatch(k, st, pr)) }));
  const objs: TipRow[] = kinds.map((k) => ({ label: poiName(k), note: givesLine(k), icon: img(swatch(k, 'idle', 0)) }));
  return {
    kicker: t('poi.legend.kicker'), title: t('poi.legend.title'),
    sections: [{ title: t('poi.legend.states'), rows: states }, { title: t('poi.legend.objects'), rows: objs }],
    foot: t('poi.legend.hint'),
  };
}

/** Compact legend panel for the pause screen. */
export function legendPanel(world: WorldData | null, sim?: SimApi): HTMLElement {
  const kinds = kindsOf(world);
  const el = h('div', 'poi-legend');
  const guide = h('div', 'arena-guide');
  if (sim && world) {
    const views = poiViewsOf(sim, world);
    for (const p of world.pois) {
      if (!p.arena) continue;
      const kind = p.arena.kind, v = views.find(v => v.id === p.id);
      const done = v?.state === 'done';
      const spells = arenaMatches(kind, sim);
      const label = v && v.state !== 'idle' ? poiStateLabel(v) : '';
      guide.append(h('div', 'arena-row' + (done ? ' done' : ''), { style: '--arena:' + ARENA_COLORS[kind] },
        h('div', 'arena-head', null, h('b', null, { text: arenaName(kind) }),
          h('span', 'arena-spell', { text: done ? '' : spells, title: spells }),
          h('span', 'num', { text: [label, done ? '' : arenaDirection(p, sim)].filter(Boolean).join(' · ') })),
        done ? null : h('div', 'arena-hint', { text: arenaHint(kind) }),
        done ? null : h('div', 'arena-hint arena-threat', null,
          h('span', null, { text: arenaEscorts(kind) }), h('span', null, { text: arenaWarden(kind) }))));
    }
  }
  const render = (): void => {
    el.replaceChildren(
      ...(guide.childElementCount ? [h('div', 'section-title', null, t('arena.compare'),
        h('span', 'section-aside caption', { text: t('arena.owned') })), guide] : []),
      h('div', 'section-title', { text: t('poi.legend.title') }),
      h('div', 'lg-grid', null, ...STATE_ROWS.map(([k, st, pr, key]) => h('div', 'lg-row', null, h('span', 'lg-ico', { html: img(swatch(k, st, pr)) }), h('span', 'lg-l', { text: t(key) })))),
      h('div', 'lg-grid lg-objs', null, ...kinds.map((k) => h('div', 'lg-row', null, h('span', 'lg-ico', { html: img(swatch(k, 'idle', 0)) }),
        h('span', 'lg-l', null, h('b', null, { text: poiName(k) }), h('span', 'lg-n', { text: givesLine(k) }))))),
    );
  };
  render();
  if (!emblemsReady(kinds)) { let n = 0; const tick = (): void => { if (emblemsReady(kinds) || ++n > 20) render(); else setTimeout(tick, 100); }; setTimeout(tick, 100); }
  return el;
}
