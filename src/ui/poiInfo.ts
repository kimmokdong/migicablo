// What every interactable world object IS, what it GIVES and what STATE it is in — one place for the HUD prompt, the
// seal objective, the nameplates, the minimap marks and the legend, so "that mark = that object" everywhere.
//
// Truth comes from sim.poiViews() (docs/FX_CONTRACT.md §9.4). Numbers in the texts are read from the view
// (secondsTotal) or from data/director OBJECTIVES (heal fraction, resonance seconds) — never typed into the strings.
//
// Emblems: the painted `public/assets/ui/poi_<kind>.webp` wherever the file exists (Vite manifest, like the spell icons),
// else the code-drawn SVG glyph from icons.ts.
import UI_FILES from 'virtual:ui-art-manifest';
import type { PoiView, SimApi } from '../sim/api';
import type { WorldData } from '../world/types';
import { OBJECTIVES } from '../data/director';
import { t } from '../i18n/index';
import { poiIcon, iconImage } from './icons';

/** Kinds that are functional objects (everything except the start plaza). */
export const POI_KINDS = ['seal', 'core', 'chest', 'guardedChest', 'altar', 'crucible', 'cursedAltar', 'spring', 'tablet', 'resCrystal'] as const;
export const isFunctional = (kind: string): boolean => kind !== 'start' && (POI_KINDS as readonly string[]).includes(kind);

/** Accent per kind for the SVG fallback (and the nameplate rim). */
const KIND_COL: Record<string, string> = {
  seal: '#e8c77a', core: '#ffb648', chest: '#f2e2b8', guardedChest: '#f2e2b8', altar: '#9fd0ff', crucible: '#ffb070',
  cursedAltar: '#d77bff', spring: '#8fd8ff', tablet: '#d9ccb0', resCrystal: '#b9a0ff',
};
export const kindColor = (kind: string): string => KIND_COL[kind] ?? '#f2e9d8';

// ── emblems ────────────────────────────────────────────────────────────────────────────────────────────────────────
const PRESENT = new Set(UI_FILES);
const broken = new Set<string>();
const artFile = (kind: string): string | null => {
  if (PRESENT.has(`poi_${kind}.webp`)) return `poi_${kind}.webp`;
  return null;
};
/** URL of the painted emblem, or null (no file / failed to load → SVG glyph). */
export function poiArtUrl(kind: string): string | null {
  const f = artFile(kind);
  if (!f || broken.has(kind)) return null;
  return new URL(`${import.meta.env.BASE_URL}assets/ui/${f}`, document.baseURI).href;
}
/** Emblem markup for DOM use (painted image or SVG glyph). */
export function poiEmblem(kind: string): string {
  const url = poiArtUrl(kind);
  if (url) return `<img class="poi-art" src="${url}" alt="" draggable="false" data-poi-art="${kind}">`;
  const c = kindColor(kind);
  return poiIcon(kind, { color: '#f2e9d8', accent: c });
}
const imgCache = new Map<string, HTMLImageElement>();
/** Emblem as an image for canvas drawing (cached; painted when present, else the rasterised SVG). */
export function poiEmblemImage(kind: string): HTMLImageElement {
  const url = poiArtUrl(kind);
  if (url) {
    let img = imgCache.get(kind);
    if (!img) {
      img = new Image(); img.decoding = 'async';
      img.onerror = () => { broken.add(kind); imgCache.delete(kind); };
      img.src = url; imgCache.set(kind, img);
    }
    return img;
  }
  const c = kindColor(kind);
  return iconImage(`poi:${kind}`, poiIcon(kind, { color: '#f2e9d8', accent: c }));
}
/** Start loading every emblem (call once per run so the minimap / plates never wait). */
export function preloadPoiEmblems(): void { for (const k of POI_KINDS) poiEmblemImage(k); }

// ── texts ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function poiName(kind: string): string { return t(`poi.${kind}`); }
/** The verb of the interact prompt ('봉인 장치 가동' …). */
export function poiVerb(kind: string): string { return t(`interact.${kind === 'guardedChest' ? 'chest' : kind}`); }

export interface PoiTextCtx { sim: SimApi | null; world: WorldData | null }
/** Seals still needed to open the core (≥ 0). */
export function sealsMissing(sim: SimApi | null): number {
  return sim ? Math.max(0, sim.sealsRequired - sim.sealsActivated) : 0;
}

/** One line: what this object gives (the "what is it for"). */
export function poiGives(v: PoiView, c: PoiTextCtx): string {
  switch (v.kind) {
    case 'seal': return t(c.sim?.bossWards?.some(w => w.seal === v.id) && v.state !== 'done' ? 'poi.gives.extraSeal' : 'poi.gives.seal', { n: Math.round(v.secondsTotal || OBJECTIVES.sealSeconds) });
    case 'altar': {
      // the sim offers the altar's element only when it is in this run's pool, else the world's resonance (offers.ts)
      const res = c.world?.environment.resonance ?? 'fire';
      const pool = c.sim?.elementPool;
      const el = v.element && (!pool || pool.length === 0 || pool.includes(v.element)) ? v.element : res;
      return t('poi.gives.altar', { element: el });
    }
    case 'spring': return t('poi.gives.spring', { n: Math.round(OBJECTIVES.healFraction * 100) });
    case 'tablet': case 'resCrystal': {
      const cost = c.sim?.player.xpNext;
      const xp = v.xpReward !== undefined && cost
        ? t('poi.gives.xp', { xp: Math.round(v.xpReward), percent: Math.round(v.xpReward / cost * 100) })
        : t('poi.gives.scaledXp', { percent: Math.round(OBJECTIVES.xpRewards[v.kind].fraction * 100) });
      return v.kind === 'tablet' ? xp : t('poi.gives.resCrystal', { xp, n: OBJECTIVES.resonanceSeconds });
    }
    case 'core': return v.state === 'locked' ? t('poi.gives.coreLocked', { n: sealsMissing(c.sim) }) : t('poi.gives.core');
    default: return t(`poi.gives.${v.kind}`);
  }
}

/** Why the object cannot be used right now ('' when it can, or when the reason needs no words). */
export function poiReason(v: PoiView, c: PoiTextCtx): string {
  switch (v.reason) {
    case '': case 'poi.noInteract': return '';
    case 'poi.coreLocked': return t('poi.coreLocked', { n: sealsMissing(c.sim) });
    case 'poi.guarded': return v.kind === 'cursedAltar' ? t('poi.cursedGuard') : t('poi.guarded', { n: v.guardsLeft ?? 0 });
    default: return t(v.reason);
  }
}

/** Short state word for tooltips / legend ('가동 전', '가동 중', '중단됨', '해제됨', '사용함', '잠김', '열림' …). */
export function poiStateLabel(v: Pick<PoiView, 'kind' | 'state' | 'usable' | 'reason'>): string {
  if (v.state === 'idle' && !v.usable) return t('poi.state.empty');
  if (v.kind !== 'seal' && v.kind !== 'core' && v.state === 'idle') return t('poi.state.ready');
  return t(`poi.state.${v.state}`);
}

// ── fallback views (a sim without poiViews(), e.g. the UI sandbox mock) ─────────────────────────────────────────────
const FALLBACK: PoiView[] = [];
export function poiViewsOf(sim: SimApi | null, world: WorldData | null): readonly PoiView[] {
  if (sim?.poiViews) return sim.poiViews();
  if (!world) return FALLBACK;
  if (FALLBACK.length !== world.pois.length || FALLBACK[0]?.id !== world.pois[0]?.id) {
    FALLBACK.length = 0;
    for (const p of world.pois) FALLBACK.push({
      id: p.id, kind: p.kind, x: p.x, y: p.y, z: p.z, element: p.element ?? null,
      state: p.kind === 'core' ? 'locked' : 'idle', interactRadius: p.kind === 'start' ? 0 : p.kind === 'seal' ? OBJECTIVES.sealStartRadius : 3,
      autoRadius: 0, ringRadius: p.kind === 'seal' ? OBJECTIVES.sealRadius : 0, progress: 0, secondsLeft: 0, secondsTotal: p.kind === 'seal' ? OBJECTIVES.sealSeconds : 0,
      usable: p.kind !== 'core' && p.kind !== 'start', reason: p.kind === 'core' ? 'poi.coreLocked' : '',
    });
  }
  return FALLBACK;
}

/** Key label for the interact action: the bound key, plus the pad button while a gamepad is connected (B = interact). */
let padT = 0, padOn = false;
export function interactLabel(key: string, dt = 0): string {
  padT -= dt;
  if (padT <= 0) {
    padT = 1;
    try { padOn = !!navigator.getGamepads && Array.from(navigator.getGamepads()).some((g) => !!g && g.connected); } catch { padOn = false; }
  }
  return padOn ? `${key} / B` : key;
}
