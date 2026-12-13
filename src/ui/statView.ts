// Stat rows from the sim's read-only queries (§9.3 of docs/FX_CONTRACT.md) turned into text, card rows and tooltips:
// labels (`statRow.<key>`, else the `statKind.<kind>` fallback), unit formatting, the modifier breakdown
// ("투사체 2 = 기본 1 + 1 (분열 술식 Lv.2)"), before → after diffs and the per-level table.
// Every query is optional on SimApi (the UI sandbox mock has none): callers fall back to the card's own lines.
import type { SimApi, StatRow, StatMod, SpellStats, SpellLevelTable } from '../sim/api';
import { t, has, passiveName, relicName, characterName } from '../i18n/index';
import type { TipContent, TipRow } from './tooltip';

type StatQueries = Pick<SimApi, 'spellStats' | 'spellLevelTable' | 'previewCard' | 'playerStats' | 'runRecord'> & { readonly config?: SimApi['config']; readonly elementPool?: SimApi['elementPool'] };
let api: StatQueries | null = null;
/** GameUI sets the live sim (or null) every frame; the queries are read-only. */
export function setStatApi(a: StatQueries | null): void { api = a; }
export function statApi(): StatQueries | null { return api; }

/** Player rows share the key namespace with spell params ('shards' is both the 기억의 파편 counter and a spell's shard
 *  count): rows from playerStats() / a preview's `player` are marked so their labels come from `statRow.player.<key>`. */
const PLAYER_ROWS = new WeakSet<StatRow>();
export function markPlayerRows(rows: StatRow[]): StatRow[] { for (const r of rows) PLAYER_ROWS.add(r); return rows; }

// ── direction (for the player): more damage / size / count is better; more cooldown / mana / interval is worse ──
const LOWER_BETTER_KIND = new Set<StatRow['kind']>(['cooldown', 'mana', 'manaPerSec', 'interval']);
const LOWER_BETTER_KEY = /^(cooldown|manaCost|manaPerSec|dashCooldown|manaToStart|tick)$/;
export function lowerIsBetter(r: StatRow): boolean { return LOWER_BETTER_KIND.has(r.kind) || LOWER_BETTER_KEY.test(r.key); }
/** +1 the change helps the player, −1 it hurts, 0 no change / no direction (flags, rules, nothing to compare). */
export function rowDir(r: StatRow, before: number | null | undefined): -1 | 0 | 1 {
  if (before == null || r.kind === 'flag' || r.key === 'rule' || Math.abs(r.value - before) < 1e-6) return 0;
  return (r.value > before) !== lowerIsBetter(r) ? 1 : -1;
}
/** Stable re-order: improving rows first, then unmarked, then the ones that get worse. */
export function betterFirst<T extends { row: StatRow; before: StatRow | null }>(list: T[]): T[] {
  const rank = (d: T) => -rowDir(d.row, d.before?.value);
  return list.map((d, i) => ({ d, i })).sort((a, z) => rank(a.d) - rank(z.d) || a.i - z.i).map((x) => x.d);
}

// ── labels ─────────────────────────────────────────────────────────────────────────────────────────────────────
const statusName = (s: string) => (has(`status.${s}`) ? t(`status.${s}`) : has(`term.${s}`) ? t(`term.${s}`) : s);
/** Readable label of a row, or a `statKind` fallback (`fallback: true`) when the key has no text of its own. */
export function rowLabel(row: StatRow): { text: string; fallback: boolean } {
  const k = row.key;
  if (PLAYER_ROWS.has(row) && has(`statRow.player.${k}`)) return { text: t(`statRow.player.${k}`), fallback: false };
  if (k === 'statusDuration' || k === 'statusPotency') return { text: t(`statRow.${k}.player`), fallback: false };
  const dot = k.indexOf('.');
  if (dot > 0) {
    const head = k.slice(0, dot), tail = k.slice(dot + 1);
    if (head === 'statusDuration' || head === 'statusPotency') return { text: t(`statRow.${head}`, { status: statusName(tail) }), fallback: false };
    if (head === 'elemDamage') return { text: t('statRow.elemDamage', { element: tail }), fallback: false };
    // a rule flag without its own text: name it by where it comes from (the character, a relic, a passive)
    if (head === 'rule') return { text: has(`rule.${tail}`) ? t(`rule.${tail}`) : row.mods[0] ? `${t('statRow.rule')} · ${sourceName(row.mods[0])}` : t('statRow.rule'), fallback: false };
  }
  if (has(`statRow.${k}`)) return { text: t(`statRow.${k}`), fallback: false };
  // no text of its own: the kind, marked as a secondary effect so two "피해" rows of one spell are not read as one
  return { text: row.kind === 'flag' ? t('statKind.flag') : `${t(`statKind.${row.kind}`)} (${t('stat.detail')})`, fallback: true };
}

// ── numbers ────────────────────────────────────────────────────────────────────────────────────────────────────
function num(v: number): string {
  const a = Math.abs(v);
  const r = a >= 100 ? Math.round(v) : a >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
  return r.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}
const UNIT: Record<string, string> = { s: '초', m: 'm', 'm/s': 'm/초', '/s': '/초' };
/** A row value in its unit ('%' rows are fractions; 'x' multipliers; flags read 있음 / 없음). */
export function fmtVal(row: Pick<StatRow, 'unit' | 'kind'>, v: number): string {
  if (row.kind === 'flag') return v > 0 ? t('stat.on') : t('stat.off');
  if (row.unit === '%') return `${num(v * 100)}%`;
  if (row.unit === 'x') return `×${num(v)}`;
  return `${num(v)}${UNIT[row.unit] ?? ''}`;
}
function modAmount(row: StatRow, m: StatMod): string {
  if (m.op === 'mul') return `×${num(m.amount)}`;
  if (m.op === 'pct') return `${m.amount >= 0 ? '+' : '−'}${num(Math.abs(m.amount) * 100)}%`;
  const s = fmtVal(row.kind === 'flag' ? { unit: row.unit, kind: 'number' } : row, Math.abs(m.amount));
  return `${m.amount >= 0 ? '+' : '−'}${s}`;
}
/** Who a modifier comes from, localized ("분열 술식 Lv.2", "유물 · 폭풍의 눈", "날씨"). */
export function sourceName(m: StatMod): string {
  switch (m.source) {
    case 'passive': return `${passiveName(m.id)}${m.level ? ` Lv.${m.level}` : ''}`;
    case 'relic': return relicName(m.id);
    case 'character': return characterName(m.id);
    case 'world': return has(`statWorld.${m.id}`) ? t(`statWorld.${m.id}`) : t('statSource.world');
    default: return t(`statSource.${m.source}`);
  }
}
/** "투사체 2 = 기본 1 + 1 (분열 술식 Lv.2)". */
export function formula(row: StatRow): string {
  const label = rowLabel(row).text;
  if (!row.mods.length) return `${label} ${fmtVal(row, row.value)}`;
  const parts = row.mods.map((m) => `${modAmount(row, m)} (${sourceName(m)})`);
  return `${label} ${fmtVal(row, row.value)} = ${t('stat.base')} ${fmtVal(row, row.base)} ${parts.join(' ')}`;
}

// ── tooltips ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Breakdown tooltip of one number: formula, base, each modifier with its source, the cap, the value before the pick. */
export function breakdownTip(row: StatRow, opts: { before?: StatRow | null; spell?: boolean; kicker?: string } = {}): TipContent {
  const label = rowLabel(row);
  // a flag (special rule) has no arithmetic: say what it is and where it comes from
  if (row.kind === 'flag') {
    return { kicker: opts.kicker ?? t('stat.kicker'), title: label.text,
      rows: row.mods.map((m) => ({ label: t('stat.from'), value: sourceName(m) })) };
  }
  const rows: TipRow[] = [];
  if (opts.before) rows.push({ label: t('stat.before'), value: fmtVal(row, opts.before.value) });
  rows.push({ label: t('stat.base'), value: fmtVal(row, row.base), note: opts.before && opts.before.base !== row.base ? t('stat.baseFrom', { v: fmtVal(row, opts.before.base) }) : undefined });
  for (const m of row.mods) rows.push({ label: sourceName(m), value: modAmount(row, m), cls: 'mod' });
  rows.push({ label: opts.before ? t('stat.after') : t('stat.now'), value: fmtVal(row, row.value), cls: 'hi' });
  const foot = [row.capped ? t('stat.capped') : '', opts.spell ? t('stat.notModelled') : ''].filter(Boolean).join(' ');
  return {
    kicker: opts.kicker ?? t('stat.kicker'),
    title: label.text,
    body: row.mods.length ? [formula(row)] : [],
    rows, foot: foot || undefined,
  };
}

/** Rows of `after` whose value differs from `before` (new rows included), most important first. */
export function changedRows(before: StatRow[] | null, after: StatRow[]): Array<{ row: StatRow; before: StatRow | null }> {
  const prev = new Map((before ?? []).map((r) => [r.key, r] as const));
  const out: Array<{ row: StatRow; before: StatRow | null; w: number }> = [];
  for (const r of after) {
    const b = prev.get(r.key) ?? null;
    if (before && b && Math.abs(b.value - r.value) < 1e-6) continue;
    const rel = b ? Math.abs(r.value - b.value) / Math.max(1e-6, Math.abs(b.value)) : 1;
    const w = (r.primary ? 100 : 0) + (rowLabel(r).fallback ? 0 : 20) + Math.min(10, rel * 10);
    out.push({ row: r, before: b, w });
  }
  return out.sort((a, z) => z.w - a.w).map(({ row, before: b }) => ({ row, before: b }));
}
/** Headline rows of a spell (no comparison): primary first, labelled before fallbacks, in the sim's order otherwise. */
export function headlineRows(s: SpellStats): StatRow[] {
  const w = (r: StatRow) => (r.primary ? 2 : 0) + (rowLabel(r).fallback ? 0 : 1);
  return s.rows.map((r, i) => ({ r, i })).sort((a, z) => w(z.r) - w(a.r) || a.i - z.i).map((x) => x.r);
}

/** A list tooltip: every changed row, before → after (the "+N 더" tip, the 보유 마법 변화 tips). */
export function diffListTip(title: string, list: Array<{ row: StatRow; before: StatRow | null }>, kicker?: string, spell = true): TipContent {
  return {
    kicker, title,
    rows: list.map(({ row, before }) => ({ label: rowLabel(row).text, value: before ? `${fmtVal(row, before.value)} → ${fmtVal(row, row.value)}` : fmtVal(row, row.value), note: row.mods.length ? row.mods.map((m) => `${modAmount(row, m)} ${sourceName(m)}`).join(' · ') : undefined })),
    foot: spell ? t('stat.notModelled') : undefined,
  };
}

/** Per-level table of a spell: Lv1 … max as columns, the owned level and the level this card gives highlighted,
 *  cells whose BASE changed at that level marked. Rows: the labelled rows (fallback rows are counted in the foot). */
export function levelTableTip(tab: SpellLevelTable, title: string, toLevel?: number): TipContent {
  const levels = tab.levels;
  const keys: string[] = [];
  const seen = new Set<string>();
  let fallbacks = 0;
  for (const lv of levels) for (const r of lv.stats.rows) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    if (r.kind === 'flag' && !levels.some((l) => l.changed.includes(r.key))) continue;
    if (rowLabel(r).fallback) { fallbacks++; continue; }
    keys.push(r.key);
  }
  const head = levels.map((l) => `Lv.${l.level}`);
  const constants: string[] = [];
  const rows = keys.map((k) => {
    let row: StatRow | undefined;
    const cells = levels.map((l) => { const r = l.stats.rows.find((x) => x.key === k); if (r) row = r; return r ? fmtVal(r, r.value) : '–'; });
    const changed = levels.map((l) => l.changed.includes(k));
    return { label: row ? rowLabel(row).text : k, cells, changed };
  }).filter((r) => {
    // a row that never changes across the levels is one fact, not a table row
    if (r.cells.every((v) => v === r.cells[0])) { constants.push(`${r.label} ${r.cells[0]}`); return false; }
    return true;
  });
  const own = levels.findIndex((l) => l.level === tab.ownedLevel);
  const to = toLevel ? levels.findIndex((l) => l.level === toLevel) : -1;
  return {
    kicker: t('stat.table.kicker'), title,
    table: { head, rows, own, to },
    foot: [constants.length ? t('stat.table.const', { list: constants.join(' · ') }) : '', t('stat.table.legend'), fallbacks ? t('stat.table.more', { n: fallbacks }) : '', t('stat.notModelled')].filter(Boolean).join(' '),
    wide: true,
  };
}
