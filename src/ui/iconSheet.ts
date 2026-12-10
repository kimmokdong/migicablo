// Review sheet of every icon (dev only): `window.__dev.show('icons')` in the UI sandbox.
import { ELEMENT_IDS } from '../data/elements';
import {
  elementIcon, spellIcon, passiveIcon, relicIcon, poiIcon, uiIcon, weatherIcon, timeIcon, familyIcon, roleIcon, patternIcon,
  portraitSvg, enemySilhouette, ICON_IDS, EVOLUTION_ELEMENT, FUSION_PAIRS, LEGENDARY_ELEMENTS, type UiIconName, type PatternId,
} from './icons';

export function buildIconSheet(): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:absolute;inset:0;overflow:auto;pointer-events:auto;background:radial-gradient(ellipse at 50% 30%,#1c1428,#07050b);' +
    'color:#e9d9b0;font:11px/1.2 "Malgun Gothic",sans-serif;padding:10px 14px;box-sizing:border-box';
  const group = (title: string, items: Array<[string, string]>, size = 56) => {
    const sec = document.createElement('div');
    sec.style.cssText = 'margin:0 0 6px';
    sec.innerHTML = `<div style="color:#d4b06a;letter-spacing:.12em;margin:2px 0 3px;font-size:10px">${title}</div>`;
    const grid = document.createElement('div');
    grid.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px';
    for (const [label, svg] of items) {
      const cell = document.createElement('div');
      cell.style.cssText = `width:${size + 8}px;text-align:center;color:#a99f8f;font-size:9px;overflow:hidden;white-space:nowrap`;
      cell.innerHTML = `<div style="width:${size}px;height:${size}px;margin:0 auto;color:#e8d3a0">${svg}</div>${label}`;
      grid.append(cell);
    }
    sec.append(grid);
    root.append(sec);
  };
  group('ELEMENTS', ELEMENT_IDS.map(e => [e, elementIcon(e)]));
  group('BASE SPELLS', ICON_IDS.baseSpells.map(id => [id, spellIcon(id)]));
  group('EVOLUTIONS', Object.keys(EVOLUTION_ELEMENT).map(id => [id, spellIcon(id)]), 48);
  group('FUSIONS (45)', Object.keys(FUSION_PAIRS).map(id => [id, spellIcon(id)]), 40);
  group('LEGENDARY', [...Object.keys(LEGENDARY_ELEMENTS).map(id => [id, spellIcon(id)] as [string, string]), ['?', spellIcon('nope')]], 48);
  group('PASSIVES', ICON_IDS.passives.map(id => [id, passiveIcon(id)]), 44);
  group('RELICS', ICON_IDS.relics.map(id => [id, relicIcon(id)]), 44);
  group('POI', ICON_IDS.pois.map(id => [id, poiIcon(id)]), 44);
  group('UI', ICON_IDS.ui.map(id => [id, uiIcon(id as UiIconName)]), 36);
  group('WEATHER / TIME', [...ICON_IDS.weather.map(id => [id, weatherIcon(id)] as [string, string]), ...ICON_IDS.time.map(id => [id, timeIcon(id)] as [string, string])], 40);
  group('ENEMIES / FAMILIES / ROLES / PATTERNS', [
    ...ICON_IDS.enemies.map(id => [id, enemySilhouette(id)] as [string, string]),
    ...ICON_IDS.families.map(id => [id, familyIcon(id)] as [string, string]),
    ...ICON_IDS.roles.map(id => [id, roleIcon(id)] as [string, string]),
    ...ICON_IDS.patterns.map(id => [id, patternIcon(id as PatternId)] as [string, string]),
  ], 40);
  group('PORTRAITS', ['emberPilgrim', 'frostArchivist', 'stormWanderer', 'locked'].map(v => [v, portraitSvg(v)]), 72);
  group('SIZES 32 / 96', [
    ['32', spellIcon('fireball', { size: 32 })], ['32', spellIcon('infernoTornado', { size: 32 })], ['32', uiIcon('reroll', { size: 32 })],
    ['96', spellIcon('fireball')], ['96', spellIcon('infernoTornado')], ['96', spellIcon('supernova')], ['96', spellIcon('blackSun')],
  ], 96);
  return root;
}
