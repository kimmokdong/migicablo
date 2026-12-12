// i18n: flat key → string tables. `t(key, params)` substitutes `{name}` placeholders. Names for data-driven ids
// (spells, passives, relics, enemies) prefer the data files' `nameKo`, then the table, then the raw id.
import { KO } from './ko';
import { EN } from './en';
import { SPELLS } from '../data/spells/index';
import { PASSIVES } from '../data/passives';
import { RELICS } from '../data/relics';
import { ENEMY_TYPES } from '../data/enemies';
import { CHARACTERS } from '../data/characters';
import { ELEMENTS, type ElementId } from '../data/elements';

export type Lang = 'ko' | 'en';
const TABLES: Record<Lang, Record<string, string>> = { ko: KO, en: EN };
let lang: Lang = 'ko';

export function setLang(l: Lang): void { lang = TABLES[l] ? l : 'ko'; document.documentElement.lang = lang; }
export function getLang(): Lang { return lang; }
export function has(key: string): boolean { return key in TABLES[lang] || key in KO; }

/** Dev builds: a key with no text reaches the screen as the raw key — say so once per key in the console. */
const MISSING = new Set<string>();
function warnMissing(key: string): void {
  if (!import.meta.env.DEV || MISSING.has(key)) return;
  MISSING.add(key); console.warn(`[i18n] missing key: ${key}`);
}
/** Look up `key` and substitute `{param}` (params that look like element / weather / time ids are translated). */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = TABLES[lang][key] ?? KO[key];
  if (s === undefined) { warnMissing(key); return key; }
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? fmtParam(k, params[k]) : `{${k}}`));
  return lang === 'ko' ? josa(s) : s;
}

function fmtParam(k: string, v: string | number): string {
  if (typeof v === 'number') return fmtNumber(v);
  if (k === 'element' || k === 'resonance') return elementName(v as ElementId);
  if (k === 'weather') return t(`weather.${v}`);
  if (k === 'law') return t(`law.${v}`);
  if (k === 'timeOfDay') return t(`tod.${v}`);
  if (k === 'id' || k === 'a' || k === 'b' || k === 'old') return anyName(v);
  return v;
}
function fmtNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(+n.toFixed(2));
}

export const elementName = (e: ElementId | string): string => (ELEMENTS as Record<string, { nameKo: string; nameEn: string }>)[e]
  ? (lang === 'en' ? ELEMENTS[e as ElementId].nameEn : ELEMENTS[e as ElementId].nameKo) : t(`element.${e}`);

export function spellName(id: string): string {
  const k = `spell.${id}.name`;
  if (lang !== 'ko' && k in TABLES[lang]) return TABLES[lang][k];
  return SPELLS[id]?.nameKo ?? KO[k] ?? id;
}
export function passiveName(id: string): string { return PASSIVES[id]?.nameKo ?? KO[`passive.${id}.name`] ?? id; }
export function relicName(id: string): string { return RELICS[id]?.nameKo ?? KO[`relic.${id}.name`] ?? id; }
export function enemyName(id: string): string { return ENEMY_TYPES.find(e => e.id === id)?.nameKo ?? KO[`enemy.${id}.name`] ?? id; }
export function characterName(id: string): string { return CHARACTERS[id]?.nameKo ?? KO[`character.${id}.name`] ?? id; }
export function anyName(id: string): string {
  if (SPELLS[id] || `spell.${id}.name` in KO) return spellName(id);
  if (PASSIVES[id]) return passiveName(id);
  if (RELICS[id]) return relicName(id);
  if (ENEMY_TYPES.some(e => e.id === id)) return enemyName(id);
  if (`family.${id}` in KO) return t(`family.${id}`);
  return id;
}

/** Offer-card line: `key` or `key|k=v;k2=v2` (see tools/sim/fx_fragments/W4.md). Unknown keys fall back gracefully. */
export function formatLine(line: string): string {
  const bar = line.indexOf('|');
  const key = bar < 0 ? line : line.slice(0, bar);
  const params: Record<string, string | number> = {};
  if (bar >= 0) {
    for (const part of line.slice(bar + 1).split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      const k = part.slice(0, eq), raw = part.slice(eq + 1);
      const n = Number(raw);
      params[k] = raw !== '' && !Number.isNaN(n) ? n : raw;
    }
  }
  if (key.startsWith('bonus.') && key !== 'bonus.elemDamage' && key !== 'bonus.maxHpMul') return formatBonus(key.slice(6), params);
  if (key === 'stat.cooldown' || key === 'stat.damage') {
    const u = key === 'stat.cooldown' ? t('unit.sec') : '';
    const v = (x: string | number) => fmtNumber(Number(x)) + u;
    return params.from !== undefined ? `${t(key)} ${v(params.from)} → ${v(params.to)}` : `${t(key)} ${v(params.to)}`;
  }
  if (has(key)) return t(key, params);
  // Not pre-formatted keys — treat as free text if it contains spaces or Hangul.
  if (/[\s가-힣]/.test(line)) return line;
  return key;
}

const FLAT = new Set(['maxHp', 'projectiles', 'pierce', 'chains', 'dashCharges', 'offerCards', 'regen', 'shieldOnKill', 'maxMana', 'manaRegen']);
function formatBonus(stat: string, p: Record<string, string | number>): string {
  const label = has(`statBonus.${stat}`) ? t(`statBonus.${stat}`) : t(`stat.${stat}`);
  const fmt = (v: string | number | undefined): string => {
    if (v === undefined) return '';
    const n = Number(v);
    if (FLAT.has(stat)) return (n > 0 ? '+' : '') + fmtNumber(n);
    const pct = Math.round(n * 1000) / 10;
    return (pct > 0 ? '+' : '') + fmtNumber(pct) + '%';
  };
  if (p.from !== undefined) return `${label} ${fmt(p.from)} → ${fmt(p.to)}`;
  return `${label} ${fmt(p.to)}`;
}

/** Split a formatted line into "label" + "value" for tabular layout when it looks like `라벨 값 → 값`. */
export function splitStatLine(s: string): { label: string; value: string } | null {
  const m = /^(.+?)\s([-+]?[\d.]+(?:%|초)?(?:\s→\s[-+]?[\d.]+(?:%|초)?)?)$/.exec(s);
  return m ? { label: m[1], value: m[2] } : null;
}

/** Resolve Korean particle pairs written as 을(를), 이(가), 은(는), 와(과), (으)로 from the preceding syllable. */
const JOSA: Array<[RegExp, string, string]> = [
  [/(.)을\(를\)/g, '을', '를'], [/(.)이\(가\)/g, '이', '가'], [/(.)은\(는\)/g, '은', '는'], [/(.)와\(과\)/g, '과', '와'],
];
function hasBatchim(ch: string): boolean {
  const c = ch.charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return /[0-9LMNlmn]$/.test(ch) ? !/[2459]/.test(ch) : false;
  return (c - 0xac00) % 28 !== 0;
}
export function josa(s: string): string {
  if (!s.includes('(')) return s;
  for (const [re, withB, without] of JOSA) s = s.replace(re, (_, p: string) => p + (hasBatchim(p) ? withB : without));
  return s.replace(/(.)\(으\)로/g, (_, p: string) => {
    const c = p.charCodeAt(0);
    const jong = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0;
    return p + (jong === 0 || jong === 8 ? '로' : '으로');
  });
}
