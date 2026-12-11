// Element / status emblems for DOM use: the painted `public/assets/ui/el_<element>.webp` wherever the file exists (Vite
// manifest, same rule as the spell icons and poi emblems), else the code-drawn SVG glyph. Statuses use the glossary's
// termStyle(id) icon + colour so a status looks the same on cards, tooltips and the HUD.
import UI_FILES from 'virtual:ui-art-manifest';
import type { ElementId } from '../data/elements';
import { elementIcon } from './icons';
import { elUi } from './dom';
import { termStyle } from './glossary';
import { NEED_TERM, type ReactStatus } from './reactionInfo';

const PRESENT = new Set(UI_FILES);
export function elementArtUrl(el: ElementId): string | null {
  return PRESENT.has(`el_${el}.webp`) ? new URL(`${import.meta.env.BASE_URL}assets/ui/el_${el}.webp`, document.baseURI).href : null;
}
/** Element emblem markup (painted or SVG). 'heavy' → the Earth emblem. */
export function elementEmblem(el: ElementId | 'heavy'): string {
  const e: ElementId = el === 'heavy' ? 'earth' : el;
  const url = elementArtUrl(e);
  return url ? `<img class="el-art" src="${url}" alt="" draggable="false">` : elementIcon(e, { color: elUi(e) });
}
/** Status emblem markup + colour (glossary term style). */
export function statusEmblem(s: ReactStatus): { icon: string; color: string } {
  const st = termStyle(NEED_TERM[s] ?? 'shield');
  return { icon: st.icon ?? '', color: st.color };
}
